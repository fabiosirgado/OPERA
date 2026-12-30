// OPERA Leads, módulo Equipa: conta do ponto. As regras são as da app (equipa.js e equipaPonto.js são
// cópias exatas de leads-app/src/lib; há um teste que o confirma). Só esta função grava dias e intervalos.
//
// Ações (POST com JSON):
//   meu        { dia? }                           fecha os meus dias em falta e devolve o de hoje, com a pergunta da pausa.
//                                                 dia: um dia anterior que acabou de ser corrigido com os botões
//   responder  { inicio, tipo, descricao? }       o que foi uma pausa minha: pausa | almoco | fora_leads
//   equipa     {}                                 a gestão atualiza o ponto de toda a equipa
// Com a chave x-opera-secret (só a base de dados), faz o mesmo que equipa.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { diasExtra, somaDias } from "./equipa.js";
import { emLisboa, montarDia, perguntaDoDia, pontoManual } from "./equipaPonto.js";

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
  if (error) throw new Error(error.message);
  return data;
}
const ms = (xs: Linha[]) => xs.map((x) => ({ ...x, inicio: Date.parse(x.inicio), fim: x.fim ? Date.parse(x.fim) : null }));
const iso = (t: number) => new Date(t).toISOString();

// Calcula e grava os dias de uma pessoa entre duas datas. nova: resposta acabada de dar a uma pausa.
async function calcular(ficha: Linha, regras: Linha, de: string, ate: string, nova?: Linha) {
  const agora = Date.now(), hoje = emLisboa(agora).dia;
  const f = await must(admin.rpc("equipa_ponto_fontes", { p_user: ficha.user_id, p_de: de, p_ate: ate }));
  const doDia = (xs: Linha[], dia: string) => xs.filter((x) => emLisboa(x.inicio).dia === dia);
  const sinais = ms(f.sinais), picagens = ms(f.picagens), chamadas = ms(f.chamadas), pausas = ms(f.pausas), respostas = ms(f.respostas);
  const eventos = f.eventos.map((t: string) => Date.parse(t));
  let ultimo = null, esquecido = null;
  for (let dia = de; dia <= ate; dia = somaDias(dia, 1)) {
    if (f.confirmados.includes(`${dia.slice(0, 7)}-01`)) continue;
    const extras = diasExtra(ficha, f.filhos, +dia.slice(0, 4));
    const r = montarDia({ funcao: ficha.funcao, dia, agora, ficha, regras, fontes: {
      sinais: doDia(sinais, dia), picagens: doDia(picagens, dia), chamadas: doDia(chamadas, dia), pausas: doDia(pausas, dia),
      eventos: eventos.filter((t: number) => emLisboa(t).dia === dia), atividades: f.atividades, faltas: f.faltas.filter((x: Linha) => x.dia === dia),
      respostas: [...(nova && emLisboa(nova.inicio).dia === dia ? [nova] : []), ...respostas.filter((x) => x.dia === dia)],
      ausente: f.ausencias.some((x: Linha) => x.inicio <= dia && dia <= x.fim) || extras.some((x: Linha) => x.dia === dia),
    } });
    if (dia === hoje) ultimo = r;
    if (r?.esquecido) esquecido = dia;
    if (!r) continue;
    // As horas a mais do Fábio não pedem justificação a ninguém. Quem não terminou o dia primeiro diz a que horas saiu.
    const pedidas = f.pedidos.filter((x: Linha) => x.dia === dia).reduce((n: number, x: Linha) => n + x.minutos, 0);
    const extra = !r.conta.precisa_justificacao || ficha.funcao === "admin" || r.esquecido ? null
      : pedidas && r.conta.extra_min <= pedidas + regras.margem_extra_min ? "pedido" : "por_justificar";
    await must(admin.rpc("equipa_ponto_gravar", {
      p_user: ficha.user_id, p_dia: dia, p_extra: extra, p_fechado: dia < hoje,
      p_conta: { ...r.conta, inicio: r.conta.inicio && iso(r.conta.inicio), fim: r.conta.fim && iso(r.conta.fim) },
      p_intervalos: r.intervalos.map((x: Linha) => ({ ...x, inicio: iso(x.inicio), fim: iso(x.fim) })),
    }));
  }
  return { ultimo, esquecido };
}

// Fecha os dias em falta e atualiza o de hoje.
async function atualizar(ficha: Linha, regras: Linha) {
  const hoje = emLisboa(Date.now()).dia;
  // Um dia anterior com os botões por fechar pode ser corrigido depois: volta a ser calculado.
  const de = await must(admin.rpc("equipa_ponto_por_fechar", { p_user: ficha.user_id }));
  if (!de) return { ultimo: null, esquecido: null };
  const abertas = await must(admin.from("equipa_picagens").select("inicio").eq("user_id", ficha.user_id).is("fim", null).order("inicio").limit(1));
  const primeira = abertas[0] && emLisboa(abertas[0].inicio).dia;
  const inicio = primeira && primeira < de ? primeira : de;
  return await calcular(ficha, regras, inicio > hoje ? hoje : inicio, hoje);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  try {
    return json(await handle(req));
  } catch (e) {
    if (e instanceof Aviso) return json({ error: e.message }, e.status);
    console.error("equipa-ponto:", e instanceof Error ? e.message : e);
    return json({ error: "Erro no servidor. Tenta outra vez." }, 500);
  }
});

