-- Exceção à verificação em dois passos, por utilizador da equipa OPERA (ex.: perdeu o telemóvel).
-- Só um admin a liga ou desliga. Vale só para gestores: um admin continua sempre a precisar dos dois passos.
alter table public.profiles add column if not exists leads_mfa_exempt boolean not null default false;

create or replace function private.leads_is_opera() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(private.leads_role() in ('admin', 'gestor'), false)
     and (coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
          or (private.leads_role() = 'gestor'
              and coalesce((select p.leads_mfa_exempt from public.profiles p where p.id = auth.uid()), false)));
$$;

create or replace function public.leads_protect_columns() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or coalesce(current_setting('opera.leads_rpc', true), '') = 'on'
     or private.leads_is_admin() then
    return new;
  end if;
  -- Um IF por tabela: o PL/pgSQL avalia a condição toda, e new.leads_role não existe em clients
  -- (nem new.manager_id em profiles).
  if tg_table_name = 'profiles' then
    if new.leads_role is distinct from old.leads_role or new.leads_status is distinct from old.leads_status
       or new.leads_mfa_exempt is distinct from old.leads_mfa_exempt then
      raise exception 'Só um admin do OPERA Leads pode mudar papéis, estados e a verificação em dois passos de utilizadores.';
    end if;
  elsif tg_table_name = 'clients' then
    if new.manager_id is distinct from old.manager_id or new.leads_status is distinct from old.leads_status
       or new.leads_purge_at is distinct from old.leads_purge_at or new.leads_enabled is distinct from old.leads_enabled then
      raise exception 'Só um admin do OPERA Leads pode mudar o gestor ou o estado de um cliente.';
    end if;
  end if;
  return new;
end;
$$;
