// OPERA Leads: avisos por email (Resend, região UE) e notificações no telemóvel (web push). Corre no Supabase (UE).
//
// Chamada pela própria base de dados (pg_net), com a chave das entradas automáticas no cabeçalho x-opera-secret:
//   { action: "process" }             envia os avisos pendentes (até 20 de cada vez), as notificações no telemóvel
//                                     e apaga as mensagens de voz apagadas
//   { action: "preview", id }         devolve o email de um aviso sem o enviar (testes)
//   { action: "preview_mensagens", id } o mesmo para um aviso de mensagens por ler nas conversas
//
// Segredos (Supabase, Edge Functions): RESEND_API_KEY. Opcional: LEADS_EMAIL_FROM ("OPERA Leads <leads@opera-os.com>").
// Sem RESEND_API_KEY os avisos ficam pendentes e saem quando a chave existir.
// No ambiente de testes, private.leads_config.email_redirect_to manda todos os emails para um só endereço.
// Web push: as chaves VAPID são criadas aqui na primeira vez e guardadas na base de dados (private.leads_push_keys).
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import webpush from "npm:web-push@3.6.7";

const SECRET_KEY = (() => {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  return keys ? JSON.parse(keys).default : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
})();
const db = createClient(Deno.env.get("SUPABASE_URL")!, SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const RESEND_KEY = Deno.env.get("RESEND_API_KEY");
const FROM = Deno.env.get("LEADS_EMAIL_FROM") ?? "OPERA Leads <leads@opera-os.com>";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type Payload = {
  id: number; kind: "qualificada" | "nova_lead_do_cliente" | "reuniao" | "etapa" | "credito" | "resposta_reuniao"; attempts: number; app_url: string | null; redirect_to: string | null;
  lead: { id: string; name: string; phone: string | null; email: string | null; source: string | null; interest: string | null;
          qualification: Record<string, string>; created_at: string; stage: string;
          meeting_at?: string | null; meeting_with?: string | null; meeting_link?: string | null; meeting_kind?: string | null; reschedules?: number };
  // Cliente de setting B2B: o aviso de "qualificada" é o de reunião agendada, com os campos de qualificação do cliente.
  setting?: boolean; qual_fields?: string[];
  client: string; manager: { name: string | null; email: string | null } | null; pinned: string[]; to: string[];
  task?: { due_at: string; note: string | null; created_at: string; by: string | null } | null;
  stage_event?: { at: string; to: string | null; from: string | null; by: string | null } | null;
  // Aviso ao intermediário de crédito: resumo da última chamada com a lead.
  last_call?: { summary: string | null; at: string | null } | null;
  // Setting: resposta da lead a um email da reunião (nota do histórico).
  reply?: { at: string; title: string | null; body: string | null; intent: string | null; summary: string | null;
            from: string | null; meeting_at: string | null } | null;
};

type MsgPayload = {
  id: number; kind: "mensagens"; side: "cliente" | "opera"; attempts: number; app_url: string | null; redirect_to: string | null;
  client_id: string; client: string; manager: { name: string | null; email: string | null } | null;
  messages: { author: string | null; body: string; at: string }[]; to: string[];
};

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const QUAL = ["Objetivo", "Budget", "Prazo", "Financiamento", "Tem imóvel para vender", "Disponibilidade para visita"];

// "quinta-feira, 04/12 às 15:00", na hora de Lisboa.
const quandoLx = (iso: string) =>
  new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", weekday: "long", day: "2-digit", month: "2-digit" }).format(new Date(iso))
  + " às " + new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

// Email em português de Portugal, sem hífenes no texto, simples para abrir bem em qualquer programa de email.
export function render(p: Payload) {
  if (p.setting && p.kind === "qualificada") return renderSetting(p);
  const l = p.lead;
  const link = p.app_url ? `${p.app_url}${p.app_url.includes("?") ? "&" : "?"}lead=${l.id}` : null;
  const qualified = p.kind === "qualificada";
  const subject = qualified ? `Lead qualificada: ${l.name}` : `${p.client} criou uma lead para a OPERA contactar: ${l.name}`;
  const intro = qualified
    ? `A equipa OPERA qualificou uma lead para ${p.client}. O contacto é vosso a partir de agora.`
    : `${p.client} juntou uma lead e pediu à OPERA que a contacte.`;
  const rows: [string, string][] = [
    ["Nome", l.name], ["Telefone", l.phone ?? ""], ["Email", l.email ?? ""], ["Interesse", l.interest ?? ""], ["Origem", l.source ?? ""],
    ...QUAL.filter((k) => l.qualification?.[k]).map((k) => [k, l.qualification[k]] as [string, string]),
    // Reunião ou visita marcada pela OPERA na agenda do consultor (opcional).
    ...(qualified && l.meeting_at ? [
      [l.meeting_kind === "visita" ? "Visita marcada" : "Reunião marcada", quandoLx(l.meeting_at)],
      ["Com", l.meeting_with ?? ""], [l.meeting_kind === "visita" ? "Local" : "Local ou ligação", l.meeting_link ?? ""],
    ] as [string, string][] : []),
  ].filter(([, v]) => v);
  const table = rows.map(([k, v]) =>
    `<tr><td style="padding:6px 12px 6px 0;color:#64748b;white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;color:#0f172a"><b>${esc(v)}</b></td></tr>`).join("");
  const notes = p.pinned.length
    ? `<h3 style="font-size:15px;margin:24px 0 8px">Notas importantes</h3>${p.pinned.map((n) =>
        `<p style="margin:0 0 8px;padding:10px 12px;background:#fef9c3;border-radius:8px;white-space:pre-line">${esc(n)}</p>`).join("")}`
    : "";
  const button = link
    ? `<p style="margin:24px 0"><a href="${esc(link)}" style="background:#1d4ed8;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;display:inline-block">Abrir a lead</a></p>`
    : "";
  const reply = qualified && p.manager?.name ? `<p style="color:#64748b;font-size:13px">Dúvidas sobre esta lead? Responda a este email e fala com ${esc(p.manager.name)}, da OPERA.</p>` : "";
  const html = `<!doctype html><html lang="pt"><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px">
<p style="margin:0 0 4px;font-size:13px;color:#64748b"><b style="color:#0f172a">OPERA</b> Leads · ${esc(p.client)}</p>
<h2 style="margin:0 0 12px;font-size:20px;color:#0f172a">${esc(subject)}</h2>
<p style="margin:0 0 16px;color:#334155">${esc(intro)}</p>
<table style="border-collapse:collapse;font-size:14px">${table}</table>${notes}${button}${reply}
</div><p style="font-size:12px;color:#94a3b8;text-align:center">Recebe este email porque tem acesso ao OPERA Leads de ${esc(p.client)}.</p></div></body></html>`;
  const text = [subject, "", intro, "", ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(p.pinned.length ? ["", "Notas importantes:", ...p.pinned] : []), ...(link ? ["", `Abrir a lead: ${link}`] : [])].join("\n");
  return { subject, html, text, link };
}

// Setting B2B: a OPERA agendou uma reunião para o cliente. Leva a data, quem faz a reunião, a ligação e a qualificação.
export function renderSetting(p: Payload) {
  const l = p.lead;
  const link = p.app_url ? `${p.app_url}${p.app_url.includes("?") ? "&" : "?"}lead=${l.id}` : null;
  const quando = l.meeting_at ? new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", weekday: "long", day: "2-digit", month: "2-digit" }).format(new Date(l.meeting_at))
    + " às " + new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit" }).format(new Date(l.meeting_at)) : "";
  const subject = `Reunião agendada: ${l.name}${quando ? ` · ${quando}` : ""}`;
  const intro = (l.reschedules ?? 0) > 0
    ? `A equipa OPERA voltou a marcar a reunião com ${l.name} para ${p.client}.`
    : `A equipa OPERA agendou uma reunião com ${l.name} para ${p.client}.`;
  const campos = p.qual_fields ?? [];
  const rows: [string, string][] = [
    ["Quando", quando], ["Quem faz a reunião", l.meeting_with ?? ""], ["Ligação", l.meeting_link ?? ""],
    ["Nome", l.name], ["Telefone", l.phone ?? ""], ["Email", l.email ?? ""], ["Origem", l.source ?? ""],
    ...campos.filter((k) => l.qualification?.[k]).map((k) => [k, l.qualification[k]] as [string, string]),
  ].filter(([, v]) => v) as [string, string][];
  const cell = (k: string, v: string) => k === "Ligação" && /^https?:\/\//i.test(v)
    ? `<a href="${esc(v)}" style="color:#1d4ed8">${esc(v)}</a>` : esc(v);
  const table = rows.map(([k, v]) =>
    `<tr><td style="padding:6px 12px 6px 0;color:#64748b;white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;color:#0f172a"><b>${cell(k, v)}</b></td></tr>`).join("");
  const notes = p.pinned.length
    ? `<h3 style="font-size:15px;margin:24px 0 8px">Notas importantes</h3>${p.pinned.map((n) =>
        `<p style="margin:0 0 8px;padding:10px 12px;background:#fef9c3;border-radius:8px;white-space:pre-line">${esc(n)}</p>`).join("")}`
    : "";
  const button = link
    ? `<p style="margin:24px 0"><a href="${esc(link)}" style="background:#1d4ed8;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;display:inline-block">Abrir a lead</a></p>`
    : "";
  const after = `<p style="color:#64748b;font-size:13px">Depois da reunião, marquem o resultado no OPERA Leads (Compareceu, Não compareceu, Fechado ou Perdido). Se a pessoa não comparecer, a OPERA volta a contactá-la para remarcar.</p>`;
  const reply = p.manager?.name ? `<p style="color:#64748b;font-size:13px">Dúvidas sobre esta reunião? Responda a este email e fala com ${esc(p.manager.name)}, da OPERA.</p>` : "";
  const html = `<!doctype html><html lang="pt"><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px">
<p style="margin:0 0 4px;font-size:13px;color:#64748b"><b style="color:#0f172a">OPERA</b> Leads · ${esc(p.client)}</p>
<h2 style="margin:0 0 12px;font-size:20px;color:#0f172a">${esc(subject)}</h2>
<p style="margin:0 0 16px;color:#334155">${esc(intro)}</p>
<table style="border-collapse:collapse;font-size:14px">${table}</table>${notes}${button}${after}${reply}
</div><p style="font-size:12px;color:#94a3b8;text-align:center">Recebe este email porque tem acesso ao OPERA Leads de ${esc(p.client)}.</p></div></body></html>`;
  const text = [subject, "", intro, "", ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(p.pinned.length ? ["", "Notas importantes:", ...p.pinned] : []), ...(link ? ["", `Abrir a lead: ${link}`] : []),
    "", "Depois da reunião, marquem o resultado no OPERA Leads (Compareceu, Não compareceu, Fechado ou Perdido)."].join("\n");
  return { subject, html, text, link };
}

// Reunião agendada numa lead da OPERA: aviso aos admins.
export function renderReuniao(p: Payload) {
  if (p.kind === "etapa") return renderEtapa(p);
  const l = p.lead, t = p.task;
  const link = p.app_url ? `${p.app_url}${p.app_url.includes("?") ? "&" : "?"}lead=${l.id}` : null;
  const quando = t ? new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", weekday: "long", day: "2-digit", month: "2-digit" }).format(new Date(t.due_at))
    + (new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(t.due_at)) === "23:59:59" ? ""
      : " às " + new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit" }).format(new Date(t.due_at))) : "";
  const by = t?.by ? t.by.trim().split(/\s+/)[0] : "";
  const subject = `Reunião agendada: ${l.name}${quando ? ` · ${quando}` : ""}`;
  const intro = `${by || "A equipa"} agendou uma reunião com ${l.name}.`;
  const rows: [string, string][] = [
    ["Quando", quando], ["Nota", t?.note ?? ""], ["Marcada por", t?.by ?? ""], ["Etapa", l.stage], ["Telefone", l.phone ?? ""],
    ["Email", l.email ?? ""], ["Interesse", l.interest ?? ""], ["Origem", l.source ?? ""],
  ].filter(([, v]) => v) as [string, string][];
  const table = rows.map(([k, v]) =>
    `<tr><td style="padding:6px 12px 6px 0;color:#64748b;white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;color:#0f172a"><b>${esc(v)}</b></td></tr>`).join("");
  const button = link
    ? `<p style="margin:24px 0"><a href="${esc(link)}" style="background:#1d4ed8;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;display:inline-block">Abrir a lead</a></p>`
    : "";
  const html = `<!doctype html><html lang="pt"><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px">
<p style="margin:0 0 4px;font-size:13px;color:#64748b"><b style="color:#0f172a">OPERA</b> Leads · Reuniões</p>
<h2 style="margin:0 0 12px;font-size:20px;color:#0f172a">${esc(subject)}</h2>
<p style="margin:0 0 16px;color:#334155">${esc(intro)}</p>
<table style="border-collapse:collapse;font-size:14px">${table}</table>${button}
</div><p style="font-size:12px;color:#94a3b8;text-align:center">Recebe este email porque é admin do OPERA Leads.</p></div></body></html>`;
  const text = [subject, "", intro, "", ...rows.map(([k, v]) => `${k}: ${v}`), ...(link ? ["", `Abrir a lead: ${link}`] : [])].join("\n");
  return { subject, html, text, link };
}

// Lead da OPERA entrou em R1, R2 ou Closed: aviso aos admins.
export function renderEtapa(p: Payload) {
  const l = p.lead, e = p.stage_event;
  const link = p.app_url ? `${p.app_url}${p.app_url.includes("?") ? "&" : "?"}lead=${l.id}` : null;
  const to = e?.to ?? l.stage;
  const by = e?.by ? e.by.trim().split(/\s+/)[0] : "";
  const quando = e ? new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(e.at)) : "";
  const fecho = to === "Closed";
  const subject = fecho ? `Negócio fechado: ${l.name}` : `${l.name} passou a ${to}`;
  const intro = fecho ? `${by || "A equipa"} fechou o negócio com ${l.name}. Parabéns!` : `${by || "Alguém da equipa"} passou ${l.name} para ${to}.`;
  const rows: [string, string][] = [
    ["Etapa", e?.from ? `${e.from} → ${to}` : to], ["Quando", quando], ["Por", e?.by ?? ""], ["Telefone", l.phone ?? ""],
    ["Email", l.email ?? ""], ["Interesse", l.interest ?? ""], ["Origem", l.source ?? ""],
  ].filter(([, v]) => v) as [string, string][];
  const table = rows.map(([k, v]) =>
    `<tr><td style="padding:6px 12px 6px 0;color:#64748b;white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;color:#0f172a"><b>${esc(v)}</b></td></tr>`).join("");
  const button = link
    ? `<p style="margin:24px 0"><a href="${esc(link)}" style="background:#1d4ed8;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;display:inline-block">Abrir a lead</a></p>`
    : "";
  const html = `<!doctype html><html lang="pt"><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px">
<p style="margin:0 0 4px;font-size:13px;color:#64748b"><b style="color:#0f172a">OPERA</b> Leads · Funil</p>
<h2 style="margin:0 0 12px;font-size:20px;color:#0f172a">${esc(subject)}</h2>
<p style="margin:0 0 16px;color:#334155">${esc(intro)}</p>
<table style="border-collapse:collapse;font-size:14px">${table}</table>${button}
</div><p style="font-size:12px;color:#94a3b8;text-align:center">Recebe este email porque é admin do OPERA Leads.</p></div></body></html>`;
  const text = [subject, "", intro, "", ...rows.map(([k, v]) => `${k}: ${v}`), ...(link ? ["", `Abrir a lead: ${link}`] : [])].join("\n");
  return { subject, html, text, link };
}

