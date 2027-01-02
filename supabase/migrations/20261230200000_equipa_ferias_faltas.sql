-- Módulo Equipa, bloco 2: férias, faltas e redistribuição de clientes.

-- ============================================================ PROPOSTA DE OUTRAS DATAS
alter table public.equipa_ferias
  add column proposta_inicio date, add column proposta_fim date,
  add column proposta_por uuid references public.profiles(id), add column proposta_em timestamptz,
  add constraint equipa_ferias_proposta check ((proposta_inicio is null) = (proposta_fim is null) and proposta_fim >= proposta_inicio);

-- Igual à do bloco 1, e a proposta também não se escreve à mão (só pela função equipa-ferias).
create or replace function public.equipa_ferias_guarda() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' and new.estado is distinct from old.estado and new.estado <> 'cancelado' then
    new.decidido_por := auth.uid();
    new.decidido_em := now();
  end if;
  -- Uma decisão fecha a proposta que estivesse por responder.
  if tg_op = 'UPDATE' and new.estado is distinct from old.estado then
    new.proposta_inicio := null; new.proposta_fim := null; new.proposta_por := null; new.proposta_em := null;
  end if;
  if private.leads_is_admin() then return new; end if;

  if tg_op = 'INSERT' then
    -- A cor nunca vem do ecrã: até o servidor avaliar as regras, o pedido fica vermelho.
    new.estado := 'pedido';
    new.semaforo := 'vermelho';
    new.motivos_vermelho := '["Ainda por avaliar."]'::jsonb;
    new.pedido_em := now();
    new.decidido_por := null; new.decidido_em := null;
    new.proposta_inicio := null; new.proposta_fim := null; new.proposta_por := null; new.proposta_em := null;
    return new;
  end if;

  if (new.user_id, new.inicio, new.fim, new.dias_uteis, new.semaforo, new.motivos_vermelho, new.pedido_em)
     is distinct from (old.user_id, old.inicio, old.fim, old.dias_uteis, old.semaforo, old.motivos_vermelho, old.pedido_em) then
    raise exception 'As datas e a cor de um pedido de férias não se mudam à mão.';
  end if;
  if new.estado is not distinct from old.estado
     and (new.proposta_inicio, new.proposta_fim, new.proposta_por) is distinct from (old.proposta_inicio, old.proposta_fim, old.proposta_por) then
    raise exception 'A proposta de datas não se muda à mão.';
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

create or replace function public.equipa_faltas_guarda() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' and new.estado is distinct from old.estado then
    new.decidido_por := auth.uid();
    new.decidido_em := now();
  end if;
  if private.leads_is_admin() then return new; end if;
  if new.user_id = auth.uid() and new.estado <> 'por_decidir'
     and (tg_op = 'INSERT' or new.estado is distinct from old.estado) then
    raise exception 'As tuas próprias faltas são decididas pelo Fábio.';
  end if;
  return new;
end;
$$;

-- Férias recusadas ou canceladas: a redistribuição que lhes pertence deixa de valer.
create function public.equipa_ferias_fecha_redistribuicao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.equipa_redistribuicoes set estado = 'cancelada' where ferias_id = new.id and estado in ('sugerida', 'aprovada', 'ativa');
  return null;
end;
$$;
create trigger equipa_ferias_fecha_redistribuicao after update of estado on public.equipa_ferias
  for each row when (new.estado in ('recusado', 'cancelado')) execute function public.equipa_ferias_fecha_redistribuicao();

-- ============================================================ QUEM ACOMPANHA CADA CLIENTE HOJE
-- Coberturas a valer hoje: redistribuição aprovada, dentro das datas. No fim das datas tudo volta sozinho.
create function private.equipa_coberturas_hoje() returns table (client_id uuid, ausente_id uuid, para_user_id uuid)
language sql stable security definer set search_path = public as $$
  select i.client_id, r.ausente_id, i.para_user_id
    from public.equipa_redistribuicoes r
    join public.equipa_redistribuicao_itens i on i.redistribuicao_id = r.id
   where r.estado in ('aprovada', 'ativa')
     and (now() at time zone 'Europe/Lisbon')::date between r.inicio and r.fim;
$$;
-- client_managers, com quem está ausente trocado por quem o cobre.
create function private.equipa_gestores_hoje() returns table (client_id uuid, user_id uuid)
language sql stable security definer set search_path = public as $$
  select m.client_id, coalesce(h.para_user_id, m.user_id)
    from public.client_managers m
    left join private.equipa_coberturas_hoje() h on h.client_id = m.client_id and h.ausente_id = m.user_id;
