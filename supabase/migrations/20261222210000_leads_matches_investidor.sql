-- Matches: o investidor passa a ser um cliente SA que paga o Match à parte, e pode passar aos consultores
-- os proprietários que não lhe interessam (referências).
--
-- acesso 'amostra'   vê só quantas casas encaixam no que procura
-- acesso 'completo'  vê oportunidades e responde, até valido_ate (vazio = sem fim marcado)
-- Quando o SA (cliente ativo no Leads) ou o Match acabam, deixa de haver matches novos; os já aceites ficam.

alter table public.match_clientes
  add column acesso text not null default 'completo' check (acesso in ('amostra', 'completo')),
  add column mensalidade numeric(10, 2) check (mensalidade >= 0),
  add column valido_ate date,
  add column recebe_referencias boolean not null default false,
  add column zonas text[] not null default '{}',
  add column zonas_texto text;
alter table public.match_config
  add column match_investidor_valor numeric(10, 2) not null default 500 check (match_investidor_valor >= 0),
  add column referencia_valor numeric(10, 2) not null default 100 check (referencia_valor >= 0);

create function private.match_acesso(p_client uuid) returns boolean
language sql stable security definer set search_path = 'public' as $$
  select coalesce((select c.ativo and (c.tipo = 'consultor' or (c.acesso = 'completo' and (c.valido_ate is null or c.valido_ate >= (now() at time zone 'Europe/Lisbon')::date)))
                     from public.match_clientes c where c.client_id = p_client), false);
$$;

create or replace function private.match_rede_visivel(p_client uuid) returns boolean
language sql stable security definer set search_path = 'public' as $$
  select coalesce((select g.rede_ligada and mc.rede and private.match_acesso(p_client) from public.match_config g, public.match_clientes mc where mc.client_id = p_client), false);
$$;

create or replace view private.match_ativos with (security_invoker = true) as
  select p.*, mc.tipo cliente_tipo, (mc.rede and private.match_acesso(p.client_id)) cliente_rede, l.phone_norm, private.match_acesso(p.client_id) acesso
    from public.match_perfis p
    join public.match_clientes mc on mc.client_id = p.client_id and mc.ativo
    join public.clients c on c.id = p.client_id and c.leads_enabled and c.leads_status = 'ativo' and c.service_type = 'imobiliario'
    left join public.leads l on l.id = p.lead_id
    left join public.lead_stages s on s.id = l.stage_id
   where p.estado = 'ativo' and cardinality(p.zonas) > 0
     and (p.lead_id is null or (not l.anonymized and not l.do_not_contact and s.position >= 50 and coalesce(s.key, '') <> 'desq'));

-- O comprador direto é o critério do investidor.
create or replace function private.match_candidatos(p_perfil uuid default null)
returns table (oferta_id uuid, procura_id uuid, client_oferta uuid, client_procura uuid, ambito text, direto boolean,
               pontos smallint, forca text, razoes jsonb, repetida boolean)
language sql stable security definer set search_path = 'public' as $$
  with pares as (
    select o.id oid, d.id did, o.client_id oc, d.client_id dc,
           case when o.client_id = d.client_id then 'base' else 'rede' end amb,
           d.origem = 'investidor' dir,
           private.match_zona_pontos(o.zonas, d.zonas) z,
           case when o.quartos_min is null or (d.quartos_min is null and d.quartos_max is null) then null
                when o.quartos_min >= coalesce(d.quartos_min, 0) and o.quartos_min <= coalesce(d.quartos_max, 99) then 1
                when o.quartos_min = d.quartos_min - 1 or o.quartos_min = d.quartos_max + 1 then 0.4
                else 0 end t,
           case when o.preco is null or d.preco is null then null else o.preco / d.preco end r,
           o.tipo ot, d.tipo dt, o.extras oe, d.extras de, o.preco op, d.preco dp,
           (o.client_id <> d.client_id and (
              exists (select 1 from public.leads x where x.client_id = o.client_id and x.phone_norm = d.phone_norm and not x.anonymized)
              or exists (select 1 from public.leads x where x.client_id = d.client_id and x.phone_norm = o.phone_norm and not x.anonymized))) rep
      from private.match_ativos o
      join private.match_ativos d on d.lado = 'procura' and d.negocio = o.negocio
     where o.lado = 'oferta'
       and (p_perfil is null or p_perfil in (o.id, d.id))
       and (o.lead_id is null or d.lead_id is null or o.lead_id <> d.lead_id)
       and (o.phone_norm is null or d.phone_norm is null or o.phone_norm <> d.phone_norm)
       -- As leads de um investidor nunca vão para a rede como casas: só saem como referência, com autorização do proprietário.
       and ((o.client_id = d.client_id and o.acesso) or (o.client_id <> d.client_id and o.cliente_rede and d.cliente_rede and o.cliente_tipo = 'consultor'))
       and (o.tipo is null or d.tipo is null or o.tipo = d.tipo)),
  notas as (
    select *, round(40 * z + 25 * coalesce(t, 0.5)
                 + 20 * case when r is null then 0.5 when r <= 1.05 then 1 when r <= 1.15 then 0.6 when r <= 1.3 then 0.3 else 0 end
                 + 10 * case when cardinality(de) = 0 then 1 else (select count(*) from unnest(de) e where e = any (oe))::numeric / cardinality(de) end
                 + case when ot is not null and ot = dt then 5 else 0 end)::smallint n
      from pares where z > 0 and coalesce(t, 1) > 0 and coalesce(r, 1) <= 1.5)
  select oid, did, oc, dc, amb, dir, n,
         case when z = 1 and t = 1 and r <= 1.05 then 'forte'
              when z >= 0.5 and n >= 60 then 'provavel' else 'explorar' end,
         jsonb_build_array(
           jsonb_build_object('ponto', 'zona', 'ok', z = 1, 'texto', case when z = 1 then 'Zona certa' when z >= 0.7 then 'Mesmo concelho, falta a localidade'
              when z >= 0.5 then 'Mesmo concelho' else 'Concelho vizinho' end),
           jsonb_build_object('ponto', 'tipologia', 'ok', t = 1, 'texto', case when t is null then 'Tipologia por confirmar' when t = 1 then 'Tipologia certa' else 'Um quarto de diferença' end),
           jsonb_build_object('ponto', 'preco', 'ok', r <= 1.05, 'texto', case when r is null then 'Preço por confirmar' when r <= 1.05 then 'Dentro do valor'
              else private.match_euros(round(op - dp, -3)) || ' acima do valor' end))
         || case when cardinality(de) = 0 then '[]'::jsonb
                 when de <@ oe then jsonb_build_array(jsonb_build_object('ponto', 'extras', 'ok', true, 'texto', 'Tem o que é obrigatório'))
                 else jsonb_build_array(jsonb_build_object('ponto', 'extras', 'ok', false, 'texto', 'Confirmar: ' || (select string_agg(e, ', ') from unnest(de) e where e <> all (oe)))) end,
         rep
    from notas;
