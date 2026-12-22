-- A lista da base volta a trazer todos os compradores fortes e prováveis. O ecrã mostra os 5 melhores de cada casa e abre os restantes a pedido.
create function pg_temp.trocar(p_fn regprocedure, p_antes text, p_depois text) returns void language plpgsql as $f$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_antes in v) = 0 then raise exception '% não está como se esperava.', p_fn; end if;
  execute replace(v, p_antes, p_depois);
end $f$;
select pg_temp.trocar('public.match_lista(text, uuid, uuid)', '(p_lead is not null or (m.forca <> ''explorar'' and (select count(*) from public.matches x
                        where x.oferta_id = m.oferta_id and x.ambito = ''base'' and x.estado = ''sugerido'' and (x.pontos, x.id) > (m.pontos, m.id)) < 5))', '(p_lead is not null or m.forca <> ''explorar'')');
select pg_temp.trocar('public.match_lista(text, uuid, uuid)', 'v_limite integer := 200;', 'v_limite integer := case when p_vista = ''base'' then 1000 else 200 end;');
-- Na própria base, cada match diz de que casa é, para se juntarem os compradores da mesma casa.
select pg_temp.trocar('private.match_json(public.matches, uuid)', '''oferta'', case when base or', '''casa'', case when base then m.oferta_id end, ''oferta'', case when base or');
drop function pg_temp.trocar(regprocedure, text, text);
