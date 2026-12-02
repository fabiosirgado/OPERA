-- Dashboard OPERA, quadro do MRR: MRR em entrega + A entrar = MRR contratado.
-- A entrar = contratos fechados até ao fim do período cuja lead ainda está em Closed ou Em Onboarding (sem serviços únicos).
-- O pipeline deixa de contar serviços únicos no MRR a entrar.
do $$
declare
  d text;
  a_entrar text := 'from par, opera_contratos c join leads l on l.id = c.lead_id join lead_stages s on s.id = l.stage_id '
    || 'where s.name in (''Closed'',''Em Onboarding'') and c.estado <> ''cancelado'' and not c.servico_unico '
    || 'and c.valor_total is not null and coalesce(c.data_fecho, par.f) <= par.f';
  pares text[][] := array[
    ['(select coalesce(sum(mensal),0) from perdidos where fim_real between par.i and par.f)::float8 mrr_perdido',
     '(select coalesce(sum(mensal),0) from perdidos where fim_real between par.i and par.f)::float8 mrr_perdido, '
     || '(select coalesce(sum(c.valor_total / c.duracao_meses),0) ' || a_entrar || ')::float8 mrr_a_entrar, '
     || '(select count(distinct lower(c.cliente)) ' || a_entrar || ')::int clientes_a_entrar'],
    ['d as ( select r.*, ',
     'd as ( select r.*, r.mrr_fim + r.mrr_a_entrar mrr_contratado, '],
    ['  union all select ''perdidos'', lead_id, cliente, fim_real,',
     '  union all select ''a_entrar'', c.lead_id, c.cliente, c.data_fecho, c.servico, c.valor_total / c.duracao_meses, ''por mês · '' || s.name '
     || a_entrar || E'\n  union all select ''perdidos'', lead_id, cliente, fim_real,'],
    ['(c.valor_total / c.duracao_meses)::float8 mensal, c.data_fecho::text data_fecho',
     '(case when not c.servico_unico then c.valor_total / c.duracao_meses end)::float8 mensal, c.data_fecho::text data_fecho']
  ];
  i int;
  n int;
begin
  d := pg_get_functiondef('public.opera_admin_dados(date,date)'::regprocedure);
  for i in 1 .. array_length(pares, 1) loop
    n := (length(d) - length(replace(d, pares[i][1], ''))) / length(pares[i][1]);
    if n <> 1 then
      raise exception 'Troço % encontrado % vezes (esperado 1).', i, n;
    end if;
    d := replace(d, pares[i][1], pares[i][2]);
  end loop;
  execute d;
end $$;
