-- Dashboard de Setting: os números de contacto do Dashboard geral (chamadas feitas, atendidas, tentativas, conversas,
-- tempo de conversa, horas em chamada, WhatsApp) e o trabalho na base de dados (leads BD trabalhadas e recuperadas).
-- Mesmas regras do Dashboard geral: atendida = atendeu e falou 10 s ou mais; conversa = atendida com 1 min ou mais.
do $$
declare
  alvos text[][] := array[
    ['public.leads_setting_dashboard(uuid,uuid,text,date,date,text)',
     '           count(*) filter (where type = ''call'' and coalesce(meta ->> ''direction'', '''') <> ''incoming'') as chamadas
      from ev',
     '           count(*) filter (where type = ''call'' and coalesce(meta ->> ''direction'', '''') <> ''incoming'') as chamadas,
           count(*) filter (where type = ''call'' and coalesce(meta ->> ''direction'', '''') <> ''incoming''
                              and (meta ->> ''answered'') = ''true'' and coalesce((meta ->> ''duration_s'')::numeric, 0) >= 10) as atendidas,
           count(distinct lead_id) filter (where type = ''call'' and coalesce(meta ->> ''direction'', '''') <> ''incoming'') as leads_chamadas,
           count(*) filter (where type = ''whatsapp'' and meta ->> ''direcao'' = ''out'') as whatsapp,
           count(*) filter (where type = ''call'' and coalesce(meta ->> ''direction'', '''') <> ''incoming''
                              and (meta ->> ''answered'') = ''true'' and coalesce((meta ->> ''duration_s'')::numeric, 0) >= 60) as conversas,
           avg((meta ->> ''duration_s'')::numeric) filter (where type = ''call'' and coalesce(meta ->> ''direction'', '''') <> ''incoming''
                              and (meta ->> ''answered'') = ''true'' and coalesce((meta ->> ''duration_s'')::numeric, 0) >= 60) as conversa_media_s,
           percentile_cont(0.5) within group (order by (meta ->> ''duration_s'')::numeric)
             filter (where type = ''call'' and coalesce(meta ->> ''direction'', '''') <> ''incoming''
                       and (meta ->> ''answered'') = ''true'' and coalesce((meta ->> ''duration_s'')::numeric, 0) >= 60) as conversa_mediana_s,
           coalesce(sum(coalesce((meta ->> ''total_s'')::numeric, (meta ->> ''duration_s'')::numeric, 0))
             filter (where type = ''call'' and coalesce(meta ->> ''direction'', '''') <> ''incoming''), 0) as tel_out_s,
           coalesce(sum(coalesce((meta ->> ''total_s'')::numeric, (meta ->> ''duration_s'')::numeric, 0))
             filter (where type = ''call'' and coalesce(meta ->> ''direction'', '''') = ''incoming''), 0) as tel_in_s,
           count(distinct lead_id) filter (where origem = ''bd'' and ((type = ''call'' and coalesce(meta ->> ''direction'', '''') <> ''incoming'')
                                                                    or (type = ''whatsapp'' and meta ->> ''direcao'' = ''out''))) as bd_trabalhadas
      from ev'],
    ['public.leads_setting_dashboard(uuid,uuid,text,date,date,text)',
     '        ''contactos'', a.contactos,',
     '        ''contactos'', a.contactos, ''chamadas'', a.chamadas, ''atendidas'', a.atendidas, ''tentativas'', a.chamadas - a.atendidas,
        ''leads_chamadas'', a.leads_chamadas, ''whatsapp'', a.whatsapp, ''conversas'', a.conversas,
        ''conversa_media_s'', round(a.conversa_media_s), ''conversa_mediana_s'', round(a.conversa_mediana_s::numeric),
        ''telefone_s'', a.tel_out_s + a.tel_in_s, ''telefone_out_s'', a.tel_out_s, ''telefone_in_s'', a.tel_in_s,
        ''bd_trabalhadas'', a.bd_trabalhadas,']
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
