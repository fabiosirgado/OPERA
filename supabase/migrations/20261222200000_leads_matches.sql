-- OPERA Leads: matches entre quem tem e quem procura casa.
--
-- match_perfis   o que cada lead tem (oferta) e o que procura (procura), em campos certos. Também guarda os imóveis
--                ativos que o cliente junta (carteira) e o que um cliente investidor procura (investidor).
-- matches        um par oferta + procura. Na própria base (ambito 'base') ou entre clientes (ambito 'rede').
-- A rede nasce desligada (match_config.rede_ligada) e cada cliente tem ainda de a aceitar (match_clientes.rede).
--
-- Privacidade: nenhuma destas tabelas se lê diretamente. Tudo passa por funções que, na rede, entregam um cartão
-- sem nome, telefone, morada, título nem ligação. Depois dos dois sins sai só o contacto do consultor,
-- nunca os dados da lead do outro cliente.

-- ============================================================ ZONAS
create table public.match_zonas (
  id text primary key,              -- 'odivelas' ou 'odivelas/ramada'
  nome text not null,
  concelho text,                    -- só nas localidades
  distrito text not null,
  nomes text[] not null,            -- formas de escrever, sem acentos nem maiúsculas
  so_exato boolean not null default false  -- nomes que também são palavras comuns: só contam se vierem sozinhos
);
create table public.match_vizinhas (
  a text not null references public.match_zonas (id) on delete cascade,
  b text not null references public.match_zonas (id) on delete cascade,
  primary key (a, b)
);
alter table public.match_zonas enable row level security;
alter table public.match_vizinhas enable row level security;
create policy "match_zonas: ver" on public.match_zonas for select to authenticated using (true);
revoke all on public.match_zonas, public.match_vizinhas from anon, authenticated;
grant select on public.match_zonas to authenticated;