const hora = (iso: string) =>
  new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

// Lead qualificada com Crédito no Objetivo: aviso ao intermediário de crédito do cliente.
// Sem ligação à plataforma, porque o intermediário não tem acesso ao OPERA Leads.
const QUAL_CREDITO = ["Objetivo", "Financiamento", "Budget", "Prazo", "Tem imóvel para vender"];
export function renderCredito(p: Payload) {
  const l = p.lead;
  const subject = `Lead de crédito: ${l.name} · ${p.client}`;
  const intro = `A equipa OPERA qualificou uma lead de ${p.client} com interesse em crédito. Segue o contacto e o contexto para ligar.`;
  const rows = ([
    ["Nome", l.name], ["Telefone", l.phone ?? ""], ["Email", l.email ?? ""],
    ...QUAL_CREDITO.filter((k) => l.qualification?.[k]).map((k) => [k, l.qualification[k]] as [string, string]),
    ["Origem", l.source ?? ""],
  ] as [string, string][]).filter(([, v]) => v);
  const table = rows.map(([k, v]) =>
    `<tr><td style="padding:6px 12px 6px 0;color:#64748b;white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;color:#0f172a"><b>${esc(v)}</b></td></tr>`).join("");
  const pinned = p.pinned ?? [];
  const notes = pinned.length
    ? `<h3 style="font-size:15px;margin:24px 0 8px">Notas importantes</h3>${pinned.map((n) =>
        `<p style="margin:0 0 8px;padding:10px 12px;background:#fef9c3;border-radius:8px;white-space:pre-line">${esc(n)}</p>`).join("")}`
    : "";
  const call = p.last_call?.summary
    ? `<h3 style="font-size:15px;margin:24px 0 8px">Resumo da última chamada${p.last_call.at ? ` · ${esc(hora(p.last_call.at))}` : ""}</h3><p style="margin:0 0 8px;padding:10px 12px;background:#f1f5f9;border-radius:8px;white-space:pre-line;color:#0f172a">${esc(p.last_call.summary)}</p>`
    : "";
  const reply = p.manager?.name ? `<p style="color:#64748b;font-size:13px;margin-top:24px">Dúvidas sobre esta lead? Responda a este email e fala com ${esc(p.manager.name)}, da OPERA.</p>` : "";
  const html = `<!doctype html><html lang="pt"><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px">
<p style="margin:0 0 4px;font-size:13px;color:#64748b"><b style="color:#0f172a">OPERA</b> Leads · ${esc(p.client)}</p>
<h2 style="margin:0 0 12px;font-size:20px;color:#0f172a">${esc(subject)}</h2>
<p style="margin:0 0 16px;color:#334155">${esc(intro)}</p>
<table style="border-collapse:collapse;font-size:14px">${table}</table>${notes}${call}${reply}
</div><p style="font-size:12px;color:#94a3b8;text-align:center">Recebe este email porque é o intermediário de crédito indicado por ${esc(p.client)}.</p></div></body></html>`;
  const text = [subject, "", intro, "", ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(pinned.length ? ["", "Notas importantes:", ...pinned] : []),
    ...(p.last_call?.summary ? ["", "Resumo da última chamada:", p.last_call.summary] : [])].join("\n");
  return { subject, html, text, link: null as string | null };
}