async function base() {
  const [regras, fichas] = await Promise.all([
    must(admin.from("equipa_config").select("*").eq("id", 1).single()),
    must(admin.from("equipa_fichas").select("user_id,funcao,hora_inicio,hora_fim,data_nascimento").eq("ativo", true)),
  ]);
  return { regras, fichas };
}

async function handle(req: Request): Promise<unknown> {
  // A base de dados pede para pôr o ponto de todos em dia antes do report das 19h.
  const segredo = req.headers.get("x-opera-secret");
  if (segredo) {
    if (await must(admin.rpc("leads_inbound_verify", { p_secret: segredo })) !== true) throw new Aviso("Chave inválida.", 401);
    const { regras, fichas } = await base();
    await Promise.all(fichas.map((f: Linha) => atualizar(f, regras)));
    return { ok: true };
  }
  const authorization = req.headers.get("Authorization") ?? "";
  const { data: auth, error } = await admin.auth.getUser(authorization.replace(/^Bearer\s+/i, ""));
  if (error || !auth.user) throw new Aviso("Sessão inválida.", 401);
  const eu = auth.user.id;
  const sessao = createClient(URL_SB, chave("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY"), { ...opcoes, global: { headers: { Authorization: authorization } } });
  const acesso = await must(sessao.rpc("equipa_meu_acesso"));
  if (!acesso) throw new Aviso("Só para a equipa OPERA.", 403);
  let b: Linha;
  try { b = await req.json(); } catch { throw new Aviso("Pedido inválido."); }
  const { regras, fichas } = await base();
  const minha = fichas.find((f: Linha) => f.user_id === eu);

  const responde = async (r: Linha) => {
    const picagens = pontoManual(minha.funcao)
      ? await must(admin.from("equipa_picagens").select("tipo,inicio,fim").eq("user_id", eu).order("inicio", { ascending: false }).limit(1)) : [];
    // Só os botões contam aqui: uma atividade do calendário não quer dizer que a pessoa já iniciou ou terminou o dia.
    const ultima = picagens[0] && emLisboa(picagens[0].inicio).dia === emLisboa(Date.now()).dia ? picagens[0] : null;
    const aberta = ultima && !ultima.fim ? ultima : null;
    const p = r.ultimo ? perguntaDoDia(r.ultimo.intervalos, minha.funcao) : null;
    return { manual: pontoManual(minha.funcao), aberta, terminado: ultima?.fim ?? null, esquecido: r.esquecido, inicio: r.ultimo?.conta.inicio ?? null, conta: r.ultimo?.conta ?? null,
      pergunta: p ? { inicio: p.inicio, fim: p.fim } : null };
  };

  switch (b.action) {
    case "meu":
      if (!minha) throw new Aviso("Não tens ficha na equipa.", 403);
      if (typeof b.dia === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.dia) && b.dia < emLisboa(Date.now()).dia && b.dia > somaDias(emLisboa(Date.now()).dia, -60)) {
        await calcular(minha, regras, b.dia, b.dia);
      }
      return await responde(await atualizar(minha, regras));
    case "responder": {
      if (!minha) throw new Aviso("Não tens ficha na equipa.", 403);
      if (pontoManual(minha.funcao)) throw new Aviso("O teu ponto é marcado com os botões.");
      if (!["pausa", "almoco", "fora_leads"].includes(b.tipo)) throw new Aviso("Escolhe o que foi.");
      const descricao = String(b.descricao ?? "").trim().slice(0, 300);
      if (b.tipo === "fora_leads" && !descricao) throw new Aviso("Escreve numa linha o que estiveste a fazer.");
      const t = Number(b.inicio), dia = Number.isFinite(t) && t > 0 && t < Date.now() ? emLisboa(t).dia : null;
      if (!dia) throw new Aviso("Pausa não encontrada.", 404);
      // Só se explica uma pausa que o Leads registou: o resto do dia não se muda.
      const x = await must(admin.from("equipa_ponto_intervalos").select("inicio,fim,tipo").eq("user_id", eu).eq("dia", dia)
        .lte("inicio", iso(t + 60_000)).gt("fim", iso(t + 60_000)).maybeSingle());
      if (!x || !["pausa", "almoco", "fora_leads"].includes(x.tipo)) throw new Aviso("Pausa não encontrada.", 404);
      const mes = await must(admin.from("equipa_ponto_meses").select("mes").eq("user_id", eu).eq("mes", `${dia.slice(0, 7)}-01`).maybeSingle());
      if (mes) throw new Aviso("Já confirmaste o ponto desse mês.", 409);
      return await responde(await calcular(minha, regras, dia, dia, { tipo: b.tipo, inicio: Date.parse(x.inicio), fim: Date.parse(x.fim), descricao: descricao || (b.tipo === "almoco" ? "Almoço" : "Pausa") }));
    }
    case "equipa":
      if (!acesso.gere) throw new Aviso("Sem acesso à gestão da equipa.", 403);
      await Promise.all(fichas.map((f: Linha) => atualizar(f, regras)));
      return { ok: true };
    default: throw new Aviso("Ação desconhecida.");
  }
}