insert into public.match_zonas (id, nome, concelho, distrito, nomes, so_exato) values
  ('agueda', 'Águeda', null, 'Aveiro', '{"agueda"}', false),
  ('albergaria_a_velha', 'Albergaria-a-Velha', null, 'Aveiro', '{"albergaria a velha"}', false),
  ('anadia', 'Anadia', null, 'Aveiro', '{"anadia"}', false),
  ('arouca', 'Arouca', null, 'Aveiro', '{"arouca"}', false),
  ('aveiro', 'Aveiro', null, 'Aveiro', '{"aveiro"}', false),
  ('castelo_de_paiva', 'Castelo de Paiva', null, 'Aveiro', '{"castelo de paiva"}', false),
  ('espinho', 'Espinho', null, 'Aveiro', '{"espinho"}', false),
  ('estarreja', 'Estarreja', null, 'Aveiro', '{"estarreja"}', false),
  ('ilhavo', 'Ílhavo', null, 'Aveiro', '{"ilhavo"}', false),
  ('mealhada', 'Mealhada', null, 'Aveiro', '{"mealhada"}', false),
  ('murtosa', 'Murtosa', null, 'Aveiro', '{"murtosa"}', false),
  ('oliveira_de_azemeis', 'Oliveira de Azeméis', null, 'Aveiro', '{"oliveira de azemeis"}', false),
  ('oliveira_do_bairro', 'Oliveira do Bairro', null, 'Aveiro', '{"oliveira do bairro"}', false),
  ('ovar', 'Ovar', null, 'Aveiro', '{"ovar"}', false),
  ('santa_maria_da_feira', 'Santa Maria da Feira', null, 'Aveiro', '{"santa maria da feira","feira"}', false),
  ('sao_joao_da_madeira', 'São João da Madeira', null, 'Aveiro', '{"sao joao da madeira"}', false),
  ('sever_do_vouga', 'Sever do Vouga', null, 'Aveiro', '{"sever do vouga"}', false),
  ('vagos', 'Vagos', null, 'Aveiro', '{"vagos"}', false),
  ('vale_de_cambra', 'Vale de Cambra', null, 'Aveiro', '{"vale de cambra"}', false),
  ('aljustrel', 'Aljustrel', null, 'Beja', '{"aljustrel"}', false),
  ('almodovar', 'Almodôvar', null, 'Beja', '{"almodovar"}', false),
  ('alvito', 'Alvito', null, 'Beja', '{"alvito"}', false),
  ('barrancos', 'Barrancos', null, 'Beja', '{"barrancos"}', false),
  ('beja', 'Beja', null, 'Beja', '{"beja"}', false),
  ('castro_verde', 'Castro Verde', null, 'Beja', '{"castro verde"}', false),
  ('cuba', 'Cuba', null, 'Beja', '{"cuba"}', true),
  ('ferreira_do_alentejo', 'Ferreira do Alentejo', null, 'Beja', '{"ferreira do alentejo"}', false),
  ('mertola', 'Mértola', null, 'Beja', '{"mertola"}', false),
  ('moura', 'Moura', null, 'Beja', '{"moura"}', true),
  ('odemira', 'Odemira', null, 'Beja', '{"odemira"}', false),
  ('ourique', 'Ourique', null, 'Beja', '{"ourique"}', false),
  ('serpa', 'Serpa', null, 'Beja', '{"serpa"}', false),
  ('vidigueira', 'Vidigueira', null, 'Beja', '{"vidigueira"}', false),
  ('amares', 'Amares', null, 'Braga', '{"amares"}', false),
  ('barcelos', 'Barcelos', null, 'Braga', '{"barcelos"}', false),
  ('braga', 'Braga', null, 'Braga', '{"braga"}', false),
  ('cabeceiras_de_basto', 'Cabeceiras de Basto', null, 'Braga', '{"cabeceiras de basto"}', false),
  ('celorico_de_basto', 'Celorico de Basto', null, 'Braga', '{"celorico de basto"}', false),
  ('esposende', 'Esposende', null, 'Braga', '{"esposende"}', false),
  ('fafe', 'Fafe', null, 'Braga', '{"fafe"}', false),
  ('guimaraes', 'Guimarães', null, 'Braga', '{"guimaraes"}', false),
  ('povoa_de_lanhoso', 'Póvoa de Lanhoso', null, 'Braga', '{"povoa de lanhoso"}', false),
  ('terras_de_bouro', 'Terras de Bouro', null, 'Braga', '{"terras de bouro"}', false),
  ('vieira_do_minho', 'Vieira do Minho', null, 'Braga', '{"vieira do minho"}', false),
  ('vila_nova_de_famalicao', 'Vila Nova de Famalicão', null, 'Braga', '{"vila nova de famalicao","famalicao"}', false),
  ('vila_verde', 'Vila Verde', null, 'Braga', '{"vila verde"}', false),
  ('vizela', 'Vizela', null, 'Braga', '{"vizela"}', false),
  ('alfandega_da_fe', 'Alfândega da Fé', null, 'Bragança', '{"alfandega da fe"}', false),
  ('braganca', 'Bragança', null, 'Bragança', '{"braganca"}', false),
  ('carrazeda_de_ansiaes', 'Carrazeda de Ansiães', null, 'Bragança', '{"carrazeda de ansiaes"}', false),
  ('freixo_de_espada_a_cinta', 'Freixo de Espada à Cinta', null, 'Bragança', '{"freixo de espada a cinta"}', false),
  ('macedo_de_cavaleiros', 'Macedo de Cavaleiros', null, 'Bragança', '{"macedo de cavaleiros"}', false),
  ('miranda_do_douro', 'Miranda do Douro', null, 'Bragança', '{"miranda do douro"}', false),
  ('mirandela', 'Mirandela', null, 'Bragança', '{"mirandela"}', false),
  ('mogadouro', 'Mogadouro', null, 'Bragança', '{"mogadouro"}', false),
  ('torre_de_moncorvo', 'Torre de Moncorvo', null, 'Bragança', '{"torre de moncorvo"}', false),
  ('vila_flor', 'Vila Flor', null, 'Bragança', '{"vila flor"}', false),
  ('vimioso', 'Vimioso', null, 'Bragança', '{"vimioso"}', false),
  ('vinhais', 'Vinhais', null, 'Bragança', '{"vinhais"}', false),
  ('belmonte', 'Belmonte', null, 'Castelo Branco', '{"belmonte"}', false),
  ('castelo_branco', 'Castelo Branco', null, 'Castelo Branco', '{"castelo branco"}', false),
  ('covilha', 'Covilhã', null, 'Castelo Branco', '{"covilha"}', false),
  ('fundao', 'Fundão', null, 'Castelo Branco', '{"fundao"}', false),
  ('idanha_a_nova', 'Idanha-a-Nova', null, 'Castelo Branco', '{"idanha a nova"}', false),
  ('oleiros', 'Oleiros', null, 'Castelo Branco', '{"oleiros"}', false),
  ('penamacor', 'Penamacor', null, 'Castelo Branco', '{"penamacor"}', false),
  ('proenca_a_nova', 'Proença-a-Nova', null, 'Castelo Branco', '{"proenca a nova"}', false),
  ('serta', 'Sertã', null, 'Castelo Branco', '{"serta"}', false),
  ('vila_de_rei', 'Vila de Rei', null, 'Castelo Branco', '{"vila de rei"}', false),
  ('vila_velha_de_rodao', 'Vila Velha de Ródão', null, 'Castelo Branco', '{"vila velha de rodao"}', false),
  ('arganil', 'Arganil', null, 'Coimbra', '{"arganil"}', false),
  ('cantanhede', 'Cantanhede', null, 'Coimbra', '{"cantanhede"}', false),
  ('coimbra', 'Coimbra', null, 'Coimbra', '{"coimbra"}', false),
  ('condeixa_a_nova', 'Condeixa-a-Nova', null, 'Coimbra', '{"condeixa a nova"}', false),
  ('figueira_da_foz', 'Figueira da Foz', null, 'Coimbra', '{"figueira da foz"}', false),
  ('gois', 'Góis', null, 'Coimbra', '{"gois"}', false),
  ('lousa', 'Lousã', null, 'Coimbra', '{"lousa"}', true),
  ('mira', 'Mira', null, 'Coimbra', '{"mira"}', true),
  ('miranda_do_corvo', 'Miranda do Corvo', null, 'Coimbra', '{"miranda do corvo"}', false),
  ('montemor_o_velho', 'Montemor-o-Velho', null, 'Coimbra', '{"montemor o velho"}', false),
  ('oliveira_do_hospital', 'Oliveira do Hospital', null, 'Coimbra', '{"oliveira do hospital"}', false),
  ('pampilhosa_da_serra', 'Pampilhosa da Serra', null, 'Coimbra', '{"pampilhosa da serra"}', false),
  ('penacova', 'Penacova', null, 'Coimbra', '{"penacova"}', false),
  ('penela', 'Penela', null, 'Coimbra', '{"penela"}', false),
  ('soure', 'Soure', null, 'Coimbra', '{"soure"}', false),
  ('tabua', 'Tábua', null, 'Coimbra', '{"tabua"}', false),
  ('vila_nova_de_poiares', 'Vila Nova de Poiares', null, 'Coimbra', '{"vila nova de poiares"}', false),
  ('alandroal', 'Alandroal', null, 'Évora', '{"alandroal"}', false),
  ('arraiolos', 'Arraiolos', null, 'Évora', '{"arraiolos"}', false),
  ('borba', 'Borba', null, 'Évora', '{"borba"}', true),
  ('estremoz', 'Estremoz', null, 'Évora', '{"estremoz"}', false),
  ('evora', 'Évora', null, 'Évora', '{"evora"}', false),
  ('montemor_o_novo', 'Montemor-o-Novo', null, 'Évora', '{"montemor o novo"}', false),
  ('mora', 'Mora', null, 'Évora', '{"mora"}', true),
  ('mourao', 'Mourão', null, 'Évora', '{"mourao"}', false),
  ('portel', 'Portel', null, 'Évora', '{"portel"}', true),
  ('redondo', 'Redondo', null, 'Évora', '{"redondo"}', true),
  ('reguengos_de_monsaraz', 'Reguengos de Monsaraz', null, 'Évora', '{"reguengos de monsaraz"}', false),
  ('vendas_novas', 'Vendas Novas', null, 'Évora', '{"vendas novas"}', false),
  ('viana_do_alentejo', 'Viana do Alentejo', null, 'Évora', '{"viana do alentejo"}', false),
  ('vila_vicosa', 'Vila Viçosa', null, 'Évora', '{"vila vicosa"}', false),
  ('albufeira', 'Albufeira', null, 'Faro', '{"albufeira"}', false),
  ('alcoutim', 'Alcoutim', null, 'Faro', '{"alcoutim"}', false),
  ('aljezur', 'Aljezur', null, 'Faro', '{"aljezur"}', false),
  ('castro_marim', 'Castro Marim', null, 'Faro', '{"castro marim"}', false),
  ('faro', 'Faro', null, 'Faro', '{"faro"}', false),
  ('lagoa', 'Lagoa', null, 'Faro', '{"lagoa"}', false),
  ('lagos', 'Lagos', null, 'Faro', '{"lagos"}', false),
  ('loule', 'Loulé', null, 'Faro', '{"loule"}', false),
  ('monchique', 'Monchique', null, 'Faro', '{"monchique"}', false),
  ('olhao', 'Olhão', null, 'Faro', '{"olhao"}', false),
  ('portimao', 'Portimão', null, 'Faro', '{"portimao"}', false),
  ('sao_bras_de_alportel', 'São Brás de Alportel', null, 'Faro', '{"sao bras de alportel"}', false),
  ('silves', 'Silves', null, 'Faro', '{"silves"}', false),
  ('tavira', 'Tavira', null, 'Faro', '{"tavira"}', false),
  ('vila_do_bispo', 'Vila do Bispo', null, 'Faro', '{"vila do bispo"}', false),
  ('vila_real_de_santo_antonio', 'Vila Real de Santo António', null, 'Faro', '{"vila real de santo antonio"}', false),
  ('aguiar_da_beira', 'Aguiar da Beira', null, 'Guarda', '{"aguiar da beira"}', false),
  ('almeida', 'Almeida', null, 'Guarda', '{"almeida"}', true),
  ('celorico_da_beira', 'Celorico da Beira', null, 'Guarda', '{"celorico da beira"}', false),
  ('figueira_de_castelo_rodrigo', 'Figueira de Castelo Rodrigo', null, 'Guarda', '{"figueira de castelo rodrigo"}', false),
  ('fornos_de_algodres', 'Fornos de Algodres', null, 'Guarda', '{"fornos de algodres"}', false),
  ('gouveia', 'Gouveia', null, 'Guarda', '{"gouveia"}', false),
  ('guarda', 'Guarda', null, 'Guarda', '{"guarda"}', true),
  ('manteigas', 'Manteigas', null, 'Guarda', '{"manteigas"}', false),
  ('meda', 'Mêda', null, 'Guarda', '{"meda"}', false),
  ('pinhel', 'Pinhel', null, 'Guarda', '{"pinhel"}', false),
  ('sabugal', 'Sabugal', null, 'Guarda', '{"sabugal"}', false),
  ('seia', 'Seia', null, 'Guarda', '{"seia"}', false),
  ('trancoso', 'Trancoso', null, 'Guarda', '{"trancoso"}', false),
  ('vila_nova_de_foz_coa', 'Vila Nova de Foz Côa', null, 'Guarda', '{"vila nova de foz coa"}', false),
  ('alcobaca', 'Alcobaça', null, 'Leiria', '{"alcobaca"}', false),
  ('alvaiazere', 'Alvaiázere', null, 'Leiria', '{"alvaiazere"}', false),
  ('ansiao', 'Ansião', null, 'Leiria', '{"ansiao"}', false),
  ('batalha', 'Batalha', null, 'Leiria', '{"batalha"}', true),
  ('bombarral', 'Bombarral', null, 'Leiria', '{"bombarral"}', false),
  ('caldas_da_rainha', 'Caldas da Rainha', null, 'Leiria', '{"caldas da rainha"}', false),
  ('castanheira_de_pera', 'Castanheira de Pera', null, 'Leiria', '{"castanheira de pera"}', false),
  ('figueiro_dos_vinhos', 'Figueiró dos Vinhos', null, 'Leiria', '{"figueiro dos vinhos"}', false),
  ('leiria', 'Leiria', null, 'Leiria', '{"leiria"}', false),
  ('marinha_grande', 'Marinha Grande', null, 'Leiria', '{"marinha grande"}', false),
  ('nazare', 'Nazaré', null, 'Leiria', '{"nazare"}', false),
  ('obidos', 'Óbidos', null, 'Leiria', '{"obidos"}', false),
  ('pedrogao_grande', 'Pedrógão Grande', null, 'Leiria', '{"pedrogao grande"}', false),
  ('peniche', 'Peniche', null, 'Leiria', '{"peniche"}', false),
  ('pombal', 'Pombal', null, 'Leiria', '{"pombal"}', false),
  ('porto_de_mos', 'Porto de Mós', null, 'Leiria', '{"porto de mos"}', false),
  ('alenquer', 'Alenquer', null, 'Lisboa', '{"alenquer"}', false),
  ('amadora', 'Amadora', null, 'Lisboa', '{"amadora","grande lisboa","linha de sintra"}', false),
  ('amadora/alfragide', 'Alfragide', 'Amadora', 'Lisboa', '{"alfragide"}', false),
  ('amadora/aguas_livres', 'Águas Livres', 'Amadora', 'Lisboa', '{"aguas livres"}', false),
  ('amadora/encosta_do_sol', 'Encosta do Sol', 'Amadora', 'Lisboa', '{"encosta do sol"}', false),
  ('amadora/falagueira', 'Falagueira', 'Amadora', 'Lisboa', '{"falagueira"}', false),
  ('amadora/venda_nova', 'Venda Nova', 'Amadora', 'Lisboa', '{"venda nova"}', false),
  ('amadora/mina_de_agua', 'Mina de Água', 'Amadora', 'Lisboa', '{"mina de agua"}', false),
  ('amadora/venteira', 'Venteira', 'Amadora', 'Lisboa', '{"venteira"}', false),
  ('amadora/reboleira', 'Reboleira', 'Amadora', 'Lisboa', '{"reboleira"}', false),
  ('amadora/damaia', 'Damaia', 'Amadora', 'Lisboa', '{"damaia"}', false),
  ('amadora/buraca', 'Buraca', 'Amadora', 'Lisboa', '{"buraca"}', false),
  ('amadora/brandoa', 'Brandoa', 'Amadora', 'Lisboa', '{"brandoa"}', false),
  ('amadora/alfornelos', 'Alfornelos', 'Amadora', 'Lisboa', '{"alfornelos"}', false),
  ('arruda_dos_vinhos', 'Arruda dos Vinhos', null, 'Lisboa', '{"arruda dos vinhos"}', false),
  ('azambuja', 'Azambuja', null, 'Lisboa', '{"azambuja"}', false),
  ('cadaval', 'Cadaval', null, 'Lisboa', '{"cadaval"}', false),
  ('cascais', 'Cascais', null, 'Lisboa', '{"cascais","linha de cascais"}', false),
  ('cascais/alcabideche', 'Alcabideche', 'Cascais', 'Lisboa', '{"alcabideche"}', false),
  ('cascais/estoril', 'Estoril', 'Cascais', 'Lisboa', '{"estoril"}', false),
  ('cascais/carcavelos', 'Carcavelos', 'Cascais', 'Lisboa', '{"carcavelos"}', false),
  ('cascais/parede', 'Parede', 'Cascais', 'Lisboa', '{"parede"}', true),
  ('cascais/sao_domingos_de_rana', 'São Domingos de Rana', 'Cascais', 'Lisboa', '{"sao domingos de rana"}', false),
  ('cascais/sao_joao_do_estoril', 'São João do Estoril', 'Cascais', 'Lisboa', '{"sao joao do estoril"}', false),
  ('cascais/tires', 'Tires', 'Cascais', 'Lisboa', '{"tires"}', false),
  ('cascais/birre', 'Birre', 'Cascais', 'Lisboa', '{"birre"}', false),
  ('cascais/quinta_da_marinha', 'Quinta da Marinha', 'Cascais', 'Lisboa', '{"quinta da marinha"}', false),
  ('cascais/murtal', 'Murtal', 'Cascais', 'Lisboa', '{"murtal"}', false),
  ('lisboa', 'Lisboa', null, 'Lisboa', '{"lisboa","grande lisboa","centro de lisboa"}', false),
  ('lisboa/ajuda', 'Ajuda', 'Lisboa', 'Lisboa', '{"ajuda"}', true),
  ('lisboa/alcantara', 'Alcântara', 'Lisboa', 'Lisboa', '{"alcantara"}', false),
  ('lisboa/alvalade', 'Alvalade', 'Lisboa', 'Lisboa', '{"alvalade"}', false),
  ('lisboa/areeiro', 'Areeiro', 'Lisboa', 'Lisboa', '{"areeiro"}', false),
  ('lisboa/arroios', 'Arroios', 'Lisboa', 'Lisboa', '{"arroios"}', false),
  ('lisboa/avenidas_novas', 'Avenidas Novas', 'Lisboa', 'Lisboa', '{"avenidas novas"}', false),
  ('lisboa/beato', 'Beato', 'Lisboa', 'Lisboa', '{"beato"}', true),
  ('lisboa/belem', 'Belém', 'Lisboa', 'Lisboa', '{"belem"}', false),
  ('lisboa/benfica', 'Benfica', 'Lisboa', 'Lisboa', '{"benfica"}', false),
  ('lisboa/campo_de_ourique', 'Campo de Ourique', 'Lisboa', 'Lisboa', '{"campo de ourique"}', false),
  ('lisboa/campolide', 'Campolide', 'Lisboa', 'Lisboa', '{"campolide"}', false),
  ('lisboa/carnide', 'Carnide', 'Lisboa', 'Lisboa', '{"carnide"}', false),
  ('lisboa/estrela', 'Estrela', 'Lisboa', 'Lisboa', '{"estrela"}', true),
  ('lisboa/lumiar', 'Lumiar', 'Lisboa', 'Lisboa', '{"lumiar"}', false),
  ('lisboa/marvila', 'Marvila', 'Lisboa', 'Lisboa', '{"marvila"}', false),
  ('lisboa/misericordia', 'Misericórdia', 'Lisboa', 'Lisboa', '{"misericordia"}', true),
  ('lisboa/olivais', 'Olivais', 'Lisboa', 'Lisboa', '{"olivais"}', false),
  ('lisboa/parque_das_nacoes', 'Parque das Nações', 'Lisboa', 'Lisboa', '{"parque das nacoes","expo"}', false),
  ('lisboa/penha_de_franca', 'Penha de França', 'Lisboa', 'Lisboa', '{"penha de franca"}', false),
  ('lisboa/santa_clara', 'Santa Clara', 'Lisboa', 'Lisboa', '{"santa clara"}', true),
  ('lisboa/santa_maria_maior', 'Santa Maria Maior', 'Lisboa', 'Lisboa', '{"santa maria maior"}', false),
  ('lisboa/santo_antonio', 'Santo António', 'Lisboa', 'Lisboa', '{"santo antonio"}', true),
  ('lisboa/sao_domingos_de_benfica', 'São Domingos de Benfica', 'Lisboa', 'Lisboa', '{"sao domingos de benfica"}', false),
  ('lisboa/sao_vicente_de_fora', 'São Vicente de Fora', 'Lisboa', 'Lisboa', '{"sao vicente de fora"}', false),
  ('lisboa/telheiras', 'Telheiras', 'Lisboa', 'Lisboa', '{"telheiras"}', false),
  ('lisboa/graca', 'Graça', 'Lisboa', 'Lisboa', '{"graca"}', true),
  ('lisboa/restelo', 'Restelo', 'Lisboa', 'Lisboa', '{"restelo"}', false),
  ('lisboa/chelas', 'Chelas', 'Lisboa', 'Lisboa', '{"chelas"}', false),
  ('lisboa/ameixoeira', 'Ameixoeira', 'Lisboa', 'Lisboa', '{"ameixoeira"}', false),
  ('lisboa/charneca_do_lumiar', 'Charneca do Lumiar', 'Lisboa', 'Lisboa', '{"charneca do lumiar"}', false),
  ('loures', 'Loures', null, 'Lisboa', '{"loures","grande lisboa"}', false),
  ('loures/santo_antonio_dos_cavaleiros', 'Santo António dos Cavaleiros', 'Loures', 'Lisboa', '{"santo antonio dos cavaleiros","sto antonio dos cavaleiros"}', false),
  ('loures/frielas', 'Frielas', 'Loures', 'Lisboa', '{"frielas"}', false),
  ('loures/sacavem', 'Sacavém', 'Loures', 'Lisboa', '{"sacavem"}', false),
  ('loures/moscavide', 'Moscavide', 'Loures', 'Lisboa', '{"moscavide"}', false),
  ('loures/portela', 'Portela', 'Loures', 'Lisboa', '{"portela"}', true),
  ('loures/prior_velho', 'Prior Velho', 'Loures', 'Lisboa', '{"prior velho"}', false),
  ('loures/santa_iria_de_azoia', 'Santa Iria de Azóia', 'Loures', 'Lisboa', '{"santa iria de azoia"}', false),
  ('loures/sao_joao_da_talha', 'São João da Talha', 'Loures', 'Lisboa', '{"sao joao da talha"}', false),
  ('loures/bobadela', 'Bobadela', 'Loures', 'Lisboa', '{"bobadela"}', false),
  ('loures/camarate', 'Camarate', 'Loures', 'Lisboa', '{"camarate"}', false),
  ('loures/unhos', 'Unhos', 'Loures', 'Lisboa', '{"unhos"}', false),
  ('loures/apelacao', 'Apelação', 'Loures', 'Lisboa', '{"apelacao"}', false),
  ('loures/bucelas', 'Bucelas', 'Loures', 'Lisboa', '{"bucelas"}', false),
  ('loures/fanhoes', 'Fanhões', 'Loures', 'Lisboa', '{"fanhoes"}', false),
  ('loures/lousa', 'Lousa', 'Loures', 'Lisboa', '{"lousa"}', true),
  ('loures/infantado', 'Infantado', 'Loures', 'Lisboa', '{"infantado"}', false),
  ('lourinha', 'Lourinhã', null, 'Lisboa', '{"lourinha"}', false),
  ('mafra', 'Mafra', null, 'Lisboa', '{"mafra"}', false),
  ('mafra/ericeira', 'Ericeira', 'Mafra', 'Lisboa', '{"ericeira"}', false),
  ('mafra/malveira', 'Malveira', 'Mafra', 'Lisboa', '{"malveira"}', false),
  ('mafra/venda_do_pinheiro', 'Venda do Pinheiro', 'Mafra', 'Lisboa', '{"venda do pinheiro"}', false),
  ('mafra/povoa_da_galega', 'Póvoa da Galega', 'Mafra', 'Lisboa', '{"povoa da galega"}', false),
  ('mafra/milharado', 'Milharado', 'Mafra', 'Lisboa', '{"milharado"}', false),
  ('mafra/encarnacao', 'Encarnação', 'Mafra', 'Lisboa', '{"encarnacao"}', true),
  ('mafra/carvoeira', 'Carvoeira', 'Mafra', 'Lisboa', '{"carvoeira"}', false),
  ('odivelas', 'Odivelas', null, 'Lisboa', '{"odivelas","grande lisboa"}', false),
  ('odivelas/ramada', 'Ramada', 'Odivelas', 'Lisboa', '{"ramada"}', false),
  ('odivelas/canecas', 'Caneças', 'Odivelas', 'Lisboa', '{"canecas"}', false),
  ('odivelas/pontinha', 'Pontinha', 'Odivelas', 'Lisboa', '{"pontinha"}', false),
  ('odivelas/famoes', 'Famões', 'Odivelas', 'Lisboa', '{"famoes"}', false),
  ('odivelas/povoa_de_santo_adriao', 'Póvoa de Santo Adrião', 'Odivelas', 'Lisboa', '{"povoa de santo adriao"}', false),
  ('odivelas/olival_basto', 'Olival Basto', 'Odivelas', 'Lisboa', '{"olival basto"}', false),
  ('odivelas/colinas_do_cruzeiro', 'Colinas do Cruzeiro', 'Odivelas', 'Lisboa', '{"colinas do cruzeiro"}', false),
  ('oeiras', 'Oeiras', null, 'Lisboa', '{"oeiras","grande lisboa","linha de cascais"}', false),
  ('oeiras/alges', 'Algés', 'Oeiras', 'Lisboa', '{"alges"}', false),
  ('oeiras/linda_a_velha', 'Linda-a-Velha', 'Oeiras', 'Lisboa', '{"linda a velha"}', false),
  ('oeiras/cruz_quebrada', 'Cruz Quebrada', 'Oeiras', 'Lisboa', '{"cruz quebrada"}', false),
  ('oeiras/dafundo', 'Dafundo', 'Oeiras', 'Lisboa', '{"dafundo"}', false),
  ('oeiras/carnaxide', 'Carnaxide', 'Oeiras', 'Lisboa', '{"carnaxide"}', false),
  ('oeiras/queijas', 'Queijas', 'Oeiras', 'Lisboa', '{"queijas"}', false),
  ('oeiras/barcarena', 'Barcarena', 'Oeiras', 'Lisboa', '{"barcarena"}', false),
  ('oeiras/porto_salvo', 'Porto Salvo', 'Oeiras', 'Lisboa', '{"porto salvo"}', false),
  ('oeiras/paco_de_arcos', 'Paço de Arcos', 'Oeiras', 'Lisboa', '{"paco de arcos"}', false),
  ('oeiras/caxias', 'Caxias', 'Oeiras', 'Lisboa', '{"caxias"}', false),
  ('oeiras/miraflores', 'Miraflores', 'Oeiras', 'Lisboa', '{"miraflores"}', false),
  ('oeiras/nova_oeiras', 'Nova Oeiras', 'Oeiras', 'Lisboa', '{"nova oeiras"}', false),
  ('oeiras/tagus_park', 'Tagus Park', 'Oeiras', 'Lisboa', '{"tagus park"}', false),
  ('sintra', 'Sintra', null, 'Lisboa', '{"sintra","linha de sintra"}', false),
  ('sintra/queluz', 'Queluz', 'Sintra', 'Lisboa', '{"queluz"}', false),
  ('sintra/massama', 'Massamá', 'Sintra', 'Lisboa', '{"massama"}', false),
  ('sintra/belas', 'Belas', 'Sintra', 'Lisboa', '{"belas"}', true),
  ('sintra/monte_abraao', 'Monte Abraão', 'Sintra', 'Lisboa', '{"monte abraao"}', false),
  ('sintra/agualva', 'Agualva', 'Sintra', 'Lisboa', '{"agualva","agualva cacem"}', false),
  ('sintra/cacem', 'Cacém', 'Sintra', 'Lisboa', '{"cacem","agualva cacem"}', false),
  ('sintra/mira_sintra', 'Mira Sintra', 'Sintra', 'Lisboa', '{"mira sintra"}', false),
  ('sintra/sao_marcos', 'São Marcos', 'Sintra', 'Lisboa', '{"sao marcos"}', false),
  ('sintra/rio_de_mouro', 'Rio de Mouro', 'Sintra', 'Lisboa', '{"rio de mouro"}', false),
  ('sintra/mem_martins', 'Mem Martins', 'Sintra', 'Lisboa', '{"mem martins","algueirao mem martins"}', false),
  ('sintra/algueirao', 'Algueirão', 'Sintra', 'Lisboa', '{"algueirao","algueirao mem martins"}', false),
  ('sintra/casal_de_cambra', 'Casal de Cambra', 'Sintra', 'Lisboa', '{"casal de cambra"}', false),
  ('sintra/colares', 'Colares', 'Sintra', 'Lisboa', '{"colares"}', false),
  ('sintra/terrugem', 'Terrugem', 'Sintra', 'Lisboa', '{"terrugem"}', false),
  ('sintra/sao_joao_das_lampas', 'São João das Lampas', 'Sintra', 'Lisboa', '{"sao joao das lampas"}', false),
  ('sintra/almargem_do_bispo', 'Almargem do Bispo', 'Sintra', 'Lisboa', '{"almargem do bispo"}', false),
  ('sintra/pero_pinheiro', 'Pêro Pinheiro', 'Sintra', 'Lisboa', '{"pero pinheiro"}', false),
  ('sintra/montelavar', 'Montelavar', 'Sintra', 'Lisboa', '{"montelavar"}', false),
  ('sintra/santa_maria_e_sao_miguel', 'Santa Maria e São Miguel', 'Sintra', 'Lisboa', '{"santa maria e sao miguel"}', false),
  ('sintra/sao_pedro_de_penaferrim', 'São Pedro de Penaferrim', 'Sintra', 'Lisboa', '{"sao pedro de penaferrim"}', false),
  ('sobral_de_monte_agraco', 'Sobral de Monte Agraço', null, 'Lisboa', '{"sobral de monte agraco"}', false),
  ('torres_vedras', 'Torres Vedras', null, 'Lisboa', '{"torres vedras"}', false),
  ('torres_vedras/santa_cruz_da_praia', 'Santa Cruz da Praia', 'Torres Vedras', 'Lisboa', '{"santa cruz da praia"}', false),
  ('torres_vedras/silveira', 'Silveira', 'Torres Vedras', 'Lisboa', '{"silveira"}', true),
  ('torres_vedras/ponte_do_rol', 'Ponte do Rol', 'Torres Vedras', 'Lisboa', '{"ponte do rol"}', false),
  ('vila_franca_de_xira', 'Vila Franca de Xira', null, 'Lisboa', '{"vila franca de xira","vila franca","vfx"}', false),
  ('vila_franca_de_xira/alverca', 'Alverca', 'Vila Franca de Xira', 'Lisboa', '{"alverca"}', false),
  ('vila_franca_de_xira/povoa_de_santa_iria', 'Póvoa de Santa Iria', 'Vila Franca de Xira', 'Lisboa', '{"povoa de santa iria","povoa santa iria"}', false),
  ('vila_franca_de_xira/forte_da_casa', 'Forte da Casa', 'Vila Franca de Xira', 'Lisboa', '{"forte da casa"}', false),
  ('vila_franca_de_xira/vialonga', 'Vialonga', 'Vila Franca de Xira', 'Lisboa', '{"vialonga"}', false),
  ('vila_franca_de_xira/alhandra', 'Alhandra', 'Vila Franca de Xira', 'Lisboa', '{"alhandra"}', false),
  ('vila_franca_de_xira/castanheira_do_ribatejo', 'Castanheira do Ribatejo', 'Vila Franca de Xira', 'Lisboa', '{"castanheira do ribatejo"}', false),
  ('vila_franca_de_xira/sobralinho', 'Sobralinho', 'Vila Franca de Xira', 'Lisboa', '{"sobralinho"}', false),
  ('alter_do_chao', 'Alter do Chão', null, 'Portalegre', '{"alter do chao"}', false),
  ('arronches', 'Arronches', null, 'Portalegre', '{"arronches"}', false),
  ('avis', 'Avis', null, 'Portalegre', '{"avis"}', true),
  ('campo_maior', 'Campo Maior', null, 'Portalegre', '{"campo maior"}', false),
  ('castelo_de_vide', 'Castelo de Vide', null, 'Portalegre', '{"castelo de vide"}', false),
  ('crato', 'Crato', null, 'Portalegre', '{"crato"}', false),
  ('elvas', 'Elvas', null, 'Portalegre', '{"elvas"}', false),
  ('fronteira', 'Fronteira', null, 'Portalegre', '{"fronteira"}', true),
  ('gaviao', 'Gavião', null, 'Portalegre', '{"gaviao"}', false),
  ('marvao', 'Marvão', null, 'Portalegre', '{"marvao"}', false),
  ('monforte', 'Monforte', null, 'Portalegre', '{"monforte"}', false),
  ('nisa', 'Nisa', null, 'Portalegre', '{"nisa"}', false),
  ('ponte_de_sor', 'Ponte de Sor', null, 'Portalegre', '{"ponte de sor"}', false),
  ('portalegre', 'Portalegre', null, 'Portalegre', '{"portalegre"}', false),
  ('sousel', 'Sousel', null, 'Portalegre', '{"sousel"}', false),
  ('amarante', 'Amarante', null, 'Porto', '{"amarante"}', false),
  ('baiao', 'Baião', null, 'Porto', '{"baiao"}', false),
  ('felgueiras', 'Felgueiras', null, 'Porto', '{"felgueiras"}', false),
  ('gondomar', 'Gondomar', null, 'Porto', '{"gondomar"}', false),
  ('gondomar/rio_tinto', 'Rio Tinto', 'Gondomar', 'Porto', '{"rio tinto"}', false),
  ('gondomar/fanzeres', 'Fânzeres', 'Gondomar', 'Porto', '{"fanzeres"}', false),
  ('gondomar/valbom', 'Valbom', 'Gondomar', 'Porto', '{"valbom"}', false),
  ('gondomar/sao_cosme', 'São Cosme', 'Gondomar', 'Porto', '{"sao cosme"}', false),
  ('gondomar/baguim_do_monte', 'Baguim do Monte', 'Gondomar', 'Porto', '{"baguim do monte"}', false),
  ('lousada', 'Lousada', null, 'Porto', '{"lousada"}', false),
  ('maia', 'Maia', null, 'Porto', '{"maia"}', false),
  ('maia/aguas_santas', 'Águas Santas', 'Maia', 'Porto', '{"aguas santas"}', false),
  ('maia/moreira_da_maia', 'Moreira da Maia', 'Maia', 'Porto', '{"moreira da maia"}', false),
  ('maia/pedroucos', 'Pedrouços', 'Maia', 'Porto', '{"pedroucos"}', false),
  ('maia/castelo_da_maia', 'Castêlo da Maia', 'Maia', 'Porto', '{"castelo da maia"}', false),
  ('maia/gueifaes', 'Gueifães', 'Maia', 'Porto', '{"gueifaes"}', false),
  ('marco_de_canaveses', 'Marco de Canaveses', null, 'Porto', '{"marco de canaveses"}', false),
  ('matosinhos', 'Matosinhos', null, 'Porto', '{"matosinhos"}', false),
  ('matosinhos/leca_da_palmeira', 'Leça da Palmeira', 'Matosinhos', 'Porto', '{"leca da palmeira"}', false),
  ('matosinhos/senhora_da_hora', 'Senhora da Hora', 'Matosinhos', 'Porto', '{"senhora da hora"}', false),
  ('matosinhos/sao_mamede_de_infesta', 'São Mamede de Infesta', 'Matosinhos', 'Porto', '{"sao mamede de infesta"}', false),
  ('matosinhos/custoias', 'Custóias', 'Matosinhos', 'Porto', '{"custoias"}', false),
  ('matosinhos/perafita', 'Perafita', 'Matosinhos', 'Porto', '{"perafita"}', false),
  ('matosinhos/lavra', 'Lavra', 'Matosinhos', 'Porto', '{"lavra"}', true),
  ('pacos_de_ferreira', 'Paços de Ferreira', null, 'Porto', '{"pacos de ferreira"}', false),
  ('paredes', 'Paredes', null, 'Porto', '{"paredes"}', false),
  ('penafiel', 'Penafiel', null, 'Porto', '{"penafiel"}', false),
  ('porto', 'Porto', null, 'Porto', '{"porto"}', false),
  ('porto/paranhos', 'Paranhos', 'Porto', 'Porto', '{"paranhos"}', false),
  ('porto/bonfim', 'Bonfim', 'Porto', 'Porto', '{"bonfim"}', false),
  ('porto/cedofeita', 'Cedofeita', 'Porto', 'Porto', '{"cedofeita"}', false),
  ('porto/campanha', 'Campanhã', 'Porto', 'Porto', '{"campanha"}', false),
  ('porto/foz_do_douro', 'Foz do Douro', 'Porto', 'Porto', '{"foz do douro"}', false),
  ('porto/aldoar', 'Aldoar', 'Porto', 'Porto', '{"aldoar"}', false),
  ('porto/ramalde', 'Ramalde', 'Porto', 'Porto', '{"ramalde"}', false),
  ('porto/lordelo_do_ouro', 'Lordelo do Ouro', 'Porto', 'Porto', '{"lordelo do ouro"}', false),
  ('porto/massarelos', 'Massarelos', 'Porto', 'Porto', '{"massarelos"}', false),
  ('porto/nevogilde', 'Nevogilde', 'Porto', 'Porto', '{"nevogilde"}', false),
  ('povoa_de_varzim', 'Póvoa de Varzim', null, 'Porto', '{"povoa de varzim"}', false),
  ('santo_tirso', 'Santo Tirso', null, 'Porto', '{"santo tirso"}', false),
  ('trofa', 'Trofa', null, 'Porto', '{"trofa"}', false),
  ('valongo', 'Valongo', null, 'Porto', '{"valongo"}', false),
  ('vila_do_conde', 'Vila do Conde', null, 'Porto', '{"vila do conde"}', false),
  ('vila_nova_de_gaia', 'Vila Nova de Gaia', null, 'Porto', '{"vila nova de gaia","gaia"}', false),
  ('vila_nova_de_gaia/canidelo', 'Canidelo', 'Vila Nova de Gaia', 'Porto', '{"canidelo"}', false),
  ('vila_nova_de_gaia/madalena', 'Madalena', 'Vila Nova de Gaia', 'Porto', '{"madalena"}', true),
  ('vila_nova_de_gaia/mafamude', 'Mafamude', 'Vila Nova de Gaia', 'Porto', '{"mafamude"}', false),
  ('vila_nova_de_gaia/vilar_do_paraiso', 'Vilar do Paraíso', 'Vila Nova de Gaia', 'Porto', '{"vilar do paraiso"}', false),
  ('vila_nova_de_gaia/valadares', 'Valadares', 'Vila Nova de Gaia', 'Porto', '{"valadares"}', false),
  ('vila_nova_de_gaia/gulpilhares', 'Gulpilhares', 'Vila Nova de Gaia', 'Porto', '{"gulpilhares"}', false),
  ('vila_nova_de_gaia/arcozelo', 'Arcozelo', 'Vila Nova de Gaia', 'Porto', '{"arcozelo"}', false),
  ('vila_nova_de_gaia/oliveira_do_douro', 'Oliveira do Douro', 'Vila Nova de Gaia', 'Porto', '{"oliveira do douro"}', false),
  ('vila_nova_de_gaia/avintes', 'Avintes', 'Vila Nova de Gaia', 'Porto', '{"avintes"}', false),
  ('vila_nova_de_gaia/santa_marinha', 'Santa Marinha', 'Vila Nova de Gaia', 'Porto', '{"santa marinha"}', false),
  ('vila_nova_de_gaia/afurada', 'Afurada', 'Vila Nova de Gaia', 'Porto', '{"afurada"}', false),
  ('vila_nova_de_gaia/canelas', 'Canelas', 'Vila Nova de Gaia', 'Porto', '{"canelas"}', false),
  ('abrantes', 'Abrantes', null, 'Santarém', '{"abrantes"}', false),
  ('alcanena', 'Alcanena', null, 'Santarém', '{"alcanena"}', false),
  ('almeirim', 'Almeirim', null, 'Santarém', '{"almeirim"}', false),
  ('alpiarca', 'Alpiarça', null, 'Santarém', '{"alpiarca"}', false),
  ('benavente', 'Benavente', null, 'Santarém', '{"benavente"}', false),
  ('cartaxo', 'Cartaxo', null, 'Santarém', '{"cartaxo"}', false),
  ('chamusca', 'Chamusca', null, 'Santarém', '{"chamusca"}', false),
  ('constancia', 'Constância', null, 'Santarém', '{"constancia"}', false),
  ('coruche', 'Coruche', null, 'Santarém', '{"coruche"}', false),
  ('entroncamento', 'Entroncamento', null, 'Santarém', '{"entroncamento"}', false),
  ('ferreira_do_zezere', 'Ferreira do Zêzere', null, 'Santarém', '{"ferreira do zezere"}', false),
  ('golega', 'Golegã', null, 'Santarém', '{"golega"}', false),
  ('macao', 'Mação', null, 'Santarém', '{"macao"}', false),
  ('ourem', 'Ourém', null, 'Santarém', '{"ourem"}', false),
  ('rio_maior', 'Rio Maior', null, 'Santarém', '{"rio maior"}', false),
  ('salvaterra_de_magos', 'Salvaterra de Magos', null, 'Santarém', '{"salvaterra de magos"}', false),
  ('santarem', 'Santarém', null, 'Santarém', '{"santarem"}', false),
  ('sardoal', 'Sardoal', null, 'Santarém', '{"sardoal"}', false),
  ('tomar', 'Tomar', null, 'Santarém', '{"tomar"}', false),
  ('torres_novas', 'Torres Novas', null, 'Santarém', '{"torres novas"}', false),
  ('vila_nova_da_barquinha', 'Vila Nova da Barquinha', null, 'Santarém', '{"vila nova da barquinha"}', false),
  ('alcacer_do_sal', 'Alcácer do Sal', null, 'Setúbal', '{"alcacer do sal"}', false),
  ('alcochete', 'Alcochete', null, 'Setúbal', '{"alcochete","margem sul"}', false),
  ('almada', 'Almada', null, 'Setúbal', '{"almada","margem sul"}', false),
  ('almada/cacilhas', 'Cacilhas', 'Almada', 'Setúbal', '{"cacilhas"}', false),
  ('almada/cova_da_piedade', 'Cova da Piedade', 'Almada', 'Setúbal', '{"cova da piedade"}', false),
  ('almada/pragal', 'Pragal', 'Almada', 'Setúbal', '{"pragal"}', false),
  ('almada/laranjeiro', 'Laranjeiro', 'Almada', 'Setúbal', '{"laranjeiro"}', false),
  ('almada/feijo', 'Feijó', 'Almada', 'Setúbal', '{"feijo"}', false),
  ('almada/charneca_de_caparica', 'Charneca de Caparica', 'Almada', 'Setúbal', '{"charneca de caparica","charneca da caparica"}', false),
  ('almada/sobreda', 'Sobreda', 'Almada', 'Setúbal', '{"sobreda"}', false),
  ('almada/costa_da_caparica', 'Costa da Caparica', 'Almada', 'Setúbal', '{"costa da caparica","caparica"}', false),
  ('almada/trafaria', 'Trafaria', 'Almada', 'Setúbal', '{"trafaria"}', false),
  ('barreiro', 'Barreiro', null, 'Setúbal', '{"barreiro","margem sul"}', false),
  ('barreiro/lavradio', 'Lavradio', 'Barreiro', 'Setúbal', '{"lavradio"}', false),
  ('barreiro/alto_do_seixalinho', 'Alto do Seixalinho', 'Barreiro', 'Setúbal', '{"alto do seixalinho"}', false),
  ('barreiro/santo_antonio_da_charneca', 'Santo António da Charneca', 'Barreiro', 'Setúbal', '{"santo antonio da charneca"}', false),
  ('barreiro/palhais', 'Palhais', 'Barreiro', 'Setúbal', '{"palhais"}', false),
  ('barreiro/coina', 'Coina', 'Barreiro', 'Setúbal', '{"coina"}', false),
  ('grandola', 'Grândola', null, 'Setúbal', '{"grandola"}', false),
  ('moita', 'Moita', null, 'Setúbal', '{"moita","margem sul"}', false),
  ('moita/baixa_da_banheira', 'Baixa da Banheira', 'Moita', 'Setúbal', '{"baixa da banheira"}', false),
  ('moita/alhos_vedros', 'Alhos Vedros', 'Moita', 'Setúbal', '{"alhos vedros"}', false),
  ('moita/vale_da_amoreira', 'Vale da Amoreira', 'Moita', 'Setúbal', '{"vale da amoreira"}', false),
  ('moita/gaio_rosario', 'Gaio Rosário', 'Moita', 'Setúbal', '{"gaio rosario"}', false),
  ('montijo', 'Montijo', null, 'Setúbal', '{"montijo","margem sul"}', false),
  ('montijo/afonsoeiro', 'Afonsoeiro', 'Montijo', 'Setúbal', '{"afonsoeiro"}', false),
  ('montijo/pegoes', 'Pegões', 'Montijo', 'Setúbal', '{"pegoes"}', false),
  ('montijo/sarilhos_grandes', 'Sarilhos Grandes', 'Montijo', 'Setúbal', '{"sarilhos grandes"}', false),
  ('palmela', 'Palmela', null, 'Setúbal', '{"palmela","margem sul"}', false),
  ('palmela/pinhal_novo', 'Pinhal Novo', 'Palmela', 'Setúbal', '{"pinhal novo"}', false),
  ('palmela/quinta_do_anjo', 'Quinta do Anjo', 'Palmela', 'Setúbal', '{"quinta do anjo"}', false),
  ('palmela/poceirao', 'Poceirão', 'Palmela', 'Setúbal', '{"poceirao"}', false),
  ('santiago_do_cacem', 'Santiago do Cacém', null, 'Setúbal', '{"santiago do cacem"}', false),
  ('seixal', 'Seixal', null, 'Setúbal', '{"seixal","margem sul"}', false),
  ('seixal/amora', 'Amora', 'Seixal', 'Setúbal', '{"amora"}', false),
  ('seixal/corroios', 'Corroios', 'Seixal', 'Setúbal', '{"corroios"}', false),
  ('seixal/arrentela', 'Arrentela', 'Seixal', 'Setúbal', '{"arrentela"}', false),
  ('seixal/fernao_ferro', 'Fernão Ferro', 'Seixal', 'Setúbal', '{"fernao ferro"}', false),
  ('seixal/aldeia_de_paio_pires', 'Aldeia de Paio Pires', 'Seixal', 'Setúbal', '{"aldeia de paio pires"}', false),
  ('seixal/cruz_de_pau', 'Cruz de Pau', 'Seixal', 'Setúbal', '{"cruz de pau"}', false),
  ('seixal/torre_da_marinha', 'Torre da Marinha', 'Seixal', 'Setúbal', '{"torre da marinha"}', false),
  ('sesimbra', 'Sesimbra', null, 'Setúbal', '{"sesimbra","margem sul"}', false),
  ('sesimbra/quinta_do_conde', 'Quinta do Conde', 'Sesimbra', 'Setúbal', '{"quinta do conde"}', false),
  ('sesimbra/castelo_de_sesimbra', 'Castelo de Sesimbra', 'Sesimbra', 'Setúbal', '{"castelo de sesimbra"}', false),
  ('sesimbra/lagoa_de_albufeira', 'Lagoa de Albufeira', 'Sesimbra', 'Setúbal', '{"lagoa de albufeira"}', false),
  ('setubal', 'Setúbal', null, 'Setúbal', '{"setubal"}', false),
  ('setubal/azeitao', 'Azeitão', 'Setúbal', 'Setúbal', '{"azeitao","vila nogueira de azeitao"}', false),
  ('setubal/sao_sebastiao', 'São Sebastião', 'Setúbal', 'Setúbal', '{"sao sebastiao"}', true),
  ('setubal/gambia', 'Gâmbia', 'Setúbal', 'Setúbal', '{"gambia"}', false),
  ('sines', 'Sines', null, 'Setúbal', '{"sines"}', false),
  ('arcos_de_valdevez', 'Arcos de Valdevez', null, 'Viana do Castelo', '{"arcos de valdevez"}', false),
  ('caminha', 'Caminha', null, 'Viana do Castelo', '{"caminha"}', false),
  ('melgaco', 'Melgaço', null, 'Viana do Castelo', '{"melgaco"}', false),
  ('moncao', 'Monção', null, 'Viana do Castelo', '{"moncao"}', false),
  ('paredes_de_coura', 'Paredes de Coura', null, 'Viana do Castelo', '{"paredes de coura"}', false),
  ('ponte_da_barca', 'Ponte da Barca', null, 'Viana do Castelo', '{"ponte da barca"}', false),
  ('ponte_de_lima', 'Ponte de Lima', null, 'Viana do Castelo', '{"ponte de lima"}', false),
  ('valenca', 'Valença', null, 'Viana do Castelo', '{"valenca"}', false),
  ('viana_do_castelo', 'Viana do Castelo', null, 'Viana do Castelo', '{"viana do castelo"}', false),
  ('vila_nova_de_cerveira', 'Vila Nova de Cerveira', null, 'Viana do Castelo', '{"vila nova de cerveira"}', false),
  ('alijo', 'Alijó', null, 'Vila Real', '{"alijo"}', false),
  ('boticas', 'Boticas', null, 'Vila Real', '{"boticas"}', false),
  ('chaves', 'Chaves', null, 'Vila Real', '{"chaves"}', true),
  ('mesao_frio', 'Mesão Frio', null, 'Vila Real', '{"mesao frio"}', false),
  ('mondim_de_basto', 'Mondim de Basto', null, 'Vila Real', '{"mondim de basto"}', false),
  ('montalegre', 'Montalegre', null, 'Vila Real', '{"montalegre"}', false),
  ('murca', 'Murça', null, 'Vila Real', '{"murca"}', false),
  ('peso_da_regua', 'Peso da Régua', null, 'Vila Real', '{"peso da regua"}', false),
  ('ribeira_de_pena', 'Ribeira de Pena', null, 'Vila Real', '{"ribeira de pena"}', false),
  ('sabrosa', 'Sabrosa', null, 'Vila Real', '{"sabrosa"}', false),
  ('santa_marta_de_penaguiao', 'Santa Marta de Penaguião', null, 'Vila Real', '{"santa marta de penaguiao"}', false),
  ('valpacos', 'Valpaços', null, 'Vila Real', '{"valpacos"}', false),
  ('vila_pouca_de_aguiar', 'Vila Pouca de Aguiar', null, 'Vila Real', '{"vila pouca de aguiar"}', false),
  ('vila_real', 'Vila Real', null, 'Vila Real', '{"vila real"}', false),
  ('armamar', 'Armamar', null, 'Viseu', '{"armamar"}', false),
  ('carregal_do_sal', 'Carregal do Sal', null, 'Viseu', '{"carregal do sal"}', false),
  ('castro_daire', 'Castro Daire', null, 'Viseu', '{"castro daire"}', false),
  ('cinfaes', 'Cinfães', null, 'Viseu', '{"cinfaes"}', false),
  ('lamego', 'Lamego', null, 'Viseu', '{"lamego"}', false),
  ('mangualde', 'Mangualde', null, 'Viseu', '{"mangualde"}', false),
  ('moimenta_da_beira', 'Moimenta da Beira', null, 'Viseu', '{"moimenta da beira"}', false),
  ('mortagua', 'Mortágua', null, 'Viseu', '{"mortagua"}', false),
  ('nelas', 'Nelas', null, 'Viseu', '{"nelas"}', false),
  ('oliveira_de_frades', 'Oliveira de Frades', null, 'Viseu', '{"oliveira de frades"}', false),
  ('penalva_do_castelo', 'Penalva do Castelo', null, 'Viseu', '{"penalva do castelo"}', false),
  ('penedono', 'Penedono', null, 'Viseu', '{"penedono"}', false),
  ('resende', 'Resende', null, 'Viseu', '{"resende"}', true),
  ('santa_comba_dao', 'Santa Comba Dão', null, 'Viseu', '{"santa comba dao"}', false),
  ('sao_joao_da_pesqueira', 'São João da Pesqueira', null, 'Viseu', '{"sao joao da pesqueira"}', false),
  ('sao_pedro_do_sul', 'São Pedro do Sul', null, 'Viseu', '{"sao pedro do sul"}', false),
  ('satao', 'Sátão', null, 'Viseu', '{"satao"}', false),
  ('sernancelhe', 'Sernancelhe', null, 'Viseu', '{"sernancelhe"}', false),
  ('tabuaco', 'Tabuaço', null, 'Viseu', '{"tabuaco"}', false),
  ('tarouca', 'Tarouca', null, 'Viseu', '{"tarouca"}', false),
  ('tondela', 'Tondela', null, 'Viseu', '{"tondela"}', false),
  ('vila_nova_de_paiva', 'Vila Nova de Paiva', null, 'Viseu', '{"vila nova de paiva"}', false),
  ('viseu', 'Viseu', null, 'Viseu', '{"viseu"}', false),
  ('vouzela', 'Vouzela', null, 'Viseu', '{"vouzela"}', false),
  ('calheta', 'Calheta', null, 'Madeira', '{"calheta"}', true),
  ('camara_de_lobos', 'Câmara de Lobos', null, 'Madeira', '{"camara de lobos"}', false),
  ('funchal', 'Funchal', null, 'Madeira', '{"funchal"}', false),
  ('machico', 'Machico', null, 'Madeira', '{"machico"}', false),
  ('ponta_do_sol', 'Ponta do Sol', null, 'Madeira', '{"ponta do sol"}', false),
  ('porto_moniz', 'Porto Moniz', null, 'Madeira', '{"porto moniz"}', false),
  ('porto_santo', 'Porto Santo', null, 'Madeira', '{"porto santo"}', true),
  ('ribeira_brava', 'Ribeira Brava', null, 'Madeira', '{"ribeira brava"}', false),
  ('santa_cruz', 'Santa Cruz', null, 'Madeira', '{"santa cruz"}', true),
  ('santana', 'Santana', null, 'Madeira', '{"santana"}', true),
  ('sao_vicente', 'São Vicente', null, 'Madeira', '{"sao vicente"}', true),
  ('angra_do_heroismo', 'Angra do Heroísmo', null, 'Açores', '{"angra do heroismo"}', false),
  ('praia_da_vitoria', 'Praia da Vitória', null, 'Açores', '{"praia da vitoria"}', false),
  ('ponta_delgada', 'Ponta Delgada', null, 'Açores', '{"ponta delgada"}', false),
  ('ribeira_grande', 'Ribeira Grande', null, 'Açores', '{"ribeira grande"}', false),
  ('vila_franca_do_campo', 'Vila Franca do Campo', null, 'Açores', '{"vila franca do campo"}', false),
  ('horta', 'Horta', null, 'Açores', '{"horta"}', true);
