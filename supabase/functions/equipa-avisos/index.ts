// OPERA Leads, módulo Equipa: avisos que dependem do calendário e envio dos emails (Resend, região UE).
// Só a base de dados a chama (pg_net, de 15 em 15 minutos e quando nasce um aviso), com a chave x-opera-secret.
// As regras são as da app (os ficheiros .js são cópias exatas de leads-app/src/lib; há um teste que o confirma).
//
//   { action: "servidor" }          cria os avisos do dia e envia os emails por enviar
//   { action: "simular", agora }    devolve os avisos que sairiam nesse momento, sem criar nem enviar nada
//
// Segredos: RESEND_API_KEY e, opcional, LEADS_EMAIL_FROM, os mesmos de leads-notify.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { somaDias } from "./equipa.js";
import { emLisboa } from "./equipaPonto.js";
import { avisosDoDia, renderAviso } from "./equipaAvisos.js";

const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
const db = createClient(Deno.env.get("SUPABASE_URL")!, keys ? JSON.parse(keys).default : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } });
const RESEND_KEY = Deno.env.get("RESEND_API_KEY");
const FROM = Deno.env.get("LEADS_EMAIL_FROM") ?? "OPERA Leads <leads@opera-os.com>";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
// deno-lint-ignore no-explicit-any
type Linha = Record<string, any>;
// deno-lint-ignore no-explicit-any
async function must(p: PromiseLike<any>): Promise<any> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}

async function dados(agora: string) {
  const { dia: hoje } = emLisboa(agora), mes = `${hoje.slice(0, 7)}-01`, anterior = `${somaDias(mes, -1).slice(0, 7)}-01`;
  const [fichas, ferias, redis, docs, horas, ponto, meses, saidas] = await Promise.all([
    must(db.from("equipa_fichas").select("user_id,funcao,nivel,ativo")),
    must(db.from("equipa_ferias").select("user_id,inicio,fim").eq("estado", "aprovado").gte("fim", hoje)),
    must(db.from("equipa_redistribuicoes").select("id,origem,estado,ausente_id,inicio,fim,itens:equipa_redistribuicao_itens(client_id,para_user_id)").gte("inicio", hoje).in("estado", ["sugerida", "aprovada", "ativa"])),
    must(db.from("equipa_documentos").select("id,user_id,titulo,validade,arquivado_em").not("user_id", "is", null).not("validade", "is", null).is("arquivado_em", null)),
    must(db.from("equipa_ponto_dias").select("user_id,dia").eq("estado_extra", "por_justificar").not("justificacao", "is", null)),
    must(db.from("equipa_ponto_dias").select("user_id,dia,atraso").gte("dia", anterior).limit(5000)),
    must(db.from("equipa_ponto_meses").select("user_id").eq("mes", anterior)),
    must(db.from("equipa_saidas").select("id,user_id,ultimo_dia,carteira_aprovada_em").is("anulada_em", null).gte("ultimo_dia", somaDias(hoje, -60))),
  ]);
  const ids = redis.flatMap((r: Linha) => r.itens.map((i: Linha) => i.client_id));
  const [perfis, contactos, avisos, passos, cargas] = await Promise.all([
    must(db.from("profiles").select("id,full_name,email").in("id", fichas.map((f: Linha) => f.user_id))),
    ids.length ? must(db.from("profiles").select("client_id,email").in("client_id", ids).eq("leads_status", "ativo").in("leads_role", ["cliente_admin", "cliente"]).not("email", "is", null)) : [],
    horas.length ? must(db.from("equipa_avisos").select("chave,criado_em").like("chave", "horas:%:justificadas")) : [],
    saidas.length ? must(db.from("equipa_passos").select("user_id,chave,passo,feito_em,ordem").eq("processo", "saida").in("user_id", saidas.map((s: Linha) => s.user_id)).order("ordem")) : [],
    saidas.length ? must(db.rpc("equipa_carga_clientes")) : [],
  ]);
  return {
    agora, ferias, redistribuicoes: redis, docs, ponto, confirmados: meses.map((m: Linha) => m.user_id),
    pessoas: fichas.map((f: Linha) => { const p = perfis.find((x: Linha) => x.id === f.user_id); return { ...f, nome: p?.full_name || "Alguém da equipa", email: p?.email }; }),
    clientes: [...new Set(ids)].map((client_id) => ({ client_id, emails: contactos.filter((c: Linha) => c.client_id === client_id).map((c: Linha) => c.email) })),
    // O prazo conta desde o dia em que a pessoa justificou.
    horas: horas.map((h: Linha) => { const a = avisos.find((x: Linha) => x.chave === `horas:${h.user_id}:${h.dia}:justificadas`); return { ...h, desde: a ? emLisboa(a.criado_em).dia : h.dia }; }),
    saidas: saidas.map((s: Linha) => ({ ...s, passos: passos.filter((p: Linha) => p.user_id === s.user_id), clientes: cargas.filter((c: Linha) => c.gestores.includes(s.user_id)).length })),
  };
}

