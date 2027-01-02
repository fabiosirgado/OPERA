-- Módulo Equipa, bloco 6: avisos (telemóvel ou email), lembretes e contexto do report das 19h.
-- Os avisos imediatos nascem aqui, nos gatilhos. Os que dependem do calendário vêm da função equipa-avisos.
-- Nenhum aviso diz o motivo ou o tipo de uma falta.

-- ============================================================ REGISTO
-- user_id: alguém da equipa. client_id e emails: email a um cliente. A chave impede que o mesmo aviso saia duas vezes.
create table public.equipa_avisos (
  id bigint generated always as identity primary key,
  chave text not null,
  user_id uuid references public.profiles(id) on delete cascade,
  client_id uuid references public.clients(id) on delete cascade,
  emails text[],
  responder text,
  titulo text not null,
  corpo text not null,
  url text,
  canal text not null check (canal in ('telemovel', 'email')),
  estado text not null default 'pendente' check (estado in ('pendente', 'enviado', 'erro', 'teste')),
  push_id bigint,
  tentativas integer not null default 0,
  tentar_em timestamptz not null default now(),
  erro text,
  provider_id text,
  criado_em timestamptz not null default now(),
  check (num_nonnulls(user_id, client_id) = 1)
);
create unique index equipa_avisos_unico_idx on public.equipa_avisos (chave, coalesce(user_id, client_id));
create index equipa_avisos_pendente_idx on public.equipa_avisos (tentar_em) where estado = 'pendente' and canal = 'email';
create index equipa_avisos_user_idx on public.equipa_avisos (user_id);
alter table public.equipa_avisos enable row level security;
create policy "equipa: ver os próprios avisos" on public.equipa_avisos for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete, truncate on public.equipa_avisos from anon, authenticated;

create function private.equipa_funcao_kick(p_funcao text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_key text;
begin
  select value into v_url from private.leads_config where key = 'functions_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'leads_inbound_secret';
  if v_url is null or v_key is null then return; end if;
  perform net.http_post(url := v_url || '/' || p_funcao, headers := jsonb_build_object('Content-Type', 'application/json', 'x-opera-secret', v_key),
    body := '{"action": "servidor"}'::jsonb, timeout_milliseconds := 60000);
end;
$$;

-- ============================================================ AVISAR
-- Quem tem as notificações ligadas recebe no telemóvel; os outros, por email. Quem fez a ação não é avisado.
-- Um problema num aviso nunca impede o pedido ou a decisão que lhe deu origem.
create function private.equipa_avisar(p_users uuid[], p_chave text, p_titulo text, p_corpo text, p_separador text) returns integer
language plpgsql security definer set search_path = public as $$
declare u uuid; v_push boolean; v_id bigint; v_fila bigint; n integer := 0; v_telemovel boolean := false; v_email boolean := false;
        v_url text := private.leads_app_link('equipa=' || p_separador);
begin
  for u in select distinct x from unnest(p_users) x join public.equipa_fichas f on f.user_id = x and f.ativo where x is distinct from auth.uid() loop
    v_push := exists (select 1 from public.push_subscriptions s where s.user_id = u);
    insert into public.equipa_avisos (chave, user_id, titulo, corpo, url, canal, estado)
    values (p_chave, u, left(p_titulo, 120), left(p_corpo, 1000), v_url, case when v_push then 'telemovel' else 'email' end, case when v_push then 'enviado' else 'pendente' end)
    on conflict do nothing returning id into v_id;
    continue when v_id is null;
    n := n + 1;
    if v_push then
      insert into public.lead_push_queue (user_id, title, body, url, tag) values (u, left(p_titulo, 120), left(p_corpo, 240), v_url, 'equipa-' || v_id) returning id into v_fila;
      update public.equipa_avisos set push_id = v_fila where id = v_id;
      v_telemovel := true;
    else v_email := true; end if;
  end loop;
  if v_telemovel then perform private.leads_notify_kick(); end if;
  if v_email then perform private.equipa_funcao_kick('equipa-avisos'); end if;
  return n;
exception when others then
  raise warning 'equipa_avisar: %', sqlerrm;
  return 0;
end;
$$;

create function private.equipa_fabio() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(f.user_id), '{}') from public.equipa_fichas f where f.ativo and f.funcao = 'admin';
$$;
-- Quem decide: Operações. Se está de férias, ou se o assunto é da própria pessoa, o Fábio.
create function private.equipa_quem_decide(p_sobre uuid default null) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce((select array_agg(f.user_id) from public.equipa_fichas f where f.ativo and f.nivel = 'operacoes' and f.user_id is distinct from p_sobre
                      and not exists (select 1 from public.equipa_ferias h where h.user_id = f.user_id and h.estado = 'aprovado'
                                        and (now() at time zone 'Europe/Lisbon')::date between h.inicio and h.fim)), private.equipa_fabio());