$$;
create function private.equipa_gestor_hoje(p_client uuid, p_gestor uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce((select h.para_user_id from private.equipa_coberturas_hoje() h
                    where h.client_id = p_client and h.ausente_id = p_gestor limit 1), p_gestor);
$$;
revoke execute on function private.equipa_coberturas_hoje(), private.equipa_gestores_hoje(), private.equipa_gestor_hoje(uuid, uuid) from public;

-- ============================================================ FILA E AVISOS PASSAM A RESPEITAR A REDISTRIBUIÇÃO
-- Troca só os pedaços necessários na versão que estiver na base de dados. Se algum já não for igual, pára sem mudar nada.
do $do$
declare
  v_troca record; v_def text;
begin
  for v_troca in select * from (values
    -- Fila: os clientes de quem está ausente passam para quem os cobre.
    (1, 'public.leads_fila(uuid)', 'c.id in (select m.client_id from public.client_managers m where m.user_id = v_me)',
        'c.id in (select m.client_id from private.equipa_gestores_hoje() m where m.user_id = v_me)'),
    -- Na fila automática, quem cobre não recebe a base de dados desses clientes para ligar (só leads novas, marcadas,
    -- follow ups e as escolhidas à mão). Com o cliente escolhido no topo da Fila, aparece tudo como sempre.
    (2, 'public.leads_fila(uuid)', 'c.weekend_enabled as fds',
        'c.weekend_enabled as fds,
           (p_client is null and exists (select 1 from private.equipa_coberturas_hoje() h
                                          where h.client_id = c.id and h.para_user_id = v_me)) as coberto'),
    (3, 'public.leads_fila(uuid)', 'or (not c2.wa and (s.key in', 'or (not c2.coberto and not c2.wa and (s.key in'),
    (4, 'public.leads_fila(uuid)', 'or (c2.wa and s.position < 50', 'or (not c2.coberto and c2.wa and s.position < 50'),
    (5, 'public.leads_fila(uuid)', 'c.wa, c.fds, l.wa_status', 'c.wa, c.fds, c.coberto, l.wa_status'),
    (6, 'public.leads_fila(uuid)', 'or (b.auto and not b.wa and b.sbd', 'or (b.auto and not b.coberto and not b.wa and b.sbd'),
    (7, 'public.leads_fila(uuid)', 'or (b.auto and b.wa and b.sr < 2', 'or (b.auto and not b.coberto and b.wa and b.sr < 2'),
    (8, 'public.leads_fila_clientes_resumo()', 'c.id in (select m.client_id from public.client_managers m where m.user_id = v_me)',
        'c.id in (select m.client_id from private.equipa_gestores_hoje() m where m.user_id = v_me)'),
    -- Avisos de mensagens e de leads novas dos clientes: vão para quem os cobre.
    (9, 'private.leads_message_readers(uuid,text)', 'p.id in (select m.user_id from public.client_managers m where m.client_id = p_client_id)',
        'p.id in (select m.user_id from private.equipa_gestores_hoje() m where m.client_id = p_client_id)'),
    (10, 'private.leads_notification_payload(bigint)', 'm.id = c.manager_id and m.leads_status',
        'm.id = private.equipa_gestor_hoje(c.id, c.manager_id) and m.leads_status')
  ) t(n, f, de, para) order by n loop
    v_def := pg_get_functiondef(v_troca.f::regprocedure);
    if (length(v_def) - length(replace(v_def, v_troca.de, ''))) / length(v_troca.de) <> 1 then
      raise exception 'Troca % em %: o texto esperado não aparece exatamente uma vez.', v_troca.n, v_troca.f;
    end if;
    execute replace(v_def, v_troca.de, v_troca.para);
  end loop;
end;
$do$;

-- ============================================================ REDISTRIBUIÇÃO
-- Leads novas e chamadas dos últimos 30 dias por cliente ativo, para o peso. A função equipa-ferias chama-a sem sessão.
create function public.equipa_carga_clientes()
returns table (client_id uuid, nome text, gestores uuid[], novas bigint, chamadas bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null and not private.equipa_gere() then raise exception 'Sem acesso à gestão da equipa.'; end if;
  return query
  select c.id, c.name,
         array(select m.user_id from public.client_managers m where m.client_id = c.id order by m.position),
         (select count(*) from public.leads l where l.client_id = c.id and not coalesce(l.imported, false) and l.created_at >= now() - interval '30 days'),
         (select count(*) from public.lead_events e join public.leads l on l.id = e.lead_id
           where l.client_id = c.id and e.type = 'call' and e.created_at >= now() - interval '30 days')
    from public.clients c
   where c.leads_enabled and c.leads_status = 'ativo' and not coalesce(c.leads_internal, false);
end;
$$;

-- O admin aprova, com as trocas que tenha feito. p_itens: [{ "client_id": …, "para_user_id": … }]
create function public.equipa_redistribuicao_aprovar(p_id uuid, p_itens jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v public.equipa_redistribuicoes;
begin
  if not private.leads_is_admin() then raise exception 'Só o Fábio aprova a redistribuição de clientes.'; end if;
  select * into v from public.equipa_redistribuicoes where id = p_id for update;
  if v.id is null or v.estado <> 'sugerida' then raise exception 'Esta redistribuição já não está à espera de aprovação.'; end if;
  update public.equipa_redistribuicao_itens i set para_user_id = (x ->> 'para_user_id')::uuid
    from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) x
   where i.redistribuicao_id = p_id and i.client_id = (x ->> 'client_id')::uuid;
  if not exists (select 1 from public.equipa_redistribuicao_itens i where i.redistribuicao_id = p_id) then
    raise exception 'Não há clientes para passar.';
  end if;
  if exists (select 1 from public.equipa_redistribuicao_itens i where i.redistribuicao_id = p_id
              and (i.para_user_id = v.ausente_id
                   or not exists (select 1 from public.equipa_fichas f where f.user_id = i.para_user_id and f.ativo and f.funcao = 'gl')
                   or exists (select 1 from public.equipa_ferias x where x.user_id = i.para_user_id and x.estado = 'aprovado'
                                and x.inicio <= v.fim and x.fim >= v.inicio))) then
    raise exception 'Um dos clientes ficou com alguém que não está disponível nessas datas.';
  end if;
  update public.equipa_redistribuicoes set estado = 'aprovada', aprovada_por = auth.uid(), aprovada_em = now() where id = p_id;
  perform public.leads_audit('aprovar_redistribuicao', jsonb_build_object('redistribuicao_id', p_id));
end;
$$;

-- ============================================================ NÚMERO POR APROVAR
-- Como no bloco 1, sem os pedidos à espera de resposta a uma proposta, e com as redistribuições por aprovar (só admin).
create or replace function public.equipa_meu_acesso() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when f.user_id is null and not g.admin then null else jsonb_build_object(
           'nivel', f.nivel, 'funcao', f.funcao, 'tem_ficha', f.user_id is not null, 'gere', g.gere, 'admin', g.admin,
           'por_aprovar', case when g.gere then
               (select count(*) from public.equipa_ferias x join public.equipa_fichas p on p.user_id = x.user_id and p.ativo
                 where x.proposta_inicio is null
                   and ((x.estado = 'pedido' and (g.admin or x.user_id <> auth.uid())) or (g.admin and x.estado = 'excecao_pendente')))
             + (select count(*) from public.equipa_faltas x join public.equipa_fichas p on p.user_id = x.user_id and p.ativo
                 where x.estado = 'por_decidir' and (g.admin or x.user_id <> auth.uid()))
             + (select count(*) from public.equipa_ponto_dias x join public.equipa_fichas p on p.user_id = x.user_id and p.ativo
                 where x.estado_extra = 'por_justificar' and x.justificacao is not null and (g.admin or x.user_id <> auth.uid()))
             + (select count(*) from public.equipa_redistribuicoes r where g.admin and r.estado = 'sugerida'
                 and r.fim >= (now() at time zone 'Europe/Lisbon')::date
                 and exists (select 1 from public.equipa_redistribuicao_itens i where i.redistribuicao_id = r.id))
             else 0 end) end
    from (select private.equipa_gere() as gere, private.leads_is_admin() as admin) g
    left join public.equipa_fichas f on f.user_id = auth.uid() and f.ativo;
$$;

revoke execute on function public.equipa_ferias_fecha_redistribuicao() from public, anon, authenticated;
revoke execute on function public.equipa_carga_clientes(), public.equipa_redistribuicao_aprovar(uuid, jsonb) from public, anon;
grant execute on function public.equipa_carga_clientes() to authenticated, service_role;
grant execute on function public.equipa_redistribuicao_aprovar(uuid, jsonb) to authenticated;
