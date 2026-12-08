-- OPERA Leads: pausas com motivo na Fila (modo Power), pedido do Fábio, 2026-12-08.
-- Cada pausa fica registada com o motivo, a hora de início e a hora de fim (quando o gestor retoma).
-- O gestor regista e fecha as suas; o admin vê todas (para o dashboard de ocupação).

create table public.lead_pausas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  motivo text not null check (btrim(motivo) <> ''),
  inicio timestamptz not null default now(),
  fim timestamptz,
  constraint lead_pausas_fim check (fim is null or fim >= inicio)
);
create index lead_pausas_user_inicio on public.lead_pausas (user_id, inicio desc);

alter table public.lead_pausas enable row level security;
create policy "gestor regista as suas pausas" on public.lead_pausas for insert
  with check (private.leads_is_opera() and user_id = auth.uid());
create policy "gestor fecha as suas pausas" on public.lead_pausas for update
  using (private.leads_is_opera() and user_id = auth.uid()) with check (user_id = auth.uid());
create policy "gestor vê as suas pausas e o admin todas" on public.lead_pausas for select
  using (user_id = auth.uid() or private.leads_is_admin());
