-- WhatsApp: "aqui é a equipa do/da [consultor]". O "do" estava fixo nos modelos da Meta, por isso as consultoras
-- apareciam como "a equipa do Patrícia Lucas". Modelos novos (nome_v2) com "aqui é a equipa {{consultor}}", em que o
-- consultor já leva o artigo ("da Patrícia Lucas"). Enquanto a Meta não aprova o modelo novo, segue o antigo.

-- Artigo de cada consultor (do / da).
alter table public.clients add column if not exists wa_consultant_artigo text not null default 'do'
  check (wa_consultant_artigo in ('do', 'da'));
update public.clients set wa_consultant_artigo = 'da' where trim(wa_consultant_name) in ('Patrícia Lucas', 'Joana Vicente');

-- Modelo novo de cada código e o seu estado na Meta.
alter table public.wa_templates add column if not exists name_v2 text, add column if not exists status_v2 text;
update public.wa_templates set name_v2 = name || '_v2' where code in ('B', 'C', 'D', 'M1', 'N') and name_v2 is null;

create or replace function public.wa_templates_atualizar(p jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if auth.role() <> 'service_role' then raise exception 'Só o servidor.'; end if;
  update public.wa_templates t set status = x.status, language = coalesce(x.language, t.language), checked_at = now()
    from jsonb_to_recordset(p) as x(name text, status text, language text)
   where x.name = t.name;
  update public.wa_templates t set status_v2 = x.status
    from jsonb_to_recordset(p) as x(name text, status text, language text)
   where x.name = t.name_v2;
  update public.wa_templates set checked_at = now() where checked_at is null or checked_at < now() - interval '1 minute';
end $function$;

-- Modelo novo aprovado: o consultor vai com o artigo. Senão, o nome só (modelo antigo, com "do" fixo).
create or replace function private.wa_v2(p_modelo text) returns boolean
language sql stable set search_path to '' as $$
  select coalesce((select t.status_v2 = 'APPROVED' from public.wa_templates t where t.code = p_modelo), false);
$$;

create or replace function private.wa_preparar(p_lead uuid, p_modelo text DEFAULT NULL::text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare l public.leads; c public.clients; v_nome text; v_mod text := p_modelo; v_int text; v jsonb; v_cons text;
begin
  select * into l from public.leads where id = p_lead;
  select * into c from public.clients where id = l.client_id;
  v_nome := private.wa_primeiro_nome(l.name);
  if v_nome is null then return jsonb_build_object('motivo', 'Nome em falta ou inválido'); end if;
  if coalesce(trim(c.wa_consultant_name), '') = '' and coalesce(v_mod, '') <> 'M3' then
    return jsonb_build_object('motivo', 'Falta o nome do consultor no cliente');
  end if;
  if v_mod is null then v_mod := private.wa_modelo(l.interest); end if;
  if v_mod in ('D', 'B', 'D2', 'B2') then
    v_int := private.wa_interesse(l.interest, left(v_mod, 1));
    if v_int is null then v_mod := case when v_mod like '%2' then 'C2' else 'C' end; end if;
  elsif v_mod = 'N' then
    v_int := coalesce(private.wa_interesse(l.interest, 'D'), 'um imóvel');
  end if;
  v_cons := trim(c.wa_consultant_name);
  if v_cons is not null and private.wa_v2(v_mod) then v_cons := c.wa_consultant_artigo || ' ' || v_cons; end if;
  v := jsonb_strip_nulls(jsonb_build_object('nome', v_nome, 'consultor', v_cons, 'interesse', v_int));
  return jsonb_build_object('modelo', v_mod, 'variaveis', v, 'texto', private.wa_texto(v_mod, v));
end $function$;

-- Texto guardado no histórico: com o modelo novo o consultor já traz "do " ou "da ".
create or replace function private.wa_equipa(p jsonb) returns text
language sql immutable set search_path to '' as $$
  select case when (p ->> 'consultor') ~ '^(do|da) ' then 'equipa ' || (p ->> 'consultor') else 'equipa do ' || (p ->> 'consultor') end;
$$;

create or replace function private.wa_texto(p_modelo text, p jsonb)
 returns text
 language sql
 immutable
 set search_path to ''
as $function$
  select case p_modelo
    when 'D' then format('Olá %s, aqui é a %s. Há algum tempo procurava %s. Ainda está à procura? E para comprar, tem algum imóvel que precise de vender primeiro?', p ->> 'nome', private.wa_equipa(p), p ->> 'interesse')
    when 'B' then format('Olá %s, aqui é a %s. Há algum tempo falou connosco sobre a venda de %s. Ainda pensa vender?', p ->> 'nome', private.wa_equipa(p), p ->> 'interesse')
    when 'C' then format('Olá %s, aqui é a %s. Há algum tempo entrou em contacto connosco sobre um imóvel. Neste momento está a pensar comprar ou vender casa?', p ->> 'nome', private.wa_equipa(p))
    when 'N' then format('Olá %s, aqui é a %s. Há uns dias pediu informações sobre %s e não conseguimos falar consigo. Ainda tem interesse?', p ->> 'nome', private.wa_equipa(p), p ->> 'interesse')
    when 'M1' then format('Olá %s, aqui é a %s. Acabámos de lhe ligar sobre o seu pedido e voltamos a ligar assim que possível. Se preferir, escolha a melhor altura:', p ->> 'nome', private.wa_equipa(p))
    when 'M3' then format('Olá %s, tentámos ligar agora e voltamos a ligar assim que possível. Se preferir, escolha a melhor altura:', p ->> 'nome')
    when 'R1' then format('Obrigado, %s! Vamos entrar em contacto consigo assim que possível.', p ->> 'nome')
    when 'R2' then format('Obrigado pela resposta, %s, e parabéns! Se precisar de alguma coisa no futuro, estamos por aqui.', p ->> 'nome')
    when 'R4' then format('Obrigado pela resposta, %s. Combinado, falamos mais à frente. Se precisar de alguma coisa antes, estamos por aqui.', p ->> 'nome')
    when 'R3' then format('Obrigado, %s. Não voltaremos a entrar em contacto.', p ->> 'nome')
  end;
$function$;

-- Nome do modelo na Meta: o novo quando o consultor já vai com o artigo, senão o antigo.
create or replace function private.wa_nome_modelo(t public.wa_templates, p jsonb) returns text
language sql immutable set search_path to '' as $$
  select case when t.name_v2 is not null and (p ->> 'consultor') ~ '^(do|da) ' then t.name_v2 else t.name end;
$$;

-- Envio: o nome do modelo na Meta acompanha as variáveis (modelo novo quando o consultor já leva o artigo).
create or replace function public.wa_reservar(p_limite integer DEFAULT 20)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  s public.leads_settings; q public.wa_queue; v_motivo text; v_prep jsonb; v_out jsonb := '[]'::jsonb; v_tpl public.wa_templates;
  v_hoje date := (now() at time zone 'Europe/Lisbon')::date; v_agora time := (now() at time zone 'Europe/Lisbon')::time; v_phone text;
begin
  if auth.role() <> 'service_role' then raise exception 'Só o envio automático.'; end if;
  select * into s from public.leads_settings limit 1;
  for q in
    update public.wa_queue w set status = 'sending'
     where w.id in (select x.id from public.wa_queue x where x.status = 'pending' and x.scheduled_for <= now()
                     order by x.scheduled_for, x.id limit p_limite for update skip locked)
    returning w.*
  loop
    v_motivo := null;
    if q.template not in ('M1', 'M3') and (not private.wa_dia_util(v_hoje) or v_agora >= s.wa_window_end or q.dia <> v_hoje) then
      v_motivo := 'Fora da janela de envio';
    end if;
    v_motivo := coalesce(v_motivo, private.wa_motivo_bloqueio(q.lead_id, q.template));
    if v_motivo is null then
      v_prep := private.wa_preparar(q.lead_id, q.template);
      v_motivo := v_prep ->> 'motivo';
    end if;
    if v_motivo is null and q.template <> 'M3' then
      select * into v_tpl from public.wa_templates t where t.code = v_prep ->> 'modelo';
      if coalesce(v_tpl.status, '') <> 'APPROVED' then v_motivo := 'Modelo ' || (v_prep ->> 'modelo') || ' ainda não aprovado na Meta'; end if;
    end if;
    if v_motivo is not null then
      update public.wa_queue set status = 'skipped', reason = v_motivo where id = q.id;
      continue;
    end if;
    update public.wa_queue set template = v_prep ->> 'modelo', variables = v_prep -> 'variaveis' where id = q.id;
    select '351' || phone_norm into v_phone from public.leads where id = q.lead_id;
    v_out := v_out || jsonb_build_object('queue_id', q.id, 'lead_id', q.lead_id, 'to', v_phone, 'modelo', v_prep ->> 'modelo',
               'template_name', private.wa_nome_modelo(v_tpl, v_prep -> 'variaveis'), 'language', coalesce(v_tpl.language, 'pt_PT'),
               'variaveis', v_prep -> 'variaveis', 'texto', v_prep ->> 'texto');
  end loop;
  return v_out;
end $function$;

-- Pequenas mudanças em funções já existentes (troço a troço, cada troço tem de existir uma vez).
do $$
declare
  alvos text[][] := array[
    -- Histórico das mensagens: o nome do modelo que foi mesmo enviado.
    ['public.wa_registar_envio(bigint,text,text)',
     'select name into v_tpl from public.wa_templates where code = q.template;',
     'select private.wa_nome_modelo(t, q.variables) into v_tpl from public.wa_templates t where t.code = q.template;'],
    -- Painel: modelos novos e o artigo de cada consultor.
    ['public.wa_painel()',
     '''status'', t.status, ''checked_at'', t.checked_at)',
     '''status'', t.status, ''checked_at'', t.checked_at, ''name_v2'', t.name_v2, ''status_v2'', t.status_v2)'],
    ['public.wa_painel()',
     '''wa_consultant_name'', c.wa_consultant_name,',
     '''wa_consultant_name'', c.wa_consultant_name, ''wa_consultant_artigo'', c.wa_consultant_artigo,'],
    -- Definir o artigo do consultor.
    ['public.wa_cliente_definir(uuid,jsonb)',
     '         weekend_enabled = coalesce((p ->> ''weekend_enabled'')::boolean, weekend_enabled)',
     '         weekend_enabled = coalesce((p ->> ''weekend_enabled'')::boolean, weekend_enabled),
         wa_consultant_artigo = case when p ->> ''wa_consultant_artigo'' in (''do'', ''da'') then p ->> ''wa_consultant_artigo'' else wa_consultant_artigo end']
  ];
  i int; d text; n int;
begin
  for i in 1 .. array_length(alvos, 1) loop
    d := pg_get_functiondef(alvos[i][1]::regprocedure);
    n := (length(d) - length(replace(d, alvos[i][2], ''))) / length(alvos[i][2]);
    if n <> 1 then raise exception 'Troço % encontrado % vezes (esperado 1).', i, n; end if;
    execute replace(d, alvos[i][2], alvos[i][3]);
  end loop;
end $$;
