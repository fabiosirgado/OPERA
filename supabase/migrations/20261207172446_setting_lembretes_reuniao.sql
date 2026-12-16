-- OPERA Leads, Setting B2B: email e lembretes automáticos da reunião à lead, em nome do cliente (pedido do Fábio,
-- 7 dez 2026). Só clientes de setting; os de imobiliário ficam exatamente como estavam.
--   confirmação   email, logo que a lead passa a Reunião Agendada (ou a reunião muda de dia ou de hora)
--   véspera       email, 24 horas antes da reunião
--   30 min        email, 30 minutos antes da reunião
-- (o WhatsApp fica preparado na tabela e na função, mas desligado: só se criam lembretes de email)
--
-- Nota (16 dez 2026): esta migração foi aplicada em produção a 7 dez 2026 sem ficar no repositório.
-- Foi copiada aqui tal como está em supabase_migrations.schema_migrations (versão 20261207172446).

alter table public.clients add column if not exists meeting_reply_to text;
alter table public.clients add column if not exists meeting_reminders boolean not null default true;

create table if not exists public.lead_meeting_reminders (
  id bigint generated always as identity primary key,
  lead_id uuid not null references public.leads (id) on delete cascade,
  client_id uuid not null references public.clients (id) on delete cascade,
  kind text not null check (kind in ('confirmacao', 'vespera', '30min')),
  channel text not null check (channel in ('email', 'whatsapp')),
  meeting_at timestamptz not null,
  scheduled_for timestamptz not null,
  status text not null default 'pendente' check (status in ('pendente', 'a_enviar', 'enviado', 'cancelado', 'ignorado', 'erro')),
  attempts integer not null default 0,
  reason text,
  provider_id text,
  recipient text,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create unique index if not exists lead_meeting_reminders_unico on public.lead_meeting_reminders (lead_id, kind, channel, meeting_at)
  where status <> 'cancelado';
create index if not exists lead_meeting_reminders_due on public.lead_meeting_reminders (scheduled_for) where status = 'pendente';
create index if not exists lead_meeting_reminders_lead on public.lead_meeting_reminders (lead_id, created_at desc);
alter table public.lead_meeting_reminders enable row level security;
drop policy if exists lead_meeting_reminders_ler on public.lead_meeting_reminders;
create policy lead_meeting_reminders_ler on public.lead_meeting_reminders for select to authenticated
  using (exists (select 1 from public.leads l where l.id = lead_meeting_reminders.lead_id));

create or replace function public.leads_cliente_lembretes_guardar(p_client uuid, p_reply_to text, p_ativos boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.leads_is_opera() then raise exception 'Só a equipa OPERA pode mudar a configuração do cliente.'; end if;
  if not private.leads_is_setting(p_client) then raise exception 'Este cliente não é de setting.'; end if;
  if nullif(btrim(coalesce(p_reply_to, '')), '') is not null and btrim(p_reply_to) !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'O email para respostas não é válido.';
  end if;
  update public.clients set meeting_reply_to = nullif(lower(btrim(coalesce(p_reply_to, ''))), ''),
                            meeting_reminders = coalesce(p_ativos, true)
   where id = p_client;
  if not coalesce(p_ativos, true) then
    update public.lead_meeting_reminders set status = 'cancelado', reason = 'Lembretes desligados para este cliente'
     where client_id = p_client and status = 'pendente';
  end if;
end $$;
revoke all on function public.leads_cliente_lembretes_guardar(uuid, text, boolean) from public, anon;
grant execute on function public.leads_cliente_lembretes_guardar(uuid, text, boolean) to authenticated;

create or replace function private.leads_lembrete_valido(l public.leads) returns boolean
language sql stable security definer set search_path = '' as $$
  select l.meeting_at is not null and not l.anonymized and not l.do_not_contact
     and (select key from public.lead_stages where id = l.stage_id) = 'qualificada'
     and exists (select 1 from public.clients c where c.id = l.client_id and c.service_type = 'setting'
                   and c.meeting_reminders and c.leads_status = 'ativo');
$$;

create or replace function private.leads_lembretes_criar(p_lead uuid, p_confirmacao boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.leads; v_ch text;
begin
  select * into l from public.leads where id = p_lead;
  update public.lead_meeting_reminders set status = 'cancelado', reason = 'A reunião mudou ou deixou de estar agendada'
   where lead_id = p_lead and status = 'pendente' and meeting_at is distinct from l.meeting_at;
  if l.id is null or not private.leads_lembrete_valido(l) or l.meeting_at <= now() then return; end if;
  if p_confirmacao then
    insert into public.lead_meeting_reminders (lead_id, client_id, kind, channel, meeting_at, scheduled_for)
    values (l.id, l.client_id, 'confirmacao', 'email', l.meeting_at, now()) on conflict do nothing;
  end if;
  -- Por agora só email (decisão do Fábio, 7 dez 2026). O canal WhatsApp fica preparado para mais tarde.
  foreach v_ch in array array['email'] loop
    if l.meeting_at - interval '24 hours' > now() then
      insert into public.lead_meeting_reminders (lead_id, client_id, kind, channel, meeting_at, scheduled_for)
      values (l.id, l.client_id, 'vespera', v_ch, l.meeting_at, l.meeting_at - interval '24 hours') on conflict do nothing;
    end if;
    if l.meeting_at - interval '30 minutes' > now() + interval '5 minutes' then
      insert into public.lead_meeting_reminders (lead_id, client_id, kind, channel, meeting_at, scheduled_for)
      values (l.id, l.client_id, '30min', v_ch, l.meeting_at, l.meeting_at - interval '30 minutes') on conflict do nothing;
    end if;
  end loop;
end $$;

create or replace function private.leads_lembretes_gatilho() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_qual boolean := (select key from public.lead_stages where id = new.stage_id) = 'qualificada';
        v_era boolean := tg_op = 'UPDATE' and (select key from public.lead_stages where id = old.stage_id) = 'qualificada';
begin
  if not private.leads_is_setting(new.client_id) then return null; end if;
  if v_qual and new.meeting_at is not null
     and (tg_op = 'INSERT' or not v_era or new.meeting_at is distinct from old.meeting_at) then
    perform private.leads_lembretes_criar(new.id, true);
  elsif not v_qual and v_era then
    update public.lead_meeting_reminders set status = 'cancelado', reason = 'A lead saiu de Reunião Agendada'
     where lead_id = new.id and status = 'pendente';
  end if;
  return null;
end $$;
drop trigger if exists leads_lembretes_reuniao on public.leads;
create trigger leads_lembretes_reuniao after insert or update of stage_id, meeting_at on public.leads
  for each row execute function private.leads_lembretes_gatilho();

create or replace function public.leads_lembretes_reservar(p_limite integer default 20) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r public.lead_meeting_reminders; l public.leads; c public.clients; v_motivo text; v_estado text; v_out jsonb := '[]'::jsonb;
  v_tpl public.wa_templates; v_reply text; v_wa_live boolean;
begin
  if auth.role() <> 'service_role' then raise exception 'Só o envio automático.'; end if;
  select coalesce(wa_live, false) into v_wa_live from public.leads_settings limit 1;
  update public.lead_meeting_reminders set status = 'pendente', reason = 'Envio interrompido, a repetir'
   where status = 'a_enviar' and claimed_at < now() - interval '10 minutes';
  for r in
    update public.lead_meeting_reminders m set status = 'a_enviar', attempts = m.attempts + 1, claimed_at = now()
     where m.id in (select x.id from public.lead_meeting_reminders x where x.status = 'pendente' and x.scheduled_for <= now()
                     order by x.scheduled_for, x.id limit greatest(1, least(p_limite, 100)) for update skip locked)
    returning m.*
  loop
    select * into l from public.leads where id = r.lead_id;
    select * into c from public.clients where id = r.client_id;
    v_motivo := null; v_estado := 'cancelado';
    if l.id is null or not private.leads_lembrete_valido(l) then v_motivo := 'A lead já não está em Reunião Agendada';
    elsif l.meeting_at is distinct from r.meeting_at then v_motivo := 'A reunião mudou de data';
    elsif r.kind = 'confirmacao' and now() > r.meeting_at - interval '15 minutes' then v_motivo := 'Já era tarde para enviar'; v_estado := 'ignorado';
    elsif r.kind = 'vespera' and now() > r.meeting_at - interval '3 hours' then v_motivo := 'Já era tarde para enviar'; v_estado := 'ignorado';
    elsif r.kind = '30min' and now() > r.meeting_at - interval '10 minutes' then v_motivo := 'Já era tarde para enviar'; v_estado := 'ignorado';
    elsif r.channel = 'email' and coalesce(btrim(l.email), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then v_motivo := 'A lead não tem email'; v_estado := 'ignorado';
    elsif r.channel = 'whatsapp' and coalesce(l.phone_norm, '') !~ '^9\d{8}$' then v_motivo := 'A lead não tem telemóvel português'; v_estado := 'ignorado';
    elsif r.channel = 'whatsapp' and not v_wa_live then v_motivo := 'WhatsApp da OPERA desligado'; v_estado := 'ignorado';
    end if;
    if v_motivo is null and r.channel = 'whatsapp' then
      select * into v_tpl from public.wa_templates where code = case r.kind when 'vespera' then 'LV' else 'L30' end;
      if coalesce(v_tpl.status, '') <> 'APPROVED' then v_motivo := 'Modelo de WhatsApp ainda não aprovado na Meta'; v_estado := 'ignorado'; end if;
    end if;
    if v_motivo is not null then
      update public.lead_meeting_reminders set status = v_estado, reason = v_motivo where id = r.id;
      continue;
    end if;
    v_reply := coalesce(c.meeting_reply_to,
      (select p.email from public.profiles p where p.client_id = c.id and p.leads_status = 'ativo' and p.email is not null
        order by (p.leads_role = 'cliente_admin') desc, p.email limit 1));
    v_out := v_out || jsonb_build_object(
      'id', r.id, 'kind', r.kind, 'channel', r.channel, 'attempts', r.attempts, 'lead_id', l.id,
      'remarcada', exists (select 1 from public.lead_meeting_reminders x where x.lead_id = l.id and x.kind = 'confirmacao'
                             and x.status = 'enviado' and x.meeting_at <> r.meeting_at),
      'redirect_to', (select value from private.leads_config where key = 'email_redirect_to'),
      'lead', jsonb_build_object('name', l.name, 'first_name', private.wa_primeiro_nome(l.name), 'email', btrim(l.email),
                                 'phone', '351' || l.phone_norm),
      'meeting', jsonb_build_object('at', l.meeting_at, 'with', l.meeting_with, 'link', l.meeting_link),
      'client', jsonb_build_object('name', c.name, 'reply_to', v_reply),
      'template', case when r.channel = 'whatsapp' then jsonb_build_object('name', v_tpl.name, 'language', coalesce(v_tpl.language, 'pt_PT')) end);
  end loop;
  return v_out;
end $$;
revoke execute on function public.leads_lembretes_reservar(integer) from public, anon, authenticated;
grant execute on function public.leads_lembretes_reservar(integer) to service_role;

create or replace function public.leads_lembrete_resultado(p_id bigint, p_ok boolean, p_error text default null,
                                                           p_provider_id text default null, p_recipient text default null,
                                                           p_texto text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.lead_meeting_reminders; v_titulo text;
begin
  if auth.role() <> 'service_role' then raise exception 'Só o envio automático.'; end if;
  select * into r from public.lead_meeting_reminders where id = p_id for update;
  if r.id is null then return; end if;
  v_titulo := case r.kind when 'confirmacao' then 'Email de confirmação da reunião' when 'vespera' then 'Lembrete da véspera'
                          else 'Lembrete 30 min antes' end;
  if p_ok then
    update public.lead_meeting_reminders set status = 'enviado', sent_at = now(), reason = null,
           provider_id = p_provider_id, recipient = p_recipient where id = p_id;
    if r.channel = 'whatsapp' then
      insert into public.wa_messages (lead_id, client_id, direction, kind, template_name, template, body, wa_message_id,
                                      status, status_at, phone)
      values (r.lead_id, r.client_id, 'out', 'template',
              (select name from public.wa_templates where code = case r.kind when 'vespera' then 'LV' else 'L30' end),
              case r.kind when 'vespera' then 'LV' else 'L30' end, p_texto, p_provider_id, 'sent', now(), p_recipient)
      on conflict (wa_message_id) do nothing;
      insert into public.lead_events (lead_id, type, title, body, meta, author_id)
      values (r.lead_id, 'whatsapp', v_titulo || ' enviado por WhatsApp', p_texto,
              jsonb_build_object('direcao', 'out', 'modelo', case r.kind when 'vespera' then 'LV' else 'L30' end,
                                 'wa_message_id', p_provider_id, 'estado', 'sent', 'lembrete', r.id), null);
    else
      insert into public.lead_events (lead_id, type, title, body, meta, author_id)
      values (r.lead_id, 'auto', v_titulo || ' enviado por email', 'Para: ' || coalesce(p_recipient, ''),
              jsonb_build_object('lembrete', r.id), null);
    end if;
  elsif r.attempts >= 3 then
    update public.lead_meeting_reminders set status = 'erro', reason = left(p_error, 500) where id = p_id;
    insert into public.lead_events (lead_id, type, title, body, author_id)
    values (r.lead_id, 'auto', v_titulo || ' não foi enviado (' || case r.channel when 'email' then 'email' else 'WhatsApp' end || ')',
            left(p_error, 300), null);
  else
    update public.lead_meeting_reminders set status = 'pendente', reason = left(p_error, 500),
           scheduled_for = now() + make_interval(mins => 2 * r.attempts) where id = p_id;
  end if;
end $$;
revoke execute on function public.leads_lembrete_resultado(bigint, boolean, text, text, text, text) from public, anon, authenticated;
grant execute on function public.leads_lembrete_resultado(bigint, boolean, text, text, text, text) to service_role;

create or replace function private.leads_lembretes_kick() returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_key text;
begin
  select value into v_url from private.leads_config where key = 'functions_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'leads_inbound_secret';
  if v_url is null or v_key is null then return; end if;
  perform net.http_post(url := v_url || '/leads-lembretes',
                        headers := jsonb_build_object('Content-Type', 'application/json', 'x-opera-secret', v_key),
                        body := '{"action": "process"}'::jsonb, timeout_milliseconds := 30000);
end $$;

create or replace function private.leads_lembretes_apos_inserir() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from novos where status = 'pendente' and scheduled_for <= now() + interval '1 minute') then
    perform private.leads_lembretes_kick();
  end if;
  return null;
end $$;
drop trigger if exists lead_meeting_reminders_apos_inserir on public.lead_meeting_reminders;
create trigger lead_meeting_reminders_apos_inserir after insert on public.lead_meeting_reminders
  referencing new table as novos for each statement execute function private.leads_lembretes_apos_inserir();

do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'leads-lembretes-reuniao';
  perform cron.schedule('leads-lembretes-reuniao', '* * * * *',
    $c$ select private.leads_lembretes_kick()
         where exists (select 1 from public.lead_meeting_reminders where status = 'pendente' and scheduled_for <= now()) $c$);
end $$;

-- Reuniões futuras já marcadas: recebem os lembretes (sem o email de confirmação, que já passou).
do $$
declare v uuid;
begin
  for v in select l.id from public.leads l join public.clients c on c.id = l.client_id
            where c.service_type = 'setting' and l.meeting_at > now() loop
    perform private.leads_lembretes_criar(v, false);
  end loop;
end $$;
