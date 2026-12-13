-- Lead reenviada com o mesmo id externo (ex.: o GHL volta a mandar um contacto antigo) e com respostas do formulário:
-- em vez de só a marcar como repetida, junta as respostas à nota "Respostas do formulário" (ou cria a nota).
-- Não repete respostas que a lead já tem, não muda a etapa nem avisa ninguém.
do $$
declare d text; a text; b text;
begin
  d := pg_get_functiondef('private.leads_inbound_apply(bigint)'::regprocedure);
  a := E'external_id = v_ext;\n    if v_lead is not null then\n';
  b := a || $b$      if jsonb_typeof(p -> 'answers') = 'array' and jsonb_array_length(p -> 'answers') > 0 then
        v_note := (select string_agg(coalesce(nullif(trim(x ->> 'q'), ''), 'Resposta') || ': ' || coalesce(x ->> 'a', ''), E'\n')
                     from jsonb_array_elements(p -> 'answers') x);
        if v_note is not null and not exists (select 1 from public.lead_events e
                                               where e.lead_id = v_lead and position(v_note in coalesce(e.body, '')) > 0) then
          update public.lead_events e set body = concat_ws(E'\n\n', nullif(trim(e.body), ''), v_note)
           where e.id = (select x.id from public.lead_events x
                          where x.lead_id = v_lead and x.type = 'note' and x.title = 'Respostas do formulário'
                            and x.author_id is null
                          order by x.created_at limit 1);
          if not found then
            insert into public.lead_events (lead_id, type, title, body, author_id)
            values (v_lead, 'note', 'Respostas do formulário',
                    concat_ws(E'\n\n', nullif(trim(coalesce(p ->> 'message', '')), ''), v_note), null);
          end if;
        end if;
      end if;
$b$;
  if position(a in d) = 0 then raise exception 'Ponto de inserção não encontrado.'; end if;
  d := replace(d, a, b);
  execute d;
  if position('Não repete' in d) > 0 or position('jsonb_array_length(p -> ''answers'') > 0 then' || E'\n        v_note :=' in
       pg_get_functiondef('private.leads_inbound_apply(bigint)'::regprocedure)) = 0 then
    raise exception 'Correção não aplicada.';
  end if;
end $$;