insert into public.match_vizinhas (a, b) values
  ('albufeira', 'loule'),
  ('albufeira', 'silves'),
  ('alcochete', 'benavente'),
  ('alcochete', 'montijo'),
  ('alenquer', 'torres_vedras'),
  ('alenquer', 'vila_franca_de_xira'),
  ('almada', 'lisboa'),
  ('almada', 'seixal'),
  ('amadora', 'lisboa'),
  ('amadora', 'odivelas'),
  ('amadora', 'oeiras'),
  ('amadora', 'sintra'),
  ('arruda_dos_vinhos', 'loures'),
  ('arruda_dos_vinhos', 'vila_franca_de_xira'),
  ('azambuja', 'vila_franca_de_xira'),
  ('barcelos', 'braga'),
  ('barreiro', 'moita'),
  ('barreiro', 'palmela'),
  ('barreiro', 'seixal'),
  ('barreiro', 'sesimbra'),
  ('barreiro', 'setubal'),
  ('benavente', 'alcochete'),
  ('benavente', 'vila_franca_de_xira'),
  ('braga', 'barcelos'),
  ('braga', 'guimaraes'),
  ('braga', 'vila_nova_de_famalicao'),
  ('braga', 'vila_verde'),
  ('cadaval', 'torres_vedras'),
  ('cascais', 'oeiras'),
  ('cascais', 'sintra'),
  ('castelo_de_paiva', 'penafiel'),
  ('espinho', 'vila_nova_de_gaia'),
  ('faro', 'loule'),
  ('faro', 'olhao'),
  ('gondomar', 'maia'),
  ('gondomar', 'paredes'),
  ('gondomar', 'penafiel'),
  ('gondomar', 'porto'),
  ('gondomar', 'valongo'),
  ('gondomar', 'vila_nova_de_gaia'),
  ('guimaraes', 'braga'),
  ('lagoa', 'portimao'),
  ('lagoa', 'silves'),
  ('lagos', 'portimao'),
  ('lisboa', 'almada'),
  ('lisboa', 'amadora'),
  ('lisboa', 'loures'),
  ('lisboa', 'odivelas'),
  ('lisboa', 'oeiras'),
  ('loule', 'albufeira'),
  ('loule', 'faro'),
  ('loule', 'silves'),
  ('loures', 'arruda_dos_vinhos'),
  ('loures', 'lisboa'),
  ('loures', 'mafra'),
  ('loures', 'odivelas'),
  ('loures', 'sintra'),
  ('loures', 'vila_franca_de_xira'),
  ('lourinha', 'torres_vedras'),
  ('lousada', 'paredes'),
  ('lousada', 'penafiel'),
  ('mafra', 'loures'),
  ('mafra', 'sintra'),
  ('mafra', 'sobral_de_monte_agraco'),
  ('mafra', 'torres_vedras'),
  ('maia', 'gondomar'),
  ('maia', 'matosinhos'),
  ('maia', 'porto'),
  ('maia', 'santo_tirso'),
  ('maia', 'trofa'),
  ('maia', 'valongo'),
  ('maia', 'vila_do_conde'),
  ('marco_de_canaveses', 'penafiel'),
  ('matosinhos', 'maia'),
  ('matosinhos', 'porto'),
  ('matosinhos', 'vila_do_conde'),
  ('moita', 'barreiro'),
  ('moita', 'montijo'),
  ('moita', 'palmela'),
  ('montijo', 'alcochete'),
  ('montijo', 'moita'),
  ('montijo', 'palmela'),
  ('odivelas', 'amadora'),
  ('odivelas', 'lisboa'),
  ('odivelas', 'loures'),
  ('odivelas', 'sintra'),
  ('oeiras', 'amadora'),
  ('oeiras', 'cascais'),
  ('oeiras', 'lisboa'),
  ('oeiras', 'sintra'),
  ('olhao', 'faro'),
  ('pacos_de_ferreira', 'paredes'),
  ('palmela', 'barreiro'),
  ('palmela', 'moita'),
  ('palmela', 'montijo'),
  ('palmela', 'setubal'),
  ('paredes', 'gondomar'),
  ('paredes', 'lousada'),
  ('paredes', 'pacos_de_ferreira'),
  ('paredes', 'penafiel'),
  ('paredes', 'valongo'),
  ('penafiel', 'castelo_de_paiva'),
  ('penafiel', 'gondomar'),
  ('penafiel', 'lousada'),
  ('penafiel', 'marco_de_canaveses'),
  ('penafiel', 'paredes'),
  ('portimao', 'lagoa'),
  ('portimao', 'lagos'),
  ('portimao', 'silves'),
  ('porto', 'gondomar'),
  ('porto', 'maia'),
  ('porto', 'matosinhos'),
  ('porto', 'vila_nova_de_gaia'),
  ('santa_maria_da_feira', 'vila_nova_de_gaia'),
  ('santo_tirso', 'maia'),
  ('santo_tirso', 'valongo'),
  ('seixal', 'almada'),
  ('seixal', 'barreiro'),
  ('seixal', 'sesimbra'),
  ('sesimbra', 'barreiro'),
  ('sesimbra', 'seixal'),
  ('sesimbra', 'setubal'),
  ('setubal', 'barreiro'),
  ('setubal', 'palmela'),
  ('setubal', 'sesimbra'),
  ('silves', 'albufeira'),
  ('silves', 'lagoa'),
  ('silves', 'loule'),
  ('silves', 'portimao'),
  ('sintra', 'amadora'),
  ('sintra', 'cascais'),
  ('sintra', 'loures'),
  ('sintra', 'mafra'),
  ('sintra', 'odivelas'),
  ('sintra', 'oeiras'),
  ('sobral_de_monte_agraco', 'mafra'),
  ('sobral_de_monte_agraco', 'torres_vedras'),
  ('torres_vedras', 'alenquer'),
  ('torres_vedras', 'cadaval'),
  ('torres_vedras', 'lourinha'),
  ('torres_vedras', 'mafra'),
  ('torres_vedras', 'sobral_de_monte_agraco'),
  ('trofa', 'maia'),
  ('valongo', 'gondomar'),
  ('valongo', 'maia'),
  ('valongo', 'paredes'),
  ('valongo', 'santo_tirso'),
  ('vila_do_conde', 'maia'),
  ('vila_do_conde', 'matosinhos'),
  ('vila_franca_de_xira', 'alenquer'),
  ('vila_franca_de_xira', 'arruda_dos_vinhos'),
  ('vila_franca_de_xira', 'azambuja'),
  ('vila_franca_de_xira', 'benavente'),
  ('vila_franca_de_xira', 'loures'),
  ('vila_nova_de_famalicao', 'braga'),
  ('vila_nova_de_gaia', 'espinho'),
  ('vila_nova_de_gaia', 'gondomar'),
  ('vila_nova_de_gaia', 'porto'),
  ('vila_nova_de_gaia', 'santa_maria_da_feira'),
  ('vila_verde', 'braga');