// Aviso de mensagens por ler. Para o cliente, responder ao email fala com o gestor da OPERA; o resto da conversa é na plataforma.
export function renderMessages(p: MsgPayload) {
  const link = p.app_url ? `${p.app_url}${p.app_url.includes("?") ? "&" : "?"}conversa=${p.client_id}` : null;
  const toClient = p.side === "cliente";
  const n = p.messages.length;
  const subject = toClient ? `Tem ${n === 1 ? "uma mensagem nova" : "mensagens novas"} da OPERA` : `${p.client} escreveu na conversa com a OPERA`;
  const intro = toClient
    ? `A equipa OPERA escreveu-lhe na conversa do OPERA Leads e ainda não a leu.`
    : `Há ${n === 1 ? "uma mensagem" : `${n} mensagens`} de ${p.client} por ler na conversa.`;
  const list = p.messages.map((m) =>
    `<div style="margin:0 0 10px;padding:10px 12px;background:#f1f5f9;border-radius:8px"><p style="margin:0 0 4px;font-size:12px;color:#64748b"><b style="color:#0f172a">${esc(m.author ?? "")}</b> · ${esc(hora(m.at))}</p><p style="margin:0;color:#0f172a;white-space:pre-line">${esc(m.body)}</p></div>`).join("");
  const button = link
    ? `<p style="margin:24px 0"><a href="${esc(link)}" style="background:#1d4ed8;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;display:inline-block">Abrir a conversa</a></p>`
    : "";
  const reply = toClient && p.manager?.name
    ? `<p style="color:#64748b;font-size:13px">Pode responder na plataforma ou a este email, que chega a ${esc(p.manager.name)}, da OPERA.</p>` : "";
  const html = `<!doctype html><html lang="pt"><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px">
<p style="margin:0 0 4px;font-size:13px;color:#64748b"><b style="color:#0f172a">OPERA</b> Leads · ${esc(p.client)}</p>
<h2 style="margin:0 0 12px;font-size:20px;color:#0f172a">${esc(subject)}</h2>
<p style="margin:0 0 16px;color:#334155">${esc(intro)}</p>${list}${button}${reply}
</div><p style="font-size:12px;color:#94a3b8;text-align:center">Recebe este email porque tem acesso ao OPERA Leads de ${esc(p.client)}. No máximo um aviso por hora.</p></div></body></html>`;
  const text = [subject, "", intro, "", ...p.messages.flatMap((m) => [`${m.author ?? ""} (${hora(m.at)}):`, m.body, ""]),
    ...(link ? [`Abrir a conversa: ${link}`] : [])].join("\n");
  return { subject, html, text, link };
}

