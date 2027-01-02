-- Dados fictícios do módulo Equipa, SÓ para o projeto de testes (opera-testes). Pode correr-se outra vez: repõe tudo.
-- As contas novas ficam com a palavra passe das outras contas de teste (copiada já cifrada).
-- A falta e a formação ficam no dia em que se corre.
do $$
declare v_pass text; v_novo record; v_id uuid;
begin
  select encrypted_password into v_pass from auth.users where email = 'teste.gestor@example.com';
  if v_pass is null then raise exception 'Isto só corre no projeto de testes.'; end if;
  for v_novo in select * from (values ('teste.operacoes@example.com', 'Olga Operações'), ('teste.gl2@example.com', 'Guida Leads'),
                                      ('teste.closer@example.com', 'Clara Closer')) t(email, nome) loop
    if exists (select 1 from auth.users where email = v_novo.email) then continue; end if;
    v_id := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                            created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_novo.email, v_pass, now(),
            '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', v_novo.nome), now(), now(), '', '', '', '');
    insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
    values (v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', v_novo.email, 'email_verified', true), 'email', now(), now());
  end loop;
end $$;

-- Como em produção: a pessoa de Operações tem role 'equipa' e nenhum papel no Leads.
update public.profiles set role = 'equipa' where email = 'teste.operacoes@example.com';

-- A Guida é Gestora de Leads, com um cliente seu.
update public.profiles set leads_role = 'gestor' where email = 'teste.gl2@example.com' and leads_role is null;
insert into public.clients (name, color, inbox_alias, leads_enabled) select 'Cliente da Guida', '#3B6FE0', 'guida-teste', true
 where not exists (select 1 from public.clients where name = 'Cliente da Guida');
insert into public.client_managers (client_id, user_id, position)
select c.id, p.id, 0 from public.clients c, public.profiles p where c.name = 'Cliente da Guida' and p.email = 'teste.gl2@example.com' on conflict do nothing;
update public.clients set manager_id = (select id from public.profiles where email = 'teste.gl2@example.com') where name = 'Cliente da Guida';

delete from public.equipa_atividades where id::text like '00000000-0000-4000-a000-%';
delete from public.equipa_fichas where user_id in (select id from public.profiles where email in
  ('teste.operacoes@example.com', 'teste.gl2@example.com', 'teste.closer@example.com', 'teste.gestor@example.com'));

insert into public.equipa_fichas (user_id, funcao, nivel, data_entrada, data_nascimento)
select p.id, t.funcao, t.nivel, t.entrada::date, t.nasc::date
  from (values ('teste.gestor@example.com', 'gl', 'colaborador', '2026-10-01', '1994-06-03'),
               ('teste.gl2@example.com', 'gl', 'colaborador', '2026-10-01', '1996-05-10'),
               ('teste.closer@example.com', 'closer', 'colaborador', '2026-11-02', '1992-03-15'),
               ('teste.operacoes@example.com', 'operacoes', 'operacoes', '2026-11-02', '1990-10-20')) t(email, funcao, nivel, entrada, nasc)
  join public.profiles p on p.email = t.email;

insert into public.equipa_filhos (id, user_id, primeiro_nome, data_nascimento)
select '00000000-0000-4000-a000-000000000001', id, 'Filho Teste', '2019-02-12' from public.profiles where email = 'teste.gl2@example.com';

insert into public.equipa_ferias (id, user_id, inicio, fim, dias_uteis, semaforo, motivos_vermelho, pedido_em)
select t.id::uuid, p.id, t.inicio::date, t.fim::date, t.dias, t.cor, t.motivos::jsonb, now() - t.ha::interval
  from (values ('00000000-0000-4000-a000-000000000011', 'teste.gl2@example.com', '2027-08-09', '2027-08-20', 10, 'verde', '[]', '2 days'),
               ('00000000-0000-4000-a000-000000000012', 'teste.gestor@example.com', '2027-08-16', '2027-08-20', 5, 'vermelho', '["Coincide com as férias de outro Gestor de Leads."]', '1 day'),
               ('00000000-0000-4000-a000-000000000013', 'teste.operacoes@example.com', '2027-09-13', '2027-09-17', 5, 'verde', '[]', '2 days')) t(id, email, inicio, fim, dias, cor, motivos, ha)
  join public.profiles p on p.email = t.email;

insert into public.equipa_faltas (id, user_id, dia, hora_inicio, hora_fim, motivo)
select '00000000-0000-4000-a000-000000000021', id, (now() at time zone 'Europe/Lisbon')::date, '09:30', '13:00', 'Assunto pessoal, aviso dado ontem.'
  from public.profiles where email = 'teste.closer@example.com';

insert into public.equipa_redistribuicoes (id, origem, ferias_id, ausente_id, inicio, fim)
select '00000000-0000-4000-a000-000000000031', 'ferias', '00000000-0000-4000-a000-000000000011', id, '2027-08-09', '2027-08-20'
  from public.profiles where email = 'teste.gl2@example.com';

insert into public.equipa_ponto_dias (user_id, dia, trabalho_min)
select id, '2026-12-02', 480 from public.profiles where email in ('teste.gl2@example.com', 'teste.operacoes@example.com');
insert into public.equipa_ponto_intervalos (user_id, dia, inicio, fim, tipo)
select id, '2026-12-02', '2026-12-02 09:30+00', '2026-12-02 13:00+00', 'trabalho' from public.profiles where email = 'teste.gl2@example.com';
insert into public.equipa_ponto_meses (user_id, mes)
select id, (date_trunc('month', now() at time zone 'Europe/Lisbon') - interval '1 month')::date from public.profiles
 where email in ('teste.gl2@example.com', 'teste.operacoes@example.com');

-- Ponto de 29 de dezembro de 2026: dois Gestores de Leads com horas a mais, a Assistente também, e a closer que se
-- esqueceu de terminar o dia. O dia é fechado pela função equipa-ponto quando alguém abre a app.
insert into public.equipa_fichas (user_id, funcao, nivel, data_entrada)
select id, 'admin', 'colaborador', '2025-01-01' from public.profiles where email = 'teste.admin@example.com' on conflict do nothing;
insert into public.equipa_sinais (user_id, inicio, fim)
select p.id, t.a::timestamptz, t.b::timestamptz from (values
  ('teste.gestor@example.com', '2026-11-26 09:28+00', '2026-11-26 13:00+00'), ('teste.gestor@example.com', '2026-11-26 14:00+00', '2026-11-26 18:30+00'),
  ('teste.gestor@example.com', '2026-12-29 09:26+00', '2026-12-29 13:00+00'), ('teste.gestor@example.com', '2026-12-29 14:02+00', '2026-12-29 16:10+00'),
  ('teste.gestor@example.com', '2026-12-29 16:50+00', '2026-12-29 19:50+00'), ('teste.gl2@example.com', '2026-12-29 09:00+00', '2026-12-29 18:45+00')) t(email, a, b)
  join public.profiles p on p.email = t.email;
insert into public.equipa_picagens (user_id, tipo, inicio, fim)
select p.id, t.tipo, t.a::timestamptz, t.b::timestamptz from (values
  ('teste.operacoes@example.com', 'trabalho', '2026-12-29 09:30+00', '2026-12-29 13:00+00'), ('teste.operacoes@example.com', 'almoco', '2026-12-29 13:00+00', '2026-12-29 14:00+00'),
  ('teste.operacoes@example.com', 'trabalho', '2026-12-29 14:00+00', '2026-12-29 19:20+00'), ('teste.closer@example.com', 'trabalho', '2026-12-29 09:45+00', null)) t(email, tipo, a, b)
  join public.profiles p on p.email = t.email;

insert into public.equipa_documentos (id, user_id, tipo, titulo)
select '00000000-0000-4000-a000-000000000041', id, 'contrato', 'Contrato de teste' from public.profiles where email = 'teste.gl2@example.com';

insert into public.equipa_atividades (id, titulo, inicio, fim, recorrencia, todos) values
  ('00000000-0000-4000-a000-000000000051', 'Daily da equipa', '2026-12-01 09:30+00', '2026-12-01 10:00+00', 'ter_sex', true),
  ('00000000-0000-4000-a000-000000000052', 'Formação Academia GL', ((now() at time zone 'Europe/Lisbon')::date + time '15:00') at time zone 'Europe/Lisbon',
   ((now() at time zone 'Europe/Lisbon')::date + time '16:00') at time zone 'Europe/Lisbon', null, false);
insert into public.equipa_atividade_convidados (atividade_id, user_id, resposta)
select '00000000-0000-4000-a000-000000000052', id, 'aceitou' from public.profiles where email in ('teste.gestor@example.com', 'teste.gl2@example.com');