-- ============================================================ TABELAS
create table public.match_config (
  id boolean primary key default true check (id),
  rede_ligada boolean not null default false,
  limite_diario integer not null default 5 check (limite_diario between 1 and 50),
  horas_resposta integer not null default 72 check (horas_resposta between 24 and 336),
  dias_seguimento integer not null default 7 check (dias_seguimento between 1 and 60)
);
insert into public.match_config default values;

create table public.match_clientes (
  client_id uuid primary key references public.clients (id) on delete cascade,
  ativo boolean not null default true,
  tipo text not null default 'consultor' check (tipo in ('consultor', 'investidor')),
  rede boolean not null default false,
  rede_aceite_em timestamptz,
  resumo_em timestamptz,
  forte_em timestamptz
);

-- Contacto que o outro consultor vê depois do match (os perfis não têm telefone).
create table public.match_contactos (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  telefone text not null check (length(regexp_replace(telefone, '\D', '', 'g')) between 9 and 15),
  atualizado_em timestamptz not null default now()
);

create table public.match_perfis (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  lead_id uuid references public.leads (id) on delete cascade,
  lado text not null check (lado in ('oferta', 'procura')),
  origem text not null check (origem in ('lead', 'carteira', 'investidor')),
  negocio text not null default 'venda' check (negocio in ('venda', 'arrendamento')),
  zonas text[] not null default '{}',
  zonas_texto text,
  tipo text check (tipo in ('apartamento', 'moradia', 'terreno', 'predio', 'comercial', 'outro')),
  quartos_min smallint check (quartos_min between 0 and 20),
  quartos_max smallint check (quartos_max between 0 and 20),
  preco numeric(12, 2) check (preco > 0),
  extras text[] not null default '{}',     -- na oferta, o que tem; na procura, o que é obrigatório
  estrategia text,                         -- só no investidor
  titulo text,
  ligacao text check (ligacao is null or ligacao ~* '^https?://'),
  estado text not null default 'ativo' check (estado in ('ativo', 'pausado', 'fechado')),
  fonte text not null default 'manual' check (fonte in ('manual', 'ia')),
  criado_por uuid references public.profiles (id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  check ((origem = 'lead') = (lead_id is not null)),
  check (origem <> 'carteira' or lado = 'oferta'),
  check (origem <> 'investidor' or lado = 'procura')
);
create unique index match_perfis_lead_uk on public.match_perfis (lead_id, lado) where lead_id is not null;
create unique index match_perfis_ligacao_uk on public.match_perfis (client_id, ligacao) where ligacao is not null;
create index match_perfis_client_idx on public.match_perfis (client_id);
create index match_perfis_ativos_idx on public.match_perfis (lado, negocio) where estado = 'ativo';

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  oferta_id uuid not null references public.match_perfis (id) on delete cascade,
  procura_id uuid not null references public.match_perfis (id) on delete cascade,
  client_oferta uuid not null references public.clients (id) on delete cascade,
  client_procura uuid not null references public.clients (id) on delete cascade,
  ambito text not null check (ambito in ('base', 'rede')),
  direto boolean not null default false,   -- o comprador é um cliente investidor: não há outro consultor
  pontos smallint not null,
  forca text not null check (forca in ('forte', 'provavel', 'explorar')),
  razoes jsonb not null default '[]'::jsonb,
  estado text not null default 'sugerido'
    check (estado in ('sugerido', 'aceite', 'passado', 'expirado', 'retirado', 'repetida')),
  sim_oferta_em timestamptz, sim_oferta_por uuid references public.profiles (id) on delete set null,
  sim_procura_em timestamptz, sim_procura_por uuid references public.profiles (id) on delete set null,
  expira_em timestamptz,
  lembrete_em timestamptz,
  passado_por_client uuid,
  motivo text,
  aceite_em timestamptz,
  contacto_em timestamptz,
  seguimento_em timestamptz,
  visita boolean, visita_em timestamptz,
  negocio boolean, negocio_em timestamptz, negocio_valor numeric(12, 2),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (oferta_id, procura_id)
);
create index matches_procura_idx on public.matches (procura_id);
create index matches_client_oferta_idx on public.matches (client_oferta, estado);
create index matches_client_procura_idx on public.matches (client_procura, estado);

