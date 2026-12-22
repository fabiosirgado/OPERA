-- As referências entre investidores e consultores não têm valor cobrado.
alter table public.match_config alter column referencia_valor set default 0;
update public.match_config set referencia_valor = 0;
do $$
declare v text := pg_get_functiondef('public.match_config_guardar(boolean, integer, integer, numeric, numeric)'::regprocedure);
begin
  if position('p_referencia_valor numeric DEFAULT 100' in v) = 0 then raise exception 'match_config_guardar não está como se esperava.'; end if;
  execute replace(v, 'p_referencia_valor numeric DEFAULT 100', 'p_referencia_valor numeric DEFAULT 0');
end $$;
