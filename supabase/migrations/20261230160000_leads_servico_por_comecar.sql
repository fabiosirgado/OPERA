-- Clientes cujo serviço ainda não começou: as leads entram e aparecem como novas,
-- mas não contam para o Time to Lead nem para as leads recebidas do dashboard.
-- Usa a marca "imported", que os dashboards já deixam de fora.
alter table public.clients add column if not exists leads_servico_desde date;
comment on column public.clients.leads_servico_desde is
  'Dia em que o serviço começa. As leads que chegam antes não contam para o Time to Lead. Vazio = já começou.';

create or replace function private.leads_servico_por_comecar()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if not coalesce(new.imported, false) and exists (
    select 1 from public.clients c
     where c.id = new.client_id
       and c.leads_servico_desde > (coalesce(new.created_at, now()) at time zone 'Europe/Lisbon')::date
  ) then
    new.imported := true;
  end if;
  return new;
end;
$$;
revoke all on function private.leads_servico_por_comecar() from public, anon, authenticated;

-- Corre depois de leads_new_at (ordem alfabética), para a lead continuar marcada como nova.
drop trigger if exists leads_servico_por_comecar on public.leads;
create trigger leads_servico_por_comecar before insert on public.leads
  for each row execute function private.leads_servico_por_comecar();
