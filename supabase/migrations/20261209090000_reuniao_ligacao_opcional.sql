-- Setting B2B: a ligação da reunião deixa de ser obrigatória para Reunião Agendada.
-- A marcação é feita na agenda do cliente dentro do Leads; basta o dia, a hora e quem faz a reunião.
do $$
declare v_src text; v_old text := $o$ or coalesce(btrim(new.meeting_with), '') = ''
                                  or coalesce(btrim(new.meeting_link), '') = '') then
      raise exception 'Para agendar a reunião indica a data e a hora, quem faz a reunião e a ligação.';$o$;
  v_new text := $n$ or coalesce(btrim(new.meeting_with), '') = '') then
      raise exception 'Para agendar a reunião indica a data e a hora e quem faz a reunião.';$n$;
begin
  select pg_get_functiondef('public.leads_require_objetivo'::regproc) into v_src;
  if (length(v_src) - length(replace(v_src, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'leads_require_objetivo: trecho esperado não encontrado';
  end if;
  execute replace(v_src, v_old, v_new);
end $$;
