-- Dashboards (OPERA Leads e Setting): em "Todos", os clientes internos (OPERA) só ficam de fora quando quem está a ver
-- também gere outros clientes. Quem só gere a OPERA (ex.: uma gestora interna) via o dashboard em branco.
do $$
declare
  alvos text[][] := array[
    [$a$public.leads_dashboard(uuid,text,date,date)$a$,
     $a$       and (c.id = p_client or (p_client is null and not c.leads_internal)) and private.leads_gestor_ve(c.id)$a$,
     $a$       and (c.id = p_client or (p_client is null and (not c.leads_internal
            or not exists (select 1 from public.clients c2 where c2.leads_enabled and c2.leads_status = 'ativo'
                                                            and not c2.leads_internal and private.leads_gestor_ve(c2.id)))))
       and private.leads_gestor_ve(c.id)$a$],
    [$a$public.leads_setting_dashboard(uuid,uuid,text,date,date,text)$a$,
     $a$       and (p_client is not null or not c.leads_internal)$a$,
     $a$       and (p_client is not null or not c.leads_internal
            or not exists (select 1 from public.clients c2 where c2.service_type = 'setting' and c2.leads_enabled
                                                            and not c2.leads_internal and private.leads_gestor_ve(c2.id)))$a$]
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
