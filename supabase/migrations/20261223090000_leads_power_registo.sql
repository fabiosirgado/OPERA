-- OPERA Leads: registo de utilização do Power da Fila (pedido do Fábio, 2026-12-22).
-- Cada vez que o Power é ligado abre-se uma sessão, com um sinal de vida por minuto; cada chamada feita pelo Power fica
-- ligada à sua sessão. Tabelas à parte de lead_events, para o cliente nunca ver se a chamada foi feita com o Power.
-- Só acrescenta: não muda nenhuma tabela nem função que já exista.

create table public.lead_power_sessoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  inicio timestamptz not null default now(),
  ultimo_sinal timestamptz not null default now(),
  fim timestamptz,
  -- desligou: carregou no botão; saiu_da_fila: mudou de ecrã; janela_fechada: o sinal deixou de chegar.
  motivo_fim text check (motivo_fim in ('desligou', 'saiu_da_fila', 'janela_fechada')),
  falhas integer not null default 0,
  constraint lead_power_sessoes_fim check (fim is null or fim >= inicio)
);
create index lead_power_sessoes_user_inicio on public.lead_power_sessoes (user_id, inicio desc);

create table public.lead_power_chamadas (
  event_id uuid primary key references public.lead_events (id) on delete cascade,
  sessao_id uuid not null references public.lead_power_sessoes (id) on delete cascade
);
create index lead_power_chamadas_sessao on public.lead_power_chamadas (sessao_id);

-- Só se escreve e lê pelas funções abaixo.
alter table public.lead_power_sessoes enable row level security;
alter table public.lead_power_chamadas enable row level security;
revoke all on public.lead_power_sessoes, public.lead_power_chamadas from anon, authenticated;

create function public.leads_power_abrir() returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not private.leads_is_opera() then raise exception 'Só a equipa OPERA usa o Power.'; end if;
  -- Uma sessão esquecida aberta acaba no último sinal.
  update public.lead_power_sessoes set fim = ultimo_sinal, motivo_fim = 'janela_fechada'
   where user_id = auth.uid() and fim is null;
  insert into public.lead_power_sessoes (user_id) values (auth.uid()) returning id into v_id;
  return v_id;
end;
$$;

-- Sinal de vida. Devolve a sessão em curso: se o computador esteve suspenso (mais de 5 minutos sem sinal), a antiga
-- fecha no último sinal e começa outra, para o tempo parado não contar como Power ligado.
create function public.leads_power_sinal(p_id uuid, p_falha boolean default false) returns uuid
language plpgsql security definer set search_path = public as $$
declare v public.lead_power_sessoes;
begin
  if not private.leads_is_opera() then raise exception 'Só a equipa OPERA usa o Power.'; end if;
  select * into v from public.lead_power_sessoes where id = p_id and user_id = auth.uid() for update;
  if v.id is null then raise exception 'Sessão do Power não encontrada.'; end if;
  if v.fim is not null or v.ultimo_sinal < now() - interval '5 minutes' then
    p_id := public.leads_power_abrir();
  end if;
  update public.lead_power_sessoes set ultimo_sinal = now(), falhas = falhas + case when p_falha then 1 else 0 end where id = p_id;
  return p_id;
end;
$$;

