-- Os valores do Match e das referências são só da OPERA: ficam no Dashboard Admin e não saem para os clientes.
create or replace function public.match_referencias_lista(p_client uuid default null) returns jsonb
language plpgsql stable security definer set search_path = 'public' as $$
declare v uuid := private.match_cliente(p_client);
begin
  return jsonb_build_object(
    'disponiveis', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'criado_em', r.criado_em, 'cartao', private.match_cartao(p)) order by r.criado_em)
       from public.match_referencias r join public.match_perfis p on p.id = r.perfil_id where r.estado = 'disponivel' and private.match_referencia_para(r, v)), '[]'::jsonb),
    'recebidas', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'aceite_em', r.aceite_em, 'lead_id', r.lead_destino, 'nome', l.name, 'investidor', c.name) order by r.aceite_em desc)
       from public.match_referencias r left join public.leads l on l.id = r.lead_destino left join public.clients c on c.id = r.client_origem where r.client_destino = v), '[]'::jsonb),
    'passadas', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'estado', r.estado, 'criado_em', r.criado_em, 'lead_id', p.lead_id, 'nome', l.name, 'cartao', private.match_cartao(p), 'consultor', d.name) order by r.criado_em desc)
       from public.match_referencias r join public.match_perfis p on p.id = r.perfil_id left join public.leads l on l.id = p.lead_id left join public.clients d on d.id = r.client_destino
      where r.client_origem = v and r.estado <> 'retirada'), '[]'::jsonb));
end;
$$;

drop function public.match_referencia_responder(uuid, boolean, numeric);
create function public.match_referencia_responder(p_id uuid, p_sim boolean) returns jsonb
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
  perform private.match_avisar(v, 'opera', 'aceite', null, 'Referência aceite', (select name from public.clients where id = v) || ' aceitou uma referência de um investidor.');
  return jsonb_build_object('estado', 'aceite', 'lead_id', v_lead);
end;
$$;

revoke execute on function public.match_referencias_lista(uuid), public.match_referencia_responder(uuid, boolean) from public, anon;
grant execute on function public.match_referencias_lista(uuid), public.match_referencia_responder(uuid, boolean) to authenticated;

-- O painel tem os valores: só o administrador o abre (antes, qualquer pessoa da equipa OPERA).
do $$
declare v text := pg_get_functiondef('public.match_painel(date, date)'::regprocedure);
        v_antes text := 'if not private.leads_is_opera() then raise exception ''Só para a equipa OPERA.''';
begin
  if position(v_antes in v) = 0 then raise exception 'match_painel não está como se esperava.'; end if;
  execute replace(v, v_antes, 'if not private.leads_is_admin() then raise exception ''Só um administrador da OPERA vê estes valores.''');
end $$;
