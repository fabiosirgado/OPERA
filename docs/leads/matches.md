# OPERA Leads: matches

Junta quem tem casa com quem a procura: na base de cada cliente, entre clientes da OPERA (Rede OPERA) e com clientes investidores.

**Estado:** construído e testado fora da produção. A produção ainda não tem nada disto.

## Peças

| Onde | O quê |
|---|---|
| `supabase/migrations/20261222200000_leads_matches.sql` | Zonas, perfis, motor, respostas, conversa, avisos, medição e tarefas agendadas |
| `supabase/migrations/20261222210000_leads_matches_investidor.sql` | Investidor SA + Match, amostra e referências |
| `supabase/migrations/20261222220000_...` e `20261222230000_...` | Valores só para o admin; função própria e fila de leitura das notas |
| `supabase/functions/leads-matches` | Emails dos matches e leitura das notas pela IA. As funções `leads-notify` e `leads-cloudtalk` não mudam |
| `leads-app/src/screens/Matches.jsx` | Ecrã do cliente (consultor ou investidor) |
| `leads-app/src/screens/MatchesEquipa.jsx` | Ecrã da equipa OPERA: o que falta perguntar |
| `leads-app/src/screens/LeadMatchPanel.jsx` | Painéis na ficha da lead |
| `leads-app/src/screens/admin/MatchesAdmin.jsx` | Separador Matches do Dashboard Admin |
| `supabase/tests/matches.sql` | Testes na base de dados; desfaz tudo no fim |

## Regras

- **Match:** a zona e a tipologia decidem, o preço ordena. Fica de fora uma casa a mais de 1,5 vezes o valor máximo, e abaixo de 60% do valor nunca é forte. A lista junta os compradores por casa: mostra os 5 melhores e abre os restantes no botão "Ver mais", sem as sugestões fracas.
- **Própria base:** nomes visíveis; um utilizador aceita e fica aceite.
- **Rede:** cartão anónimo; o contacto do consultor só sai depois dos dois sins. Os dados da lead nunca passam para o outro cliente.
- **Investidor:** é um cliente SA do tipo investidor que paga o Match à parte (500 € por mês por defeito, `match_config.match_investidor_valor`). O que procura fica em Matches; nas leads dele só conta a casa. O consultor vê "Comprador direto". Sem Match pago vê só quantas casas encaixam.
- **Referências:** o investidor pode passar à rede um proprietário que não lhe interessa, com a autorização dele registada. Só chega a consultores com as referências ligadas e na zona certa. O primeiro a aceitar fica com a lead na base. As referências não têm valor cobrado. O valor do Match só aparece no Dashboard Admin: o servidor não o entrega aos clientes, por isso tem de estar no contrato.
- **Pessoa repetida:** se os dois clientes já têm o mesmo telefone na base, o par fica bloqueado e só a OPERA vê quantos são.
- **Em revisão:** todos os clientes começam assim. Os matches correm e a OPERA vê-os, mas o cliente não vê nem recebe nada até se escolher "OPERA e cliente" no Dashboard Admin.
- **Tabelas fechadas:** não têm políticas de propósito. Só as funções `match_*` leem e escrevem.
- A rede precisa de duas coisas ligadas: `match_config.rede_ligada` (geral) e `match_clientes.rede` (cada cliente).

## Passagem à produção

1. Aplicar as treze migrações. Nada aparece aos clientes: nenhum nasce com os matches ligados e a rede nasce desligada.
2. Publicar a função nova `leads-matches`, depois o site.
3. No Dashboard Admin, separador Matches: ligar um cliente; a leitura das notas começa sozinha (ou no botão).
4. Rever com esse cliente uma amostra dos matches antes de ligar os outros.
5. Ligar a rede só com a comissão fechada e a autorização de cada cliente validada por um advogado.

## Ecrãs do cliente

- **Entrar na rede:** a OPERA convida (caixa em Dashboard Admin) e o administrador do cliente aceita as regras na aplicação (`match_rede_entrar`). Só depois vê cartões e só depois os outros veem os dele. Fica registado quem aceitou e quando.
- **Marquei visita e Já falei com os dois** aceitam o match da própria base e registam o passo. Visita marcada não conta como visita feita.
- **Conversas:** com os matches ligados, o cliente tem num só ecrã as sugestões, os consultores com quem fez match e a equipa OPERA. A janela do match só tem um botão que abre a conversa. As mensagens são só dos dois consultores: a equipa OPERA vê que houve match e o que avançou, mas não o que escrevem, nem em "Ver como o cliente".
- **Barra de baixo no telemóvel:** só aparece aos clientes com os matches ligados.