create function public.leads_power_fechar(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not private.leads_is_opera() then raise exception 'Só a equipa OPERA usa o Power.'; end if;
  update public.lead_power_sessoes
     set fim = case when ultimo_sinal < now() - interval '5 minutes' then ultimo_sinal else now() end,
         motivo_fim = case when ultimo_sinal < now() - interval '5 minutes' then 'janela_fechada' else p_motivo end
   where id = p_id and user_id = auth.uid() and fim is null;
end;
$$;

-- Marca como feita pelo Power a chamada que acabou de ser pedida para esta lead.
create function public.leads_power_chamada(p_id uuid, p_lead_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not private.leads_is_opera() then raise exception 'Só a equipa OPERA usa o Power.'; end if;
  insert into public.lead_power_chamadas (event_id, sessao_id)
  select e.id, s.id
    from public.lead_power_sessoes s
    cross join lateral (
      select e.id from public.lead_events e
       where e.lead_id = p_lead_id and e.type = 'call' and e.author_id = auth.uid() and not (e.meta ? 'direction')
         and e.created_at > now() - interval '4 minutes'
       order by e.created_at desc limit 1) e
   where s.id = p_id and s.user_id = auth.uid()
  on conflict (event_id) do nothing;
end;
$$;

-- Resumo para o Dashboard (só o admin): por gestor no período e por dia.
-- Ritmo = chamadas por hora de trabalho seguido: o tempo de cada chamada mais o intervalo que a antecede. Intervalos de
-- mais de 10 minutos são pausas e ficam de fora, tal como na ocupação dos gestores.
create function public.leads_power_resumo(p_period text default '7', p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Europe/Lisbon')::date;
  v_d1 date; v_d2 date;
begin
  if not private.leads_is_admin() then raise exception 'Só o admin vê a utilização do Power.'; end if;
  if p_period = 'custom' then
    if p_from is null or p_to is null or p_to < p_from then raise exception 'Escolha um período válido.'; end if;
    v_d1 := p_from; v_d2 := p_to;
  else
    v_d2 := v_today;
    v_d1 := case p_period when '1' then v_today when '7' then v_today - 6 when '30' then v_today - 29 else v_today - 364 end;
  end if;

  return (
    with c as (
      select e.author_id as user_id, (e.created_at at time zone 'Europe/Lisbon')::date as dia, e.created_at as ini,
             coalesce((e.meta ->> 'total_s')::numeric, (e.meta ->> 'duration_s')::numeric, 0) as s,
             e.meta ? 'direction' as recebida, pc.event_id is not null as power,
             e.meta ->> 'via' = 'cloudtalk' and e.meta ->> 'call_id' is null as sem_registo
        from public.lead_events e join public.profiles p on p.id = e.author_id
        left join public.lead_power_chamadas pc on pc.event_id = e.id
       where e.type = 'call' and not (e.meta ? 'imported') and p.leads_role = 'gestor'
         and e.created_at >= v_d1::timestamp at time zone 'Europe/Lisbon'
         and e.created_at < (v_d2 + 1)::timestamp at time zone 'Europe/Lisbon'
    ),
    g0 as (
      select c.*, extract(epoch from ini - max(ini + make_interval(secs => s)) over (
               partition by user_id, dia order by ini rows between unbounded preceding and 1 preceding)) as gap0
        from c where not sem_registo
    ),
    g as (select g0.*, case when gap0 <= 600 then greatest(gap0, 0) end as gap from g0 where not recebida),
    m as (
      select user_id, dia,
             count(*) filter (where power) as p_n, count(*) filter (where not power) as m_n,
             count(gap) filter (where power) as p_g, count(gap) filter (where not power) as m_g,
             percentile_cont(0.5) within group (order by gap) filter (where power) as p_gap,
             percentile_cont(0.5) within group (order by gap) filter (where not power) as m_gap,
             sum(s + gap) filter (where power) as p_s, sum(s + gap) filter (where not power) as m_s
        from g group by grouping sets ((user_id), (user_id, dia))
    ),
    s0 as (
      select z.*, (z.inicio at time zone 'Europe/Lisbon')::date as dia,
             coalesce(z.fim, case when z.ultimo_sinal < now() - interval '5 minutes' then z.ultimo_sinal else now() end) as ate,
             case when z.fim is not null then z.motivo_fim
                  when z.ultimo_sinal < now() - interval '5 minutes' then 'janela_fechada' else 'em_curso' end as motivo
        from public.lead_power_sessoes z join public.profiles p on p.id = z.user_id
       where p.leads_role = 'gestor'
         and z.inicio >= v_d1::timestamp at time zone 'Europe/Lisbon'
         and z.inicio < (v_d2 + 1)::timestamp at time zone 'Europe/Lisbon'
    ),
    s1 as (
      select s0.*, coalesce((select sum(extract(epoch from least(coalesce(q.fim, now()), s0.ate) - greatest(q.inicio, s0.inicio)))
                               from public.lead_pausas q
                              where q.user_id = s0.user_id and q.inicio < s0.ate and coalesce(q.fim, now()) > s0.inicio), 0) as pausa_s
        from s0
    ),
    s as (
      select user_id, dia, sum(extract(epoch from ate - inicio)) as ligado_s, sum(pausa_s) as pausa_s, sum(falhas) as falhas,
             jsonb_agg(jsonb_build_object('de', to_char(inicio at time zone 'Europe/Lisbon', 'HH24:MI:SS'),
                                          'ate', to_char(ate at time zone 'Europe/Lisbon', 'HH24:MI:SS'), 'motivo', motivo) order by inicio) as sessoes
        from s1 group by grouping sets ((user_id), (user_id, dia))
    ),
    r as (
      select coalesce(m.user_id, s.user_id) as user_id, coalesce(m.dia, s.dia) as dia, m.p_n, m.m_n, m.p_g, m.m_g, m.p_gap, m.m_gap,
             m.p_s, m.m_s, s.ligado_s, s.pausa_s, s.falhas, s.sessoes
        from m full join s on s.user_id = m.user_id and coalesce(s.dia, '1900-01-01') = coalesce(m.dia, '1900-01-01')
    ),
    j as (
      select r.user_id, r.dia, p.full_name, jsonb_build_object(
               'user_id', r.user_id, 'name', p.full_name, 'dia', r.dia,
               'ligado_s', round(coalesce(r.ligado_s, 0)), 'pausa_s', round(coalesce(r.pausa_s, 0)), 'falhas', coalesce(r.falhas, 0),
               'power', jsonb_build_object('n', coalesce(r.p_n, 0), 'gap_s', round(r.p_gap::numeric), 'hora', round(r.p_g * 3600 / nullif(r.p_s, 0), 1)),
               'mao', jsonb_build_object('n', coalesce(r.m_n, 0), 'gap_s', round(r.m_gap::numeric), 'hora', round(r.m_g * 3600 / nullif(r.m_s, 0), 1)))
               || case when r.dia is null then '{}'::jsonb else jsonb_build_object('sessoes', coalesce(r.sessoes, '[]'::jsonb)) end as o
        from r join public.profiles p on p.id = r.user_id
    )
    select jsonb_build_object(
      'per_user', coalesce(jsonb_agg(o order by full_name) filter (where dia is null), '[]'::jsonb),
      'days', coalesce(jsonb_agg(o order by full_name, dia desc) filter (where dia is not null and jsonb_array_length(o -> 'sessoes') > 0), '[]'::jsonb))
      from j
  );
end;
$$;

revoke all on function public.leads_power_abrir(), public.leads_power_sinal(uuid, boolean), public.leads_power_fechar(uuid, text),
  public.leads_power_chamada(uuid, uuid), public.leads_power_resumo(text, date, date) from public, anon;
grant execute on function public.leads_power_abrir(), public.leads_power_sinal(uuid, boolean), public.leads_power_fechar(uuid, text),
  public.leads_power_chamada(uuid, uuid), public.leads_power_resumo(text, date, date) to authenticated;
