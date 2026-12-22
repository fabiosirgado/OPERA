-- Afinação depois da primeira leitura de notas verdadeiras.

-- Localidades que apareceram nas notas e faltavam.
insert into public.match_zonas (id, nome, concelho, distrito, nomes) values
  ('lisboa/amoreiras', 'Amoreiras', 'Lisboa', 'Lisboa', '{amoreiras}'),
  ('lisboa/campo_grande', 'Campo Grande', 'Lisboa', 'Lisboa', '{campo grande}'),
  ('cascais/monte_estoril', 'Monte Estoril', 'Cascais', 'Lisboa', '{monte estoril}'),
  ('cascais/amoreira', 'Amoreira', 'Cascais', 'Lisboa', '{amoreira}'),
  ('cascais/bicesse', 'Bicesse', 'Cascais', 'Lisboa', '{bicesse}'),
  ('cascais/arneiro', 'Arneiro', 'Cascais', 'Lisboa', '{arneiro}'),
  ('cascais/sassoeiros', 'Sassoeiros', 'Cascais', 'Lisboa', '{sassoeiros}'),
  ('cascais/lombos', 'Lombos', 'Cascais', 'Lisboa', '{lombos}'),
  ('cascais/matarraque', 'Matarraque', 'Cascais', 'Lisboa', '{matarraque}'),
  ('oeiras/leiao', 'Leião', 'Oeiras', 'Lisboa', '{leiao}'),
  ('oeiras/vila_fria', 'Vila Fria', 'Oeiras', 'Lisboa', '{vila fria}'),
  ('sintra/beloura', 'Beloura', 'Sintra', 'Lisboa', '{beloura}'),
  ('almada/aroeira', 'Aroeira', 'Almada', 'Setúbal', '{aroeira}'),
  ('seixal/verdizela', 'Verdizela', 'Seixal', 'Setúbal', '{verdizela}');
update public.match_zonas set nomes = nomes || '{santo antonio de cavaleiros,sto antonio de cavaleiros}'::text[] where id = 'loures/santo_antonio_dos_cavaleiros';

create function pg_temp.trocar(p_fn regprocedure, p_antes text, p_depois text) returns void language plpgsql as $f$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_antes in v) = 0 then raise exception '% não está como se esperava.', p_fn; end if;
  execute replace(v, p_antes, p_depois);
end $f$;
-- Uma casa muito abaixo do que a pessoa procura não é um match forte (300 mil para quem tem 1,5 milhões).
select pg_temp.trocar('private.match_candidatos(uuid)', 'when r is null then 0.5 when r <= 1.05 then 1', 'when r is null then 0.5 when r < 0.6 then 0.3 when r <= 1.05 then 1');
select pg_temp.trocar('private.match_candidatos(uuid)', 'when z = 1 and t = 1 and r <= 1.05 then ''forte''', 'when z = 1 and t = 1 and r between 0.6 and 1.05 then ''forte''');
select pg_temp.trocar('private.match_candidatos(uuid)', '''ok'', r <= 1.05, ''texto'', case when r is null then ''Preço por confirmar''', '''ok'', r between 0.6 and 1.05, ''texto'', case when r is null then ''Preço por confirmar'' when r < 0.6 then ''Muito abaixo do valor que procura''');
-- Cada casa mostra os 5 melhores compradores, sem as sugestões fracas. Na ficha de uma lead vêem-se todas.
select pg_temp.trocar('public.match_lista(text, uuid, uuid)', 'when ''base'' then m.ambito = ''base'' and m.estado = ''sugerido''',
  'when ''base'' then m.ambito = ''base'' and m.estado = ''sugerido'' and (p_lead is not null or (m.forca <> ''explorar'' and (select count(*) from public.matches x
                        where x.oferta_id = m.oferta_id and x.ambito = ''base'' and x.estado = ''sugerido'' and (x.pontos, x.id) > (m.pontos, m.id)) < 5))');
select pg_temp.trocar('public.match_lista(text, uuid, uuid)', 'when ''rede'' then m.ambito = ''rede''', 'when ''rede'' then m.forca <> ''explorar'' and m.ambito = ''rede''');
-- O número no menu e o resumo da manhã contam só os fortes.
select pg_temp.trocar('public.match_estado(uuid)', 'private.match_acesso(v) and m.estado = ''sugerido''', 'private.match_acesso(v) and m.forca = ''forte'' and m.estado = ''sugerido''');
select pg_temp.trocar('private.match_manutencao()', 'from public.matches x where x.estado = ''sugerido''', 'from public.matches x where x.forca = ''forte'' and x.estado = ''sugerido''');
select pg_temp.trocar('public.match_painel(date, date)', 'e.passo = ''sugerido'' and', 'e.passo = ''sugerido'' and e.forca <> ''explorar'' and');
select pg_temp.trocar('public.match_painel(date, date)', 'c.id in (m.client_oferta, m.client_procura) and m.ambito = ''base'')', 'c.id in (m.client_oferta, m.client_procura) and m.ambito = ''base'' and m.forca = ''forte'')');
drop function pg_temp.trocar(regprocedure, text, text);

-- As zonas já escritas voltam a ser lidas com a lista nova.
update public.match_perfis set zonas = private.match_zonas_de(zonas_texto) where zonas_texto is not null and zonas is distinct from private.match_zonas_de(zonas_texto);
select private.match_recalcular(null);
