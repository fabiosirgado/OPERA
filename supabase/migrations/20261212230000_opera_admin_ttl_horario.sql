-- Dashboard Admin: o Time to Lead passa a contar como no OPERA Leads, só em minutos de trabalho
-- (segunda a sexta, 9:30 às 19:00, sem feriados, função leads_business_minutes) e só para leads novas
-- de Meta e imóveis de clientes ativos, sem importadas. Antes contava o tempo de relógio (noites e fins de
-- semana incluídos) e todas as leads que não eram de BD, por isso dava medianas de horas.
-- Muda o gráfico semanal (ttl_semanal, usado no Resumo e nas Metas 2027) e a tabela da Operação.
do $mig$
declare
  d text := pg_get_functiondef('public.opera_admin_dados(date,date)'::regprocedure);
  a_old text := $s$extract(epoch from (l.first_call_at - l.created_at)) / 60 ttl_min from leads l join clients c on c.id = l.client_id where not c.leads_internal and l.created_at >= date_trunc('week', current_date) - interval '7 weeks' and coalesce(l.entry_stage,'') <> 'bd' )$s$;
  a_new text := $s$case when l.first_call_at is not null then public.leads_business_minutes(l.created_at, l.first_call_at) end ttl_min from leads l join clients c on c.id = l.client_id where c.leads_enabled and c.leads_status = 'ativo' and not c.leads_internal and not l.imported and l.created_at >= date_trunc('week', current_date) - interval '7 weeks' and l.entry_stage in ('meta', 'imoveis') )$s$;
  b_old text := $s$case when count(n.semana) = 0 then null else (count(*) filter (where n.ttl_min <= 15))::float8 / count(n.semana) end pct_ttl_15$s$;
  b_new text := $s$case when count(n.ttl_min) = 0 then null else (count(*) filter (where n.ttl_min <= 15))::float8 / count(n.ttl_min) end pct_ttl_15$s$;
  c_old text := $s$extract(epoch from (l.first_call_at - l.created_at)) / 60 ttl_min from leads l, par where l.client_id in (select id from cl) and l.created_at::date between par.i and par.f and coalesce(l.entry_stage,'') <> 'bd' )$s$;
  c_new text := $s$case when l.first_call_at is not null then public.leads_business_minutes(l.created_at, l.first_call_at) end ttl_min from leads l, par where l.client_id in (select id from cl) and not l.imported and l.created_at::date between par.i and par.f and l.entry_stage in ('meta', 'imoveis') )$s$;
begin
  if strpos(d, a_old) = 0 or strpos(d, b_old) = 0 or strpos(d, c_old) = 0 then
    raise exception 'opera_admin_dados não tem o texto esperado do Time to Lead; nada foi alterado.';
  end if;
  d := replace(replace(replace(d, a_old, a_new), b_old, b_new), c_old, c_new);
  execute d;
end
$mig$;
