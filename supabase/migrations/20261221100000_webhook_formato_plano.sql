-- Webhooks de saída: formato "plano" (campos simples ao nível de topo), pedido pela Ignite para o GHL.
-- O formato "opera" (o atual) não muda: o webhook do João Marafuz continua a receber exatamente o mesmo.
-- O formato plano também recebe: todas as mudanças de etapa (incluindo R1, R2...), resultados de chamada e tarefas novas.

alter table public.lead_webhooks add column if not exists format text not null default 'opera';
alter table public.lead_webhooks drop constraint if exists lead_webhooks_format_check;
alter table public.lead_webhooks add constraint lead_webhooks_format_check check (format in ('opera', 'plano'));

create or replace function private.leads_webhook_enqueue(p_lead uuid, p_event text, p_data jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_l public.leads; v_w public.lead_webhooks; v_id bigint;
begin
  if current_setting('opera.api_origin', true) = '1' then return; end if;
  select * into v_l from public.leads where id = p_lead;
  if v_l.id is null or v_l.anonymized then return; end if;
  select * into v_w from public.lead_webhooks where client_id = v_l.client_id and active and p_event = any(events);
  if v_w.id is null then return; end if;
  if v_w.only_api_leads and v_l.api_ref is null then return; end if;
  -- Etapas depois de "Lead Qualificada" só seguem no formato plano.
  if coalesce((p_data ->> 'pos_funil')::boolean, false) and v_w.format <> 'plano' then return; end if;

  if p_event = 'lead.updated' then
    update public.lead_webhook_deliveries d
       set data = jsonb_set(d.data, '{changed}', (
             select coalesce(jsonb_agg(distinct x), '[]'::jsonb)
               from jsonb_array_elements(coalesce(d.data -> 'changed', '[]'::jsonb) || coalesce(p_data -> 'changed', '[]'::jsonb)) x))
     where d.id = (select q.id from public.lead_webhook_deliveries q
                    where q.webhook_id = v_w.id and q.lead_id = p_lead and q.event = 'lead.updated'
                      and q.status = 'pendente' and q.attempts = 0
                    order by q.id desc limit 1 for update skip locked)
    returning d.id into v_id;
    if v_id is not null then return; end if;
    insert into public.lead_webhook_deliveries (webhook_id, lead_id, event, data, next_attempt_at)
    values (v_w.id, p_lead, p_event, coalesce(p_data, '{}'::jsonb), now() + interval '20 seconds');
    return;
  end if;

  insert into public.lead_webhook_deliveries (webhook_id, lead_id, event, data)
  values (v_w.id, p_lead, p_event, coalesce(p_data, '{}'::jsonb));
  perform private.leads_webhooks_kick();
end $function$;

create or replace function private.leads_webhook_on_event()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_to public.lead_stages; v_from public.lead_stages; v_event text; v_pos boolean := false; v_by text;
begin
  select p.full_name into v_by from public.profiles p where p.id = new.author_id;
  if new.type = 'stage' and new.to_stage_id is not null then
    select * into v_to from public.lead_stages where id = new.to_stage_id;
    select * into v_from from public.lead_stages where id = new.from_stage_id;
    if v_to.key = 'desq' then v_event := 'lead.disqualified';
    elsif v_to.key = 'qualificada' then v_event := 'lead.qualified';
    elsif v_to.position < 50 then v_event := 'lead.stage_changed';
    else v_event := 'lead.stage_changed'; v_pos := true; end if;
    perform private.leads_webhook_enqueue(new.lead_id, v_event, jsonb_strip_nulls(jsonb_build_object(
      'from', case when v_from.id is not null then jsonb_build_object('key', v_from.key, 'name', v_from.name) end,
      'to', jsonb_build_object('key', v_to.key, 'name', v_to.name),
      'pos_funil', case when v_pos then true end,
      'by', v_by)));
  elsif new.type = 'note' and not new.internal and coalesce(trim(new.body), '') <> '' then
    perform private.leads_webhook_enqueue(new.lead_id, 'lead.note_added', jsonb_build_object(
      'note', jsonb_build_object('id', new.id, 'title', new.title, 'body', new.body, 'created_at', new.created_at),
      'by', v_by));
  elsif new.type = 'call' and not new.internal then
    perform private.leads_webhook_enqueue(new.lead_id, 'lead.call', jsonb_strip_nulls(jsonb_build_object(
      'answered', (new.meta ->> 'answered')::boolean,
      'title', new.title,
      'by', v_by)));
  end if;
  return null;
end $function$;

create or replace function private.leads_webhook_on_task()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  perform private.leads_webhook_enqueue(new.lead_id, 'lead.task_created', jsonb_strip_nulls(jsonb_build_object(
    'task', jsonb_build_object('type', new.type, 'due_at', new.due_at, 'note', new.note),
    'by', (select p.full_name from public.profiles p where p.id = new.created_by))));
  return null;
end $function$;

drop trigger if exists lead_tasks_webhook on public.lead_tasks;
create trigger lead_tasks_webhook after insert on public.lead_tasks
  for each row execute function private.leads_webhook_on_task();

-- Corpo do aviso no formato plano. Leva também "lead" (a ficha completa), que o envio exige.
create or replace function private.leads_webhook_body_plano(p_delivery bigint)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select jsonb_build_object(
    'id', 'evt_' || d.id,
    'event', case when d.event in ('lead.stage_changed', 'lead.qualified', 'lead.disqualified') then 'stage_changed'
                  when d.event = 'lead.call' then 'call_result'
                  when d.event = 'lead.note_added' then 'note_added'
                  when d.event = 'lead.task_created' then 'task_created'
                  else replace(d.event, '.', '_') end,
    'lead_id', l.id,
    'name', l.name,
    'phone', case when r.raw ~ '^[29][0-9]{8}$' then '+351' || r.raw
                  when r.raw ~ '^00[0-9]+$' then '+' || substr(r.raw, 3)
                  when r.raw ~ '^351[0-9]{9}$' then '+' || r.raw
                  else nullif(r.raw, '') end,
    'email', l.email,
    'stage_from', d.data #>> '{from,name}',
    'stage_to', coalesce(d.data #>> '{to,name}', s.name),
    'call_result', case when d.event = 'lead.call' then case when (d.data ->> 'answered')::boolean then 'Atendeu' else 'Não atendeu' end
                        when d.event = 'lead.disqualified' then l.desq_reason end,
    'note', coalesce(d.data #>> '{note,body}', d.data #>> '{task,note}'),
    'next_task_date', coalesce((d.data #>> '{task,due_at}')::timestamptz, l.next_task_at),
    'updated_by', d.data ->> 'by',
    'updated_at', d.created_at,
    'lead', private.leads_api_lead(d.lead_id))
  from public.lead_webhook_deliveries d
  join public.leads l on l.id = d.lead_id and not l.anonymized
  join public.lead_stages s on s.id = l.stage_id
  cross join lateral (select regexp_replace(coalesce(l.phone, ''), '[^0-9+]', '', 'g') as raw) r
  where d.id = p_delivery;
$function$;

create or replace function public.leads_webhooks_claim(p_limit integer default 20)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_ids bigint[];
begin
  with c as (
    select d.id from public.lead_webhook_deliveries d join public.lead_webhooks w on w.id = d.webhook_id
     where d.status = 'pendente' and d.next_attempt_at <= now() and w.active
     order by d.id limit greatest(1, least(p_limit, 100))
     for update of d skip locked),
  u as (
    update public.lead_webhook_deliveries d
       set attempts = d.attempts + 1,
           next_attempt_at = now() + make_interval(mins => power(2, d.attempts)::int)
      from c where d.id = c.id
    returning d.id)
  select array_agg(id) into v_ids from u;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', d.id, 'url', w.url, 'verify_token', w.verify_token,
             'body', case when w.format = 'plano'
                          then coalesce(private.leads_webhook_body_plano(d.id), jsonb_build_object('id', 'evt_' || d.id, 'event', d.event, 'lead', null))
                          else jsonb_build_object('id', 'evt_' || d.id, 'event', d.event, 'occurred_at', d.created_at,
                                        'data', d.data, 'lead', private.leads_api_lead(d.lead_id)) end) order by d.id)
      from public.lead_webhook_deliveries d join public.lead_webhooks w on w.id = d.webhook_id
     where d.id = any(v_ids)), '[]'::jsonb);
end $function$;

revoke all on function private.leads_webhook_body_plano(bigint) from public, anon, authenticated;
revoke all on function private.leads_webhook_on_task() from public, anon, authenticated;