$$;

-- Amostra: quantas casas de outros clientes encaixam no que procura. Só o número.
create function private.match_amostra(p_client uuid) returns integer
language sql stable security definer set search_path = 'public' as $$
  select count(distinct o.id)::int from private.match_ativos d
    join private.match_ativos o on o.lado = 'oferta' and o.client_id <> d.client_id and o.cliente_rede and o.cliente_tipo = 'consultor' and o.negocio = d.negocio
   where d.client_id = p_client and d.origem = 'investidor'
     and private.match_zona_pontos(o.zonas, d.zonas) >= 0.5
     and (o.tipo is null or d.tipo is null or o.tipo = d.tipo)
     and (o.quartos_min is null or (o.quartos_min >= coalesce(d.quartos_min, 0) and o.quartos_min <= coalesce(d.quartos_max, 99)))
     and (o.preco is null or d.preco is null or o.preco <= d.preco * 1.15);
$$;

-- ============================================================ REFERÊNCIAS
-- Um proprietário que o investidor não vai comprar. O consultor vê primeiro um cartão sem nome nem contacto; ao aceitar,
-- a lead é criada na base dele. Só sai com a autorização do proprietário registada (quem a confirmou e quando).
create table public.match_referencias (
  id uuid primary key default gen_random_uuid(),
  perfil_id uuid references public.match_perfis (id) on delete set null,
  client_origem uuid references public.clients (id) on delete set null,
  autorizado_por uuid references public.profiles (id) on delete set null,
  autorizado_em timestamptz not null default now(),
  estado text not null default 'disponivel' check (estado in ('disponivel', 'aceite', 'retirada')),
  client_destino uuid references public.clients (id) on delete set null,
  aceite_por uuid references public.profiles (id) on delete set null,
  aceite_em timestamptz,
  valor numeric(10, 2),
  lead_destino uuid references public.leads (id) on delete set null,
  criado_em timestamptz not null default now()
);
create unique index match_referencias_ativa_uk on public.match_referencias (perfil_id) where estado in ('disponivel', 'aceite');
create index match_referencias_estado_idx on public.match_referencias (estado, criado_em);
create table public.match_referencia_recusas (
  referencia_id uuid not null references public.match_referencias (id) on delete cascade,
  client_id uuid not null references public.clients (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  criado_em timestamptz not null default now(),
  primary key (referencia_id, client_id)
);
alter table public.match_referencias enable row level security;
alter table public.match_referencia_recusas enable row level security;
revoke all on public.match_referencias, public.match_referencia_recusas from anon, authenticated;

-- Consultores que podem receber: rede e referências ligadas, zona deles e sem essa pessoa já na base.
create function private.match_referencia_para(r public.match_referencias, p_client uuid) returns boolean
language sql stable security definer set search_path = 'public' as $$
  select exists (
    select 1 from public.match_perfis p join public.leads l on l.id = p.lead_id
      join public.match_clientes c on c.client_id = p_client and c.tipo = 'consultor' and c.recebe_referencias
      join public.clients k on k.id = c.client_id and k.leads_enabled and k.leads_status = 'ativo'
     where p.id = r.perfil_id and r.estado = 'disponivel' and p_client <> r.client_origem and private.match_rede_visivel(p_client)
       and not l.anonymized and not l.do_not_contact
       and private.match_zona_pontos(p.zonas, c.zonas) >= 0.7
       and not exists (select 1 from public.leads x where x.client_id = p_client and x.phone_norm = l.phone_norm and not x.anonymized)
       and not exists (select 1 from public.match_referencia_recusas q where q.referencia_id = r.id and q.client_id = p_client));
$$;

create function public.match_referir(p_lead uuid, p_autorizado boolean) returns uuid
language plpgsql security definer set search_path = 'public' as $$
declare v uuid := private.leads_my_client_id(); p public.match_perfis; r public.match_referencias; c record;
begin
  if v is null or not exists (select 1 from public.match_clientes where client_id = v and tipo = 'investidor' and ativo) then raise exception 'Só um cliente investidor passa referências.'; end if;
  if not private.match_rede_visivel(v) then raise exception 'Para passar referências é preciso ter o Match e a rede ligados.'; end if;
  if p_autorizado is not true then raise exception 'Falta a autorização do proprietário.'; end if;
  select x.* into p from public.match_perfis x join public.leads l on l.id = x.lead_id
   where x.lead_id = p_lead and x.client_id = v and x.lado = 'oferta' and not l.anonymized and not l.do_not_contact and l.phone_norm is not null for update of x;
  if p.id is null then raise exception 'Preencham primeiro o imóvel e o telemóvel desta lead.'; end if;
  if cardinality(p.zonas) = 0 then raise exception 'Falta a zona do imóvel.'; end if;
  if exists (select 1 from public.match_referencias where perfil_id = p.id and estado in ('disponivel', 'aceite')) then raise exception 'Esta lead já foi passada à rede.'; end if;
  insert into public.match_referencias (perfil_id, client_origem, autorizado_por) values (p.id, v, auth.uid()) returning * into r;
  -- Deixa de contar como casa para ele próprio.
  update public.match_perfis set estado = 'pausado', atualizado_em = now() where id = p.id;
  for c in select client_id from public.match_clientes where recebe_referencias loop
    if private.match_referencia_para(r, c.client_id) then
      perform private.match_avisar(c.client_id, 'cliente', 'forte', null, 'Referência nova', 'Um investidor da Rede OPERA passou um proprietário na vossa zona. O primeiro a aceitar fica com ela.');
    end if;
  end loop;
  return r.id;
end;
$$;

create function public.match_referir_retirar(p_lead uuid) returns void
language plpgsql security definer set search_path = 'public' as $$
declare v uuid := private.leads_my_client_id(); v_perfil uuid;
begin
  update public.match_referencias r set estado = 'retirada' from public.match_perfis p
   where p.id = r.perfil_id and p.lead_id = p_lead and p.client_id = v and r.client_origem = v and r.estado = 'disponivel' returning p.id into v_perfil;
  if v_perfil is null then raise exception 'Esta referência já foi aceite ou retirada.'; end if;
  update public.match_perfis set estado = 'ativo', atualizado_em = now() where id = v_perfil;
end;
$$;

-- Consultor: o que pode aceitar e o que já aceitou. Investidor: o que passou.
create function public.match_referencias_lista(p_client uuid default null) returns jsonb
language plpgsql stable security definer set search_path = 'public' as $$
declare v uuid := private.match_cliente(p_client);
begin
  return jsonb_build_object(
    'valor', (select referencia_valor from public.match_config),
    'disponiveis', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'criado_em', r.criado_em, 'cartao', private.match_cartao(p)) order by r.criado_em)
       from public.match_referencias r join public.match_perfis p on p.id = r.perfil_id where r.estado = 'disponivel' and private.match_referencia_para(r, v)), '[]'::jsonb),
    'recebidas', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'aceite_em', r.aceite_em, 'valor', r.valor, 'lead_id', r.lead_destino, 'nome', l.name, 'investidor', c.name) order by r.aceite_em desc)
       from public.match_referencias r left join public.leads l on l.id = r.lead_destino left join public.clients c on c.id = r.client_origem where r.client_destino = v), '[]'::jsonb),
    'passadas', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'estado', r.estado, 'criado_em', r.criado_em, 'lead_id', p.lead_id, 'nome', l.name, 'cartao', private.match_cartao(p), 'consultor', d.name) order by r.criado_em desc)
       from public.match_referencias r join public.match_perfis p on p.id = r.perfil_id left join public.leads l on l.id = p.lead_id left join public.clients d on d.id = r.client_destino
      where r.client_origem = v and r.estado <> 'retirada'), '[]'::jsonb));
