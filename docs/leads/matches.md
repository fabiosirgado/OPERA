# OPERA Leads: matches

Junta quem tem casa com quem a procura: na base de cada cliente, entre clientes da OPERA (Rede OPERA) e com clientes investidores.

**Estado:** construído e testado fora da produção. A produção ainda não tem nada disto.

## Peças

| Onde | O quê |
|---|---|
| `supabase/migrations/20261222200000_leads_matches.sql` | Zonas, perfis, motor, respostas, conversa, avisos, medição e tarefas agendadas |
| `supabase/functions/leads-cloudtalk` | A leitura da chamada passa a devolver o imóvel e a procura; ação `match_notas` lê as notas antigas (só admin) |
| `supabase/functions/leads-notify` | Envia os emails dos matches a quem não tem notificações ligadas |
| `leads-app/src/screens/Matches.jsx` | Ecrã do cliente (consultor ou investidor) |
| `leads-app/src/screens/MatchesEquipa.jsx` | Ecrã da equipa OPERA: o que falta perguntar |
| `leads-app/src/screens/LeadMatchPanel.jsx` | Painéis na ficha da lead |
| `leads-app/src/screens/admin/MatchesAdmin.jsx` | Separador Matches do Dashboard Admin |
| `supabase/tests/matches.sql` | Testes na base de dados; desfaz tudo no fim |

## Regras

- **Match:** a zona e a tipologia decidem, o preço ordena. Fica de fora uma casa a mais de 1,5 vezes o valor máximo.
- **Própria base:** nomes visíveis; um utilizador aceita e fica aceite.
- **Rede:** cartão anónimo; o contacto do consultor só sai depois dos dois sins. Os dados da lead nunca passam para o outro cliente.
- **Investidor:** é um cliente do tipo investidor, só com critérios de procura. O consultor vê "Comprador direto".
- **Pessoa repetida:** se os dois clientes já têm o mesmo telefone na base, o par fica bloqueado e só a OPERA vê quantos são.
- **Tabelas fechadas:** não têm políticas de propósito. Só as funções `match_*` leem e escrevem.
- A rede precisa de duas coisas ligadas: `match_config.rede_ligada` (geral) e `match_clientes.rede` (cada cliente).

## Passagem à produção

1. Aplicar a migração. Nada aparece aos clientes: nenhum nasce com os matches ligados e a rede nasce desligada.
2. Publicar `leads-notify` e `leads-cloudtalk`, depois o site.
3. No Dashboard Admin, separador Matches: ligar um cliente e carregar em "Ler as notas".
4. Rever com esse cliente uma amostra dos matches antes de ligar os outros.
5. Ligar a rede só com a comissão fechada e a autorização de cada cliente validada por um advogado.
