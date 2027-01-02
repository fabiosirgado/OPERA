-- Férias registadas pela gestão entram já decididas: a pessoa é avisada (ou o Fábio, se for exceção), também quando são anuladas.
create or replace function public.equipa_ferias_avisa() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_nome text := private.equipa_nome(new.user_id); v_datas text := private.equipa_datas(new.inicio, new.fim); v_k text := 'ferias:' || new.id || ':' || extract(epoch from clock_timestamp()) || ':';
begin
  if new.estado = 'pedido' and (tg_op = 'INSERT' or new.pedido_em is distinct from old.pedido_em) then
    perform private.equipa_avisar(private.equipa_quem_decide(new.user_id), v_k || 'pedido', 'Pedido de férias', v_nome || ' pediu férias: ' || v_datas || '. O pedido está ' || new.semaforo || '.', 'ferias');
  end if;
  if new.estado is distinct from old.estado then
    if new.estado = 'excecao_pendente' then
      perform private.equipa_avisar(private.equipa_fabio(), v_k || 'excecao', 'Exceção de férias por decidir', 'Férias de ' || v_nome || ': ' || v_datas || '. O pedido está vermelho e só tu podes abrir a exceção.', 'ferias');
    elsif new.estado = 'aprovado' then
      perform private.equipa_avisar(array[new.user_id], v_k || 'aprovado', 'Férias aprovadas', 'As tuas férias estão aprovadas: ' || v_datas || '.', 'espaco');
    elsif new.estado = 'cancelado' and old.estado = 'aprovado' then
      perform private.equipa_avisar(array[new.user_id], v_k || 'anulado', 'Férias anuladas', 'As tuas férias foram anuladas: ' || v_datas || '.', 'espaco');
    elsif new.estado = 'recusado' then
      perform private.equipa_avisar(array[new.user_id], v_k || 'recusado', 'Férias não aprovadas', 'O teu pedido de férias não foi aprovado: ' || v_datas || '.', 'espaco');
    end if;
  elsif new.proposta_em is not null and new.proposta_em is distinct from old.proposta_em then
    perform private.equipa_avisar(array[new.user_id], v_k || 'proposta', 'Outras datas para as tuas férias', 'Tens uma proposta de datas por responder: ' || private.equipa_datas(new.proposta_inicio, new.proposta_fim) || '.', 'espaco');
  elsif old.proposta_por is not null and new.proposta_por is null and new.pedido_em = old.pedido_em then
    perform private.equipa_avisar(array[old.proposta_por], v_k || 'proposta_recusada', 'Proposta não aceite', v_nome || ' não aceitou as datas propostas: ' || private.equipa_datas(old.proposta_inicio, old.proposta_fim) || '.', 'ferias');
  end if;
  return null;
end;
$$;
