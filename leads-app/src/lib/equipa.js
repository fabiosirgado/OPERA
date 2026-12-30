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

const DIA = 86_400_000;
const utc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const iso = (t) => new Date(t).toISOString().slice(0, 10);
export const somaDias = (s, n) => iso(utc(s) + n * DIA);
const diaSemana = (s) => new Date(utc(s)).getUTCDay(); // 0 domingo ... 6 sábado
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

const sobrepoe = (a, b) => a.inicio <= b.fim && b.inicio <= a.fim;
const ATIVAS = ["aprovado", "pedido", "excecao_pendente"];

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

// ---------- Textos e contas da Visão geral
export const FUNCOES = { gl: "Gestor de Leads", closer: "Closer", operacoes: "Assistente de Operações", admin: "Administrador", outro: "Outra função" };
export const primeiroNome = (nome) => (nome || "").trim().split(/\s+/)[0] || "";
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
export const nomeMes = (s) => MESES[+s.slice(5, 7) - 1];
export const diaExtenso = (s) => `${DIAS[diaSemana(s)]} ${+s.slice(8, 10)} de ${nomeMes(s)}`;
export const diaCurto = (s) => `${+s.slice(8, 10)} ${nomeMes(s).slice(0, 3)}`;
// "9 a 20 de agosto", "30 de agosto a 3 de setembro", "16 de agosto".
export function intervaloExtenso(inicio, fim) {
  if (inicio === fim) return `${+inicio.slice(8, 10)} de ${nomeMes(inicio)}`;
  if (inicio.slice(0, 7) === fim.slice(0, 7)) return `${+inicio.slice(8, 10)} a ${+fim.slice(8, 10)} de ${nomeMes(fim)}`;
  return `${+inicio.slice(8, 10)} de ${nomeMes(inicio)} a ${+fim.slice(8, 10)} de ${nomeMes(fim)}`;
}
const intervaloCurto = (inicio, fim) => (inicio === fim ? diaCurto(inicio)
  : inicio.slice(0, 7) === fim.slice(0, 7) ? `${+inicio.slice(8, 10)} a ${diaCurto(fim)}` : `${diaCurto(inicio)} a ${diaCurto(fim)}`);
// "09:30:00" → "9:30"; em ponto → "13h".
export const horaCurta = (h) => (h.slice(3, 5) === "00" ? `${+h.slice(0, 2)}h` : `${+h.slice(0, 2)}:${h.slice(3, 5)}`);

const lisboa = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
// Dia e hora de Lisboa de um instante: { dia: "2027-01-12", hora: "09:26" }.
export function emLisboa(t) {
  const p = Object.fromEntries(lisboa.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}
const minutos = (h) => +h.slice(0, 2) * 60 + +h.slice(3, 5);

export const REPETIR = { ter_sex: "Repete de terça a sexta.", semanal: "Repete todas as semanas.", mensal: "Repete todos os meses." };
// A atividade acontece neste dia? As que se repetem saltam fins de semana, feriados e dias em que a empresa fecha.
export function atividadeNoDia(a, dia) {
  if (a.cancelada) return false;
  const primeiro = emLisboa(a.inicio).dia;
  if (!a.recorrencia) return primeiro === dia;
  if (dia < primeiro || !diaUtil(dia)) return false;
  if (a.recorrencia === "ter_sex") return diaSemana(dia) >= 2 && diaSemana(dia) <= 5;
  if (a.recorrencia === "semanal") return diaSemana(dia) === diaSemana(primeiro);
  if (a.recorrencia === "mensal") return dia.slice(8) === primeiro.slice(8);
  return false;
}

// Situação de uma pessoa hoje. tipo: presente | atraso | ausente | fora (não entrou) | folga (dia sem trabalho).
// desde: instante do primeiro sinal do dia · hora: hora de agora, "HH:MM".
export function situacaoHoje({ ficha, desde, faltas = [], ferias = [], extras = [], hoje, hora, regras = REGRAS }) {
  if (!diaUtil(hoje)) return { tipo: "folga", texto: "Dia sem trabalho" };
  if (ferias.some((f) => f.estado === "aprovado" && f.inicio <= hoje && hoje <= f.fim)) return { tipo: "ausente", texto: "De férias" };
  if (extras.some((e) => e.dia === hoje)) return { tipo: "ausente", texto: "Dia extra" };
  const deHoje = faltas.filter((f) => f.dia === hoje);
  if (deHoje.some((f) => !f.hora_inicio || !f.hora_fim)) return { tipo: "ausente", texto: "Ausente" };
  const agora = deHoje.find((f) => f.hora_inicio.slice(0, 5) <= hora && hora < f.hora_fim.slice(0, 5));
  if (agora) return { tipo: "ausente", texto: `Ausente até às ${horaCurta(agora.hora_fim)}` };
  if (!desde) return { tipo: "fora", texto: "Ainda não entrou" };
  const entrada = emLisboa(desde).hora;
  // Uma falta que apanha o início do dia empurra a hora a que a pessoa devia entrar.
  const deManha = deHoje.find((f) => f.hora_inicio <= ficha.hora_inicio);
  const devia = deManha ? deManha.hora_fim : ficha.hora_inicio;
  const texto = `A trabalhar desde ${+entrada.slice(0, 2)}:${entrada.slice(3)}`;
  return minutos(entrada) - minutos(devia) > regras.tolerancia_atraso_min ? { tipo: "atraso", texto: `${texto}, com atraso` } : { tipo: "presente", texto };
}

// Próximas ausências, da mais perto para a mais longe: férias, faltas marcadas e dias extra.
export function proximasAusencias({ pessoas, ferias = [], faltas = [], hoje, ate = somaDias(hoje, 365), max = 5 }) {
  const lista = [];
  for (const p of pessoas) {
    const nome = primeiroNome(p.nome);
    for (const f of ferias) {
      if (f.user_id !== p.user_id || f.inicio <= hoje || !ATIVAS.includes(f.estado)) continue;
      lista.push({ inicio: f.inicio, quando: intervaloCurto(f.inicio, f.fim), texto: `${nome}, férias${f.estado === "aprovado" ? "" : " por aprovar"}` });
    }
    for (const f of faltas) if (f.user_id === p.user_id && f.dia > hoje) lista.push({ inicio: f.dia, quando: diaCurto(f.dia), texto: `${nome}, ausente` });
    for (const e of p.extras || []) {
      if (e.dia <= hoje) continue;
      lista.push({ inicio: e.dia, quando: diaCurto(e.dia), texto: `${nome}, ${e.motivo ? `${e.motivo[0].toLowerCase()}${e.motivo.slice(1)}, ` : ""}dia extra` });
    }
  }
  return lista.filter((x) => x.inicio <= ate).sort((a, b) => a.inicio.localeCompare(b.inicio) || a.texto.localeCompare(b.texto)).slice(0, max);
}

// Há quanto tempo o pedido foi feito antes das férias: "7 meses", "3 semanas", "4 dias".
export function antecedencia(pedidoEm, inicio) {
  const dias = Math.max(0, Math.round((utc(inicio) - utc(emLisboa(pedidoEm).dia)) / DIA));
  const n = (x, um, varios) => `${x} ${x === 1 ? um : varios}`;
  return dias >= 60 ? n(Math.floor(dias / 30.4), "mês", "meses") : dias >= 14 ? n(Math.floor(dias / 7), "semana", "semanas") : n(dias, "dia", "dias");
}
