-- As conversas entre consultores são só deles: a equipa OPERA mede os matches, mas não lê o que escrevem.
drop function public.match_conversas_equipa();

create or replace function public.match_mensagens_ver(p_match uuid, p_client uuid default null) returns jsonb
language plpgsql security definer set search_path = 'public' as $$
declare v uuid; m public.matches;
begin
  if private.leads_is_opera() then raise exception 'Esta conversa é só entre os dois consultores.'; end if;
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

-- Em "Ver como o cliente" a equipa vê com quem houve match, sem a última mensagem.
create or replace function public.match_conversas(p_client uuid default null) returns jsonb
language plpgsql stable security definer set search_path = 'public' as $$
declare v uuid := private.match_cliente(p_client); v_opera boolean := private.leads_is_opera();
begin
  if not private.match_mostrar(v) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(private.match_json(m, v) || jsonb_build_object('ultima', case when u.id is not null and not v_opera then
        jsonb_build_object('texto', left(u.texto, 160), 'criado_em', u.criado_em, 'minha', u.client_id = v) end) order by coalesce(u.criado_em, m.aceite_em) desc)
    from public.matches m
    left join lateral (select t.* from public.match_mensagens t where t.match_id = m.id order by t.criado_em desc limit 1) u on true
   where m.estado = 'aceite' and m.ambito = 'rede' and v in (m.client_oferta, m.client_procura)), '[]'::jsonb);
end;
$$;
