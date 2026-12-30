-- Módulo Equipa, bloco 1: acesso do nível Operações e limites do que essa pessoa pode decidir.
-- Só cria objetos novos (prefixo equipa_).

-- ============================================================ LIMITES DAS DECISÕES
-- O RLS deixa a gestão alterar férias, faltas, ponto e fichas. Estes gatilhos fecham o que é só do admin:
-- pedidos vermelhos, decisões sobre si próprio e níveis de acesso. Sem sessão (migrações, funções do servidor) não se aplicam.

create function public.equipa_ferias_guarda() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' and new.estado is distinct from old.estado and new.estado <> 'cancelado' then
    new.decidido_por := auth.uid();
    new.decidido_em := now();
  end if;
  if private.leads_is_admin() then return new; end if;

  if tg_op = 'INSERT' then
    -- A cor nunca vem do ecrã: até o servidor avaliar as regras, o pedido fica vermelho.
    new.estado := 'pedido';
    new.semaforo := 'vermelho';
    new.motivos_vermelho := '["Ainda por avaliar."]'::jsonb;
    new.decidido_por := null;
    new.decidido_em := null;
    return new;
  end if;

  if (new.user_id, new.inicio, new.fim, new.dias_uteis, new.semaforo, new.motivos_vermelho)
     is distinct from (old.user_id, old.inicio, old.fim, old.dias_uteis, old.semaforo, old.motivos_vermelho) then
    raise exception 'As datas e a cor de um pedido de férias não se mudam à mão.';
  end if;
  if new.estado is distinct from old.estado then
    if old.estado = 'excecao_pendente' then
      raise exception 'Este pedido está à espera do Fábio.';
    end if;
    if new.user_id = auth.uid() and new.estado <> 'cancelado' then
      raise exception 'As tuas próprias férias são decididas pelo Fábio.';
    end if;
    if new.estado = 'aprovado' and old.semaforo <> 'verde' then
      raise exception 'Este pedido está vermelho. Só o Fábio pode abrir a exceção.';
    end if;
  end if;
  return new;
end;
$$;
create trigger equipa_ferias_guarda before insert or update on public.equipa_ferias
  for each row execute function public.equipa_ferias_guarda();

create function public.equipa_faltas_guarda() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or private.leads_is_admin() then return new; end if;
  if new.user_id = auth.uid() and new.estado <> 'por_decidir'
     and (tg_op = 'INSERT' or new.estado is distinct from old.estado) then
    raise exception 'As tuas próprias faltas são decididas pelo Fábio.';
  end if;
  return new;
end;
$$;
create trigger equipa_faltas_guarda before insert or update on public.equipa_faltas
  for each row execute function public.equipa_faltas_guarda();

create function public.equipa_ponto_guarda() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or private.leads_is_admin() then return new; end if;
  if old.user_id = auth.uid() then raise exception 'O teu próprio ponto é decidido pelo Fábio.'; end if;
  return new;
end;
$$;
create trigger equipa_ponto_guarda before update on public.equipa_ponto_dias
  for each row execute function public.equipa_ponto_guarda();

create function public.equipa_fichas_guarda() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or private.leads_is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    if new.nivel <> 'colaborador' then raise exception 'Só o Fábio dá o nível Operações.'; end if;
    return new;
  end if;
  if new.nivel is distinct from old.nivel or new.user_id is distinct from old.user_id then
    raise exception 'Só o Fábio muda o nível de acesso.';
  end if;
  if old.user_id = auth.uid() then raise exception 'A tua própria ficha é alterada pelo Fábio.'; end if;
  return new;
end;
$$;
create trigger equipa_fichas_guarda before insert or update on public.equipa_fichas
  for each row execute function public.equipa_fichas_guarda();

-- ============================================================ ACESSO
-- O que quem está na sessão pode abrir no módulo. Nulo: não é da equipa.
-- Não exige os dois passos: a app precisa da resposta para saber que os tem de pedir. Só fala da própria pessoa.
create function public.equipa_meu_acesso() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when f.user_id is null and not g.admin then null else jsonb_build_object(
           'nivel', f.nivel, 'funcao', f.funcao, 'tem_ficha', f.user_id is not null, 'gere', g.gere, 'admin', g.admin,
           'por_aprovar', case when g.gere then
               (select count(*) from public.equipa_ferias x join public.equipa_fichas p on p.user_id = x.user_id and p.ativo
                 where x.estado = 'pedido' and (g.admin or x.user_id <> auth.uid()))
             + (select count(*) from public.equipa_ferias x where g.admin and x.estado = 'excecao_pendente')
             + (select count(*) from public.equipa_faltas x where x.estado = 'por_decidir' and (g.admin or x.user_id <> auth.uid()))
             + (select count(*) from public.equipa_ponto_dias x where x.estado_extra = 'por_justificar' and x.justificacao is not null
                 and (g.admin or x.user_id <> auth.uid()))
             else 0 end) end
    from (select private.equipa_gere() as gere, private.leads_is_admin() as admin) g
    left join public.equipa_fichas f on f.user_id = auth.uid() and f.ativo;
$$;

-- Início de sessão de quem entra pela ficha (sem papel no Leads). Fica no mesmo registo dos outros, para o ponto.
create function public.equipa_registar_entrada() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not private.equipa_gere() or private.leads_role() is not null then return; end if;
  perform public.leads_audit('inicio_sessao', jsonb_build_object('aal', auth.jwt() ->> 'aal'));
end;
$$;

