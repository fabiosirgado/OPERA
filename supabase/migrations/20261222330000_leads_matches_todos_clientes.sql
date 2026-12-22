-- Afinação ao ligar os matches a todos os clientes.
insert into public.match_zonas (id, nome, concelho, distrito, nomes) values
  ('cascais/alcoitao', 'Alcoitão', 'Cascais', 'Lisboa', '{alcoitao}'),
  ('cascais/manique', 'Manique', 'Cascais', 'Lisboa', '{manique,manique de baixo}'),
  ('sintra/rinchoa', 'Rinchoa', 'Sintra', 'Lisboa', '{rinchoa}'),
  ('lisboa/chiado', 'Chiado', 'Lisboa', 'Lisboa', '{chiado}'),
  ('loures/sao_sebastiao_de_guerreiros', 'São Sebastião de Guerreiros', 'Loures', 'Lisboa', '{sao sebastiao de guerreiros}'),
  ('azambuja/aveiras', 'Aveiras', 'Azambuja', 'Lisboa', '{aveiras,aveiras de cima,aveiras de baixo}'),
  ('seixal/santa_marta_do_pinhal', 'Santa Marta do Pinhal', 'Seixal', 'Setúbal', '{santa marta do pinhal}'),
  ('benavente/samora_correia', 'Samora Correia', 'Benavente', 'Santarém', '{samora correia}'),
  ('salvaterra_de_magos/marinhais', 'Marinhais', 'Salvaterra de Magos', 'Santarém', '{marinhais}'),
  ('peniche/atouguia_da_baleia', 'Atouguia da Baleia', 'Peniche', 'Leiria', '{atouguia da baleia}'),
  ('vila_nova_de_gaia/miramar', 'Miramar', 'Vila Nova de Gaia', 'Porto', '{miramar}'),
  ('vila_nova_de_gaia/francelos', 'Francelos', 'Vila Nova de Gaia', 'Porto', '{francelos}'),
  ('valongo/ermesinde', 'Ermesinde', 'Valongo', 'Porto', '{ermesinde}'),
  ('caminha/moledo', 'Moledo', 'Caminha', 'Viana do Castelo', '{moledo}')
on conflict (id) do nothing;
update public.match_zonas set nomes = nomes || '{jardins da parede}'::text[] where id = 'cascais/parede';
-- Só se sabe a zona (nem tipologia nem preço dos dois lados): é uma sugestão fraca, não um match provável.
do $$
declare v text := pg_get_functiondef('private.match_candidatos(uuid)'::regprocedure);
begin
  if position('when z >= 0.5 and n >= 60 then ''provavel''' in v) = 0 then raise exception 'match_candidatos não está como se esperava.'; end if;
  execute replace(v, 'when z >= 0.5 and n >= 60 then ''provavel''', 'when t is null and r is null then ''explorar'' when z >= 0.5 and n >= 60 then ''provavel''');
end $$;
update public.match_perfis set zonas = private.match_zonas_de(zonas_texto) where zonas_texto is not null and zonas is distinct from private.match_zonas_de(zonas_texto);
select private.match_recalcular(null);
