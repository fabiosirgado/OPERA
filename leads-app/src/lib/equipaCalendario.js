// Calendário da equipa: datas das atividades, conflitos com ausências, eventos do Google e quem cobre a Closer.
// Sem base de dados nem rede, para se poder testar. O servidor (equipa-calendario) usa uma cópia exata deste ficheiro.
import { diaSemana, diaUtil, feriados, fimDeSemana, somaDias } from "./equipa.js";
import { atividadeNoDia, emLisboa, instante } from "./equipaPonto.js";

export const REPETICOES = [["", "Não repete"], ["ter_sex", "Terça a sexta"], ["semanal", "Todas as semanas"], ["mensal", "Todos os meses"]];
export const RESPOSTAS = { pendente: "ainda não respondeu", aceitou: "aceitou", recusou: "recusou", talvez: "talvez" };
const PARA_GOOGLE = { pendente: "needsAction", aceitou: "accepted", recusou: "declined", talvez: "tentative" };
const DO_GOOGLE = { accepted: "aceitou", declined: "recusou", tentative: "talvez" };

// Primeiro dia em que uma atividade que se repete acontece, a partir de `dia`. Nulo se não houver num ano.
export function primeiraOcorrencia(recorrencia, dia, base = dia) {
  if (!recorrencia) return dia;
  // A semana e o dia do mês são os do dia escolhido, mesmo quando esse dia calha num feriado.
  for (let n = 0, d = dia; n <= 366; n++, d = somaDias(d, 1)) {
    const certo = recorrencia === "ter_sex" ? diaSemana(d) >= 2 && diaSemana(d) <= 5
      : recorrencia === "semanal" ? diaSemana(d) === diaSemana(base) : d.slice(8) === base.slice(8);
    if (certo && diaUtil(d)) return d;
  }
  return null;
}

// Valida e prepara o que vem do formulário. agora: instante. Devolve { erro } ou { dados }.
export function prepararAtividade(f, agora) {
  const titulo = String(f.titulo || "").trim();
  const { dia: hoje } = emLisboa(agora);
  if (!titulo) return { erro: "Escreve o título da atividade." };
  if (titulo.length > 120) return { erro: "O título é demasiado comprido." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.dia || "") || Number.isNaN(Date.parse(f.dia))) return { erro: "Escolhe o dia." };
  if (!/^\d{2}:\d{2}$/.test(f.das || "") || !/^\d{2}:\d{2}$/.test(f.ate || "")) return { erro: "Escolhe a hora de início e de fim." };
  if (f.ate <= f.das) return { erro: "A hora de fim tem de ser depois da hora de início." };
  if (f.dia < hoje) return { erro: "Escolhe um dia de hoje em diante." };
  const recorrencia = f.recorrencia || null;
  if (recorrencia && !["ter_sex", "semanal", "mensal"].includes(recorrencia)) return { erro: "Repetição desconhecida." };
  if (recorrencia === "semanal" && fimDeSemana(f.dia)) return { erro: "As atividades que se repetem são só em dias úteis." };
  const dia = primeiraOcorrencia(recorrencia, f.dia);
  if (!dia) return { erro: "Não há nenhum dia útil com essa repetição." };
  return { dados: { titulo, inicio: new Date(instante(dia, f.das)).toISOString(), fim: new Date(instante(dia, f.ate)).toISOString(), recorrencia } };
}

// Uma série que já começou não muda para trás: o que mudar só vale a partir deste dia. Se a de hoje já começou, a partir de amanhã.
export function corteDaSerie(a, agora) {
  const { dia: hoje } = emLisboa(agora);
  return atividadeNoDia(a, hoje) && instante(hoje, emLisboa(a.inicio).hora) <= agora ? somaDias(hoje, 1) : hoje;
}

// Horas de uma atividade num dia, em ms.
export function horasNoDia(a, dia) {
  const inicio = instante(dia, emLisboa(a.inicio).hora);
  return { inicio, fim: inicio + (Date.parse(a.fim) - Date.parse(a.inicio)) };
}

// Uma ausência apanha estas horas do dia? Sem horas na ausência: o dia inteiro.
export const ausenteNasHoras = (x, dia, das, ate) => x.inicio <= dia && dia <= x.fim
  && (!x.hora_inicio || !x.hora_fim || (x.hora_inicio.slice(0, 5) < ate && das < x.hora_fim.slice(0, 5)));

// "de manhã", "de tarde", "das 11:00 às 12:00" ou nulo (dia inteiro).
export function parteDoDia(x) {
  if (!x.hora_inicio || !x.hora_fim) return null;
  const de = x.hora_inicio.slice(0, 5), ate = x.hora_fim.slice(0, 5);
  return de <= "09:30" && ate <= "14:00" ? "de manhã" : de >= "13:00" && ate >= "18:00" ? "de tarde" : `das ${de} às ${ate}`;
}

// ---------- Google Calendar
const ymd = (dia) => dia.replaceAll("-", "");
const hms = (hora) => `${hora.replace(":", "")}00`;
// O id do evento é o da linha no Leads: repetir um envio nunca cria um evento a dobrar.
export const idGoogle = (tipo, uuid) => tipo + uuid.replaceAll("-", "").toLowerCase();

