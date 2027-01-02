// OPERA Leads, módulo Equipa: férias, faltas e sugestão de redistribuição de clientes.
// A cor de um pedido é calculada aqui, com as mesmas regras da app (equipa.js é uma cópia exata de
// leads-app/src/lib/equipa.js; há um teste que o confirma). As decisões são gravadas com a sessão de quem decide, por
// isso o RLS e os gatilhos equipa_*_guarda também se aplicam.
//
// Ações (POST com JSON):
//   avaliar       { inicio, fim, user_id? } ou { id } cor, motivos e semanas livres mais próximas
//   pedir         { inicio, fim }
//   cancelar      { id }                             o próprio, enquanto não há decisão
//   decidir       { id, decisao }                    aprovar | recusar | enviar_fabio
//   propor        { id, inicio, fim }                a gestão propõe outras datas
//   responder     { id, aceita }                     a pessoa responde à proposta
//   registar      { user_id, inicio, fim }           a gestão regista por alguém: verde (ou o admin) fica aprovado, vermelho vai para o Fábio
//   anular        { id }                             a gestão anula férias já aprovadas
//   faltar        { dia, hora_inicio?, hora_fim?, tipo, motivo, comprovativo_path?, user_id? }
//   comprovativo  { id, path }
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { ATIVAS, avaliarFerias, avaliarPedido, diaUtil, semanasLivres, sobrepoe, somaDias, sugerirRedistribuicao } from "./equipa.js";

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

// Erro com texto para a pessoa ler. Os outros ficam no registo e saem como erro do servidor.
class Aviso extends Error { constructor(m: string, readonly status = 400) { super(m); } }
// deno-lint-ignore no-explicit-any
type Linha = Record<string, any>;
// deno-lint-ignore no-explicit-any
async function must(p: PromiseLike<any>, daPessoa = false): Promise<any> {
  const { data, error } = await p;
  // P0001: recusa escrita por nós num gatilho, já em português.
  if (error) throw daPessoa && error.code === "P0001" ? new Aviso(error.message, 403) : new Error(error.message);
  return data;
}

