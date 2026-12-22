-- A comissão combina-se entre consultores: a OPERA não entra nisso, por isso deixa de haver regras para aceitar.
-- Quem a OPERA põe nos matches entre clientes fica dentro; quem não quiser é desligado no Dashboard Admin.
create or replace function private.match_rede_visivel(p_client uuid) returns boolean
language sql stable security definer set search_path = 'public' as $$
  select coalesce((select g.rede_ligada and mc.rede and not mc.em_revisao and private.match_acesso(p_client)
                     from public.match_config g, public.match_clientes mc where mc.client_id = p_client), false);
$$;
create or replace view private.match_ativos with (security_invoker = true) as
  select p.*, mc.tipo cliente_tipo, (mc.rede and not mc.em_revisao and private.match_acesso(p.client_id)) cliente_rede, l.phone_norm, private.match_acesso(p.client_id) acesso
    from public.match_perfis p
    join public.match_clientes mc on mc.client_id = p.client_id and mc.ativo
    join public.clients c on c.id = p.client_id and c.leads_enabled and c.leads_status = 'ativo' and c.service_type = 'imobiliario'
    left join public.leads l on l.id = p.lead_id
    left join public.lead_stages s on s.id = l.stage_id
   where p.estado = 'ativo' and cardinality(p.zonas) > 0
     and (p.lead_id is null or (not l.anonymized and not l.do_not_contact and s.position >= 50 and coalesce(s.key, '') <> 'desq'));
do $$
declare v text := pg_get_functiondef('public.match_estado(uuid)'::regprocedure);
  a text := ' ''rede_convite'', g.rede_ligada and c.rede and not c.em_revisao and c.regras_aceites_em is null and private.match_acesso(v), ''pode_aceitar_regras'', private.leads_role() = ''cliente_admin'',';
begin
  if position(a in v) = 0 then raise exception 'match_estado não está como se esperava.'; end if;
  execute replace(v, a, '');
end $$;
revoke execute on function public.match_rede_entrar() from authenticated;
select private.match_recalcular(null);
