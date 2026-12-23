-- Aviso de lentidão: quando o servidor bloqueia, as tarefas automáticas não conseguem arrancar. Duas falhas dessas em
-- 6 minutos avisam a administração no telemóvel, no máximo uma vez por hora.
create or replace function private.leads_alerta_lentidao() returns integer
language plpgsql security definer set search_path to '' as $$
declare v_n integer; v_ult timestamptz;
begin
  select count(*) into v_n
    from (select status, return_message, start_time from cron.job_run_details order by runid desc limit 200) d
   where d.start_time > now() - interval '6 minutes' and d.status = 'failed' and d.return_message ilike '%startup timeout%';
  if v_n < 2 then return 0; end if;
  select value::timestamptz into v_ult from private.leads_config where key = 'alerta_lentidao_em';
  if v_ult > now() - interval '1 hour' then return 0; end if;
  insert into private.leads_config (key, value) values ('alerta_lentidao_em', now()::text)
  on conflict (key) do update set value = excluded.value;
  return private.leads_push(array(select p.id from public.profiles p where p.leads_role = 'admin' and p.leads_status = 'ativo'),
    'O Leads está lento', 'O servidor esteve bloqueado nos últimos minutos.', private.leads_app_link('lento=1'), 'leads-lento');
end $$;
revoke all on function private.leads_alerta_lentidao() from public, anon, authenticated;
select cron.schedule('leads-alerta-lentidao', '2-59/5 * * * *', 'select private.leads_alerta_lentidao()');

-- O projeto de testes não tem todas estas funções: só se mexe nas que existem.
do $$
declare f text;
begin
  foreach f in array array['public.opera_preco_tabela(text, integer)', 'public.opera_q(jsonb, text)', 'public.equipa_notify_emails()',
                           'public.opera_ler_plano(text)', 'public.opera_contratos_fecho_inicio()'] loop
    if to_regprocedure(f) is not null then execute format('alter function %s set search_path to %L', to_regprocedure(f), ''); end if;
  end loop;
end $$;

-- Menos trabalho por pedido. As regras de acesso perguntam quem está ligado uma vez por pedido, e não uma vez por linha.
-- O significado das regras não muda.
set local lock_timeout = '3s';
do $$
declare p record; v_q text; v_c text; v_n integer := 0;
begin
  for p in select * from pg_policies where schemaname = 'public'
              and tablename in ('profiles', 'lead_events', 'client_message_reads', 'lead_pausas')
              and coalesce(qual, '') || coalesce(with_check, '') like '%auth.uid()%'
              and coalesce(qual, '') || coalesce(with_check, '') not ilike '%select auth.uid()%' loop
    v_q := replace(p.qual, 'auth.uid()', '(select auth.uid())');
    v_c := replace(p.with_check, 'auth.uid()', '(select auth.uid())');
    execute format('alter policy %I on public.%I', p.policyname, p.tablename)
      || case when v_q is not null then ' using (' || v_q || ')' else '' end
      || case when v_c is not null then ' with check (' || v_c || ')' else '' end;
    v_n := v_n + 1;
  end loop;
  raise notice 'regras mudadas: %', v_n;
end $$;

-- Índices para as ligações às leads e aos clientes nas tabelas que crescem.
create index if not exists cloudtalk_events_lead_idx on public.cloudtalk_events (lead_id);
create index if not exists inbound_log_lead_idx on public.inbound_log (lead_id);
create index if not exists wa_queue_lead_idx on public.wa_queue (lead_id);
create index if not exists wa_queue_client_idx on public.wa_queue (client_id);
create index if not exists wa_messages_client_idx on public.wa_messages (client_id);
create index if not exists lead_notifications_lead_idx on public.lead_notifications (lead_id);
create index if not exists client_messages_lead_idx on public.client_messages (lead_id);

-- A Fila e o quadro não cabiam por pouco na memória de cada consulta e escreviam ficheiros temporários no disco.
do $$
declare f text;
begin
  foreach f in array array['public.leads_fila(uuid)', 'public.leads_pipeline_board(uuid, uuid, text, boolean, text, integer, integer, boolean)'] loop
    if to_regprocedure(f) is not null then execute format('alter function %s set work_mem to %L', to_regprocedure(f), '6MB'); end if;
  end loop;
end $$;
