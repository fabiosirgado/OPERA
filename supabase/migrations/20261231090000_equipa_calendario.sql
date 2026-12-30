-- Módulo Equipa, bloco 4: calendário da equipa e ligação ao Google Calendar.
-- As atividades passam a ser criadas só pela função equipa-calendario (regras das datas e convites); cada pessoa responde
-- ao seu convite com equipa_responder. O token do Google fica nos segredos da função: aqui só fica o id do calendário.

alter table public.equipa_atividades
  add column recorrencia_fim date,
  add column google_estado text not null default 'pendente' check (google_estado in ('pendente', 'pendente_sem_aviso', 'enviado')),
  add column alterada_em timestamptz not null default clock_timestamp(),
  add constraint equipa_atividades_recorrencia_check check (recorrencia in ('ter_sex', 'semanal', 'mensal'));
alter table public.equipa_ferias add column google_event_id text;
alter table public.equipa_config
  add column google_calendario_id text,
  add column google_sincronizado_em timestamptz,
  add column google_erro text;

-- Escrever só pelo servidor: assim o Leads, o ponto e o Google mostram sempre o mesmo.
drop policy "equipa: gestão agenda" on public.equipa_atividades;
drop policy "equipa: gestão gere convidados" on public.equipa_atividade_convidados;
drop policy "equipa: responder ao próprio convite" on public.equipa_atividade_convidados;

-- ============================================================ LER O CALENDÁRIO
-- A equipa vê férias aprovadas como "ferias" e o resto só como "ausente": nunca o motivo, o estado ou que é um aniversário.
create function public.equipa_calendario(p_de date, p_ate date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_gere boolean := private.equipa_gere();
begin
  if not (v_gere or private.equipa_membro()) then raise exception 'Só para a equipa OPERA.'; end if;
  if p_ate < p_de or p_ate - p_de > 62 then raise exception 'Datas inválidas.'; end if;
  return jsonb_build_object(
    'pessoas', (select coalesce(jsonb_agg(jsonb_build_object('user_id', f.user_id, 'nome', coalesce(p.full_name, 'Sem nome'), 'funcao', f.funcao, 'data_entrada', f.data_entrada)), '[]')
                  from public.equipa_fichas f join public.profiles p on p.id = f.user_id where f.ativo),
    'atividades', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'titulo', a.titulo, 'inicio', a.inicio, 'fim', a.fim, 'recorrencia', a.recorrencia,
                      'recorrencia_fim', a.recorrencia_fim, 'todos', a.todos,
                      'convidados', (select coalesce(jsonb_agg(jsonb_build_object('user_id', c.user_id, 'resposta', c.resposta)), '[]') from public.equipa_atividade_convidados c
                                       join public.equipa_fichas g on g.user_id = c.user_id and g.ativo where c.atividade_id = a.id))), '[]')
                     from public.equipa_atividades a
                    where not a.cancelada and (a.inicio at time zone 'Europe/Lisbon')::date <= p_ate
                      and ((a.recorrencia is null and (a.inicio at time zone 'Europe/Lisbon')::date >= p_de) or (a.recorrencia is not null and coalesce(a.recorrencia_fim, p_de) >= p_de))),
    'ausencias', (select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'inicio', x.inicio, 'fim', x.fim, 'hora_inicio', x.hora_inicio, 'hora_fim', x.hora_fim, 'tipo', x.tipo) order by x.inicio), '[]')
      from (
        select h.user_id, h.inicio, h.fim, null::time as hora_inicio, null::time as hora_fim, 'ferias' as tipo from public.equipa_ferias h
         where h.estado = 'aprovado' and h.inicio <= p_ate and h.fim >= p_de
        union all
        select t.user_id, t.dia, t.dia, t.hora_inicio, t.hora_fim, 'ausente' from public.equipa_faltas t where t.dia between p_de and p_ate
        union all
        -- Dias extra (aniversário do próprio e dos filhos menores), só em dias de semana. A gestão vê que é um dia extra.
        select distinct e.user_id, e.dia, e.dia, null::time, null::time, case when v_gere then 'extra' else 'ausente' end
          from (select n.user_id, d::date as dia from (
                  select f.user_id, f.data_nascimento as nasc, 200 as ate_idade from public.equipa_fichas f where f.data_nascimento is not null
                  union all select k.user_id, k.data_nascimento, 17 from public.equipa_filhos k) n
                cross join generate_series(p_de::timestamp, p_ate::timestamp, interval '1 day') d
               where to_char(d, 'MM-DD') = to_char(n.nasc, 'MM-DD') and extract(year from d) - extract(year from n.nasc) between 0 and n.ate_idade and extract(isodow from d) < 6) e
      ) x join public.equipa_fichas g on g.user_id = x.user_id and g.ativo),
    'google', (select jsonb_build_object('ligado', c.google_calendario_id is not null, 'em', c.google_sincronizado_em, 'erro', case when v_gere then c.google_erro end) from public.equipa_config c where c.id = 1));
