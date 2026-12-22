-- Nota de recomendação (NPS) com um clique, a partir do email de resumo mensal de cada cliente.
-- Cada email leva 11 links (0 a 10) com um código único do cliente e do mês. A página /nota.html grava a nota
-- quando abre num navegador (não no clique do link, para os verificadores de links do email não gravarem notas)
-- e faz uma ou duas perguntas conforme a nota. O Dashboard Admin mostra a média (opera_admin_dados: nps, nps_respostas).

create table public.opera_nps (
  id uuid primary key default gen_random_uuid(),
  token uuid not null unique default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete cascade,
  ciclo text not null check (ciclo ~ '^\d{4}-\d{2}$'),
  nome text,
  enviado_em timestamptz not null default now(),
  nota smallint check (nota between 0 and 10),
  respondido_em timestamptz,
  atualizado_em timestamptz,
  valoriza text,
  comentario text,
  referencia text,
  quer_chamada boolean,
  unique (client_id, ciclo)
);
comment on table public.opera_nps is 'Nota de recomendação pedida a cada cliente em cada mês (ciclo AAAA-MM). Uma linha por cliente e mês.';
alter table public.opera_nps enable row level security;
create policy opera_nps_total on public.opera_nps for select to authenticated using (private.opera_nivel() = 'total');

