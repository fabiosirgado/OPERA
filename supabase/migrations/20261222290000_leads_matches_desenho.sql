-- O que os ecrãs do desenho precisam: aceitar as regras da rede, visita marcada, conversas de match e números do Dashboard.

-- ============================================================ ENTRAR NA REDE
-- A OPERA convida (rede = true). Só depois de o administrador do cliente aceitar as regras é que o cliente vê cartões e os outros veem os dele.
alter table public.match_clientes add column regras_aceites_em timestamptz, add column regras_aceites_por uuid references public.profiles (id) on delete set null;

create or replace function private.match_rede_visivel(p_client uuid) returns boolean
language sql stable security definer set search_path = 'public' as $$
  select coalesce((select g.rede_ligada and mc.rede and mc.regras_aceites_em is not null and not mc.em_revisao and private.match_acesso(p_client)
                     from public.match_config g, public.match_clientes mc where mc.client_id = p_client), false);
$$;
create or replace view private.match_ativos with (security_invoker = true) as
  select p.*, mc.tipo cliente_tipo, (mc.rede and mc.regras_aceites_em is not null and not mc.em_revisao and private.match_acesso(p.client_id)) cliente_rede, l.phone_norm, private.match_acesso(p.client_id) acesso
    from public.match_perfis p
    join public.match_clientes mc on mc.client_id = p.client_id and mc.ativo
    join public.clients c on c.id = p.client_id and c.leads_enabled and c.leads_status = 'ativo' and c.service_type = 'imobiliario'
    left join public.leads l on l.id = p.lead_id
    left join public.lead_stages s on s.id = l.stage_id
   where p.estado = 'ativo' and cardinality(p.zonas) > 0
     and (p.lead_id is null or (not l.anonymized and not l.do_not_contact and s.position >= 50 and coalesce(s.key, '') <> 'desq'));

create function public.match_rede_entrar() returns void
language plpgsql security definer set search_path = 'public' as $$
declare v uuid := private.leads_my_client_id();
begin
  if v is null or private.leads_role() <> 'cliente_admin' then raise exception 'Só o administrador da vossa conta pode aceitar as regras da rede.'; end if;
  update public.match_clientes mc set regras_aceites_em = now(), regras_aceites_por = auth.uid()
    from public.match_config g where mc.client_id = v and mc.ativo and mc.rede and not mc.em_revisao and g.rede_ligada and mc.regras_aceites_em is null and private.match_acesso(v);
  if not found then
    if private.match_rede_visivel(v) then return; end if;
    raise exception 'A Rede OPERA ainda não está ligada para esta conta.';
  end if;
  perform public.leads_audit('match_rede_regras', jsonb_build_object('client_id', v, 'versao', '2026-12'));
  perform private.match_recalcular(null);
end;
$$;
revoke execute on function public.match_rede_entrar() from public, anon;
grant execute on function public.match_rede_entrar() to authenticated;

-- ============================================================ VISITA MARCADA
alter table public.matches add column visita_marcada_em timestamptz;
alter table public.match_eventos drop constraint match_eventos_passo_check;
alter table public.match_eventos add constraint match_eventos_passo_check check (passo in ('sugerido', 'visto', 'sim', 'passou', 'aceite', 'expirado', 'contacto', 'marcada', 'visita', 'sem_visita', 'negocio', 'sem_negocio'));

create function pg_temp.trocar(p_fn regprocedure, p_antes text, p_depois text) returns void language plpgsql as $f$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_antes in v) = 0 then raise exception '% não está como se esperava.', p_fn; end if;
  execute replace(v, p_antes, p_depois);