end;
$$;

-- ============================================================ MARCAR, MUDAR E CANCELAR (só o servidor)
-- p_corte: primeiro dia em que a mudança vale numa série que já começou. O que já aconteceu fica como estava.
create function public.equipa_atividade_guardar(p_por uuid, p_id uuid, p_dados jsonb, p_todos boolean, p_convidados uuid[], p_corte date) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v public.equipa_atividades; v_id uuid; v_inicio timestamptz := (p_dados ->> 'inicio')::timestamptz; v_fim timestamptz := (p_dados ->> 'fim')::timestamptz;
  v_rec text := p_dados ->> 'recorrencia'; v_mudou boolean;
begin
  if not p_todos and coalesce(cardinality(p_convidados), 0) = 0 then raise exception 'Escolhe quem participa.'; end if;
  if exists (select 1 from unnest(p_convidados) x where not exists (select 1 from public.equipa_fichas f where f.user_id = x and f.ativo)) then raise exception 'Só podes convidar pessoas da equipa.'; end if;
  if p_id is not null then
    select * into v from public.equipa_atividades where id = p_id for update;
    if not found or v.cancelada then raise exception 'Esta atividade já não existe.'; end if;
  end if;
  if v.recorrencia is not null and (v.inicio at time zone 'Europe/Lisbon')::date < p_corte then
    update public.equipa_atividades set recorrencia_fim = p_corte - 1, google_estado = 'pendente', alterada_em = clock_timestamp() where id = p_id;
  else v_id := p_id; end if;

  if v_id is null then
    insert into public.equipa_atividades (titulo, inicio, fim, recorrencia, todos, criada_por) values (p_dados ->> 'titulo', v_inicio, v_fim, v_rec, p_todos, p_por) returning id into v_id;
    -- Numa série mudada a meio, quem já tinha respondido mantém a resposta se a hora for a mesma.
    if p_id is not null and (v.inicio at time zone 'Europe/Lisbon')::time = (v_inicio at time zone 'Europe/Lisbon')::time and v.fim - v.inicio = v_fim - v_inicio and v.recorrencia is not distinct from v_rec then
      insert into public.equipa_atividade_convidados (atividade_id, user_id, resposta) select v_id, c.user_id, c.resposta from public.equipa_atividade_convidados c where c.atividade_id = p_id;
    end if;
  else
    v_mudou := (v.inicio, v.fim, v.recorrencia) is distinct from (v_inicio, v_fim, v_rec);
    update public.equipa_atividades set titulo = p_dados ->> 'titulo', inicio = v_inicio, fim = v_fim, recorrencia = v_rec, todos = p_todos, google_estado = 'pendente', alterada_em = clock_timestamp() where id = v_id;
    -- Mudou a hora ou o dia: cada pessoa volta a responder.
    if v_mudou then update public.equipa_atividade_convidados set resposta = 'pendente' where atividade_id = v_id; end if;
  end if;
  if not p_todos then
    delete from public.equipa_atividade_convidados where atividade_id = v_id and user_id <> all (p_convidados);
    insert into public.equipa_atividade_convidados (atividade_id, user_id) select v_id, x from unnest(p_convidados) x on conflict do nothing;
  end if;
  return v_id;
