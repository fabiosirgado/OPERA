-- OPERA Leads, Setting B2B: respostas das leads aos emails da reunião (pedido do Fábio, 16 dez 2026).
--
-- Os emails de confirmação e lembrete passam a ter como "responder para" dois endereços: o da OPERA
-- (reunioes@opera-os.com) e o do cliente. O cliente continua a receber a resposta; a cópia da OPERA chega pelo Make
-- à função leads-respostas, que lê a resposta com IA e chama public.leads_resposta_reuniao_registar.
--
-- Quando a lead pede para cancelar ou remarcar:
--   * a lead passa para a etapa nova "Reagendar" (só aparece nos clientes de setting);
--   * os lembretes que faltam são cancelados (a lead sai de Reunião Agendada);
--   * fica uma tarefa "Remarcar a reunião" para já e a resposta fica no histórico da lead;
--   * notificação no telemóvel à equipa OPERA do cliente e email ao Gestor de Leads (aviso resposta_reuniao).
-- Outra pergunta da lead: tarefa "Responder à lead", notificação e email, sem mudar de etapa.
-- Confirmação ("confirmo", "obrigado") ou resposta automática: só fica no histórico.

-- ---------- Etapa Reagendar (base, da OPERA, entre Follow Up OPERA e Reunião Agendada)
insert into public.lead_stages (key, name, color, position, client_id, owner, is_base)
select 'reagendar', 'Reagendar', '#D97706', 45, null, 'opera', true
 where not exists (select 1 from public.lead_stages where key = 'reagendar');

-- ---------- Respostas recebidas
create table if not exists public.lead_meeting_replies (
  id bigint generated always as identity primary key,
  received_at timestamptz not null default now(),
  message_id text,
  from_email text,
  from_name text,
  subject text,
  body text,                       -- só a resposta, sem o email citado
  intent text check (intent in ('cancelar', 'remarcar', 'confirmar', 'outro', 'automatica')),
  summary text,                    -- resumo da IA
  lead_id uuid references public.leads (id) on delete set null,
  client_id uuid references public.clients (id) on delete set null,
  side text check (side in ('lead', 'cliente', 'desconhecido')),
  status text not null default 'recebido' check (status in ('recebido', 'processado', 'sem_lead', 'duplicado', 'erro')),
  error text
);
create unique index if not exists lead_meeting_replies_msg on public.lead_meeting_replies (message_id) where message_id is not null;
create index if not exists lead_meeting_replies_lead on public.lead_meeting_replies (lead_id, received_at desc);
alter table public.lead_meeting_replies enable row level security;
drop policy if exists lead_meeting_replies_ler on public.lead_meeting_replies;
create policy lead_meeting_replies_ler on public.lead_meeting_replies for select to authenticated
  using (private.leads_is_opera() and (lead_id is null or exists (select 1 from public.leads l where l.id = lead_meeting_replies.lead_id)));
revoke all on public.lead_meeting_replies from anon;
revoke insert, update, delete, truncate on public.lead_meeting_replies from authenticated;

-- ---------- Novo tipo de aviso por email
do $$
declare v text; arr text[];
begin
  select pg_get_constraintdef(oid) into v from pg_constraint where conname = 'lead_notifications_kind_check';
  if v is null or position('resposta_reuniao' in v) > 0 then return; end if;
  select array_agg(m[1]) into arr from regexp_matches(v, '''([a-z_]+)''', 'g') m;
  alter table public.lead_notifications drop constraint lead_notifications_kind_check;
  execute format('alter table public.lead_notifications add constraint lead_notifications_kind_check check (kind = any (%L::text[]))',
                 array_append(arr, 'resposta_reuniao'));
end $$;

