-- OPERA Leads, Setting B2B: os emails de reunião são assinados pelo Gestor de Leads do cliente (pedido do Fábio,
-- 7 dez 2026), não por quem faz a reunião. Junta o campo "signer" ao que a função leads-lembretes recebe.
--
-- Nota (16 dez 2026): aplicada em produção a 7 dez 2026 sem ficar no repositório (versão 20261207172640).
-- Em produção foi aplicada como a função inteira; aqui fica como substituição do troço, com o mesmo resultado.
do $$
declare
  a text := $a$      'client', jsonb_build_object('name', c.name, 'reply_to', v_reply),$a$;
  b text := $b$      -- Quem assina o email: o Gestor de Leads do cliente (pedido do Fábio, 7 dez 2026), não quem faz a reunião.
      'signer', (select nullif(btrim(m.full_name), '') from public.profiles m where m.id = c.manager_id),
      'client', jsonb_build_object('name', c.name, 'reply_to', v_reply),$b$;
  d text := pg_get_functiondef('public.leads_lembretes_reservar(integer)'::regprocedure);
begin
  if position('''signer''' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'Ponto de inserção não encontrado.'; end if;
  execute replace(d, a, b);
end $$;