const diaLisboa = (t: string | number = Date.now()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon" }).format(new Date(t));
const eDia = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && somaDias(s, 0) === s;
const eHora = (s: unknown): s is string => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

// Tudo o que as regras precisam de saber.
async function contexto() {
  const [regras, pessoas, ferias, ausenciasAdmin] = await Promise.all([
    must(admin.from("equipa_config").select("*").eq("id", 1).single()),
    must(admin.from("equipa_fichas").select("user_id,funcao,nivel,dias_ferias_ano").eq("ativo", true)),
    must(admin.from("equipa_ferias").select("*").in("estado", ATIVAS).order("pedido_em").limit(5000)),
    must(admin.from("equipa_admin_ausencias").select("inicio,fim")),
  ]);
  // Férias de quem já saiu não contam.
  return { regras, pessoas, ausenciasAdmin, ferias: ferias.filter((f: Linha) => pessoas.some((p: Linha) => p.user_id === f.user_id)) };
}
type Contexto = Awaited<ReturnType<typeof contexto>>;
const avalia = (c: Contexto, pedido: Linha) => avaliarPedido({ ...c, pedido, diaDoPedido: diaLisboa(pedido.pedido_em) });

// Depois de cada mudança, volta a pôr a cor certa em tudo o que está por decidir.
async function reavaliar() {
  const c = await contexto(), hoje = diaLisboa();
  for (const f of c.ferias) {
    if (f.estado === "aprovado" || f.fim < hoje) continue;
    const r = avalia(c, f);
    if (r.semaforo === f.semaforo && JSON.stringify(r.motivos) === JSON.stringify(f.motivos_vermelho)) continue;
    await must(admin.from("equipa_ferias").update({ semaforo: r.semaforo, motivos_vermelho: r.motivos }).eq("id", f.id).neq("estado", "aprovado"));
  }
}

// Grava a sugestão de quem fica com os clientes de um Gestor de Leads ausente. Só o admin a aprova.
async function sugerir(ausente: string, origem: "ferias" | "falta", ref: string, inicio: string, fim: string) {
  const c = await contexto();
  if (c.pessoas.find((p: Linha) => p.user_id === ausente)?.funcao !== "gl") return;
  const linhas = await must(admin.rpc("equipa_carga_clientes"));
  const grava = async (id: string, quem: string, de: string, ate: string) => {
    const { itens } = sugerirRedistribuicao({ ausente: quem, inicio: de, fim: ate, pessoas: c.pessoas, ferias: c.ferias, linhas });
    await must(admin.from("equipa_redistribuicao_itens").delete().eq("redistribuicao_id", id));
    if (itens.length) await must(admin.from("equipa_redistribuicao_itens").insert(itens.map((i: Linha) => ({ ...i, redistribuicao_id: id }))));
  };
  const campo = origem === "ferias" ? "ferias_id" : "falta_id";
  const dados = { ausente_id: ausente, inicio, fim, estado: "sugerida", aprovada_por: null, aprovada_em: null };
  const antiga = await must(admin.from("equipa_redistribuicoes").select("id").eq(campo, ref).limit(1).maybeSingle());
  const { id } = antiga
    ? await must(admin.from("equipa_redistribuicoes").update(dados).eq("id", antiga.id).select("id").single())
    : await must(admin.from("equipa_redistribuicoes").insert({ ...dados, origem, [campo]: ref }).select("id").single());
  await grava(id, ausente, inicio, fim);

  // Quem agora fica ausente estava a cobrir outra pessoa nestas datas: essa sugestão é refeita e volta a pedir aprovação.
  const outras = await must(admin.from("equipa_redistribuicoes").select("id,ausente_id,inicio,fim,equipa_redistribuicao_itens!inner(para_user_id)")
    .eq("equipa_redistribuicao_itens.para_user_id", ausente).neq("id", id).in("estado", ["sugerida", "aprovada", "ativa"]).lte("inicio", fim).gte("fim", inicio));
  if (origem === "ferias") for (const o of outras) {
    await must(admin.from("equipa_redistribuicoes").update({ estado: "sugerida", aprovada_por: null, aprovada_em: null }).eq("id", o.id));
    await grava(o.id, o.ausente_id, o.inicio, o.fim);
  }
}

function datas(b: Linha, hoje: string, desde = hoje) {
  if (!eDia(b.inicio) || !eDia(b.fim)) throw new Aviso("Escolhe as duas datas.");
  if (b.fim < b.inicio) throw new Aviso("A data de fim é antes da data de início.");
  if (b.inicio < desde) throw new Aviso(desde === hoje ? "As férias têm de começar de hoje em diante." : "Só podes registar férias deste ano em diante.");
  if (b.fim > somaDias(b.inicio, 120)) throw new Aviso("O pedido é demasiado longo.");
  return { inicio: b.inicio as string, fim: b.fim as string };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  try {
    return json(await handle(req));
  } catch (e) {
    if (e instanceof Aviso) return json({ error: e.message }, e.status);
    console.error("equipa-ferias:", e instanceof Error ? e.message : e);
    return json({ error: "Erro no servidor. Tenta outra vez." }, 500);
  }
});

