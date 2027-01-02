-- Calendário do Dashboard Admin: dia em que cada custo mensal sai da conta.
-- 0 = último dia útil do mês (salários), 1 a 31 = dia fixo, vazio = dia em que o custo começou (débitos diretos).
alter table public.opera_custos
  add column if not exists dia_pagamento smallint check (dia_pagamento between 0 and 31);

comment on column public.opera_custos.dia_pagamento is
  'Dia do mês em que o custo mensal sai da conta: 0 = último dia útil, 1 a 31 = dia fixo, null = dia de inicio.';

-- Salários (equipa) saem no último dia útil do mês.
update public.opera_custos set dia_pagamento = 0
where tipo = 'mensal' and dia_pagamento is null
  and (descricao ilike 'Gestor de Leads%' or descricao ilike 'Back office:%' or descricao ilike 'Comercial B2B:%');
