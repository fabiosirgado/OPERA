// Avisos, lembretes e contexto do report, com utilizadores reais no projeto de testes. Cada pessoa só lê os seus avisos,
// por isso o que aqui se lê é também a prova de quem os recebeu. Os emails de example.com nunca saem. Sem .env.test, são saltados.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { loadEnv, USERS, signIn, signInWithMfa } from "./helpers.js";
import { diaUtil, somaDias } from "../../src/lib/equipa.js";
import { emLisboa } from "../../src/lib/equipaPonto.js";

const env = loadEnv();
const suite = env ? describe : describe.skip;
const hoje = emLisboa(Date.now()).dia;
let dia = somaDias(hoje, 200);
while (!diaUtil(dia)) dia = somaDias(dia, 1);
const MOTIVO = `Motivo secreto ${crypto.randomUUID()}`;

suite("Avisos da equipa", () => {
  let admin, gl, gl2, op, closer, cliente, inicio;
  const id = {}, docs = [];
  // Só os avisos nascidos neste teste.
  const avisos = async (sb) => (await sb.from("equipa_avisos").select("*").gt("id", inicio)).data ?? [];
  const lembrar = (sb, p) => sb.rpc("equipa_lembrar", p);
  beforeAll(async () => {
    admin = await signInWithMfa(env, USERS.admin, "TOTP_ADMIN");
    gl = await signInWithMfa(env, USERS.gestor, "TOTP_GESTOR");
    gl2 = await signInWithMfa(env, USERS.gl2, "TOTP_GL2");
    op = await signInWithMfa(env, USERS.operacoes, "TOTP_OPERACOES");
    closer = await signIn(env, USERS.closer);
    cliente = await signIn(env, USERS.aAdmin);
    for (const [k, sb] of Object.entries({ admin, gl, gl2, op, closer })) id[k] = (await sb.auth.getUser()).data.user.id;
    const ultimos = await Promise.all([admin, gl, gl2, op, closer].map((sb) => sb.from("equipa_avisos").select("id").order("id", { ascending: false }).limit(1)));
    inicio = Math.max(0, ...ultimos.map((r) => r.data?.[0]?.id ?? 0));
  });
  afterAll(async () => {
    await admin.from("equipa_faltas").delete().eq("motivo", MOTIVO);
    for (const x of docs) await admin.from("equipa_documentos").delete().eq("id", x);
    await op.rpc("leads_push_unsubscribe", { p_endpoint: `https://exemplo.pt/equipa-${id.op}` });
  });

  it("falta: só Operações é avisada, sem o motivo nem o tipo; a decisão volta só à pessoa", async () => {
    const { data: f, error } = await closer.from("equipa_faltas").insert({ user_id: id.closer, dia, tipo: "doenca", motivo: MOTIVO, registada_por: id.closer }).select().single();
    expect(error).toBeNull();
    const dela = await avisos(op);
    expect(dela.map((a) => a.titulo)).toContain("Falta por decidir");
    expect(JSON.stringify(dela)).not.toMatch(/Motivo secreto|doen/i);
    for (const sb of [gl, gl2, closer, admin]) expect((await avisos(sb)).filter((a) => a.chave.includes(f.id))).toEqual([]);
    expect((await op.from("equipa_faltas").update({ estado: "justificada" }).eq("id", f.id)).error).toBeNull();
    expect((await avisos(closer)).filter((a) => a.chave.includes(f.id)).map((a) => a.titulo)).toEqual(["Falta decidida"]);
    expect((await avisos(gl)).filter((a) => a.chave.includes(f.id))).toEqual([]);
  });

  it("recibo novo: só a própria pessoa", async () => {
    const { data } = await op.from("equipa_documentos").insert({ user_id: id.gl2, tipo: "recibo", titulo: "Recibo de teste", path: `${id.gl2}/x.pdf`, sha256: "a".repeat(64) }).select().single();
    docs.push(data.id);
    expect((await avisos(gl2)).some((a) => a.chave === `documento:${data.id}:recibo`)).toBe(true);
    for (const sb of [gl, op, closer, admin]) expect((await avisos(sb)).some((a) => a.chave === `documento:${data.id}:recibo`)).toBe(false);
  });

  it("lembrar: só a gestão, um por dia, e só quem ainda não leu", async () => {
    const { data } = await op.from("equipa_documentos").insert({ tipo: "outro", titulo: "Aviso de teste", exige: "ler", path: "empresa/x.pdf", sha256: "a".repeat(64) }).select().single();
    docs.push(data.id);
    const p = { p_tipo: "documento", p_id: data.id };
    for (const sb of [gl, closer, cliente]) expect((await lembrar(sb, p)).error).not.toBeNull();
    expect((await lembrar(op, { ...p, p_user: id.gl })).data).toBe(1);
    expect((await lembrar(op, { ...p, p_user: id.gl })).data).toBe(0);
    expect((await avisos(gl)).some((a) => a.chave === `lembrar:documento:${data.id}:${hoje}`)).toBe(true);
    expect((await avisos(gl2)).some((a) => a.chave.startsWith(`lembrar:documento:${data.id}`))).toBe(false);
    await admin.from("equipa_documentos").update({ arquivado_em: new Date().toISOString() }).eq("id", data.id);
  });

  it("ninguém escreve avisos à mão, e as funções do servidor e do report estão fechadas", async () => {
    for (const sb of [admin, op, gl, cliente]) {
      expect((await sb.from("equipa_avisos").insert({ chave: "x", user_id: id.gl, titulo: "x", corpo: "x", canal: "email" })).error).not.toBeNull();
      expect((await sb.rpc("equipa_report_contexto")).error).not.toBeNull();
      expect((await sb.rpc("equipa_avisos_gravar", { p_avisos: [] })).error).not.toBeNull();
      expect((await sb.rpc("equipa_avisos_reservar")).error).not.toBeNull();
      expect((await sb.rpc("equipa_avisos_feito", { p_id: 1, p_estado: "enviado" })).error).not.toBeNull();
    }
    expect((await avisos(cliente))).toEqual([]);
  });

  it("Operações consegue ligar as notificações no telemóvel", async () => {
    const endpoint = `https://exemplo.pt/equipa-${id.op}`;
    expect((await op.rpc("leads_push_subscribe", { p_endpoint: endpoint, p_p256dh: "x", p_auth: "y" })).error).toBeNull();
    expect((await op.from("push_subscriptions").select("endpoint")).data.map((s) => s.endpoint)).toContain(endpoint);
  });

  it("a função dos avisos só responde à base de dados", async () => {
    const r = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/equipa-avisos`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"action":"servidor"}' });
    expect(r.status).toBe(401);
  });
});