// Setting: a lead respondeu ao email da reunião (cancelar, remarcar ou outra pergunta). Vai para o Gestor de Leads.
export function renderResposta(p: Payload) {
  const l = p.lead, r = p.reply;
  const link = p.app_url ? `${p.app_url}${p.app_url.includes("?") ? "&" : "?"}lead=${l.id}` : null;
  const acao = r?.intent === "cancelar" ? "cancelar a reunião" : r?.intent === "remarcar" ? "remarcar a reunião" : null;
  const subject = acao ? `${l.name} pediu para ${acao} · ${p.client}` : `${l.name} respondeu ao email da reunião · ${p.client}`;
  const intro = acao
    ? `${l.name} respondeu ao email da reunião a pedir para ${acao}. A lead passou para Reagendar, com uma tarefa para ligar já. O cliente também recebeu a resposta.`
    : `${l.name} respondeu ao email da reunião. Ficou uma tarefa para responder. O cliente também recebeu a resposta.`;
  const rows = ([
    ["Pedido", r?.summary ?? ""], ["Reunião marcada", r?.meeting_at ? quandoLx(r.meeting_at) : ""],
    ["Com", l.meeting_with ?? ""], ["Telefone", l.phone ?? ""], ["Email", l.email ?? ""], ["Etapa", l.stage],
  ] as [string, string][]).filter(([, v]) => v);
  const table = rows.map(([k, v]) =>
    `<tr><td style="padding:6px 12px 6px 0;color:#64748b;white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;color:#0f172a"><b>${esc(v)}</b></td></tr>`).join("");
  const corpo = r?.body
    ? `<h3 style="font-size:15px;margin:24px 0 8px">Resposta</h3><p style="margin:0 0 8px;padding:10px 12px;background:#f1f5f9;border-radius:8px;white-space:pre-line;color:#0f172a">${esc(r.body)}</p>`
    : "";
  const button = link
    ? `<p style="margin:24px 0"><a href="${esc(link)}" style="background:#1d4ed8;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;display:inline-block">Abrir a lead</a></p>`
    : "";
  const html = `<!doctype html><html lang="pt"><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px">
<p style="margin:0 0 4px;font-size:13px;color:#64748b"><b style="color:#0f172a">OPERA</b> Leads · ${esc(p.client)}</p>
<h2 style="margin:0 0 12px;font-size:20px;color:#0f172a">${esc(subject)}</h2>
<p style="margin:0 0 16px;color:#334155">${esc(intro)}</p>
<table style="border-collapse:collapse;font-size:14px">${table}</table>${corpo}${button}
</div><p style="font-size:12px;color:#94a3b8;text-align:center">Recebe este email porque é o Gestor de Leads de ${esc(p.client)} no OPERA Leads.</p></div></body></html>`;
  const text = [subject, "", intro, "", ...rows.map(([k, v]) => `${k}: ${v}`), ...(r?.body ? ["", "Resposta:", r.body] : []),
    ...(link ? ["", `Abrir a lead: ${link}`] : [])].join("\n");
  return { subject, html, text, link };
}

