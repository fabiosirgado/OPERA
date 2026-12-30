-- Módulo Equipa do OPERA Leads: ponto, férias, faltas, calendário, documentos, entradas e saídas.
-- Só cria objetos novos (prefixo equipa_). Não altera tabelas existentes.

-- 1. Ficha do colaborador: a fonte de quem é da equipa e do nível de acesso ao módulo.
create table public.equipa_fichas (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  funcao text not null check (funcao in ('gl','closer','operacoes','admin','outro')),
  nivel text not null default 'colaborador' check (nivel in ('colaborador','operacoes')),
  data_entrada date,
  data_saida date,
  tipo_contrato text,
  fim_experimental date,
  data_nascimento date,
  dias_ferias_ano integer not null default 22 check (dias_ferias_ano >= 0),
  hora_inicio time not null default '09:30',
  hora_fim time not null default '18:30',
  almoco_min integer not null default 60 check (almoco_min >= 0),
  equipamento jsonb not null default '{}'::jsonb,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.equipa_fichas is 'Ficha de cada colaborador da OPERA. nivel=operacoes dá gestão do módulo Equipa (Assistente de Operações).';

-- Funções de permissão (mesmo padrão das private.leads_*).
create or replace function private.equipa_membro() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.equipa_fichas f where f.user_id = (select auth.uid()) and f.ativo);
$$;

create or replace function private.equipa_gere() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select private.leads_is_admin()
      or (coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
          and exists (select 1 from public.equipa_fichas f
                      where f.user_id = (select auth.uid()) and f.ativo and f.nivel = 'operacoes'));
$$;

-- 2. Filhos menores (dia extra no aniversário). Só o próprio e o admin veem.
create table public.equipa_filhos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.equipa_fichas(user_id) on delete cascade,
  primeiro_nome text not null,
  data_nascimento date not null
);
create index equipa_filhos_user_idx on public.equipa_filhos(user_id);

-- 3. Férias.
create table public.equipa_ferias (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.equipa_fichas(user_id) on delete cascade,
  inicio date not null,
  fim date not null,
  dias_uteis integer not null check (dias_uteis > 0),
  estado text not null default 'pedido' check (estado in ('pedido','aprovado','recusado','cancelado','excecao_pendente')),
  semaforo text not null default 'verde' check (semaforo in ('verde','vermelho')),
  motivos_vermelho jsonb not null default '[]'::jsonb,
  nota text,
  pedido_em timestamptz not null default now(),
  decidido_por uuid references public.profiles(id),
  decidido_em timestamptz,
  check (fim >= inicio)
);
create index equipa_ferias_user_idx on public.equipa_ferias(user_id, inicio);
create index equipa_ferias_datas_idx on public.equipa_ferias(inicio, fim) where estado in ('pedido','aprovado','excecao_pendente');

-- 4. Faltas: motivo escrito obrigatório, comprovativo opcional.
create table public.equipa_faltas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.equipa_fichas(user_id) on delete cascade,
  dia date not null,
  hora_inicio time,
  hora_fim time,
  tipo text not null default 'outro' check (tipo in ('doenca','familia','consulta','outro')),
  motivo text not null check (length(btrim(motivo)) > 0),
  comprovativo_path text,
  estado text not null default 'por_decidir' check (estado in ('por_decidir','justificada','injustificada','comprovativo_pedido')),
  registada_por uuid references public.profiles(id),
  decidido_por uuid references public.profiles(id),
  decidido_em timestamptz,
  created_at timestamptz not null default now()
);
create index equipa_faltas_user_idx on public.equipa_faltas(user_id, dia);

-- 5. Redistribuição temporária de clientes (férias, faltas, saídas). Só o admin aprova.
create table public.equipa_redistribuicoes (
  id uuid primary key default gen_random_uuid(),
  origem text not null check (origem in ('ferias','falta','saida')),
  ferias_id uuid references public.equipa_ferias(id) on delete cascade,
  falta_id uuid references public.equipa_faltas(id) on delete cascade,
  ausente_id uuid not null references public.equipa_fichas(user_id) on delete cascade,
  inicio date not null,
  fim date not null,
  estado text not null default 'sugerida' check (estado in ('sugerida','aprovada','ativa','terminada','cancelada')),
  aprovada_por uuid references public.profiles(id),
  aprovada_em timestamptz,
  created_at timestamptz not null default now(),
  check (fim >= inicio)
);
create index equipa_redist_ausente_idx on public.equipa_redistribuicoes(ausente_id, inicio);

