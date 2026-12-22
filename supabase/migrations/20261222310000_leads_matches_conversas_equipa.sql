-- As conversas entre consultores também aparecem em Conversas à equipa OPERA (só para ler).
create function public.match_conversas_equipa() returns jsonb
language plpgsql stable security definer set search_path = 'public' as $$
begin
  if not private.leads_is_opera() then raise exception 'Só para a equipa OPERA.'; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.ultima_em desc) from (
    select m.id, m.client_oferta cliente_id, a.name cliente_oferta, b.name cliente_procura, u.texto, u.criado_em ultima_em
      from public.matches m join public.clients a on a.id = m.client_oferta join public.clients b on b.id = m.client_procura
     cross join lateral (select left(t.texto, 160) texto, t.criado_em from public.match_mensagens t where t.match_id = m.id order by t.criado_em desc limit 1) u
     where m.estado = 'aceite' and m.ambito = 'rede' order by u.criado_em desc limit 200) q), '[]'::jsonb);
end;
$$;
revoke execute on function public.match_conversas_equipa() from public, anon;
grant execute on function public.match_conversas_equipa() to authenticated;