-- Registo de cada passo, sem dados pessoais: fica mesmo que a lead seja apagada, para a medição não perder o passado.
create table public.match_eventos (
  id bigint generated always as identity primary key,
  match_id uuid references public.matches (id) on delete set null,
  passo text not null check (passo in ('sugerido', 'visto', 'sim', 'passou', 'aceite', 'expirado', 'contacto', 'visita', 'sem_visita', 'negocio', 'sem_negocio')),
  client_id uuid references public.clients (id) on delete set null,
  user_id uuid references public.profiles (id) on delete set null,
  ambito text, direto boolean, forca text,
  detalhe text,
  criado_em timestamptz not null default now()
);
create index match_eventos_match_idx on public.match_eventos (match_id, passo);
create index match_eventos_passo_idx on public.match_eventos (passo, criado_em);

create table public.match_mensagens (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches (id) on delete cascade,
  autor uuid references public.profiles (id) on delete set null,
  client_id uuid not null references public.clients (id) on delete cascade,
  texto text not null check (length(btrim(texto)) between 1 and 4000),
  criado_em timestamptz not null default now()
);
create index match_mensagens_idx on public.match_mensagens (match_id, criado_em);
create table public.match_leituras (
  match_id uuid not null references public.matches (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  lido_em timestamptz not null default now(),
  primary key (match_id, user_id)
);

-- Avisos por email. Só para quem não tem as notificações ligadas em nenhum dispositivo.
create table public.match_avisos (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  match_id uuid references public.matches (id) on delete cascade,
  tipo text not null check (tipo in ('novos', 'forte', 'aceite', 'lembrete', 'seguimento', 'mensagem')),
  titulo text not null, texto text not null, url text,
  estado text not null default 'pendente' check (estado in ('pendente', 'enviado', 'erro')),
  tentativas integer not null default 0,
  proxima timestamptz not null default now(),
  erro text,
  criado_em timestamptz not null default now()
);
create index match_avisos_pendente_idx on public.match_avisos (proxima) where estado = 'pendente';

alter table public.match_config enable row level security;
alter table public.match_clientes enable row level security;
alter table public.match_contactos enable row level security;
alter table public.match_perfis enable row level security;
alter table public.matches enable row level security;
alter table public.match_eventos enable row level security;
alter table public.match_mensagens enable row level security;
alter table public.match_leituras enable row level security;
alter table public.match_avisos enable row level security;
-- Sem políticas de propósito: só as funções abaixo leem e escrevem.
revoke all on public.match_config, public.match_clientes, public.match_contactos, public.match_perfis, public.matches,
  public.match_eventos, public.match_mensagens, public.match_leituras, public.match_avisos from anon, authenticated;

-- ============================================================ ZONAS: DO TEXTO À LISTA
create function private.match_limpo(p text) returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(translate(lower(coalesce(p, '')),
    'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'), '[^a-z0-9]+', ' ', 'g'));
$$;

-- "Ramada ou Odivelas" devolve as zonas reconhecidas. Se a localidade foi dita junto com o seu concelho
-- ("Ramada, Odivelas"), fica só a localidade, que é mais certa.
create function private.match_zonas_de(p_texto text) returns text[]
language sql stable set search_path = 'public' as $$
  with partes as (
    select private.match_limpo(x) t from regexp_split_to_table(coalesce(p_texto, ''), '[,;/\n()]|\s+(?:e|ou)\s+') x),
  tudo as (select ' ' || private.match_limpo(p_texto) || ' ' t),
  achadas as (
    select distinct z.id, n.nome from public.match_zonas z cross join lateral unnest(z.nomes) n(nome)
     where exists (select 1 from partes where t = n.nome)
        or (not (z.so_exato and n.nome = z.nomes[1]) and (select t from tudo) like '% ' || n.nome || ' %')),
  -- "Santo António dos Cavaleiros" não é também "Santo António"; "Oliveira do Douro" não é "Oliveira"
  limpas as (
    select distinct a.id from achadas a
     where not exists (select 1 from achadas b where b.nome <> a.nome and ' ' || b.nome || ' ' like '% ' || a.nome || ' %'
                          and not exists (select 1 from partes where t = a.nome)))
  select coalesce(array_agg(l.id order by l.id), '{}') from limpas l
   where not (position('/' in l.id) = 0 and exists (
     select 1 from limpas f where f.id like l.id || '/%'));
