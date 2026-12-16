// OPERA Leads, Setting B2B: email de confirmação e lembretes da reunião à lead, em nome do cliente.
// Migração 20261207172446_setting_lembretes_reuniao.sql (fila public.lead_meeting_reminders).
//
// Chamada pela própria base de dados (pg_net), com a chave das entradas automáticas no cabeçalho x-opera-secret:
//   { action: "process" }        envia os lembretes vencidos (email pelo Resend, WhatsApp pela Meta)
//   { action: "preview", kind }  devolve o email e o texto de WhatsApp de exemplo, sem enviar (testes)
//   { action: "criar_modelos" }  cria na Meta os modelos lembrete_reuniao_vespera e lembrete_reuniao_30min (UTILITY)
//
// O email sai de reunioes@opera-os.com (LEMBRETES_EMAIL_FROM_ADDRESS) com o nome de quem faz a reunião e do cliente,
// e as respostas vão para o email do cliente. O WhatsApp sai do número da OPERA, com o texto em nome do cliente.
// Segredos já existentes: RESEND_API_KEY e WHATSAPP_ACCESS_TOKEN.
// LEMBRETES_REPLY_TO_OPERA (opcional, ex.: reunioes@opera-os.com): quando existe, as respostas vão também para a OPERA,
// que as recebe pelo Make na função leads-respostas (alerta no OPERA Leads). Sem ele fica tudo como antes.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const SECRET_KEY = (() => {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  return keys ? JSON.parse(keys).default : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
})();
const db = createClient(Deno.env.get("SUPABASE_URL")!, SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const RESEND_KEY = Deno.env.get("RESEND_API_KEY");
const WA_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
const FROM_ADDRESS = Deno.env.get("LEMBRETES_EMAIL_FROM_ADDRESS") ?? "reunioes@opera-os.com";
const REPLY_OPERA = (Deno.env.get("LEMBRETES_REPLY_TO_OPERA") ?? "").trim();

// Responder para: a OPERA (se ligado) e o cliente. A resposta da lead chega aos dois.
export const replyTo = (cliente: string | null) =>
  [...new Set([REPLY_OPERA, (cliente ?? "").trim()].filter(Boolean).map((e) => e.toLowerCase()))];
const GRAPH = "https://graph.facebook.com/v23.0";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export type Lembrete = {
  id: number; kind: "confirmacao" | "vespera" | "30min"; channel: "email" | "whatsapp"; attempts: number; lead_id: string;
  redirect_to: string | null; remarcada?: boolean; signer?: string | null;
  lead: { name: string | null; first_name: string | null; email: string | null; phone: string | null };
  meeting: { at: string; with: string | null; link: string | null };
  client: { name: string; reply_to: string | null };
  template: { name: string; language: string } | null;
};

// ---------------------------------------------------------------- texto
const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
function partesLx(iso: string) {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Lisbon", weekday: "short", day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  const p = Object.fromEntries(f.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { dia: `${DIAS[wd]}, ${Number(p.day)} de ${MESES[Number(p.month) - 1]}`, hora: `${p.hour === "24" ? "00" : p.hour}:${p.minute}` };
}
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const isUrl = (s: string | null) => !!s && /^https?:\/\/\S+$/i.test(s.trim());
const limpo = (s: string | null | undefined) => (s ?? "").replace(/["<>\r\n]/g, "").trim();

// Variáveis dos modelos de WhatsApp (nomes iguais aos dos modelos criados na Meta).
export function variaveis(l: Lembrete) {
  const { dia, hora } = partesLx(l.meeting.at);
  return {
    nome: limpo(l.lead.first_name) || limpo(l.lead.name) || "bom dia",
    quem: limpo(l.meeting.with) || limpo(l.client.name),
    empresa: limpo(l.client.name),
    dia, hora,
    ligacao: limpo(l.meeting.link) || "enviada por email",
  };
}

export const MODELOS = {
  vespera: {
    name: "lembrete_reuniao_vespera",
    body: "Olá {{nome}}! Lembramos a sua reunião com {{quem}} ({{empresa}}) amanhã, {{dia}}, às {{hora}}.\n\nLigação para a reunião: {{ligacao}}\n\nSe precisar de mudar o horário, carregue em «Preciso de remarcar».",
    params: ["nome", "quem", "empresa", "dia", "hora", "ligacao"],
  },
  "30min": {
    name: "lembrete_reuniao_30min",
    body: "Olá {{nome}}! A sua reunião com {{quem}} ({{empresa}}) começa daqui a 30 minutos, às {{hora}}.\n\nLigação para a reunião: {{ligacao}}\n\nAté já!",
    params: ["nome", "quem", "empresa", "hora", "ligacao"],
  },
} as const;
const EXEMPLO: Record<string, string> = { nome: "Rita", quem: "Tomás Sales", empresa: "Ignite Media", dia: "terça, 15 de dezembro", hora: "15:00", ligacao: "https://meet.google.com/abc-defg-hij" };

export function textoWhatsApp(l: Lembrete) {
  const m = MODELOS[l.kind as "vespera" | "30min"];
  const v = variaveis(l) as Record<string, string>;
  return m.body.replace(/\{\{(\w+)\}\}/g, (_, k) => v[k] ?? "");
}

export function email(l: Lembrete) {
  const { dia, hora } = partesLx(l.meeting.at);
  const nome = limpo(l.lead.first_name);
  const quem = limpo(l.meeting.with) || limpo(l.client.name);
  const empresa = limpo(l.client.name);
  const link = limpo(l.meeting.link);
  // Assina o Gestor de Leads do cliente (em nome do cliente); sem gestor, quem faz a reunião.
  const assina = limpo(l.signer) || quem;
  const titulo = l.kind === "confirmacao" ? (l.remarcada ? "A sua reunião foi remarcada" : "A sua reunião está marcada")
    : l.kind === "vespera" ? "A sua reunião é amanhã" : "A sua reunião começa daqui a 30 minutos";
  const subject = l.kind === "confirmacao" ? `${l.remarcada ? "Reunião remarcada" : "Reunião marcada"}: ${dia}, às ${hora}, com ${quem}`
    : l.kind === "vespera" ? `Lembrete: reunião amanhã às ${hora} com ${quem}`
    : `Começa às ${hora}: reunião com ${quem}`;
  const abertura = l.kind === "confirmacao"
    ? (l.remarcada ? `A sua reunião com ${quem} (${empresa}) passou para um novo dia e hora. Ficam aqui os dados atualizados.`
                   : `Fica confirmada a sua reunião com ${quem} (${empresa}).`)
    : l.kind === "vespera" ? `Passamos só para lembrar a sua reunião de amanhã com ${quem} (${empresa}).`
    : `A sua reunião com ${quem} (${empresa}) começa daqui a 30 minutos.`;
  const fecho = l.kind === "30min" ? "Até já!" : "Se precisar de mudar o dia ou a hora, basta responder a este email.";
  const linhas: [string, string][] = [["Dia", dia], ["Hora", `${hora} (hora de Lisboa)`], ["Com", `${quem}, ${empresa}`]];
  if (link && !isUrl(link)) linhas.push(["Local", link]);

  const text = [
    nome ? `Olá ${nome},` : "Olá,", "", abertura, "",
    ...linhas.map(([k, v]) => `${k}: ${v}`),
    ...(isUrl(link) ? [`Ligação para a reunião: ${link}`] : []),
    "", fecho, "", assina, empresa,
  ].join("\n");

  const html = `<!doctype html><html lang="pt-PT"><body style="margin:0;padding:0;background:#f4f5f7">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;font-family:Arial,Helvetica,sans-serif;color:#1f2933">
<tr><td style="padding:28px 28px 8px"><div style="font-size:13px;color:#6b7280">${esc(empresa)}</div>
<h1 style="margin:6px 0 0;font-size:21px;line-height:1.3">${esc(titulo)}</h1></td></tr>
<tr><td style="padding:12px 28px 0;font-size:15px;line-height:1.55">${nome ? `Olá ${esc(nome)},<br><br>` : ""}${esc(abertura)}</td></tr>
<tr><td style="padding:18px 28px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f8fa;border-radius:10px">
${linhas.map(([k, v]) => `<tr><td style="padding:10px 16px;font-size:13px;color:#6b7280;width:70px">${esc(k)}</td><td style="padding:10px 16px;font-size:15px;font-weight:bold">${esc(v)}</td></tr>`).join("")}
</table></td></tr>
${isUrl(link) ? `<tr><td style="padding:20px 28px 0"><a href="${esc(link)}" style="display:inline-block;background:#1f2933;color:#ffffff;text-decoration:none;font-size:15px;font-weight:bold;padding:12px 22px;border-radius:8px">Entrar na reunião</a>
<div style="font-size:12px;color:#6b7280;margin-top:8px;word-break:break-all">${esc(link)}</div></td></tr>` : ""}
<tr><td style="padding:20px 28px 0;font-size:15px;line-height:1.55">${esc(fecho)}</td></tr>
<tr><td style="padding:16px 28px 28px;font-size:15px;line-height:1.5">${esc(assina)}<br><span style="color:#6b7280">${esc(empresa)}</span></td></tr>
</table></td></tr></table></body></html>`;

  return { subject, html, text, from: `"${assina} · ${empresa}" <${FROM_ADDRESS}>` };
}

// Ficheiro de calendário (.ics) no email de confirmação. Duração de 30 minutos (a duração real não é guardada).
export function ics(l: Lembrete) {
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const ini = new Date(l.meeting.at);
  const fim = new Date(ini.getTime() + 30 * 60e3);
  const icsEsc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
  const quem = limpo(l.meeting.with) || limpo(l.client.name);
  const link = limpo(l.meeting.link);
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//OPERA//Lembretes//PT", "METHOD:PUBLISH", "BEGIN:VEVENT",
    `UID:reuniao-${l.lead_id}-${fmt(ini)}@opera-os.com`, `DTSTAMP:${fmt(new Date())}`, `DTSTART:${fmt(ini)}`, `DTEND:${fmt(fim)}`,
    `SUMMARY:${icsEsc(`Reunião com ${quem} (${limpo(l.client.name)})`)}`,
    ...(link ? [`LOCATION:${icsEsc(link)}`] : []), ...(isUrl(link) ? [`URL:${link}`] : []),
    "BEGIN:VALARM", "TRIGGER:-PT30M", "ACTION:DISPLAY", "DESCRIPTION:Reunião", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
}

// ---------------------------------------------------------------- envio
async function enviarEmail(l: Lembrete) {
  if (!RESEND_KEY) throw new Error("Falta o RESEND_API_KEY.");
  const to = l.redirect_to ?? l.lead.email!;
  const m = email(l);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `lembrete-${l.id}-${l.attempts}` },
    body: JSON.stringify({
      from: m.from, to: [to], subject: l.redirect_to ? `Teste para ${l.lead.email}: ${m.subject}` : m.subject,
      html: m.html, text: m.text,
      ...(replyTo(l.client.reply_to).length ? { reply_to: replyTo(l.client.reply_to) } : {}),
      ...(l.kind === "confirmacao" ? { attachments: [{ filename: "reuniao.ics", content: btoa(unescape(encodeURIComponent(ics(l)))), content_type: "text/calendar" }] } : {}),
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Resend ${res.status}: ${String(body?.message ?? "erro").slice(0, 200)}`);
  return { id: String(body?.id ?? ""), to: l.lead.email!, texto: null };
}

async function graph(path: string, init: RequestInit = {}) {
  const get = !init.method || init.method === "GET";
  const res = await fetch(`${GRAPH}${path}${get ? `${path.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(WA_TOKEN)}` : ""}`, {
    ...init, headers: { "Content-Type": "application/json", ...(get ? {} : { Authorization: `Bearer ${WA_TOKEN}` }) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = (body as { error?: { code?: number; message?: string; error_data?: { details?: string } } }).error;
    throw new Error(`${e?.code ?? res.status} · ${e?.message ?? "erro"}${e?.error_data?.details ? ` · ${e.error_data.details}` : ""}`);
  }
  return body as Record<string, unknown>;
}

async function waConfig() {
  const { data, error } = await db.rpc("wa_config");
  if (error) throw error;
  return data as { phone_number_id: string | null; waba_id: string | null };
}

async function enviarWhatsApp(l: Lembrete, phoneNumberId: string) {
  if (!WA_TOKEN) throw new Error("Falta o WHATSAPP_ACCESS_TOKEN.");
  const v = variaveis(l) as Record<string, string>;
  const m = MODELOS[l.kind as "vespera" | "30min"];
  const r = await graph(`/${phoneNumberId}/messages`, {
    method: "POST",
    body: JSON.stringify({
      messaging_product: "whatsapp", to: l.lead.phone, type: "template",
      template: { name: l.template!.name, language: { code: l.template!.language || "pt_PT" },
                  components: [{ type: "body", parameters: m.params.map((k) => ({ type: "text", parameter_name: k, text: v[k] })) }] },
    }),
  });
  const id = ((r.messages as { id: string }[]) ?? [])[0]?.id ?? null;
  return { id, to: l.lead.phone!, texto: textoWhatsApp(l) };
}

// Estado dos modelos na Meta (igual ao que faz o wa_send_batch): de 10 em 10 minutos até estarem aprovados.
async function syncModelos() {
  const { data } = await db.from("wa_templates").select("status,checked_at").in("code", ["LV", "L30"]);
  const rows = data ?? [];
  const recente = (t: { checked_at: string | null }, ms: number) => !!t.checked_at && Date.now() - Date.parse(t.checked_at) < ms;
  const fresco = rows.length === 2 && rows.every((t) => (t.status === "APPROVED" ? recente(t, 6 * 3600e3) : recente(t, 10 * 60e3)));
  if (fresco || !WA_TOKEN) return;
  const cfg = await waConfig();
  if (!cfg.waba_id) return;
  const r = await graph(`/${cfg.waba_id}/message_templates?fields=name,status,language&limit=200`);
  const pt = ((r.data as { name: string; status: string; language: string }[]) ?? []).filter((t) => t.language?.startsWith("pt"));
  await db.rpc("wa_templates_atualizar", { p: pt.map((t) => ({ name: t.name, status: t.status, language: t.language })) });
}

async function processar() {
  const t0 = Date.now();
  await syncModelos().catch((e) => console.error("leads-lembretes: modelos", String(e)));
  let enviados = 0, falhados = 0, phoneNumberId: string | null = null;
  while (Date.now() - t0 < 25e3) {
    const { data, error } = await db.rpc("leads_lembretes_reservar", { p_limite: 20 });
    if (error) throw error;
    const lote = (data ?? []) as Lembrete[];
    if (!lote.length) break;
    for (const l of lote) {
      try {
        let r: { id: string | null; to: string; texto: string | null };
        if (l.channel === "email") r = await enviarEmail(l);
        else {
          phoneNumberId ??= (await waConfig()).phone_number_id;
          if (!phoneNumberId) throw new Error("Falta o Phone Number ID do WhatsApp.");
          r = await enviarWhatsApp(l, phoneNumberId);
        }
        await db.rpc("leads_lembrete_resultado", { p_id: l.id, p_ok: true, p_provider_id: r.id, p_recipient: r.to, p_texto: r.texto });
        enviados++;
      } catch (e) {
        const msg = String((e as Error).message ?? e).slice(0, 500);
        console.error(`leads-lembretes: ${l.id}:`, msg);
        await db.rpc("leads_lembrete_resultado", { p_id: l.id, p_ok: false, p_error: msg });
        falhados++;
      }
    }
  }
  return { enviados, falhados };
}

// Cria os dois modelos na Meta (se ainda não existirem) e devolve o estado.
async function criarModelos() {
  const cfg = await waConfig();
  if (!cfg.waba_id || !WA_TOKEN) throw new Error("Falta o WABA ID ou o WHATSAPP_ACCESS_TOKEN.");
  const out = [];
  for (const m of Object.values(MODELOS)) {
    const ja = await graph(`/${cfg.waba_id}/message_templates?name=${m.name}&fields=name,status`);
    const existente = ((ja.data as { name: string; status: string }[]) ?? []).find((x) => x.name === m.name);
    if (existente) { out.push({ modelo: m.name, ja_existe: true, estado: existente.status }); continue; }
    try {
      const res = await graph(`/${cfg.waba_id}/message_templates`, {
        method: "POST",
        body: JSON.stringify({
          name: m.name, language: "pt_PT", category: "UTILITY", parameter_format: "NAMED",
          components: [
            { type: "BODY", text: m.body, example: { body_text_named_params: m.params.map((k) => ({ param_name: k, example: EXEMPLO[k] })) } },
            { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Confirmo" }, { type: "QUICK_REPLY", text: "Preciso de remarcar" }] },
          ],
        }),
      });
      out.push({ modelo: m.name, id: res.id, estado: res.status });
    } catch (e) {
      out.push({ modelo: m.name, erro: String((e as Error).message ?? e).slice(0, 300) });
    }
  }
  await db.from("wa_templates").update({ checked_at: null }).in("code", ["LV", "L30"]);
  await syncModelos().catch(() => null);
  return out;
}

const EXEMPLO_LEMBRETE = (kind: Lembrete["kind"]): Lembrete => ({
  id: 0, kind, channel: "email", attempts: 1, lead_id: "00000000-0000-0000-0000-000000000000", redirect_to: null,
  lead: { name: "Rita Almeida", first_name: "Rita", email: "rita@exemplo.pt", phone: "351912345678" },
  meeting: { at: new Date(Date.now() + 2 * 86400e3).toISOString(), with: "Tomás Sales", link: "https://meet.google.com/abc-defg-hij" },
  client: { name: "Ignite Media", reply_to: "tomas@exemplo.pt" }, signer: "André Pateira",
  template: null,
});

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Só POST." }, 405);
  const ok = await db.rpc("leads_inbound_verify", { p_secret: req.headers.get("x-opera-secret") ?? "" });
  if (ok.error || ok.data !== true) return json({ error: "Chave inválida." }, 401);
  let body: { action?: string; kind?: Lembrete["kind"] } = {};
  try { body = await req.json(); } catch { /* sem corpo */ }
  try {
    if (body.action === "preview") {
      const l = EXEMPLO_LEMBRETE(body.kind ?? "confirmacao");
      return json({ email: email(l), whatsapp: l.kind === "confirmacao" ? null : textoWhatsApp(l) });
    }
    if (body.action === "criar_modelos") return json({ modelos: await criarModelos() });
    return json(await processar());
  } catch (e) {
    return json({ error: String((e as Error).message ?? e).slice(0, 300) }, 500);
  }
});
