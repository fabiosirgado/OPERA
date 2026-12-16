-- Dashboard de Setting: os clientes internos (OPERA) não entram nos totais de "Todos os de setting" nem na comparação
-- entre clientes. Continuam na lista e podem ser vistos sozinhos, escolhendo-os no filtro de cliente.
do $$
declare
  alvos text[][] := array[
    [$a$public.leads_setting_dashboard(uuid,uuid,text,date,date,text)$a$,
     $a$     where c.service_type = 'setting' and c.leads_enabled and (p_client is null or c.id = p_client) and private.leads_gestor_ve(c.id)
  ),$a$,
     $a$     where c.service_type = 'setting' and c.leads_enabled and (p_client is null or c.id = p_client) and private.leads_gestor_ve(c.id)
       and (p_client is not null or not c.leads_internal)
  ),$a$],
    [$a$public.leads_setting_dashboard(uuid,uuid,text,date,date,text)$a$,
     $a$'clientes', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'color', color) order by name), '[]'::jsonb) from cl),$a$,
     $a$'clientes', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'color', c.color) order by c.name), '[]'::jsonb)
                    from public.clients c
                   where c.service_type = 'setting' and c.leads_enabled and (p_client is null or c.id = p_client) and private.leads_gestor_ve(c.id)),$a$]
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