end;
$$;

-- p_valor: o valor que a pessoa viu no ecrã. Se entretanto mudou, não aceita às cegas.
create function public.match_referencia_responder(p_id uuid, p_sim boolean, p_valor numeric default null) returns jsonb
language plpgsql security definer set search_path = 'public' as $$
declare v uuid := private.leads_my_client_id(); r public.match_referencias; p public.match_perfis; l public.leads; v_valor numeric; v_lead uuid; v_perfil uuid;
begin
  if v is null then raise exception 'Só o cliente pode responder a uma referência.'; end if;
  select * into r from public.match_referencias where id = p_id for update;
  if r.id is null or not private.match_referencia_para(r, v) then raise exception 'Esta referência já não está disponível.'; end if;
  if not p_sim then
    insert into public.match_referencia_recusas (referencia_id, client_id, user_id) values (r.id, v, auth.uid()) on conflict do nothing;
    return jsonb_build_object('estado', 'recusada');
  end if;
  select referencia_valor into v_valor from public.match_config;
  if p_valor is distinct from v_valor then raise exception 'O valor da referência mudou. Atualizem o ecrã antes de aceitar.'; end if;
  select * into p from public.match_perfis where id = r.perfil_id;
  select * into l from public.leads where id = p.lead_id;
  insert into public.leads (client_id, name, phone, email, source, interest, stage_id, entry_stage, qualification)
  values (v, l.name, l.phone, l.email, 'Referência de investidor', l.interest, (select id from public.lead_stages where key = 'qualificada'), 'bd', '{"Objetivo": "Proprietário"}')
  returning id into v_lead;
  insert into public.lead_events (lead_id, type, title, body)
  values (v_lead, 'auto', 'Referência da Rede OPERA', 'Passada por ' || coalesce((select name from public.clients where id = r.client_origem), 'um investidor') || ', com a autorização do proprietário.');
  insert into public.match_perfis (client_id, lead_id, lado, origem, fonte, criado_por) values (v, v_lead, 'oferta', 'lead', p.fonte, auth.uid()) returning id into v_perfil;
  update public.match_perfis set negocio = p.negocio, zonas = p.zonas, zonas_texto = p.zonas_texto, tipo = p.tipo, quartos_min = p.quartos_min, quartos_max = p.quartos_max,
         preco = p.preco, extras = p.extras where id = v_perfil;
  update public.match_referencias set estado = 'aceite', client_destino = v, aceite_por = auth.uid(), aceite_em = now(), valor = v_valor, lead_destino = v_lead where id = r.id;
  perform private.match_avisar(r.client_origem, 'cliente', 'aceite', null, 'Referência aceite', (select name from public.clients where id = v) || ' ficou com o proprietário que passaram.');
  perform private.match_avisar(v, 'opera', 'aceite', null, 'Referência aceite', (select name from public.clients where id = v) || ' aceitou uma referência. Valor: ' || private.match_euros(v_valor) || '.');
  return jsonb_build_object('estado', 'aceite', 'lead_id', v_lead);
