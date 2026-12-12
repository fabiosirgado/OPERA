-- Fila: uma tentativa marcada sozinha (3 horas depois) que caia depois das 18:30 passa para as 10:00 do dia útil
-- seguinte (antes era depois das 19:00). Assim não ficam chamadas para as 18:30 a 19:00, quando já ninguém liga,
-- a aparecer como tarefas atrasadas na manhã seguinte. Atualiza também o comentário do horário no leads_dashboard.
do $mig$
declare
  d text;
begin
  d := pg_get_functiondef('public.leads_fila_resultado(uuid,text,timestamptz,text)'::regprocedure);
  if strpos(d, $s$time '19:00'$s$) = 0 then raise exception 'leads_fila_resultado sem a regra das 19:00; nada alterado.'; end if;
  d := replace(replace(d, $s$time '19:00'$s$, $s$time '18:30'$s$), 'depois das 19:00', 'depois das 18:30');
  execute d;

  d := pg_get_functiondef('public.leads_dashboard(uuid,text,date,date)'::regprocedure);
  d := replace(d, '9:30 às 19:00', '9:30 às 18:30');
  execute d;
end
$mig$;
