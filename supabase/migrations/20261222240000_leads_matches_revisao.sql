-- Modo de revisão: os matches de um cliente correm e a OPERA vê-os, mas o cliente não vê nem recebe nada.
-- Todos os clientes começam em revisão. Só depois de a OPERA rever os primeiros matches é que se mostra ao cliente.
alter table public.match_clientes add column em_revisao boolean not null default true;

-- O cliente já pode ver? (a equipa OPERA vê sempre os clientes com matches ligados)
create function private.match_mostrar(p_client uuid) returns boolean
language sql stable security definer set search_path = 'public' as $$
  select coalesce((select c.ativo and (not c.em_revisao or private.leads_is_opera()) from public.match_clientes c where c.client_id = p_client), false);
$$;
revoke execute on function private.match_mostrar(uuid) from public, anon, authenticated;

create or replace function private.match_rede_visivel(p_client uuid) returns boolean
language sql stable security definer set search_path = 'public' as $$
  select coalesce((select g.rede_ligada and mc.rede and not mc.em_revisao and private.match_acesso(p_client) from public.match_config g, public.match_clientes mc where mc.client_id = p_client), false);
$$;
create or replace view private.match_ativos with (security_invoker = true) as
  select p.*, mc.tipo cliente_tipo, (mc.rede and not mc.em_revisao and private.match_acesso(p.client_id)) cliente_rede, l.phone_norm, private.match_acesso(p.client_id) acesso
    from public.match_perfis p
    join public.match_clientes mc on mc.client_id = p.client_id and mc.ativo
    join public.clients c on c.id = p.client_id and c.leads_enabled and c.leads_status = 'ativo' and c.service_type = 'imobiliario'
    left join public.leads l on l.id = p.lead_id
    left join public.lead_stages s on s.id = l.stage_id
   where p.estado = 'ativo' and cardinality(p.zonas) > 0
     and (p.lead_id is null or (not l.anonymized and not l.do_not_contact and s.position >= 50 and coalesce(s.key, '') <> 'desq'));

-- Pequenas mudanças em funções que já existem; para se alguma não estiver como se esperava.
create function pg_temp.trocar(p_fn regprocedure, p_antes text, p_depois text) returns void language plpgsql as $f$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_antes in v) = 0 then raise exception '% não está como se esperava.', p_fn; end if;
  execute replace(v, p_antes, p_depois);
end $f$;
select pg_temp.trocar('public.match_estado(uuid)', 'if c.client_id is null or not c.ativo then', 'if c.client_id is null or not private.match_mostrar(v) then');
select pg_temp.trocar('public.match_lista(text, uuid, uuid)', 'if not exists (select 1 from public.match_clientes where client_id = v and ativo) then', 'if not private.match_mostrar(v) then');
select pg_temp.trocar('public.match_ver(uuid, uuid)', 'if m.id is null or', 'if m.id is null or not private.match_mostrar(v) or');
select pg_temp.trocar('public.match_responder(uuid, boolean, text)', 'perform 1 from public.match_clientes where client_id = v and ativo for update;', 'perform 1 from public.match_clientes where client_id = v and ativo and not em_revisao for update;');
select pg_temp.trocar('public.match_carteira(uuid)', E'begin\n', E'begin\n  if not private.match_mostrar(v) then return ''[]''::jsonb; end if;\n');
select pg_temp.trocar('public.match_carteira_guardar(jsonb, uuid, uuid)', 'where client_id = v and ativo;', 'where client_id = v and private.match_mostrar(v);');
select pg_temp.trocar('public.match_carteira_importar(jsonb, uuid)', 'where client_id = v and ativo and tipo = ''consultor''', 'where client_id = v and private.match_mostrar(v) and tipo = ''consultor''');
-- Ficha da lead: sem matches ligados (ou em revisão, para o cliente) não há painéis novos.
select pg_temp.trocar('public.match_perfis_lead(uuid)', 'return coalesce(', 'if not private.match_mostrar((select client_id from public.leads where id = p_lead)) then return null; end if;
  return coalesce(');
select pg_temp.trocar('public.match_perfil_lead_guardar(uuid, text, jsonb)', 'if l.anonymized then', 'if not private.match_mostrar(l.client_id) then raise exception ''Os matches não estão ligados para este cliente.''; end if;
  if l.anonymized then');
select pg_temp.trocar('private.match_avisar(uuid, text, text, uuid, text, text)', E'begin\n', E'begin\n  if p_lado = ''cliente'' and exists (select 1 from public.match_clientes where client_id = p_client and em_revisao) then return; end if;\n');
select pg_temp.trocar('private.match_avisar_fortes(uuid)', 'c.client_id = x.cid and c.ativo', 'c.client_id = x.cid and c.ativo and not c.em_revisao');
select pg_temp.trocar('public.match_painel(date, date)', '''rede'', coalesce(mc.rede, false),', '''rede'', coalesce(mc.rede, false), ''em_revisao'', coalesce(mc.em_revisao, true),');
select pg_temp.trocar('public.match_cliente_definir(uuid, jsonb)', 'recebe_referencias, zonas, zonas_texto)
  values', 'recebe_referencias, zonas, zonas_texto, em_revisao)
  values');
select pg_temp.trocar('public.match_cliente_definir(uuid, jsonb)', 'nullif(btrim(p ->> ''zonas_texto''), ''''))
  on conflict', 'nullif(btrim(p ->> ''zonas_texto''), ''''), coalesce((p ->> ''em_revisao'')::boolean, true))
  on conflict');
select pg_temp.trocar('public.match_cliente_definir(uuid, jsonb)', 'zonas_texto = excluded.zonas_texto,', 'zonas_texto = excluded.zonas_texto, em_revisao = excluded.em_revisao,');
drop function pg_temp.trocar(regprocedure, text, text);
