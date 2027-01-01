// Setting B2B (docs/setting/especificacao_setting.md). Cada cliente tem um tipo de serviço: imobiliário (todos os
// clientes de sempre, sem nenhuma mudança) ou setting. Num cliente de setting as etapas base mantêm as chaves e
// mostram outro nome (lead_stages.name_setting), a etapa "imoveis" fica escondida, os campos de qualificação são os
// do cliente e há quatro etapas do cliente com o resultado da reunião (lead_stages.outcome).
import { QUAL_FIELDS, SOURCES } from "./format.js";

export const OUTCOMES = [["compareceu", "Compareceu"], ["nao_compareceu", "Não compareceu"], ["fechado", "Fechado"], ["perdido", "Perdido"]];
const HIDDEN_KEYS = new Set(["imoveis"]);
// Campos de imobiliário de sempre, no formato dos campos por cliente.
const IMOB_FIELDS = QUAL_FIELDS.map((key) => ({ key, type: "texto" }));
// Motivos de desqualificação dos clientes de imobiliário (SA) que não têm lista própria.
export const DESQ_IMOB = ["Sem interesse", "Não atende", "Já comprou ou vendeu", "Contacto errado", "Fora da zona", "Outro"];

// cfg: lista de { id, service_type, qual_fields, desq_reasons } (uma linha por cliente).
export function makeSetting(stages, cfg, clients = []) {
  const byClient = new Map((cfg || []).map((c) => [c.id, c]));
  const idByName = new Map(clients.map((c) => [c.name, c.id]));
  const isSetting = (cid) => byClient.get(cid)?.service_type === "setting";
  const stageName = (s, cid) => (s && s.name_setting && isSetting(cid) ? s.name_setting : s?.name ?? "");
  // Nomes que vêm já escritos do servidor (stage_name): troca o nome base pelo de setting quando o cliente é de setting.
  const baseToSetting = new Map(stages.filter((s) => s.name_setting && !s.client_id).map((s) => [s.name, s.name_setting]));
  const label = (name, cid) => (isSetting(cid) && baseToSetting.has(name) ? baseToSetting.get(name) : name);
  // O mesmo quando a linha só traz o nome do cliente (pesquisa, Hoje).
  const labelByClientName = (name, clientName) => label(name, idByName.get(clientName));
  // Etapas que um cliente vê (as de todos e as dele), já com o nome certo. Sem cliente: as de todos, como antes.
  const stagesFor = (cid) => stages
    .filter((s) => s.client_id === null || s.client_id === cid)
    .filter((s) => !(isSetting(cid) && HIDDEN_KEYS.has(s.key)))
    .map((s) => (isSetting(cid) && s.name_setting ? { ...s, name: s.name_setting } : s));
  const qualFields = (cid) => {
    const c = byClient.get(cid);
    if (isSetting(cid)) return Array.isArray(c?.qual_fields) ? c.qual_fields : [];
    return Array.isArray(c?.qual_fields) && c.qual_fields.length ? c.qual_fields : IMOB_FIELDS;
  };
  // Motivo obrigatório em todos os clientes: setting usa a lista do cliente; imobiliário a do cliente ou a de sempre.
  const desqReasons = (cid) => {
    const r = byClient.get(cid)?.desq_reasons;
    return Array.isArray(r) && r.length ? r : isSetting(cid) ? [] : DESQ_IMOB;
  };
  // Origens das leads: a lista do cliente ou a de sempre. Só com lista própria se muda a origem na ficha.
  const ownSources = (cid) => { const s = byClient.get(cid)?.lead_sources; return Array.isArray(s) && s.length ? s : null; };
  const sources = (cid) => ownSources(cid) || SOURCES;
  const hosts = (cid) => byClient.get(cid)?.meeting_hosts || [];
  const bookingUrl = (cid) => byClient.get(cid)?.booking_url || null;
  // Cliente interno da OPERA (o funil comercial da própria OPERA): sem agenda de marcações.
  const isInternal = (cid) => !!byClient.get(cid)?.leads_internal;
  const outcomeStage = (cid, outcome) => stages.find((s) => s.client_id === cid && s.outcome === outcome);
  const settingClients = (clients) => clients.filter((c) => isSetting(c.id));
  return { isSetting, isInternal, stageName, label, labelByClientName, stagesFor, qualFields, desqReasons, ownSources, sources, hosts, bookingUrl, outcomeStage, settingClients };
}

// Data e hora locais de um timestamp, para os campos <input type="date"> e <input type="time">.
export const meetingParts = (iso) => {
  if (!iso) return { date: "", time: "" };
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, "0");
  return { date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(d.getHours())}:${p(d.getMinutes())}` };
};
export const meetingIso = (date, time) => (date && time ? new Date(`${date}T${time}`).toISOString() : null);
export const MEETING_KINDS = [["reuniao", "Reunião"], ["visita", "Visita"]];
export const fmtMeeting = (iso) => (iso
  ? new Intl.DateTimeFormat("pt-PT", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso))
  : "");

// Mensagem de WhatsApp com os dados da reunião, já escrita: quem marcou só carrega em enviar. A hora é sempre a de Lisboa.
export function meetingWaText(lead) {
  if (!lead?.meeting_at) return "";
  const p = (o) => new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", ...o }).format(new Date(lead.meeting_at));
  const nome = (lead.name || "").trim().split(/\s+/)[0];
  const quem = (lead.meeting_with || "").trim();
  const empresa = (lead.client?.name || "").trim();
  const com = quem && empresa && quem.toLowerCase() !== empresa.toLowerCase() ? `${quem} (${empresa})` : quem || empresa;
  const link = (lead.meeting_link || "").trim();
  return [
    `Olá${nome ? ` ${nome}` : ""}! A sua reunião${com ? ` com ${com}` : ""} fica marcada para ${p({ weekday: "long", day: "numeric", month: "long" })}, às ${p({ hour: "2-digit", minute: "2-digit" })}.`,
    ...(/^https?:\/\//i.test(link) ? [`Para entrar na reunião, é só carregar aqui: ${link}`] : link ? [`Local: ${link}`] : []),
    "Até lá!",
  ].join("\n");
}

// Link curto da agenda do Google (calendar.app.google/…): o Google não o deixa abrir dentro de outra página.
// Para abrir na ficha da lead é preciso o link completo (calendar.google.com/calendar/appointments/schedules/…).
export const isGoogleShortLink = (url) => {
  try { return /(^|\.)calendar\.app\.google$/i.test(new URL(url).hostname); } catch { return false; }
};

// Link da agenda de marcações do cliente, com o nome e o email da lead já preenchidos onde a agenda o aceita
// (Calendly e Cal.com). A agenda de marcações do Google abre na versão própria para ficar dentro de outra página
// (gv=true). Noutras agendas o link segue tal como está.
export function bookingLink(url, lead) {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (/^calendar\.google\.com$/i.test(u.hostname) && u.pathname.includes("/appointments/")) u.searchParams.set("gv", "true");
    if (/(^|\.)calendly\.com$/i.test(u.hostname) || /(^|\.)cal\.com$/i.test(u.hostname)) {
      if (lead?.name) u.searchParams.set("name", lead.name);
      if (lead?.email) u.searchParams.set("email", lead.email);
      if (/calendly\.com$/i.test(u.hostname)) { u.searchParams.set("embed_type", "Inline"); u.searchParams.set("embed_domain", window.location.hostname); }
    }
    return u.toString();
  } catch { return null; }
}
