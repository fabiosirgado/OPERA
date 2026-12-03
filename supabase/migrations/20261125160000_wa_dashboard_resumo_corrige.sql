-- OPERA Leads, Dashboard: corrige a zona "Reativação por WhatsApp" (pedido do Fábio, 2026-11-25).
--  - "Enviadas" passa a contar também as que falharam (antes: 36 enviadas + 4 falhadas = na verdade 40 enviadas).
--  - "Reativadas / Disseram que sim" contava todas as leads com reactivated_at, e uma resposta escrita também marca
--    reactivated_at (para alguém ligar), incluindo respostas automáticas de empresas e "não, obrigado".
--    Agora as respostas dividem-se pelo estado atual da lead (wa_status), e as categorias somam "Responderam":
--    sim · escreveram (a ligar) · mais tarde · já não · não querem contactos.
create or replace function public.wa_dashboard_resumo(p_client uuid default null, p_period text default '7',
                                                       p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $function$
declare v_today timestamptz := date_trunc('day', now() at time zone 'Europe/Lisbon') at time zone 'Europe/Lisbon'; v_from timestamptz; v_to timestamptz;
begin
  if not private.leads_is_opera() then raise exception 'Sem acesso.'; end if;
  if not coalesce((select wa_live from public.leads_settings limit 1), false) then return null; end if;
  if p_period = 'custom' then
    v_from := p_from::timestamp at time zone 'Europe/Lisbon'; v_to := (p_to + 1)::timestamp at time zone 'Europe/Lisbon';
  else
    v_from := case p_period when '1' then v_today when '7' then now() - interval '7 days' when '30' then now() - interval '30 days' else '-infinity'::timestamptz end;
    v_to := 'infinity'::timestamptz;
  end if;
  return (
    with cl as (select id from public.clients where id in (select private.leads_active_client_ids()) and (p_client is null or id = p_client)),
    mo as (select * from public.wa_messages m where m.direction = 'out' and m.created_at >= v_from and m.created_at < v_to and m.client_id in (select id from cl)),
    mi as (select * from public.wa_messages m where m.direction = 'in' and m.created_at >= v_from and m.created_at < v_to and m.client_id in (select id from cl)),
    -- Leads que responderam no período, com o estado atual (a última decisão conta: escreveu e depois "Não quero contactos" = não contactar).
    rs as (select l.id, l.wa_status, l.reactivated_at from public.leads l where l.id in (select lead_id from mi)),
    st as (select
             count(*) filter (where wa_status = 'respondeu_sim') sim,
             count(*) filter (where wa_status = 'respondeu_mais_tarde') mais_tarde,
             count(*) filter (where wa_status = 'respondeu_ja_nao') ja_nao,
             count(*) filter (where wa_status = 'nao_contactar') nao_contactar,
             count(*) total
           from rs)
    select jsonb_build_object(
      -- Mensagens de reativação (modelos) e mensagens automáticas (respostas e pedidos de horário).
      'modelos_enviados', (select count(*) from mo where kind = 'template'),
      'modelos_entregues', (select count(*) from mo where kind = 'template' and status in ('delivered', 'read')),
      'modelos_lidos', (select count(*) from mo where kind = 'template' and status = 'read'),
      'modelos_falhados', (select count(*) from mo where kind = 'template' and status = 'failed'),
      'automaticas_entregues', (select count(*) from mo where kind <> 'template' and status in ('delivered', 'read')),
      'leads_contactadas', (select count(distinct lead_id) from mo where kind = 'template' and status in ('delivered', 'read')),
      'leads_responderam', (select total from st),
      'sim', (select sim from st),
      'mais_tarde', (select mais_tarde from st),
      'ja_nao', (select ja_nao from st),
      'nao_contactar', (select nao_contactar from st),
      -- Escreveram (ou outro estado): ficam com uma tarefa de chamada.
      'escreveram', (select total - sim - mais_tarde - ja_nao - nao_contactar from st),
      -- Das que disseram sim ou escreveram, quantas já chegaram a Qualificada depois de responder.
      'qualificadas', (select count(*) from rs where rs.reactivated_at is not null
                         and rs.wa_status not in ('nao_contactar', 'respondeu_ja_nao') and exists (
          select 1 from public.lead_events e join public.lead_stages s on s.id = e.to_stage_id
           where e.lead_id = rs.id and e.type = 'stage' and s.key = 'qualificada' and e.created_at >= rs.reactivated_at))
    ));
end $function$;

revoke all on function public.wa_dashboard_resumo(uuid, text, date, date) from public, anon;
grant execute on function public.wa_dashboard_resumo(uuid, text, date, date) to authenticated;
