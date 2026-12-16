// OPERA Leads, Setting B2B: respostas das leads aos emails da reunião (confirmação e lembretes).
// Migração 20261216170000_setting_respostas_reuniao.sql.
//
// Os emails da reunião têm como "responder para" o endereço da OPERA (reunioes@opera-os.com) e o do cliente.
// A cópia da OPERA chega aqui pelo Make (mailhook), tal como os emails dos portais chegam ao leads-inbound:
//   POST com o cabeçalho x-opera-secret, em formulário ou JSON: { from, to, cc, subject, text, html, headers_json }
//
// 1. tira o email citado e fica só com a resposta;
// 2. a IA diz o que a pessoa quer: cancelar, remarcar, confirmar, outro, automatica (fora do escritório e afins);
// 3. public.leads_resposta_reuniao_registar encontra a lead, guarda a resposta e, se for preciso,
//    passa a lead para Reagendar, cria a tarefa, a notificação no telemóvel e o aviso por email ao Gestor de Leads;
// 4. resposta que não é de nenhuma lead: email aos admins com a resposta, para não se perder.
// Os logs nunca levam o conteúdo do email.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import Anthropic from "npm:@anthropic-ai/sdk@0.132.0";

const SECRET_KEY = (() => {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  return keys ? JSON.parse(keys).default : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
})();
const db = createClient(Deno.env.get("SUPABASE_URL")!, SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const ANTHROPIC_KEY = Deno.env.get("ANTHROPIC_API_KEY");
const ai = ANTHROPIC_KEY ? new Anthropic({ apiKey: ANTHROPIC_KEY, maxRetries: 2, timeout: 45_000 }) : null;
const RESEND_KEY = Deno.env.get("RESEND_API_KEY");
const FROM = Deno.env.get("LEADS_EMAIL_FROM") ?? "OPERA Leads <leads@opera-os.com>";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v)).trim();
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const emailsIn = (v: unknown) => (str(Array.isArray(v) ? v.join(" ") : typeof v === "object" && v ? JSON.stringify(v) : v)
  .match(EMAIL_RE) ?? []).map((e) => e.toLowerCase());
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

type Body = Record<string, unknown>;

function header(b: Body, name: string): string {
  const h = b.headers;
  const want = name.toLowerCase();
  if (Array.isArray(h)) {
    return (h as { name?: string; value?: string }[]).filter((x) => str(x?.name).toLowerCase() === want).map((x) => str(x?.value)).join(" ");
  }
  if (h && typeof h === "object") {
    for (const [k, v] of Object.entries(h as Record<string, unknown>)) if (k.toLowerCase() === want) return str(v);
    return "";
  }
  if (typeof h === "string") {
    const m = h.match(new RegExp(`^${name}:\\s*(.+)$`, "im"));
    return m ? m[1].trim() : "";
  }
  return "";
}

function htmlToText(html: string) {
  return html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<blockquote[\s\S]*?<\/blockquote>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|tr|li|h\d)>/gi, "\n").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim();
}

// Só a resposta: corta no início do email citado ("Em ... escreveu:", "On ... wrote:", "De:", linhas com ">").
export function soResposta(text: string) {
  const linhas = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (let i = 0; i < linhas.length; i++) {
    const t = linhas[i].trim();
    const prox = `${t} ${linhas[i + 1]?.trim() ?? ""}`;
    if (/^>/.test(t)) break;
    const citacao = (x: string) => /^(em|no dia|a|on)\s.+(escreveu|wrote)\s*:\s*$/i.test(x);
    if (citacao(t) || (/^(em|no dia|a|on)\s/i.test(t) && !/(escreveu|wrote)/i.test(t) && citacao(prox))) break;
    if (/^-{2,}\s*(original message|mensagem original|forwarded message)/i.test(t)) break;
    if (/^(de|from)\s*:\s*.+/i.test(t) && /^(enviad[ao]|sent|data|date|para|to)\s*:/i.test(linhas[i + 1]?.trim() ?? "")) break;
    if (/^_{5,}$/.test(t)) break;
    out.push(linhas[i]);
  }
  const r = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return (r || text.trim()).slice(0, 4000);
}

const Schema = {
  type: "object",
  properties: {
    intencao: { type: "string", enum: ["cancelar", "remarcar", "confirmar", "outro", "automatica"],
                description: "cancelar: não vai à reunião; remarcar: quer outro dia ou hora; confirmar: confirma ou agradece; outro: pergunta ou outro assunto; automatica: resposta automática (ausência, fora do escritório, não entregue)" },
    resumo: { type: "string", description: "uma frase curta em português de Portugal com o que a pessoa pede, incluindo dia ou hora que sugira" },
  },
  required: ["intencao", "resumo"],
  additionalProperties: false,
} as const;

async function classificar(subject: string, resposta: string) {
  if (!ai) return null;
  const r = await ai.beta.messages.create({
    model: "claude-haiku-5-5",
    max_tokens: 800,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { format: { type: "json_schema", schema: Schema } },
    system: "Recebes a resposta de uma pessoa a um email que confirma ou lembra uma reunião comercial marcada. " +
      "Diz o que a pessoa quer. Na dúvida entre cancelar e remarcar, se a pessoa mostra vontade de fazer a reunião noutra altura, é remarcar.",
    messages: [{ role: "user", content: `Assunto: ${subject}\n\nResposta:\n${resposta}` }],
  } as Anthropic.Beta.MessageCreateParamsNonStreaming);
  if (r.stop_reason === "refusal" || r.stop_reason === "max_tokens") return null;
  const t = r.content.find((c) => c.type === "text");
  return t && t.type === "text" ? JSON.parse(t.text) as { intencao: string; resumo: string } : null;
}

