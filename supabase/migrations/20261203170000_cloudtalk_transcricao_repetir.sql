-- Quando a CloudTalk manda o resumo de uma chamada mas não manda a transcrição, a nota do Claude não é escrita.
-- O leads-cloudtalk passa a pedir outra vez a transcrição dessas chamadas: no máximo 6 tentativas, com 30 minutos
-- entre elas, só para chamadas dos últimos 3 dias e com pelo menos 15 minutos.
alter table public.lead_call_insights
  add column if not exists tr_tries int not null default 0,
  add column if not exists tr_tried_at timestamptz;

-- Escolhe as chamadas a tentar e marca já a tentativa, para dois pedidos ao mesmo tempo não pedirem a mesma.
create or replace function public.leads_cloudtalk_sem_transcricao(p_limit int default 3)
returns text[]
language sql
security definer
set search_path to 'public'
as $$
  with t as (
  update public.lead_call_insights i
     set tr_tries = i.tr_tries + 1, tr_tried_at = now()
   where i.call_id in (
     select x.call_id from public.lead_call_insights x
      where (jsonb_typeof(x.ci -> 'transcript') is distinct from 'array' or jsonb_array_length(x.ci -> 'transcript') = 0)
        and x.tr_tries < 6
        and (x.tr_tried_at is null or x.tr_tried_at < now() - interval '30 minutes')
        and exists (select 1 from public.lead_events e
                     where e.type = 'call' and e.meta ->> 'call_id' = x.call_id
                       and e.created_at between now() - interval '3 days' and now() - interval '15 minutes')
      order by x.updated_at
      limit greatest(p_limit, 0)
      for update skip locked)
  returning i.call_id)
  select coalesce(array_agg(call_id), '{}') from t;
$$;
revoke all on function public.leads_cloudtalk_sem_transcricao(int) from public, anon, authenticated;