$$;
create function private.equipa_nome(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(split_part(trim(p.full_name), ' ', 1), ''), 'Alguém da equipa') from public.profiles p where p.id = p_user;
$$;
-- "12 de janeiro", "12 a 16 de janeiro", "29 de janeiro a 2 de fevereiro"
create function private.equipa_datas(p_de date, p_ate date default null) returns text
language sql immutable set search_path = '' as $$
  with m as (select array['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'] as n)
  select case when p_ate is null or p_ate = p_de then '' when date_trunc('month', p_de) = date_trunc('month', p_ate) then extract(day from p_de) || ' a '
              else extract(day from p_de) || ' de ' || n[extract(month from p_de)::int] || ' a ' end
         || extract(day from coalesce(p_ate, p_de)) || ' de ' || n[extract(month from coalesce(p_ate, p_de))::int] from m;
$$;

-- ============================================================ GATILHOS
create function public.equipa_ferias_avisa() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_nome text := private.equipa_nome(new.user_id); v_datas text := private.equipa_datas(new.inicio, new.fim); v_k text := 'ferias:' || new.id || ':' || extract(epoch from clock_timestamp()) || ':';
begin
  if new.estado = 'pedido' and (tg_op = 'INSERT' or new.pedido_em is distinct from old.pedido_em) then
    perform private.equipa_avisar(private.equipa_quem_decide(new.user_id), v_k || 'pedido', 'Pedido de férias', v_nome || ' pediu férias: ' || v_datas || '. O pedido está ' || new.semaforo || '.', 'ferias');
  end if;
  if tg_op = 'INSERT' then return null; end if;
  if new.estado is distinct from old.estado then
    if new.estado = 'excecao_pendente' then
      perform private.equipa_avisar(private.equipa_fabio(), v_k || 'excecao', 'Exceção de férias por decidir', v_nome || ' pediu férias: ' || v_datas || '. O pedido está vermelho e só tu podes abrir a exceção.', 'ferias');
    elsif new.estado = 'aprovado' then
      perform private.equipa_avisar(array[new.user_id], v_k || 'aprovado', 'Férias aprovadas', 'As tuas férias estão aprovadas: ' || v_datas || '.', 'espaco');
    elsif new.estado = 'recusado' then
      perform private.equipa_avisar(array[new.user_id], v_k || 'recusado', 'Férias não aprovadas', 'O teu pedido de férias não foi aprovado: ' || v_datas || '.', 'espaco');
    end if;
  elsif new.proposta_em is not null and new.proposta_em is distinct from old.proposta_em then
    perform private.equipa_avisar(array[new.user_id], v_k || 'proposta', 'Outras datas para as tuas férias', 'Tens uma proposta de datas por responder: ' || private.equipa_datas(new.proposta_inicio, new.proposta_fim) || '.', 'espaco');
  elsif old.proposta_por is not null and new.proposta_por is null and new.pedido_em = old.pedido_em then
    perform private.equipa_avisar(array[old.proposta_por], v_k || 'proposta_recusada', 'Proposta não aceite', v_nome || ' não aceitou as datas propostas: ' || private.equipa_datas(old.proposta_inicio, old.proposta_fim) || '.', 'ferias');
  end if;
  return null;
end;
$$;
create trigger equipa_ferias_avisa after insert or update on public.equipa_ferias for each row execute function public.equipa_ferias_avisa();

