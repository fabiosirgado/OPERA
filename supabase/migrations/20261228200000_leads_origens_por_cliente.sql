-- Origens das leads por cliente (pedido da Fluxe, 28 dez 2026). Sem lista própria, o cliente usa a de sempre.
alter table public.clients add column if not exists lead_sources text[];
comment on column public.clients.lead_sources is 'OPERA Leads: origens que se podem escolher nas leads deste cliente. Vazio = lista de sempre.';

create or replace function public.leads_cliente_origens_guardar(p_client uuid, p_origens text[]) returns void
language plpgsql security definer set search_path to '' as $$
declare v text[];
begin
  if not private.leads_is_opera() then raise exception 'Só a equipa OPERA pode mudar a configuração do cliente.'; end if;
  select array_agg(x order by o) into v
    from (select btrim(u.x) as x, min(u.o) as o from unnest(coalesce(p_origens, array[]::text[])) with ordinality u(x, o)
           where btrim(u.x) <> '' group by btrim(u.x)) d;
  if exists (select 1 from unnest(v) x where char_length(x) > 60) then raise exception 'Cada origem pode ter até 60 letras.'; end if;
  update public.clients set lead_sources = v where id = p_client;
end $$;
revoke all on function public.leads_cliente_origens_guardar(uuid, text[]) from public, anon;
grant execute on function public.leads_cliente_origens_guardar(uuid, text[]) to authenticated;

update public.clients set lead_sources = array['Meta', 'Referência', 'Parceiro', 'Levantamento', 'Website', 'Marca Pessoal', 'Outro']
 where inbox_alias = 'fluxeagency' and lead_sources is null;
-- "Outra" passa a chamar-se "Outro" na lista da Fluxe.
update public.leads l set source = 'Outro' from public.clients c
 where c.id = l.client_id and c.inbox_alias = 'fluxeagency' and l.source = 'Outra';