$$;

create function private.match_nome_zonas(p text[]) returns text language sql stable set search_path = 'public' as $$
  select string_agg(z.nome || coalesce(', ' || z.concelho, ''), ' · ' order by z.nome) from public.match_zonas z where z.id = any (p);
$$;

-- 1 mesma zona · 0.7 o imóvel só tem o concelho · 0.5 mesmo concelho · 0.3 concelho vizinho · 0 longe
create function private.match_zona_pontos(p_oferta text[], p_procura text[]) returns numeric
language sql stable set search_path = 'public' as $$
  select coalesce(max(case
      when o = d or split_part(o, '/', 1) = d then 1
      when split_part(d, '/', 1) = o then 0.7
      when split_part(o, '/', 1) = split_part(d, '/', 1) then 0.5
      when exists (select 1 from public.match_vizinhas v where v.a = split_part(o, '/', 1) and v.b = split_part(d, '/', 1)) then 0.3
      else 0 end), 0)
    from unnest(p_oferta) o cross join unnest(p_procura) d;
$$;

create function private.match_euros(p numeric) returns text language sql immutable set search_path = '' as $$
  select replace(to_char(p, 'FM999,999,999,990'), ',', ' ') || ' €';
$$;

create function private.match_tipologia(p public.match_perfis) returns text language sql immutable set search_path = '' as $$
  select case when p.quartos_min is null and p.quartos_max is null then null
    when p.lado = 'oferta' then 'T' || coalesce(p.quartos_min, p.quartos_max)
    when p.quartos_min is null then 'até T' || p.quartos_max
    when p.quartos_max is null then 'T' || p.quartos_min || ' ou maior'
    when p.quartos_min = p.quartos_max then 'T' || p.quartos_min
    else 'T' || p.quartos_min || ' a T' || p.quartos_max end;
$$;

-- ============================================================ MOTOR
-- Uma lead conta enquanto está qualificada (ou numa etapa do cliente a seguir), sem pedido para não ser contactada.
create view private.match_ativos with (security_invoker = true) as
  select p.*, mc.tipo cliente_tipo, mc.rede cliente_rede, l.phone_norm
    from public.match_perfis p
    join public.match_clientes mc on mc.client_id = p.client_id and mc.ativo
    join public.clients c on c.id = p.client_id and c.leads_enabled and c.leads_status = 'ativo' and c.service_type = 'imobiliario'
    left join public.leads l on l.id = p.lead_id
    left join public.lead_stages s on s.id = l.stage_id
   where p.estado = 'ativo' and cardinality(p.zonas) > 0
     and (p.lead_id is null or (not l.anonymized and not l.do_not_contact and s.position >= 50 and coalesce(s.key, '') <> 'desq'));

create function private.match_candidatos(p_perfil uuid default null)
returns table (oferta_id uuid, procura_id uuid, client_oferta uuid, client_procura uuid, ambito text, direto boolean,
               pontos smallint, forca text, razoes jsonb, repetida boolean)
language sql stable security definer set search_path = 'public' as $$
  with pares as (
    select o.id oid, d.id did, o.client_id oc, d.client_id dc,
           case when o.client_id = d.client_id then 'base' else 'rede' end amb,
           d.cliente_tipo = 'investidor' dir,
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
       and (o.client_id = d.client_id or (o.cliente_rede and d.cliente_rede))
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

-- Atualiza os matches de um perfil (ou todos). O que já foi respondido nunca volta atrás.
create function private.match_recalcular(p_perfil uuid default null) returns integer
language plpgsql security definer set search_path = 'public' as $$
declare v_novos integer;
begin
  -- Uma atualização de cada vez, para duas gravações ao mesmo tempo não se atrapalharem.
  perform pg_advisory_xact_lock(hashtext('opera_match'));
  drop table if exists pg_temp._cand;
  create temp table _cand on commit drop as select * from private.match_candidatos(p_perfil);

  update public.matches m
     set pontos = c.pontos, forca = c.forca, razoes = c.razoes, direto = c.direto,
         estado = case when c.repetida then 'repetida' else 'sugerido' end, atualizado_em = now()
    from _cand c
   where m.oferta_id = c.oferta_id and m.procura_id = c.procura_id and m.estado in ('sugerido', 'repetida', 'retirado')
     and (m.pontos, m.forca, m.razoes, m.estado) is distinct from (c.pontos, c.forca, c.razoes, case when c.repetida then 'repetida' else 'sugerido' end);

  -- Deixou de fazer sentido (mudou a zona, a casa saiu, a lead foi desqualificada).
  update public.matches m set estado = 'retirado', expira_em = null, atualizado_em = now()
   where m.estado in ('sugerido', 'repetida') and (p_perfil is null or p_perfil in (m.oferta_id, m.procura_id))
     and not exists (select 1 from _cand c where c.oferta_id = m.oferta_id and c.procura_id = m.procura_id);

  with novos as (
    insert into public.matches (oferta_id, procura_id, client_oferta, client_procura, ambito, direto, pontos, forca, razoes, estado)
    select c.oferta_id, c.procura_id, c.client_oferta, c.client_procura, c.ambito, c.direto, c.pontos, c.forca, c.razoes,
           case when c.repetida then 'repetida' else 'sugerido' end
      from _cand c
    on conflict (oferta_id, procura_id) do nothing
    returning *),
  reg as (
    insert into public.match_eventos (match_id, passo, ambito, direto, forca)
    select id, 'sugerido', ambito, direto, forca from novos where estado = 'sugerido' returning 1)
  select count(*) into v_novos from reg;
  drop table _cand;
  return v_novos;
end;
$$;

-- ============================================================ QUEM PODE O QUÊ
-- Cliente de quem pede. A OPERA indica o cliente; o cliente só chega ao seu.
create function private.match_cliente(p_client uuid) returns uuid
language plpgsql stable security definer set search_path = 'public' as $$
declare v uuid;
begin
  if private.leads_is_opera() then
    if p_client is null or not private.leads_client_active(p_client) then raise exception 'Escolhe um cliente ativo.'; end if;
    return p_client;
  end if;
  v := private.leads_my_client_id();
  if v is null or (p_client is not null and p_client <> v) then raise exception 'Sem acesso a estes matches.'; end if;
  return v;
end;
$$;

create function private.match_rede_visivel(p_client uuid) returns boolean
language sql stable security definer set search_path = 'public' as $$
  select coalesce((select g.rede_ligada and mc.rede and mc.ativo from public.match_config g, public.match_clientes mc where mc.client_id = p_client), false);
$$;

create function private.match_telefone(p_user uuid, p_client uuid) returns text
language sql stable security definer set search_path = 'public' as $$
  select coalesce((select telefone from public.match_contactos where user_id = p_user),
                  (select nullif(btrim(phone), '') from public.clients where id = p_client));
$$;

-- ============================================================ CARTÕES
-- Sem nome, telefone, título, ligação nem dono: é só isto que sai para outro cliente.
create function private.match_cartao(p public.match_perfis) returns jsonb
language sql stable security definer set search_path = 'public' as $$
  select jsonb_build_object('lado', p.lado, 'origem', case when p.origem = 'investidor' then 'investidor' else 'consultor' end,
    'negocio', p.negocio, 'tipo', p.tipo, 'tipologia', private.match_tipologia(p), 'zona', private.match_nome_zonas(p.zonas),
    'preco', case when p.preco is null then null when p.preco < 10000 then round(p.preco / 50) * 50 else round(p.preco / 5000) * 5000 end,
    'extras', to_jsonb(p.extras), 'estrategia', case when p.origem = 'investidor' then p.estrategia end);
$$;

-- O mesmo cartão com os dados da própria lead ou do próprio imóvel: só para o dono.
create function private.match_cartao_dono(p public.match_perfis) returns jsonb
language sql stable security definer set search_path = 'public' as $$
  select private.match_cartao(p) || jsonb_build_object('preco', p.preco, 'lead_id', p.lead_id, 'titulo', p.titulo, 'ligacao', p.ligacao,
    'nome', coalesce((select name from public.leads where id = p.lead_id), p.titulo,
                     case p.origem when 'investidor' then 'O que procuram' else 'Imóvel em carteira' end),
    'troca', p.lead_id is not null and exists (select 1 from public.match_perfis x where x.lead_id = p.lead_id and x.lado <> p.lado and x.estado = 'ativo'));
$$;

create function private.match_json(m public.matches, p_client uuid) returns jsonb
language sql stable security definer set search_path = 'public' as $$
  with x as (
    select o, d, (m.client_oferta = p_client) sou_oferta, (m.ambito = 'base') base,
           case when m.client_oferta = p_client then m.client_procura else m.client_oferta end outro,
           case when m.client_oferta = p_client then m.sim_procura_por else m.sim_oferta_por end outro_user
      from public.match_perfis o, public.match_perfis d where o.id = m.oferta_id and d.id = m.procura_id)
  select jsonb_build_object('id', m.id, 'ambito', m.ambito, 'direto', m.direto, 'pontos', m.pontos, 'forca', m.forca, 'razoes', m.razoes,
    'estado', m.estado, 'criado_em', m.criado_em, 'expira_em', m.expira_em, 'aceite_em', m.aceite_em,
    'eu_disse_sim', case when m.ambito = 'base' then m.aceite_em is not null when sou_oferta then m.sim_oferta_em is not null else m.sim_procura_em is not null end,
    'contacto_em', m.contacto_em, 'visita', m.visita, 'negocio', m.negocio, 'negocio_valor', m.negocio_valor,
    'meu_lado', case when base then null when sou_oferta then 'oferta' else 'procura' end,
    'visto', exists (select 1 from public.match_eventos e where e.match_id = m.id and e.passo = 'visto' and e.client_id = p_client),
    'oferta', case when base or sou_oferta then private.match_cartao_dono(o) else private.match_cartao(o) end,
    'procura', case when base or not sou_oferta then private.match_cartao_dono(d) else private.match_cartao(d) end,
    -- O contacto do outro consultor só existe na resposta depois dos dois sins.
    'consultor', case when not base and m.estado = 'aceite' then (
      select jsonb_build_object('cliente', c.name, 'cor', c.color, 'nome', coalesce(nullif(pr.full_name, ''), c.contact, c.name),
               'telefone', private.match_telefone(outro_user, c.id), 'email', coalesce(pr.email, c.email))
        from public.clients c left join public.profiles pr on pr.id = outro_user where c.id = outro) end,
    'por_ler', case when m.estado = 'aceite' then (select count(*) from public.match_mensagens t where t.match_id = m.id and t.client_id <> p_client
      and t.criado_em > coalesce((select lido_em from public.match_leituras r where r.match_id = m.id and r.user_id = auth.uid()), '-infinity')) else 0 end)
    from x;
$$;

-- ============================================================ LISTAS
create function public.match_estado(p_client uuid default null) returns jsonb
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
    'limite', g.limite_diario, 'horas', g.horas_resposta,
    'telefone', private.match_telefone(auth.uid(), v),
    'respondidos_hoje', (select count(*) from public.match_eventos e where e.client_id = v and e.ambito = 'rede' and e.passo in ('sim', 'passou')
                          and (e.criado_em at time zone 'Europe/Lisbon')::date = (now() at time zone 'Europe/Lisbon')::date),
    'novos', (select count(*) from public.matches m where m.estado = 'sugerido' and v in (m.client_oferta, m.client_procura)
                and (m.ambito = 'base' or v_rede) and (m.ambito = 'base' or (case when m.client_oferta = v then m.sim_oferta_em else m.sim_procura_em end) is null)
                and not exists (select 1 from public.match_eventos e where e.match_id = m.id and e.passo = 'visto' and e.client_id = v)),
    'por_ler', (select count(*) from public.match_mensagens t join public.matches m on m.id = t.match_id
                 where m.estado = 'aceite' and v in (m.client_oferta, m.client_procura) and t.client_id <> v
                   and t.criado_em > coalesce((select lido_em from public.match_leituras r where r.match_id = m.id and r.user_id = auth.uid()), '-infinity')));
end;
$$;

-- p_vista: base (por responder), rede (cartões de hoje), espera (já disse sim), aceites.
create function public.match_lista(p_vista text, p_client uuid default null, p_lead uuid default null) returns jsonb
language plpgsql stable security definer set search_path = 'public' as $$
declare v uuid; v_limite integer := 200;
begin
  v := private.match_cliente(p_client);
  if not exists (select 1 from public.match_clientes where client_id = v and ativo) then return '[]'::jsonb; end if;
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

create function public.match_ver(p_match uuid, p_client uuid default null) returns jsonb
language plpgsql security definer set search_path = 'public' as $$
declare v uuid; m public.matches;
begin
  v := private.match_cliente(p_client);
  select * into m from public.matches where id = p_match;
  if m.id is null or v not in (m.client_oferta, m.client_procura) or m.estado = 'repetida'
     or (m.ambito = 'rede' and m.estado <> 'aceite' and not private.match_rede_visivel(v)) then raise exception 'Este match já não está disponível.'; end if;
  if not private.leads_is_opera() and not exists (select 1 from public.match_eventos e where e.match_id = m.id and e.passo = 'visto' and e.client_id = v) then
    insert into public.match_eventos (match_id, passo, client_id, user_id, ambito, direto, forca) values (m.id, 'visto', v, auth.uid(), m.ambito, m.direto, m.forca);
  end if;
  return private.match_json(m, v);
end;
$$;

-- ============================================================ AVISOS
create function private.match_avisar(p_client uuid, p_lado text, p_tipo text, p_match uuid, p_titulo text, p_texto text) returns void
language plpgsql security definer set search_path = 'public' as $$
declare v_users uuid[]; v_url text; v_n integer;
begin
  if p_lado = 'opera' then
    select array_agg(distinct id) into v_users from (
      select r.id from private.leads_message_readers(p_client, 'opera') r
      union select p.id from public.profiles p where p.leads_role = 'admin' and p.leads_status = 'ativo') q;
  else
    select array_agg(r.id) into v_users from private.leads_message_readers(p_client, 'cliente') r;
  end if;
  v_url := private.leads_app_link(case when p_match is null then 'matches=1' else 'match=' || p_match || case when p_lado = 'opera' then '&cliente=' || p_client else '' end end);
  perform private.leads_push(v_users, p_titulo, p_texto, v_url, 'match-' || coalesce(p_match::text, p_client::text));
  insert into public.match_avisos (user_id, match_id, tipo, titulo, texto, url)
  select u, p_match, p_tipo, p_titulo, p_texto, v_url from unnest(v_users) u
   where u is distinct from auth.uid() and not exists (select 1 from public.push_subscriptions s where s.user_id = u)
     and not (p_tipo = 'mensagem' and exists (select 1 from public.match_avisos a where a.user_id = u and a.match_id = p_match
                                                and a.tipo = 'mensagem' and a.criado_em > now() - interval '1 hour'));
  get diagnostics v_n = row_count;
  if v_n > 0 then perform private.leads_notify_kick(); end if;