end;
$$;

create function public.equipa_atividade_cancelar(p_id uuid, p_corte date) returns void
language plpgsql security definer set search_path = public as $$
declare v public.equipa_atividades;
begin
  select * into v from public.equipa_atividades where id = p_id for update;
  if not found or v.cancelada then raise exception 'Esta atividade já não existe.'; end if;
  if v.recorrencia is not null and (v.inicio at time zone 'Europe/Lisbon')::date < p_corte then
    update public.equipa_atividades set recorrencia_fim = p_corte - 1, google_estado = 'pendente', alterada_em = clock_timestamp() where id = p_id;
  elsif v.recorrencia is null and v.inicio <= now() then raise exception 'Esta atividade já começou e conta para o ponto. Já não se cancela.';
  else update public.equipa_atividades set cancelada = true, google_estado = 'pendente', alterada_em = clock_timestamp() where id = p_id; end if;
end;
$$;

-- ============================================================ RESPONDER (cada um ao seu convite)
create function public.equipa_responder(p_atividade uuid, p_resposta text) returns void
language plpgsql security definer set search_path = public as $$
declare v public.equipa_atividades; v_uid uuid := auth.uid();
begin
  if not private.equipa_membro() then raise exception 'Só para a equipa OPERA.'; end if;
  if p_resposta is null or p_resposta not in ('aceitou', 'recusou', 'talvez') then raise exception 'Resposta desconhecida.'; end if;
  select * into v from public.equipa_atividades where id = p_atividade for update;
  if not found or v.cancelada or not (v.todos or exists (select 1 from public.equipa_atividade_convidados c where c.atividade_id = p_atividade and c.user_id = v_uid)) then
    raise exception 'Não tens convite para esta atividade.';
  end if;
  -- Depois de começar conta para o ponto: já não se muda.
  if (v.recorrencia is null and v.inicio <= now()) or v.recorrencia_fim < (now() at time zone 'Europe/Lisbon')::date then raise exception 'Esta atividade já passou.'; end if;
  insert into public.equipa_atividade_convidados as c (atividade_id, user_id, resposta) values (p_atividade, v_uid, p_resposta)
    on conflict (atividade_id, user_id) do update set resposta = excluded.resposta;
  update public.equipa_atividades set google_estado = case when google_estado = 'pendente' then 'pendente' else 'pendente_sem_aviso' end, alterada_em = clock_timestamp() where id = p_atividade;
end;
$$;

-- Respostas dadas no Google Calendar.
create function public.equipa_google_respostas(p_respostas jsonb) returns void
language sql security definer set search_path = public as $$
  insert into public.equipa_atividade_convidados as c (atividade_id, user_id, resposta)
  select a.id, r.user_id, r.resposta from jsonb_to_recordset(p_respostas) r(google_event_id text, user_id uuid, resposta text)
    join public.equipa_atividades a on a.google_event_id = r.google_event_id and not a.cancelada
   where a.todos or exists (select 1 from public.equipa_atividade_convidados x where x.atividade_id = a.id and x.user_id = r.user_id)
  on conflict (atividade_id, user_id) do update set resposta = excluded.resposta where c.resposta is distinct from excluded.resposta;
$$;

-- Quem entra ou sai da equipa entra ou sai também das atividades de toda a equipa.
create function public.equipa_fichas_calendario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.ativo is distinct from old.ativo then
    update public.equipa_atividades set google_estado = 'pendente', alterada_em = clock_timestamp()
     where todos and not cancelada and case when recorrencia is null then inicio > now() else coalesce(recorrencia_fim, 'infinity') >= current_date end;
  end if;
  return null;
