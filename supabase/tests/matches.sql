-- Teste dos matches: corre dentro de uma transação e desfaz tudo no fim. Só dados inventados.
-- Local: psql -v ON_ERROR_STOP=1 -f supabase/tests/matches.sql
begin;
create temp table t_ids (k text primary key, id uuid not null default gen_random_uuid());
grant select on t_ids to authenticated;
insert into t_ids (k) values ('A'), ('B'), ('I'), ('ua'), ('ua2'), ('ub'), ('ui'), ('op'), ('gl'), ('casa_a'), ('comp_a'), ('casa_b'), ('comp_b'), ('rep_a'), ('rep_b'), ('longe_a'), ('casa_i');
create function pg_temp.i(p text) returns uuid language sql stable as $$ select id from t_ids where k = p $$;
create function pg_temp.como(p text) returns void language sql as $$
  select set_config('request.jwt.claims', case when p is null then '' else jsonb_build_object('sub', pg_temp.i(p), 'role', 'authenticated', 'aal', 'aal2')::text end, true) $$;
create function pg_temp.ok(p boolean, p_nome text) returns void language plpgsql as $$ begin if p is not true then raise exception 'FALHOU: %', p_nome; end if; raise notice 'ok  %', p_nome; end $$;
create function pg_temp.falha(p_sql text, p_like text, p_nome text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm like p_like then raise notice 'ok  %', p_nome; return; end if; raise exception 'FALHOU: % (%)', p_nome, sqlerrm; end;
  raise exception 'FALHOU: % (devia ter dado erro)', p_nome;
end $$;

insert into public.clients (id, name, phone, leads_enabled, leads_status) select id, 'Teste match ' || k, case k when 'I' then '210000003' end, true, 'ativo' from t_ids where k in ('A', 'B', 'I');
insert into auth.users (id, email) select id, 'match.' || k || '@example.com' from t_ids where k in ('ua', 'ua2', 'ub', 'ui', 'op', 'gl');
insert into public.profiles (id, role, email) select id, 'cliente', 'match.' || k || '@example.com' from t_ids where k in ('ua', 'ua2', 'ub', 'ui', 'op', 'gl') on conflict (id) do nothing;
update public.profiles p set full_name = 'Pessoa ' || t.k, leads_status = 'ativo', email = 'match.' || t.k || '@example.com',
   leads_role = case t.k when 'op' then 'admin' when 'gl' then 'gestor' when 'ua2' then 'cliente' else 'cliente_admin' end,
   client_id = case t.k when 'ua' then pg_temp.i('A') when 'ua2' then pg_temp.i('A') when 'ub' then pg_temp.i('B') when 'ui' then pg_temp.i('I') end
  from t_ids t where t.id = p.id;
insert into public.leads (id, client_id, name, phone, stage_id, qualification, entry_stage)
select pg_temp.i(x.k), pg_temp.i(x.c), x.nome, x.tel, (select id from public.lead_stages where key = 'qualificada'), jsonb_build_object('Objetivo', x.obj), 'bd'
  from (values ('casa_a', 'A', 'Vendedora Secreta', '910000001', 'Proprietário'), ('comp_a', 'A', 'Comprador Interno', '910000002', 'Comprador'),
               ('casa_b', 'B', 'Vendedor do B', '910000003', 'Proprietário'), ('comp_b', 'B', 'Compradora Secreta', '910000004', 'Comprador'),
               ('rep_a', 'A', 'Pessoa Repetida', '910000005', 'Comprador'), ('rep_b', 'B', 'Pessoa Repetida', '910000005', 'Comprador'),
               ('longe_a', 'A', 'Comprador Longe', '910000006', 'Comprador')) x(k, c, nome, tel, obj);

do $$
declare v jsonb; m uuid; m2 uuid; n integer;
begin
  -- Zonas
  perform pg_temp.ok(private.match_zonas_de('Ramada, Odivelas') = '{odivelas/ramada}', 'localidade com concelho fica só a localidade');
  perform pg_temp.ok(private.match_zonas_de('Ramada ou Loures') = '{loures,odivelas/ramada}', 'duas zonas com "ou"');
  perform pg_temp.ok(private.match_zonas_de('mora em Lisboa') = '{lisboa}', '"mora em" não é o concelho de Mora');
  perform pg_temp.ok(private.match_zonas_de('Santo António dos Cavaleiros') = '{loures/santo_antonio_dos_cavaleiros}', 'nome comprido não apanha o curto');
  perform pg_temp.ok(private.match_zonas_de('margem sul') @> '{almada,seixal}', 'margem sul abre em concelhos');
  perform pg_temp.ok(private.match_zonas_de('Vila Nova de Gaia') = '{vila_nova_de_gaia}', 'Gaia');
  perform pg_temp.ok(private.match_zonas_de('não falado') = '{}', 'sem zona');
  perform pg_temp.ok(private.match_zonas_de('Santo António de Cavaleiros') = '{loures/santo_antonio_dos_cavaleiros}' and private.match_zonas_de('Monte Estoril') = '{cascais/monte_estoril}', 'localidades juntas depois das primeiras notas');

  -- Ligar clientes
  perform pg_temp.como('ua');
  perform pg_temp.ok(public.match_perfis_lead(pg_temp.i('casa_a')) is null and not (public.match_estado() ->> 'ativo')::boolean, 'matches desligados: a ficha e o menu do cliente não mudam');
  perform pg_temp.falha(format('select public.match_cliente_definir(%L, ''{}'')', pg_temp.i('A')), 'Só um administrador%', 'cliente não liga os matches sozinho');
  perform pg_temp.como('op');
  perform public.match_cliente_definir(pg_temp.i('A'), '{"ativo":true,"em_revisao":false,"tipo":"consultor","rede":true,"recebe_referencias":true,"zonas_texto":"Odivelas, Loures"}');
  perform public.match_cliente_definir(pg_temp.i('B'), '{"ativo":true,"em_revisao":false,"tipo":"consultor","rede":true,"recebe_referencias":true,"zonas_texto":"Odivelas"}');
  perform public.match_cliente_definir(pg_temp.i('I'), '{"ativo":true,"em_revisao":false,"tipo":"investidor","rede":true,"acesso":"amostra"}');
  perform public.match_config_guardar(false, 5, 72);

  -- Em revisão: a OPERA vê, o cliente não vê nem recebe nada
  perform public.match_cliente_definir(pg_temp.i('A'), '{"ativo":true,"tipo":"consultor","rede":true}');
  perform public.match_ia_guardar(pg_temp.i('casa_a'), '{"oferta":{"zonas_texto":"Ramada","tipo":"apartamento","quartos_min":3,"preco":300000}}');
  perform public.match_ia_guardar(pg_temp.i('comp_a'), '{"procura":{"zonas_texto":"Odivelas","tipo":"apartamento","quartos_min":3,"preco":310000}}');
  perform pg_temp.ok(jsonb_array_length(public.match_lista('base', pg_temp.i('A'))) = 1, 'em revisão: a OPERA vê os matches');
  perform pg_temp.como('ua');
  perform pg_temp.ok(not (public.match_estado() ->> 'ativo')::boolean and public.match_lista('base') = '[]' and public.match_perfis_lead(pg_temp.i('casa_a')) is null, 'em revisão: o cliente não vê nada');
  perform pg_temp.falha(format('select public.match_perfil_lead_guardar(%L, ''oferta'', ''{}'')', pg_temp.i('casa_a')), 'Os matches não estão ligados%', 'em revisão: nem escreve');
  perform pg_temp.ok(not exists (select 1 from public.match_avisos where user_id in (pg_temp.i('ua'), pg_temp.i('ua2'))), 'em revisão: não recebe avisos');
  perform pg_temp.como('op');
  perform public.match_cliente_definir(pg_temp.i('A'), '{"ativo":true,"em_revisao":false,"tipo":"consultor","rede":true,"recebe_referencias":true,"zonas_texto":"Odivelas, Loures"}');
  perform pg_temp.como('ua');
  perform public.match_perfil_lead_guardar(pg_temp.i('casa_a'), 'oferta', '{"zonas_texto":"Ramada, Odivelas","tipo":"apartamento","quartos_min":3,"preco":300000,"extras":["garagem"]}');
  perform public.match_perfil_lead_guardar(pg_temp.i('comp_a'), 'procura', '{"zonas_texto":"Odivelas","tipo":"apartamento","quartos_min":3,"preco":310000,"extras":["Garagem"]}');
  perform public.match_perfil_lead_guardar(pg_temp.i('longe_a'), 'procura', '{"zonas_texto":"Faro","quartos_min":3,"preco":310000}');
  perform public.match_perfil_lead_guardar(pg_temp.i('rep_a'), 'procura', '{"zonas_texto":"Odivelas","quartos_min":9,"preco":310000}');
  perform pg_temp.falha(format('select public.match_perfis_lead(%L)', pg_temp.i('casa_b')), 'Sem acesso%', 'A não lê a ficha da lead do B');
  perform pg_temp.falha(format('select public.match_perfil_lead_guardar(%L, ''oferta'', ''{}'')', pg_temp.i('casa_b')), 'Sem permissão%', 'A não escreve na lead do B');
  v := public.match_lista('base');
  update public.match_perfis set preco = 900000 where lead_id = pg_temp.i('comp_a');
  perform pg_temp.ok((select forca from public.matches where procura_id = (select id from public.match_perfis where lead_id = pg_temp.i('comp_a')) and ambito = 'base' and estado = 'sugerido') <> 'forte', 'casa muito abaixo do valor não é forte');
  update public.match_perfis set preco = null, quartos_min = null where lead_id = pg_temp.i('casa_a');
  perform pg_temp.ok((select forca from public.matches where procura_id = (select id from public.match_perfis where lead_id = pg_temp.i('comp_a')) and ambito = 'base' and estado = 'sugerido') = 'explorar', 'só com a zona não é um match provável');
  update public.match_perfis set preco = 300000, quartos_min = 3 where lead_id = pg_temp.i('casa_a');
  update public.match_perfis set preco = 310000 where lead_id = pg_temp.i('comp_a');
  v := public.match_lista('base');
  perform pg_temp.ok(jsonb_array_length(v) = 1 and v -> 0 ->> 'forca' = 'forte', 'um match forte na própria base (e Faro fica de fora)');
  perform pg_temp.ok(v -> 0 -> 'oferta' ->> 'nome' = 'Vendedora Secreta' and v -> 0 -> 'procura' ->> 'nome' = 'Comprador Interno', 'na própria base veem-se os nomes');
  m := (v -> 0 ->> 'id')::uuid;
  -- Mais de 5 compradores para a mesma casa: vêm todos.
  insert into public.leads (client_id, name, phone, stage_id, qualification, entry_stage)
    select pg_temp.i('A'), 'Mais um ' || g, '92000000' || g, (select id from public.lead_stages where key = 'qualificada'), '{"Objetivo":"Comprador"}', 'bd' from generate_series(1, 7) g;
  perform public.match_perfil_lead_guardar(l.id, 'procura', '{"zonas_texto":"Ramada","quartos_min":3,"preco":305000}') from public.leads l where l.client_id = pg_temp.i('A') and l.name like 'Mais um %';
  perform pg_temp.ok((select count(*) = 8 and count(distinct x ->> 'casa') = 1 from jsonb_array_elements(public.match_lista('base')) x), 'a casa mostra todos os compradores, não só 5');
  delete from public.leads where client_id = pg_temp.i('A') and name like 'Mais um %';

  perform pg_temp.como('ub');
  perform public.match_perfil_lead_guardar(pg_temp.i('comp_b'), 'procura', '{"zonas_texto":"Ramada","tipo":"apartamento","quartos_min":2,"quartos_max":3,"preco":305000}');
  perform public.match_perfil_lead_guardar(pg_temp.i('rep_b'), 'procura', '{"zonas_texto":"Ramada","quartos_min":3,"preco":305000}');
  perform pg_temp.falha(format('select public.match_ver(%L)', m), 'Este match%', 'B não abre um match da base do A');
  perform pg_temp.falha(format('select public.match_lista(''base'', %L)', pg_temp.i('A')), 'Sem acesso%', 'B não pede a lista do A');
  perform pg_temp.falha(format('select public.match_responder(%L, true)', m), 'Este match%', 'B não responde a um match do A');
  perform pg_temp.ok(public.match_lista('rede') = '[]', 'rede desligada: não aparece nada');
  update public.match_clientes set regras_aceites_em = now() where client_id in (pg_temp.i('A'), pg_temp.i('B')); perform private.match_recalcular(null);
  select id into m2 from public.matches where oferta_id = (select id from public.match_perfis where lead_id = pg_temp.i('casa_a')) and procura_id = (select id from public.match_perfis where lead_id = pg_temp.i('comp_b'));
  perform pg_temp.falha(format('select public.match_ver(%L)', m2), 'Este match%', 'rede desligada: nem pelo endereço se abre');
  perform pg_temp.falha(format('select public.match_responder(%L, true)', m2), '%não estão ligados%', 'rede desligada: não se responde');

  -- Investidor
  perform pg_temp.como('ui');
  perform public.match_carteira_guardar('{"titulo":"Fundo Segredo","zonas_texto":"Odivelas","tipo":"apartamento","quartos_min":2,"preco":320000,"estrategia":"Comprar para arrendar"}');

  v := public.match_estado();
  perform pg_temp.ok(v::text !~ 'mensalidade|500', 'o investidor não recebe o preço do Match');
  perform pg_temp.ok((v ->> 'amostra')::int = 1 and not (v ->> 'acesso')::boolean, 'sem Match o investidor vê só quantas casas encaixam');
  perform pg_temp.ok(not exists (select 1 from public.matches where direto and client_procura = pg_temp.i('I')), 'e os consultores não recebem um comprador que não pode responder');
  perform pg_temp.como('op');
  perform public.match_cliente_definir(pg_temp.i('I'), '{"ativo":true,"em_revisao":false,"tipo":"investidor","rede":true,"acesso":"completo"}');
  perform pg_temp.ok((select mensalidade from public.match_clientes where client_id = pg_temp.i('I')) = 500, 'o Match do investidor fica a 500 € por mês');

  -- Ligar a rede: convidados, só entram depois de aceitarem as regras
  update public.match_clientes set regras_aceites_em = null where client_id in (pg_temp.i('A'), pg_temp.i('B')); perform private.match_recalcular(null);
  perform pg_temp.como('ub'); perform pg_temp.falha('select public.match_rede_entrar()', '%ainda não estão ligados%', 'rede desligada: não há regras para aceitar');
  perform pg_temp.como('op'); perform public.match_config_guardar(true, 5, 72);
  perform pg_temp.como('ub');
  perform pg_temp.ok((public.match_estado() ->> 'rede_convite')::boolean and not (public.match_estado() ->> 'rede')::boolean and public.match_lista('rede') = '[]', 'convidado: vê as regras e nenhum cartão');
  perform public.match_rede_entrar();
  perform pg_temp.ok((public.match_estado() ->> 'rede')::boolean and public.match_lista('rede') = '[]', 'B entrou, mas não vê nada de quem ainda não aceitou');
  perform pg_temp.como('ua2'); perform pg_temp.falha('select public.match_rede_entrar()', 'Só o administrador%', 'um utilizador normal não aceita as regras');
  perform pg_temp.como('ua'); perform public.match_rede_entrar();
  perform pg_temp.como('ui'); perform public.match_rede_entrar();
  select id into m2 from public.matches where oferta_id = (select id from public.match_perfis where lead_id = pg_temp.i('casa_a')) and procura_id = (select id from public.match_perfis where lead_id = pg_temp.i('comp_b'));
  perform pg_temp.como('op');
  perform pg_temp.falha(format('select public.match_responder(%L, true)', m2), 'Só o cliente%', 'a OPERA não aceita pelo cliente');
  perform pg_temp.como('ub');
  v := public.match_lista('rede');
  perform pg_temp.ok(jsonb_array_length(v) = 1, 'B vê um cartão e a pessoa repetida não aparece');
  perform pg_temp.ok((select estado from public.matches where procura_id = (select id from public.match_perfis where lead_id = pg_temp.i('rep_b')) and ambito = 'rede') = 'repetida', 'pessoa repetida fica marcada só para a OPERA');
  perform pg_temp.ok(v::text !~* ('Vendedora|910000001|Teste match|Pessoa ua|' || pg_temp.i('casa_a') || '|' || pg_temp.i('A')), 'cartão da rede sem nome, telefone, cliente nem identificadores');
  perform pg_temp.ok(v -> 0 -> 'procura' ->> 'nome' = 'Compradora Secreta', 'B vê a sua própria lead');
  perform pg_temp.falha(format('select public.match_responder(%L, true)', m2), 'CONTACTO_EM_FALTA', 'sem telefone não se diz que sim');
  perform public.match_telefone_guardar('919999999');
  v := public.match_responder(m2, true);
  perform pg_temp.ok(v ->> 'estado' = 'sugerido' and v -> 'consultor' = 'null'::jsonb, 'um só sim não mostra o contacto');
  perform pg_temp.falha(format('select public.match_responder(%L, true)', m2), 'Já disseram%', 'não se diz sim duas vezes');
  perform pg_temp.falha(format('select public.match_mensagens_ver(%L)', m2), 'Esta conversa%', 'sem match não há conversa');

  perform pg_temp.como('ua2');
  perform public.match_telefone_guardar('918888888');
  v := public.match_lista('rede');
  perform pg_temp.ok(v::text !~* 'Compradora|910000004|Teste match B|Fundo Segredo|919999999|Pessoa ub', 'A não vê quem é o B nem o nome do investidor');
  perform pg_temp.ok((select count(*) from jsonb_array_elements(v) x where (x ->> 'direto')::boolean and x -> 'procura' ->> 'origem' = 'investidor') = 1, 'A vê o investidor como comprador direto');
  v := public.match_responder(m2, true);
  perform pg_temp.ok(v ->> 'estado' = 'aceite' and v -> 'consultor' ->> 'telefone' = '919999999' and v -> 'consultor' ->> 'cliente' = 'Teste match B', 'dois sins: aparece o contacto do outro consultor');
  perform pg_temp.ok(v::text !~* 'Compradora|910000004', 'mesmo depois do match os dados da lead não passam');
  perform pg_temp.ok((select sim_oferta_por = pg_temp.i('ua2') from public.matches where id = m2), 'fica registado qual dos utilizadores aceitou');
  perform public.match_mensagem_enviar(m2, 'Olá, podemos marcar visita?');
  perform pg_temp.como('ub');
  perform pg_temp.ok((public.match_estado() ->> 'por_ler')::int = 1, 'mensagem por ler do outro lado');
  v := public.match_mensagens_ver(m2);
  perform pg_temp.ok(jsonb_array_length(v) = 1 and (public.match_estado() ->> 'por_ler')::int = 0, 'abre a conversa e fica lida');
  perform pg_temp.como('ui');
  perform pg_temp.falha(format('select public.match_mensagens_ver(%L)', m2), 'Esta conversa%', 'um terceiro não lê a conversa');
  v := public.match_lista('rede');
  perform pg_temp.ok(jsonb_array_length(v) = 1 and v::text !~* 'Vendedora|910000001|Teste match A', 'o investidor vê a casa sem saber de quem é');

  -- Medição
  perform pg_temp.como('ub');
  v := public.match_conversas();
  perform pg_temp.ok(jsonb_array_length(v) = 1 and v -> 0 -> 'ultima' ->> 'texto' = 'Olá, podemos marcar visita?' and v::text !~* 'Vendedora|910000001', 'conversas de match com a última mensagem, sem dados da lead do outro');
  v := public.match_marcar(m2, 'marcada');
  perform pg_temp.ok(v ->> 'visita_marcada_em' is not null and v -> 'visita' = 'null'::jsonb and v -> 'contacto_em' <> 'null'::jsonb, 'visita marcada não conta como visita feita');
  perform public.match_marcar(m2, 'visita'); perform public.match_marcar(m2, 'negocio', 300000);
  perform pg_temp.ok((select count(*) from public.matches where estado = 'sugerido' and oferta_id = (select id from public.match_perfis where lead_id = pg_temp.i('casa_a'))) = 0, 'casa vendida sai dos outros matches');
  perform pg_temp.falha('select public.match_painel()', 'Só um administrador%', 'o cliente não vê o painel');
  perform pg_temp.falha('select public.match_painel_rede()', 'Só um administrador%', 'o cliente não vê o funil da rede');
  perform pg_temp.falha('select public.match_equipa()', 'Só para a equipa%', 'o cliente não vê a lista de clientes');
  perform pg_temp.como('gl');
  perform pg_temp.falha('select public.match_painel()', 'Só um administrador%', 'um gestor de leads também não vê os valores');
  perform pg_temp.como('op');
  perform pg_temp.falha(format('select public.match_mensagens_ver(%L, %L)', m2, pg_temp.i('B')), 'Esta conversa é só%', 'a equipa não lê as conversas entre consultores');
  v := public.match_conversas(pg_temp.i('B'));
  perform pg_temp.ok(jsonb_array_length(v) >= 1 and v::text !~* 'podemos marcar visita', 'a ver como o cliente, a equipa vê o match mas não a mensagem');
  v := public.match_painel_rede();
  perform pg_temp.ok((v -> 'funil' ->> 'aceites')::int >= 1 and (v -> 'funil' ->> 'sugestoes')::int >= (v -> 'funil' ->> 'resposta')::int and (v -> 'funil' ->> 'resposta')::int >= (v -> 'funil' ->> 'sim')::int
     and (v -> 'funil' ->> 'sim')::int >= (v -> 'funil' ->> 'aceites')::int and jsonb_array_length(v -> 'ultimos') >= 1, 'funil da rede: cada passo cabe no anterior');
  perform pg_temp.ok((select (x ->> 'aceites')::int >= 1 and not (x ->> 'em_revisao')::boolean from jsonb_array_elements(public.match_equipa()) x where x ->> 'id' = pg_temp.i('B')::text), 'a equipa vê cada cliente em números');
  v := public.match_painel();
  perform pg_temp.ok((v -> 'funil' -> 'rede' ->> 'aceite')::int >= 1 and (v -> 'funil' -> 'rede' ->> 'negocio')::int >= 1 and (v ->> 'valor')::numeric >= 300000, 'o painel conta o match, o negócio e o valor');
  perform pg_temp.ok(exists (select 1 from jsonb_array_elements(public.match_em_falta(pg_temp.i('B'))) x where x ->> 'nome' = 'Vendedor do B' and x -> 'falta' ? 'zona'), 'lista do que falta saber');
  perform pg_temp.ok((select count(*) from public.match_avisos where tipo = 'aceite' and match_id = m2 and user_id = pg_temp.i('ub')) = 1, 'aviso de match criado para o outro consultor');

  -- IA não escreve por cima de uma pessoa; apagar dados apaga tudo
  perform public.match_ia_guardar(pg_temp.i('comp_a'), '{"procura":{"zonas_texto":"Porto"}}');
  perform pg_temp.ok((select zonas from public.match_perfis where lead_id = pg_temp.i('comp_a')) = '{odivelas}', 'a IA não muda o que uma pessoa preencheu');
  perform public.match_ia_guardar(pg_temp.i('casa_b'), '{"oferta":{"zonas_texto":"Póvoa de Santo Adrião","quartos_min":2,"preco":240000}}');
  perform public.match_ia_guardar(pg_temp.i('casa_b'), '{"oferta":{"zonas_texto":null,"quartos_min":null,"preco":235000,"extras":[]}}');
  perform pg_temp.ok((select zonas = '{odivelas/povoa_de_santo_adriao}' and preco = 235000 and quartos_min = 2 from public.match_perfis where lead_id = pg_temp.i('casa_b')), 'chamada nova não apaga a zona que já se sabia');
  update public.leads set do_not_contact = true where id = pg_temp.i('casa_b');
  perform pg_temp.ok(not exists (select 1 from public.matches where estado = 'sugerido' and oferta_id = (select id from public.match_perfis where lead_id = pg_temp.i('casa_b'))), 'não contactar: sai dos matches');
  perform private.leads_anonymize(pg_temp.i('comp_b'), 'teste');
  perform pg_temp.ok(not exists (select 1 from public.match_perfis where lead_id = pg_temp.i('comp_b')) and not exists (select 1 from public.matches where id = m2), 'apagar a lead apaga o perfil e os matches');
  perform pg_temp.ok((public.match_painel() -> 'funil' -> 'rede' ->> 'aceite')::int >= 1, 'e a medição fica');

  -- Expirar e limite do dia
  perform pg_temp.como('op'); perform public.match_config_guardar(true, 1, 72);
  perform pg_temp.como('ui');
  perform public.match_carteira_guardar('{"titulo":"Outro","zonas_texto":"Loures","quartos_min":1,"preco":250000}');
  perform pg_temp.como('ub');
  perform public.match_carteira_importar('[{"titulo":"T2 Loures","zonas_texto":"Loures","quartos_min":2,"preco":240000,"ligacao":"https://example.com/1"},{"titulo":"T1 Loures","zonas_texto":"Loures","quartos_min":1,"preco":200000},{"titulo":"x","zonas_texto":"Atlântida"},{"titulo":"y"}]');
  perform pg_temp.ok((select count(*) from public.match_perfis where client_id = pg_temp.i('B') and origem = 'carteira') = 3, 'importação guarda as linhas boas');
  update public.match_perfis set estado = 'fechado' where client_id = pg_temp.i('B') and titulo = 'T1 Loures';
  perform public.match_carteira_importar('[{"titulo":"T2 Loures","zonas_texto":"Loures","quartos_min":2,"preco":235000,"ligacao":"https://example.com/1"},{"titulo":"T1 Loures","zonas_texto":"Loures","quartos_min":1,"preco":200000}]');
  perform pg_temp.ok((select count(*) from public.match_perfis where client_id = pg_temp.i('B') and origem = 'carteira') = 3
    and (select preco from public.match_perfis where ligacao = 'https://example.com/1') = 235000
    and (select estado from public.match_perfis where client_id = pg_temp.i('B') and titulo = 'T1 Loures') = 'fechado', 'importar outra vez atualiza, não duplica nem reabre os vendidos');
  perform pg_temp.como('ui');
  v := public.match_lista('rede');
  perform pg_temp.ok(jsonb_array_length(v) = 1 and v::text !~ 'example.com|T2 Loures', 'limite de um cartão por dia, sem a ligação do anúncio');
  m := (v -> 0 ->> 'id')::uuid; perform public.match_responder(m, true);
  perform pg_temp.ok(public.match_lista('rede') = '[]', 'limite do dia atingido');
  update public.matches set expira_em = now() - interval '1 minute' where id = m;
  perform private.match_manutencao();
  perform pg_temp.ok((select estado from public.matches where id = m) = 'expirado', 'sem resposta em 72 horas: expira');

  -- Investidor com SA: as casas que lhe chegam cruzam com o que procura e, se não quiser, passa a referência
  perform pg_temp.como('op'); perform public.match_config_guardar(true, 5, 72);
  insert into public.leads (id, client_id, name, phone, stage_id, qualification, entry_stage)
  values (pg_temp.i('casa_i'), pg_temp.i('I'), 'Proprietária do Investidor', '910000009', (select id from public.lead_stages where key = 'qualificada'), '{"Objetivo":"Proprietário"}', 'bd');
  perform pg_temp.como('ui');
  perform public.match_perfil_lead_guardar(pg_temp.i('casa_i'), 'oferta', '{"zonas_texto":"Ramada, Odivelas","tipo":"apartamento","quartos_min":2,"preco":230000}');
  perform pg_temp.falha(format('select public.match_perfil_lead_guardar(%L, ''procura'', ''{"zonas_texto":"Loures"}'')', pg_temp.i('casa_i')), 'Num cliente investidor%', 'a procura do investidor não fica na lead');
  perform pg_temp.ok(jsonb_array_length(public.match_lista('base')) >= 1, 'a casa que chega pelo SA dá match com o que o investidor procura');
  perform pg_temp.ok(not exists (select 1 from public.matches where client_oferta = pg_temp.i('I') and ambito = 'rede'), 'as leads do investidor não vão sozinhas para a rede');
  perform pg_temp.falha(format('select public.match_referir(%L, false)', pg_temp.i('casa_i')), 'Falta a autorização%', 'sem autorização do proprietário não passa');
  perform public.match_referir(pg_temp.i('casa_i'), true);
  perform pg_temp.falha(format('select public.match_referir(%L, true)', pg_temp.i('casa_i')), 'Esta lead já foi%', 'não passa duas vezes');
  perform pg_temp.como('ua');
  perform pg_temp.falha(format('select public.match_referir(%L, true)', pg_temp.i('casa_a')), 'Só um cliente investidor%', 'um consultor não passa referências');
  v := public.match_referencias_lista();
  perform pg_temp.ok(jsonb_array_length(v -> 'disponiveis') = 1 and v::text !~* 'Proprietária do|910000009|Teste match I', 'o consultor vê a referência sem nome nem contacto');
  m := (v -> 'disponiveis' -> 0 ->> 'id')::uuid;
  perform pg_temp.ok(not (v ? 'valor'), 'o consultor não recebe o valor da referência');
  perform pg_temp.como('ub'); perform public.match_referencia_responder(m, false);
  perform pg_temp.ok(jsonb_array_length(public.match_referencias_lista() -> 'disponiveis') = 0, 'quem recusa deixa de a ver');
  perform pg_temp.falha(format('select public.match_referencia_responder(%L, true)', m), 'Esta referência já não%', 'e já não a pode aceitar');
  perform pg_temp.como('ua');
  v := public.match_referencia_responder(m, true);
  perform pg_temp.ok((select client_id = pg_temp.i('A') and name = 'Proprietária do Investidor' and source = 'Referência de investidor' from public.leads where id = (v ->> 'lead_id')::uuid), 'ao aceitar, a lead nasce na base do consultor');
  perform pg_temp.ok(exists (select 1 from public.matches where oferta_id = (select id from public.match_perfis where lead_id = (v ->> 'lead_id')::uuid)), 'e entra logo nos matches dele');
  perform pg_temp.falha(format('select public.match_referencia_responder(%L, true)', m), 'Esta referência já não%', 'só um consultor fica com ela');
  perform pg_temp.como('op');
  v := public.match_painel();
  perform pg_temp.ok((v ->> 'receita_match')::numeric >= 500 and (v -> 'referencias' ->> 'aceites')::int >= 1 and (v -> 'referencias' ->> 'valor')::numeric = 0, 'o painel mostra a receita do Match e as referências sem valor');

  -- Fim do acesso
  perform public.match_cliente_definir(pg_temp.i('I'), '{"ativo":true,"em_revisao":false,"tipo":"investidor","rede":true,"acesso":"completo","valido_ate":"2020-01-01"}');
  perform pg_temp.como('ui');
  perform pg_temp.ok(public.match_lista('rede') = '[]' and public.match_lista('base') = '[]' and (public.match_estado() ->> 'amostra')::int >= 0, 'Match acabado: volta à amostra');
  perform pg_temp.ok(not exists (select 1 from public.matches where direto and estado = 'sugerido' and client_procura = pg_temp.i('I')), 'e sai dos cartões dos consultores');

  -- Leitura das notas: só leads com nota nova, sem repetir, e desiste ao fim de 3 falhas
  perform pg_temp.como('ua');
  perform pg_temp.falha('select public.match_ler_notas()', 'Só um administrador%', 'o cliente não arranca a leitura');
  perform pg_temp.como('op');
  insert into public.lead_events (lead_id, type, title, body, created_at) values (pg_temp.i('casa_a'), 'note', 'Nota', 'T3 na Ramada por 300 mil', now() - interval '1 minute');
  perform pg_temp.ok(exists (select 1 from private.match_ia_pendentes() p where p.id = pg_temp.i('casa_a')), 'nota nova entra na fila da leitura');
  v := public.match_ia_claim(25);
  perform pg_temp.ok(exists (select 1 from jsonb_array_elements(v) x where x ->> 'id' = pg_temp.i('casa_a')::text and x ->> 'notas' like '%Ramada%'), 'a função recebe as notas');
  perform pg_temp.ok(not exists (select 1 from private.match_ia_pendentes() p where p.id = pg_temp.i('casa_a')), 'e a mesma lead não é lida duas vezes');
  perform public.match_ia_falhou(pg_temp.i('casa_a')); perform public.match_ia_falhou(pg_temp.i('casa_a'));
  perform pg_temp.ok(exists (select 1 from private.match_ia_pendentes() p where p.id = pg_temp.i('casa_a')), 'se falhar, volta à fila');
  perform public.match_ia_falhou(pg_temp.i('casa_a'), false);
  perform pg_temp.ok(exists (select 1 from private.match_ia_pendentes() p where p.id = pg_temp.i('casa_a')), 'falha do serviço não gasta tentativas');
  perform public.match_ia_falhou(pg_temp.i('casa_a'));
  perform pg_temp.ok(not exists (select 1 from private.match_ia_pendentes() p where p.id = pg_temp.i('casa_a')), 'à terceira falha desiste');
end $$;

-- Acesso direto às tabelas, com o papel real da aplicação
select pg_temp.como('ua');
set local role authenticated;
do $$ declare t text; begin
  foreach t in array array['match_perfis', 'matches', 'match_eventos', 'match_mensagens', 'match_contactos', 'match_avisos', 'match_clientes', 'match_config', 'match_leituras', 'match_referencias', 'match_referencia_recusas', 'match_ia_lidas'] loop
    begin execute format('select 1 from public.%I limit 1', t); raise exception 'FALHOU: % lê-se diretamente', t; exception when insufficient_privilege then null; end;
  end loop;
  begin perform public.match_ia_guardar(gen_random_uuid(), '{}'); raise exception 'FALHOU: função interna aberta'; exception when insufficient_privilege then null; end;
  perform public.match_lista('base');
  raise notice 'ok  tabelas fechadas, funções abertas';
end $$;
reset role;
rollback;
