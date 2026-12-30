// Regras do módulo Equipa, sem base de dados: dias úteis, férias, conta do dia no ponto e
// distribuição de carteiras por peso. Tudo em funções puras para se poder testar.
// As datas são texto "AAAA-MM-DD"; as horas do ponto são milissegundos (Date.getTime()).

export const REGRAS = {
  margem_extra_min: 30,
  tolerancia_atraso_min: 10,
  gl_max_ferias_simultaneas: 1,
  max_dias_uteis_seguidos: 10,
  verao_max_dias_uteis: 10,
  antecedencia_semana_dias: 30,
  antecedencia_solto_dias_uteis: 5,
  fecho_mes_dias_uteis: 5,
  dia_trabalho_min: 480,
};

export const DIA = 86_400_000;
export const utc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const iso = (t) => new Date(t).toISOString().slice(0, 10);
export const somaDias = (s, n) => iso(utc(s) + n * DIA);
export const diaSemana = (s) => new Date(utc(s)).getUTCDay(); // 0 domingo ... 6 sábado
export const fimDeSemana = (s) => diaSemana(s) === 0 || diaSemana(s) === 6;

// Domingo de Páscoa (algoritmo de Meeus), para os feriados móveis.
function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

// Feriados nacionais obrigatórios. Os municipais não entram: a equipa é remota.
export function feriados(ano) {
  const p = pascoa(ano);
  const fixos = ["01-01", "04-25", "05-01", "06-10", "08-15", "10-05", "11-01", "12-01", "12-08", "12-25"].map((d) => `${ano}-${d}`);
  return new Set([...fixos, somaDias(p, -2), p, somaDias(p, 60)]);
}

const feriadosCache = new Map();
const eFeriado = (s) => {
  const ano = +s.slice(0, 4);
  if (!feriadosCache.has(ano)) feriadosCache.set(ano, feriados(ano));
  return feriadosCache.get(ano).has(s);
};

// A empresa fecha a 24 e a 31 de dezembro: não gastam saldo de ninguém.
const empresaFechada = (s) => s.endsWith("-12-24") || s.endsWith("-12-31");
export const diaUtil = (s) => !fimDeSemana(s) && !eFeriado(s) && !empresaFechada(s);

export function diasEntre(inicio, fim) {
  const dias = [];
  for (let d = inicio; d <= fim; d = somaDias(d, 1)) dias.push(d);
  return dias;
}
export const diasUteis = (inicio, fim) => diasEntre(inicio, fim).filter(diaUtil);
export const contaDiasUteis = (inicio, fim) => diasUteis(inicio, fim).length;

// Soma (ou subtrai) dias úteis a uma data.
export function somaDiasUteis(s, n) {
  let d = s, falta = Math.abs(n);
  const passo = n < 0 ? -1 : 1;
  while (falta > 0) { d = somaDias(d, passo); if (diaUtil(d)) falta -= 1; }
  return d;
}

// Dias extra do ano: aniversário do próprio e de cada filho menor, só quando calham em dia útil
// (ao fim de semana não passam para outro dia).
export function diasExtra(ficha, filhos, ano) {
  const extra = [];
  const noAno = (nasc) => `${ano}-${nasc.slice(5)}`;
  if (ficha.data_nascimento) {
    const d = noAno(ficha.data_nascimento);
    if (diaUtil(d)) extra.push({ dia: d, motivo: "Aniversário" });
  }
  for (const f of filhos || []) {
    const d = noAno(f.data_nascimento);
    const idade = ano - +f.data_nascimento.slice(0, 4);
    if (idade >= 0 && idade < 18 && diaUtil(d)) extra.push({ dia: d, motivo: `Aniversário de ${f.primeiro_nome}` });
  }
  return extra.sort((a, b) => a.dia.localeCompare(b.dia));
}

// Dias de férias por gozar no ano: os do ano menos os dias úteis já aprovados ou pedidos.
export function saldoFerias(ficha, ferias, ano) {
  const gastos = (ferias || [])
    .filter((f) => ["aprovado", "pedido", "excecao_pendente"].includes(f.estado))
    .reduce((n, f) => n + diasUteis(f.inicio, f.fim).filter((d) => d.startsWith(String(ano))).length, 0);
  return { total: ficha.dias_ferias_ano, gastos, livres: ficha.dias_ferias_ano - gastos };
}