-- O aviso leva a resposta (a nota do histórico, em event_id). Vai para o Gestor de Leads do cliente (ou os admins),
-- como os outros avisos que não têm destinatário próprio.
do $$
declare
  a text := $a$    'to', case$a$;
  b text := $b$    'reply', case when n.kind = 'resposta_reuniao' then
               (select jsonb_build_object('at', e.created_at, 'title', e.title, 'body', e.body,
                                          'intent', e.meta ->> 'intencao', 'summary', e.meta ->> 'resumo',
                                          'from', e.meta ->> 'de', 'meeting_at', e.meta ->> 'reuniao')
                  from public.lead_events e where e.id = n.event_id) end,
    'to', case$b$;
  d text := pg_get_functiondef('private.leads_notification_payload(bigint)'::regprocedure);
begin
  if position('''reply''' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'Ponto de inserção não encontrado.'; end if;
  execute replace(d, a, b);
end $$;

-- ---------- Registar uma resposta (chamada pela função leads-respostas)
-- p: { message_id, from_email, from_name, subject, body, recipients: [..], intent, summary }
create or replace function public.leads_resposta_reuniao_registar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_from text := lower(btrim(coalesce(p ->> 'from_email', '')));
  v_msg text := nullif(btrim(coalesce(p ->> 'message_id', '')), '');
  v_intent text := coalesce(nullif(p ->> 'intent', ''), 'outro');
  v_body text := left(coalesce(p ->> 'body', ''), 4000);
  v_summary text := left(nullif(btrim(coalesce(p ->> 'summary', '')), ''), 500);
  v_side text := 'desconhecido';
  v_id bigint; l public.leads; c public.clients; v_reag uuid; v_event uuid; v_old_meeting timestamptz;
  v_rotulo text; v_titulo text; v_tarefa text;
begin
  if auth.role() <> 'service_role' then raise exception 'Só a função de respostas.'; end if;
  if v_intent not in ('cancelar', 'remarcar', 'confirmar', 'outro', 'automatica') then v_intent := 'outro'; end if;

  if v_msg is not null and exists (select 1 from public.lead_meeting_replies where message_id = v_msg) then
    return jsonb_build_object('status', 'duplicado');
  end if;

  -- 1. A própria lead: o remetente é o email de uma lead de setting a quem saiu um email de reunião (o mais recente).
  select l2.* into l from public.leads l2
    join public.lead_meeting_reminders r on r.lead_id = l2.id and r.channel = 'email' and r.status = 'enviado'
   where lower(btrim(l2.email)) = v_from and v_from <> '' and not l2.anonymized
   order by r.sent_at desc nulls last limit 1;
  if l.id is not null then
    v_side := 'lead';
  else
    -- 2. Outra pessoa (normalmente o cliente a responder a todos): a lead é a que está nos destinatários.
    select l2.* into l from public.leads l2
      join public.lead_meeting_reminders r on r.lead_id = l2.id and r.channel = 'email' and r.status = 'enviado'
     where lower(btrim(l2.email)) in (select lower(btrim(x)) from jsonb_array_elements_text(coalesce(p -> 'recipients', '[]'::jsonb)) x)
       and not l2.anonymized
     order by r.sent_at desc nulls last limit 1;
    if l.id is not null then v_side := 'cliente'; end if;
  end if;

  insert into public.lead_meeting_replies (message_id, from_email, from_name, subject, body, intent, summary, lead_id,
                                           client_id, side, status)
  values (v_msg, nullif(v_from, ''), left(nullif(btrim(coalesce(p ->> 'from_name', '')), ''), 200),
          left(p ->> 'subject', 300), v_body, v_intent, v_summary, l.id, l.client_id, v_side,
          case when l.id is null then 'sem_lead' else 'processado' end)
  returning id into v_id;

  -- Sem lead: a função avisa os admins por email; aqui fica a notificação no telemóvel.
  if l.id is null then
    begin
      perform private.leads_push(array(select pr.id from public.profiles pr where pr.leads_role = 'admin' and pr.leads_status = 'ativo'),
        'Resposta a um email de reunião', concat_ws(' · ', nullif(v_from, ''), v_summary), private.leads_app_link('hoje=1'), 'resposta-' || v_id);
    exception when others then null;
    end;
    return jsonb_build_object('status', 'sem_lead', 'id', v_id,
      'redirect_to', (select value from private.leads_config where key = 'email_redirect_to'),
      'admins', (select coalesce(jsonb_agg(pr.email order by pr.email), '[]'::jsonb) from public.profiles pr
                  where pr.leads_role = 'admin' and pr.leads_status = 'ativo' and pr.email is not null));
  end if;

  select * into c from public.clients where id = l.client_id;
  v_old_meeting := l.meeting_at;
  v_rotulo := case v_intent when 'cancelar' then 'pediu para cancelar' when 'remarcar' then 'pediu para remarcar'
                            when 'confirmar' then 'confirmou' when 'automatica' then 'resposta automática' else 'respondeu' end;
  v_titulo := case when v_side = 'cliente' then 'Resposta do cliente ao email da reunião'
                   else 'Resposta ao email da reunião: ' || v_rotulo end;

  insert into public.lead_events (lead_id, type, title, body, meta, author_id)
  values (l.id, 'auto', v_titulo,
          concat_ws(E'\n\n', case when v_summary is not null then 'Resumo: ' || v_summary end, nullif(btrim(v_body), '')),
          jsonb_build_object('resposta', v_id, 'intencao', v_intent, 'resumo', v_summary, 'de', v_from,
                             'reuniao', v_old_meeting),
          null)
  returning id into v_event;

  -- Só a lead faz mudar a etapa e gera alerta; a resposta do cliente fica só no histórico.
  if v_side = 'lead' and v_intent in ('cancelar', 'remarcar') then
    update public.lead_meeting_reminders set status = 'cancelado',
           reason = 'A lead ' || v_rotulo || ' por email'
     where lead_id = l.id and status = 'pendente';
    select id into v_reag from public.lead_stages where key = 'reagendar' and client_id is null;
    if (select key from public.lead_stages where id = l.stage_id) = 'qualificada' then
      update public.leads set stage_id = v_reag, reschedules = reschedules + 1 where id = l.id;
    end if;
    v_tarefa := 'Remarcar a reunião: a lead ' || v_rotulo || ' por email';
  elsif v_side = 'lead' and v_intent = 'outro' then
    v_tarefa := 'Responder à lead: respondeu ao email da reunião';
  end if;

  if v_tarefa is not null then
    insert into public.lead_tasks (lead_id, type, due_at, note, created_by) values (l.id, 'call', now(), v_tarefa, null);
    insert into public.lead_notifications (lead_id, kind, event_id) values (l.id, 'resposta_reuniao', v_event);
    begin
      perform private.leads_push(
        array(select r.id from private.leads_notify_recipients(l.client_id, 'opera') r),
        case v_intent when 'cancelar' then 'Cancelou a reunião' when 'remarcar' then 'Quer remarcar a reunião'
                      else 'Respondeu ao email da reunião' end || ' · ' || coalesce(nullif(l.name, ''), 'Sem nome'),
        concat_ws(' · ', c.name, v_summary), private.leads_app_link('lead=' || l.id), 'resposta-' || l.id);
    exception when others then null; -- a notificação no telemóvel nunca impede
    end;
    perform private.leads_notify_kick();
  end if;

  return jsonb_build_object('status', 'processado', 'id', v_id, 'lead_id', l.id, 'side', v_side, 'intent', v_intent,
                            'alerta', v_tarefa is not null);
end $$;
revoke execute on function public.leads_resposta_reuniao_registar(jsonb) from public, anon, authenticated;
grant execute on function public.leads_resposta_reuniao_registar(jsonb) to service_role;

-- Limpeza: o texto das respostas sai ao fim de 90 dias (fica a nota no histórico da lead).
do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'leads-respostas-limpeza';
  perform cron.schedule('leads-respostas-limpeza', '55 3 * * *',
    $c$ update public.lead_meeting_replies set body = null where body is not null and received_at < now() - interval '90 days' $c$);
end $$;