end;
$$;

-- ============================================================ FUNÇÕES QUE PASSAM A OLHAR PARA O ACESSO
create or replace function public.match_estado(p_client uuid default null) returns jsonb
language plpgsql stable security definer set search_path = 'public' as $$
declare v uuid; c public.match_clientes; g public.match_config; v_rede boolean;
begin
  if private.leads_is_opera() and p_client is null then return jsonb_build_object('ativo', true, 'opera', true); end if;
  v := private.match_cliente(p_client);
  select * into c from public.match_clientes where client_id = v;
  select * into g from public.match_config;
  if c.client_id is null or not c.ativo then return jsonb_build_object('ativo', false); end if;
  v_rede := private.match_rede_visivel(v);
  return jsonb_build_object('ativo', true, 'tipo', c.tipo, 'rede', v_rede, 'rede_global', g.rede_ligada, 'rede_aceite', c.rede,
    'acesso', private.match_acesso(v), 'valido_ate', c.valido_ate, 'recebe_referencias', c.recebe_referencias,
    'amostra', case when c.tipo = 'investidor' and not private.match_acesso(v) then private.match_amostra(v) end,
    'referencias', case when c.recebe_referencias then (select count(*) from public.match_referencias r where r.estado = 'disponivel' and private.match_referencia_para(r, v)) else 0 end,
    'limite', g.limite_diario, 'horas', g.horas_resposta,
    'telefone', private.match_telefone(auth.uid(), v),
    'respondidos_hoje', (select count(*) from public.match_eventos e where e.client_id = v and e.ambito = 'rede' and e.passo in ('sim', 'passou')
                          and (e.criado_em at time zone 'Europe/Lisbon')::date = (now() at time zone 'Europe/Lisbon')::date),
    'novos', (select count(*) from public.matches m where private.match_acesso(v) and m.estado = 'sugerido' and v in (m.client_oferta, m.client_procura)
                and (m.ambito = 'base' or v_rede) and (m.ambito = 'base' or (case when m.client_oferta = v then m.sim_oferta_em else m.sim_procura_em end) is null)
                and not exists (select 1 from public.match_eventos e where e.match_id = m.id and e.passo = 'visto' and e.client_id = v)),
    'por_ler', (select count(*) from public.match_mensagens t join public.matches m on m.id = t.match_id
                 where m.estado = 'aceite' and v in (m.client_oferta, m.client_procura) and t.client_id <> v
                   and t.criado_em > coalesce((select lido_em from public.match_leituras r where r.match_id = m.id and r.user_id = auth.uid()), '-infinity')));
end;
$$;

create or replace function public.match_lista(p_vista text, p_client uuid default null, p_lead uuid default null) returns jsonb
language plpgsql stable security definer set search_path = 'public' as $$
declare v uuid; v_limite integer := 200;
begin
  v := private.match_cliente(p_client);
  if not exists (select 1 from public.match_clientes where client_id = v and ativo) then return '[]'::jsonb; end if;
  if p_vista <> 'aceites' and not private.match_acesso(v) then return '[]'::jsonb; end if;
  if p_vista in ('rede', 'espera') and not private.match_rede_visivel(v) then return '[]'::jsonb; end if;
  if p_vista = 'rede' then
    select greatest(0, g.limite_diario - (public.match_estado(v) ->> 'respondidos_hoje')::int) into v_limite from public.match_config g;
  end if;
  return coalesce((
    select jsonb_agg(private.match_json(q.m, v) order by q.ordem, q.n) from (
      select m, row_number() over (order by (case when p_vista = 'aceites' then extract(epoch from m.aceite_em) else m.pontos end) desc, m.criado_em desc) n,
             case when p_vista = 'rede' and coalesce(m.sim_oferta_em, m.sim_procura_em) is not null then 0 else 1 end ordem
        from public.matches m
       where v in (m.client_oferta, m.client_procura)
         and case p_vista
               when 'base' then m.ambito = 'base' and m.estado = 'sugerido'
               when 'rede' then m.ambito = 'rede' and m.estado = 'sugerido' and (case when m.client_oferta = v then m.sim_oferta_em else m.sim_procura_em end) is null
               when 'espera' then m.ambito = 'rede' and m.estado = 'sugerido' and (case when m.client_oferta = v then m.sim_oferta_em else m.sim_procura_em end) is not null
               when 'aceites' then m.estado = 'aceite'
               else false end
         and (p_lead is null or exists (select 1 from public.match_perfis p where p.id in (m.oferta_id, m.procura_id) and p.lead_id = p_lead and p.client_id = v))
       order by ordem, n limit v_limite) q), '[]'::jsonb);