export const sobrepoe = (a, b) => a.inicio <= b.fim && b.inicio <= a.fim;
export const ATIVAS = ["aprovado", "pedido", "excecao_pendente"];

// Semáforo de um pedido de férias. Verde: a Assistente de Operações aprova. Vermelho: só o admin.
// pedido: { user_id, inicio, fim } · pessoas: fichas ativas · ferias: todos os pedidos existentes
export function avaliarFerias({ pedido, pessoas, ferias, ausenciasAdmin = [], hoje, regras = REGRAS }) {
  const motivos = [];
  const eu = pessoas.find((p) => p.user_id === pedido.user_id);
  const uteis = diasUteis(pedido.inicio, pedido.fim);
  const outras = (ferias || []).filter((f) => f.id !== pedido.id && ATIVAS.includes(f.estado));
  const funcaoDe = (id) => pessoas.find((p) => p.user_id === id)?.funcao;

  if (uteis.length === 0) motivos.push("As datas não têm nenhum dia útil.");

  const ano = +pedido.inicio.slice(0, 4);
  const saldo = saldoFerias(eu, outras.filter((f) => f.user_id === eu.user_id), ano);
  if (uteis.length > saldo.livres) motivos.push(`Só tem ${saldo.livres} dias por gozar e pede ${uteis.length}.`);

  if (uteis.length > regras.max_dias_uteis_seguidos) motivos.push(`Mais de ${regras.max_dias_uteis_seguidos} dias úteis seguidos.`);

  // Antecedência: uma semana ou mais pede 30 dias; dias soltos pedem 5 dias úteis.
  if (hoje) {
    if (uteis.length >= 5) {
      if (somaDias(hoje, regras.antecedencia_semana_dias) > pedido.inicio) motivos.push(`Pedido com menos de ${regras.antecedencia_semana_dias} dias de antecedência.`);
    } else if (somaDiasUteis(hoje, regras.antecedencia_solto_dias_uteis) > pedido.inicio) {
      motivos.push(`Pedido com menos de ${regras.antecedencia_solto_dias_uteis} dias úteis de antecedência.`);
    }
  }

  if (eu.funcao === "gl") {
    const colegas = outras.filter((f) => f.user_id !== eu.user_id && funcaoDe(f.user_id) === "gl" && sobrepoe(f, pedido));
    if (colegas.length >= regras.gl_max_ferias_simultaneas) motivos.push("Coincide com as férias de outro Gestor de Leads.");

    // Verão: no máximo 2 semanas por pessoa entre julho e setembro.
    const noVerao = (d) => d.slice(5, 7) >= "07" && d.slice(5, 7) <= "09";
    const jaVerao = outras.filter((f) => f.user_id === eu.user_id).flatMap((f) => diasUteis(f.inicio, f.fim)).filter((d) => d.startsWith(String(ano)) && noVerao(d)).length;
    if (jaVerao + uteis.filter(noVerao).length > regras.verao_max_dias_uteis) motivos.push(`Mais de ${regras.verao_max_dias_uteis} dias úteis entre julho e setembro.`);

    // Dias soltos nunca à segunda-feira, que é o dia mais pesado.
    if (uteis.length < 5 && uteis.some((d) => diaSemana(d) === 1)) motivos.push("Dias soltos não podem calhar à segunda-feira.");
  }

  // Closer e Assistente de Operações: é o admin que cobre as duas, por isso nunca ao mesmo tempo
  // nem quando o admin está fora.
  if (["closer", "operacoes"].includes(eu.funcao)) {
    const outraFuncao = eu.funcao === "closer" ? "operacoes" : "closer";
    if (outras.some((f) => funcaoDe(f.user_id) === outraFuncao && sobrepoe(f, pedido))) {
      motivos.push(eu.funcao === "closer" ? "Coincide com as férias da Assistente de Operações." : "Coincide com as férias da Closer.");
    }
    if (ausenciasAdmin.some((a) => sobrepoe(a, pedido))) motivos.push("O Fábio está fora nessas datas.");
  }

  // Assistente de Operações: nunca nos primeiros dias úteis do mês (fecho e faturas).
  if (eu.funcao === "operacoes") {
    const noFecho = uteis.some((d) => {
      const primeiro = `${d.slice(0, 8)}01`;
      const limite = diaUtil(primeiro) ? somaDiasUteis(primeiro, regras.fecho_mes_dias_uteis - 1) : somaDiasUteis(primeiro, regras.fecho_mes_dias_uteis);
      return d <= limite;
    });
    if (noFecho) motivos.push(`Apanha os primeiros ${regras.fecho_mes_dias_uteis} dias úteis do mês.`);
  }

  return { semaforo: motivos.length ? "vermelho" : "verde", motivos, dias_uteis: uteis.length };
}

