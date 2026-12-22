-- A OPERA não é uma rede imobiliária: os textos que os clientes leem deixam de falar em rede.
do $$
declare r record; v text;
begin
  for r in select * from (values
    ('private.match_avisar_fortes(uuid)', 'Há um match forte na Rede OPERA.', 'Há um match forte com outro cliente OPERA.'),
    ('public.match_rede_entrar()', 'aceitar as regras da rede.', 'aceitar as regras.'),
    ('public.match_rede_entrar()', 'A Rede OPERA ainda não está ligada para esta conta.', 'Os matches com outros clientes OPERA ainda não estão ligados para esta conta.'),
    ('public.match_referencia_responder(uuid, boolean)', 'Referência da Rede OPERA', 'Referência da OPERA'),
    ('public.match_referir(uuid, boolean)', 'Para passar referências é preciso ter o Match e a rede ligados.', 'Para passar referências é preciso ter o Match ligado com os outros clientes OPERA.'),
    ('public.match_referir(uuid, boolean)', 'Esta lead já foi passada à rede.', 'Esta lead já foi passada à OPERA.'),
    ('public.match_referir(uuid, boolean)', 'Um investidor da Rede OPERA passou', 'Um investidor cliente da OPERA passou'),
    ('public.match_responder(uuid, boolean, text)', 'A Rede OPERA não está ligada.', 'Os matches com outros clientes não estão ligados.'),
    ('public.match_responder(uuid, boolean, text)', ' fizeram match na rede.', ' fizeram match.'),
    ('public.match_responder(uuid, boolean, text)', 'Um cliente da Rede OPERA quer falar', 'Um cliente da OPERA quer falar')) x(f, antes, depois) loop
    v := pg_get_functiondef(r.f::regprocedure);
    if position(r.antes in v) = 0 then raise exception '% não está como se esperava: %', r.f, r.antes; end if;
    execute replace(v, r.antes, r.depois);
  end loop;
end $$;
