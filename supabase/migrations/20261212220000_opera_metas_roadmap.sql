-- Metas 2027: acrescenta o MRR real no fim de cada mês, para a linha "real" do roadmap no Dashboard Admin.

create or replace function public.opera_admin_metas(p_ano int default 2027) returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
declare
  v_ini date := make_date(p_ano, 1, 1);
  v_ate date := least(current_date, make_date(p_ano, 12, 31));
  x record;
  v_fat numeric := 0;
  v_rec numeric := 0;
  v_res numeric := 0;
  v_lib numeric := 0;
  v_contratada numeric;
  v_saldo numeric;
  v_saldo_data date;
  v_fixos numeric;
  v_mrr numeric;
  v_clientes int;
  v_clientes_rec int;
  v_gls int;
  v_mrr_meses jsonb;
begin
  if private.opera_nivel() is distinct from 'total' then raise exception 'Sem acesso às metas.'; end if;

  if v_ate >= v_ini then
    select * into x from opera_pnl(v_ini, v_ate);
    v_fat := coalesce(x.faturacao, 0);
    v_rec := coalesce(x.receita, 0);
    v_res := v_rec - coalesce(x.custos_entrega, 0) - coalesce(x.custos_aquisicao, 0) - coalesce(x.custos_outros, 0);
    select coalesce(sum(valor_mensal), 0) into v_lib
      from opera_custos where meta_libertar and tipo = 'pontual' and inicio between v_ini and v_ate;
  end if;

  select coalesce(sum(p.valor), 0) into v_contratada
    from opera_pagamentos p join opera_contratos c on c.id = p.contrato_id
   where p.estado <> 'cancelado' and c.estado <> 'cancelado' and extract(year from p.data_prevista) = p_ano;

  select valor, data into v_saldo, v_saldo_data from opera_saldo order by data desc, created_at desc limit 1;

  select coalesce(sum(valor_mensal), 0) into v_fixos
    from opera_custos where tipo = 'mensal' and not meta_libertar
     and inicio <= current_date and (fim is null or fim >= current_date);

  select coalesce(sum(valor_total / duracao_meses) filter (where not servico_unico), 0),
         count(distinct lower(cliente)),
         count(distinct lower(cliente)) filter (where not servico_unico)
    into v_mrr, v_clientes, v_clientes_rec
    from opera_contratos_metricas
   where estado = 'ativo' and current_date between data_inicio and fim_previsto;

  -- GL em funções hoje: custos mensais ativos ou pontuais deste mês cujo nome começa por "Gestor de Leads".
  select count(*) into v_gls from opera_custos
   where descricao ilike 'Gestor de Leads%'
     and ((tipo = 'mensal' and inicio <= current_date and (fim is null or fim >= current_date))
       or (tipo = 'pontual' and date_trunc('month', inicio) = date_trunc('month', current_date)));

  -- MRR real no fim de cada mês do ano (no mês atual, o de hoje; meses futuros ficam a null).
  select jsonb_agg(v order by m) into v_mrr_meses from (
    select m, case when make_date(p_ano, m, 1) > current_date then null else (
      select coalesce(sum(valor_total / duracao_meses), 0)::float8 from opera_contratos_metricas
       where estado not in ('cancelado', 'incompleto') and not servico_unico
         and data_inicio <= least((make_date(p_ano, m, 1) + interval '1 month - 1 day')::date, current_date)
         and fim_previsto >= least((make_date(p_ano, m, 1) + interval '1 month - 1 day')::date, current_date)
    ) end v
    from generate_series(1, 12) m
  ) z;

  return jsonb_build_object('metas', jsonb_build_array(jsonb_build_object(
    'ano', p_ano,
    'ate', v_ate,
    'faturacao', v_fat::float8,
    'faturacao_contratada', v_contratada::float8,
    'receita', v_rec::float8,
    'resultado', v_res::float8,
    'pago_com_libertado', v_lib::float8,
    'libertado', (v_res + v_lib)::float8,
    'saldo', v_saldo::float8,
    'saldo_data', v_saldo_data,
    'custos_fixos', v_fixos::float8,
    'meses_caixa', case when v_fixos > 0 and v_saldo is not null then (v_saldo / v_fixos)::float8 end,
    'mrr', v_mrr::float8,
    'clientes', v_clientes,
    'gls', v_gls,
    'mrr_meses', v_mrr_meses,
    'clientes_por_gl', case when v_gls > 0 then (v_clientes::float8 / v_gls) end,
    'ticket_medio', case when v_clientes_rec > 0 then (v_mrr / v_clientes_rec)::float8 end
  )));
end $fn$;