end;
$$;

-- Match forte acabado de nascer: avisa na hora, no máximo uma vez em cada 3 horas por cliente. O resto vai no resumo da manhã.
create function private.match_avisar_fortes(p_perfil uuid) returns void
language plpgsql security definer set search_path = 'public' as $$
declare r record;
begin
  for r in
    select distinct on (c.client_id) c.client_id, m.id, m.ambito, m.direto
      from public.matches m cross join lateral (values (m.client_oferta), (m.client_procura)) x(cid)
      join public.match_clientes c on c.client_id = x.cid and c.ativo
     where p_perfil in (m.oferta_id, m.procura_id) and m.forca = 'forte' and m.estado = 'sugerido' and m.criado_em = now()
       and (m.ambito = 'base' or private.match_rede_visivel(c.client_id))
       and coalesce(c.forte_em, '-infinity') < now() - interval '3 hours'
     order by c.client_id, m.pontos desc
  loop
    update public.match_clientes set forte_em = now() where client_id = r.client_id;
    perform private.match_avisar(r.client_id, 'cliente', 'forte', r.id, 'Match forte',
      case when r.direto then 'Um comprador direto e uma casa que encaixam. Toque para ver.'
           when r.ambito = 'base' then 'Há um match forte entre duas leads vossas. Toque para ver.'
           else 'Há um match forte na Rede OPERA. Toque para ver.' end);
  end loop;
end;
$$;

-- ============================================================ RESPONDER
create function public.match_telefone_guardar(p_telefone text) returns text
language plpgsql security definer set search_path = 'public' as $$
declare v text := btrim(p_telefone);
begin
  if private.leads_my_client_id() is null then raise exception 'Só para utilizadores de um cliente.'; end if;
  if length(regexp_replace(coalesce(v, ''), '\D', '', 'g')) not between 9 and 15 then raise exception 'Escreve um telemóvel válido.'; end if;
  insert into public.match_contactos (user_id, telefone) values (auth.uid(), v)
  on conflict (user_id) do update set telefone = excluded.telefone, atualizado_em = now();
  return v;
end;
$$;

create function public.match_responder(p_match uuid, p_sim boolean, p_motivo text default null) returns jsonb
language plpgsql security definer set search_path = 'public' as $$
declare v uuid := private.leads_my_client_id(); m public.matches; v_oferta boolean; v_ja boolean; g public.match_config; v_hoje integer;
begin
  -- Só o cliente responde: a OPERA vê e mede, não aceita por ele.
  if v is null then raise exception 'Só o cliente pode responder a um match.'; end if;
  select * into g from public.match_config;
  -- Um pedido de cada vez por cliente: o limite do dia conta mesmo com dois toques seguidos.
  perform 1 from public.match_clientes where client_id = v and ativo for update;
  if not found then raise exception 'Os matches não estão ligados para este cliente.'; end if;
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

-- Depois do match: contacto feito, visita e negócio. É isto que alimenta a medição.
create function public.match_marcar(p_match uuid, p_passo text, p_valor numeric default null) returns jsonb
language plpgsql security definer set search_path = 'public' as $$
declare v uuid := private.leads_my_client_id(); m public.matches;
begin
  if v is null then raise exception 'Só o cliente pode atualizar um match.'; end if;
  select * into m from public.matches where id = p_match for update;
  if m.id is null or v not in (m.client_oferta, m.client_procura) or m.estado <> 'aceite' then raise exception 'Este match não está aceite.'; end if;
  if p_passo = 'contacto' then update public.matches set contacto_em = coalesce(contacto_em, now()) where id = m.id;
  elsif p_passo in ('visita', 'sem_visita') then
    update public.matches set visita = p_passo = 'visita', visita_em = now(), contacto_em = coalesce(contacto_em, now()) where id = m.id;
  elsif p_passo in ('negocio', 'sem_negocio') then
    if p_valor is not null and p_valor <= 0 then raise exception 'O valor tem de ser maior do que zero.'; end if;
    update public.matches set negocio = p_passo = 'negocio', negocio_em = now(), negocio_valor = case when p_passo = 'negocio' then p_valor end,
           visita = case when p_passo = 'negocio' then true else visita end, contacto_em = coalesce(contacto_em, now()) where id = m.id;
    if p_passo = 'negocio' then
      update public.match_perfis set estado = 'fechado', atualizado_em = now() where id in (m.oferta_id, m.procura_id);
    end if;
  else raise exception 'Passo desconhecido.'; end if;
  if not (p_passo = 'contacto' and m.contacto_em is not null) then
    insert into public.match_eventos (match_id, passo, client_id, user_id, ambito, direto, forca) values (m.id, p_passo, v, auth.uid(), m.ambito, m.direto, m.forca);
  end if;
  select * into m from public.matches where id = p_match;
  return private.match_json(m, v);
end;
$$;

-- ============================================================ CONVERSA DO MATCH
create function public.match_mensagens_ver(p_match uuid, p_client uuid default null) returns jsonb
language plpgsql security definer set search_path = 'public' as $$
declare v uuid; m public.matches;
begin
  v := private.match_cliente(p_client);
  select * into m from public.matches where id = p_match;
  if m.id is null or v not in (m.client_oferta, m.client_procura) or m.estado <> 'aceite' or m.ambito <> 'rede' then raise exception 'Esta conversa não existe.'; end if;
  insert into public.match_leituras (match_id, user_id) values (m.id, auth.uid()) on conflict (match_id, user_id) do update set lido_em = now();
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'minha', t.client_id = v, 'autor', coalesce(nullif(p.full_name, ''), c.name), 'cliente', c.name,
      'texto', t.texto, 'criado_em', t.criado_em) order by t.criado_em)
    from (select * from public.match_mensagens where match_id = m.id order by criado_em desc limit 300) t
    join public.clients c on c.id = t.client_id left join public.profiles p on p.id = t.autor), '[]'::jsonb);
end;
$$;

create function public.match_mensagem_enviar(p_match uuid, p_texto text) returns uuid
language plpgsql security definer set search_path = 'public' as $$
declare v uuid := private.leads_my_client_id(); m public.matches; v_id uuid;
begin
  if v is null then raise exception 'Só os consultores escrevem nesta conversa.'; end if;
  select * into m from public.matches where id = p_match;
  if m.id is null or v not in (m.client_oferta, m.client_procura) or m.estado <> 'aceite' or m.ambito <> 'rede' then raise exception 'Esta conversa não existe.'; end if;
  insert into public.match_mensagens (match_id, autor, client_id, texto) values (m.id, auth.uid(), v, btrim(p_texto)) returning id into v_id;
  if m.contacto_em is null then perform public.match_marcar(m.id, 'contacto'); end if;
  perform private.match_avisar(case when m.client_oferta = v then m.client_procura else m.client_oferta end, 'cliente', 'mensagem', m.id,
    'Mensagem de ' || (select name from public.clients where id = v), left(btrim(p_texto), 200));
  return v_id;
end;
$$;

-- ============================================================ PERFIS
create function private.match_perfil_json(p public.match_perfis) returns jsonb
language sql stable security definer set search_path = 'public' as $$
  select to_jsonb(p) - 'criado_por' || jsonb_build_object('zona', private.match_nome_zonas(p.zonas), 'tipologia', private.match_tipologia(p),
    'matches', (select count(*) from public.matches m where p.id in (m.oferta_id, m.procura_id) and (m.estado = 'aceite' or (m.estado = 'sugerido' and m.ambito = 'base'))));
$$;

create function private.match_perfil_escrever(p_id uuid, p_client uuid, p_lead uuid, p_lado text, p_origem text, p jsonb, p_fonte text) returns uuid
language plpgsql security definer set search_path = 'public' as $$
declare v_id uuid := p_id; v_zonas text[] := private.match_zonas_de(p ->> 'zonas_texto'); v_min smallint := nullif(p ->> 'quartos_min', '')::smallint;
  v_max smallint := nullif(p ->> 'quartos_max', '')::smallint; v_extras text[];
begin
  if v_min > v_max then raise exception 'A tipologia mínima é maior do que a máxima.'; end if;
  if p_lado = 'oferta' then v_max := coalesce(v_min, v_max); v_min := v_max; end if;
  select coalesce(array_agg(distinct x), '{}') into v_extras from (
    select left(lower(btrim(e)), 40) x from jsonb_array_elements_text(coalesce(p -> 'extras', '[]'::jsonb)) e where btrim(e) <> '' limit 12) q;
  if v_id is null then
    insert into public.match_perfis (client_id, lead_id, lado, origem, fonte, criado_por) values (p_client, p_lead, p_lado, p_origem, p_fonte, auth.uid()) returning id into v_id;
  end if;
  update public.match_perfis set
    negocio = coalesce(nullif(p ->> 'negocio', ''), 'venda'), zonas = v_zonas, zonas_texto = nullif(left(btrim(p ->> 'zonas_texto'), 300), ''),
    tipo = nullif(p ->> 'tipo', ''), quartos_min = v_min, quartos_max = v_max, preco = nullif(p ->> 'preco', '')::numeric, extras = v_extras,
    estrategia = nullif(left(btrim(p ->> 'estrategia'), 200), ''), titulo = nullif(left(btrim(p ->> 'titulo'), 160), ''),
    ligacao = nullif(btrim(p ->> 'ligacao'), ''), estado = coalesce(nullif(p ->> 'estado', ''), 'ativo'), fonte = p_fonte, atualizado_em = now()
   where id = v_id;
  return v_id;
end;
$$;

create function private.match_perfil_mudou() returns trigger
language plpgsql security definer set search_path = 'public' as $$
begin
  -- A importação de vários imóveis de uma vez recalcula só no fim.
  if coalesce(current_setting('opera.match_lote', true), '') = 'on' then return null; end if;
  perform private.match_recalcular(new.id);
  perform private.match_avisar_fortes(new.id);
  return null;
end;
$$;
create trigger match_perfis_recalcular after update on public.match_perfis for each row
  when (new.zonas is distinct from old.zonas or new.tipo is distinct from old.tipo or new.quartos_min is distinct from old.quartos_min
     or new.quartos_max is distinct from old.quartos_max or new.preco is distinct from old.preco or new.extras is distinct from old.extras
     or new.estado is distinct from old.estado or new.negocio is distinct from old.negocio or new.client_id is distinct from old.client_id)
  execute function private.match_perfil_mudou();

-- A lead qualificou, foi desqualificada, mudou de cliente ou pediu para não ser contactada; se os dados foram apagados, os perfis e os matches também saem.
create function private.match_lead_mudou() returns trigger
language plpgsql security definer set search_path = 'public' as $$
declare v uuid;
begin
  if new.anonymized then delete from public.match_perfis where lead_id = new.id; return null; end if;
  if new.client_id is distinct from old.client_id then
    -- Os matches antigos são do cliente anterior: não podem passar para o novo.
    delete from public.matches m using public.match_perfis p where p.lead_id = new.id and p.id in (m.oferta_id, m.procura_id);
    update public.match_perfis set client_id = new.client_id where lead_id = new.id;
    return null;
  end if;
  -- Um problema nos matches nunca pode impedir a equipa de mexer numa lead: a revisão da noite volta a tentar.
  begin
    for v in select id from public.match_perfis where lead_id = new.id loop
      perform private.match_recalcular(v);
      perform private.match_avisar_fortes(v);
    end loop;
  exception when others then raise warning 'matches da lead %: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;
create trigger leads_match_mudou after update on public.leads for each row
  when (new.stage_id is distinct from old.stage_id or new.client_id is distinct from old.client_id or new.do_not_contact is distinct from old.do_not_contact
     or new.anonymized is distinct from old.anonymized or new.phone_norm is distinct from old.phone_norm)
  execute function private.match_lead_mudou();

create function public.match_perfis_lead(p_lead uuid) returns jsonb
language plpgsql stable security definer set search_path = 'public' as $$
begin
  if not private.leads_can_read(p_lead) then raise exception 'Sem acesso a esta lead.'; end if;
  return coalesce((select jsonb_object_agg(p.lado, private.match_perfil_json(p)) from public.match_perfis p where p.lead_id = p_lead), '{}'::jsonb);
end;
$$;

create function public.match_perfil_lead_guardar(p_lead uuid, p_lado text, p jsonb) returns jsonb
language plpgsql security definer set search_path = 'public' as $$
declare v_id uuid; l public.leads;
begin
  if not private.leads_can_write(p_lead) then raise exception 'Sem permissão para mudar esta lead.'; end if;
  if p_lado not in ('oferta', 'procura') then raise exception 'Lado desconhecido.'; end if;
  select * into l from public.leads where id = p_lead;
  if l.anonymized then raise exception 'Os dados desta lead foram apagados.'; end if;
  select id into v_id from public.match_perfis where lead_id = p_lead and lado = p_lado;
  v_id := private.match_perfil_escrever(v_id, l.client_id, p_lead, p_lado, 'lead', p, 'manual');
  return (select private.match_perfil_json(x) from public.match_perfis x where x.id = v_id);
end;
$$;

-- Imóveis em carteira (consultor) ou o que procuram (investidor).
create function public.match_carteira(p_client uuid default null) returns jsonb
language plpgsql stable security definer set search_path = 'public' as $$
declare v uuid := private.match_cliente(p_client);
begin
  return coalesce((select jsonb_agg(private.match_perfil_json(p) order by p.criado_em desc) from public.match_perfis p
                    where p.client_id = v and p.origem in ('carteira', 'investidor') and p.estado <> 'fechado'), '[]'::jsonb);
end;
$$;