end $f$;
select pg_temp.trocar('public.match_marcar(uuid, text, numeric)', '  elsif p_passo in (''visita'', ''sem_visita'') then',
  '  elsif p_passo = ''marcada'' then update public.matches set visita_marcada_em = coalesce(visita_marcada_em, now()), contacto_em = coalesce(contacto_em, now()) where id = m.id;
  elsif p_passo in (''visita'', ''sem_visita'') then');
select pg_temp.trocar('private.match_json(public.matches, uuid)', '''visita'', m.visita,', '''visita'', m.visita, ''visita_marcada_em'', m.visita_marcada_em,');
-- O telefone da própria lead, para ligar a partir do match. Só para o dono.
select pg_temp.trocar('private.match_cartao_dono(public.match_perfis)', '''lead_id'', p.lead_id,', '''lead_id'', p.lead_id, ''telefone'', (select phone from public.leads where id = p.lead_id),');
select pg_temp.trocar('public.match_estado(uuid)', '''rede_aceite'', c.rede,', '''rede_aceite'', c.rede, ''rede_convite'', g.rede_ligada and c.rede and not c.em_revisao and c.regras_aceites_em is null and private.match_acesso(v), ''pode_aceitar_regras'', private.leads_role() = ''cliente_admin'',');
-- Na rede, primeiro casas e compradores diferentes: a mesma casa não gasta os cartões do dia.
select pg_temp.trocar('public.match_lista(text, uuid, uuid)', 'row_number() over (order by (case when p_vista', 'row_number() over (order by (case when p_vista = ''rede'' then (select count(*) from public.matches y where y.estado = ''sugerido'' and y.ambito = ''rede''
               and (case when m.client_oferta = v then y.procura_id = m.procura_id else y.oferta_id = m.oferta_id end) and v in (y.client_oferta, y.client_procura) and (y.pontos, y.id) > (m.pontos, m.id)) else 0 end), (case when p_vista');
drop function pg_temp.trocar(regprocedure, text, text);

-- ============================================================ CONVERSAS
-- As conversas com quem houve match, com a última mensagem.
create function public.match_conversas(p_client uuid default null) returns jsonb
language plpgsql stable security definer set search_path = 'public' as $$
declare v uuid := private.match_cliente(p_client);
begin
  if not private.match_mostrar(v) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(private.match_json(m, v) || jsonb_build_object('ultima', case when u.id is not null then
        jsonb_build_object('texto', left(u.texto, 160), 'criado_em', u.criado_em, 'minha', u.client_id = v) end) order by coalesce(u.criado_em, m.aceite_em) desc)
    from public.matches m
    left join lateral (select t.* from public.match_mensagens t where t.match_id = m.id order by t.criado_em desc limit 1) u on true
   where m.estado = 'aceite' and m.ambito = 'rede' and v in (m.client_oferta, m.client_procura)), '[]'::jsonb);
end;
$$;
revoke execute on function public.match_conversas(uuid) from public, anon;
grant execute on function public.match_conversas(uuid) to authenticated;

-- ============================================================ DASHBOARD
create function public.match_painel_rede(p_de date default null, p_ate date default null) returns jsonb
language plpgsql stable security definer set search_path = 'public' as $$
declare v_de timestamptz := coalesce(p_de, '2026-01-01'::date)::timestamp at time zone 'Europe/Lisbon';
        v_ate timestamptz := (coalesce(p_ate, (now() at time zone 'Europe/Lisbon')::date) + 1)::timestamp at time zone 'Europe/Lisbon';
begin
  if not private.leads_is_admin() then raise exception 'Só um administrador da OPERA vê estes valores.'; end if;
  return jsonb_build_object(
    -- Matches da rede sugeridos no período e até onde chegou cada um: cada barra é parte da anterior.
    'funil', (select jsonb_build_object('sugestoes', count(*), 'resposta', count(*) filter (where r.resp), 'sim', count(*) filter (where r.sim), 'aceites', count(*) filter (where m.aceite_em is not null),
                'visitas', count(*) filter (where m.aceite_em is not null and m.visita), 'negocios', count(*) filter (where m.aceite_em is not null and m.negocio))
       from public.matches m
       cross join lateral (select coalesce(bool_or(e.passo in ('sim', 'passou')), false) resp, coalesce(bool_or(e.passo = 'sim'), false) sim from public.match_eventos e where e.match_id = m.id) r
      where m.ambito = 'rede' and m.estado <> 'repetida' and (m.forca <> 'explorar' or r.resp) and m.criado_em >= v_de and m.criado_em < v_ate),
    'clientes', coalesce((select jsonb_agg(to_jsonb(q) order by q.sugestoes desc, q.nome) from (
       select c.id, c.name nome, mc.regras_aceites_em,
              count(m.id) sugestoes,
              count(m.id) filter (where exists (select 1 from public.match_eventos e where e.match_id = m.id and e.client_id = c.id and e.passo in ('sim', 'passou'))) responderam,
              count(m.id) filter (where m.aceite_em is not null) matches,
              count(m.id) filter (where m.visita) visitas, count(m.id) filter (where m.negocio) negocios
         from public.match_clientes mc join public.clients c on c.id = mc.client_id and c.leads_enabled and c.leads_status = 'ativo' and not c.leads_internal
         left join public.matches m on c.id in (m.client_oferta, m.client_procura) and m.estado <> 'repetida' and (m.forca <> 'explorar' or m.aceite_em is not null)
              and (m.ambito = 'base' or m.ambito = 'rede') and m.criado_em >= v_de and m.criado_em < v_ate
        where mc.ativo group by c.id, c.name, mc.regras_aceites_em) q), '[]'::jsonb),
    'ultimos', coalesce((select jsonb_agg(to_jsonb(q) order by q.aceite_em desc) from (
       select m.id, m.client_oferta cliente_id, a.name cliente_oferta, b.name cliente_procura, m.aceite_em, m.contacto_em, m.visita_marcada_em, m.visita, m.negocio, private.match_cartao(o) casa,
              exists (select 1 from public.match_mensagens t where t.match_id = m.id) conversa
         from public.matches m join public.clients a on a.id = m.client_oferta join public.clients b on b.id = m.client_procura join public.match_perfis o on o.id = m.oferta_id
        where m.estado = 'aceite' and m.aceite_em >= v_de and m.aceite_em < v_ate order by m.aceite_em desc limit 6) q), '[]'::jsonb));
end;
$$;
revoke execute on function public.match_painel_rede(date, date) from public, anon;
grant execute on function public.match_painel_rede(date, date) to authenticated;
