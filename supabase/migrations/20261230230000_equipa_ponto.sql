-- Módulo Equipa, bloco 3: ponto. Automático para os Gestores de Leads, com botões para as outras funções.
-- Só cria ou altera objetos equipa_*. As horas são sempre as do servidor e só a função equipa-ponto grava o dia.

-- ============================================================ REGISTOS
-- Uso da app pelos Gestores de Leads: só o início e o fim de cada período de uso, nada do que a pessoa vê ou escreve.
-- A função equipa-ponto apaga os que têm mais de 90 dias.
create table public.equipa_sinais (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.equipa_fichas(user_id) on delete cascade,
  inicio timestamptz not null default now(),
  fim timestamptz not null default now(),
  check (fim >= inicio)
);
create index equipa_sinais_user_idx on public.equipa_sinais(user_id, inicio desc);

-- Botões de ponto (Fábio, closer, Assistente de Operações). corrigida: a pessoa indicou a hora em vez de carregar na altura.
create table public.equipa_picagens (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.equipa_fichas(user_id) on delete cascade,
  tipo text not null check (tipo in ('trabalho', 'pausa', 'almoco')),
  inicio timestamptz not null,
  fim timestamptz,
  corrigida boolean not null default false,
  check (fim >= inicio)
);
create index equipa_picagens_user_idx on public.equipa_picagens(user_id, inicio desc);
create unique index equipa_picagens_aberta_idx on public.equipa_picagens(user_id, ((inicio at time zone 'Europe/Lisbon')::date)) where fim is null;

alter table public.equipa_sinais enable row level security;
alter table public.equipa_picagens enable row level security;
create policy "equipa: ver os próprios sinais" on public.equipa_sinais for select to authenticated using (user_id = (select auth.uid()));
create policy "equipa: ver picagens próprias ou gerir" on public.equipa_picagens for select to authenticated
  using (user_id = (select auth.uid()) or (select private.equipa_gere()));

alter table public.equipa_ponto_dias add column fechado_em timestamptz;

create function public.equipa_sinal() returns boolean
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_hoje date := (now() at time zone 'Europe/Lisbon')::date; v_antes boolean;
begin
  if not exists (select 1 from public.equipa_fichas f where f.user_id = auth.uid() and f.ativo and f.funcao = 'gl') then return false; end if;
  perform pg_advisory_xact_lock(hashtext('equipa_sinal' || auth.uid()));
  select s.id into v_id from public.equipa_sinais s
   where s.user_id = auth.uid() and s.fim > now() - interval '10 minutes' and (s.inicio at time zone 'Europe/Lisbon')::date = v_hoje
   order by s.inicio desc limit 1;
  if v_id is not null then update public.equipa_sinais set fim = now() where id = v_id; return false; end if;
  select exists (select 1 from public.equipa_sinais s where s.user_id = auth.uid() and (s.inicio at time zone 'Europe/Lisbon')::date = v_hoje) into v_antes;
  insert into public.equipa_sinais (user_id) values (auth.uid());
  return v_antes;  -- verdadeiro: a pessoa voltou depois de uma pausa
end;
$$;

