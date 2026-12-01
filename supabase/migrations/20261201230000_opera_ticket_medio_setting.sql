-- Dashboard Admin, separador Comercial: ticket médio do OPERA Setting (pedido do Fábio, 2026-12-01).
-- Mesmas regras do ticket médio SA e BO: contratos novos com data de fecho no período, em valor mensal
-- (valor do pack a dividir pelos meses). Devolve também o nº de contratos usado na média.

do $do$
declare d text; n int;
  sig regprocedure := 'public.opera_admin_dados(date,date)'::regprocedure;
  old1 constant text := $a$(select count(valor_total) from novos where servico = 'BO')::int ticket_n_bo,$a$;
  new1 constant text := $a$(select count(valor_total) from novos where servico = 'BO')::int ticket_n_bo, (select avg(valor_total / nullif(duracao_meses, 0)) from novos where servico = 'SETTING')::float8 ticket_medio_setting, (select count(valor_total) from novos where servico = 'SETTING')::int ticket_n_setting,$a$;
begin
  d := pg_get_functiondef(sig);
  n := length(d);
  d := replace(d, old1, new1);
  if length(d) - n <> length(new1) - length(old1) then
    raise exception 'opera_admin_dados: substituição falhou (%)', length(d) - n;
  end if;
  execute d;
end;
$do$;
