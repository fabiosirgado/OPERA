-- API de clientes: receber do CRM do cliente os resultados e as notas das reuniões (pedido do Fábio, 30 dez 2026).
--   POST /leads/{ref}/outcome  { id, outcome, reason }
--   POST /leads/{ref}/notes    { id, body, title }
-- Só para clientes com etapas de resultado (setting). As restantes etapas continuam a ser só da OPERA.
-- O id é o identificador do registo no CRM: repetir o pedido com o mesmo id não aplica nada duas vezes.
-- opera.api_origin evita devolver ao CRM aquilo que ele próprio enviou.

create or replace function public.leads_api_outcome(p_client uuid, p_ref text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_lead uuid := private.leads_api_find(p_client, p_ref);
  v_old public.leads; v_from public.lead_stages; v_to public.lead_stages;
  v_id text; v_outcome text; v_reason text;
begin
  perform set_config('opera.api_origin', '1', true);
  if v_lead is null then return jsonb_build_object('http', 404, 'error', 'Lead não encontrada.'); end if;
  if jsonb_typeof(p) is distinct from 'object' then
    return jsonb_build_object('http', 400, 'error', 'O corpo tem de ser um objeto JSON.');
  end if;
  v_id := nullif(left(btrim(coalesce(p ->> 'id', '')), 200), '');
  v_outcome := lower(btrim(coalesce(p ->> 'outcome', '')));
  v_reason := nullif(left(btrim(coalesce(p ->> 'reason', '')), 1000), '');
  if v_id is null then
    return jsonb_build_object('http', 422, 'error', 'Indica id, o identificador deste registo no CRM.');
  end if;
  if v_outcome not in ('compareceu', 'nao_compareceu', 'fechado', 'perdido') then
    return jsonb_build_object('http', 422, 'error', 'outcome tem de ser compareceu, nao_compareceu, fechado ou perdido.');
  end if;
  if v_outcome = 'perdido' and v_reason is null then
    return jsonb_build_object('http', 422, 'error', 'Indica em reason o motivo de não ter fechado.');
  end if;

  select * into v_to from public.lead_stages where client_id = p_client and outcome = v_outcome limit 1;
  if v_to.id is null then
    return jsonb_build_object('http', 422, 'error', 'Este cliente não tem etapas de resultado da reunião.');
  end if;

  -- O bloqueio da lead faz esperar um segundo pedido igual que chegue ao mesmo tempo.
  select * into v_old from public.leads where id = v_lead for update;
  if exists (select 1 from public.lead_events e
              where e.lead_id = v_lead and e.meta ->> 'channel' = 'api'
                and e.meta ->> 'api_kind' = 'outcome' and e.meta ->> 'api_id' = v_id) then
    return jsonb_build_object('http', 200, 'status', 'existing', 'lead', private.leads_api_lead(v_lead));
  end if;

  select * into v_from from public.lead_stages where id = v_old.stage_id;
  if v_from.key is distinct from 'qualificada' and v_from.outcome is null then
    return jsonb_build_object('http', 409, 'error', 'A lead não tem uma reunião agendada nesta altura.',
                              'lead', private.leads_api_lead(v_lead));
  end if;
  if v_outcome = 'nao_compareceu' then
    if v_from.outcome in ('fechado', 'perdido') then
      return jsonb_build_object('http', 409, 'error', 'A lead já está fechada ou perdida.', 'lead', private.leads_api_lead(v_lead));
    end if;
    if v_old.meeting_at > now() then
      return jsonb_build_object('http', 409, 'error', 'A reunião desta lead ainda não aconteceu.', 'lead', private.leads_api_lead(v_lead));
    end if;
  end if;

  insert into public.lead_events (lead_id, type, title, body, author_id, meta)
  values (v_lead, 'auto', 'Resultado da reunião: ' || v_to.name,
          concat_ws(E'\n', 'Registado no CRM do cliente.', 'Motivo: ' || v_reason), null,
          jsonb_build_object('channel', 'api', 'api_kind', 'outcome', 'api_id', v_id));
  if v_old.stage_id is distinct from v_to.id then
    update public.leads set stage_id = v_to.id where id = v_lead;
  end if;
  return jsonb_build_object('http', 200, 'status', 'applied', 'lead', private.leads_api_lead(v_lead));
end $$;

create or replace function public.leads_api_note(p_client uuid, p_ref text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_lead uuid := private.leads_api_find(p_client, p_ref);
  v_id text; v_body text; v_title text;
begin
  perform set_config('opera.api_origin', '1', true);
  if v_lead is null then return jsonb_build_object('http', 404, 'error', 'Lead não encontrada.'); end if;
  if jsonb_typeof(p) is distinct from 'object' then
    return jsonb_build_object('http', 400, 'error', 'O corpo tem de ser um objeto JSON.');
  end if;
  v_id := nullif(left(btrim(coalesce(p ->> 'id', '')), 200), '');
  v_body := nullif(btrim(coalesce(p ->> 'body', '')), '');
  v_title := coalesce(nullif(left(btrim(coalesce(p ->> 'title', '')), 120), ''), 'Nota da reunião');
  if v_id is null then
    return jsonb_build_object('http', 422, 'error', 'Indica id, o identificador desta nota no CRM.');
  end if;
  if v_body is null then return jsonb_build_object('http', 422, 'error', 'Indica body, o texto da nota.'); end if;
  if length(v_body) > 4000 then
    return jsonb_build_object('http', 422, 'error', 'A nota tem de ter até 4000 caracteres.');
  end if;

  perform 1 from public.leads where id = v_lead for update;
  if exists (select 1 from public.lead_events e
              where e.lead_id = v_lead and e.meta ->> 'channel' = 'api'
                and e.meta ->> 'api_kind' = 'note' and e.meta ->> 'api_id' = v_id) then
    return jsonb_build_object('http', 200, 'status', 'existing');
  end if;
  insert into public.lead_events (lead_id, type, title, body, author_id, meta)
  values (v_lead, 'note', v_title, v_body, null,
          jsonb_build_object('channel', 'api', 'api_kind', 'note', 'api_id', v_id));
  return jsonb_build_object('http', 201, 'status', 'created');
end $$;

revoke all on function public.leads_api_outcome(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.leads_api_note(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.leads_api_outcome(uuid, text, jsonb) to service_role;
grant execute on function public.leads_api_note(uuid, text, jsonb) to service_role;
