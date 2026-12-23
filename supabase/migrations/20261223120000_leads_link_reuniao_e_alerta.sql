-- 1) Link da reunião: a agenda do cliente (GoHighLevel, Google) avisa a função leads-agenda e o link de entrada na
--    reunião fica sozinho na lead. Pode chegar antes ou depois de o gestor registar a reunião no Leads.
-- 2) Aviso à administração quando o servidor fica bloqueado.
-- 3) search_path fixo nas cinco funções que ainda não o tinham.

create table if not exists private.reuniao_tokens (
  client_id uuid primary key references public.clients(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create table if not exists private.reuniao_links (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients(id) on delete cascade,
  phone_norm text,
  email text,
  starts_at timestamptz,
  link text not null,
  received_at timestamptz not null default now()
);
create index if not exists reuniao_links_contacto_idx on private.reuniao_links (client_id, received_at desc);
revoke all on private.reuniao_tokens, private.reuniao_links from public, anon, authenticated;

-- Cria (ou troca) o endereço de um cliente. Devolve o código uma única vez; só fica guardada a impressão digital.
create or replace function private.reuniao_token_criar(p_client uuid) returns text
language plpgsql security definer set search_path to '' as $$
declare v text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  insert into private.reuniao_tokens (client_id, token_hash) values (p_client, encode(extensions.digest(v, 'sha256'), 'hex'))
  on conflict (client_id) do update set token_hash = excluded.token_hash, created_at = now(), last_used_at = null;
  return v;
end $$;
revoke all on function private.reuniao_token_criar(uuid) from public, anon, authenticated;

-- O link recebido para este contacto: primeiro o da mesma hora; senão o último das últimas 24 horas.
create or replace function private.reuniao_link_de(p_client uuid, p_phone text, p_email text, p_at timestamptz) returns text
language sql stable security definer set search_path to '' as $$
  select r.link from private.reuniao_links r
   where r.client_id = p_client
     and ((nullif(p_phone, '') is not null and r.phone_norm = p_phone)
          or (nullif(lower(trim(p_email)), '') is not null and r.email = lower(trim(p_email))))
     and (r.starts_at = p_at or r.received_at > now() - interval '24 hours')
   order by (r.starts_at is not distinct from p_at) desc, r.received_at desc, r.id desc limit 1;
$$;
revoke all on function private.reuniao_link_de(uuid, text, text, timestamptz) from public, anon, authenticated;

create or replace function private.leads_reuniao_link_gatilho() returns trigger
language plpgsql security definer set search_path to '' as $$
declare v text;
begin
  -- Um link escrito à mão manda. Procura-se quando está vazio, ou quando a reunião mudou de hora e o link é o antigo.
  if coalesce(trim(new.meeting_link), '') = ''
     or (tg_op = 'UPDATE' and new.meeting_at is distinct from old.meeting_at and new.meeting_link is not distinct from old.meeting_link) then
    v := private.reuniao_link_de(new.client_id, private.leads_normalize_phone(new.phone), new.email, new.meeting_at);
    if v is not null then new.meeting_link := v; end if;
  end if;
  return new;
end $$;
revoke all on function private.leads_reuniao_link_gatilho() from public, anon, authenticated;
drop trigger if exists leads_reuniao_link on public.leads;
create trigger leads_reuniao_link before insert or update of meeting_at, meeting_link on public.leads
  for each row when (new.meeting_at is not null) execute function private.leads_reuniao_link_gatilho();

-- Chamada pela função leads-agenda (service_role).
create or replace function public.leads_reuniao_link_receber(p_token text, p_phone text, p_email text, p_link text, p_starts_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_client uuid; v_phone text := private.leads_normalize_phone(p_phone); v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
        v_link text := trim(coalesce(p_link, '')); v_n integer;
begin
  update private.reuniao_tokens t set last_used_at = now()
    from public.clients c
   where c.id = t.client_id and c.leads_enabled and c.leads_status = 'ativo'
     and t.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
  returning t.client_id into v_client;
  if v_client is null then return jsonb_build_object('http', 401, 'error', 'Endereço inválido.'); end if;
  if v_phone is null and v_email is null then return jsonb_build_object('http', 422, 'error', 'Falta o telefone ou o email.'); end if;
  if v_link !~ '^https://[^\s"<>]+$' or length(v_link) > 500 then return jsonb_build_object('http', 422, 'error', 'Falta o link da reunião.'); end if;

  -- Reunião por fazer sem link, ou com um link que também chegou por aqui: fica com este. Um link escrito à mão não muda.
  update public.leads l set meeting_link = v_link
   where l.client_id = v_client and not l.anonymized and l.meeting_at > now() - interval '1 hour'
     and ((v_phone is not null and l.phone_norm = v_phone) or (v_email is not null and lower(l.email) = v_email))
     and l.meeting_link is distinct from v_link
     and (coalesce(trim(l.meeting_link), '') = ''
          or exists (select 1 from private.reuniao_links r where r.client_id = v_client and r.link = l.meeting_link
                       and (r.phone_norm = v_phone or r.email = v_email)));
  get diagnostics v_n = row_count;
  insert into private.reuniao_links (client_id, phone_norm, email, starts_at, link) values (v_client, v_phone, v_email, p_starts_at, v_link);
  delete from private.reuniao_links where received_at < now() - interval '90 days';
  return jsonb_build_object('http', 200, 'status', case when v_n > 0 then 'atualizada' else 'guardado' end);
end $$;
revoke all on function public.leads_reuniao_link_receber(text, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.leads_reuniao_link_receber(text, text, text, text, timestamptz) to service_role;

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
