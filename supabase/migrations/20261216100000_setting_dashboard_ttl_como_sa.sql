-- Dashboard de Setting: o Time to Lead segue exatamente as regras do dashboard do OPERA Leads (Sales Assistant):
-- só leads Meta/Imóveis com primeira chamada registada, sem importadas, em minutos de trabalho
-- (leads_business_minutes). Leads ainda sem chamada não entram na mediana. Desfaz a contagem "sem contacto"
-- da migração 20261215120000 (as reuniões agendadas dessa migração mantêm-se).
do $$
declare
  alvos text[][] := array[
    [$a$public.leads_setting_dashboard(uuid,uuid,text,date,date,text)$a$,
     $a$l.qualification, l.meeting_with, l.meeting_link, l.reschedules,$a$,
     $a$l.qualification, l.meeting_with, l.meeting_link, l.reschedules, l.imported,$a$],
    [$a$public.leads_setting_dashboard(uuid,uuid,text,date,date,text)$a$,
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
             where x.contacto is not null or x.stage_id is distinct from v_desq) y$a$,
     $a$    -- Mesmas regras do dashboard do OPERA Leads: Meta/Imóveis com primeira chamada, sem importadas, minutos de trabalho.
    select percentile_cont(0.5) within group (order by m) as mediana,
           count(*) as n,
           count(*) filter (where m <= v_target) as no_objetivo
      from (select public.leads_business_minutes(lf.created_at, lf.first_call_at) as m
              from lf where lf.entry_stage in ('meta', 'imoveis') and lf.first_call_at is not null and not lf.imported
               and lf.created_at >= v_from and lf.created_at < v_to) y$a$],
    [$a$public.leads_setting_dashboard(uuid,uuid,text,date,date,text)$a$,
     $a$'no_objetivo', no_objetivo, 'sem_contacto', sem_contacto, 'objetivo', v_target) from ttl),$a$,
     $a$'no_objetivo', no_objetivo, 'objetivo', v_target) from ttl),$a$]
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