create function public.match_carteira_guardar(p jsonb, p_id uuid default null, p_client uuid default null) returns jsonb
language plpgsql security definer set search_path = 'public' as $$
declare v uuid := private.match_cliente(p_client); v_tipo text; v_id uuid;
begin
  select tipo into v_tipo from public.match_clientes where client_id = v and ativo;
  if v_tipo is null then raise exception 'Os matches não estão ligados para este cliente.'; end if;
  if p_id is not null and not exists (select 1 from public.match_perfis where id = p_id and client_id = v and lead_id is null) then raise exception 'Este registo já não existe.'; end if;
  v_id := private.match_perfil_escrever(p_id, v, null, case v_tipo when 'investidor' then 'procura' else 'oferta' end,
                                        case v_tipo when 'investidor' then 'investidor' else 'carteira' end, p, 'manual');
  return (select private.match_perfil_json(x) from public.match_perfis x where x.id = v_id);
end;
$$;

create function public.match_carteira_importar(p_linhas jsonb, p_client uuid default null) returns jsonb
language plpgsql security definer set search_path = 'public' as $$
declare v uuid := private.match_cliente(p_client); r jsonb; n integer := 0; v_erros jsonb := '[]'::jsonb; i integer := 0; v_id uuid;
begin
  if not exists (select 1 from public.match_clientes where client_id = v and ativo and tipo = 'consultor') then raise exception 'Só para clientes consultores com os matches ligados.'; end if;
  if jsonb_typeof(p_linhas) <> 'array' or jsonb_array_length(p_linhas) > 500 then raise exception 'O ficheiro pode ter até 500 imóveis.'; end if;
  perform set_config('opera.match_lote', 'on', true);
  for r in select * from jsonb_array_elements(p_linhas) loop
    i := i + 1;
    begin
      if nullif(btrim(r ->> 'zonas_texto'), '') is null then raise exception 'Falta a zona'; end if;
      select id into v_id from public.match_perfis where client_id = v and ligacao = nullif(btrim(r ->> 'ligacao'), '') and lead_id is null;
      v_id := private.match_perfil_escrever(v_id, v, null, 'oferta', 'carteira', r, 'manual');
      if (select cardinality(zonas) from public.match_perfis where id = v_id) = 0 then
        v_erros := v_erros || jsonb_build_object('linha', i, 'erro', 'Guardado, mas não reconheci a zona: ' || (r ->> 'zonas_texto')); end if;
      n := n + 1;
    exception when others then v_erros := v_erros || jsonb_build_object('linha', i, 'erro', left(sqlerrm, 160)); end;
  end loop;
  perform set_config('opera.match_lote', '', true);
  perform private.match_recalcular(null);
  return jsonb_build_object('guardados', n, 'avisos', v_erros);
end;
$$;

create function public.match_carteira_apagar(p_id uuid, p_client uuid default null) returns void
language plpgsql security definer set search_path = 'public' as $$
declare v uuid := private.match_cliente(p_client);
begin
  delete from public.match_perfis where id = p_id and client_id = v and lead_id is null
     and not exists (select 1 from public.matches m where p_id in (m.oferta_id, m.procura_id) and m.estado = 'aceite');
  if not found then
    update public.match_perfis set estado = 'fechado', atualizado_em = now() where id = p_id and client_id = v and lead_id is null;
    if not found then raise exception 'Este registo já não existe.'; end if;
  end if;
end;
$$;

-- Leitura da chamada pela IA (função leads-cloudtalk). Nunca escreve por cima do que uma pessoa preencheu.
create function public.match_ia_guardar(p_lead uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = 'public' as $$
declare l public.leads; k text; v public.match_perfis; d jsonb; v_feitos text[] := '{}';
begin
  select * into l from public.leads where id = p_lead;
  if l.id is null or l.anonymized or not exists (select 1 from public.match_clientes c join public.clients x on x.id = c.client_id
       where c.client_id = l.client_id and c.ativo and c.tipo = 'consultor' and x.service_type = 'imobiliario') then return jsonb_build_object('status', 'ignorado'); end if;
  foreach k in array array['oferta', 'procura'] loop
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

-- Leads qualificadas ainda sem perfil: as notas antigas que a IA vai ler uma vez.
create function public.match_ia_por_ler(p_limit integer default 10) returns jsonb
language sql stable security definer set search_path = 'public' as $$
  select coalesce(jsonb_agg(q), '[]'::jsonb) from (
    select l.id, l.qualification, l.interest,
           (select string_agg(b, E'\n\n') from (select e.body b from public.lead_events e where e.lead_id = l.id and e.type = 'note' and not e.internal order by e.created_at desc limit 4) n) notas
      from public.leads l join public.lead_stages s on s.id = l.stage_id
      join public.match_clientes c on c.client_id = l.client_id and c.ativo and c.tipo = 'consultor'
      join public.clients x on x.id = c.client_id and x.leads_status = 'ativo' and x.service_type = 'imobiliario'
     where s.position >= 50 and coalesce(s.key, '') <> 'desq' and not l.anonymized and not l.do_not_contact
       and not exists (select 1 from public.match_perfis p where p.lead_id = l.id)
       and exists (select 1 from public.lead_events e where e.lead_id = l.id and e.type = 'note' and not e.internal)
     order by l.created_at desc limit least(greatest(p_limit, 1), 25)) q;
$$;

-- ============================================================ EQUIPA OPERA
-- O que falta saber para dar match, primeiro o que mais matches pode abrir.
create function public.match_em_falta(p_client uuid default null) returns jsonb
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
        join public.match_clientes mc on mc.client_id = l.client_id and mc.ativo and mc.tipo = 'consultor'
        join public.clients c on c.id = l.client_id and c.leads_enabled and c.leads_status = 'ativo' and c.service_type = 'imobiliario'
        cross join (values ('oferta', 'Proprietário'), ('procura', 'Comprador')) x(lado, objetivo)
        left join public.match_perfis p on p.lead_id = l.id and p.lado = x.lado
       where not l.anonymized and not l.do_not_contact and (p_client is null or l.client_id = p_client)
         and x.objetivo = any (private.leads_objetivo_tipos(l.qualification ->> 'Objetivo')) and coalesce(p.estado, 'ativo') = 'ativo') z
     where cardinality(z.falta) > 0 order by abre desc, cardinality(falta), created_at desc limit 200) q), '[]'::jsonb);
end;
$$;

create function private.match_ambito(p_ambito text, p_direto boolean, p_grupo text) returns boolean language sql immutable set search_path = '' as $$
  select case p_grupo when 'direto' then coalesce(p_direto, false) when 'rede' then p_ambito = 'rede' and not coalesce(p_direto, false) else p_ambito = 'base' end;
$$;

create function public.match_painel(p_de date default null, p_ate date default null) returns jsonb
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
    'repetidas', (select count(*) from public.matches where estado = 'repetida'),
    'parados', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'aceite_em', m.aceite_em, 'ambito', m.ambito, 'direto', m.direto, 'cliente_oferta', a.name, 'cliente_procura', b.name, 'cliente_id', m.client_oferta,
         'motivo', case when m.contacto_em is null then 'Sem contacto' else 'Visita por confirmar' end) order by m.aceite_em)
       from public.matches m join public.clients a on a.id = m.client_oferta join public.clients b on b.id = m.client_procura
      where m.estado = 'aceite' and m.negocio is null and ((m.contacto_em is null and m.aceite_em < now() - interval '2 days') or (m.visita is null and m.aceite_em < now() - interval '10 days'))), '[]'::jsonb),
    'clientes', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.name, 'cor', c.color, 'ativo', coalesce(mc.ativo, false), 'tipo', coalesce(mc.tipo, 'consultor'), 'rede', coalesce(mc.rede, false),
         'ofertas', (select count(*) from private.match_ativos p where p.client_id = c.id and p.lado = 'oferta'),
         'procuras', (select count(*) from private.match_ativos p where p.client_id = c.id and p.lado = 'procura'),
         'por_ver', (select count(*) from public.matches m where m.estado = 'sugerido' and c.id in (m.client_oferta, m.client_procura) and m.ambito = 'base'),
         'aceites', (select count(*) from public.matches m where m.aceite_em >= v_de and m.aceite_em < v_ate and c.id in (m.client_oferta, m.client_procura))) order by c.name)
       from public.clients c left join public.match_clientes mc on mc.client_id = c.id
      where c.leads_enabled and c.leads_status = 'ativo' and c.service_type = 'imobiliario' and not c.leads_internal), '[]'::jsonb));
end;
$$;

create function public.match_cliente_definir(p_client uuid, p_ativo boolean, p_tipo text, p_rede boolean) returns void
language plpgsql security definer set search_path = 'public' as $$
declare v_antes public.match_clientes;
begin
  if not private.leads_is_admin() then raise exception 'Só um administrador da OPERA pode mudar isto.'; end if;
  select * into v_antes from public.match_clientes where client_id = p_client;
  if v_antes.tipo <> p_tipo and exists (select 1 from public.match_perfis where client_id = p_client) then raise exception 'Este cliente já tem dados de matches: o tipo não pode mudar.'; end if;
  insert into public.match_clientes (client_id, ativo, tipo, rede, rede_aceite_em) values (p_client, p_ativo, p_tipo, p_rede, case when p_rede then now() end)
  on conflict (client_id) do update set ativo = excluded.ativo, tipo = excluded.tipo, rede = excluded.rede,
     rede_aceite_em = case when excluded.rede then coalesce(match_clientes.rede_aceite_em, now()) end;
  perform public.leads_audit('match_cliente', jsonb_build_object('client_id', p_client, 'ativo', p_ativo, 'tipo', p_tipo, 'rede', p_rede));
  perform private.match_recalcular(null);
end;
$$;

create function public.match_config_guardar(p_rede boolean, p_limite integer, p_horas integer) returns void
language plpgsql security definer set search_path = 'public' as $$
begin
  if not private.leads_is_admin() then raise exception 'Só um administrador da OPERA pode mudar isto.'; end if;
  update public.match_config set rede_ligada = p_rede, limite_diario = p_limite, horas_resposta = p_horas where id;
  perform public.leads_audit('match_config', jsonb_build_object('rede', p_rede, 'limite', p_limite, 'horas', p_horas));
end;
$$;

-- ============================================================ TAREFAS AGENDADAS
create function private.match_manutencao() returns void
language plpgsql security definer set search_path = 'public' as $$
declare m public.matches; g public.match_config; r record; v_n integer; v_pend uuid;
begin
  select * into g from public.match_config;
  update public.matches set expira_em = now() + make_interval(hours => g.horas_resposta)
   where estado = 'sugerido' and ambito = 'rede' and expira_em is null and coalesce(sim_oferta_em, sim_procura_em) is not null;
  for m in update public.matches set estado = 'expirado', atualizado_em = now() where estado = 'sugerido' and expira_em < now() returning * loop
    insert into public.match_eventos (match_id, passo, ambito, direto, forca) values (m.id, 'expirado', m.ambito, m.direto, m.forca);
  end loop;
  -- Lembrete nas últimas 24 horas, a quem ainda não respondeu.
  if g.rede_ligada then
    for m in update public.matches set lembrete_em = now() where estado = 'sugerido' and expira_em < now() + interval '24 hours' and lembrete_em is null returning * loop
      v_pend := case when m.sim_oferta_em is null then m.client_oferta else m.client_procura end;
      if private.match_rede_visivel(v_pend) then
        perform private.match_avisar(v_pend, 'cliente', 'lembrete', m.id, 'Um match está quase a acabar', 'O outro consultor disse que sim e falta a vossa resposta.');
      end if;
    end loop;
  end if;
  -- "Já houve visita?"
  for m in update public.matches set seguimento_em = now() where estado = 'aceite' and visita is null and seguimento_em is null
             and aceite_em < now() - make_interval(days => g.dias_seguimento) returning * loop
    perform private.match_avisar(m.client_oferta, 'cliente', 'seguimento', m.id, 'Já houve visita?', 'Digam-nos como correu o match. É só um toque.');
    if m.client_procura <> m.client_oferta then
      perform private.match_avisar(m.client_procura, 'cliente', 'seguimento', m.id, 'Já houve visita?', 'Digam-nos como correu o match. É só um toque.');
    end if;
  end loop;
  -- Resumo da manhã, às 9h de Lisboa.
  if extract(hour from now() at time zone 'Europe/Lisbon') = 9 then
    for r in select * from public.match_clientes where ativo and coalesce(resumo_em, '-infinity') < now() - interval '20 hours' loop
      select count(*) into v_n from public.matches x where x.estado = 'sugerido' and r.client_id in (x.client_oferta, x.client_procura)
         and (x.ambito = 'base' or private.match_rede_visivel(r.client_id)) and x.criado_em > coalesce(r.resumo_em, now() - interval '1 day')
         and not exists (select 1 from public.match_eventos e where e.match_id = x.id and e.passo = 'visto' and e.client_id = r.client_id);
      update public.match_clientes set resumo_em = now() where client_id = r.client_id;
      if v_n > 0 then
        perform private.match_avisar(r.client_id, 'cliente', 'novos', null, case when v_n = 1 then 'Tem um match novo' else 'Tem ' || v_n || ' matches novos' end, 'Toque para ver quem tem e quem procura.');
      end if;
    end loop;
  end if;
end;
$$;
select cron.schedule('match-manutencao', '7 * * * *', 'select private.match_manutencao()');
select cron.schedule('match-recalcular', '50 2 * * *', 'select private.match_recalcular(null)');
select cron.schedule('match-avisos', '*/5 * * * *', $$select private.leads_notify_kick() where exists (select 1 from public.match_avisos where estado = 'pendente' and proxima <= now())$$);

-- ============================================================ FILA DOS EMAILS (função leads-notify)
create function public.match_avisos_claim(p_limit integer default 20) returns jsonb
language plpgsql security definer set search_path = 'public' as $$
declare v_ids bigint[];
begin
  delete from public.match_avisos where criado_em < now() - interval '60 days';
  with c as (select id from public.match_avisos where estado = 'pendente' and proxima <= now() order by id limit p_limit for update skip locked),
  u as (update public.match_avisos a set tentativas = tentativas + 1, proxima = now() + make_interval(mins => 5 * power(2, tentativas)::int) from c where a.id = c.id returning a.id)
  select array_agg(id) into v_ids from u;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'kind', 'match', 'attempts', a.tentativas, 'titulo', a.titulo, 'texto', a.texto, 'url', a.url, 'to', jsonb_build_array(p.email),
      'redirect_to', (select value from private.leads_config where key = 'email_redirect_to')) order by a.id)
    from public.match_avisos a join public.profiles p on p.id = a.user_id where a.id = any (v_ids) and p.email is not null), '[]'::jsonb);
end;
$$;
create function public.match_avisos_done(p_id bigint, p_ok boolean, p_error text default null) returns void
language sql security definer set search_path = 'public' as $$
  update public.match_avisos set estado = case when p_ok then 'enviado' when tentativas >= 5 then 'erro' else 'pendente' end, erro = left(p_error, 300) where id = p_id;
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
revoke all on private.match_ativos from public, anon, authenticated;