create table public.equipa_redistribuicao_itens (
  redistribuicao_id uuid not null references public.equipa_redistribuicoes(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  para_user_id uuid not null references public.equipa_fichas(user_id),
  peso numeric not null default 0,
  primary key (redistribuicao_id, client_id)
);
create index equipa_redist_itens_para_idx on public.equipa_redistribuicao_itens(para_user_id);

-- 6. Ponto: dia fechado, intervalos, confirmação mensal e pedidos de horas a mais.
create table public.equipa_ponto_dias (
  user_id uuid not null references public.equipa_fichas(user_id) on delete cascade,
  dia date not null,
  inicio timestamptz,
  fim timestamptz,
  trabalho_min integer not null default 0,
  pausa_min integer not null default 0,
  almoco_min integer not null default 0,
  fora_leads_min integer not null default 0,
  extra_min integer not null default 0,
  atraso boolean not null default false,
  estado_extra text check (estado_extra in ('por_justificar','aceite','nao_autorizado','pedido')),
  justificacao text,
  decidido_por uuid references public.profiles(id),
  decidido_em timestamptz,
  primary key (user_id, dia)
);

create table public.equipa_ponto_intervalos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.equipa_fichas(user_id) on delete cascade,
  dia date not null,
  inicio timestamptz not null,
  fim timestamptz not null,
  tipo text not null check (tipo in ('trabalho','atividade','fora_leads','pausa','almoco')),
  origem text not null default 'auto' check (origem in ('auto','colaborador','calendario')),
  descricao text,
  check (fim > inicio)
);
create index equipa_ponto_int_idx on public.equipa_ponto_intervalos(user_id, dia);

create table public.equipa_ponto_meses (
  user_id uuid not null references public.equipa_fichas(user_id) on delete cascade,
  mes date not null check (extract(day from mes) = 1),
  confirmado_em timestamptz not null default now(),
  primary key (user_id, mes)
);

create table public.equipa_horas_pedidos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.equipa_fichas(user_id) on delete cascade,
  dia date not null,
  minutos integer not null check (minutos > 0),
  motivo text not null,
  compensacao text not null default 'tempo' check (compensacao in ('tempo','pagamento')),
  pedido_por uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index equipa_horas_pedidos_idx on public.equipa_horas_pedidos(user_id, dia);

-- 7. Atividades de equipa (calendário) e convidados.
create table public.equipa_atividades (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  inicio timestamptz not null,
  fim timestamptz not null,
  recorrencia text,
  todos boolean not null default false,
  google_event_id text,
  cancelada boolean not null default false,
  criada_por uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  check (fim > inicio)
);
create index equipa_atividades_inicio_idx on public.equipa_atividades(inicio);

create table public.equipa_atividade_convidados (
  atividade_id uuid not null references public.equipa_atividades(id) on delete cascade,
  user_id uuid not null references public.equipa_fichas(user_id) on delete cascade,
  resposta text not null default 'pendente' check (resposta in ('pendente','aceitou','recusou','talvez')),
  primary key (atividade_id, user_id)
);

-- 8. Documentos (da pessoa ou da empresa quando user_id é nulo), leituras e passos de entrada/saída.
create table public.equipa_documentos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.equipa_fichas(user_id) on delete cascade,
  tipo text not null,
  titulo text not null,
  path text,
  validade date,
  estado text not null default 'em_falta' check (estado in ('em_falta','recebido','por_assinar','assinado','por_ler','lido')),
  carregado_por uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index equipa_documentos_user_idx on public.equipa_documentos(user_id);

create table public.equipa_documento_leituras (
  documento_id uuid not null references public.equipa_documentos(id) on delete cascade,
  user_id uuid not null references public.equipa_fichas(user_id) on delete cascade,
  lido_em timestamptz not null default now(),
  assinado_em timestamptz,
  primary key (documento_id, user_id)
);

create table public.equipa_passos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.equipa_fichas(user_id) on delete cascade,
  processo text not null check (processo in ('entrada','saida')),
  ordem integer not null,
  passo text not null,
  feito_em timestamptz,
  feito_por uuid references public.profiles(id),
  unique (user_id, processo, ordem)
);

-- 9. Regras do módulo, ausências do admin e ligação ao Google (o token fica em segredo da função, não aqui).
create table public.equipa_config (
  id integer primary key default 1 check (id = 1),
  margem_extra_min integer not null default 30,
  tolerancia_atraso_min integer not null default 10,
  gl_max_ferias_simultaneas integer not null default 1,
  max_dias_uteis_seguidos integer not null default 10,
  verao_max_dias_uteis integer not null default 10,
  antecedencia_semana_dias integer not null default 30,
  antecedencia_solto_dias_uteis integer not null default 5,
  fecho_mes_dias_uteis integer not null default 5,
  google_calendar_id text,
  google_ligado_em timestamptz,
  google_ligado_por uuid references public.profiles(id)
);
insert into public.equipa_config (id) values (1);

create table public.equipa_admin_ausencias (
  id uuid primary key default gen_random_uuid(),
  inicio date not null,
  fim date not null,
  created_at timestamptz not null default now(),
  check (fim >= inicio)
);

