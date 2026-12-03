-- Agenda de marcações também nos clientes de imobiliário (SA), opcional: a OPERA marca uma reunião ou uma visita na
-- agenda do consultor e guarda o dia, a hora, quem faz e o local ou a ligação. Não muda a etapa da lead.
alter table public.leads add column if not exists meeting_kind text
  check (meeting_kind is null or meeting_kind in ('reuniao', 'visita'));

-- Link da agenda e quem faz as reuniões, para qualquer cliente (o resto da configuração continua só do setting).
create or replace function public.leads_cliente_agenda_guardar(p_client uuid, p_meeting_hosts text[], p_booking_url text)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if not private.leads_is_opera() then raise exception 'Só a equipa OPERA pode mudar a configuração do cliente.'; end if;
  if p_booking_url is not null and btrim(p_booking_url) <> '' and p_booking_url !~* '^https://' then
    raise exception 'O link da agenda tem de começar por https://';
  end if;
  update public.clients set
    meeting_hosts = (select coalesce(array_agg(btrim(x)), array[]::text[]) from unnest(coalesce(p_meeting_hosts, array[]::text[])) x where btrim(x) <> ''),
    booking_url = nullif(btrim(coalesce(p_booking_url, '')), '')
  where id = p_client;
end $$;
revoke all on function public.leads_cliente_agenda_guardar(uuid, text[], text) from public, anon;
grant execute on function public.leads_cliente_agenda_guardar(uuid, text[], text) to authenticated;

-- Mensagem automática da lead qualificada: nos clientes de imobiliário leva também a reunião ou a visita marcada.
create or replace function private.leads_qualified_message_text(p_lead public.leads) returns text
language sql stable set search_path = public as $$
  select case when private.leads_is_setting(p_lead.client_id) then concat_ws(E'\n',
    'Reunião agendada: ' || coalesce(nullif(p_lead.name, ''), 'Sem nome'),
    nullif(concat_ws(' · ',
      to_char(p_lead.meeting_at at time zone 'Europe/Lisbon', 'DD/MM "às" HH24:MI'),
      'com ' || nullif(p_lead.meeting_with, ''),
      nullif(p_lead.meeting_link, '')), ''),
    nullif((select string_agg(f ->> 'key' || ': ' || (p_lead.qualification ->> (f ->> 'key')), ' · ' order by o)
              from public.clients c, jsonb_array_elements(coalesce(c.qual_fields, '[]'::jsonb)) with ordinality as x(f, o)
             where c.id = p_lead.client_id and coalesce(p_lead.qualification ->> (f ->> 'key'), '') <> ''), ''),
    'Já está nas vossas leads. Depois da reunião, marquem o resultado (Compareceu, Não compareceu, Fechado ou Perdido). Qualquer dúvida, respondam aqui.')
  else concat_ws(E'\n',
    'Lead qualificada: ' || coalesce(nullif(p_lead.name, ''), 'Sem nome'),
    nullif(concat_ws(' · ',
      nullif(p_lead.qualification ->> 'Objetivo', ''),
      'Budget ' || nullif(p_lead.qualification ->> 'Budget', ''),
      'Prazo: ' || nullif(p_lead.qualification ->> 'Prazo', ''),
      'Financiamento: ' || nullif(p_lead.qualification ->> 'Financiamento', '')), ''),
    case when p_lead.meeting_at is not null then
      (case p_lead.meeting_kind when 'visita' then 'Visita marcada: ' else 'Reunião marcada: ' end)
      || concat_ws(' · ',
           to_char(p_lead.meeting_at at time zone 'Europe/Lisbon', 'DD/MM "às" HH24:MI'),
           'com ' || nullif(p_lead.meeting_with, ''),
           nullif(p_lead.meeting_link, '')) end,
    'Já está nas vossas leads, com o resumo da chamada. Qualquer dúvida sobre esta lead, respondam aqui.') end;
$$;