end;
$$;

create or replace function public.match_ver(p_match uuid, p_client uuid default null) returns jsonb
language plpgsql security definer set search_path = 'public' as $$
declare v uuid; m public.matches;
begin
  v := private.match_cliente(p_client);
  select * into m from public.matches where id = p_match;
  if m.id is null or v not in (m.client_oferta, m.client_procura) or m.estado = 'repetida' or (m.estado <> 'aceite' and not private.match_acesso(v))
     or (m.ambito = 'rede' and m.estado <> 'aceite' and not private.match_rede_visivel(v)) then raise exception 'Este match já não está disponível.'; end if;
  if not private.leads_is_opera() and not exists (select 1 from public.match_eventos e where e.match_id = m.id and e.passo = 'visto' and e.client_id = v) then
    insert into public.match_eventos (match_id, passo, client_id, user_id, ambito, direto, forca) values (m.id, 'visto', v, auth.uid(), m.ambito, m.direto, m.forca);
  end if;
  return private.match_json(m, v);
end;
$$;

create or replace function public.match_responder(p_match uuid, p_sim boolean, p_motivo text default null) returns jsonb
language plpgsql security definer set search_path = 'public' as $$
declare v uuid := private.leads_my_client_id(); m public.matches; v_oferta boolean; v_ja boolean; g public.match_config; v_hoje integer;
begin
  -- Só o cliente responde: a OPERA vê e mede, não aceita por ele.
  if v is null then raise exception 'Só o cliente pode responder a um match.'; end if;
  select * into g from public.match_config;
  -- Um pedido de cada vez por cliente: o limite do dia conta mesmo com dois toques seguidos.
  perform 1 from public.match_clientes where client_id = v and ativo for update;
  if not found then raise exception 'Os matches não estão ligados para este cliente.'; end if;
  if not private.match_acesso(v) then raise exception 'O acesso ao Match não está ativo. Falem com a OPERA.'; end if;
  select * into m from public.matches where id = p_match for update;
  if m.id is null or v not in (m.client_oferta, m.client_procura) then raise exception 'Este match já não está disponível.'; end if;
  if m.estado <> 'sugerido' then raise exception 'Este match já foi respondido ou deixou de estar disponível.'; end if;
  v_oferta := m.client_oferta = v;
  if m.ambito = 'rede' then
    if not private.match_rede_visivel(v) then raise exception 'A Rede OPERA não está ligada.'; end if;
    v_ja := case when v_oferta then m.sim_oferta_em is not null else m.sim_procura_em is not null end;
    if v_ja and p_sim then raise exception 'Já disseram que sim. Falta a resposta do outro consultor.'; end if;
    select count(*) into v_hoje from public.match_eventos e where e.client_id = v and e.ambito = 'rede' and e.passo in ('sim', 'passou')
       and (e.criado_em at time zone 'Europe/Lisbon')::date = (now() at time zone 'Europe/Lisbon')::date;
    if not v_ja and v_hoje >= g.limite_diario then raise exception 'Já viram os cartões de hoje. Amanhã há mais.'; end if;
    if p_sim and private.match_telefone(auth.uid(), v) is null then raise exception 'CONTACTO_EM_FALTA'; end if;
  end if;

  if not p_sim then
    update public.matches set estado = 'passado', passado_por_client = v, motivo = left(p_motivo, 200), expira_em = null, atualizado_em = now() where id = m.id returning * into m;
    insert into public.match_eventos (match_id, passo, client_id, user_id, ambito, direto, forca, detalhe) values (m.id, 'passou', v, auth.uid(), m.ambito, m.direto, m.forca, left(p_motivo, 200));
    return private.match_json(m, v);
  end if;

  insert into public.match_eventos (match_id, passo, client_id, user_id, ambito, direto, forca) values (m.id, 'sim', v, auth.uid(), m.ambito, m.direto, m.forca);
  update public.matches set
      sim_oferta_em = case when v_oferta then now() else sim_oferta_em end, sim_oferta_por = case when v_oferta then auth.uid() else sim_oferta_por end,
      sim_procura_em = case when m.client_procura = v then now() else sim_procura_em end, sim_procura_por = case when m.client_procura = v then auth.uid() else sim_procura_por end,
      expira_em = now() + make_interval(hours => g.horas_resposta), atualizado_em = now()
    where id = m.id returning * into m;
  if m.sim_oferta_em is not null and m.sim_procura_em is not null then
    update public.matches set estado = 'aceite', aceite_em = now(), expira_em = null where id = m.id returning * into m;
    insert into public.match_eventos (match_id, passo, client_id, user_id, ambito, direto, forca) values (m.id, 'aceite', v, auth.uid(), m.ambito, m.direto, m.forca);
    if m.ambito = 'rede' then
      perform private.match_avisar(case when v_oferta then m.client_procura else m.client_oferta end, 'cliente', 'aceite', m.id, 'É match',
        'O outro lado também disse que sim. Já podem ver o contacto e falar.');
      perform private.match_avisar(v, 'cliente', 'aceite', m.id, 'É match', 'Os dois lados disseram que sim. Já podem ver o contacto e falar.');
    end if;
    perform private.match_avisar(v, 'opera', 'aceite', m.id, 'Match aceite',
      (select string_agg(name, ' e ' order by name) from public.clients where id in (m.client_oferta, m.client_procura)) || case when m.ambito = 'base' then ' aceitou um match da própria base.' else ' fizeram match na rede.' end);
  elsif m.ambito = 'rede' then
    perform private.match_avisar(case when v_oferta then m.client_procura else m.client_oferta end, 'cliente', 'forte', m.id, 'Alguém disse que sim',
      'Um cliente da Rede OPERA quer falar sobre um match vosso. Têm ' || g.horas_resposta || ' horas para responder.');
  end if;
  return private.match_json(m, v);
