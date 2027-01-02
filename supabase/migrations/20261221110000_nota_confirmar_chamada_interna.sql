-- A nota automática "Confirmar a chamada" (número que existe em mais de um cliente) diz os nomes dos outros clientes:
-- passa a ser interna (e por isso não afixada), só para a equipa OPERA. Também não segue nos webhooks dos clientes. As que já existem ficam internas.
do $$
declare
  alvos text[][] := array[
    array['public.leads_cloudtalk_call_ended(jsonb)',
$a$    insert into public.lead_events (lead_id, type, title, body, pinned, author_id)
    values (v_lead, 'note', 'Confirmar a chamada',$a$,
$a$    insert into public.lead_events (lead_id, type, title, body, pinned, author_id, internal)
    values (v_lead, 'note', 'Confirmar a chamada',$a$],
    array['public.leads_cloudtalk_call_ended(jsonb)',
$a$Confirma que é a lead certa.',
            true, null);$a$,
$a$Confirma que é a lead certa.',
            false, null, true);$a$]
  ];
  i int; def text; n int;
begin
  for i in 1 .. array_length(alvos, 1) loop
    def := pg_get_functiondef(alvos[i][1]::regprocedure);
    n := (length(def) - length(replace(def, alvos[i][2], ''))) / length(alvos[i][2]);
    if n <> 1 then raise exception 'Trecho % encontrado % vezes', i, n; end if;
    execute replace(def, alvos[i][2], alvos[i][3]);
  end loop;
end $$;

update public.lead_events set internal = true, pinned = false
 where type = 'note' and title = 'Confirmar a chamada' and author_id is null and not internal
   and body like 'Este número também existe em:%';