-- p_hora: a pessoa esqueceu-se do botão e diz a que horas foi. p_dia: só para terminar um dia anterior que ficou aberto.
create function public.equipa_picar(p_acao text, p_hora time default null, p_dia date default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_hoje date := (now() at time zone 'Europe/Lisbon')::date; v_dia date := coalesce(p_dia, v_hoje);
  v_em timestamptz; v_aberta public.equipa_picagens; v_ultimo timestamptz;
begin
  if not exists (select 1 from public.equipa_fichas f where f.user_id = v_uid and f.ativo and f.funcao <> 'gl') then
    raise exception 'O teu ponto é automático.';
  end if;
  if v_dia > v_hoje or (v_dia < v_hoje and (p_acao <> 'sair' or p_hora is null)) then raise exception 'Só podes terminar um dia anterior que ficou aberto.'; end if;
  perform pg_advisory_xact_lock(hashtext('equipa_picar' || v_uid));
  if exists (select 1 from public.equipa_ponto_meses m where m.user_id = v_uid and m.mes = date_trunc('month', v_dia)::date) then
    raise exception 'Já confirmaste o ponto desse mês.';
  end if;
  v_em := case when p_hora is null then now() else (v_dia + p_hora) at time zone 'Europe/Lisbon' end;
  if v_em > now() then raise exception 'Essa hora ainda não chegou.'; end if;
  select * into v_aberta from public.equipa_picagens x
   where x.user_id = v_uid and x.fim is null and (x.inicio at time zone 'Europe/Lisbon')::date = v_dia;
  select max(coalesce(x.fim, x.inicio)) into v_ultimo from public.equipa_picagens x
   where x.user_id = v_uid and (x.inicio at time zone 'Europe/Lisbon')::date = v_dia;
  if v_em < v_ultimo then raise exception 'Essa hora é antes do último registo do dia (%).', to_char(v_ultimo at time zone 'Europe/Lisbon', 'HH24:MI'); end if;

  if p_acao = 'entrar' then
    if v_aberta.id is not null then raise exception 'O dia já está iniciado.'; end if;
  elsif p_acao in ('pausa', 'almoco') then
    if v_aberta.id is null or v_aberta.tipo <> 'trabalho' then raise exception 'Primeiro inicia ou retoma o trabalho.'; end if;
  elsif p_acao = 'retomar' then
    if v_aberta.id is null or v_aberta.tipo = 'trabalho' then raise exception 'Não estás em pausa.'; end if;
  elsif p_acao = 'sair' then
    if v_aberta.id is null then raise exception 'O dia não está iniciado.'; end if;
  else raise exception 'Ação desconhecida.';
  end if;

  if v_aberta.id is not null then
    update public.equipa_picagens set fim = v_em, corrigida = corrigida or p_hora is not null where id = v_aberta.id;
  end if;
  if p_acao <> 'sair' then
    insert into public.equipa_picagens (user_id, tipo, inicio, corrigida)
    values (v_uid, case when p_acao in ('pausa', 'almoco') then p_acao else 'trabalho' end, v_em, p_hora is not null);
  end if;
end;
$$;

-- ============================================================ CONTA DO DIA (só o servidor)
-- Primeiro dia por fechar de uma pessoa. Começa no primeiro registo feito pelo módulo: não inventa ponto para trás.
create function public.equipa_ponto_por_fechar(p_user uuid) returns date
language sql stable security definer set search_path = public as $$
  select greatest(x.de, (now() at time zone 'Europe/Lisbon')::date - 60) from (select coalesce((select max(d.dia) + 1 from public.equipa_ponto_dias d where d.user_id = p_user and d.fechado_em is not null),
           (least((select min(s.inicio) from public.equipa_sinais s where s.user_id = p_user),
                  (select min(x.inicio) from public.equipa_picagens x where x.user_id = p_user)) at time zone 'Europe/Lisbon')::date) as de) x
   where x.de is not null;
$$;

-- Tudo o que conta para o ponto de uma pessoa entre dois dias.
create function public.equipa_ponto_fontes(p_user uuid, p_de date, p_ate date) returns jsonb
language sql stable security definer set search_path = public as $$
  with j as (select p_de::timestamp at time zone 'Europe/Lisbon' as de, (p_ate + 1)::timestamp at time zone 'Europe/Lisbon' as ate)
  select jsonb_build_object(
    'sinais', (select coalesce(jsonb_agg(jsonb_build_object('inicio', s.inicio, 'fim', s.fim)), '[]') from public.equipa_sinais s, j where s.user_id = p_user and s.inicio >= j.de and s.inicio < j.ate),
    'picagens', (select coalesce(jsonb_agg(jsonb_build_object('tipo', x.tipo, 'inicio', x.inicio, 'fim', x.fim, 'corrigida', x.corrigida) order by x.inicio, x.id), '[]')
                   from public.equipa_picagens x, j where x.user_id = p_user and x.inicio >= j.de and x.inicio < j.ate),
    'chamadas', (select coalesce(jsonb_agg(jsonb_build_object('inicio', e.created_at,
                   'fim', e.created_at + make_interval(secs => coalesce((e.meta ->> 'total_s')::numeric, (e.meta ->> 'duration_s')::numeric, 0)))), '[]')
                   from public.lead_events e, j where e.author_id = p_user and e.type = 'call' and not (coalesce(e.meta, '{}') ? 'imported') and e.created_at >= j.de and e.created_at < j.ate),
    'eventos', (select coalesce(jsonb_agg(distinct date_trunc('minute', e.created_at)), '[]') from public.lead_events e, j
                 where e.author_id = p_user and e.type <> 'call' and not (coalesce(e.meta, '{}') ? 'imported') and e.created_at >= j.de and e.created_at < j.ate),
    'pausas', (select coalesce(jsonb_agg(jsonb_build_object('motivo', z.motivo, 'inicio', z.inicio, 'fim', z.fim)), '[]') from public.lead_pausas z, j where z.user_id = p_user and z.inicio >= j.de and z.inicio < j.ate),
    'atividades', (select coalesce(jsonb_agg(jsonb_build_object('titulo', a.titulo, 'inicio', a.inicio, 'fim', a.fim, 'recorrencia', a.recorrencia)), '[]') from public.equipa_atividades a, j
                    where not a.cancelada and a.inicio < j.ate and (a.recorrencia is not null or a.inicio >= j.de)
                      and (a.todos or exists (select 1 from public.equipa_atividade_convidados c where c.atividade_id = a.id and c.user_id = p_user and c.resposta <> 'recusou'))),
    'faltas', (select coalesce(jsonb_agg(jsonb_build_object('dia', f.dia, 'hora_inicio', f.hora_inicio, 'hora_fim', f.hora_fim)), '[]') from public.equipa_faltas f where f.user_id = p_user and f.dia between p_de and p_ate),
    'ausencias', (select coalesce(jsonb_agg(jsonb_build_object('inicio', f.inicio, 'fim', f.fim)), '[]') from public.equipa_ferias f where f.user_id = p_user and f.estado = 'aprovado' and f.inicio <= p_ate and f.fim >= p_de),
    'filhos', (select coalesce(jsonb_agg(jsonb_build_object('primeiro_nome', '', 'data_nascimento', c.data_nascimento)), '[]') from public.equipa_filhos c where c.user_id = p_user),
    'respostas', (select coalesce(jsonb_agg(jsonb_build_object('dia', i.dia, 'tipo', i.tipo, 'inicio', i.inicio, 'fim', i.fim, 'descricao', i.descricao)), '[]')
                    from public.equipa_ponto_intervalos i where i.user_id = p_user and i.origem = 'colaborador' and i.dia between p_de and p_ate),
    'pedidos', (select coalesce(jsonb_agg(jsonb_build_object('dia', h.dia, 'minutos', h.minutos)), '[]') from public.equipa_horas_pedidos h where h.user_id = p_user and h.dia between p_de and p_ate),
    'confirmados', (select coalesce(jsonb_agg(m.mes), '[]') from public.equipa_ponto_meses m where m.user_id = p_user));
$$;

-- Grava o dia inteiro de uma vez. Uma decisão já tomada sobre horas a mais não se perde.
create function public.equipa_ponto_gravar(p_user uuid, p_dia date, p_conta jsonb, p_intervalos jsonb, p_extra text, p_fechado boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('equipa_ponto' || p_user || p_dia));
  if exists (select 1 from public.equipa_ponto_meses m where m.user_id = p_user and m.mes = date_trunc('month', p_dia)::date) then return; end if;
  insert into public.equipa_ponto_dias as d (user_id, dia, inicio, fim, trabalho_min, pausa_min, almoco_min, fora_leads_min, extra_min, atraso, estado_extra, fechado_em)
  values (p_user, p_dia, (p_conta ->> 'inicio')::timestamptz, (p_conta ->> 'fim')::timestamptz, coalesce((p_conta ->> 'trabalho_min')::int, 0), coalesce((p_conta ->> 'pausa_min')::int, 0),
          coalesce((p_conta ->> 'almoco_min')::int, 0), coalesce((p_conta ->> 'fora_leads_min')::int, 0), coalesce((p_conta ->> 'extra_min')::int, 0),
          coalesce((p_conta ->> 'atraso')::boolean, false), p_extra, case when p_fechado then now() end)
  on conflict (user_id, dia) do update set inicio = excluded.inicio, fim = excluded.fim, trabalho_min = excluded.trabalho_min, pausa_min = excluded.pausa_min,
    almoco_min = excluded.almoco_min, fora_leads_min = excluded.fora_leads_min, extra_min = excluded.extra_min, atraso = excluded.atraso,
    estado_extra = case when d.estado_extra in ('aceite', 'nao_autorizado') then d.estado_extra else excluded.estado_extra end,
    fechado_em = coalesce(d.fechado_em, excluded.fechado_em);
  delete from public.equipa_ponto_intervalos where user_id = p_user and dia = p_dia;
  insert into public.equipa_ponto_intervalos (user_id, dia, inicio, fim, tipo, origem, descricao)
  select p_user, p_dia, x.inicio, x.fim, x.tipo, x.origem, x.descricao
    from jsonb_to_recordset(p_intervalos) x(inicio timestamptz, fim timestamptz, tipo text, origem text, descricao text);
  delete from public.equipa_sinais where user_id = p_user and fim < now() - interval '90 days';
end;
$$;

-- ============================================================ DECISÕES E CONFIRMAÇÃO
create or replace function public.equipa_ponto_guarda() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if to_jsonb(new) - array['estado_extra', 'justificacao', 'decidido_por', 'decidido_em']
     is distinct from to_jsonb(old) - array['estado_extra', 'justificacao', 'decidido_por', 'decidido_em'] then
    raise exception 'As horas do ponto não se mudam à mão.';
  end if;
  new.decidido_por := old.decidido_por; new.decidido_em := old.decidido_em;
  if new.justificacao is distinct from old.justificacao then
    if old.user_id <> auth.uid() then raise exception 'Só a própria pessoa escreve a justificação.'; end if;
    if coalesce(old.estado_extra, '') <> 'por_justificar' then raise exception 'Este dia não precisa de justificação.'; end if;
  end if;
  if new.estado_extra is distinct from old.estado_extra then
    if old.user_id = auth.uid() and not private.leads_is_admin() then raise exception 'O teu próprio ponto é decidido pelo Fábio.'; end if;
    if new.estado_extra is null or new.estado_extra not in ('aceite', 'nao_autorizado') or coalesce(old.estado_extra, '') not in ('por_justificar', 'aceite', 'nao_autorizado') then
      raise exception 'Este dia não tem horas a mais por decidir.';
    end if;
    if new.justificacao is null then raise exception 'Falta a justificação da pessoa.'; end if;
    new.decidido_por := auth.uid(); new.decidido_em := now();
  end if;
  return new;
end;
$$;

create function public.equipa_justificar(p_dia date, p_texto text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if btrim(coalesce(p_texto, '')) = '' then raise exception 'Escreve a justificação.'; end if;
  update public.equipa_ponto_dias set justificacao = left(btrim(p_texto), 1000)
   where user_id = auth.uid() and dia = p_dia and estado_extra = 'por_justificar';
  if not found then raise exception 'Este dia não precisa de justificação.'; end if;
end;
$$;

create function public.equipa_ponto_meses_guarda() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if new.mes >= date_trunc('month', now() at time zone 'Europe/Lisbon')::date then raise exception 'Só podes confirmar um mês que já acabou.'; end if;
  if exists (select 1 from public.equipa_ponto_dias d where d.user_id = new.user_id and date_trunc('month', d.dia)::date = new.mes
              and d.estado_extra = 'por_justificar' and d.justificacao is null) then
    raise exception 'Antes de confirmares, justifica as horas a mais desse mês.';
  end if;
  new.confirmado_em := now();
  return new;
end;
$$;
create trigger equipa_ponto_meses_guarda before insert on public.equipa_ponto_meses
  for each row execute function public.equipa_ponto_meses_guarda();

create function public.equipa_horas_pedidos_guarda() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if new.dia < (now() at time zone 'Europe/Lisbon')::date then raise exception 'As horas a mais pedem-se antes de acontecerem.'; end if;
  if btrim(new.motivo) = '' then raise exception 'Escreve o motivo.'; end if;
  if new.minutos > 480 then raise exception 'São horas a mais para um só dia.'; end if;
  if new.user_id = auth.uid() and not private.leads_is_admin() then raise exception 'As tuas horas a mais são pedidas pelo Fábio.'; end if;
  new.created_at := now();
  return new;
end;
$$;
create trigger equipa_horas_pedidos_guarda before insert on public.equipa_horas_pedidos
  for each row execute function public.equipa_horas_pedidos_guarda();

-- ============================================================ VISÃO GERAL: o primeiro sinal do dia passa a contar com o ponto
create or replace function public.equipa_pessoas_hoje(p_dia date default null)
returns table (user_id uuid, nome text, clientes bigint, desde timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  v_dia date := coalesce(p_dia, (now() at time zone 'Europe/Lisbon')::date);
  v_de timestamptz := v_dia::timestamp at time zone 'Europe/Lisbon';
  v_ate timestamptz := (v_dia + 1)::timestamp at time zone 'Europe/Lisbon';
begin
  if not private.equipa_gere() then raise exception 'Sem acesso à gestão da equipa.'; end if;
  return query
  with sinais as (
    -- Gestores de Leads: uso da app, entrada no Leads e ações nas leads.
    select s.user_id as uid, s.inicio as em from public.equipa_sinais s where s.inicio >= v_de and s.inicio < v_ate
    union all
    select a.actor_id, a.created_at from public.audit_log a
      join public.equipa_fichas g on g.user_id = a.actor_id and g.funcao = 'gl'
     where a.action = 'inicio_sessao' and a.created_at >= v_de and a.created_at < v_ate
    union all
    select e.author_id, e.created_at from public.lead_events e
      join public.equipa_fichas g on g.user_id = e.author_id and g.funcao = 'gl'
     where e.created_at >= v_de and e.created_at < v_ate
    union all
    -- As outras funções: o botão Iniciar o dia.
    select x.user_id, x.inicio from public.equipa_picagens x where x.inicio >= v_de and x.inicio < v_ate
  ), primeiro as (select s.uid, min(s.em) as em from sinais s group by s.uid)
  select f.user_id, coalesce(p.full_name, p.email),
         (select count(*) from public.client_managers m join public.clients c on c.id = m.client_id
           where m.user_id = f.user_id and c.leads_enabled and c.leads_status = 'ativo'),
         s.em
    from public.equipa_fichas f
    join public.profiles p on p.id = f.user_id
    left join primeiro s on s.uid = f.user_id
   where f.ativo
   order by 2;
end;
$$;

revoke execute on function public.equipa_sinal(), public.equipa_picar(text, time, date), public.equipa_justificar(date, text) from public, anon;
grant execute on function public.equipa_sinal(), public.equipa_picar(text, time, date), public.equipa_justificar(date, text) to authenticated;
revoke execute on function public.equipa_ponto_por_fechar(uuid), public.equipa_ponto_fontes(uuid, date, date), public.equipa_ponto_gravar(uuid, date, jsonb, jsonb, text, boolean),
  public.equipa_ponto_meses_guarda(), public.equipa_horas_pedidos_guarda() from public, anon, authenticated;
grant execute on function public.equipa_ponto_por_fechar(uuid), public.equipa_ponto_fontes(uuid, date, date), public.equipa_ponto_gravar(uuid, date, jsonb, jsonb, text, boolean) to service_role;
