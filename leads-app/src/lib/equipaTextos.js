// Textos e contas dos ecrãs do módulo Equipa. As regras estão em equipa.js, que o servidor também usa.
import { ATIVAS, DIA, REGRAS, diaSemana, diaUtil, somaDias, utc } from "./equipa.js";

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

export const conta = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
export const junta = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs.at(-1)}`);
export const TIPOS_FALTA = { outro: "Outro", doenca: "Doença", familia: "Família", consulta: "Consulta" };
// "12 jan, 9:30 às 13h" · "hoje, dia inteiro".
export const quandoFalta = (f, hoje) => `${f.dia === hoje ? "hoje" : diaCurto(f.dia)}, ${f.hora_inicio && f.hora_fim ? `${horaCurta(f.hora_inicio)} às ${horaCurta(f.hora_fim)}` : "dia inteiro"}`;
