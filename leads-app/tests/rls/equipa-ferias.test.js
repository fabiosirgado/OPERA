// Férias, faltas e redistribuição: a função equipa-ferias e a Fila, com utilizadores reais no projeto de testes.
// Os dados fictícios vêm de equipa-dados.sql. Sem .env.test, os testes são saltados.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { loadEnv, USERS, anonClient, signIn, signInWithMfa } from "./helpers.js";

const env = loadEnv();
const suite = env ? describe : describe.skip;
const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon" }).format(new Date());
// Um dia útil longe, diferente em cada corrida: as faltas não se apagam pela API.
const diaLivre = (() => { const d = new Date(Date.now() + (40 + (Math.floor(Date.now() / 1000) % 300)) * 864e5); while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();

suite("Férias, faltas e redistribuição", () => {
  let admin, gl, op, gl2, closer, clientA;
  const id = {}, pedidos = [], faltas = [], redist = [];
  const chama = async (sb, body) => {
    const { data: s } = await sb.auth.getSession();
    const res = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/equipa-ferias`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY, ...(s.session ? { Authorization: `Bearer ${s.session.access_token}` } : {}) },
      body: JSON.stringify(body),
    });
    return { status: res.status, ...(await res.json()) };
  };
  const pede = async (sb, inicio, fim) => { const r = await chama(sb, { action: "pedir", inicio, fim }); if (r.ferias) pedidos.push(r.ferias.id); return r; };
  const le = async (x) => (await admin.from("equipa_ferias").select("*").eq("id", x).single()).data;
  const redistDe = async (campo, x) => (await admin.from("equipa_redistribuicoes").select("*,equipa_redistribuicao_itens(*)").eq(campo, x).maybeSingle()).data;
  const limpa = async () => {
    if (pedidos.length) await admin.from("equipa_ferias").update({ estado: "cancelado" }).in("id", pedidos);
    if (redist.length) await admin.from("equipa_redistribuicoes").delete().in("id", redist);
    if (faltas.length) await admin.from("equipa_redistribuicoes").delete().in("falta_id", faltas);
  };

  beforeAll(async () => {
    admin = await signInWithMfa(env, USERS.admin, "TOTP_ADMIN");
    gl = await signInWithMfa(env, USERS.gestor, "TOTP_GESTOR");
    op = await signInWithMfa(env, USERS.operacoes, "TOTP_OPERACOES");
    gl2 = await signInWithMfa(env, USERS.gl2, "TOTP_GL2");
    closer = await signIn(env, USERS.closer);
    for (const [k, sb] of Object.entries({ gl, op, gl2, closer })) id[k] = (await sb.auth.getUser()).data.user.id;
    clientA = (await admin.from("clients").select("id").eq("name", "Cliente Teste A").single()).data.id;
    // Restos de uma corrida interrompida: em 2028 só há pedidos destes testes.
    await admin.from("equipa_ferias").update({ estado: "cancelado" }).gte("inicio", "2028-01-01").in("estado", ["pedido", "aprovado", "excecao_pendente"]);
  });
  afterAll(async () => { if (admin) await limpa(); });

  it("só a equipa usa a função", async () => {
    expect((await chama(anonClient(env), { action: "avaliar", inicio: "2028-03-06", fim: "2028-03-10" })).status).toBe(401);
    expect((await chama(await signIn(env, USERS.aAdmin), { action: "avaliar", inicio: "2028-03-06", fim: "2028-03-10" })).status).toBe(403);
  });

  it("a cor vem do servidor: o primeiro fica verde, o que coincide fica vermelho e recebe semanas livres", async () => {
    const a = await pede(gl2, "2028-03-06", "2028-03-10");
    expect(a.ferias).toMatchObject({ semaforo: "verde", estado: "pedido", dias_uteis: 5 });
    const r = await chama(gl, { action: "avaliar", inicio: "2028-03-06", fim: "2028-03-10" });
    expect(r.semaforo).toBe("vermelho");
    expect(r.livres).toHaveLength(2);
    // Mesmo que o ecrã mande "verde", a cor é a do servidor.
    const b = await chama(gl, { action: "pedir", inicio: "2028-03-06", fim: "2028-03-10", semaforo: "verde", estado: "aprovado" });
    pedidos.push(b.ferias.id);
    expect(b.ferias).toMatchObject({ semaforo: "vermelho", estado: "pedido", motivos_vermelho: ["Coincide com as férias de outro Gestor de Leads."] });
    expect((await chama(gl, { action: "pedir", inicio: "2028-03-10", fim: "2028-03-14" })).error).toMatch(/Já tens um pedido/);
  });

  it("um colaborador não decide, nem mexe em pedidos de colegas", async () => {
    const [verde, vermelho] = pedidos;
    expect((await chama(gl, { action: "decidir", id: vermelho, decisao: "aprovar" })).status).toBe(403);
    for (const action of ["avaliar", "decidir", "propor", "cancelar", "responder"]) {
      expect((await chama(gl, { action, id: verde, decisao: "aprovar", inicio: "2028-04-03", fim: "2028-04-07", aceita: true })).status, action).toBe(404);
    }
    expect((await le(verde)).estado).toBe("pedido");
  });

  it("a Assistente de Operações aprova o verde e nunca abre a exceção", async () => {
    const [verde, vermelho] = pedidos;
    expect((await chama(op, { action: "decidir", id: vermelho, decisao: "aprovar" }))).toMatchObject({ status: 403, error: expect.stringMatching(/Só o Fábio/) });
    expect((await chama(op, { action: "decidir", id: verde, decisao: "aprovar" })).status).toBe(200);
    expect(await le(verde)).toMatchObject({ estado: "aprovado", decidido_por: id.op });
    expect((await chama(op, { action: "decidir", id: vermelho, decisao: "enviar_fabio" })).status).toBe(200);
    expect((await chama(op, { action: "decidir", id: vermelho, decisao: "aprovar" })).status).toBe(403);
    expect((await chama(op, { action: "propor", id: vermelho, inicio: "2028-04-03", fim: "2028-04-07" })).status).toBe(403);
    expect((await le(vermelho)).estado).toBe("excecao_pendente");
  });

  it("a Assistente de Operações não decide nem propõe datas para as suas férias", async () => {
    const { ferias } = await pede(op, "2028-05-15", "2028-05-19");
    expect(ferias.semaforo).toBe("verde");
    for (const p of [{ action: "decidir", decisao: "aprovar" }, { action: "propor", inicio: "2028-05-22", fim: "2028-05-26" }]) expect((await chama(op, { id: ferias.id, ...p })).status).toBe(403);
    expect((await op.from("equipa_ferias").update({ proposta_inicio: "2028-05-22", proposta_fim: "2028-05-26", proposta_por: id.op }).eq("id", ferias.id)).error?.message).toMatch(/proposta/);
    // Closer e Assistente nunca ao mesmo tempo.
    expect((await chama(closer, { action: "avaliar", inicio: "2028-05-15", fim: "2028-05-19" })).motivos).toEqual(["Coincide com as férias da Assistente de Operações."]);
  });

  it("aprovar um Gestor de Leads cria a sugestão, que só o admin aprova e pode trocar", async () => {
    // Aprovadas as férias da Guida, a sugestão passa o cliente dela para o outro gestor.
    const r = await redistDe("ferias_id", pedidos[0]);
    expect(r).toMatchObject({ estado: "sugerida", ausente_id: id.gl2, inicio: "2028-03-06", fim: "2028-03-10" });
    expect(r.equipa_redistribuicao_itens.map((i) => i.para_user_id)).toEqual([id.gl]);
    for (const sb of [op, gl, gl2]) expect((await sb.rpc("equipa_redistribuicao_aprovar", { p_id: r.id, p_itens: [] })).error, "só o admin").toBeTruthy();
    const itens = (para) => r.equipa_redistribuicao_itens.map((i) => ({ client_id: i.client_id, para_user_id: para }));
    // Nunca para quem está ausente nem para quem não é Gestor de Leads.
    for (const para of [id.gl2, id.closer]) expect((await admin.rpc("equipa_redistribuicao_aprovar", { p_id: r.id, p_itens: itens(para) })).error?.message).toMatch(/não está disponível/);
    expect((await admin.rpc("equipa_redistribuicao_aprovar", { p_id: r.id, p_itens: itens(id.gl) })).error).toBeNull();
    expect((await redistDe("ferias_id", pedidos[0])).estado).toBe("aprovada");
  });

  it("a exceção do admin refaz a redistribuição que contava com quem agora sai", async () => {
    expect((await chama(admin, { action: "decidir", id: pedidos[1], decisao: "aprovar" })).status).toBe(200);
    const r = await redistDe("ferias_id", pedidos[0]);
    expect(r.estado).toBe("sugerida");
    expect(r.equipa_redistribuicao_itens).toEqual([]);
  });

  it("propor outras datas: a pessoa aceita e ficam aprovadas por quem as propôs", async () => {
    const { ferias } = await pede(gl2, "2028-04-10", "2028-04-28");
    expect(ferias.semaforo).toBe("vermelho");
    expect((await chama(op, { action: "propor", id: ferias.id, inicio: "2028-04-10", fim: "2028-04-28" })).error).toMatch(/vermelho/);
    expect((await chama(op, { action: "propor", id: ferias.id, inicio: "2028-06-19", fim: "2028-06-23" })).status).toBe(200);
    expect((await chama(op, { action: "responder", id: ferias.id, aceita: true })).status).toBe(403);
    expect((await chama(gl2, { action: "responder", id: ferias.id, aceita: true })).estado).toBe("aprovado");
    expect(await le(ferias.id)).toMatchObject({ inicio: "2028-06-19", fim: "2028-06-23", estado: "aprovado", decidido_por: id.op, proposta_inicio: null });
  });

  it("registar por alguém: só a gestão; o verde fica aprovado, o vermelho da Assistente vai para o Fábio, e pode anular-se", async () => {
    const regista = async (sb, user_id, inicio, fim) => { const r = await chama(sb, { action: "registar", user_id, inicio, fim }); if (r.ferias) pedidos.push(r.ferias.id); return r; };
    const idAdmin = (await admin.auth.getUser()).data.user.id;
    for (const sb of [gl, closer]) for (const action of ["registar", "avaliar"]) expect((await chama(sb, { action, user_id: id.gl2, inicio: "2028-10-16", fim: "2028-10-20" })).status).toBe(403);
    for (const quem of [id.op, idAdmin]) expect((await regista(op, quem, "2028-10-16", "2028-10-20")).status).toBe(403);
    expect((await regista(op, id.gl2, `${+hoje.slice(0, 4) - 1}-12-02`, `${+hoje.slice(0, 4) - 1}-12-03`)).error).toMatch(/deste ano/);

    const a = await regista(op, id.gl2, "2028-10-16", "2028-10-20");
    expect(a.ferias).toMatchObject({ user_id: id.gl2, estado: "aprovado", semaforo: "verde", decidido_por: id.op });
    expect((await redistDe("ferias_id", a.ferias.id)).estado).toBe("sugerida");
    expect((await regista(op, id.gl2, "2028-10-20", "2028-10-23")).error).toMatch(/já tem férias/);
    const avisos = async (sb, x) => ((await sb.from("equipa_avisos").select("titulo").like("chave", `ferias:${x}:%`).order("id")).data ?? []).map((v) => v.titulo);
    expect(await avisos(gl2, a.ferias.id)).toEqual(["Férias aprovadas"]);

    // Coincide com a colega: a Assistente nunca abre a exceção, o admin regista direto.
    const b = await regista(op, id.gl, "2028-10-16", "2028-10-20");
    expect(b.ferias).toMatchObject({ estado: "excecao_pendente", semaforo: "vermelho", decidido_por: null });
    expect(await avisos(admin, b.ferias.id)).toEqual(["Exceção de férias por decidir"]);
    const c = await regista(admin, id.gl, "2028-10-02", "2028-10-27");
    expect(c.error).toMatch(/já tem férias/);
    expect((await chama(admin, { action: "decidir", id: b.ferias.id, decisao: "recusar" })).status).toBe(200);
    expect((await regista(admin, id.gl, "2028-10-16", "2028-10-20")).ferias).toMatchObject({ estado: "aprovado", semaforo: "vermelho" });

    expect((await chama(gl, { action: "anular", id: a.ferias.id })).status).toBe(404);
    expect((await chama(gl2, { action: "anular", id: a.ferias.id })).status).toBe(403);
    expect((await chama(op, { action: "anular", id: a.ferias.id })).status).toBe(200);
    expect((await le(a.ferias.id)).estado).toBe("cancelado");
    expect((await redistDe("ferias_id", a.ferias.id)).estado).toBe("cancelada");
    expect(await avisos(gl2, a.ferias.id)).toEqual(["Férias aprovadas", "Férias anuladas"]);
    expect((await chama(op, { action: "anular", id: a.ferias.id })).status).toBe(409);
  });

  it("falta: motivo obrigatório, só do próprio ou pela gestão, e o comprovativo fica privado", async () => {
    const falta = { action: "faltar", dia: diaLivre, hora_inicio: "14:00", hora_fim: "16:00", tipo: "consulta" };
    expect((await chama(closer, { ...falta, motivo: "  " })).error).toMatch(/motivo/);
    expect((await chama(closer, { ...falta, motivo: "x", user_id: id.gl })).status).toBe(403);
    expect((await chama(closer, { ...falta, motivo: "x", comprovativo_path: `${id.gl}/x.pdf` })).error).toMatch(/Comprovativo/);
    const path = `${id.closer}/comprovativos/${Date.now()}.txt`;
    expect((await closer.storage.from("equipa-documentos").upload(path, new Blob(["teste"]), { contentType: "text/plain" })).error).toBeNull();
    const r = await chama(closer, { ...falta, motivo: "Consulta de teste.", comprovativo_path: path });
    expect(r.falta, r.error).toMatchObject({ estado: "por_decidir", comprovativo_path: path });
    faltas.push(r.falta.id);
    // Colegas não veem a falta nem o ficheiro; a gestão vê os dois.
    expect((await gl.from("equipa_faltas").select("id").eq("id", r.falta.id)).data).toEqual([]);
    expect((await gl.storage.from("equipa-documentos").createSignedUrl(path, 60)).error).toBeTruthy();
    expect((await op.storage.from("equipa-documentos").createSignedUrl(path, 60)).error).toBeNull();
    expect((await gl.storage.from("equipa-documentos").upload(`${id.closer}/intruso.txt`, new Blob(["x"]))).error).toBeTruthy();
    // Pedir comprovativo, a pessoa junta-o e volta a ficar por decidir.
    expect((await op.from("equipa_faltas").update({ estado: "comprovativo_pedido" }).eq("id", r.falta.id).select()).data).toHaveLength(1);
    expect((await chama(gl, { action: "comprovativo", id: r.falta.id, path })).status).toBe(404);
    expect((await chama(closer, { action: "comprovativo", id: r.falta.id, path })).status).toBe(200);
    const { data } = await op.from("equipa_faltas").update({ estado: "justificada" }).eq("id", r.falta.id).select().single();
    expect(data.decidido_por).toBe(id.op);
    await admin.storage.from("equipa-documentos").remove([path]);
  });

  it("falta de dia inteiro de um Gestor de Leads: a sugestão vai logo para o admin", async () => {
    const r = await chama(op, { action: "faltar", user_id: id.gl, dia: diaLivre, tipo: "doenca", motivo: "Teste." });
    expect(r.falta, r.error).toMatchObject({ registada_por: id.op });
    faltas.push(r.falta.id);
    const s = await redistDe("falta_id", r.falta.id);
    expect(s).toMatchObject({ estado: "sugerida", inicio: diaLivre, fim: diaLivre });
    expect(s.equipa_redistribuicao_itens.every((i) => i.para_user_id === id.gl2)).toBe(true);
    expect(s.equipa_redistribuicao_itens.length).toBeGreaterThan(0);
  });

  it("a Fila passa o cliente a quem cobre, só nas datas e só depois de aprovada, e devolve-o no fim", async () => {
    const naFila = async (sb, p = null) => (await sb.rpc("leads_fila", { p_client: p })).data.filter((x) => x.client_id === clientA);
    const noResumo = async (sb) => (await sb.rpc("leads_fila_clientes_resumo")).data.some((x) => x.client_id === clientA);
    const antes = await naFila(gl);
    expect(antes.length).toBeGreaterThan(0);
    expect(await naFila(gl2)).toEqual([]);
    const { data: r } = await admin.from("equipa_redistribuicoes").insert({ origem: "falta", ausente_id: id.gl, inicio: hoje, fim: hoje }).select().single();
    redist.push(r.id);
    await admin.from("equipa_redistribuicao_itens").insert({ redistribuicao_id: r.id, client_id: clientA, para_user_id: id.gl2 });
    // Só sugerida: nada muda.
    expect((await naFila(gl)).length).toBe(antes.length);
    expect((await admin.rpc("equipa_redistribuicao_aprovar", { p_id: r.id, p_itens: [] })).error).toBeNull();
    expect(await naFila(gl)).toEqual([]);
    expect(await noResumo(gl)).toBe(false);
    const coberto = await naFila(gl2);
    // As mesmas leads, menos as da base de dados que não foram escolhidas à mão.
    const semBd = (xs) => xs.filter((x) => x.grupo !== "BD").map((x) => x.lead_id).sort();
    expect(semBd(coberto)).toEqual(semBd(antes));
    expect(coberto.filter((x) => x.grupo === "BD" && !x.motivo.startsWith("Escolhida"))).toEqual([]);
    expect(await noResumo(gl2)).toBe(true);
    // Terminadas as datas, volta tudo.
    await admin.from("equipa_redistribuicoes").update({ inicio: "2026-01-05", fim: "2026-01-09" }).eq("id", r.id);
    expect((await naFila(gl)).map((x) => x.lead_id).sort()).toEqual(antes.map((x) => x.lead_id).sort());
    expect(await naFila(gl2)).toEqual([]);
  });

  it("cancelar as férias cancela a redistribuição", async () => {
    await limpa();
    expect((await redistDe("ferias_id", pedidos[0])).estado).toBe("cancelada");
  });
});
