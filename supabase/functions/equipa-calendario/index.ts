// OPERA Leads, módulo Equipa: atividades do calendário e ligação ao Google Calendar. As regras das datas são as da app
// (equipa.js, equipaPonto.js e equipaCalendario.js são cópias exatas de leads-app/src/lib; há um teste que o confirma).
//
// Ações (POST com JSON):
//   guardar      { id?, titulo, dia, das, ate, recorrencia, todos, convidados }   só a gestão
//   cancelar     { id }                                                          só a gestão
//   sincronizar  {}   qualquer pessoa da equipa ao abrir o calendário; também a base de dados, de 15 em 15 minutos (x-opera-secret)
//
// Segredos: GOOGLE_EQUIPA_CLIENT_ID, GOOGLE_EQUIPA_CLIENT_SECRET, GOOGLE_EQUIPA_REFRESH_TOKEN e, só nos testes,
// GOOGLE_EQUIPA_CALENDARIO (nome do calendário). Sem eles tudo funciona no Leads e os convites ficam à espera.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { somaDias } from "./equipa.js";
import { emLisboa } from "./equipaPonto.js";
import { corteDaSerie, prepararAtividade } from "./equipaCalendario.js";
import { criaGoogle } from "./google.js";
import { sincroniza } from "./sincroniza.js";

const chave = (nova: string, antiga: string) => {
  const keys = Deno.env.get(nova);
  return keys ? JSON.parse(keys).default : Deno.env.get(antiga)!;
};
const URL_SB = Deno.env.get("SUPABASE_URL")!;
const opcoes = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL_SB, chave("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY"), opcoes);
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

class Aviso extends Error { constructor(m: string, readonly status = 400) { super(m); } }
// deno-lint-ignore no-explicit-any
type Linha = Record<string, any>;
// deno-lint-ignore no-explicit-any
async function must(p: PromiseLike<any>): Promise<any> {
  const { data, error } = await p;
  // P0001: mensagens escritas por nós na base de dados, já em português.
  if (error) throw error.code === "P0001" ? new Aviso(error.message) : new Error(error.message);
  return data;
}

const db = {
  config: () => must(admin.from("equipa_config").select("google_calendario_id,google_sincronizado_em").eq("id", 1).single()),
  gravaConfig: (x: Linha) => must(admin.from("equipa_config").update(x).eq("id", 1)),
  pessoas: async () => (await must(admin.from("equipa_fichas").select("user_id,profiles!equipa_fichas_user_id_fkey(full_name,email)").eq("ativo", true)))
    .filter((f: Linha) => f.profiles?.email).map((f: Linha) => ({ user_id: f.user_id, nome: f.profiles.full_name || "Sem nome", email: f.profiles.email })),
  // O que já passou não vale a pena enviar.
  atividadesPorEnviar: async () => {
    const hoje = emLisboa(Date.now()).dia;
    const xs = await must(admin.from("equipa_atividades").select("*,convidados:equipa_atividade_convidados(user_id,resposta)").neq("google_estado", "enviado").order("created_at").limit(50)
      .or(`google_event_id.not.is.null,and(recorrencia.is.null,inicio.gte.${hoje}),and(recorrencia.not.is.null,recorrencia_fim.is.null),recorrencia_fim.gte.${hoje}`));
    return xs;
  },
  // Só fica enviada se ninguém a mudou entretanto.
  atividadeEnviada: async (a: Linha, id: string | null) => {
    await must(admin.from("equipa_atividades").update({ google_event_id: id }).eq("id", a.id));
    await must(admin.from("equipa_atividades").update({ google_estado: "enviado" }).eq("id", a.id).eq("alterada_em", a.alterada_em));
  },
  feriasPorEnviar: async () => {
    const hoje = emLisboa(Date.now()).dia, q = () => admin.from("equipa_ferias").select("id,user_id,inicio,fim,estado,google_event_id").gte("fim", hoje).limit(50);
    const [entram, saem] = await Promise.all([must(q().eq("estado", "aprovado").is("google_event_id", null)), must(q().neq("estado", "aprovado").not("google_event_id", "is", null))]);
    return [...entram, ...saem];
  },
  feriasEnviadas: (f: Linha, id: string | null) => must(admin.from("equipa_ferias").update({ google_event_id: id }).eq("id", f.id)),
  gravaRespostas: (rs: Linha[]) => must(admin.rpc("equipa_google_respostas", { p_respostas: rs })),
};

