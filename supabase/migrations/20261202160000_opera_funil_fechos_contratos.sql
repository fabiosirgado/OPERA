-- Funil do dashboard OPERA:
-- 1) Fechos = contratos novos fechados no período (um cliente com 2 contratos conta 2).
-- 2) Leads com R1 ou R2 no período = mudou para R1/R2 no período, ou teve reunião no período (até agora, não cancelada),
--    ou fechou no período. Conversão R1 → fecho = clientes fechados / essa base (fica sempre entre 0% e 100%).
-- 3) A lista "Clientes fechados" mostra uma linha por contrato.
do $$
declare
  d text;
  procedure_name text := 'public.opera_admin_dados(date,date)';
  pares text[][] := array[
    -- novas CTEs antes de r
    [', r as ( select par.i::text inicio',
     ', fech as ( select coalesce(lead_id::text, lower(cliente)) k from novos union select f.lead_id::text from fecho f, par where f.dia between par.i and par.f ), '
     || 'base as ( select lead_id::text k from ev, par where fase in (''R1'',''R2'') and dia between par.i and par.f '
     || 'union select t.lead_id::text from lead_tasks t join leads l on l.id = t.lead_id, par where t.type = ''meeting'' and t.canceled_at is null and not coalesce(t.missed, false) '
     || 'and l.client_id in (select id from clients where leads_internal) and (t.due_at at time zone ''Europe/Lisbon'')::date between par.i and par.f and t.due_at <= now() '
     || 'union select k from fech ), r as ( select par.i::text inicio'],
    ['(select count(*) from fecho where dia between par.i and par.f)::int fechos',
     '(select count(*) from novos)::int fechos, (select count(*) from fech)::int clientes_fechados'],
    ['(select count(distinct lead_id) from ev where fase in (''R1'',''R2'') and dia between par.i and par.f)::int r1_total',
     '(select count(*) from base)::int r1_total'],
    ['r.fechos::float8 / nullif(r.r1_total, 0) conv_r1_fecho',
     'r.clientes_fechados::float8 / nullif(r.r1_total, 0) conv_r1_fecho'],
    ['r.fechos::float8 / nullif(r.r2, 0) conv_r2_fecho',
     'r.clientes_fechados::float8 / nullif(r.r2, 0) conv_r2_fecho'],
    -- lista: uma linha por contrato nos fechos
    ['select ''R1'' etapa, lead_id, min(dia) dia from ev, par where fase = ''R1''',
     'select ''R1'' etapa, lead_id, min(dia) dia, null::uuid cid from ev, par where fase = ''R1'''],
    ['select ''R2'', lead_id, min(dia) from ev, par where fase = ''R2''',
     'select ''R2'', lead_id, min(dia), null::uuid from ev, par where fase = ''R2'''],
    ['select ''Fecho'', lead_id, dia from ( select lead_id, min(dia) dia from ev where fase in (''Closed'',''Em Onboarding'',''Entrega de serviço'') group by lead_id ) x, par where x.dia between par.i and par.f )',
     'select ''Fecho'', c.lead_id, c.data_fecho, c.id from opera_contratos c, par where c.origem in (''automatico'',''manual'') and c.estado <> ''cancelado'' and c.lead_id is not null and c.data_fecho between par.i and par.f )'],
    ['select lista.etapa || '':'' || lista.lead_id::text chave',
     'select lista.etapa || '':'' || coalesce(lista.cid, lista.lead_id)::text chave'],
    ['where oc.lead_id = lista.lead_id and oc.estado <> ''cancelado'' order by oc.created_at desc limit 1',
     'where oc.id = lista.cid or (lista.cid is null and oc.lead_id = lista.lead_id and oc.estado <> ''cancelado'') order by oc.created_at desc limit 1']
  ];
  i int;
  n int;
begin
  d := pg_get_functiondef(procedure_name::regprocedure);
  for i in 1 .. array_length(pares, 1) loop
    n := (length(d) - length(replace(d, pares[i][1], ''))) / length(pares[i][1]);
    if n <> 1 then
      raise exception 'Troço % encontrado % vezes (esperado 1).', i, n;
    end if;
    d := replace(d, pares[i][1], pares[i][2]);
  end loop;
  execute d;
end $$;
