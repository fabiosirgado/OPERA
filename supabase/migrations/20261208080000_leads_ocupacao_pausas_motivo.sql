-- OPERA Leads: pausas com motivo (modo Power da Fila) na ocupação dos gestores (pedido do Fábio, 2026-12-08).
-- Junta 'pausas_motivo': para cada gestor e motivo, o número de pausas e o tempo total no período (uma pausa ainda
-- aberta conta até agora). O resto da função fica igual à de 20261208050000.

create or replace function public.leads_managers_activity(p_period text default '7', p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c_pause constant interval := interval '10 minutes';
  c_workday constant numeric := 8 * 3600;
  v_today date := (now() at time zone 'Europe/Lisbon')::date;
  v_d1 date; v_d2 date;
begin
  if not private.leads_is_admin() then raise exception 'Só o admin vê a ocupação dos gestores.'; end if;
  if p_period = 'custom' then
    if p_from is null or p_to is null or p_to < p_from then raise exception 'Escolha um período válido.'; end if;
    v_d1 := p_from; v_d2 := p_to;
  else
    v_d2 := v_today;
    v_d1 := case p_period when '1' then v_today when '7' then v_today - 6 when '30' then v_today - 29 else v_today - 364 end;
  end if;

  return (
    with c as (
      select e.author_id, e.lead_id, l.client_id, (e.created_at at time zone 'Europe/Lisbon')::date as dia, e.created_at as ini,
             e.created_at + make_interval(secs => coalesce((e.meta ->> 'total_s')::numeric, (e.meta ->> 'duration_s')::numeric, 0)) as fim,
             coalesce((e.meta ->> 'total_s')::numeric, (e.meta ->> 'duration_s')::numeric, 0) as s,
             case when (e.meta ->> 'answered') = 'true' then coalesce((e.meta ->> 'duration_s')::numeric, 0) else 0 end as talk,
             (e.meta ->> 'answered') = 'true' and coalesce((e.meta ->> 'duration_s')::numeric, 0) >= 10 as atendida,
             (e.meta ->> 'answered') = 'true' and coalesce((e.meta ->> 'duration_s')::numeric, 0) >= 60 as conversa
        from public.lead_events e join public.profiles p on p.id = e.author_id
        left join public.leads l on l.id = e.lead_id
       where e.type = 'call' and not (e.meta ? 'imported') and p.leads_role = 'gestor'
         and e.created_at >= v_d1::timestamp at time zone 'Europe/Lisbon'
         and e.created_at < (v_d2 + 1)::timestamp at time zone 'Europe/Lisbon'
    ),
    g0 as (  -- fim da chamada anterior do mesmo gestor, no mesmo dia
      select c.*, max(fim) over (partition by author_id, dia order by ini rows between unbounded preceding and 1 preceding) as prev
        from c
    ),
    g1 as (
      select g0.*, greatest(coalesce(extract(epoch from (ini - prev)), 0), 0) as gap from g0
    ),
    g as (
      -- Almoço: a pausa mais longa (30 min ou mais) que apanha parte das 12:00 às 15:00. As outras são pausas.
      select g1.*, gap > extract(epoch from c_pause) and gap >= 1800
                   and (prev at time zone 'Europe/Lisbon')::time < '15:00' and (ini at time zone 'Europe/Lisbon')::time > '12:00'
                   and row_number() over (partition by author_id, dia, (gap >= 1800 and (prev at time zone 'Europe/Lisbon')::time < '15:00' and (ini at time zone 'Europe/Lisbon')::time > '12:00')
                                          order by gap desc) = 1 as almoco
        from g1
    ),
    d as (
      select author_id, dia, count(*) as chamadas, count(*) filter (where atendida) as atendidas,
             count(*) filter (where conversa) as conversas,
             min(ini) as primeira, max(fim) as ultima, sum(s) as phone_s, sum(talk) as talk_s,
             sum(s) + coalesce(sum(gap) filter (where gap <= extract(epoch from c_pause)), 0) as active_s,
             count(*) filter (where gap > extract(epoch from c_pause) and not almoco) as pausas,
             coalesce(sum(gap) filter (where gap > extract(epoch from c_pause) and not almoco), 0) as pausas_s,
             max(prev) filter (where almoco) as almoco_de, max(ini) filter (where almoco) as almoco_ate,
             coalesce(sum(gap) filter (where almoco), 0) as almoco_s,
             jsonb_agg(jsonb_build_object('de', to_char(prev at time zone 'Europe/Lisbon', 'HH24:MI'),
                                          'ate', to_char(ini at time zone 'Europe/Lisbon', 'HH24:MI'), 's', round(gap)) order by ini)
               filter (where gap > extract(epoch from c_pause) and not almoco) as pausas_lista
        from g group by author_id, dia
    ),
    pc as (
      select author_id, client_id, count(*) as chamadas, count(*) filter (where atendida) as atendidas,
             count(*) filter (where conversa) as conversas, count(distinct lead_id) as leads, sum(talk) as talk_s
        from c group by author_id, client_id
    ),
    pcs as (
      select pc.*, pc.talk_s / nullif(sum(pc.talk_s) over (partition by pc.author_id), 0) as talk_share from pc
    ),
    pm as (
      select pz.user_id, pz.motivo, count(*) as n,
             sum(extract(epoch from (coalesce(pz.fim, now()) - pz.inicio))) as s,
             count(*) filter (where pz.fim is null) as abertas
        from public.lead_pausas pz
       where pz.inicio >= v_d1::timestamp at time zone 'Europe/Lisbon'
         and pz.inicio < (v_d2 + 1)::timestamp at time zone 'Europe/Lisbon'
       group by pz.user_id, pz.motivo
    )
    select jsonb_build_object(
      'from', v_d1, 'to', v_d2, 'pause_min', 10, 'workday_h', 8,
      'days', (select coalesce(jsonb_agg(jsonb_build_object(
                 'user_id', d.author_id, 'name', p.full_name, 'dia', d.dia, 'em_curso', d.dia = v_today,
                 'primeira', to_char(d.primeira at time zone 'Europe/Lisbon', 'HH24:MI'),
                 'ultima', to_char(d.ultima at time zone 'Europe/Lisbon', 'HH24:MI'),
                 'chamadas', d.chamadas, 'atendidas', d.atendidas, 'conversas', d.conversas,
                 'phone_s', round(d.phone_s), 'talk_s', round(d.talk_s), 'active_s', round(d.active_s), 'pausas', d.pausas, 'pausas_s', round(d.pausas_s), 'pausas_lista', coalesce(d.pausas_lista, '[]'::jsonb),
                 'almoco_de', to_char(d.almoco_de at time zone 'Europe/Lisbon', 'HH24:MI'),
                 'almoco_ate', to_char(d.almoco_ate at time zone 'Europe/Lisbon', 'HH24:MI'), 'almoco_s', round(d.almoco_s),
                 'ocupacao', round(d.active_s / c_workday, 3)) order by p.full_name, d.dia desc), '[]'::jsonb)
                 from d join public.profiles p on p.id = d.author_id),
      'per_user', (select coalesce(jsonb_agg(jsonb_build_object(
                 'user_id', x.author_id, 'name', p.full_name, 'dias', x.dias, 'chamadas', x.chamadas, 'conversas', x.conversas,
                 'phone_s', round(x.phone_s), 'talk_s', round(x.talk_s), 'active_s', round(x.active_s),
                 'active_day_s', round(x.active_s / x.dias), 'phone_day_s', round(x.phone_s / x.dias), 'talk_day_s', round(x.talk_s / x.dias),
                 'clientes', (select count(distinct pc.client_id) from pc where pc.author_id = x.author_id and pc.client_id is not null),
                 'ocupacao', round(x.active_s / x.dias / c_workday, 3)) order by p.full_name), '[]'::jsonb)
                 -- O dia de hoje ainda não acabou: só entra nas médias se o período for só hoje.
                 from (select author_id, count(*) dias, sum(chamadas) chamadas, sum(conversas) conversas,
                              sum(phone_s) phone_s, sum(talk_s) talk_s, sum(active_s) active_s from d
                        where d.dia < v_today or v_d1 = v_today group by author_id) x
                 join public.profiles p on p.id = x.author_id),
      'per_client', (select coalesce(jsonb_agg(jsonb_build_object(
                 'user_id', pc.author_id, 'name', p.full_name, 'client_id', pc.client_id, 'client', coalesce(cl.name, 'Sem cliente'),
                 'chamadas', pc.chamadas, 'atendidas', pc.atendidas, 'conversas', pc.conversas, 'leads', pc.leads,
                 'talk_s', round(pc.talk_s),
                 'talk_share', round(pc.talk_share, 3))
                 order by p.full_name, pc.talk_s desc, pc.chamadas desc), '[]'::jsonb)
                 from pcs pc join public.profiles p on p.id = pc.author_id left join public.clients cl on cl.id = pc.client_id),
      'pausas_motivo', (select coalesce(jsonb_agg(jsonb_build_object(
                 'user_id', pm.user_id, 'name', p.full_name, 'motivo', pm.motivo, 'n', pm.n, 's', round(pm.s), 'abertas', pm.abertas)
                 order by p.full_name, pm.s desc), '[]'::jsonb)
                 from pm join public.profiles p on p.id = pm.user_id)
    )
  );
end;
$$;