// Nunca falha para quem chama: a atividade já está guardada no Leads e o envio repete-se sozinho.
async function google(): Promise<string> {
  const [clientId, clientSecret, refreshToken] = ["CLIENT_ID", "CLIENT_SECRET", "REFRESH_TOKEN"].map((k) => Deno.env.get(`GOOGLE_EQUIPA_${k}`));
  if (!clientId || !clientSecret || !refreshToken) return "por_ligar";
  try {
    await sincroniza({ db, google: criaGoogle({ clientId, clientSecret, refreshToken }), nomeCalendario: Deno.env.get("GOOGLE_EQUIPA_CALENDARIO") || "OPERA Equipa", agora: Date.now() });
    return "enviado";
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    console.error("equipa-calendario google:", m);
    await admin.from("equipa_config").update({ google_erro: m.slice(0, 200) }).eq("id", 1);
    return "erro";
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  try {
    return json(await handle(req));
  } catch (e) {
    if (e instanceof Aviso) return json({ error: e.message }, e.status);
    console.error("equipa-calendario:", e instanceof Error ? e.message : e);
    return json({ error: "Erro no servidor. Tenta outra vez." }, 500);
  }
});

async function handle(req: Request): Promise<unknown> {
  const segredo = req.headers.get("x-opera-secret");
  if (segredo) {
    if (!(await must(admin.rpc("leads_inbound_verify", { p_secret: segredo })))) throw new Aviso("Sem acesso.", 401);
    return { google: await google() };
  }
  const authorization = req.headers.get("Authorization") ?? "";
  const { data: auth, error } = await admin.auth.getUser(authorization.replace(/^Bearer\s+/i, ""));
  if (error || !auth.user) throw new Aviso("Sessão inválida.", 401);
  const sessao = createClient(URL_SB, chave("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY"), { ...opcoes, global: { headers: { Authorization: authorization } } });
  const acesso = await must(sessao.rpc("equipa_meu_acesso"));
  if (!acesso) throw new Aviso("Só para a equipa OPERA.", 403);
  let b: Linha;
  try { b = await req.json(); } catch { throw new Aviso("Pedido inválido."); }

  if (b.action === "sincronizar") {
    // Várias pessoas a abrir o calendário ao mesmo tempo não repetem o trabalho. Se houver algo por enviar, segue já.
    const [c, porEnviar] = await Promise.all([db.config(), db.atividadesPorEnviar()]);
    if (!porEnviar.length && c.google_sincronizado_em && Date.now() - Date.parse(c.google_sincronizado_em) < 60_000) return { google: "enviado" };
    return { google: await google() };
  }
  if (!["guardar", "cancelar"].includes(b.action)) throw new Aviso("Ação desconhecida.");
  if (!acesso.gere) throw new Aviso("Só o Fábio e a Mónica marcam atividades.", 403);

  const agora = Date.now(), hoje = emLisboa(agora).dia;
  const antiga = b.id ? await must(admin.from("equipa_atividades").select("*").eq("id", String(b.id)).maybeSingle()) : null;
  if (b.id && !antiga) throw new Aviso("Esta atividade já não existe.", 404);
  const corte = antiga?.recorrencia ? corteDaSerie(antiga, agora) : hoje;
  if (b.action === "cancelar") {
    if (!antiga) throw new Aviso("Esta atividade já não existe.", 404);
    await must(admin.rpc("equipa_atividade_cancelar", { p_id: antiga.id, p_corte: corte }));
    return { google: await google() };
  }
  if (antiga && !antiga.recorrencia && Date.parse(antiga.inicio) <= agora) throw new Aviso("Esta atividade já começou e conta para o ponto. Já não se muda.");
  // Mudar uma série que já começou: vale a partir do corte, mesmo que o formulário traga o primeiro dia dela.
  const comecou = antiga?.recorrencia && emLisboa(antiga.inicio).dia < corte;
  const dia = comecou && !(String(b.dia) >= corte) ? diaDaSerie(String(b.dia), b.recorrencia, corte) : b.dia;
  const p = prepararAtividade({ ...b, dia }, agora);
  if (p.erro) throw new Aviso(p.erro);
  const convidados = Array.isArray(b.convidados) ? [...new Set(b.convidados.map(String))] : [];
  if (convidados.some((x) => !/^[0-9a-f-]{36}$/i.test(x as string))) throw new Aviso("Pedido inválido.");
  const id = await must(admin.rpc("equipa_atividade_guardar", { p_por: auth.user.id, p_id: antiga?.id ?? null, p_dados: p.dados, p_todos: b.todos === true, p_convidados: convidados, p_corte: corte }));
  return { id, google: await google() };
}

// Mantém o dia da semana ou do mês da série ao passá-la para a frente.
function diaDaSerie(base: string, recorrencia: string, corte: string) {
  for (let n = 0, d = corte; n < 62; n++, d = somaDias(d, 1)) {
    if (recorrencia === "semanal" ? new Date(d).getUTCDay() === new Date(base).getUTCDay() : recorrencia === "mensal" ? d.slice(8) === base.slice(8) : true) return d;
  }
  return corte;
}