create function public.equipa_faltas_avisa() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_dia text := private.equipa_datas(new.dia); v_k text := 'falta:' || new.id || ':' || extract(epoch from clock_timestamp()) || ':';
begin
  if tg_op = 'INSERT' then
    perform private.equipa_avisar(array(select x from unnest(private.equipa_quem_decide(new.user_id)) x where x is distinct from new.registada_por), v_k || 'nova',
      'Falta por decidir', private.equipa_nome(new.user_id) || ' tem uma falta a ' || v_dia || '. O motivo está no Leads.', 'ponto');
  elsif new.estado is distinct from old.estado then
    if new.estado = 'por_decidir' then
      perform private.equipa_avisar(private.equipa_quem_decide(new.user_id), v_k || 'comprovativo', 'Comprovativo entregue', private.equipa_nome(new.user_id) || ' entregou o comprovativo da falta de ' || v_dia || '.', 'ponto');
    else
      perform private.equipa_avisar(array[new.user_id], v_k || new.estado, case when new.estado = 'comprovativo_pedido' then 'Falta o comprovativo' else 'Falta decidida' end,
        case new.estado when 'comprovativo_pedido' then 'Junta o comprovativo da tua falta de ' || v_dia || '.' else 'A tua falta de ' || v_dia || ' ficou ' || new.estado || '.' end, 'espaco');
    end if;
  end if;
  return null;
end;
$$;
create trigger equipa_faltas_avisa after insert or update of estado on public.equipa_faltas for each row execute function public.equipa_faltas_avisa();

create function public.equipa_ponto_avisa() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.justificacao is distinct from old.justificacao then
    perform private.equipa_avisar(private.equipa_quem_decide(new.user_id), 'horas:' || new.user_id || ':' || new.dia || ':justificadas', 'Horas a mais por decidir',
      private.equipa_nome(new.user_id) || ' justificou as horas a mais de ' || private.equipa_datas(new.dia) || '. Tens 2 dias para decidir.', 'regras');
  end if;
  if new.estado_extra is distinct from old.estado_extra and new.estado_extra in ('aceite', 'nao_autorizado') then
    perform private.equipa_avisar(array[new.user_id], 'horas:' || new.user_id || ':' || new.dia || ':' || new.estado_extra, 'Horas a mais decididas',
      'As tuas horas a mais de ' || private.equipa_datas(new.dia) || case new.estado_extra when 'aceite' then ' foram aceites e são compensadas em tempo.' else ' não foram autorizadas.' end, 'espaco');
  end if;
  return null;
end;
$$;
create trigger equipa_ponto_avisa after update of justificacao, estado_extra on public.equipa_ponto_dias for each row execute function public.equipa_ponto_avisa();

create function public.equipa_documentos_avisa() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is not null and new.tipo = 'recibo' then
    perform private.equipa_avisar(array[new.user_id], 'documento:' || new.id || ':recibo', 'Recibo novo', 'Já está na tua pasta: ' || new.titulo || '.', 'espaco');
  elsif new.user_id is null then
    perform private.equipa_avisar(array(select f.user_id from public.equipa_fichas f where f.ativo and f.funcao <> 'admin'), 'documento:' || new.id || ':novo',
      case new.exige when 'assinar' then 'Documento para assinar' else 'Documento para ler' end, new.titulo || '. Está em O meu espaço.', 'espaco');
  end if;
  return null;
end;
$$;
create trigger equipa_documentos_avisa after insert on public.equipa_documentos for each row execute function public.equipa_documentos_avisa();

-- Cada sugestão nova (ou refeita) de quem fica com os clientes vai para o Fábio. Aprovar só muda linhas, não volta a avisar.
create function public.equipa_redistribuicao_avisa() returns trigger
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  for v in select r.*, count(*) as n from novas i join public.equipa_redistribuicoes r on r.id = i.redistribuicao_id and r.estado = 'sugerida' group by r.id loop
    perform private.equipa_avisar(private.equipa_fabio(), 'redistribuicao:' || v.id || ':' || extract(epoch from clock_timestamp()), 'Redistribuição por aprovar',
      private.equipa_nome(v.ausente_id) || case v.origem when 'falta' then ' falta a ' else ' vai de férias: ' end || private.equipa_datas(v.inicio, v.fim)
      || '. Há uma sugestão para ' || case v.n when 1 then 'o cliente.' else 'os ' || v.n || ' clientes.' end, 'ferias');
  end loop;
  return null;
end;
$$;
create trigger equipa_redistribuicao_avisa after insert on public.equipa_redistribuicao_itens referencing new table as novas
  for each statement execute function public.equipa_redistribuicao_avisa();