const renderLead = (p: Payload) =>
  p.kind === "resposta_reuniao" ? renderResposta(p) : p.kind === "credito" ? renderCredito(p) : p.kind === "reuniao" || p.kind === "etapa" ? renderReuniao(p) : render(p);

const replyTo = (p: Payload | MsgPayload) =>
  (p.kind === "qualificada" || p.kind === "credito" || (p.kind === "mensagens" && p.side === "cliente")) && p.manager?.email ? p.manager.email : null;

async function send(p: Payload | MsgPayload) {
  const to = p.redirect_to ? [p.redirect_to] : p.to;
  if (!to.length) return { ok: false, error: "Sem destinatários.", to };
  const mail = p.kind === "mensagens" ? renderMessages(p) : renderLead(p);
  const rt = replyTo(p);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json",
               "Idempotency-Key": `${p.kind === "mensagens" ? "conversa" : "aviso"}-${p.id}-${p.attempts}` },
    body: JSON.stringify({
      from: FROM, to, subject: p.redirect_to ? `Teste para ${p.to.join(", ") || "ninguém"}: ${mail.subject}` : mail.subject,
      html: mail.html, text: mail.text,
      ...(rt ? { reply_to: rt } : {}),
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: `Resend ${res.status}: ${String(body?.message ?? "erro").slice(0, 200)}`, to };
  return { ok: true, id: String(body?.id ?? ""), to };
}

