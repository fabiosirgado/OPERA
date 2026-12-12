-- O horário de trabalho do Time to Lead passa a ser das 9:30 às 18:30 (antes 19:00), segunda a sexta, sem feriados.
-- Muda em toda a OPERA de uma vez: dashboard do OPERA Leads, dashboard de setting e Dashboard Admin usam esta função.
create or replace function public.leads_business_minutes(p_from timestamptz, p_to timestamptz) returns numeric
language sql immutable security definer set search_path = '' as $$
  select case when p_from is null or p_to is null or p_to <= p_from then 0 else coalesce((
    select sum(greatest(0, extract(epoch from (
             least(p_to, (d + time '18:30') at time zone 'Europe/Lisbon')
             - greatest(p_from, (d + time '09:30') at time zone 'Europe/Lisbon'))) / 60.0))
      from generate_series((p_from at time zone 'Europe/Lisbon')::date, (p_to at time zone 'Europe/Lisbon')::date, interval '1 day') g(dd)
      cross join lateral (select g.dd::date as d) x
     where private.leads_is_workday(x.d)), 0)::numeric end;
$$;
revoke execute on function public.leads_business_minutes(timestamptz, timestamptz) from public, anon;
grant execute on function public.leads_business_minutes(timestamptz, timestamptz) to authenticated;