-- ============================================================ BOTÕES LEMBRAR
-- p_tipo: documento (p_id; p_user vazio lembra todos os que faltam) ou ponto (p_user e p_mes). No máximo um lembrete por dia.
-- Devolve quantas pessoas foram lembradas agora.
create function public.equipa_lembrar(p_tipo text, p_id uuid default null, p_user uuid default null, p_mes date default null) returns integer
language plpgsql security definer set search_path = public as $$
declare v_hoje date := (now() at time zone 'Europe/Lisbon')::date; d public.equipa_documentos;
begin
  if not private.equipa_gere() then raise exception 'Sem acesso à gestão da equipa.'; end if;
  if p_tipo = 'documento' then
    select * into d from public.equipa_documentos where id = p_id and user_id is null and arquivado_em is null;
    if d.id is null then raise exception 'Este documento já não está ativo.'; end if;
    return private.equipa_avisar(array(select f.user_id from public.equipa_fichas f where f.ativo and f.funcao <> 'admin' and (p_user is null or f.user_id = p_user)
                                          and not exists (select 1 from public.equipa_documento_leituras l where l.documento_id = d.id and l.user_id = f.user_id)),
      'lembrar:documento:' || d.id || ':' || v_hoje, case d.exige when 'assinar' then 'Falta a tua assinatura' else 'Falta leres um documento' end, d.titulo || '. Está em O meu espaço.', 'espaco');
  elsif p_tipo = 'ponto' then
    if p_user is null or p_mes is null or p_mes >= date_trunc('month', v_hoje)::date then raise exception 'Escolhe um mês que já acabou.'; end if;
    if exists (select 1 from public.equipa_ponto_meses m where m.user_id = p_user and m.mes = date_trunc('month', p_mes)::date) then raise exception 'Esta pessoa já confirmou o mês.'; end if;
    return private.equipa_avisar(array[p_user], 'lembrar:ponto:' || date_trunc('month', p_mes)::date || ':' || v_hoje, 'Falta confirmares o ponto',
      'Confirma o teu ponto de ' || regexp_replace(private.equipa_datas(p_mes), '^\d+ de ', '') || ', em O meu espaço.', 'espaco');
  end if;
  raise exception 'Lembrete desconhecido.';
end;
$$;

-- ============================================================ SERVIDOR (função equipa-avisos)
-- p_avisos: [{ para: [ids] | cliente: { client_id, emails, responder }, chave, titulo, corpo, sep }]
create function public.equipa_avisos_gravar(p_avisos jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare a jsonb; n integer := 0; v_id bigint;
begin
  for a in select * from jsonb_array_elements(coalesce(p_avisos, '[]'::jsonb)) loop
    if a ? 'cliente' then
      insert into public.equipa_avisos (chave, client_id, emails, responder, titulo, corpo, canal)
      values (a ->> 'chave', (a -> 'cliente' ->> 'client_id')::uuid, array(select jsonb_array_elements_text(a -> 'cliente' -> 'emails')), a -> 'cliente' ->> 'responder', a ->> 'titulo', a ->> 'corpo', 'email')
      on conflict do nothing returning id into v_id;
      if v_id is not null then n := n + 1; end if;
    else
      n := n + private.equipa_avisar(array(select jsonb_array_elements_text(a -> 'para')::uuid), a ->> 'chave', a ->> 'titulo', a ->> 'corpo', a ->> 'sep');
    end if;
  end loop;
  return n;
end;
$$;

-- Reserva os emails por enviar, sem dois envios do mesmo. Uma notificação que não chegou a nenhum telemóvel passa a email.
create function public.equipa_avisos_reservar(p_limite integer default 40) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ids bigint[];
begin
  delete from public.equipa_avisos where criado_em < now() - interval '400 days';
  update public.equipa_avisos a set canal = 'email', estado = 'pendente', push_id = null
    from public.lead_push_queue q where q.id = a.push_id and q.status = 'erro' and a.canal = 'telemovel' and a.criado_em > now() - interval '2 days';
  with escolhidos as (select id from public.equipa_avisos where canal = 'email' and estado = 'pendente' and tentar_em <= now() order by id limit p_limite for update skip locked),
       marca as (update public.equipa_avisos a set tentativas = a.tentativas + 1, tentar_em = now() + interval '10 minutes' from escolhidos e where a.id = e.id returning a.id)
  select array_agg(id) into v_ids from marca;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'titulo', a.titulo, 'corpo', a.corpo, 'url', a.url, 'cliente', a.client_id is not null, 'responder', a.responder,
             'para', case when a.client_id is not null then to_jsonb(a.emails) else jsonb_build_array(p.email) end,
             'desviar', (select value from private.leads_config where key = 'email_redirect_to')) order by a.id)
    from public.equipa_avisos a left join public.profiles p on p.id = a.user_id where a.id = any (v_ids)), '[]'::jsonb);