async function handle(req: Request): Promise<unknown> {
  const authorization = req.headers.get("Authorization") ?? "";
  const { data: auth, error } = await admin.auth.getUser(authorization.replace(/^Bearer\s+/i, ""));
  if (error || !auth.user) throw new Aviso("Sessão inválida.", 401);
  const eu = auth.user.id;
  const sessao = createClient(URL_SB, chave("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY"), { ...opcoes, global: { headers: { Authorization: authorization } } });
  // Diz se tem ficha, se gere e se é admin (as duas últimas só com os dois passos).
  const acesso = await must(sessao.rpc("equipa_meu_acesso"));
  if (!acesso) throw new Aviso("Só para a equipa OPERA.", 403);

  let b: Linha;
  try { b = await req.json(); } catch { throw new Aviso("Pedido inválido."); }
  const hoje = diaLisboa();

  // O pedido, se quem chama o pode ver; para gerir, o próprio só se for admin.
  const pedido = async (gerir: boolean) => {
    const f = await must(admin.from("equipa_ferias").select("*").eq("id", String(b.id ?? "")).maybeSingle()).catch(() => null);
    if (!f || (f.user_id !== eu && !acesso.gere)) throw new Aviso("Pedido não encontrado.", 404);
    if (gerir) {
      if (!acesso.gere) throw new Aviso("Sem permissão para decidir férias.", 403);
      if (f.user_id === eu && !acesso.admin) throw new Aviso("As tuas próprias férias são decididas pelo Fábio.", 403);
      if (f.estado === "excecao_pendente" && !acesso.admin) throw new Aviso("Este pedido está à espera do Fábio.", 403);
      if (!["pedido", "excecao_pendente"].includes(f.estado)) throw new Aviso("Este pedido já foi decidido.", 409);
    }
    return f;
  };

  // Registar ou anular por alguém: só a gestão. As férias da própria Assistente e as do Fábio são tratadas pelo Fábio.
  const porAlguem = (c: Contexto, quem: string) => {
    if (!acesso.gere) throw new Aviso("Sem permissão para registar férias por outra pessoa.", 403);
    const p = c.pessoas.find((x: Linha) => x.user_id === quem);
    if (!p) throw new Aviso("Essa pessoa não tem ficha ativa.");
    if (!acesso.admin && (quem === eu || p.funcao === "admin")) throw new Aviso("Estas férias são tratadas pelo Fábio.", 403);
  };
  const esteAno = `${hoje.slice(0, 4)}-01-01`;

  switch (b.action) {
    case "avaliar": {
      const c = await contexto();
      if (b.id) {
        const f = await pedido(false);
        const novas = b.inicio ? datas(b, hoje) : null;
        const r = novas ? avaliarFerias({ ...c, pedido: { ...f, ...novas }, hoje }) : avalia(c, f);
        return { ...r, livres: semanasLivres({ ...c, pedido: f, hoje }) };
      }
      if (b.user_id) porAlguem(c, String(b.user_id));
      else if (!acesso.tem_ficha) throw new Aviso("Só quem tem ficha pede férias.", 403);
      const p = b.user_id ? { user_id: String(b.user_id), ...datas(b, hoje, esteAno) } : { user_id: eu, ...datas(b, hoje) };
      const r = avaliarFerias({ ...c, pedido: p, hoje });
      return { ...r, livres: r.semaforo === "verde" ? [] : semanasLivres({ ...c, pedido: p, hoje }) };
    }
    case "pedir": {
      if (!acesso.tem_ficha) throw new Aviso("Só quem tem ficha pede férias.", 403);
      const d = datas(b, hoje), c = await contexto();
      if (c.ferias.some((f: Linha) => f.user_id === eu && sobrepoe(f, d))) throw new Aviso("Já tens um pedido que apanha estas datas.");
      const r = avaliarFerias({ ...c, pedido: { user_id: eu, ...d }, hoje });
      if (!r.dias_uteis) throw new Aviso("As datas não têm nenhum dia útil.");
      const f = await must(admin.from("equipa_ferias").insert({ user_id: eu, ...d, dias_uteis: r.dias_uteis, semaforo: r.semaforo, motivos_vermelho: r.motivos }).select().single());
      return { ferias: f };
    }
    case "registar": {
      const c = await contexto(), quem = String(b.user_id ?? "");
      porAlguem(c, quem);
      const d = datas(b, hoje, esteAno);
      if (c.ferias.some((f: Linha) => f.user_id === quem && sobrepoe(f, d))) throw new Aviso("Essa pessoa já tem férias ou um pedido nessas datas.");
      const r = avaliarFerias({ ...c, pedido: { user_id: quem, ...d }, hoje });
      if (!r.dias_uteis) throw new Aviso("As datas não têm nenhum dia útil.");
      const aprovado = r.semaforo === "verde" || acesso.admin;
      const f = await must(admin.from("equipa_ferias").insert({
        user_id: quem, ...d, dias_uteis: r.dias_uteis, semaforo: r.semaforo, motivos_vermelho: r.motivos,
        ...(aprovado ? { estado: "aprovado", decidido_por: eu, decidido_em: new Date().toISOString() } : { estado: "excecao_pendente" }),
      }).select().single());
      await reavaliar();
      if (aprovado && d.fim >= hoje) await sugerir(quem, "ferias", f.id, d.inicio, d.fim);
      return { ferias: f };
    }
    case "anular": {
      const f = await pedido(false);
      porAlguem(await contexto(), f.user_id);
      const feito = await must(sessao.from("equipa_ferias").update({ estado: "cancelado" }).eq("id", f.id).eq("estado", "aprovado").select("id").maybeSingle(), true);
      if (!feito) throw new Aviso("Estas férias já não estão aprovadas.", 409);
      await reavaliar();
      return { ok: true };
    }
    case "cancelar": {
      const f = await pedido(false);
      if (f.user_id !== eu) throw new Aviso("Só o próprio cancela o pedido.", 403);
      if (!["pedido", "excecao_pendente"].includes(f.estado)) throw new Aviso("Este pedido já foi decidido. Fala com a Mónica.", 409);
      await must(admin.from("equipa_ferias").update({ estado: "cancelado" }).eq("id", f.id).in("estado", ["pedido", "excecao_pendente"]));
      await reavaliar();
      return { ok: true };
    }
    case "decidir": {
      const estado = { aprovar: "aprovado", recusar: "recusado", enviar_fabio: "excecao_pendente" }[String(b.decisao)];
      if (!estado) throw new Aviso("Decisão desconhecida.");
      await pedido(true);
      // A cor é confirmada antes de gravar: o gatilho da base de dados só deixa a gestão aprovar o que está verde.
      await reavaliar();
      const f = await must(sessao.from("equipa_ferias").update({ estado }).eq("id", b.id).in("estado", ["pedido", "excecao_pendente"]).select().maybeSingle(), true);
      if (!f) throw new Aviso("Este pedido já foi decidido.", 409);
      await reavaliar();
      if (estado === "aprovado") await sugerir(f.user_id, "ferias", f.id, f.inicio, f.fim);
      return { ferias: f };
    }
    case "propor": {
      const f = await pedido(true), d = datas(b, hoje);
      const c = await contexto();
      if (c.ferias.some((x: Linha) => x.user_id === f.user_id && x.id !== f.id && sobrepoe(x, d))) throw new Aviso("Essa pessoa já tem outro pedido nessas datas.");
      const r = avaliarFerias({ ...c, pedido: { ...f, ...d }, hoje });
      if (!r.dias_uteis) throw new Aviso("As datas não têm nenhum dia útil.");
      if (r.semaforo === "vermelho" && !acesso.admin) throw new Aviso(`Essas datas também estão a vermelho. ${r.motivos.join(" ")}`);
      await must(admin.from("equipa_ferias").update({ proposta_inicio: d.inicio, proposta_fim: d.fim, proposta_por: eu, proposta_em: new Date().toISOString() }).eq("id", f.id));
      return { ok: true };
    }
    case "responder": {
      const f = await pedido(false);
      if (f.user_id !== eu) throw new Aviso("Só o próprio responde à proposta.", 403);
      if (!f.proposta_inicio || !["pedido", "excecao_pendente"].includes(f.estado)) throw new Aviso("Esta proposta já não está ativa.", 409);
      const limpa = { proposta_inicio: null, proposta_fim: null, proposta_por: null, proposta_em: null };
      if (b.aceita !== true) {
        await must(admin.from("equipa_ferias").update(limpa).eq("id", f.id));
        return { estado: f.estado };
      }
      const d = datas({ inicio: f.proposta_inicio, fim: f.proposta_fim }, hoje), c = await contexto();
      if (c.ferias.some((x: Linha) => x.user_id === eu && x.id !== f.id && sobrepoe(x, d))) throw new Aviso("Já tens outro pedido que apanha estas datas.");
      const r = avaliarFerias({ ...c, pedido: { ...f, ...d }, hoje });
      // Quem propôs já concordou com as datas: se continuam verdes ficam aprovadas; se não, voltam a ser decididas.
      const aprovado = r.semaforo === "verde" && f.proposta_por !== eu;
      await must(admin.from("equipa_ferias").update({
        ...limpa, ...d, dias_uteis: r.dias_uteis, semaforo: r.semaforo, motivos_vermelho: r.motivos, estado: aprovado ? "aprovado" : "pedido",
        pedido_em: new Date().toISOString(), ...(aprovado ? { decidido_por: f.proposta_por, decidido_em: new Date().toISOString() } : {}),
      }).eq("id", f.id));
      await reavaliar();
      if (aprovado) await sugerir(eu, "ferias", f.id, d.inicio, d.fim);
      return { estado: aprovado ? "aprovado" : "pedido" };
    }
    case "faltar": {
      const quem = b.user_id ? String(b.user_id) : eu;
      if (quem !== eu && !acesso.gere) throw new Aviso("Só podes avisar das tuas faltas.", 403);
      const c = await contexto();
      const pessoa = c.pessoas.find((p: Linha) => p.user_id === quem);
      if (!pessoa) throw new Aviso("Essa pessoa não tem ficha ativa.");
      const motivo = String(b.motivo ?? "").trim().slice(0, 1000);
      if (!motivo) throw new Aviso("Escreve o motivo.");
      if (!eDia(b.dia) || b.dia < somaDias(hoje, -60) || b.dia > somaDias(hoje, 365)) throw new Aviso("Escolhe um dia válido.");
      if (!diaUtil(b.dia)) throw new Aviso("Esse dia não é dia de trabalho.");
      const parcial = Boolean(b.hora_inicio || b.hora_fim);
      if (parcial && (!eHora(b.hora_inicio) || !eHora(b.hora_fim) || b.hora_fim <= b.hora_inicio)) throw new Aviso("Confirma as horas.");
      if (!["doenca", "familia", "consulta", "outro"].includes(b.tipo)) throw new Aviso("Escolhe o tipo de falta.");
      const path = b.comprovativo_path ? String(b.comprovativo_path) : null;
      if (path && !path.startsWith(`${quem}/`)) throw new Aviso("Comprovativo inválido.");
      const doDia = await must(admin.from("equipa_faltas").select("hora_inicio,hora_fim").eq("user_id", quem).eq("dia", b.dia));
      if (doDia.some((f: Linha) => !parcial || !f.hora_inicio || !f.hora_fim || (f.hora_inicio.slice(0, 5) < b.hora_fim && b.hora_inicio < f.hora_fim.slice(0, 5)))) {
        throw new Aviso("Já há uma falta registada nessas horas.");
      }
      const f = await must(admin.from("equipa_faltas").insert({
        user_id: quem, dia: b.dia, hora_inicio: parcial ? b.hora_inicio : null, hora_fim: parcial ? b.hora_fim : null,
        tipo: b.tipo, motivo, comprovativo_path: path, registada_por: eu,
      }).select().single());
      // Um Gestor de Leads fora o dia inteiro: a sugestão vai logo para o Fábio.
      if (!parcial && b.dia >= hoje) await sugerir(quem, "falta", f.id, b.dia, b.dia);
      return { falta: f };
    }
    case "comprovativo": {
      const f = await must(admin.from("equipa_faltas").select("*").eq("id", String(b.id ?? "")).maybeSingle()).catch(() => null);
      if (!f || (f.user_id !== eu && !acesso.gere)) throw new Aviso("Falta não encontrada.", 404);
      const path = String(b.path ?? "");
      if (!path.startsWith(`${f.user_id}/`)) throw new Aviso("Comprovativo inválido.");
      if (!["por_decidir", "comprovativo_pedido"].includes(f.estado)) throw new Aviso("Esta falta já foi decidida.", 409);
      await must(admin.from("equipa_faltas").update({ comprovativo_path: path, estado: "por_decidir" }).eq("id", f.id));
      return { ok: true };
    }
    default: throw new Aviso("Ação desconhecida.");
  }
}
