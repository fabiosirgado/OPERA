// Calendário da equipa: quem marca, quem responde e o que cada um vê, com utilizadores reais no projeto de testes.
// As atividades criadas aqui são canceladas no fim. Sem .env.test, são saltados.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { loadEnv, USERS, anonClient, signIn, signInWithMfa } from "./helpers.js";
import { somaDias, diaUtil } from "../../src/lib/equipa.js";
import { emLisboa } from "../../src/lib/equipaPonto.js";

const env = loadEnv();
const suite = env ? describe : describe.skip;
const hoje = emLisboa(Date.now()).dia;
let dia = somaDias(hoje, 20);
while (!diaUtil(dia)) dia = somaDias(dia, 1);

suite("Calendário da equipa", () => {
  let admin, gl, gl2, op, closer, cliente;
  const id = {}, criadas = [];
  const chama = async (sb, body, headers = {}) => {
    const { data: s } = await sb.auth.getSession();
    const res = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/equipa-calendario`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY, ...(s.session ? { Authorization: `Bearer ${s.session.access_token}` } : {}), ...headers },
      body: JSON.stringify(body),
    });
    return { status: res.status, ...(await res.json()) };
  };
  const base = { titulo: "Teste do calendário", dia, das: "15:00", ate: "15:30", recorrencia: null, todos: false };
  const guardar = async (sb, x) => { const r = await chama(sb, { action: "guardar", ...base, ...x }); if (r.id && !x.id) criadas.push(r.id); return r; };
  const ver = async (sb, de = dia, ate = dia) => { const { data, error } = await sb.rpc("equipa_calendario", { p_de: de, p_ate: ate }); if (error) throw new Error(error.message); return data; };
  const atividade = async (sb, x) => (await ver(sb)).atividades.find((a) => a.id === x);
  const responder = async (sb, a, r) => (await sb.rpc("equipa_responder", { p_atividade: a, p_resposta: r })).error?.message;
  const resposta = (a, quem) => a.convidados.find((c) => c.user_id === id[quem])?.resposta;

  beforeAll(async () => {
    admin = await signInWithMfa(env, USERS.admin, "TOTP_ADMIN");
    gl = await signInWithMfa(env, USERS.gestor, "TOTP_GESTOR");
    gl2 = await signInWithMfa(env, USERS.gl2, "TOTP_GL2");
    op = await signInWithMfa(env, USERS.operacoes, "TOTP_OPERACOES");
    closer = await signIn(env, USERS.closer);
    cliente = await signIn(env, USERS.aAdmin);
    for (const [k, sb] of Object.entries({ admin, gl, gl2, op, closer })) id[k] = (await sb.auth.getUser()).data.user.id;
  });
  afterAll(async () => { for (const x of criadas) await chama(admin, { action: "cancelar", id: x }); });

  it("quem é de fora não vê o calendário, não responde e não usa a função", async () => {
    for (const sb of [cliente, anonClient(env)]) {
      await expect(ver(sb)).rejects.toThrow();
      expect(await responder(sb, "00000000-0000-4000-a000-000000000051", "aceitou")).toBeTruthy();
      expect([401, 403]).toContain((await chama(sb, { action: "sincronizar" })).status);
      expect([401, 403]).toContain((await guardar(sb, { todos: true })).status);
    }
    expect((await chama(anonClient(env), {}, { "x-opera-secret": "errado" })).status).toBe(401);
    expect((await cliente.rpc("equipa_agenda_coberturas")).data).toEqual([]);
  });

  it("um colaborador não marca, não muda nem cancela, pela função ou diretamente na base de dados", async () => {
    const a = await guardar(op, { convidados: [id.gl, id.gl2] });
    expect(a.status).toBe(200);
    for (const sb of [gl, closer]) {
      expect((await guardar(sb, { todos: true })).status).toBe(403);
      expect((await guardar(sb, { id: a.id, titulo: "Mudado", convidados: [id.gl] })).status).toBe(403);
      expect((await chama(sb, { action: "cancelar", id: a.id })).status).toBe(403);
      expect((await sb.from("equipa_atividades").insert({ titulo: "x", inicio: `${dia}T10:00Z`, fim: `${dia}T11:00Z`, todos: true })).error).toBeTruthy();
      await sb.from("equipa_atividades").update({ titulo: "Mudado" }).eq("id", a.id);
      await sb.from("equipa_atividades").delete().eq("id", a.id);
      expect((await sb.rpc("equipa_atividade_cancelar", { p_id: a.id, p_corte: hoje })).error).toBeTruthy();
      expect((await sb.rpc("equipa_atividade_guardar", { p_por: id.admin, p_id: a.id, p_dados: {}, p_todos: true, p_convidados: [], p_corte: hoje })).error).toBeTruthy();
      expect((await sb.rpc("equipa_google_respostas", { p_respostas: [] })).error).toBeTruthy();
    }
    expect((await atividade(op, a.id)).titulo).toBe(base.titulo);
  });

  it("cada pessoa só responde ao seu convite, nunca por outra", async () => {
    const { id: a } = await guardar(admin, { convidados: [id.gl, id.gl2] });
    expect(await responder(gl, a, "aceitou")).toBeUndefined();
    expect(await responder(closer, a, "aceitou")).toMatch(/Não tens convite/);
    expect(await responder(gl, a, "outra")).toMatch(/desconhecida/);
    await gl.from("equipa_atividade_convidados").update({ resposta: "recusou" }).eq("atividade_id", a);
    expect((await gl.from("equipa_atividade_convidados").insert({ atividade_id: a, user_id: id.closer, resposta: "aceitou" })).error).toBeTruthy();
    const x = await atividade(gl2, a);
    expect([resposta(x, "gl"), resposta(x, "gl2"), x.convidados.length]).toEqual(["aceitou", "pendente", 2]);
  });

  it("mudar só o título mantém as respostas; mudar a hora pede nova resposta; tirar o convite tira a pessoa", async () => {
    const { id: a } = await guardar(admin, { convidados: [id.gl, id.gl2] });
    await responder(gl, a, "aceitou");
    expect((await guardar(admin, { id: a, titulo: "Outro título", convidados: [id.gl, id.gl2] })).id).toBe(a);
    expect(resposta(await atividade(admin, a), "gl")).toBe("aceitou");
    await guardar(admin, { id: a, das: "16:00", ate: "16:30", convidados: [id.gl] });
    const x = await atividade(admin, a);
    expect(x.convidados).toEqual([{ user_id: id.gl, resposta: "pendente" }]);
    expect((await chama(op, { action: "cancelar", id: a })).status).toBe(200);
    expect(await atividade(admin, a)).toBeUndefined();
    expect(await responder(gl, a, "aceitou")).toMatch(/Não tens convite/);
  });

  it("toda a equipa: qualquer pessoa responde, e as datas erradas são recusadas", async () => {
    const { id: a } = await guardar(admin, { todos: true, recorrencia: "semanal" });
    expect(await responder(closer, a, "recusou")).toBeUndefined();
    expect(resposta(await atividade(gl, a), "closer")).toBe("recusou");
    expect((await guardar(admin, { todos: true, dia: somaDias(hoje, -1) })).status).toBe(400);
    expect((await guardar(admin, { todos: true, ate: "14:00" })).status).toBe(400);
    expect((await guardar(admin, { convidados: [] })).status).toBe(400);
    expect((await guardar(admin, { convidados: ["00000000-0000-4000-a000-0000000000ff"] })).status).toBe(400);
  });

  it("a equipa vê só ausente: nunca o motivo da falta, o estado, aniversários ou filhos", async () => {
    let extrasGestao = 0, extrasEquipa = 0;
    for (let de = somaDias(hoje, -60), n = 0; n < 7; n++, de = somaDias(de, 61)) {
      const ate = somaDias(de, 60);
      const equipa = await ver(gl, de, ate), gestao = await ver(op, de, ate);
      for (const r of [equipa, gestao]) {
        for (const x of r.ausencias) expect(Object.keys(x).sort()).toEqual(["fim", "hora_fim", "hora_inicio", "inicio", "tipo", "user_id"]);
        for (const p of r.pessoas) expect(Object.keys(p).sort()).toEqual(["data_entrada", "funcao", "nome", "user_id"]);
      }
      expect(equipa.ausencias.filter((x) => !["ferias", "ausente"].includes(x.tipo))).toEqual([]);
      expect(equipa.google.erro).toBeNull();
      extrasGestao += gestao.ausencias.filter((x) => x.tipo === "extra").length;
      extrasEquipa += equipa.ausencias.length;
    }
    expect(extrasGestao).toBeGreaterThan(0);
    expect(extrasEquipa).toBeGreaterThan(0);
  });
});