end;
$$;
create trigger equipa_fichas_calendario after insert or update of ativo on public.equipa_fichas for each row execute function public.equipa_fichas_calendario();

-- ============================================================ AGENDA DE MARCAÇÕES
-- Férias aprovadas da Closer: nessas datas é o administrador que faz as reuniões. Não muda nada nos clientes.
create function public.equipa_agenda_coberturas() returns table (de text, para text, inicio date, fim date)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (private.leads_is_opera() or private.equipa_gere()) then return; end if;
  return query
  select p.full_name, (select q.full_name from public.equipa_fichas g join public.profiles q on q.id = g.user_id where g.funcao = 'admin' and g.ativo order by g.data_entrada limit 1), h.inicio, h.fim
    from public.equipa_ferias h join public.equipa_fichas f on f.user_id = h.user_id and f.ativo and f.funcao = 'closer' join public.profiles p on p.id = h.user_id
   where h.estado = 'aprovado' and h.fim >= (now() at time zone 'Europe/Lisbon')::date
     and exists (select 1 from public.equipa_fichas g where g.funcao = 'admin' and g.ativo);
end;
$$;

-- ============================================================ PONTO: quem recusa uma atividade não a tem como trabalho, e uma série acaba quando acaba
do $$
declare v text := pg_get_functiondef('public.equipa_ponto_fontes(uuid,date,date)'::regprocedure); n text;
begin
  n := replace(v, $a$'recorrencia', a.recorrencia)$a$, $a$'recorrencia', a.recorrencia, 'recorrencia_fim', a.recorrencia_fim)$a$);
  n := replace(n, $a$(a.todos or exists (select 1 from public.equipa_atividade_convidados c where c.atividade_id = a.id and c.user_id = p_user and c.resposta <> 'recusou'))$a$,
    $a$(a.todos or exists (select 1 from public.equipa_atividade_convidados c where c.atividade_id = a.id and c.user_id = p_user))
                      and not exists (select 1 from public.equipa_atividade_convidados c where c.atividade_id = a.id and c.user_id = p_user and c.resposta = 'recusou')$a$);
  if n = v or n not like '%recorrencia_fim%' or n not like '%c.resposta = ''recusou''%' then raise exception 'equipa_ponto_fontes mudou: rever.'; end if;
  execute n;
end $$;

-- ============================================================ DE 15 EM 15 MINUTOS
create function private.equipa_google_kick() returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_key text;
begin
  select value into v_url from private.leads_config where key = 'functions_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'leads_inbound_secret';
  if v_url is null or v_key is null then return; end if;
  perform net.http_post(url := v_url || '/equipa-calendario', headers := jsonb_build_object('Content-Type', 'application/json', 'x-opera-secret', v_key),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
end;
$$;
select cron.schedule('equipa-google', '*/15 * * * *', 'select private.equipa_google_kick()');

revoke execute on function public.equipa_calendario(date, date), public.equipa_responder(uuid, text), public.equipa_agenda_coberturas() from public, anon;
grant execute on function public.equipa_calendario(date, date), public.equipa_responder(uuid, text), public.equipa_agenda_coberturas() to authenticated;
revoke execute on function public.equipa_atividade_guardar(uuid, uuid, jsonb, boolean, uuid[], date), public.equipa_atividade_cancelar(uuid, date),
  public.equipa_google_respostas(jsonb), public.equipa_fichas_calendario(), private.equipa_google_kick() from public, anon, authenticated;
grant execute on function public.equipa_atividade_guardar(uuid, uuid, jsonb, boolean, uuid[], date), public.equipa_atividade_cancelar(uuid, date), public.equipa_google_respostas(jsonb) to service_role;