// Avalia um pedido que já foi feito, como se fosse no dia em que a pessoa o fez: contam as férias aprovadas e os
// pedidos anteriores ao dela. Assim a demora na resposta e os pedidos que chegam depois não lhe mudam a cor.
// pedido: a linha de equipa_ferias · diaDoPedido: o dia de pedido_em em Lisboa
export const avaliarPedido = ({ pedido, ferias, diaDoPedido, ...resto }) => avaliarFerias({
  ...resto, pedido, hoje: diaDoPedido,
  ferias: ferias.filter((f) => f.estado === "aprovado" || f.pedido_em < pedido.pedido_em),
});

// As semanas verdes mais perto das datas pedidas (uma ou mais semanas antes ou depois), por ordem de data.
export function semanasLivres({ pedido, hoje, max = 2, ate = 26, ...resto }) {
  const livres = [];
  for (let k = 1; k <= ate && livres.length < max; k += 1) {
    for (const n of [-7 * k, 7 * k]) {
      const p = { ...pedido, inicio: somaDias(pedido.inicio, n), fim: somaDias(pedido.fim, n) };
      if (p.inicio <= hoje || livres.length >= max) continue;
      const r = avaliarFerias({ ...resto, pedido: p, hoje });
      if (r.semaforo === "verde") livres.push({ inicio: p.inicio, fim: p.fim, dias_uteis: r.dias_uteis });
    }
  }
  return livres.sort((a, b) => a.inicio.localeCompare(b.inicio));
}

// Conta do dia. intervalos: [{ inicio, fim, tipo }] · chamadas: [{ inicio, fim }] · horario em minutos do dia.
// Só pede justificação quando o trabalho passa das 8 horas mais a margem, e o tempo de uma chamada
// começada dentro do horário que acaba depois dele não entra nessa conta (mas conta como trabalho).
export function contaDoDia({ intervalos, chamadas = [], fimHorario, inicioHorario, regras = REGRAS }) {
  const min = (a, b) => Math.max(0, Math.round((b - a) / 60_000));
  const soma = (tipos) => intervalos.filter((i) => tipos.includes(i.tipo)).reduce((n, i) => n + min(i.inicio, i.fim), 0);
  const trabalho = soma(["trabalho", "atividade", "fora_leads"]);
  const pausa = soma(["pausa"]);
  const almoco = soma(["almoco"]);
  const foraLeads = soma(["fora_leads"]);
  const inicio = intervalos.length ? Math.min(...intervalos.map((i) => i.inicio)) : null;
  const fim = intervalos.length ? Math.max(...intervalos.map((i) => i.fim)) : null;

  const chamadaAposHorario = chamadas
    .filter((c) => c.inicio < fimHorario && c.fim > fimHorario)
    .reduce((n, c) => n + min(fimHorario, c.fim), 0);

  const extra = Math.max(0, trabalho - regras.dia_trabalho_min);
  const extraSemChamada = Math.max(0, extra - chamadaAposHorario);
  return {
    inicio, fim, trabalho_min: trabalho, pausa_min: pausa, almoco_min: almoco, fora_leads_min: foraLeads,
    extra_min: extra,
    precisa_justificacao: extraSemChamada > regras.margem_extra_min,
    atraso: inicio != null && inicioHorario != null && min(inicioHorario, inicio) > regras.tolerancia_atraso_min,
  };
}

