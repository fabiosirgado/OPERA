-- A pergunta "O que mais valorizas?" passa a aceitar várias opções (guardadas separadas por "; "),
-- por isso o limite do campo sobe de 120 para 400 caracteres.
do $mig$
declare
  d text := pg_get_functiondef('public.opera_nps_detalhe(uuid,text,text,text,boolean)'::regprocedure);
  a text := 'left(trim(p_valoriza), 120)';
begin
  if strpos(d, 'left(trim(p_valoriza), 400)') > 0 then return; end if;
  if strpos(d, a) = 0 then raise exception 'opera_nps_detalhe não tem o limite esperado; nada foi alterado.'; end if;
  execute replace(d, a, 'left(trim(p_valoriza), 400)');
end
$mig$;
