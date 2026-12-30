// Documentos, assinaturas, entradas e saídas, com utilizadores reais no projeto de testes. O corte de acessos é testado
// à parte, em SQL revertido, porque só o servidor o pode correr. Sem .env.test, são saltados.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { loadEnv, USERS, anonClient, signIn, signInWithMfa } from "./helpers.js";
import { somaDias } from "../../src/lib/equipa.js";
import { emLisboa } from "../../src/lib/equipaPonto.js";

const env = loadEnv();
const suite = env ? describe : describe.skip;
const hoje = emLisboa(Date.now()).dia, daqui = somaDias(hoje, 60);
const PASTA = "equipa-documentos";

suite("Documentos, entradas e saídas", () => {
  let admin, gl, gl2, op, closer, cliente;
  const id = {}, docs = [], paths = [];
  const linhas = async (q) => (await q).data ?? [];
  const erro = async (q) => (await q).error?.message;
  const ficheiro = () => new Blob(["%PDF-1.4 teste"], { type: "application/pdf" });
  const carregar = async (sb, pasta, extra) => {
    const path = `${pasta}/teste-${crypto.randomUUID()}.pdf`;
    const up = await sb.storage.from(PASTA).upload(path, ficheiro());
    if (up.error) return { erro: up.error.message };
    paths.push(path);
    const { data, error } = await sb.from("equipa_documentos").insert({ titulo: "Documento de teste", path, sha256: "a".repeat(64), ...extra }).select().single();
    if (data) docs.push(data.id);
    return { erro: error?.message, doc: data, path };
  };
  const confirmar = (sb, p_id, p_nome = null) => erro(sb.rpc("equipa_documento_confirmar", { p_id, p_nome }));
  const meuNome = async (sb, quem) => (await sb.from("profiles").select("full_name").eq("id", id[quem]).single()).data.full_name;

  beforeAll(async () => {
    admin = await signInWithMfa(env, USERS.admin, "TOTP_ADMIN");
    gl = await signInWithMfa(env, USERS.gestor, "TOTP_GESTOR");
    gl2 = await signInWithMfa(env, USERS.gl2, "TOTP_GL2");
    op = await signInWithMfa(env, USERS.operacoes, "TOTP_OPERACOES");
    closer = await signIn(env, USERS.closer);
    cliente = await signIn(env, USERS.aAdmin);
    for (const [k, sb] of Object.entries({ admin, gl, gl2, op, closer })) id[k] = (await sb.auth.getUser()).data.user.id;
  });
  afterAll(async () => {
    await admin.rpc("equipa_saida_anular", { p_user: id.closer });
    for (const x of docs) await admin.from("equipa_documentos").delete().eq("id", x);
    // Os que foram lidos ou assinados não se apagam: ficam arquivados.
    for (const x of docs) await admin.from("equipa_documentos").update({ arquivado_em: new Date().toISOString() }).eq("id", x);
    await admin.storage.from(PASTA).remove(paths);
  });

  describe("pasta de cada pessoa", () => {
    let d;
    beforeAll(async () => { d = await carregar(op, id.gl2, { user_id: id.gl2, tipo: "iban" }); });
    it("a Mónica carrega, e o próprio, a Mónica e o Fábio veem e abrem", async () => {
      expect(d.erro).toBeUndefined();
      expect(d.doc).toMatchObject({ estado: "recebido", carregado_por: id.op });
      for (const sb of [gl2, op, admin]) {
        expect(await linhas(sb.from("equipa_documentos").select("id").eq("id", d.doc.id))).toHaveLength(1);
        expect((await sb.storage.from(PASTA).createSignedUrl(d.path, 60)).error).toBeNull();
      }
    });
    it("um colega, um cliente e quem não entrou nunca veem nem abrem", async () => {
      for (const sb of [gl, closer, cliente, anonClient(env)]) {
        expect(await linhas(sb.from("equipa_documentos").select("id").eq("user_id", id.gl2))).toEqual([]);
        expect((await sb.storage.from(PASTA).createSignedUrl(d.path, 60)).error).toBeTruthy();
        expect((await sb.storage.from(PASTA).download(d.path)).error).toBeTruthy();
      }
    });
    it("um colaborador não carrega na pasta de um colega, não regista documentos nem apaga os seus", async () => {
      expect((await carregar(gl, id.gl2, { user_id: id.gl2, tipo: "iban" })).erro).toBeTruthy();
      expect(await erro(gl2.from("equipa_documentos").insert({ user_id: id.gl2, tipo: "contrato", titulo: "x", path: `${id.gl2}/x.pdf` }))).toBeTruthy();
      expect(await linhas(gl2.from("equipa_documentos").delete().eq("id", d.doc.id).select("id"))).toEqual([]);
    });
    it("o ficheiro não se troca, nem pode apontar para a pasta de outra pessoa", async () => {
      expect(await erro(admin.from("equipa_documentos").update({ path: `${id.gl2}/outro.pdf` }).eq("id", d.doc.id))).toMatch(/não se muda/);
      expect(await erro(op.from("equipa_documentos").insert({ user_id: id.gl, tipo: "iban", titulo: "x", path: d.path }))).toMatch(/pasta errada/);
      const { data, error } = await admin.storage.from(PASTA).update(d.path, ficheiro());
      expect(error || !data).toBeTruthy();
    });
    it("uma versão nova arquiva a anterior", async () => {
      const novo = await carregar(op, id.gl2, { user_id: id.gl2, tipo: "iban" });
      expect((await linhas(op.from("equipa_documentos").select("id").eq("user_id", id.gl2).eq("tipo", "iban").is("arquivado_em", null))).map((x) => x.id)).toEqual([novo.doc.id]);
    });
  });

  describe("documentos da empresa", () => {
    let ler, assinar;
    beforeAll(async () => {
      ler = await carregar(op, "empresa", { tipo: "outro", exige: "ler" });
      assinar = await carregar(op, "empresa", { tipo: "outro", exige: "assinar" });
    });
    it("toda a equipa vê, quem é de fora não, e só a gestão carrega", async () => {
      expect([ler.erro, assinar.erro]).toEqual([undefined, undefined]);
      for (const sb of [gl, gl2, closer]) expect(await linhas(sb.from("equipa_documentos").select("id").eq("id", ler.doc.id))).toHaveLength(1);
      expect(await linhas(cliente.from("equipa_documentos").select("id").is("user_id", null))).toEqual([]);
      expect((await cliente.storage.from(PASTA).download(ler.path)).error).toBeTruthy();
      expect((await carregar(gl, "empresa", { tipo: "outro", exige: "ler" })).erro).toBeTruthy();
    });
    it("assinar pede o próprio nome e guarda nome, hora e a marca do ficheiro", async () => {
      expect(await confirmar(gl, assinar.doc.id)).toMatch(/Escreve o teu nome/);
      expect(await confirmar(gl, assinar.doc.id, "Outra Pessoa")).toMatch(/Escreve o teu nome/);
      const nome = await meuNome(gl, "gl");
      expect(await confirmar(gl, assinar.doc.id, `  ${nome.toUpperCase()} `)).toBeUndefined();
      const [l] = await linhas(gl.from("equipa_documento_leituras").select("*").eq("documento_id", assinar.doc.id));
      expect(l).toMatchObject({ user_id: id.gl, nome_assinado: nome, sha256: "a".repeat(64) });
      expect(l.assinado_em).toBeTruthy();
    });
    it("ninguém lê ou assina por outra pessoa, nem escreve leituras à mão", async () => {
      for (const sb of [gl, op, admin]) expect(await erro(sb.from("equipa_documento_leituras").insert({ documento_id: ler.doc.id, user_id: id.gl2 }))).toBeTruthy();
      expect(await linhas(gl.from("equipa_documento_leituras").update({ assinado_em: "2020-01-01" }).eq("user_id", id.gl).select())).toEqual([]);
      expect(await confirmar(cliente, ler.doc.id)).toBeTruthy();
      expect(await confirmar(anonClient(env), ler.doc.id)).toBeTruthy();
    });
    it("um colega não vê quem leu; a gestão vê", async () => {
      expect(await confirmar(gl, ler.doc.id)).toBeUndefined();
      expect(await linhas(gl2.from("equipa_documento_leituras").select("*").eq("user_id", id.gl))).toEqual([]);
      expect(await linhas(op.from("equipa_documento_leituras").select("*").eq("documento_id", ler.doc.id))).toHaveLength(1);
    });
    it("um documento já assinado não se apaga, nem o ficheiro", async () => {
      expect(await erro(admin.from("equipa_documentos").delete().eq("id", assinar.doc.id))).toMatch(/já foi lido ou assinado/);
      await admin.storage.from(PASTA).remove([assinar.path]);
      expect((await admin.storage.from(PASTA).createSignedUrl(assinar.path, 60)).error).toBeNull();
    });
  });

  describe("fichas e saídas", () => {
    it("a Mónica não dá funções de chefia, não desativa ninguém nem muda a saída", async () => {
      for (const x of [{ ativo: false }, { data_saida: hoje }, { funcao: "outro" }, { nivel: "operacoes" }]) expect(await erro(op.from("equipa_fichas").update(x).eq("user_id", id.closer))).toMatch(/Só o Fábio/);
      expect(await erro(op.from("equipa_fichas").update({ formacao: { 2027: 40 } }).eq("user_id", id.op))).toMatch(/pelo Fábio/);
      expect(await erro(op.from("equipa_fichas").update({ equipamento: { portatil: "empresa" } }).eq("user_id", id.closer))).toBeUndefined();
    });
    it("só o Fábio inicia, aprova a passagem de clientes e anula", async () => {
      for (const sb of [op, gl, closer, cliente, anonClient(env)]) {
        expect(await erro(sb.rpc("equipa_saida_iniciar", { p_user: id.closer, p_ultimo_dia: daqui }))).toBeTruthy();
        expect(await erro(sb.rpc("equipa_saida_carteira", { p_user: id.closer, p_itens: [] }))).toBeTruthy();
        expect(await erro(sb.rpc("equipa_saida_anular", { p_user: id.closer }))).toBeTruthy();
      }
      expect(await linhas(admin.from("equipa_saidas").select("id").eq("user_id", id.closer).is("anulada_em", null))).toEqual([]);
    });
    it("o Fábio não se retira a si próprio, nem com um dia que já passou", async () => {
      expect(await erro(admin.rpc("equipa_saida_iniciar", { p_user: id.admin, p_ultimo_dia: daqui }))).toMatch(/administrador/);
      expect(await erro(admin.rpc("equipa_saida_iniciar", { p_user: id.closer, p_ultimo_dia: somaDias(hoje, -1) }))).toMatch(/de hoje em diante/);
    });
    it("iniciar cria os 7 passos, que a Mónica marca; o próprio e os colegas não veem nada", async () => {
      expect(await erro(admin.rpc("equipa_saida_iniciar", { p_user: id.closer, p_ultimo_dia: daqui }))).toBeUndefined();
      const passos = await linhas(op.from("equipa_passos").select("*").eq("user_id", id.closer).eq("processo", "saida").order("ordem"));
      expect(passos).toHaveLength(7);
      const marca = (sb, chave, v = true) => erro(sb.rpc("equipa_passo_marcar", { p_id: passos.find((p) => p.chave === chave).id, p_feito: v }));
      expect(await marca(op, "devolvido")).toBeUndefined();
      expect(await marca(op, "carteira")).toMatch(/sozinho/);
      expect(await marca(closer, "contabilidade")).toBeTruthy();
      for (const sb of [closer, gl]) {
        expect(await linhas(sb.from("equipa_passos").select("id").eq("processo", "saida"))).toEqual([]);
        expect(await linhas(sb.from("equipa_saidas").select("id"))).toEqual([]);
      }
      expect(await erro(admin.rpc("equipa_saida_iniciar", { p_user: id.closer, p_ultimo_dia: somaDias(daqui, 1) }))).toBeUndefined();
      expect((await linhas(op.from("equipa_saidas").select("ultimo_dia").eq("user_id", id.closer).is("anulada_em", null)))[0].ultimo_dia).toBe(somaDias(daqui, 1));
      expect(await erro(admin.rpc("equipa_saida_anular", { p_user: id.closer }))).toBeUndefined();
      expect((await linhas(admin.from("equipa_fichas").select("ativo,data_saida").eq("user_id", id.closer)))[0]).toEqual({ ativo: true, data_saida: null });
    });
    it("os clientes só passam para um Gestor de Leads da equipa", async () => {
      expect(await erro(admin.rpc("equipa_saida_iniciar", { p_user: id.gl2, p_ultimo_dia: daqui }))).toBeUndefined();
      try {
        const { data } = await admin.rpc("equipa_carga_clientes");
        const dela = data.filter((l) => l.gestores.includes(id.gl2)).map((l) => l.client_id);
        const passa = (para) => erro(admin.rpc("equipa_saida_carteira", { p_user: id.gl2, p_itens: dela.map((client_id) => ({ client_id, para_user_id: para })) }));
        expect(dela.length).toBeGreaterThan(0);
        expect(await passa(id.closer)).toMatch(/não o pode receber/);
        expect(await erro(admin.rpc("equipa_saida_carteira", { p_user: id.gl2, p_itens: [] }))).toMatch(/sem ninguém escolhido/);
        // Aprovar não muda já os gestores: só no último dia.
        const r = await passa(id.gl);
        expect(r === undefined || /mais de 8/.test(r)).toBe(true);
        const depois = await admin.rpc("equipa_carga_clientes");
        expect(depois.data.filter((l) => l.gestores.includes(id.gl2)).map((l) => l.client_id)).toEqual(dela);
      } finally { await admin.rpc("equipa_saida_anular", { p_user: id.gl2 }); }
    });
    it("só a gestão vê candidatos, convites e cria fichas", async () => {
      for (const sb of [gl, closer, cliente, anonClient(env)]) {
        expect(await erro(sb.rpc("equipa_candidatos"))).toBeTruthy();
        expect(await erro(sb.rpc("equipa_convites"))).toBeTruthy();
        expect(await erro(sb.rpc("equipa_entrada_criar", { p_user: id.gl, p_funcao: "gl", p_entrada: hoje, p_contrato: "", p_experimental: null, p_nascimento: null }))).toBeTruthy();
      }
      expect(await erro(op.rpc("equipa_convites"))).toBeUndefined();
    });
    it("só o Fábio marca as datas em que está fora", async () => {
      for (const sb of [op, gl]) expect(await erro(sb.from("equipa_admin_ausencias").insert({ inicio: daqui, fim: daqui }))).toBeTruthy();
    });
  });
});
