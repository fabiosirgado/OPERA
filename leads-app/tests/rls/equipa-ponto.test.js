// Ponto: registo automático, botões, correções, horas a mais e confirmação do mês, com utilizadores reais no projeto
// de testes. Os dados fictícios (29 de dezembro de 2026) vêm de equipa-dados.sql. Sem .env.test, são saltados.
import { describe, it, expect, beforeAll } from "vitest";
import { loadEnv, USERS, anonClient, signIn, signInWithMfa } from "./helpers.js";

const env = loadEnv();
const suite = env ? describe : describe.skip;
const DIA = "2026-12-29";
const as = (h) => Date.parse(`${DIA}T${h}:00Z`);
const lisboa = (o) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", ...o }).format(new Date());
const hoje = lisboa({});

suite("Ponto", () => {
  let admin, gl, gl2, op, closer;
  const id = {};
  const chama = async (sb, body) => {
    const { data: s } = await sb.auth.getSession();
    const res = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/equipa-ponto`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY, ...(s.session ? { Authorization: `Bearer ${s.session.access_token}` } : {}) },
      body: JSON.stringify(body),
    });
    return { status: res.status, ...(await res.json()) };
  };
  const dia = async (sb, quem, d = DIA) => (await sb.from("equipa_ponto_dias").select("*").eq("user_id", id[quem]).eq("dia", d).maybeSingle()).data;
  const picar = async (sb, acao, extra = {}) => (await sb.rpc("equipa_picar", { p_acao: acao, ...extra })).error?.message;

  beforeAll(async () => {
    admin = await signInWithMfa(env, USERS.admin, "TOTP_ADMIN");
    gl = await signInWithMfa(env, USERS.gestor, "TOTP_GESTOR");
    gl2 = await signInWithMfa(env, USERS.gl2, "TOTP_GL2");
    op = await signInWithMfa(env, USERS.operacoes, "TOTP_OPERACOES");
    closer = await signIn(env, USERS.closer);
    for (const [k, sb] of Object.entries({ admin, gl, gl2, op, closer })) id[k] = (await sb.auth.getUser()).data.user.id;
    expect((await chama(op, { action: "equipa" })).status).toBe(200);
  });

  it("só a equipa usa a função, e só a gestão atualiza o ponto de todos", async () => {
    expect((await chama(anonClient(env), { action: "meu" })).status).toBe(401);
    expect((await chama(await signIn(env, USERS.aAdmin), { action: "meu" })).status).toBe(403);
    for (const sb of [gl, closer]) expect((await chama(sb, { action: "equipa" })).status).toBe(403);
  });

  it("fecha os dias com a conta certa: automático nos GL, com botões nos outros", async () => {
    // GL: a daily das 9:30 às 10:00 conta como trabalho dentro do período.
    expect(await dia(op, "gl2")).toMatchObject({ trabalho_min: 585, extra_min: 105, atraso: false });
    expect(await dia(op, "op")).toMatchObject({ trabalho_min: 530, almoco_min: 60, extra_min: 50, estado_extra: "por_justificar" });
    expect((await dia(op, "gl")).fechado_em).toBeTruthy();
    // Quem não terminou o dia: conta até às 18:30 e não tem de justificar nada antes de dizer a que horas saiu.
    expect((await dia(op, "closer")).estado_extra).toBeNull();
    expect((await chama(closer, { action: "meu" })).esquecido).toBe(DIA);
  });

  it("um colaborador não vê o ponto, os botões nem o uso da app de colegas", async () => {
    for (const [sb, eu] of [[gl, "gl"], [closer, "closer"]]) {
      for (const t of ["equipa_ponto_dias", "equipa_ponto_intervalos", "equipa_ponto_meses", "equipa_picagens", "equipa_sinais", "equipa_horas_pedidos"]) {
        const { data, error } = await sb.from(t).select("user_id");
        expect(error, t).toBeNull();
        expect(data.filter((x) => x.user_id !== id[eu]), t).toEqual([]);
      }
    }
    // O uso da app em bruto nem a gestão o vê.
    for (const sb of [op, admin]) expect((await sb.from("equipa_sinais").select("user_id").eq("user_id", id.gl)).data).toEqual([]);
  });

  it("ninguém escreve horas diretamente, nem o admin", async () => {
    for (const [sb, quem] of [[gl, "gl"], [closer, "closer"], [op, "gl"], [admin, "gl"]]) {
      const antes = await dia(admin, quem);
      const r = await sb.from("equipa_ponto_dias").update({ trabalho_min: 1, atraso: false, extra_min: 0 }).eq("user_id", id[quem]).eq("dia", DIA).select();
      expect(r.error?.message ?? r.data).toEqual(r.error ? expect.stringMatching(/não se mudam à mão/) : []);
      expect(await dia(admin, quem)).toEqual(antes);
      expect((await sb.from("equipa_ponto_intervalos").insert({ user_id: id[quem], dia: DIA, inicio: `${DIA}T20:00Z`, fim: `${DIA}T21:00Z`, tipo: "trabalho" })).error).toBeTruthy();
      expect((await sb.from("equipa_picagens").insert({ user_id: id[quem], tipo: "trabalho", inicio: `${DIA}T07:00Z` })).error).toBeTruthy();
      expect((await sb.from("equipa_sinais").insert({ user_id: id[quem] })).error).toBeTruthy();
      expect((await sb.rpc("equipa_ponto_gravar", { p_user: id[quem], p_dia: DIA, p_conta: {}, p_intervalos: [], p_extra: null, p_fechado: true })).error).toBeTruthy();
      expect((await sb.rpc("equipa_ponto_fontes", { p_user: id[quem], p_de: DIA, p_ate: DIA })).error).toBeTruthy();
    }
  });

  it("a pausa só muda com a resposta da própria pessoa, e o trabalho pede uma descrição", async () => {
    const pausa = { action: "responder", inicio: as("16:10") };
    expect((await chama(gl, { ...pausa, tipo: "fora_leads" })).error).toMatch(/Escreve/);
    expect((await chama(gl, { ...pausa, tipo: "trabalho", descricao: "x" })).status).toBe(400);
    // Um período que já é trabalho não se muda, e a pausa é procurada só nos dias da própria pessoa.
    expect((await chama(gl, { action: "responder", inicio: as("11:00"), tipo: "almoco" })).status).toBe(404);
    expect((await chama(gl2, { ...pausa, tipo: "pausa" })).status).toBe(404);
    expect((await chama(op, { ...pausa, tipo: "fora_leads", descricao: "x" })).error).toMatch(/botões/);
    expect((await chama(gl, { ...pausa, tipo: "fora_leads", descricao: "Chamada pelo telemóvel" })).status).toBe(200);
    const comTrabalho = await dia(gl, "gl");
    expect(comTrabalho.fora_leads_min).toBe(40);
    expect((await chama(gl, { ...pausa, tipo: "pausa" })).status).toBe(200);
    const comPausa = await dia(gl, "gl");
    expect(comPausa).toMatchObject({ fora_leads_min: 0, trabalho_min: comTrabalho.trabalho_min - 40 });
    // Mês já confirmado: não muda.
    expect((await chama(gl, { action: "responder", inicio: Date.now() + 1e9, tipo: "pausa" })).status).toBe(404);
  });

  it("botões: a ordem é respeitada, só valem para quem os usa e a hora não pode ser no futuro", async () => {
    expect(await picar(gl, "entrar")).toMatch(/automático/);
    expect((await gl.rpc("equipa_sinal")).error).toBeNull();
    expect((await closer.rpc("equipa_sinal")).data).toBe(false);
    expect((await closer.from("equipa_sinais").select("id")).data).toEqual([]);
    // Limpa um dia deixado aberto por uma corrida interrompida.
    await picar(closer, "sair");
    expect(await picar(closer, "sair")).toMatch(/não está iniciado/);
    expect(await picar(closer, "pausa")).toMatch(/Primeiro inicia/);
    if (lisboa({ hour: "2-digit", hourCycle: "h23" }).slice(-2) < "23") expect(await picar(closer, "entrar", { p_hora: "23:59" })).toMatch(/ainda não chegou/);
    expect(await picar(closer, "entrar")).toBeUndefined();
    expect(await picar(closer, "entrar")).toMatch(/já está iniciado/);
    expect(await picar(closer, "pausa", { p_hora: "00:00" })).toMatch(/antes do último registo/);
    expect(await picar(closer, "almoco")).toBeUndefined();
    expect((await chama(closer, { action: "meu" }))).toMatchObject({ manual: true, aberta: { tipo: "almoco" }, pergunta: null });
    expect(await picar(closer, "retomar")).toBeUndefined();
    expect(await picar(closer, "sair")).toBeUndefined();
    expect((await chama(closer, { action: "meu" })).terminado).toBeTruthy();
    expect(await picar(closer, "entrar", { p_dia: DIA, p_hora: "08:00" })).toMatch(/dia anterior/);
  });

  it("horas a mais: a pessoa justifica, a gestão decide, e ninguém decide as suas", async () => {
    // Sem justificação não há decisão.
    expect((await op.from("equipa_ponto_dias").update({ estado_extra: "aceite" }).eq("user_id", id.gl2).eq("dia", DIA)).error?.message).toMatch(/Falta a justificação/);
    // A Assistente justifica as suas e não as decide.
    expect((await op.rpc("equipa_justificar", { p_dia: DIA, p_texto: "Fecho do mês." })).error).toBeNull();
    expect((await op.from("equipa_ponto_dias").update({ estado_extra: "aceite" }).eq("user_id", id.op).eq("dia", DIA)).error?.message).toMatch(/decidido pelo Fábio/);
    // Um GL justifica e não decide; a justificação é só dele.
    const j = (await gl.rpc("equipa_justificar", { p_dia: DIA, p_texto: "Lead ligou às 18:40." })).error;
    if ((await dia(gl, "gl")).estado_extra === "por_justificar") expect(j).toBeNull();
    expect((await gl.from("equipa_ponto_dias").update({ estado_extra: "aceite" }).eq("user_id", id.gl).select()).data ?? []).toEqual([]);
    expect((await op.from("equipa_ponto_dias").update({ justificacao: "outra" }).eq("user_id", id.gl).eq("dia", DIA)).error?.message).toMatch(/própria pessoa/);
    for (const estado of ["nao_autorizado", "aceite"]) expect((await op.from("equipa_ponto_dias").update({ estado_extra: estado }).eq("user_id", id.gl).eq("dia", DIA)).error).toBeNull();
    expect(await dia(gl, "gl")).toMatchObject({ estado_extra: "aceite", decidido_por: id.op });
    // Voltar a fazer a conta do dia não apaga a decisão.
    await chama(gl, { action: "responder", inicio: as("16:10"), tipo: "pausa" });
    expect((await dia(gl, "gl")).estado_extra).toBe("aceite");
  });

  it("pedir horas a mais: só a gestão, antes de acontecerem e nunca para si própria", async () => {
    const pedido = (quem, por, d = hoje) => ({ user_id: id[quem], dia: d, minutos: 60, motivo: "Teste", pedido_por: id[por] });
    expect((await gl.from("equipa_horas_pedidos").insert(pedido("gl", "gl"))).error).toBeTruthy();
    expect((await op.from("equipa_horas_pedidos").insert(pedido("op", "op"))).error?.message).toMatch(/pedidas pelo Fábio/);
    expect((await op.from("equipa_horas_pedidos").insert(pedido("gl", "op", DIA < hoje ? DIA : "2026-01-05"))).error?.message).toMatch(/antes de acontecerem/);
    const { data, error } = await op.from("equipa_horas_pedidos").insert(pedido("gl", "op")).select().single();
    expect(error).toBeNull();
    expect((await gl.from("equipa_horas_pedidos").select("id").eq("id", data.id)).data).toHaveLength(1);
    expect((await gl2.from("equipa_horas_pedidos").select("id").eq("id", data.id)).data).toEqual([]);
    expect((await op.from("equipa_horas_pedidos").delete().eq("id", data.id)).error).toBeNull();
  });

  it("cada um confirma só o seu mês, e só depois de acabar", async () => {
    const mes = `${hoje.slice(0, 7)}-01`;
    expect((await gl.from("equipa_ponto_meses").insert({ user_id: id.gl, mes })).error?.message).toMatch(/já acabou/);
    for (const sb of [gl, op, admin]) expect((await sb.from("equipa_ponto_meses").insert({ user_id: id.closer, mes: "2026-10-01" })).error).toBeTruthy();
    // Depois de confirmado, o mês já não muda. A Guida confirmou novembro nos dados fictícios.
    expect((await gl2.from("equipa_ponto_meses").delete().eq("user_id", id.gl2).select()).data ?? []).toEqual([]);
  });
});