end;
$$;
create function public.equipa_avisos_feito(p_id bigint, p_estado text, p_erro text default null, p_provider text default null) returns void
language sql security definer set search_path = public as $$
  update public.equipa_avisos set estado = case when p_estado = 'erro' and tentativas < 5 then 'pendente' else p_estado end, erro = left(p_erro, 300), provider_id = p_provider where id = p_id;
$$;

-- ============================================================ REPORT DAS 19H
create function private.equipa_dia_util(p_dia date) returns boolean
language sql immutable set search_path = '' as $$
  select private.leads_is_workday(p_dia) and to_char(p_dia, 'MM-DD') not in ('12-24', '12-31');
$$;
-- O que a equipa teve num dia, no formato de relatorios_contexto. pessoa vazia: toda a equipa. Nunca leva o motivo de uma falta.
-- tipo: ausencia | atividade | trabalho_fora explicam tempo sem registo; atraso é só informação e não explica nada.
create function public.equipa_report_contexto(p_dia date default null)
returns table (dia date, tipo text, user_id uuid, pessoa text, inicio time, fim time, descricao text)
language sql stable security definer set search_path = public as $$
  with h as (select coalesce(p_dia, (now() at time zone 'Europe/Lisbon')::date) as d),
  eq as (select f.user_id as uid, p.full_name as nome, f.data_nascimento as nasc, f.funcao from public.equipa_fichas f join public.profiles p on p.id = f.user_id, h
          where (f.ativo or f.data_saida >= h.d) and (f.data_entrada is null or f.data_entrada <= h.d)),
  fora as ( -- dias inteiros
    select e.uid, 'Férias' as que from eq e, h where exists (select 1 from public.equipa_ferias x where x.user_id = e.uid and x.estado = 'aprovado' and h.d between x.inicio and x.fim)
    union select e.uid, 'Dia extra' from eq e, h
     where (to_char(e.nasc, 'MM-DD') = to_char(h.d, 'MM-DD')
            or exists (select 1 from public.equipa_filhos k where k.user_id = e.uid and to_char(k.data_nascimento, 'MM-DD') = to_char(h.d, 'MM-DD')
                         and extract(year from h.d) - extract(year from k.data_nascimento) between 0 and 17))
       and not exists (select 1 from public.equipa_ferias x where x.user_id = e.uid and x.estado = 'aprovado' and h.d between x.inicio and x.fim)
    union select x.user_id, 'Ausente' from public.equipa_faltas x join eq e on e.uid = x.user_id, h where x.dia = h.d and (x.hora_inicio is null or x.hora_fim is null)),
  at as (
    select a.id, a.titulo, a.todos, (a.inicio at time zone 'Europe/Lisbon')::time as de, ((a.inicio at time zone 'Europe/Lisbon') + (a.fim - a.inicio))::time as ate
      from public.equipa_atividades a, h, lateral (select (a.inicio at time zone 'Europe/Lisbon')::date as p) z
     where not a.cancelada and case when a.recorrencia is null then z.p = h.d
       else h.d >= z.p and h.d <= coalesce(a.recorrencia_fim, 'infinity') and private.equipa_dia_util(h.d)
            and case a.recorrencia when 'ter_sex' then extract(isodow from h.d) between 2 and 5 when 'semanal' then extract(isodow from h.d) = extract(isodow from z.p)
                                   else extract(day from h.d) = extract(day from z.p) end end)
  select h.d, 'ausencia', null::uuid, null::text, null::time, null::time, 'Empresa fechada' from h where to_char(h.d, 'MM-DD') in ('12-24', '12-31')
  union all select h.d, 'ausencia', e.uid, e.nome, null, null, o.que from fora o join eq e on e.uid = o.uid, h where private.equipa_dia_util(h.d)
  union all select h.d, 'ausencia', e.uid, e.nome, x.hora_inicio, x.hora_fim, 'Ausente' from public.equipa_faltas x join eq e on e.uid = x.user_id, h where x.dia = h.d and x.hora_inicio is not null and x.hora_fim is not null
  union all select h.d, 'atividade', e.uid, e.nome, at.de, at.ate, at.titulo from at cross join eq e cross join h
     where (at.todos or exists (select 1 from public.equipa_atividade_convidados c where c.atividade_id = at.id and c.user_id = e.uid))
       and not exists (select 1 from public.equipa_atividade_convidados c where c.atividade_id = at.id and c.user_id = e.uid and c.resposta = 'recusou')
       and not exists (select 1 from fora o where o.uid = e.uid)
       and not exists (select 1 from public.equipa_faltas x where x.user_id = e.uid and x.dia = h.d and x.hora_inicio < at.ate and at.de < x.hora_fim)
  union all select h.d, 'trabalho_fora', e.uid, e.nome, (i.inicio at time zone 'Europe/Lisbon')::time(0), (i.fim at time zone 'Europe/Lisbon')::time(0), 'Trabalho fora do Leads' || coalesce(': ' || i.descricao, '')
     from public.equipa_ponto_intervalos i join eq e on e.uid = i.user_id, h where i.dia = h.d and i.tipo = 'fora_leads'
  union all select h.d, 'atraso', e.uid, e.nome, null, null, 'Atraso: entrou às ' || to_char(p.inicio at time zone 'Europe/Lisbon', 'HH24:MI') || '. É o ' ||
       (select count(*) from public.equipa_ponto_dias q where q.user_id = e.uid and q.atraso and q.dia between date_trunc('month', h.d)::date and h.d) || 'º atraso deste mês.'
     from public.equipa_ponto_dias p join eq e on e.uid = p.user_id, h where p.dia = h.d and p.atraso and e.funcao <> 'admin'
  order by 4 nulls first, 5 nulls first, 2;