// Mensagens de voz apagadas (ou gravações nunca enviadas): o Supabase só apaga ficheiros pela API de armazenamento.
async function removeGoneFiles() {
  const { data, error } = await db.rpc("leads_message_files_claim", { p_limit: 100 });
  if (error || !data?.length) return 0;
  const { error: rmError } = await db.storage.from("conversas").remove(data as string[]);
  if (rmError) { console.error("leads-notify: apagar gravações:", rmError.message); return 0; }
  await db.rpc("leads_message_files_done", { p_paths: data });
  return data.length;
}

// Notificações no telemóvel: cada aviso vai para todos os dispositivos da pessoa. Um dispositivo que já não existe sai.
let vapidReady = false;
async function setupVapid() {
  if (vapidReady) return true;
  let { data } = await db.rpc("leads_push_keys");
  if (!data) {
    const k = webpush.generateVAPIDKeys();
    ({ data } = await db.rpc("leads_push_keys", { p_public: k.publicKey, p_private: k.privateKey }));
  }
  if (!data?.public || !data?.private) return false;
  webpush.setVapidDetails("mailto:leads@opera-os.com", data.public, data.private);
  return (vapidReady = true);
}

type Push = { id: number; title: string; body: string | null; url: string | null; tag: string | null;
              subs: { id: string; endpoint: string; p256dh: string; auth: string }[] };