-- Permissões linha a linha.
alter table public.equipa_fichas enable row level security;
alter table public.equipa_filhos enable row level security;
alter table public.equipa_ferias enable row level security;
alter table public.equipa_faltas enable row level security;
alter table public.equipa_redistribuicoes enable row level security;
alter table public.equipa_redistribuicao_itens enable row level security;
alter table public.equipa_ponto_dias enable row level security;
alter table public.equipa_ponto_intervalos enable row level security;
alter table public.equipa_ponto_meses enable row level security;
alter table public.equipa_horas_pedidos enable row level security;
alter table public.equipa_atividades enable row level security;
alter table public.equipa_atividade_convidados enable row level security;
alter table public.equipa_documentos enable row level security;
alter table public.equipa_documento_leituras enable row level security;
alter table public.equipa_passos enable row level security;
alter table public.equipa_config enable row level security;
alter table public.equipa_admin_ausencias enable row level security;

-- Fichas: o próprio vê a sua; a gestão vê e gere todas.
create policy "equipa: ver a própria ficha ou gerir" on public.equipa_fichas for select to authenticated
  using (user_id = (select auth.uid()) or (select private.equipa_gere()));
create policy "equipa: gestão cria fichas" on public.equipa_fichas for insert to authenticated
  with check ((select private.equipa_gere()));
create policy "equipa: gestão altera fichas" on public.equipa_fichas for update to authenticated
  using ((select private.equipa_gere())) with check ((select private.equipa_gere()));
create policy "equipa: admin apaga fichas" on public.equipa_fichas for delete to authenticated
  using ((select private.leads_is_admin()));

-- Filhos: só o próprio e o admin.
create policy "equipa: filhos do próprio ou admin" on public.equipa_filhos for all to authenticated
  using (user_id = (select auth.uid()) or (select private.leads_is_admin()))
  with check (user_id = (select auth.uid()) or (select private.leads_is_admin()));

-- Férias: o próprio pede e vê; a gestão vê e decide.
create policy "equipa: ver férias próprias ou gerir" on public.equipa_ferias for select to authenticated
  using (user_id = (select auth.uid()) or (select private.equipa_gere()));
create policy "equipa: pedir férias" on public.equipa_ferias for insert to authenticated
  with check ((user_id = (select auth.uid()) and estado = 'pedido' and (select private.equipa_membro()))
              or (select private.equipa_gere()));
create policy "equipa: gestão decide férias" on public.equipa_ferias for update to authenticated
  using ((select private.equipa_gere())) with check ((select private.equipa_gere()));
create policy "equipa: cancelar pedido próprio" on public.equipa_ferias for update to authenticated
  using (user_id = (select auth.uid()) and estado = 'pedido')
  with check (user_id = (select auth.uid()) and estado = 'cancelado');

-- Faltas.
create policy "equipa: ver faltas próprias ou gerir" on public.equipa_faltas for select to authenticated
  using (user_id = (select auth.uid()) or (select private.equipa_gere()));
create policy "equipa: avisar falta" on public.equipa_faltas for insert to authenticated
  with check ((user_id = (select auth.uid()) and estado = 'por_decidir' and (select private.equipa_membro()))
              or (select private.equipa_gere()));
create policy "equipa: gestão decide faltas" on public.equipa_faltas for update to authenticated
  using ((select private.equipa_gere())) with check ((select private.equipa_gere()));

-- Redistribuições: a equipa OPERA vê; só o admin cria, aprova e altera.
create policy "equipa: ver redistribuições" on public.equipa_redistribuicoes for select to authenticated
  using ((select private.leads_is_opera()) or (select private.equipa_gere()));
create policy "equipa: admin gere redistribuições" on public.equipa_redistribuicoes for all to authenticated
  using ((select private.leads_is_admin())) with check ((select private.leads_is_admin()));
create policy "equipa: ver itens de redistribuição" on public.equipa_redistribuicao_itens for select to authenticated
  using ((select private.leads_is_opera()) or (select private.equipa_gere()));
create policy "equipa: admin gere itens de redistribuição" on public.equipa_redistribuicao_itens for all to authenticated
  using ((select private.leads_is_admin())) with check ((select private.leads_is_admin()));

-- Ponto: o próprio vê o seu; a gestão vê e decide. As correções do colaborador entram por função.
create policy "equipa: ver ponto próprio ou gerir" on public.equipa_ponto_dias for select to authenticated
  using (user_id = (select auth.uid()) or (select private.equipa_gere()));
create policy "equipa: gestão decide ponto" on public.equipa_ponto_dias for update to authenticated
  using ((select private.equipa_gere())) with check ((select private.equipa_gere()));
create policy "equipa: ver intervalos próprios ou gerir" on public.equipa_ponto_intervalos for select to authenticated
  using (user_id = (select auth.uid()) or (select private.equipa_gere()));
