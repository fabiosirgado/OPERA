-- Exceção à regra de 15/12 ("cada gestor vê só os seus clientes"): gestores nesta lista veem todos os clientes
-- no pipeline, dashboards, conversas e entradas, como antes. A Fila de cada um continua só com os clientes
-- que lhe estão atribuídos (leads_fila filtra por client_managers à parte).
-- A lista fica no esquema privado: não é acessível pela app, só se altera aqui, por migração.
create table if not exists private.leads_gestores_veem_todos (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
revoke all on private.leads_gestores_veem_todos from public, anon, authenticated;

create or replace function private.leads_gestor_ve(p_client_id uuid)
 returns boolean
 language sql stable security definer
 set search_path to 'public'
as $$
  -- Quem não é gestor (admin, cliente, sistema) não é limitado aqui: as outras regras decidem.
  select coalesce(private.leads_role(), '') <> 'gestor'
      or exists (select 1 from private.leads_gestores_veem_todos t where t.user_id = auth.uid())
      or exists (select 1 from public.client_managers m where m.client_id = p_client_id and m.user_id = auth.uid());
$$;

-- Gestora de leads interna da OPERA: volta a ver todos os clientes.
insert into private.leads_gestores_veem_todos (user_id)
values ('be7e268c-a544-4162-9cc5-95d8ee31a33b')
on conflict do nothing;