end;
$$;

create or replace function public.match_perfil_lead_guardar(p_lead uuid, p_lado text, p jsonb) returns jsonb
language plpgsql security definer set search_path = 'public' as $$
declare v_id uuid; l public.leads;
begin
  if not private.leads_can_write(p_lead) then raise exception 'Sem permissão para mudar esta lead.'; end if;
  if p_lado not in ('oferta', 'procura') then raise exception 'Lado desconhecido.'; end if;
  select * into l from public.leads where id = p_lead;
  if l.anonymized then raise exception 'Os dados desta lead foram apagados.'; end if;
  if p_lado = 'procura' and exists (select 1 from public.match_clientes where client_id = l.client_id and tipo = 'investidor') then
    raise exception 'Num cliente investidor, o que procuram fica em Matches, não na lead.'; end if;
  select id into v_id from public.match_perfis where lead_id = p_lead and lado = p_lado;
  v_id := private.match_perfil_escrever(v_id, l.client_id, p_lead, p_lado, 'lead', p, 'manual');
  return (select private.match_perfil_json(x) from public.match_perfis x where x.id = v_id);
end;
$$;

create or replace function public.match_ia_guardar(p_lead uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = 'public' as $$
declare l public.leads; k text; v public.match_perfis; d jsonb; v_feitos text[] := '{}';
begin
  select * into l from public.leads where id = p_lead;
  if l.id is null or l.anonymized or not exists (select 1 from public.match_clientes c join public.clients x on x.id = c.client_id
       where c.client_id = l.client_id and c.ativo and x.service_type = 'imobiliario') then return jsonb_build_object('status', 'ignorado'); end if;
  -- Nas leads de um investidor só interessa a casa.
  foreach k in array case when (select tipo from public.match_clientes where client_id = l.client_id) = 'investidor' then array['oferta'] else array['oferta', 'procura'] end loop
    d := p -> k;
    continue when d is null or jsonb_typeof(d) <> 'object';
    v := null;
    select * into v from public.match_perfis where lead_id = p_lead and lado = k;
    continue when v.id is not null and v.fonte = 'manual';
    -- Uma chamada nova que não falou da zona não apaga a que já se sabia.
    if v.id is not null then
      d := jsonb_build_object('zonas_texto', v.zonas_texto, 'tipo', v.tipo, 'quartos_min', v.quartos_min, 'quartos_max', v.quartos_max,
                              'preco', v.preco, 'extras', v.extras, 'negocio', v.negocio, 'estado', v.estado)
           || (select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from jsonb_each(d) where value <> 'null'::jsonb and value <> '[]'::jsonb and value <> '""'::jsonb);
    end if;
    perform private.match_perfil_escrever(v.id, l.client_id, p_lead, k, 'lead', d, 'ia');
    v_feitos := v_feitos || k;
  end loop;
  return jsonb_build_object('status', 'processado', 'lados', v_feitos);
end;
$$;

create or replace function public.match_ia_por_ler(p_limit integer default 10) returns jsonb
language sql stable security definer set search_path = 'public' as $$
  select coalesce(jsonb_agg(q), '[]'::jsonb) from (
    select l.id, l.qualification, l.interest,
           (select string_agg(b, E'\n\n') from (select e.body b from public.lead_events e where e.lead_id = l.id and e.type = 'note' and not e.internal order by e.created_at desc limit 4) n) notas
      from public.leads l join public.lead_stages s on s.id = l.stage_id
      join public.match_clientes c on c.client_id = l.client_id and c.ativo
      join public.clients x on x.id = c.client_id and x.leads_status = 'ativo' and x.service_type = 'imobiliario'
     where s.position >= 50 and coalesce(s.key, '') <> 'desq' and not l.anonymized and not l.do_not_contact
       and not exists (select 1 from public.match_perfis p where p.lead_id = l.id)
       and exists (select 1 from public.lead_events e where e.lead_id = l.id and e.type = 'note' and not e.internal)
     order by l.created_at desc limit least(greatest(p_limit, 1), 25)) q;
$$;

create or replace function public.match_em_falta(p_client uuid default null) returns jsonb
language plpgsql stable security definer set search_path = 'public' as $$
begin
  if not private.leads_is_opera() then raise exception 'Só para a equipa OPERA.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('lead_id', q.id, 'nome', q.name, 'cliente', q.cliente, 'cor', q.color, 'lado', q.lado, 'falta', to_jsonb(q.falta), 'abre', q.abre)
                              order by q.abre desc, cardinality(q.falta), q.created_at desc) from (
    select * from (
      select l.id, l.name, l.created_at, c.name cliente, c.color, x.lado,
             array_remove(array[case when p.id is null or cardinality(p.zonas) = 0 then 'zona' end,
               case when p.id is null or (coalesce(p.tipo, 'apartamento') in ('apartamento', 'moradia') and p.quartos_min is null and p.quartos_max is null) then 'tipologia' end,
               case when p.id is null or p.preco is null then case x.lado when 'oferta' then 'preço' else 'valor máximo' end end], null) falta,
             (select count(*) from private.match_ativos a where a.client_id = l.client_id and a.lado <> x.lado) abre
        from public.leads l
        join public.lead_stages s on s.id = l.stage_id and s.position >= 50 and coalesce(s.key, '') <> 'desq'
        join public.match_clientes mc on mc.client_id = l.client_id and mc.ativo
        join public.clients c on c.id = l.client_id and c.leads_enabled and c.leads_status = 'ativo' and c.service_type = 'imobiliario'
        cross join (values ('oferta', 'Proprietário'), ('procura', 'Comprador')) x(lado, objetivo)
        left join public.match_perfis p on p.lead_id = l.id and p.lado = x.lado
       where not l.anonymized and not l.do_not_contact and (mc.tipo = 'consultor' or x.lado = 'oferta') and (p_client is null or l.client_id = p_client)
         and x.objetivo = any (private.leads_objetivo_tipos(l.qualification ->> 'Objetivo')) and coalesce(p.estado, 'ativo') = 'ativo') z
     where cardinality(z.falta) > 0 order by abre desc, cardinality(falta), created_at desc limit 200) q), '[]'::jsonb);
