-- Os matches passam a ter a sua própria função (leads-matches): envia os emails dos matches e lê as notas com a IA.
-- As funções leads-notify e leads-cloudtalk, que tratam dos avisos e das chamadas de hoje, ficam como estavam.

create table public.match_ia_lidas (
  lead_id uuid primary key references public.leads (id) on delete cascade,
  lida_em timestamptz not null default now(),
  falhas integer not null default 0
);
alter table public.match_ia_lidas enable row level security;
revoke all on public.match_ia_lidas from anon, authenticated;

create function private.match_kick() returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_key text;
begin
  select value into v_url from private.leads_config where key = 'functions_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'leads_inbound_secret';
  if v_url is null or v_key is null then return; end if;
  perform net.http_post(url := v_url || '/leads-matches', headers := jsonb_build_object('Content-Type', 'application/json', 'x-opera-secret', v_key),
    body := '{}'::jsonb, timeout_milliseconds := 120000);
end;
$$;

-- Leads qualificadas, de clientes com os matches ligados, com uma nota mais recente do que a última leitura.
create function private.match_ia_pendentes() returns table (id uuid, nota_em timestamptz)
language sql stable security definer set search_path = 'public' as $$
  select l.id, n.em
    from public.leads l join public.lead_stages s on s.id = l.stage_id
    join public.match_clientes c on c.client_id = l.client_id and c.ativo
    join public.clients x on x.id = c.client_id and x.leads_enabled and x.leads_status = 'ativo' and x.service_type = 'imobiliario'
    join lateral (select max(e.created_at) em from public.lead_events e where e.lead_id = l.id and e.type = 'note' and not e.internal) n on n.em is not null
    left join public.match_ia_lidas i on i.lead_id = l.id
   where s.position >= 50 and coalesce(s.key, '') <> 'desq' and not l.anonymized and not l.do_not_contact
     and coalesce(i.falhas, 0) < 3 and n.em > coalesce(i.lida_em, '-infinity');
$$;

drop function public.match_ia_por_ler(integer);
-- Reserva algumas leads (duas chamadas ao mesmo tempo não leem a mesma) e devolve as notas.
create function public.match_ia_claim(p_limit integer default 5) returns jsonb
language plpgsql security definer set search_path = 'public' as $$
declare v_ids uuid[];
begin
  perform pg_advisory_xact_lock(hashtext('opera_match_ia'));
  select array_agg(q.id) into v_ids from (select p.id from private.match_ia_pendentes() p order by p.nota_em desc limit least(greatest(p_limit, 1), 25)) q;
  insert into public.match_ia_lidas (lead_id) select unnest(v_ids) on conflict (lead_id) do update set lida_em = now();
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'interest', l.interest, 'qualification', l.qualification,
      'notas', (select string_agg(b, E'\n\n') from (select e.body b from public.lead_events e where e.lead_id = l.id and e.type = 'note' and not e.internal order by e.created_at desc limit 4) n)))
    from public.leads l where l.id = any (v_ids)), '[]'::jsonb);
end;
$$;
-- p_contar falso: a falha não é da lead (chave, saldo ou serviço em baixo). Volta à fila sem gastar tentativas.
create function public.match_ia_falhou(p_lead uuid, p_contar boolean default true) returns void
language sql security definer set search_path = 'public' as $$
  update public.match_ia_lidas set lida_em = '-infinity', falhas = falhas + p_contar::int where lead_id = p_lead;
$$;
-- A função chama isto no fim: se ainda houver trabalho, volta a correr.
create function public.match_continuar() returns boolean
language plpgsql security definer set search_path = 'public' as $$
begin
  if exists (select 1 from private.match_ia_pendentes()) or exists (select 1 from public.match_avisos where estado = 'pendente' and proxima <= now()) then
    perform private.match_kick(); return true;
  end if;
  return false;
end;
$$;

-- Botão "Ler as notas" do Dashboard Admin: arranca a leitura e diz quantas faltam.
create function public.match_ler_notas(p_arrancar boolean default true) returns integer
language plpgsql security definer set search_path = 'public' as $$
declare v integer;
begin
  if not private.leads_is_admin() then raise exception 'Só um administrador da OPERA pode ler as notas.'; end if;
  if p_arrancar then update public.match_ia_lidas set falhas = 0 where falhas > 0; end if;
  select count(*) into v from private.match_ia_pendentes();
  if p_arrancar and v > 0 then perform private.match_kick(); end if;
  return v;
end;
$$;

-- Os emails dos matches saem pela função nova.
do $$
declare v text := pg_get_functiondef('private.match_avisar(uuid, text, text, uuid, text, text)'::regprocedure);
begin
  if position('private.leads_notify_kick()' in v) = 0 then raise exception 'match_avisar não está como se esperava.'; end if;
  execute replace(v, 'private.leads_notify_kick()', 'private.match_kick()');
end $$;
select cron.unschedule('match-avisos');
select cron.schedule('match-processar', '*/5 * * * *', $$select private.match_kick() where exists (select 1 from public.match_avisos where estado = 'pendente' and proxima <= now()) or exists (select 1 from private.match_ia_pendentes())$$);

revoke execute on function private.match_kick(), private.match_ia_pendentes(), public.match_ia_claim(integer), public.match_ia_falhou(uuid, boolean), public.match_continuar(), public.match_ler_notas(boolean) from public, anon, authenticated;
grant execute on function public.match_ler_notas(boolean) to authenticated;

-- Importar outra vez o mesmo Excel atualiza os imóveis (pelo link ou, sem link, pela referência) e não volta a abrir os já fechados.
do $$
declare v text := pg_get_functiondef('public.match_carteira_importar(jsonb, uuid)'::regprocedure);
        a text := 'select id into v_id from public.match_perfis where client_id = v and ligacao = nullif(btrim(r ->> ''ligacao''), '''') and lead_id is null;';
begin
  if position(a in v) = 0 then raise exception 'match_carteira_importar não está como se esperava.'; end if;
  execute replace(v, a, $n$v_id := null;
      select id, r || jsonb_build_object('estado', estado) into v_id, r from public.match_perfis
       where client_id = v and lead_id is null and origem = 'carteira'
         and (ligacao = nullif(btrim(r ->> 'ligacao'), '') or (titulo = left(btrim(r ->> 'titulo'), 160) and (ligacao is null or nullif(btrim(r ->> 'ligacao'), '') is null)))
       order by (ligacao is not null) desc limit 1;
      if v_id is null then r := p_linhas -> (i - 1); end if;$n$);
end $$;
