-- Módulo Equipa, bloco 5: documentos com leituras e assinaturas, entradas, saídas e corte de acessos.

-- ============================================================ FICHAS
-- A função, a saída e o estado da ficha são do Fábio: sem isto a gestão podia cortar alguém por fora do ecrã.
create or replace function public.equipa_fichas_guarda() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or private.leads_is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    if new.nivel <> 'colaborador' or new.funcao = 'admin' then raise exception 'Só o Fábio dá o nível Operações.'; end if;
    return new;
  end if;
  if new.nivel is distinct from old.nivel or new.user_id is distinct from old.user_id then
    raise exception 'Só o Fábio muda o nível de acesso.';
  end if;
  if (new.ativo, new.data_saida, new.funcao) is distinct from (old.ativo, old.data_saida, old.funcao) then raise exception 'Só o Fábio muda a função ou a saída de alguém.'; end if;
  if old.user_id = auth.uid() then raise exception 'A tua própria ficha é alterada pelo Fábio.'; end if;
  return new;
end;
$$;
alter table public.equipa_fichas add column formacao jsonb not null default '{}'::jsonb;

-- ============================================================ DOCUMENTOS
alter table public.equipa_documentos
  add column sha256 text,
  add column exige text check (exige in ('ler', 'assinar')),
  add column marcado_para date,
  add column arquivado_em timestamptz;
alter table public.equipa_documento_leituras add column nome_assinado text, add column sha256 text;

-- O ficheiro de um documento nunca muda: uma versão nova é uma linha nova e a anterior fica arquivada.
create function public.equipa_documentos_guarda() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if auth.uid() is not null and exists (select 1 from public.equipa_documento_leituras l where l.documento_id = old.id) then
      raise exception 'Este documento já foi lido ou assinado. Carrega uma versão nova em vez de o apagar.';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if (new.user_id, new.tipo, new.path, new.sha256, new.exige, new.titulo, new.carregado_por) is distinct from (old.user_id, old.tipo, old.path, old.sha256, old.exige, old.titulo, old.carregado_por) then
      raise exception 'O ficheiro de um documento não se muda. Carrega uma versão nova.';
    end if;
    return new;
  end if;
  if new.path is not null and split_part(new.path, '/', 1) <> coalesce(new.user_id::text, 'empresa') then raise exception 'O ficheiro está na pasta errada.'; end if;
  if new.user_id is null and (new.path is null or new.sha256 is null or new.exige is null) then raise exception 'Falta o ficheiro ou o que a equipa tem de fazer.'; end if;
  if new.user_id is not null then new.exige := null; end if;
  if auth.uid() is not null then new.carregado_por := auth.uid(); end if;
  new.estado := case when new.exige = 'assinar' then 'por_assinar' when new.exige = 'ler' then 'por_ler' when new.path is null then 'em_falta' when new.tipo = 'contrato' then 'assinado' else 'recebido' end;
  if new.tipo not in ('recibo', 'outro') then
    update public.equipa_documentos set arquivado_em = now() where user_id is not distinct from new.user_id and tipo = new.tipo and arquivado_em is null;
  end if;
  return new;
end;
$$;
create trigger equipa_documentos_guarda before insert or update or delete on public.equipa_documentos for each row execute function public.equipa_documentos_guarda();