end;
$$;

create or replace function public.match_painel(p_de date default null, p_ate date default null) returns jsonb
language plpgsql stable security definer set search_path = 'public' as $$
declare v_de timestamptz := coalesce(p_de, '2026-01-01'::date)::timestamp at time zone 'Europe/Lisbon';
        v_ate timestamptz := (coalesce(p_ate, (now() at time zone 'Europe/Lisbon')::date) + 1)::timestamp at time zone 'Europe/Lisbon';
begin
  if not private.leads_is_opera() then raise exception 'Só para a equipa OPERA.'; end if;
  return jsonb_build_object(
    'config', (select to_jsonb(g) - 'id' from public.match_config g),
    'funil', (select jsonb_object_agg(a, jsonb_build_object('sugerido', (select count(*) from public.match_eventos e where e.passo = 'sugerido' and e.criado_em >= v_de and e.criado_em < v_ate and private.match_ambito(e.ambito, e.direto, a)),
         'visto', (select count(distinct e.match_id) from public.match_eventos e where e.passo = 'visto' and e.criado_em >= v_de and e.criado_em < v_ate and private.match_ambito(e.ambito, e.direto, a)),
         'aceite', (select count(*) from public.match_eventos e where e.passo = 'aceite' and e.criado_em >= v_de and e.criado_em < v_ate and private.match_ambito(e.ambito, e.direto, a)),
         'contacto', (select count(*) from public.match_eventos e where e.passo = 'contacto' and e.criado_em >= v_de and e.criado_em < v_ate and private.match_ambito(e.ambito, e.direto, a)),
         'visita', (select count(distinct e.match_id) from public.match_eventos e where e.passo = 'visita' and e.criado_em >= v_de and e.criado_em < v_ate and private.match_ambito(e.ambito, e.direto, a)),
         'negocio', (select count(distinct e.match_id) from public.match_eventos e where e.passo = 'negocio' and e.criado_em >= v_de and e.criado_em < v_ate and private.match_ambito(e.ambito, e.direto, a))))
       from unnest(array['base', 'rede', 'direto']) a),
    'valor', (select coalesce(sum(negocio_valor), 0) from public.matches where negocio and negocio_em >= v_de and negocio_em < v_ate),
    'motivos', coalesce((select jsonb_agg(jsonb_build_object('motivo', d, 'n', n) order by n desc) from (
       select coalesce(detalhe, 'Sem motivo') d, count(*) n from public.match_eventos where passo = 'passou' and criado_em >= v_de and criado_em < v_ate group by 1) q), '[]'::jsonb),
    'receita_match', (select coalesce(sum(mc.mensalidade), 0) from public.match_clientes mc join public.clients c on c.id = mc.client_id and c.leads_status = 'ativo' where mc.tipo = 'investidor' and private.match_acesso(mc.client_id)),
    'investidores', (select count(*) from public.match_clientes mc join public.clients c on c.id = mc.client_id and c.leads_status = 'ativo' where mc.tipo = 'investidor' and private.match_acesso(mc.client_id)),
    'referencias', (select jsonb_build_object('passadas', count(*) filter (where criado_em >= v_de and criado_em < v_ate), 'aceites', count(*) filter (where aceite_em >= v_de and aceite_em < v_ate),
        'valor', coalesce(sum(valor) filter (where aceite_em >= v_de and aceite_em < v_ate), 0)) from public.match_referencias),
    'referencias_por_faturar', coalesce((select jsonb_agg(jsonb_build_object('cliente', nome, 'n', n, 'valor', valor) order by nome) from (
        select c.name nome, count(*) n, sum(r.valor) valor from public.match_referencias r join public.clients c on c.id = r.client_destino
         where r.estado = 'aceite' and r.aceite_em >= v_de and r.aceite_em < v_ate group by c.name) q), '[]'::jsonb),
    'repetidas', (select count(*) from public.matches where estado = 'repetida'),
    'parados', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'aceite_em', m.aceite_em, 'ambito', m.ambito, 'direto', m.direto, 'cliente_oferta', a.name, 'cliente_procura', b.name, 'cliente_id', m.client_oferta,
         'motivo', case when m.contacto_em is null then 'Sem contacto' else 'Visita por confirmar' end) order by m.aceite_em)
       from public.matches m join public.clients a on a.id = m.client_oferta join public.clients b on b.id = m.client_procura
      where m.estado = 'aceite' and m.negocio is null and ((m.contacto_em is null and m.aceite_em < now() - interval '2 days') or (m.visita is null and m.aceite_em < now() - interval '10 days'))), '[]'::jsonb),
    'clientes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.name, 'cor', c.color, 'ativo', coalesce(mc.ativo, false), 'tipo', coalesce(mc.tipo, 'consultor'), 'rede', coalesce(mc.rede, false), 'acesso', coalesce(mc.acesso, 'amostra'), 'mensalidade', mc.mensalidade, 'valido_ate', mc.valido_ate, 'com_acesso', private.match_acesso(c.id),
         'recebe_referencias', coalesce(mc.recebe_referencias, false), 'zonas_texto', mc.zonas_texto,
         'ofertas', (select count(*) from private.match_ativos p where p.client_id = c.id and p.lado = 'oferta'),
         'procuras', (select count(*) from private.match_ativos p where p.client_id = c.id and p.lado = 'procura'),
         'por_ver', (select count(*) from public.matches m where m.estado = 'sugerido' and c.id in (m.client_oferta, m.client_procura) and m.ambito = 'base'),
         'aceites', (select count(*) from public.matches m where m.aceite_em >= v_de and m.aceite_em < v_ate and c.id in (m.client_oferta, m.client_procura))) order by c.name)
       from public.clients c left join public.match_clientes mc on mc.client_id = c.id
      where c.leads_enabled and c.leads_status = 'ativo' and c.service_type = 'imobiliario' and not c.leads_internal), '[]'::jsonb));
