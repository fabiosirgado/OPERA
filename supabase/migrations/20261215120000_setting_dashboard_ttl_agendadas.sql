-- Dashboard de Setting mais fiel à realidade:
-- 1) Reuniões agendadas: passam a contar também as leads que vão diretamente para uma etapa de reunião do cliente
--    (R1, R2, compareceu, fechado...) sem passar por "Lead Qualificada". Etapas de nutrição/reativação (posição 90+ sem
--    resultado) e "Referências" não contam. Por semana e "lead a reunião" usam a primeira marcação de cada lead.
-- 2) Time to Lead: as leads Meta/Imóveis ainda sem contacto deixam de ficar de fora; contam com o tempo que já esperaram.
--    O primeiro contacto é a primeira chamada ou a primeira mensagem de WhatsApp enviada. Novo campo ttl.sem_contacto.
--    Leads desqualificadas sem nunca terem sido contactadas (lixo, duplicados) não entram.
-- 3) Próximas reuniões: todas as leads com reunião marcada no futuro, em qualquer etapa (exceto desqualificadas).
do $$
declare
  alvos text[][] := array[
    [$a$public.leads_setting_dashboard(uuid,uuid,text,date,date,text)$a$,
     $a$    select s.id, s.client_id, s.outcome from public.lead_stages s where s.client_id in (select id from cl) and s.outcome is not null
  ),$a$,
     $a$    select s.id, s.client_id, s.outcome from public.lead_stages s where s.client_id in (select id from cl) and s.outcome is not null
  ),
  ag_st as (
    -- Reunião agendada: Lead Qualificada ou uma etapa de reunião do cliente (há equipas que passam logo para R1).
    select v_qual as id
    union
    select s.id from public.lead_stages s
     where s.client_id in (select id from cl) and s.position > 50
       and (s.outcome is not null or (s.position < 90 and s.name !~* '^\s*refer'))
  ),$a$],
    [$a$public.leads_setting_dashboard(uuid,uuid,text,date,date,text)$a$,
     $a$(e.type = 'stage' and (e.to_stage_id in (v_qual, v_desq) or e.to_stage_id in (select id from out_st))))$a$,
     $a$(e.type = 'stage' and (e.to_stage_id in (v_qual, v_desq) or e.to_stage_id in (select id from out_st)
                                     or e.to_stage_id in (select id from ag_st))))$a$],
    [$a$public.leads_setting_dashboard(uuid,uuid,text,date,date,text)$a$,
     $a$exists (select 1 from ev where ev.lead_id = lf.id and ev.type = 'stage' and ev.to_stage_id = v_qual) as agendada,$a$,
     $a$exists (select 1 from ev join ag_st a on a.id = ev.to_stage_id where ev.lead_id = lf.id and ev.type = 'stage') as agendada,$a$],
    [$a$public.leads_setting_dashboard(uuid,uuid,text,date,date,text)$a$,
     $a$    select percentile_cont(0.5) within group (order by public.leads_business_minutes(created_at, first_call_at)) as mediana,
           count(*) as n,
           count(*) filter (where public.leads_business_minutes(created_at, first_call_at) <= v_target) as no_objetivo
      from lf where entry_stage in ('meta', 'imoveis') and first_call_at is not null and created_at >= v_from and created_at < v_to$a$,
     $a$    -- Leads sem contacto contam com o tempo que já esperaram, em vez de ficarem de fora.
    select percentile_cont(0.5) within group (order by m) as mediana,
           count(*) as n,
           count(*) filter (where contactada and m <= v_target) as no_objetivo,
           count(*) filter (where not contactada) as sem_contacto
      from (select x.contacto is not null as contactada,
                   public.leads_business_minutes(x.created_at, coalesce(x.contacto, least(now(), v_to))) as m
              from (select lf.created_at, lf.stage_id,
                           least(lf.first_call_at, (select min(e.created_at) from public.lead_events e
                                                     where e.lead_id = lf.id and e.type = 'whatsapp' and e.meta ->> 'direcao' = 'out')) as contacto
                      from lf where lf.entry_stage in ('meta', 'imoveis') and lf.created_at >= v_from and lf.created_at < v_to) x
             where x.contacto is not null or x.stage_id is distinct from v_desq) y$a$],
    [$a$public.leads_setting_dashboard(uuid,uuid,text,date,date,text)$a$,
     $a$'no_objetivo', no_objetivo, 'objetivo', v_target) from ttl),$a$,
     $a$'no_objetivo', no_objetivo, 'sem_contacto', sem_contacto, 'objetivo', v_target) from ttl),$a$],
    [$a$public.leads_setting_dashboard(uuid,uuid,text,date,date,text)$a$,
     $a$    select date_trunc('week', ev.created_at at time zone 'Europe/Lisbon')::date as semana, count(distinct ev.lead_id) as n
      from ev where ev.type = 'stage' and ev.to_stage_id = v_qual group by 1$a$,
     $a$    select date_trunc('week', p.primeira at time zone 'Europe/Lisbon')::date as semana, count(*) as n
      from (select ev.lead_id, min(ev.created_at) as primeira from ev join ag_st a on a.id = ev.to_stage_id
             where ev.type = 'stage' group by ev.lead_id) p group by 1$a$],
    [$a$public.leads_setting_dashboard(uuid,uuid,text,date,date,text)$a$,
     $a$      from (select lead_id, min(created_at) as primeira from ev where type = 'stage' and to_stage_id = v_qual group by lead_id) x$a$,
     $a$      from (select ev.lead_id, min(ev.created_at) as primeira from ev join ag_st a on a.id = ev.to_stage_id
             where ev.type = 'stage' group by ev.lead_id) x$a$],
    [$a$public.leads_setting_dashboard(uuid,uuid,text,date,date,text)$a$,
     $a$from (select * from lf where stage_id = v_qual and meeting_at >= now() order by meeting_at limit 20) x),$a$,
     $a$from (select * from lf where stage_id is distinct from v_desq and meeting_at >= now() order by meeting_at limit 20) x),$a$]
  ];
  i int; d text; n int;
begin
  for i in 1 .. array_length(alvos, 1) loop
    d := pg_get_functiondef(alvos[i][1]::regprocedure);
    n := (length(d) - length(replace(d, alvos[i][2], ''))) / length(alvos[i][2]);
    if n <> 1 then raise exception 'Troço % encontrado % vezes (esperado 1).', i, n; end if;
    execute replace(d, alvos[i][2], alvos[i][3]);
  end loop;
end $$;