-- Ler e assinar só pela função: ninguém escreve datas, nomes ou leituras de outra pessoa.
drop policy "equipa: marcar leitura própria" on public.equipa_documento_leituras;
drop policy "equipa: assinar leitura própria" on public.equipa_documento_leituras;
create function public.equipa_documento_confirmar(p_id uuid, p_nome text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v public.equipa_documentos; v_nome text; v_limpo text := lower(regexp_replace(trim(coalesce(p_nome, '')), '\s+', ' ', 'g'));
begin
  if not private.equipa_membro() then raise exception 'Só para a equipa OPERA.'; end if;
  select * into v from public.equipa_documentos where id = p_id and user_id is null and arquivado_em is null;
  if v.id is null then raise exception 'Este documento já não está ativo.'; end if;
  if v.exige = 'assinar' then
    select full_name into v_nome from public.profiles where id = auth.uid();
    if v_limpo <> lower(regexp_replace(trim(v_nome), '\s+', ' ', 'g')) then raise exception 'Escreve o teu nome como está no Leads: %.', v_nome; end if;
  end if;
  insert into public.equipa_documento_leituras (documento_id, user_id, assinado_em, nome_assinado, sha256)
  values (p_id, auth.uid(), case when v.exige = 'assinar' then now() end, case when v.exige = 'assinar' then v_nome end, v.sha256) on conflict do nothing;
end;
$$;

-- Os ficheiros não se substituem, e um que já foi lido ou assinado não se apaga.
create function private.equipa_ficheiro_fechado(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.equipa_documentos d join public.equipa_documento_leituras l on l.documento_id = d.id where d.path = p_path);
$$;
drop policy "equipa-documentos: gestão altera" on storage.objects;
drop policy "equipa-documentos: gestão apaga" on storage.objects;
create policy "equipa-documentos: gestão apaga" on storage.objects for delete to authenticated
  using (bucket_id = 'equipa-documentos' and (select private.equipa_gere()) and not private.equipa_ficheiro_fechado(name));

-- ============================================================ ENTRADAS
alter table public.equipa_passos add column chave text;
drop policy "equipa: gestão gere passos" on public.equipa_passos;
drop policy "equipa: ver passos" on public.equipa_passos;
create policy "equipa: ver passos" on public.equipa_passos for select to authenticated
  using ((user_id = (select auth.uid()) and processo = 'entrada') or (select private.equipa_gere()));

create function public.equipa_candidatos() returns table (user_id uuid, nome text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not private.equipa_gere() then raise exception 'Sem acesso à gestão da equipa.'; end if;
  return query select p.id, coalesce(p.full_name, p.email) from public.profiles p
   where (p.leads_role in ('admin', 'gestor') or p.role = 'equipa') and p.leads_status in ('ativo', 'convidado') and p.client_id is null
     and not exists (select 1 from public.equipa_fichas f where f.user_id = p.id) order by 2;
end;
$$;

create function public.equipa_entrada_criar(p_user uuid, p_funcao text, p_entrada date, p_contrato text, p_experimental date, p_nascimento date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.equipa_candidatos() c where c.user_id = p_user) then raise exception 'Esta pessoa ainda não tem convite do Leads ou já tem ficha.'; end if;
  if p_entrada is null then raise exception 'Escolhe o dia de entrada.'; end if;
  insert into public.equipa_fichas (user_id, funcao, nivel, data_entrada, tipo_contrato, fim_experimental, data_nascimento)
  values (p_user, p_funcao, case when p_funcao = 'operacoes' then 'operacoes' else 'colaborador' end, p_entrada, nullif(trim(p_contrato), ''), p_experimental, p_nascimento);
  insert into public.equipa_passos (user_id, processo, ordem, chave, passo)
  select p_user, 'entrada', row_number() over (order by o), c, t from (values
    (1, 'contrato', 'Contrato enviado à contabilidade'), (2, 'convite', 'Convite do Leads aceite'), (3, 'cloudtalk', 'CloudTalk configurado'),
    (4, 'whatsapp', 'Grupo de WhatsApp e daily'), (5, 'academia', 'Academia GL atribuída'), (6, 'exame', 'Exame médico de admissão'),
    (7, 'documentos', 'Documentos lidos e assinados'), (8, 'equipamento', 'Equipamento registado')) x(o, c, t) where c <> 'academia' or p_funcao = 'gl';
  perform public.leads_audit('equipa_entrada', jsonb_build_object('user_id', p_user));
end;
$$;

-- Nome de quem tem ficha, incluindo quem já saiu, e se já aceitou o convite e entrou no Leads.
create function public.equipa_convites() returns table (user_id uuid, nome text, entrou boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not private.equipa_gere() then raise exception 'Sem acesso à gestão da equipa.'; end if;
  return query select f.user_id, coalesce(p.full_name, p.email), u.last_sign_in_at is not null and p.leads_status <> 'convidado'
    from public.equipa_fichas f join public.profiles p on p.id = f.user_id join auth.users u on u.id = f.user_id;
end;
$$;

create function public.equipa_passo_marcar(p_id uuid, p_feito boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v public.equipa_passos;
begin
  if not private.equipa_gere() then raise exception 'Sem acesso à gestão da equipa.'; end if;
  select * into v from public.equipa_passos where id = p_id for update;
  if v.id is null then raise exception 'Passo não encontrado.'; end if;
  if v.user_id = auth.uid() and not private.leads_is_admin() then raise exception 'Os teus passos são marcados pelo Fábio.'; end if;
  if v.chave in ('convite', 'exame', 'documentos', 'equipamento', 'ferias', 'carteira') then raise exception 'Este passo fica feito sozinho.'; end if;
  update public.equipa_passos set feito_em = case when p_feito then now() end, feito_por = case when p_feito then auth.uid() end where id = p_id;
end;
$$;

-- ============================================================ SAÍDAS
create table public.equipa_saidas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.equipa_fichas(user_id) on delete cascade,
  ultimo_dia date not null,
  iniciada_por uuid references public.profiles(id) on delete set null,
  iniciada_em timestamptz not null default now(),
  anulada_em timestamptz,
  carteira_aprovada_em timestamptz,
  carteira_aprovada_por uuid references public.profiles(id) on delete set null,
  carteira_passada_em timestamptz,
  acessos_cortados_em timestamptz,
  erro text
);
create unique index equipa_saidas_ativa_idx on public.equipa_saidas(user_id) where anulada_em is null;
create table public.equipa_saida_itens (
  saida_id uuid not null references public.equipa_saidas(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  para_user_id uuid not null references public.equipa_fichas(user_id) on delete cascade,
  primary key (saida_id, client_id)
);
alter table public.equipa_saidas enable row level security;
alter table public.equipa_saida_itens enable row level security;
create policy "equipa: gestão vê saídas" on public.equipa_saidas for select to authenticated using ((select private.equipa_gere()));
create policy "equipa: gestão vê carteiras de saída" on public.equipa_saida_itens for select to authenticated using ((select private.equipa_gere()));

-- Começa a saída ou muda o último dia.
create function public.equipa_saida_iniciar(p_user uuid, p_ultimo_dia date) returns void
language plpgsql security definer set search_path = public as $$
declare v_f public.equipa_fichas; v_s public.equipa_saidas;
begin
  if not private.leads_is_admin() then raise exception 'Só o Fábio inicia uma saída.'; end if;
  select * into v_f from public.equipa_fichas where user_id = p_user for update;
  if v_f.user_id is null then raise exception 'Pessoa não encontrada.'; end if;
  if v_f.funcao = 'admin' or p_user = auth.uid() then raise exception 'O administrador não sai por aqui.'; end if;
  if p_ultimo_dia is null or p_ultimo_dia < (now() at time zone 'Europe/Lisbon')::date then raise exception 'O último dia tem de ser de hoje em diante.'; end if;
  select * into v_s from public.equipa_saidas where user_id = p_user and anulada_em is null;
  if v_s.acessos_cortados_em is not null then raise exception 'Os acessos desta pessoa já foram cortados.'; end if;
  if v_s.id is not null then update public.equipa_saidas set ultimo_dia = p_ultimo_dia where id = v_s.id;
  else
    insert into public.equipa_saidas (user_id, ultimo_dia, iniciada_por) values (p_user, p_ultimo_dia, auth.uid());
    insert into public.equipa_passos (user_id, processo, ordem, chave, passo) values
      (p_user, 'saida', 1, 'ferias', 'Último dia e férias por gozar calculados'), (p_user, 'saida', 2, 'carteira', 'Carteira passada de vez, por peso'),
      (p_user, 'saida', 3, 'clientes', 'Clientes avisados com o novo nome'), (p_user, 'saida', 4, 'acessos', 'Acessos cortados: Leads, CloudTalk, WhatsApp'),
      (p_user, 'saida', 5, 'devolvido', 'Equipamento devolvido'), (p_user, 'saida', 6, 'contabilidade', 'Contabilidade avisada para as contas finais'),
      (p_user, 'saida', 7, 'pasta', 'Pasta arquivada pelo prazo legal');
  end if;
  update public.equipa_fichas set data_saida = p_ultimo_dia where user_id = p_user;
  perform public.leads_audit('equipa_saida', jsonb_build_object('user_id', p_user, 'ultimo_dia', p_ultimo_dia));
end;
$$;

-- Passa os clientes de vez. Se houver um problema, fica escrito e o corte de acessos não para.
create function private.equipa_saida_passar(p_saida uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v public.equipa_saidas; c record; v_ids uuid[];
begin
  select * into v from public.equipa_saidas where id = p_saida for update;
  if v.carteira_aprovada_em is null or v.carteira_passada_em is not null then return; end if;
  perform set_config('opera.leads_rpc', 'on', true);
  for c in select m.client_id, m.position, i.para_user_id from public.client_managers m left join public.equipa_saida_itens i on i.saida_id = v.id and i.client_id = m.client_id where m.user_id = v.user_id loop
    delete from public.client_managers where client_id = c.client_id and user_id = v.user_id;
    if c.para_user_id is not null then
      insert into public.client_managers (client_id, user_id, position) values (c.client_id, c.para_user_id, c.position) on conflict (client_id, user_id) do nothing;
    end if;
    select array_agg(user_id order by position, user_id) into v_ids from public.client_managers where client_id = c.client_id;
    update public.clients set manager_id = v_ids[1] where id = c.client_id;
  end loop;
  update public.equipa_saidas set carteira_passada_em = now(), erro = null where id = v.id;
exception when others then
  update public.equipa_saidas set erro = left(sqlerrm, 300) where id = p_saida;
end;
$$;

-- O Fábio aprova quem fica com cada cliente. Vale às 19h do último dia; se já passou, vale logo.
-- p_itens: [{ "client_id": …, "para_user_id": … }]
create function public.equipa_saida_carteira(p_user uuid, p_itens jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v public.equipa_saidas;
begin
  if not private.leads_is_admin() then raise exception 'Só o Fábio aprova a passagem de clientes.'; end if;
  select * into v from public.equipa_saidas where user_id = p_user and anulada_em is null for update;
  if v.id is null then raise exception 'Esta pessoa não tem uma saída a decorrer.'; end if;
  if v.carteira_passada_em is not null then raise exception 'A carteira já foi passada.'; end if;
  delete from public.equipa_saida_itens where saida_id = v.id;
  insert into public.equipa_saida_itens (saida_id, client_id, para_user_id)
  select v.id, (x ->> 'client_id')::uuid, (x ->> 'para_user_id')::uuid from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) x;
  if exists (select 1 from public.equipa_saida_itens i where i.saida_id = v.id
              and (i.para_user_id = p_user or not exists (select 1 from public.client_managers m where m.client_id = i.client_id and m.user_id = p_user)
                   or not exists (select 1 from public.equipa_fichas f join public.profiles p on p.id = f.user_id where f.user_id = i.para_user_id and f.ativo and f.funcao = 'gl' and p.leads_status = 'ativo' and p.leads_role = 'gestor')
                   or exists (select 1 from public.equipa_saidas s where s.user_id = i.para_user_id and s.anulada_em is null))) then
    raise exception 'Um dos clientes ficou com alguém que não o pode receber.';
  end if;
  if exists (select 1 from public.client_managers m join public.clients c on c.id = m.client_id and c.leads_enabled and c.leads_status = 'ativo'
              where m.user_id = p_user and not exists (select 1 from public.equipa_saida_itens i where i.saida_id = v.id and i.client_id = m.client_id)
                and not exists (select 1 from public.client_managers o where o.client_id = m.client_id and o.user_id <> p_user)) then
    raise exception 'Há clientes sem ninguém escolhido.';
  end if;
  if exists (select 1 from (select i.para_user_id as u, i.client_id as c from public.equipa_saida_itens i where i.saida_id = v.id
                            union select m.user_id, m.client_id from public.client_managers m) t
               join public.clients c on c.id = t.c and c.leads_enabled and c.leads_status = 'ativo'
              where t.u in (select i.para_user_id from public.equipa_saida_itens i where i.saida_id = v.id) group by t.u having count(*) > 8) then
    raise exception 'Alguém ficaria com mais de 8 clientes, que é o máximo.';
  end if;
  update public.equipa_saidas set carteira_aprovada_em = now(), carteira_aprovada_por = auth.uid(), erro = null where id = v.id;
  perform public.leads_audit('equipa_saida_carteira', jsonb_build_object('user_id', p_user));
  if v.acessos_cortados_em is not null then perform private.equipa_saida_passar(v.id); end if;
end;
$$;

-- Anula a saída. Se os acessos já foram cortados, devolve-os; os clientes já passados ficam com quem estão.
create function public.equipa_saida_anular(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v public.equipa_saidas;
begin
  if not private.leads_is_admin() then raise exception 'Só o Fábio anula uma saída.'; end if;
  select * into v from public.equipa_saidas where user_id = p_user and anulada_em is null for update;
  if v.id is null then raise exception 'Esta pessoa não tem uma saída a decorrer.'; end if;
  update public.equipa_saidas set anulada_em = now() where id = v.id;
  delete from public.equipa_passos where user_id = p_user and processo = 'saida';
  update public.equipa_fichas set ativo = true, data_saida = null where user_id = p_user;
  if v.acessos_cortados_em is not null then
    perform set_config('opera.leads_rpc', 'on', true);
    update public.profiles set leads_status = 'ativo' where id = p_user;
    update auth.users set banned_until = null where id = p_user;
  end if;
  perform public.leads_audit('equipa_saida_anulada', jsonb_build_object('user_id', p_user));
end;
$$;

-- Às 19h do último dia, hora de Lisboa. p_agora existe para se poder testar.
create function private.equipa_saidas_cortar(p_agora timestamptz default now()) returns integer
language plpgsql security definer set search_path = public as $$
declare v record; n integer := 0;
begin
  for v in select s.id, s.user_id from public.equipa_saidas s where s.anulada_em is null and s.acessos_cortados_em is null
              and (s.ultimo_dia + time '19:00') at time zone 'Europe/Lisbon' <= p_agora for update loop
    perform set_config('opera.leads_rpc', 'on', true);
    update public.profiles set leads_status = 'desativado' where id = v.user_id;
    update public.leads set owner_user_id = null where owner_user_id = v.user_id;
    update public.equipa_fichas set ativo = false where user_id = v.user_id;
    -- A conta deixa de poder entrar em todo o OPERA OS, e as sessões abertas acabam.
    update auth.users set banned_until = now() + interval '100 years' where id = v.user_id;
    delete from auth.sessions where user_id = v.user_id;
    delete from public.push_subscriptions where user_id = v.user_id;
    update public.equipa_saidas set acessos_cortados_em = now() where id = v.id;
    perform private.equipa_saida_passar(v.id);
    perform public.leads_audit('desativar_utilizador', jsonb_build_object('user_id', v.user_id, 'motivo', 'saida'));
    n := n + 1;
  end loop;
  return n;
end;
$$;
select cron.schedule('equipa-saidas', '*/15 * * * *', 'select private.equipa_saidas_cortar()');

revoke execute on function public.equipa_documentos_guarda(), private.equipa_saida_passar(uuid), private.equipa_saidas_cortar(timestamptz) from public, anon, authenticated;
revoke execute on function public.equipa_documento_confirmar(uuid, text), public.equipa_candidatos(), public.equipa_entrada_criar(uuid, text, date, text, date, date), public.equipa_convites(),
  public.equipa_passo_marcar(uuid, boolean), public.equipa_saida_iniciar(uuid, date), public.equipa_saida_carteira(uuid, jsonb), public.equipa_saida_anular(uuid) from public, anon;
grant execute on function public.equipa_documento_confirmar(uuid, text), public.equipa_candidatos(), public.equipa_entrada_criar(uuid, text, date, text, date, date), public.equipa_convites(),
  public.equipa_passo_marcar(uuid, boolean), public.equipa_saida_iniciar(uuid, date), public.equipa_saida_carteira(uuid, jsonb), public.equipa_saida_anular(uuid) to authenticated;
grant execute on function private.equipa_ficheiro_fechado(text) to authenticated;