// Endereços de exemplo (contas de teste) não existem: ficam marcados e nada sai.
const deTeste = (e: string) => /@(.+\.)?example\.(com|org|net)$|\.test$/i.test(e);

async function enviar(a: Linha) {
  const reais = a.para.filter((e: string) => e && !deTeste(e));
  if (!reais.length) return { estado: "teste" };
  const { subject, html, text } = renderAviso(a);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `equipa-${a.id}` },
    body: JSON.stringify({ from: FROM, to: a.desviar ? [a.desviar] : reais, subject: a.desviar ? `Teste para ${reais.join(", ")}: ${subject}` : subject, html, text, ...(a.responder ? { reply_to: a.responder } : {}) }),
  });
  const b = await res.json().catch(() => ({}));
  return res.ok ? { estado: "enviado", id: String(b?.id ?? "") } : { estado: "erro", erro: `Resend ${res.status}: ${String(b?.message ?? "erro").slice(0, 200)}` };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Só POST." }, 405);
  const ok = await db.rpc("leads_inbound_verify", { p_secret: req.headers.get("x-opera-secret") ?? "" });
  if (ok.error || ok.data !== true) return json({ error: "Chave inválida." }, 401);
  let b: Linha;
  try { b = await req.json(); } catch { return json({ error: "JSON inválido." }, 400); }
  try {
    if (b.action === "simular") return json({ avisos: avisosDoDia(await dados(String(b.agora))) });
    if (b.action !== "servidor") return json({ error: "Ação desconhecida." }, 400);
    // Um problema nas contas do dia não impede o envio do que já está na fila.
    let novos = 0, erro: string | undefined;
    try {
      const avisos = avisosDoDia(await dados(new Date().toISOString()));
      if (avisos.length) novos = await must(db.rpc("equipa_avisos_gravar", { p_avisos: avisos }));
    } catch (e) { erro = e instanceof Error ? e.message : "erro"; console.error("equipa-avisos:", erro); }
    if (!RESEND_KEY) return json({ novos, configurado: false, erro });
    const fila = await must(db.rpc("equipa_avisos_reservar"));
    const conta: Record<string, number> = {};
    for (const a of fila) {
      let r: Linha;
      try { r = await enviar(a); } catch (e) { r = { estado: "erro", erro: e instanceof Error ? e.message.slice(0, 200) : "erro" }; }
      await must(db.rpc("equipa_avisos_feito", { p_id: a.id, p_estado: r.estado, p_erro: r.erro ?? null, p_provider: r.id ?? null }));
      if (r.erro) console.error(`equipa-avisos: aviso ${a.id}:`, r.erro);
      conta[r.estado] = (conta[r.estado] ?? 0) + 1;
    }
    return json({ novos, ...conta, erro });
  } catch (e) {
    console.error("equipa-avisos:", e instanceof Error ? e.message : e);
    return json({ error: "Erro no servidor." }, 500);
  }
});
