-- Fila: leads com reunião agendada passam a aparecer quando têm uma chamada ou follow up marcado (só nesse caso).
-- Até aqui a Fila ignorava tudo a partir de "Reunião Agendada", mesmo com uma chamada marcada pelo gestor.

-- leads_fila: junta o grupo 6, "Lembrar reunião", entre as horas marcadas e os follow ups. O resto fica igual.
do $mig$
declare v text := pg_get_functiondef('public.leads_fila(uuid)'::regprocedure); r record;
begin
  if v like '%lembrar as (%' then return; end if;
  for r in select * from (values
    ($a$  tudo as (
$a$, $b$  -- Reuniões por relembrar (pedido do Fábio, 28 dez 2026): leads com reunião por acontecer e uma chamada ou follow up
  -- marcado para agora, para hoje ou em atraso. Sem tarefa marcada não aparecem.
  lembrar as (
    select l.id, l.name, l.phone, l.interest, l.source, l.client_id, l.attempts, l.new_at, tm.type as next_task_type,
           tm.due_at as next_task_at, s.name as sname, c.name as cname, c.color as ccolor, 6 as g,
           row_number() over (order by l.meeting_at, l.id) as o, 0 as sr,
           'Reunião ' || case (l.meeting_at at time zone 'Europe/Lisbon')::date - (now() at time zone 'Europe/Lisbon')::date
                           when 0 then 'hoje' when 1 then 'amanhã' else to_char(l.meeting_at at time zone 'Europe/Lisbon', 'DD/MM') end
             || ' às ' || to_char(l.meeting_at at time zone 'Europe/Lisbon', 'HH24:MI')
             || coalesce(' com ' || nullif(trim(l.meeting_with), ''), '')
             || coalesce(' · ' || nullif(trim(tm.note), ''), '') as m
      from public.leads l
      join clientes c on c.id = l.client_id
      join public.lead_stages s on s.id = l.stage_id
      cross join lateral (select t.type, t.due_at, t.note from public.lead_tasks t
                           where t.lead_id = l.id and t.done_at is null and t.canceled_at is null and t.type in ('call', 'followup')
                             and (t.due_at <= now()
                                  or (t.due_at < v_end and (t.due_at at time zone 'Europe/Lisbon')::time = time '23:59:59'))
                           order by t.due_at limit 1) tm
     where l.meeting_at > now() and not l.anonymized and not l.do_not_contact
       and s.position >= 50 and s.key is distinct from 'desq' and coalesce(s.outcome, '') not in ('perdido', 'fechado')
  ),
  tudo as (
$b$),
    ($a$     where d.id not in (select f2.id from fu f2)
$a$, $b$     where d.id not in (select f2.id from fu f2)
    union all
    select r.id, r.g, r.o, r.m, r.name, r.phone, r.interest, r.source, r.client_id, r.cname, r.ccolor, r.sname, r.attempts, r.sr, r.new_at, r.next_task_at, r.next_task_type from lembrar r
$b$),
    ($a$when 4 then 'Follow up' else 'BD' end$a$, $b$when 4 then 'Follow up' when 6 then 'Lembrar reunião' else 'BD' end$b$),
    ($a$when 2 then 3 else t.g end$a$, $b$when 2 then 3 when 6 then 3.5 else t.g end$b$)) x(de, para)
  loop
    if (length(v) - length(replace(v, r.de, ''))) / length(r.de) <> 1 then raise exception 'leads_fila não tem o texto esperado: %', r.de; end if;
    v := replace(v, r.de, r.para);
  end loop;
  execute v;
end $mig$;

-- Resultado de uma chamada a relembrar. Não mexe na etapa, nem na regra das 2 tentativas, nem na reativação por WhatsApp.
create or replace function private.leads_fila_lembrete(p_lead uuid, p_resultado text, p_quando timestamptz, p_nota text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_at timestamptz; v_n integer := 1; v_when timestamptz; v_msg text; v_dia date;
        v_agora timestamp := now() at time zone 'Europe/Lisbon';
begin
  select meeting_at into v_at from public.leads where id = p_lead;
  if p_resultado in ('mais_tarde', 'follow_up') then
    if p_quando is null then raise exception 'Escolhe quando voltar a contactar.'; end if;
    if p_quando >= v_at then
      raise exception 'A reunião é % às %. Escolhe uma hora antes.', to_char(v_at at time zone 'Europe/Lisbon', 'DD/MM'), to_char(v_at at time zone 'Europe/Lisbon', 'HH24:MI');
    end if;
  end if;
  if coalesce(trim(p_nota), '') <> '' then
    insert into public.lead_events (lead_id, type, title, body, author_id) values (p_lead, 'note', 'Nota', trim(p_nota), auth.uid());
  end if;
  -- Em que tentativa vai: fica escrito na nota da tarefa.
  select coalesce(max(substring(note from '(\d+)\.ª tentativa$')::integer), 1) into v_n from public.lead_tasks
   where lead_id = p_lead and done_at is null and canceled_at is null and type in ('call', 'followup') and due_at <= now()
     and note ~ '^Relembrar a reunião · \d+\.ª tentativa$';
  update public.lead_tasks set done_at = now()
   where lead_id = p_lead and done_at is null and canceled_at is null and type in ('call', 'followup')
     and due_at < ((v_agora::date + 1)::timestamp at time zone 'Europe/Lisbon')
     and (due_at <= now() or (due_at at time zone 'Europe/Lisbon')::time = time '23:59:59');
  if p_resultado = 'relembrada' then
    insert into public.lead_events (lead_id, type, title, body, author_id)
    values (p_lead, 'auto', 'Reunião relembrada por telefone', null, auth.uid());
    v_msg := 'Reunião relembrada.';
  elsif p_resultado = 'nao_atendeu' then
    v_when := now() + interval '3 hours';
    if (v_when at time zone 'Europe/Lisbon')::time > time '18:30' or (v_when at time zone 'Europe/Lisbon')::date > v_agora::date then
      v_dia := v_agora::date + 1;
      while not private.wa_dia_util(v_dia) loop v_dia := v_dia + 1; end loop;
      -- Reunião logo de manhã: tenta uma hora antes, a partir das 9:00.
      v_when := greatest(least((v_dia + time '10:00') at time zone 'Europe/Lisbon', v_at - interval '1 hour'), (v_dia + time '09:00') at time zone 'Europe/Lisbon');
    end if;
    if v_n >= 3 or v_when > v_at - interval '15 minutes' then
      v_msg := case when v_n >= 3 then 'Não atendeu 3 vezes: não fica marcada outra chamada.'
                    else 'Não atendeu. Já não há tempo para outra tentativa antes da reunião.' end || ' A reunião continua marcada.';
    else
      insert into public.lead_tasks (lead_id, type, due_at, note, created_by)
      values (p_lead, 'call', v_when, 'Relembrar a reunião · ' || (v_n + 1) || '.ª tentativa', auth.uid());
      v_msg := 'Não atendeu. Volta à fila ' || to_char(v_when at time zone 'Europe/Lisbon', 'DD/MM "às" HH24:MI') || '. A reunião continua marcada.';
    end if;
  else
    insert into public.lead_tasks (lead_id, type, due_at, note, created_by)
    values (p_lead, case when p_resultado = 'mais_tarde' then 'call' else 'followup' end, p_quando, 'Relembrar a reunião', auth.uid());
    v_msg := 'Volta à fila ' || to_char(p_quando at time zone 'Europe/Lisbon', 'DD/MM "às" HH24:MI') || '. A reunião continua marcada.';
  end if;
  return jsonb_build_object('mensagem', v_msg);
end $$;
revoke all on function private.leads_fila_lembrete(uuid, text, timestamptz, text) from public, anon, authenticated;

-- leads_fila_resultado: com uma reunião por acontecer, estes resultados são sobre o lembrete. O resto fica igual.
-- As 2 horas são para a reunião que começa enquanto se está a ligar.
do $mig$
declare v text := pg_get_functiondef('public.leads_fila_resultado(uuid,text,timestamptz,text)'::regprocedure); v_novo text;
        a1 text := '''nao_atendeu'', ''mais_tarde'', ''follow_up'', ''qualificada'', ''desqualificada'')';
        a2 text := '  insert into public.lead_fila (lead_id) values (p_lead) on conflict (lead_id) do nothing;';
begin
  if v like '%leads_fila_lembrete%' then return; end if;
  if position(a1 in v) = 0 or position(a2 in v) = 0 then raise exception 'leads_fila_resultado não tem o texto esperado.'; end if;
  v_novo := replace(v, a1, '''nao_atendeu'', ''mais_tarde'', ''follow_up'', ''qualificada'', ''desqualificada'', ''relembrada'')');
  v_novo := replace(v_novo, a2, '  if p_resultado = ''relembrada'' or (p_resultado in (''nao_atendeu'', ''mais_tarde'', ''follow_up'') and v_pos >= 50
       and exists (select 1 from public.leads l where l.id = p_lead and l.meeting_at > now() - case when p_resultado = ''nao_atendeu'' then interval ''2 hours'' else interval ''0'' end)) then
    return private.leads_fila_lembrete(p_lead, p_resultado, p_quando, p_nota);
  end if;
' || a2);
  execute v_novo;
end $mig$;
