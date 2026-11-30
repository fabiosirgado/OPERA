-- OPERA Leads, ecrã Hoje: escolher o período das tarefas (pedido do Fábio, 2026-11-30).
-- Antes mostrava sempre as atrasadas e as de hoje e amanhã. Agora recebe o fim do período (p_to) e, num período
-- personalizado, também o início (p_from). Sem p_to fica como antes (até ao fim de amanhã).
-- As atrasadas aparecem sempre que o período começa hoje ou antes (sem p_from, ou p_from até ao fim de hoje).
drop function if exists public.leads_today(uuid, text);

create function public.leads_today(p_client uuid default null, p_q text default null,
                                   p_to timestamptz default null, p_from timestamptz default null)
returns table (task_id uuid, task_type text, due_at timestamptz, task_note text, lead_id uuid, lead_name text,
               phone text, interest text, client_name text, client_color text, stage_name text)
language plpgsql stable security definer set search_path to 'public' as $function$
declare
  v_sel constant text := 'select t.id, t.type, t.due_at, t.note, l.id, l.name, l.phone, l.interest, c.name, c.color, s.name
       from public.lead_tasks t
       join public.leads l on l.id = t.lead_id
       join public.clients c on c.id = l.client_id
       join public.lead_stages s on s.id = l.stage_id
      where t.done_at is null and t.canceled_at is null and ';
  v_filter text := private.leads_filter_sql(p_client, null, p_q, false);
  v_end_today timestamptz := (date_trunc('day', now() at time zone 'Europe/Lisbon') + interval '1 day') at time zone 'Europe/Lisbon';
  v_to timestamptz := coalesce(p_to, (date_trunc('day', now() at time zone 'Europe/Lisbon') + interval '2 days') at time zone 'Europe/Lisbon');
  v_from timestamptz := greatest(coalesce(p_from, now()), now());
  v_late boolean := p_from is null or p_from < v_end_today;
begin
  if v_to - coalesce(p_from, now()) > interval '400 days' then raise exception 'O período máximo é de um ano.'; end if;
  return query execute
    'select * from ((' || v_sel || '$7 and t.due_at < now() and ' || v_filter || ' order by t.due_at limit 500)
      union all (' || v_sel || 't.due_at >= $8 and t.due_at < $6 and ' || v_filter || ' order by t.due_at limit 2000)) x
      order by 3'
    using p_client, null::uuid, private.leads_like_escape(lower(trim(p_q))),
          regexp_replace(regexp_replace(coalesce(p_q, ''), '\D', '', 'g'), '^351', ''), auth.uid(),
          v_to, v_late, v_from;
end;
$function$;

revoke execute on function public.leads_today(uuid, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.leads_today(uuid, text, timestamptz, timestamptz) to authenticated, service_role;