// Sem IA: palavras simples. Na dúvida fica "outro", que também gera alerta.
export function porPalavras(t: string) {
  const s = t.toLowerCase();
  if (/(fora do escrit|out of office|resposta autom|automatic reply|ausente até|delivery status)/.test(s)) return "automatica";
  if (/(remarc|reagend|outro dia|outra hora|outro hor|mudar (a|o) (hora|dia)|alterar|adiar|pode ser (na|no|às|dia))/.test(s)) return "remarcar";
  if (/(cancel|desmarc|não (vou|posso) (poder )?(ir|estar|comparecer)|nao (vou|posso)|já não estou interess|sem interesse)/.test(s)) return "cancelar";
  if (/^(ok|okay|confirm|obrigad|perfeito|combinado|até (já|lá|amanhã)|lá estarei|certo)/.test(s.trim())) return "confirmar";
  return "outro";
}

async function avisarAdmins(admins: string[], redirect: string | null,
                            p: { from: string; subject: string; resposta: string; resumo: string; intencao: string }) {
  if (!RESEND_KEY || !admins.length) return;
  const to = redirect ? [redirect] : admins;
  const subject = `Resposta a um email de reunião sem lead: ${p.from || "remetente desconhecido"}`;
  const text = [subject, "", "Chegou uma resposta a um email de reunião do setting, mas não foi possível ligá-la a nenhuma lead.",
    "", `De: ${p.from}`, `Assunto: ${p.subject}`, `Leitura: ${p.intencao}${p.resumo ? ` (${p.resumo})` : ""}`, "", p.resposta].join("\n");
  const html = `<!doctype html><html lang="pt"><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px">
<p style="margin:0 0 4px;font-size:13px;color:#64748b"><b style="color:#0f172a">OPERA</b> Leads · Reuniões</p>
<h2 style="margin:0 0 12px;font-size:20px;color:#0f172a">Resposta sem lead</h2>
<p style="margin:0 0 16px;color:#334155">Chegou uma resposta a um email de reunião do setting, mas não foi possível ligá-la a nenhuma lead. Veja quem é e trate na ficha certa.</p>
<table style="border-collapse:collapse;font-size:14px">
<tr><td style="padding:6px 12px 6px 0;color:#64748b">De</td><td><b>${esc(p.from)}</b></td></tr>
<tr><td style="padding:6px 12px 6px 0;color:#64748b">Assunto</td><td><b>${esc(p.subject)}</b></td></tr>
<tr><td style="padding:6px 12px 6px 0;color:#64748b">Leitura</td><td><b>${esc(p.intencao)}${p.resumo ? ` · ${esc(p.resumo)}` : ""}</b></td></tr></table>
<p style="margin:16px 0 0;padding:12px;background:#f1f5f9;border-radius:8px;white-space:pre-line;color:#0f172a">${esc(p.resposta)}</p>
</div></div></body></html>`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to, subject, html, text }),
  });
  if (!res.ok) console.error("leads-respostas: aviso aos admins", res.status);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Só POST." }, 405);
  const ok = await db.rpc("leads_inbound_verify", { p_secret: req.headers.get("x-opera-secret") ?? "" });
  if (ok.error || ok.data !== true) return json({ error: "Chave inválida." }, 401);

  let b: Body;
  try {
    const ct = req.headers.get("content-type") ?? "";
    if (ct.includes("application/x-www-form-urlencoded") || ct.includes("multipart/form-data")) {
      const form = await req.formData();
      b = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
      if (b.headers_json) {
        try { b.headers = JSON.parse(String(b.headers_json)); } catch { b.headers = String(b.headers_json); }
        delete b.headers_json;
      }
    } else {
      b = await req.json();
    }
  } catch {
    return json({ error: "O corpo tem de ser JSON ou um formulário." }, 400);
  }

  try {
    const fromRaw = str(b.from) || header(b, "From");
    const from = emailsIn(fromRaw)[0] ?? "";
    const fromName = fromRaw.replace(/<[^>]*>/g, "").replace(/["']/g, "").replace(EMAIL_RE, "").trim();
    const subject = str(b.subject) || header(b, "Subject");
    const texto = str(b.text) || htmlToText(str(b.html));
    const resposta = soResposta(texto);
    const messageId = header(b, "Message-ID") || str(b.message_id);
    const recipients = [...new Set([...emailsIn(b.to), ...emailsIn(b.cc), ...emailsIn(header(b, "To")), ...emailsIn(header(b, "Cc"))])];

    let intencao = "", resumo = "";
    try {
      const x = await classificar(subject, resposta);
      if (x) { intencao = x.intencao; resumo = str(x.resumo); }
    } catch (e) {
      console.error("leads-respostas: IA indisponível:", e instanceof Anthropic.APIError ? `${e.status}` : "erro");
    }
    if (!intencao) intencao = porPalavras(resposta);

    const { data, error } = await db.rpc("leads_resposta_reuniao_registar", {
      p: { message_id: messageId, from_email: from, from_name: fromName, subject, body: resposta, recipients, intent: intencao, summary: resumo },
    });
    if (error) throw new Error(error.message);
    const r = data as { status: string; admins?: string[]; redirect_to?: string | null };
    if (r.status === "sem_lead") {
      await avisarAdmins(r.admins ?? [], r.redirect_to ?? null, { from, subject, resposta, resumo, intencao }).catch(() => console.error("leads-respostas: aviso falhou"));
    }
    return json({ ok: true, ...r, admins: undefined, redirect_to: undefined });
  } catch (e) {
    console.error("leads-respostas:", e instanceof Error ? e.message.slice(0, 200) : "erro");
    return json({ error: "Não foi possível processar a resposta." }, 500);
  }
});
