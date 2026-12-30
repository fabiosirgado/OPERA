-- Placar público do site (página principal, OPERA SA): contactos feitos e leads qualificadas.
-- Só devolve totais agregados e, nas últimas qualificações do dia, os minutos e o concelho procurado.
-- Nunca devolve nomes, contactos nem o cliente. Conta só clientes de imobiliário que não são internos.
-- Contacto = chamada registada ou mensagem de WhatsApp enviada (as respostas recebidas não contam).
-- Horário de serviço mostrado no site: dias úteis, das 9h às 19h de Lisboa.

create or replace function public.site_placar()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with agora as (
    select (now() at time zone 'Europe/Lisbon') as ts
  ),
  ev as (
    select e.lead_id, e.type, e.to_stage_id, e.created_at,
           (e.created_at at time zone 'Europe/Lisbon')::date as dia
      from public.lead_events e
      join public.leads l on l.id = e.lead_id
      join public.clients c on c.id = l.client_id
     where c.service_type = 'imobiliario'
       and c.leads_internal = false
       and (
         e.type = 'call'
         or (e.type = 'whatsapp' and e.meta->>'direcao' = 'out')
         or (e.type = 'stage' and e.to_stage_id in (select s.id from public.lead_stages s where s.key = 'qualificada'))
       )
  ),
  ref as (
    -- dia de referência: o dia útil mais recente com contactos
    select max(ev.dia) as dia from ev where ev.type <> 'stage' and extract(isodow from ev.dia) < 6
  ),
  ultimas as (
    select ev.lead_id, max(ev.created_at) as quando
      from ev, agora
     where ev.type = 'stage' and ev.dia = agora.ts::date
     group by ev.lead_id
     order by 2 desc
     limit 3
  )
  select jsonb_build_object(
    'contactos', (select count(*) from ev where ev.type <> 'stage'),
    'qualificadas', (select count(distinct ev.lead_id) from ev where ev.type = 'stage'),
    'dia', (select ref.dia from ref),
    'dia_e_hoje', (select ref.dia = agora.ts::date from ref, agora),
    'dia_contactos', (select count(*) from ev, ref where ev.type <> 'stage' and ev.dia = ref.dia),
    'dia_qualificadas', (select count(distinct ev.lead_id) from ev, ref where ev.type = 'stage' and ev.dia = ref.dia),
    'em_horario', (select extract(isodow from agora.ts) < 6 and extract(hour from agora.ts) >= 9 and extract(hour from agora.ts) < 19 from agora),
    'ultimas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'minutos', greatest(0, floor(extract(epoch from (now() - u.quando)) / 60))::int,
               'zona', (select coalesce(z.concelho, z.nome)
                          from public.match_perfis p
                          join public.match_zonas z on z.id = p.zonas[1]
                         where p.lead_id = u.lead_id
                         order by p.atualizado_em desc
                         limit 1)
             ) order by u.quando desc)
        from ultimas u), '[]'::jsonb)
  );
$$;

comment on function public.site_placar() is
  'Placar público do site: totais de contactos e leads qualificadas do OPERA SA, sem dados pessoais.';

revoke all on function public.site_placar() from public;
grant execute on function public.site_placar() to anon, authenticated, service_role;