-- O email da lead qualificada passa a saber se a marcação é uma reunião ou uma visita (meeting_kind).
create or replace function private.leads_notification_payload(p_id bigint)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select jsonb_build_object(
    'id', n.id, 'kind', n.kind, 'channel', n.channel, 'attempts', n.attempts,
    'app_url', (select value from private.leads_config where key = 'app_url'),
    'redirect_to', (select value from private.leads_config where key = 'email_redirect_to'),
    'lead', jsonb_build_object('id', l.id, 'name', l.name, 'phone', l.phone, 'email', l.email, 'source', l.source,
                               'interest', l.interest, 'qualification', l.qualification, 'created_at', l.created_at,
                               'stage', private.leads_stage_label(l.stage_id, l.client_id),
                               'meeting_at', l.meeting_at, 'meeting_with', l.meeting_with, 'meeting_link', l.meeting_link,
                               'meeting_kind', l.meeting_kind, 'reschedules', l.reschedules),
    'client', c.name,
    'setting', c.service_type = 'setting',
    'qual_fields', (select coalesce(jsonb_agg(f ->> 'key'), '[]'::jsonb) from jsonb_array_elements(coalesce(c.qual_fields, '[]'::jsonb)) f),
    'manager', (select jsonb_build_object('name', m.full_name, 'email', m.email) from public.profiles m where m.id = c.manager_id),
    'pinned', (select coalesce(jsonb_agg(e.body order by e.created_at), '[]'::jsonb) from public.lead_events e
                where e.lead_id = l.id and e.pinned and e.type = 'note' and coalesce(e.body, '') <> ''),
    'last_call', case when n.kind = 'credito' then
                   (select jsonb_build_object('summary', left(i.ci ->> 'summary', 1500), 'at', i.updated_at)
                      from public.lead_call_insights i
                     where i.lead_id = l.id and coalesce(i.ci ->> 'summary', '') <> ''
                     order by i.updated_at desc limit 1) end,
    'task', (select jsonb_build_object('due_at', t.due_at, 'note', t.note, 'created_at', t.created_at,
                                       'by', (select pr.full_name from public.profiles pr where pr.id = t.created_by))
               from public.lead_tasks t where t.id = n.task_id),
    'stage_event', (select jsonb_build_object('at', e.created_at,
                                              'to', private.leads_stage_label(e.to_stage_id, l.client_id),
                                              'from', private.leads_stage_label(e.from_stage_id, l.client_id),
                                              'by', (select pr.full_name from public.profiles pr where pr.id = e.author_id))
                      from public.lead_events e where e.id = n.event_id),
    -- Cópia oculta do aviso ao intermediário de crédito (private.leads_config.credito_bcc, emails separados por vírgula).
    'bcc', case when n.kind = 'credito' then coalesce(
             (select jsonb_agg(trim(x)) from private.leads_config cfg,
                     unnest(string_to_array(cfg.value, ',')) x
               where cfg.key = 'credito_bcc' and trim(x) <> ''),
             '[]'::jsonb) else '[]'::jsonb end,
    'to', case
      when n.kind = 'credito' then to_jsonb(coalesce(c.ic_emails, '{}'::text[]))
      when n.kind = 'qualificada' then coalesce(
        (select jsonb_agg(p.email) from public.profiles p
          where p.id = l.owner_user_id and p.leads_status = 'ativo' and p.client_id = l.client_id and p.email is not null),
        (select jsonb_agg(p.email order by p.email) from public.profiles p
          where p.client_id = l.client_id and p.leads_status = 'ativo' and p.leads_role in ('cliente_admin', 'cliente')
            and p.email is not null),
        '[]'::jsonb)
      when n.kind in ('reuniao', 'etapa') then coalesce(
        (select jsonb_agg(p.email order by p.email) from public.profiles p
          where p.leads_role = 'admin' and p.leads_status = 'ativo' and p.email is not null),
        '[]'::jsonb)
      else coalesce(
        (select jsonb_agg(m.email) from public.profiles m where m.id = c.manager_id and m.leads_status = 'ativo' and m.email is not null),
        (select jsonb_agg(p.email order by p.email) from public.profiles p
          where p.leads_role = 'admin' and p.leads_status = 'ativo' and p.email is not null),
        '[]'::jsonb)
    end)
  from public.lead_notifications n
  join public.leads l on l.id = n.lead_id
  join public.clients c on c.id = l.client_id
  where n.id = p_id;
$function$;
