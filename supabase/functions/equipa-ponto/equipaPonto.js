// Ponto: transforma os registos de um dia em intervalos e na conta do dia. Sem base de dados, para se poder testar.
// Os Gestores de Leads têm ponto automático (uso da app, chamadas e ações nas leads). As outras funções trabalham
// muito fora do Leads e marcam o ponto com botões. O servidor usa uma cópia exata deste ficheiro.
import { REGRAS, contaDoDia, diaSemana, diaUtil } from "./equipa.js";

const lisboa = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
// Dia e hora de Lisboa de um instante: { dia: "2027-01-12", hora: "09:26" }.
export function emLisboa(t) {
  const p = Object.fromEntries(lisboa.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}

// A atividade acontece neste dia? As que se repetem saltam fins de semana, feriados e dias em que a empresa fecha.
export function atividadeNoDia(a, dia) {
  if (a.cancelada) return false;
  const primeiro = emLisboa(a.inicio).dia;
  if (!a.recorrencia) return primeiro === dia;
  if (dia < primeiro || (a.recorrencia_fim && dia > a.recorrencia_fim) || !diaUtil(dia)) return false;
  if (a.recorrencia === "ter_sex") return diaSemana(dia) >= 2 && diaSemana(dia) <= 5;
  if (a.recorrencia === "semanal") return diaSemana(dia) === diaSemana(primeiro);
  if (a.recorrencia === "mensal") return dia.slice(8) === primeiro.slice(8);
  return false;
}

const MIN = 60_000;
export const PAUSA_MIN = 10; // mais de 10 minutos sem atividade é pausa, como no Dashboard
export const pontoManual = (funcao) => funcao !== "gl";

// Instante (ms) de uma hora de Lisboa: instante("2027-01-12", "09:30").
export function instante(dia, hora) {
  const alvo = Date.parse(`${dia}T${hora.slice(0, 5)}:00Z`);
  const visto = emLisboa(alvo);
  return alvo - (Date.parse(`${visto.dia}T${visto.hora}:00Z`) - alvo);
}

// O que cada motivo de pausa do Power da Fila quer dizer no ponto.
const POWER = { "Almoço": "almoco", "Pausa pessoal": "pausa", "Outro": "pausa" };
const tipoPower = (motivo) => POWER[motivo] || "fora_leads";

// Junta intervalos que se tocam ou que distam até `folga`.
function junta(xs, folga) {
  const r = [];
  for (const x of [...xs].sort((a, b) => a.inicio - b.inicio)) {
    const u = r.at(-1);
    if (u && x.inicio - u.fim <= folga) u.fim = Math.max(u.fim, x.fim);
    else r.push({ inicio: x.inicio, fim: x.fim });
  }
  return r;
}
const apanha = (xs, a, b) => xs.find((x) => x.inicio <= a && x.fim >= b);

// fontes (horas em ms): sinais, chamadas [{inicio,fim}], eventos [ms], pausas [{motivo,inicio,fim}],
// picagens [{tipo,inicio,fim,corrigida}], atividades [{titulo,inicio,fim,recorrencia}], faltas [{hora_inicio,hora_fim}],
// ausente (férias ou dia extra), respostas [{tipo,inicio,fim,descricao}]
export function montarDia({ funcao, dia, agora, ficha, fontes, regras = REGRAS }) {
  const { sinais = [], chamadas = [], eventos = [], pausas = [], picagens = [], respostas = [] } = fontes;
  const manual = pontoManual(funcao);
  const inicioHorario = instante(dia, ficha.hora_inicio), fimHorario = instante(dia, ficha.hora_fim);
  const hoje = emLisboa(agora).dia === dia;
  const faltas = (fontes.faltas || []).map((f) => (f.hora_inicio && f.hora_fim
    ? { inicio: instante(dia, f.hora_inicio), fim: instante(dia, f.hora_fim) } : { inicio: instante(dia, "00:00"), fim: instante(dia, "23:59") }));

  const atividades = fontes.ausente ? [] : (fontes.atividades || []).filter((a) => atividadeNoDia(a, dia))
    .map((a) => { const inicio = instante(dia, emLisboa(a.inicio).hora); return { inicio, fim: Math.min(agora, inicio + (Date.parse(a.fim) - Date.parse(a.inicio))), titulo: a.titulo }; })
    .filter((a) => a.fim > a.inicio && !faltas.some((f) => f.inicio < a.fim && a.inicio < f.fim));

  // Quem se esqueceu de terminar o dia: até indicar a hora, conta até ao fim do horário.
  const esquecido = !hoje && picagens.some((p) => !p.fim);
  const marcas = manual ? picagens.map((p) => ({ ...p, fim: p.fim || Math.max(p.inicio, hoje ? agora : fimHorario) })).filter((p) => p.fim > p.inicio) : [];
  const blocos = manual ? [] : junta([...sinais, ...chamadas, ...eventos.map((t) => ({ inicio: t, fim: t })), ...atividades], PAUSA_MIN * MIN);
  const tudo = [...marcas, ...blocos, ...atividades];
  if (!tudo.length) return null;

  const span = { inicio: Math.min(...tudo.map((x) => x.inicio)), fim: Math.max(...tudo.map((x) => x.fim)) };
  const power = pausas.map((p) => ({ ...p, fim: p.fim || span.fim }));
  const cortes = [...new Set([...tudo, ...faltas, ...power, ...respostas].flatMap((x) => [x.inicio, x.fim]).concat(span.inicio, span.fim))]
    .filter((t) => t >= span.inicio && t <= span.fim).sort((a, b) => a - b);

  const classifica = (a, b) => {
    const at = apanha(atividades, a, b);
    if (at) return { tipo: "atividade", origem: "calendario", descricao: at.titulo };
    if (manual) {
      const m = apanha(marcas, a, b);
      if (m) return { tipo: m.tipo, origem: m.corrigida ? "colaborador" : "auto", descricao: m.corrigida ? "Hora indicada pela própria pessoa" : null };
      return apanha(faltas, a, b) ? null : { tipo: "pausa", origem: "auto", descricao: null };
    }
    if (apanha(blocos, a, b)) return { tipo: "trabalho", origem: "auto", descricao: null };
    if (apanha(faltas, a, b)) return null;
    const r = apanha(respostas, a, b);
    if (r) return { tipo: r.tipo, origem: "colaborador", descricao: r.descricao || null };
    const p = apanha(power, a, b);
    return p ? { tipo: tipoPower(p.motivo), origem: "auto", descricao: p.motivo } : { tipo: "pausa", origem: "auto", descricao: null };
  };
  let ints = [];
  for (let i = 1; i < cortes.length; i++) {
    const c = classifica(cortes[i - 1], cortes[i]);
    if (c) ints.push({ inicio: cortes[i - 1], fim: cortes[i], ...c });
  }
  // Restos de poucos minutos à volta de uma pausa já explicada ficam com ela.
  const resto = (x) => !manual && x.tipo === "pausa" && x.origem === "auto" && !x.descricao && x.fim - x.inicio <= PAUSA_MIN * MIN;
  const explicada = (x) => x && ["pausa", "almoco", "fora_leads"].includes(x.tipo) && (x.descricao || x.origem === "colaborador");
  ints = ints.map((x, i) => {
    if (!resto(x)) return x;
    const v = [ints[i - 1], ints[i + 1]].find((y) => explicada(y) && (y.fim === x.inicio || y.inicio === x.fim));
    return v ? { ...v, inicio: x.inicio, fim: x.fim } : x;
  });
  const intervalos = [];
  for (const x of ints) {
    const u = intervalos.at(-1);
    if (u && u.fim === x.inicio && u.tipo === x.tipo && u.origem === x.origem && u.descricao === x.descricao) u.fim = x.fim;
    else intervalos.push({ ...x });
  }

  // Uma falta que apanha o início do dia empurra a hora a que a pessoa devia entrar.
  const manha = faltas.find((f) => f.inicio <= inicioHorario && f.fim > inicioHorario);
  const conta = contaDoDia({ intervalos, chamadas, fimHorario, inicioHorario: diaUtil(dia) ? manha?.fim ?? inicioHorario : null, regras: { ...REGRAS, ...regras } });
  return { intervalos, conta, esquecido };
}

// A última pausa que o Leads não sabe explicar. Só no ponto automático: nos botões a própria pessoa já disse o que foi.
export const porExplicar = (x) => x.tipo === "pausa" && x.origem === "auto" && !x.descricao && x.fim - x.inicio > PAUSA_MIN * MIN;
export const perguntaDoDia = (intervalos, funcao) => (pontoManual(funcao) ? null : intervalos.filter(porExplicar).at(-1) || null);

// "7h53", "45 min".
export const horasMin = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, "0") : ""}`);
