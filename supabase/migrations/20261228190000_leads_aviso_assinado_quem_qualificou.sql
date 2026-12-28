-- Aviso "Lead qualificada" na conversa com o cliente: assina quem qualificou a lead.
-- Até aqui assinava sempre o gestor do cliente e, sem gestor definido, o administrador, mesmo que outra pessoa a tivesse qualificado.
-- Se a mudança não vier de alguém ativo da equipa OPERA (automatismos, por exemplo), fica como antes: gestor e depois administrador.
do $mig$
declare v text := pg_get_functiondef('private.leads_push_notification()'::regprocedure);
        a text := '    select p.id into v_author from public.profiles p
     where p.leads_status = ''ativo'' and (p.id = v_client.manager_id or p.leads_role = ''admin'')
     order by (p.id = v_client.manager_id) desc, p.created_at limit 1;';
begin
  if v like '%p.id = auth.uid()%' then return; end if;
  if position(a in v) = 0 then raise exception 'leads_push_notification não tem o texto esperado.'; end if;
  execute replace(v, a, '    select p.id into v_author from public.profiles p
     where p.leads_status = ''ativo'' and (p.id = v_client.manager_id or p.leads_role = ''admin'' or (p.id = auth.uid() and p.leads_role = ''gestor''))
     order by (p.id = auth.uid()) desc nulls last, (p.id = v_client.manager_id) desc nulls last, p.created_at limit 1;');
end $mig$;

-- Avisos já enviados em clientes sem gestor principal preenchido, que saíram em nome do administrador: passam para quem qualificou.
-- Tem de correr antes de preencher o gestor, mais abaixo.
update public.client_messages m set author_id = e.author_id
  from public.clients c, public.lead_events e, public.profiles p
 where m.auto = 'qualificada' and c.id = m.client_id and c.manager_id is null
   and e.lead_id = m.lead_id and e.type = 'stage' and e.created_at = m.created_at
   and p.id = e.author_id and p.leads_role in ('admin', 'gestor') and e.author_id <> m.author_id;

-- O gestor está em client_managers (o que o ecrã mostra) e o principal também em clients.manager_id (avisos, emails e resumos das chamadas).
-- Onde só o primeiro ficou preenchido, preenche o segundo.
update public.clients c
   set manager_id = (select m.user_id from public.client_managers m where m.client_id = c.id order by m.position limit 1)
 where c.manager_id is null and exists (select 1 from public.client_managers m where m.client_id = c.id);
