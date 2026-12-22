-- Entrada da equipa OPERA nos matches: cada cliente com os matches ligados, em números.
create function public.match_equipa() returns jsonb
language plpgsql stable security definer set search_path = 'public' as $$
begin
  if not private.leads_is_opera() then raise exception 'Só para a equipa OPERA.'; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.fortes desc, q.provaveis desc, q.nome) from (
    select c.id, c.name nome, c.color cor, mc.tipo, mc.em_revisao, n.*
      from public.match_clientes mc
      join public.clients c on c.id = mc.client_id and c.leads_enabled and c.leads_status = 'ativo' and c.service_type = 'imobiliario'
     cross join lateral (
       select count(*) filter (where m.estado = 'sugerido' and m.ambito = 'base' and m.forca = 'forte') fortes,
              count(*) filter (where m.estado = 'sugerido' and m.ambito = 'base' and m.forca = 'provavel') provaveis,
              count(distinct m.oferta_id) filter (where m.estado = 'sugerido' and m.ambito = 'base' and m.forca <> 'explorar') casas,
              count(*) filter (where m.estado = 'aceite') aceites
         from public.matches m where mc.client_id in (m.client_oferta, m.client_procura)) n
     where mc.ativo) q), '[]'::jsonb);
end;
$$;
revoke execute on function public.match_equipa() from public, anon;
grant execute on function public.match_equipa() to authenticated;