-- ============================================================ VISÃO GERAL
-- Nome, número de clientes e primeiro sinal do dia (entrada no Leads, ação numa lead ou chamada) de cada pessoa.
create function public.equipa_pessoas_hoje(p_dia date default null)
returns table (user_id uuid, nome text, clientes bigint, desde timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  v_dia date := coalesce(p_dia, (now() at time zone 'Europe/Lisbon')::date);
  v_de timestamptz := v_dia::timestamp at time zone 'Europe/Lisbon';
  v_ate timestamptz := (v_dia + 1)::timestamp at time zone 'Europe/Lisbon';
begin
  if not private.equipa_gere() then raise exception 'Sem acesso à gestão da equipa.'; end if;
  return query
  with sinais as (
    select a.actor_id as uid, a.created_at as em from public.audit_log a
     where a.action = 'inicio_sessao' and a.created_at >= v_de and a.created_at < v_ate
    union all
    select e.author_id, e.created_at from public.lead_events e
     where e.author_id is not null and e.created_at >= v_de and e.created_at < v_ate
  ), primeiro as (select s.uid, min(s.em) as em from sinais s group by s.uid)
  select f.user_id, coalesce(p.full_name, p.email),
         (select count(*) from public.client_managers m join public.clients c on c.id = m.client_id
           where m.user_id = f.user_id and c.leads_enabled and c.leads_status = 'ativo'),
         s.em
    from public.equipa_fichas f
    join public.profiles p on p.id = f.user_id
    left join primeiro s on s.uid = f.user_id
   where f.ativo
   order by 2;
end;
$$;

-- Dias extra por filhos menores, só com a pessoa e o dia: a gestão vê que há um dia extra, nunca o nome nem a idade.
create function public.equipa_dias_filhos(p_ano integer)
returns table (user_id uuid, dia text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not private.equipa_gere() then raise exception 'Sem acesso à gestão da equipa.'; end if;
  return query
  select distinct x.user_id, p_ano::text || to_char(x.data_nascimento, '-MM-DD')
    from public.equipa_filhos x join public.equipa_fichas f on f.user_id = x.user_id and f.ativo
   where p_ano - extract(year from x.data_nascimento)::int between 0 and 17;
end;
$$;

-- ============================================================ CLIENTES E ACESSOS (nível Operações)
create function public.equipa_clientes()
returns table (id uuid, name text, color text, leads_status text, manager_name text, users_active bigint, users_invited bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not private.equipa_gere() then raise exception 'Sem acesso aos clientes.'; end if;
  return query
  select c.id, c.name, c.color, c.leads_status,
         (select string_agg(coalesce(p.full_name, p.email), ', ' order by m.position, p.full_name)
            from public.client_managers m join public.profiles p on p.id = m.user_id where m.client_id = c.id),
         (select count(*) from public.profiles p where p.client_id = c.id and p.leads_role is not null and p.leads_status = 'ativo'),
         (select count(*) from public.profiles p where p.client_id = c.id and p.leads_role is not null and p.leads_status = 'convidado')
    from public.clients c where c.leads_enabled order by c.leads_status, c.name;
end;
$$;

create function public.equipa_cliente_utilizadores(p_client uuid)
returns table (id uuid, email text, full_name text, client_id uuid, leads_role text, leads_status text, leads_invited_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not private.equipa_gere() then raise exception 'Sem acesso aos clientes.'; end if;
  return query select p.id, p.email, p.full_name, p.client_id, p.leads_role, p.leads_status, p.leads_invited_at
    from public.profiles p where p.client_id = p_client and p.leads_role in ('cliente', 'cliente_admin') order by p.full_name;
end;
$$;

create function public.equipa_criar_cliente(p_nome text, p_cor text, p_alias text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_nome text := btrim(coalesce(p_nome, '')); v_alias text := lower(btrim(coalesce(p_alias, '')));
begin
  if not private.equipa_gere() then raise exception 'Sem permissão para criar clientes.'; end if;
  if v_nome = '' then raise exception 'Indica o nome do cliente.'; end if;
  if v_alias !~ '^[a-z0-9][a-z0-9.-]{0,40}$' then raise exception 'O alias só pode ter letras minúsculas, números, pontos e traços.'; end if;
  if exists (select 1 from public.clients c where lower(btrim(c.name)) = lower(v_nome)) then
    raise exception 'Já existe um cliente com este nome. Fala com o Fábio.';
  end if;
  if exists (select 1 from public.clients c where c.inbox_alias = v_alias) then raise exception 'Este alias já está a ser usado.'; end if;
  insert into public.clients (name, color, inbox_alias, leads_enabled) values (v_nome, p_cor, v_alias, true) returning clients.id into v_id;
  perform public.leads_audit('criar_cliente', jsonb_build_object('client_id', v_id));
  return v_id;
end;
$$;

revoke execute on function public.equipa_ferias_guarda(), public.equipa_faltas_guarda(), public.equipa_ponto_guarda(), public.equipa_fichas_guarda()
  from public, anon, authenticated;
revoke execute on function public.equipa_meu_acesso(), public.equipa_registar_entrada(), public.equipa_pessoas_hoje(date), public.equipa_dias_filhos(integer),
  public.equipa_clientes(), public.equipa_cliente_utilizadores(uuid), public.equipa_criar_cliente(text, text, text) from public, anon;
grant execute on function public.equipa_meu_acesso(), public.equipa_registar_entrada(), public.equipa_pessoas_hoje(date), public.equipa_dias_filhos(integer),
  public.equipa_clientes(), public.equipa_cliente_utilizadores(uuid), public.equipa_criar_cliente(text, text, text) to authenticated;