// Regra de repetição, sem os feriados e os dias em que a empresa fecha (até três anos à frente).
export function repeticaoGoogle(a) {
  if (!a.recorrencia) return undefined;
  const { dia, hora } = emLisboa(a.inicio);
  const fim = a.recorrencia_fim ? `;UNTIL=${new Date(instante(a.recorrencia_fim, "23:59")).toISOString().replace(/[-:]|\.\d+/g, "")}` : "";
  const regra = a.recorrencia === "ter_sex" ? "FREQ=WEEKLY;BYDAY=TU,WE,TH,FR"
    : a.recorrencia === "semanal" ? `FREQ=WEEKLY;BYDAY=${["SU", "MO", "TU", "WE", "TH", "FR", "SA"][diaSemana(dia)]}` : `FREQ=MONTHLY;BYMONTHDAY=${+dia.slice(8)}`;
  const ano = +dia.slice(0, 4), fora = [];
  const naSerie = (d) => d > dia && (!a.recorrencia_fim || d <= a.recorrencia_fim) && (a.recorrencia === "ter_sex" ? diaSemana(d) >= 2 && diaSemana(d) <= 5
    : a.recorrencia === "semanal" ? diaSemana(d) === diaSemana(dia) : d.slice(8) === dia.slice(8));
  if (a.recorrencia === "mensal") {
    // Todos os meses: também salta quando o dia calha ao fim de semana.
    for (let m = 0; m < 36; m++) {
      const x = new Date(Date.UTC(ano, +dia.slice(5, 7) - 1 + m, +dia.slice(8))).toISOString().slice(0, 10);
      if (naSerie(x) && !diaUtil(x)) fora.push(x);
    }
  } else {
    for (let y = ano; y <= ano + 3; y++) for (const d of [...feriados(y), `${y}-12-24`, `${y}-12-31`].sort()) if (naSerie(d) && !fora.includes(d)) fora.push(d);
  }
  return [`RRULE:${regra}${fim}`, ...(fora.length ? [`EXDATE;TZID=Europe/Lisbon:${fora.map((d) => `${ymd(d)}T${hms(hora)}`).join(",")}`] : [])];
}

// convidados: [{ email, resposta }]
export function eventoAtividade(a, convidados) {
  const quando = (t) => { const x = emLisboa(t); return { dateTime: `${x.dia}T${x.hora}:00`, timeZone: "Europe/Lisbon" }; };
  return {
    summary: a.titulo, start: quando(a.inicio), end: quando(a.fim), ...(a.recorrencia ? { recurrence: repeticaoGoogle(a) } : {}),
    attendees: convidados.map((c) => ({ email: c.email, responseStatus: PARA_GOOGLE[c.resposta] || "needsAction" })),
    guestsCanInviteOthers: false, guestsCanModify: false, status: "confirmed",
  };
}
export const eventoFerias = (f, nome, email) => ({
  summary: `Férias: ${nome}`, start: { date: f.inicio }, end: { date: somaDias(f.fim, 1) }, attendees: [{ email, responseStatus: "accepted" }],
  transparency: "opaque", guestsCanInviteOthers: false, guestsCanModify: false, status: "confirmed",
});

// Respostas que vieram do Google, só as que existem mesmo: "needsAction" nunca apaga uma resposta dada no Leads.
export const respostasDoGoogle = (evento) => (evento.recurringEventId || evento.status === "cancelled" ? []
  : (evento.attendees || []).filter((x) => DO_GOOGLE[x.responseStatus] && x.email).map((x) => ({ email: x.email.toLowerCase(), resposta: DO_GOOGLE[x.responseStatus] })));

// ---------- Mês do calendário: semanas de segunda a sexta, com os dias vizinhos que completam a grelha.
export function semanasDoMes(mes) {
  const primeiro = `${mes.slice(0, 7)}-01`, ultimo = somaDias(`${somaDias(primeiro, 31).slice(0, 7)}-01`, -1);
  const semanas = [];
  for (let s = somaDias(primeiro, -((diaSemana(primeiro) + 6) % 7)); s <= ultimo; s = somaDias(s, 7)) {
    const dias = [0, 1, 2, 3, 4].map((n) => somaDias(s, n));
    if (dias.some((d) => d.slice(0, 7) === primeiro.slice(0, 7))) semanas.push(dias);
  }
  return { primeiro, ultimo, semanas };
}
export const motivoFechado = (dia) => (fimDeSemana(dia) || diaUtil(dia) ? null : /-12-(24|31)$/.test(dia) ? "Empresa fechada" : "Feriado");

// ---------- Quem faz as reuniões quando a Closer está de férias
const limpo = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const eDe = (texto, nome) => {
  const t = limpo(texto), n = limpo(nome);
  if (!t || !n) return false;
  // "Ana", "Ana Silva" e "Ana Maria Silva" são a mesma pessoa; "Ana Costa" não é a "Ana Silva".
  const pt = t.split(/\s+/), pn = n.split(/\s+/);
  return pt[0] === pn[0] && pt.slice(1).every((x) => pn.includes(x));
};
// coberturas: [{ de, para, inicio, fim }] · dia da reunião "AAAA-MM-DD" ou vazio (sem data, vale hoje).
export const coberturaNoDia = (nome, coberturas, dia) => (coberturas || []).find((c) => c.inicio <= dia && dia <= c.fim && eDe(nome, c.de)) || null;
export const agendaNoDia = (hosts, coberturas, dia) => [...new Set(hosts.map((h) => coberturaNoDia(h, coberturas, dia)?.para || h))];