create policy "equipa: ver confirmação do mês" on public.equipa_ponto_meses for select to authenticated
  using (user_id = (select auth.uid()) or (select private.equipa_gere()));
create policy "equipa: confirmar o próprio mês" on public.equipa_ponto_meses for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.equipa_membro()));
create policy "equipa: ver pedidos de horas" on public.equipa_horas_pedidos for select to authenticated
  using (user_id = (select auth.uid()) or (select private.equipa_gere()));
create policy "equipa: gestão pede horas" on public.equipa_horas_pedidos for insert to authenticated
  with check ((select private.equipa_gere()) and pedido_por = (select auth.uid()));
create policy "equipa: gestão anula pedido de horas" on public.equipa_horas_pedidos for delete to authenticated
  using ((select private.equipa_gere()));

-- Calendário: a equipa vê; a gestão agenda; cada um responde ao seu convite.
create policy "equipa: ver atividades" on public.equipa_atividades for select to authenticated
  using ((select private.equipa_membro()) or (select private.equipa_gere()));
create policy "equipa: gestão agenda" on public.equipa_atividades for all to authenticated
  using ((select private.equipa_gere())) with check ((select private.equipa_gere()));
create policy "equipa: ver convidados" on public.equipa_atividade_convidados for select to authenticated
  using ((select private.equipa_membro()) or (select private.equipa_gere()));
create policy "equipa: gestão gere convidados" on public.equipa_atividade_convidados for all to authenticated
  using ((select private.equipa_gere())) with check ((select private.equipa_gere()));
create policy "equipa: responder ao próprio convite" on public.equipa_atividade_convidados for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Documentos: o próprio vê os seus e os da empresa; a gestão vê e gere todos.
create policy "equipa: ver documentos" on public.equipa_documentos for select to authenticated
  using (user_id = (select auth.uid())
         or (user_id is null and (select private.equipa_membro()))
         or (select private.equipa_gere()));
create policy "equipa: gestão gere documentos" on public.equipa_documentos for all to authenticated
  using ((select private.equipa_gere())) with check ((select private.equipa_gere()));
create policy "equipa: ver leituras" on public.equipa_documento_leituras for select to authenticated
  using (user_id = (select auth.uid()) or (select private.equipa_gere()));
create policy "equipa: marcar leitura própria" on public.equipa_documento_leituras for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.equipa_membro()));
create policy "equipa: assinar leitura própria" on public.equipa_documento_leituras for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "equipa: ver passos" on public.equipa_passos for select to authenticated
  using (user_id = (select auth.uid()) or (select private.equipa_gere()));
create policy "equipa: gestão gere passos" on public.equipa_passos for all to authenticated
  using ((select private.equipa_gere())) with check ((select private.equipa_gere()));

-- Regras e ausências do admin: a equipa lê as regras; só o admin altera.
create policy "equipa: ler regras" on public.equipa_config for select to authenticated
  using ((select private.equipa_membro()) or (select private.equipa_gere()));
create policy "equipa: admin altera regras" on public.equipa_config for update to authenticated
  using ((select private.leads_is_admin())) with check ((select private.leads_is_admin()));
create policy "equipa: ver ausências do admin" on public.equipa_admin_ausencias for select to authenticated
  using ((select private.equipa_membro()) or (select private.equipa_gere()));
create policy "equipa: admin gere as suas ausências" on public.equipa_admin_ausencias for all to authenticated
  using ((select private.leads_is_admin())) with check ((select private.leads_is_admin()));

-- Pasta privada para os documentos da equipa: <user_id>/ficheiro (ou empresa/ficheiro).
insert into storage.buckets (id, name, public) values ('equipa-documentos', 'equipa-documentos', false)
  on conflict (id) do nothing;
create policy "equipa-documentos: ler os próprios ou gerir" on storage.objects for select to authenticated
  using (bucket_id = 'equipa-documentos'
         and ((storage.foldername(name))[1] = (select auth.uid())::text
              or ((storage.foldername(name))[1] = 'empresa' and (select private.equipa_membro()))
              or (select private.equipa_gere())));
create policy "equipa-documentos: carregar na própria pasta ou gerir" on storage.objects for insert to authenticated
  with check (bucket_id = 'equipa-documentos'
              and (((storage.foldername(name))[1] = (select auth.uid())::text and (select private.equipa_membro()))
                   or (select private.equipa_gere())));
create policy "equipa-documentos: gestão altera" on storage.objects for update to authenticated
  using (bucket_id = 'equipa-documentos' and (select private.equipa_gere()))
  with check (bucket_id = 'equipa-documentos' and (select private.equipa_gere()));
create policy "equipa-documentos: gestão apaga" on storage.objects for delete to authenticated
  using (bucket_id = 'equipa-documentos' and (select private.equipa_gere()));