// Peso de um cliente a partir dos últimos 30 dias. As leads novas pesam mais, porque têm de ser
// ligadas no próprio dia. Em ausência a base de dados fica só em WhatsApp, por isso as chamadas
// à base de dados quase não passam para quem cobre.
export function pesoCliente({ novas, chamadas, dias_uteis = 22 }) {
  const novasDia = novas / dias_uteis, chamadasDia = chamadas / dias_uteis;
  const normal = novasDia * 3 + chamadasDia;
  const ausencia = novasDia * 3 + chamadasDia * 0.25;
  const classe = novasDia >= 2 ? "pesado" : novasDia >= 0.5 ? "medio" : "leve";
  return { normal: +normal.toFixed(2), ausencia: +ausencia.toFixed(2), classe };
}

// Distribui os clientes de quem está ausente pelos colegas.
// clientes: [{ id, peso, classe }] (peso em ausência) · colegas: [{ user_id, carga }] (carga normal da carteira própria)
// Regras: o mais pesado vai para quem tem menos carga; ninguém recebe mais do que a sua parte em
// número de clientes; dois pesados nunca ficam na mesma pessoa enquanto houver alternativa.
export function distribuir(clientes, colegas) {
  if (!colegas.length) return { itens: [], cargas: [] };
  const maxPorPessoa = Math.ceil(clientes.length / colegas.length);
  const estado = colegas.map((c) => ({ user_id: c.user_id, antes: c.carga, depois: c.carga, n: 0, pesados: 0 }));
  const itens = [];
  const ordem = [...clientes].sort((a, b) => b.peso - a.peso || String(a.id).localeCompare(String(b.id)));
  for (const cl of ordem) {
    let livres = estado.filter((e) => e.n < maxPorPessoa);
    if (cl.classe === "pesado") {
      const semPesado = livres.filter((e) => e.pesados === 0);
      if (semPesado.length) livres = semPesado;
    }
    const alvo = livres.sort((a, b) => a.depois - b.depois || String(a.user_id).localeCompare(String(b.user_id)))[0];
    alvo.depois = +(alvo.depois + cl.peso).toFixed(2);
    alvo.n += 1;
    if (cl.classe === "pesado") alvo.pesados += 1;
    itens.push({ client_id: cl.id, para_user_id: alvo.user_id, peso: cl.peso });
  }
  return { itens, cargas: estado.map(({ user_id, antes, depois, n }) => ({ user_id, antes, depois, clientes: n })) };
}

// Carga normal de cada pessoa: a soma dos pesos dos seus clientes (um cliente com dois gestores conta metade a cada um).
// linhas: [{ client_id, gestores: [user_id], novas, chamadas }]
export function cargaDe(userId, linhas) {
  return +linhas.filter((l) => l.gestores.includes(userId)).reduce((n, l) => n + pesoCliente(l).normal / l.gestores.length, 0).toFixed(2);
}

// Sugestão de quem fica com os clientes de um Gestor de Leads ausente entre duas datas. Ficam de fora os colegas também
// ausentes nessas datas e os clientes que já têm outro gestor presente.
export function sugerirRedistribuicao({ ausente, inicio, fim, pessoas, ferias, linhas }) {
  const fora = (id) => id === ausente || ferias.some((f) => f.user_id === id && f.estado === "aprovado" && sobrepoe(f, { inicio, fim }));
  const presentes = pessoas.filter((p) => p.funcao === "gl" && !fora(p.user_id)).map((p) => p.user_id);
  const clientes = linhas.filter((l) => l.gestores.includes(ausente) && !l.gestores.some((g) => presentes.includes(g)))
    .map((l) => { const p = pesoCliente(l); return { id: l.client_id, peso: p.ausencia, classe: p.classe }; });
  return distribuir(clientes, presentes.map((id) => ({ user_id: id, carga: cargaDe(id, linhas) })));
}