$$;

-- ============================================================ NOTIFICAÇÕES PARA TODA A EQUIPA
-- Quem está em Operações não tem papel no Leads e por isso não conseguia ligar as notificações. Só muda essa condição.
do $$
declare v text := pg_get_functiondef('public.leads_push_subscribe(text,text,text,text)'::regprocedure); n text;
begin
  n := replace(v, 'if private.leads_role() is null then', 'if private.leads_role() is null and not private.equipa_membro() then');
  if n = v then raise exception 'leads_push_subscribe mudou: rever.'; end if;
  execute n;
end $$;

-- ============================================================ HORÁRIOS
select cron.schedule('equipa-avisos', '3-59/15 * * * *', $$select private.equipa_funcao_kick('equipa-avisos')$$);
-- Antes do report das 19h, o ponto de hoje fica em dia. 17h e 18h UTC: uma delas é a das 18h em Lisboa.
select cron.schedule('equipa-ponto-19h', '50 17,18 * * 1-5', $$select private.equipa_funcao_kick('equipa-ponto') where extract(hour from now() at time zone 'Europe/Lisbon') = 18$$);

revoke execute on function private.equipa_funcao_kick(text), private.equipa_avisar(uuid[], text, text, text, text), private.equipa_fabio(), private.equipa_quem_decide(uuid), private.equipa_nome(uuid),
  private.equipa_datas(date, date), private.equipa_dia_util(date), public.equipa_ferias_avisa(), public.equipa_faltas_avisa(), public.equipa_ponto_avisa(), public.equipa_documentos_avisa(), public.equipa_redistribuicao_avisa(),
  public.equipa_avisos_gravar(jsonb), public.equipa_avisos_reservar(integer), public.equipa_avisos_feito(bigint, text, text, text), public.equipa_report_contexto(date) from public, anon, authenticated;
grant execute on function public.equipa_avisos_gravar(jsonb), public.equipa_avisos_reservar(integer), public.equipa_avisos_feito(bigint, text, text, text), public.equipa_report_contexto(date) to service_role;
revoke execute on function public.equipa_lembrar(text, uuid, uuid, date) from public, anon;
grant execute on function public.equipa_lembrar(text, uuid, uuid, date) to authenticated;