async function sendPushes() {
  if (!(await setupVapid())) return { error: "Sem chaves VAPID." };
  const { data, error } = await db.rpc("leads_push_claim", { p_limit: 50 });
  if (error) return { error: "Não foi possível ler a fila das notificações." };
  const ok: string[] = [], gone: string[] = [], failed: number[] = [];
  let lastError: string | null = null;
  for (const p of (data ?? []) as Push[]) {
    const payload = JSON.stringify({ title: p.title, body: p.body ?? "", url: p.url ?? "/leads/", tag: p.tag ?? undefined });
    let delivered = 0;
    for (const s of p.subs) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload,
                                       { TTL: 60 * 60 * 24, urgency: "high" });
        ok.push(s.id); delivered++;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) gone.push(s.id);
        else { lastError = `Push ${status ?? ""}: ${String((e as Error).message ?? e).slice(0, 200)}`; console.error("leads-notify:", lastError); }
      }
    }
    if (!delivered && p.subs.length) failed.push(p.id);
  }
  if (ok.length || gone.length || failed.length) {
    await db.rpc("leads_push_done", { p_ok: ok, p_gone: gone, p_failed: failed, p_error: lastError });
  }
  return { pushed: ok.length, gone: gone.length };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Só POST." }, 405);
  const ok = await db.rpc("leads_inbound_verify", { p_secret: req.headers.get("x-opera-secret") ?? "" });
  if (ok.error || ok.data !== true) return json({ error: "Chave inválida." }, 401);
  let body: { action?: string; id?: number };
  try { body = await req.json(); } catch { return json({ error: "JSON inválido." }, 400); }

  if (body.action === "preview") {
    const { data, error } = await db.rpc("leads_notification_preview", { p_id: body.id });
    if (error || !data) return json({ error: "Aviso não encontrado." }, 404);
    const p = data as Payload;
    return json({ to: p.redirect_to ? [p.redirect_to] : p.to, real_to: p.to, reply_to: replyTo(p), ...renderLead(p) });
  }

  if (body.action === "preview_mensagens") {
    const { data, error } = await db.rpc("leads_message_notification_preview", { p_id: body.id });
    if (error || !data) return json({ error: "Aviso não encontrado." }, 404);
    const p = data as MsgPayload;
    return json({ to: p.redirect_to ? [p.redirect_to] : p.to, real_to: p.to, reply_to: replyTo(p), ...renderMessages(p) });
  }

  if (body.action === "process") {
    const files = await removeGoneFiles();
    let push: unknown;
    try { push = await sendPushes(); } catch (e) { push = { error: e instanceof Error ? e.message.slice(0, 200) : "erro" }; }
    if (!RESEND_KEY) return json({ configured: false, files, push });
    const { data, error } = await db.rpc("leads_notifications_claim", { p_limit: 20 });
    const msgs = await db.rpc("leads_message_notifications_claim", { p_limit: 20 });
    if (error || msgs.error) return json({ error: "Não foi possível ler a fila." }, 500);
    const results = [];
    for (const p of [...(data ?? []), ...(msgs.data ?? [])] as (Payload | MsgPayload)[]) {
      let r: { ok: boolean; error?: string; id?: string; to: string[] };
      try { r = await send(p); } catch (e) { r = { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : "erro", to: p.to }; }
      await db.rpc(p.kind === "mensagens" ? "leads_message_notification_done" : "leads_notification_done",
                   { p_id: p.id, p_ok: r.ok, p_error: r.error ?? null, p_provider_id: r.id ?? null, p_recipients: r.to });
      if (!r.ok) console.error(`leads-notify: ${p.kind === "mensagens" ? "aviso de conversa" : "aviso"} ${p.id}:`, r.error);
      results.push({ id: p.id, ok: r.ok });
    }
    return json({ configured: true, files, push, sent: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length });
  }

  return json({ error: "Ação desconhecida." }, 400);
});
