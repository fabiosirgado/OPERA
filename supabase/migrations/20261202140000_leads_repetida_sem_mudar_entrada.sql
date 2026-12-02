-- Lead repetida: atualiza a lead existente (volta a nova e muda de etapa), sem mexer na etapa de entrada.
-- A etapa de entrada não pode mudar (leads_before_write); antes, o pedido repetido dava erro e a lead perdia-se.
do $$
declare d text;
begin
  d := pg_get_functiondef('private.leads_inbound_apply(bigint)'::regprocedure);
  d := regexp_replace(d, E',\\s*\\n\\s*entry_stage = case when v_moved then v_entry else entry_stage end', '');
  execute d;
  d := pg_get_functiondef('public.leads_api_create(uuid,jsonb)'::regprocedure);
  d := regexp_replace(d, E',\\s*\\n\\s*entry_stage = case when v_moved then v_entry else entry_stage end', '');
  execute d;
  if position('entry_stage = case' in pg_get_functiondef('private.leads_inbound_apply(bigint)'::regprocedure)) > 0
     or position('entry_stage = case' in pg_get_functiondef('public.leads_api_create(uuid,jsonb)'::regprocedure)) > 0 then
    raise exception 'Correção não aplicada.';
  end if;
end $$;