end;
$$;

drop function public.match_cliente_definir(uuid, boolean, text, boolean);
create function public.match_cliente_definir(p_client uuid, p jsonb) returns void
language plpgsql security definer set search_path = 'public' as $$
declare a public.match_clientes; v_tipo text := p ->> 'tipo'; v_rede boolean := coalesce((p ->> 'rede')::boolean, false);
begin
  if not private.leads_is_admin() then raise exception 'Só um administrador da OPERA pode mudar isto.'; end if;
  select * into a from public.match_clientes where client_id = p_client;
  if a.tipo <> v_tipo and exists (select 1 from public.match_perfis where client_id = p_client) then raise exception 'Este cliente já tem dados de matches: o tipo não pode mudar.'; end if;
  if v_tipo = 'consultor' and coalesce((p ->> 'recebe_referencias')::boolean, false) and cardinality(private.match_zonas_de(p ->> 'zonas_texto')) = 0 then
    raise exception 'Para receber referências, indica as zonas do consultor.'; end if;
  insert into public.match_clientes (client_id, ativo, tipo, rede, rede_aceite_em, acesso, mensalidade, valido_ate, recebe_referencias, zonas, zonas_texto)
  values (p_client, coalesce((p ->> 'ativo')::boolean, false), v_tipo, v_rede, case when v_rede then now() end,
          case when v_tipo = 'investidor' then coalesce(p ->> 'acesso', 'amostra') else 'completo' end,
          case when v_tipo = 'investidor' then coalesce(nullif(p ->> 'mensalidade', '')::numeric, (select match_investidor_valor from public.match_config)) end,
          case when v_tipo = 'investidor' then nullif(p ->> 'valido_ate', '')::date end,
          v_tipo = 'consultor' and coalesce((p ->> 'recebe_referencias')::boolean, false),
          private.match_zonas_de(p ->> 'zonas_texto'), nullif(btrim(p ->> 'zonas_texto'), ''))
  on conflict (client_id) do update set ativo = excluded.ativo, tipo = excluded.tipo, rede = excluded.rede, acesso = excluded.acesso, mensalidade = excluded.mensalidade,
     valido_ate = excluded.valido_ate, recebe_referencias = excluded.recebe_referencias, zonas = excluded.zonas, zonas_texto = excluded.zonas_texto,
     rede_aceite_em = case when excluded.rede then coalesce(match_clientes.rede_aceite_em, now()) end;
  perform public.leads_audit('match_cliente', p || jsonb_build_object('client_id', p_client));
  perform private.match_recalcular(null);
end;
$$;

drop function public.match_config_guardar(boolean, integer, integer);
create function public.match_config_guardar(p_rede boolean, p_limite integer, p_horas integer, p_match_valor numeric default 500, p_referencia_valor numeric default 100) returns void
language plpgsql security definer set search_path = 'public' as $$
begin
  if not private.leads_is_admin() then raise exception 'Só um administrador da OPERA pode mudar isto.'; end if;
  update public.match_config set rede_ligada = p_rede, limite_diario = p_limite, horas_resposta = p_horas, match_investidor_valor = p_match_valor, referencia_valor = p_referencia_valor where id;
  perform public.leads_audit('match_config', jsonb_build_object('rede', p_rede, 'limite', p_limite, 'horas', p_horas, 'match', p_match_valor, 'referencia', p_referencia_valor));
end;
$$;

-- ============================================================ PERMISSÕES
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname like 'match\_%' and n.nspname in ('public', 'private') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'match\_%'
              and p.proname not in ('match_ia_guardar', 'match_ia_por_ler', 'match_avisos_claim', 'match_avisos_done') loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