-- Cria (ou devolve) o código do cliente para um mês. Só para quem vê tudo no Dashboard Admin e para o servidor.
create function public.opera_nps_criar(p_client uuid, p_ciclo text, p_nome text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_token uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' and private.opera_nivel() is distinct from 'total' then
    raise exception 'Sem acesso.';
  end if;
  insert into public.opera_nps (client_id, ciclo, nome) values (p_client, p_ciclo, nullif(trim(p_nome), ''))
  on conflict (client_id, ciclo) do update set nome = coalesce(excluded.nome, public.opera_nps.nome)
  returning token into v_token;
  return v_token;
end $$;

-- A página abre com o código e, se vier nota, grava-a. A última nota é a que vale.
-- Uma nota de 0 a 6 avisa no telemóvel quem vê tudo no Dashboard Admin.
create function public.opera_nps_abrir(p_token uuid, p_nota integer default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.opera_nps; v_cli text; v_tipo text;
begin
  select * into r from public.opera_nps where token = p_token;
  if not found then return null; end if;
  select c.name, c.service_type into v_cli, v_tipo from public.clients c where c.id = r.client_id;
  if r.enviado_em < now() - interval '90 days' then return jsonb_build_object('expirado', true); end if;
  if p_nota between 0 and 10 and p_nota is distinct from r.nota then
    update public.opera_nps set nota = p_nota, respondido_em = coalesce(respondido_em, now()), atualizado_em = now()
     where id = r.id returning * into r;
    if p_nota <= 6 then
      perform private.leads_push(array(select user_id from public.opera_admin_acessos where nivel = 'total'),
        'Nota ' || p_nota || ' de ' || v_cli, 'Recomendação OPERA · ' || r.ciclo, private.leads_app_link(''), 'nps-' || r.id);
    end if;
  end if;
  return jsonb_build_object('nome', coalesce(r.nome, split_part(v_cli, ' ', 1)), 'tipo', v_tipo, 'nota', r.nota, 'ciclo', r.ciclo,
    'valoriza', r.valoriza, 'quer_chamada', r.quer_chamada, 'tem_detalhe', (r.comentario is not null or r.valoriza is not null or r.referencia is not null));
end $$;

-- As perguntas a seguir à nota (todas opcionais). Só depois de haver nota.
create function public.opera_nps_detalhe(p_token uuid, p_valoriza text default null, p_comentario text default null,
  p_referencia text default null, p_quer_chamada boolean default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_cli text; v_ciclo text;
begin
  update public.opera_nps n set
    valoriza = coalesce(nullif(left(trim(p_valoriza), 120), ''), n.valoriza),
    comentario = coalesce(nullif(left(trim(p_comentario), 2000), ''), n.comentario),
    referencia = coalesce(nullif(left(trim(p_referencia), 500), ''), n.referencia),
    quer_chamada = coalesce(p_quer_chamada, n.quer_chamada),
    atualizado_em = now()
   where n.token = p_token and n.nota is not null and n.enviado_em >= now() - interval '90 days'
  returning n.id, n.ciclo into v_id, v_ciclo;
  if v_id is null then return false; end if;
  if p_quer_chamada then
    select c.name into v_cli from public.opera_nps n join public.clients c on c.id = n.client_id where n.id = v_id;
    perform private.leads_push(array(select user_id from public.opera_admin_acessos where nivel = 'total'),
      v_cli || ' pede uma chamada', 'Recomendação OPERA · ' || v_ciclo, private.leads_app_link(''), 'nps-chamada-' || v_id);
  end if;
  return true;
end $$;

revoke all on function public.opera_nps_criar(uuid, text, text) from public, anon;
revoke all on function public.opera_nps_abrir(uuid, integer) from public;
revoke all on function public.opera_nps_detalhe(uuid, text, text, text, boolean) from public;
grant execute on function public.opera_nps_criar(uuid, text, text) to authenticated, service_role;
grant execute on function public.opera_nps_abrir(uuid, integer) to anon, authenticated, service_role;
grant execute on function public.opera_nps_detalhe(uuid, text, text, text, boolean) to anon, authenticated, service_role;

-- Dashboard Admin: média da nota de recomendação (trimestre atual, último mês e total) e a lista das respostas.
do $mig$
declare
  d text := pg_get_functiondef('public.opera_admin_dados(date,date)'::regprocedure);
  fim text := E'  return out;\nend';
  novo text := $s$  out := out || jsonb_build_object('nps', private.opera_j($q$
with r as ( select n.* from opera_nps n join clients c on c.id = n.client_id where not c.leads_internal ), t as ( select * from r where enviado_em >= date_trunc('quarter', current_date) ), u as ( select * from r where ciclo = (select max(ciclo) from r) ) select (select avg(nota) from t)::float8 media_tri, (select count(nota) from t)::int respostas_tri, (select count(*) from t)::int enviados_tri, (select case when count(*) = 0 then null else count(nota)::float8 / count(*) end from t) taxa_resposta_tri, (select case when count(nota) = 0 then null else (count(*) filter (where nota >= 9) - count(*) filter (where nota <= 6))::float8 * 100 / count(nota) end from t) nps_tri, (select avg(nota) from u)::float8 media_mes, (select max(ciclo) from r) ciclo_mes, (select count(nota) from u)::int respostas_mes, (select count(*) from u)::int enviados_mes, (select avg(nota) from r)::float8 media_total, (select count(nota) from r)::int respostas_total, (select count(*) from r where nota <= 6 and respondido_em >= now() - interval '30 days')::int detratores_30d
$q$), 'nps_respostas', private.opera_j($q$
select c.name cliente, n.ciclo, n.nota::int nota, coalesce(n.valoriza, '') valoriza, coalesce(n.comentario, '') comentario, coalesce(n.referencia, '') referencia, case when n.quer_chamada then 'Sim' else '' end quer_chamada, coalesce(to_char(n.respondido_em at time zone 'Europe/Lisbon', 'DD/MM'), 'sem resposta') respondido from opera_nps n join clients c on c.id = n.client_id where not c.leads_internal order by n.ciclo desc, n.respondido_em desc nulls last, c.name limit 200
$q$));

  return out;
end$s$;
begin
  if (length(d) - length(replace(d, fim, ''))) / length(fim) <> 1 then
    raise exception 'opera_admin_dados não tem o fim esperado; nada foi alterado.';
  end if;
  if strpos(d, $s$'nps_respostas'$s$) > 0 then return; end if;
  execute replace(d, fim, novo);
end
$mig$;
