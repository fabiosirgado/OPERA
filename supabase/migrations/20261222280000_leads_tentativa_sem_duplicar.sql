-- Uma lead não fica com a tentativa automática ("2.ª tentativa") e com a tarefa que o gestor marcou à mão.
-- 1) "Não atendeu" (Power ou botão): se já há uma chamada ou follow up marcado à mão para mais tarde, essa data fica e
--    não se cria a tentativa automática. Uma tentativa automática ainda por fazer é substituída pela nova.
-- 2) Quando o gestor marca uma chamada ou follow up à mão, a tentativa automática que estava por fazer é cancelada.
-- As tarefas criadas pelo sistema (a lead ligou, resposta no WhatsApp) não mexem em nada.

create or replace function private.lead_task_automatica(p_note text) returns boolean
language sql immutable set search_path to '' as $$ select coalesce(p_note, '') ~ '^\d+\.ª tentativa$' $$;
revoke all on function private.lead_task_automatica(text) from public, anon, authenticated;

create or replace function private.lead_tasks_manual_substitui() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  update public.lead_tasks set canceled_at = now()
   where lead_id = new.lead_id and id <> new.id and type = 'call' and done_at is null and canceled_at is null
     and private.lead_task_automatica(note);
  return null;
end $$;
revoke all on function private.lead_tasks_manual_substitui() from public, anon, authenticated;

create or replace function private.lead_tasks_e_manual(p_type text, p_note text) returns boolean
language sql stable set search_path to '' as $$
  select auth.uid() is not null and p_type in ('call', 'followup') and coalesce(p_note, '') !~ '^\d+\.ª tentativa$' $$;
grant execute on function private.lead_tasks_e_manual(text, text) to authenticated, service_role;

drop trigger if exists lead_tasks_manual_substitui on public.lead_tasks;
create trigger lead_tasks_manual_substitui after insert on public.lead_tasks
  for each row when (private.lead_tasks_e_manual(new.type, new.note)) execute function private.lead_tasks_manual_substitui();

do $mig$
declare
  v_def text := pg_get_functiondef('public.leads_fila_resultado(uuid,text,timestamptz,text)'::regprocedure);
  alvos text[][] := array[
    [$a$v_max integer; v_dia date;$a$, $b$v_max integer; v_dia date; v_manual timestamptz;$b$],
    [$a$  if p_resultado = 'nao_atendeu' and v_wa then$a$,
     $b$  if p_resultado = 'nao_atendeu' then
    -- A data que o gestor marcou à mão manda; uma tentativa automática por fazer dá lugar à nova.
    select min(t.due_at) into v_manual from public.lead_tasks t
     where t.lead_id = p_lead and t.done_at is null and t.canceled_at is null and t.type in ('call', 'followup')
       and t.due_at > now() and not private.lead_task_automatica(t.note);
    update public.lead_tasks set canceled_at = now()
     where lead_id = p_lead and done_at is null and canceled_at is null and type = 'call' and private.lead_task_automatica(note);
  end if;

  if p_resultado = 'nao_atendeu' and v_wa then$b$],
    [$a$      insert into public.lead_tasks (lead_id, type, due_at, note, created_by)
      values (p_lead, 'call', v_when, (v_sr + 1) || '.ª tentativa', auth.uid());
      v_msg := (v_sr + 1) || '.ª tentativa marcada para ' || to_char(v_when at time zone 'Europe/Lisbon', 'DD/MM "às" HH24:MI') || '.';$a$,
     $b$      if v_manual is not null then
        v_msg := 'Não atendeu. Fica a tarefa que já marcaste para ' || to_char(v_manual at time zone 'Europe/Lisbon', 'DD/MM') || '.';
      else
        insert into public.lead_tasks (lead_id, type, due_at, note, created_by)
        values (p_lead, 'call', v_when, (v_sr + 1) || '.ª tentativa', auth.uid());
        v_msg := (v_sr + 1) || '.ª tentativa marcada para ' || to_char(v_when at time zone 'Europe/Lisbon', 'DD/MM "às" HH24:MI') || '.';
      end if;$b$],
    [$a$      insert into public.lead_tasks (lead_id, type, due_at, note, created_by) values (p_lead, 'call', v_when, '2.ª tentativa', auth.uid());
      v_msg := '2.ª tentativa marcada para ' || to_char(v_when at time zone 'Europe/Lisbon', 'DD/MM "às" HH24:MI') || '.';$a$,
     $b$      if v_manual is not null then
        v_msg := 'Não atendeu. Fica a tarefa que já marcaste para ' || to_char(v_manual at time zone 'Europe/Lisbon', 'DD/MM') || '.';
      else
        insert into public.lead_tasks (lead_id, type, due_at, note, created_by) values (p_lead, 'call', v_when, '2.ª tentativa', auth.uid());
        v_msg := '2.ª tentativa marcada para ' || to_char(v_when at time zone 'Europe/Lisbon', 'DD/MM "às" HH24:MI') || '.';
      end if;$b$]];
  i integer;
begin
  for i in 1 .. array_length(alvos, 1) loop
    if (length(v_def) - length(replace(v_def, alvos[i][1], ''))) / length(alvos[i][1]) <> 1 then
      raise exception 'Excerto % não encontrado uma só vez.', i;
    end if;
    v_def := replace(v_def, alvos[i][1], alvos[i][2]);
  end loop;
  execute v_def;
end $mig$;
