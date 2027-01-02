// Prova quem vê e quem decide o quê no módulo Equipa, com utilizadores reais no projeto de testes.
// Os dados fictícios vêm de equipa-dados.sql. Sem .env.test, os testes são saltados.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { loadEnv, USERS, anonClient, signIn, signInWithMfa } from "./helpers.js";

const env = loadEnv();
const suite = env ? describe : describe.skip;
const ID = (n) => `00000000-0000-4000-a000-0000000000${n}`;
const VERDE = ID(11), VERMELHO = ID(12), DA_OPERACOES = ID(13), FALTA = ID(21), REDIST = ID(31), DOCUMENTO = ID(41);

suite("Módulo Equipa", () => {
  let admin, gl, op, opSemMfa, gl2, closer, cliente, anon;
  const id = {};
  const criados = [];
  const linhas = async (q) => { const { data } = await q; return data ?? []; };
  const muda = async (sb, tabela, patch, x) => { const { data, error } = await sb.from(tabela).update(patch).eq("id", x).select(); return { n: data?.length ?? 0, erro: error?.message ?? "" }; };
  const estado = async (tabela, x) => (await admin.from(tabela).select("estado").eq("id", x).single()).data.estado;

  beforeAll(async () => {
    anon = anonClient(env);
    admin = await signInWithMfa(env, USERS.admin, "TOTP_ADMIN");
    gl = await signInWithMfa(env, USERS.gestor, "TOTP_GESTOR");
    op = await signInWithMfa(env, USERS.operacoes, "TOTP_OPERACOES");
    opSemMfa = await signIn(env, USERS.operacoes);
    gl2 = await signIn(env, USERS.gl2);
    closer = await signIn(env, USERS.closer);
    cliente = await signIn(env, USERS.aAdmin);
    for (const [k, sb] of Object.entries({ gl, op, gl2 })) id[k] = (await sb.auth.getUser()).data.user.id;
  });
  afterAll(async () => {
    if (!admin) return;
    await admin.from("equipa_ferias").update({ estado: "pedido" }).in("id", [VERDE, VERMELHO, DA_OPERACOES]);
    await admin.from("equipa_faltas").update({ estado: "por_decidir" }).eq("id", FALTA);
    if (criados.length) await admin.from("equipa_ferias").update({ estado: "cancelado" }).in("id", criados);
  });

  describe("um colaborador nunca vê os dados dos colegas", () => {
    it.each(["equipa_faltas", "equipa_documentos", "equipa_ponto_dias", "equipa_ponto_intervalos", "equipa_ponto_meses", "equipa_filhos", "equipa_ferias", "equipa_fichas"])("%s", async (t) => {
      // Há mesmo linhas de colegas para ver (o admin vê-as); o colaborador não recebe nenhuma.
      expect((await linhas(admin.from(t).select("user_id").neq("user_id", id.gl))).length).toBeGreaterThan(0);
      expect(await linhas(gl.from(t).select("user_id").neq("user_id", id.gl))).toEqual([]);
    });
    it("nem pelas funções da gestão", async () => {
      for (const [f, a] of [["equipa_pessoas_hoje", {}], ["equipa_dias_filhos", { p_ano: 2027 }], ["equipa_clientes", {}], ["equipa_criar_cliente", { p_nome: "X", p_cor: "#000", p_alias: "x" }]]) {
        expect((await gl.rpc(f, a)).error, f).toBeTruthy();
      }
    });
    it("o próprio vê os seus filhos e documentos", async () => {
      expect(await linhas(gl2.from("equipa_filhos").select("user_id"))).toEqual([{ user_id: id.gl2 }]);
      expect(await linhas(gl2.from("equipa_documentos").select("id").eq("id", DOCUMENTO))).toHaveLength(1);
    });
    it("não aprova as suas férias nem muda a sua ficha", async () => {
      expect((await muda(gl, "equipa_ferias", { estado: "aprovado" }, VERMELHO)).n).toBe(0);
      const { data } = await gl.from("equipa_fichas").update({ nivel: "operacoes" }).eq("user_id", id.gl).select();
      expect(data ?? []).toEqual([]);
    });
    it("não escolhe a cor do seu pedido", async () => {
      const { data, error } = await gl.from("equipa_ferias").insert({ user_id: id.gl, inicio: "2027-11-02", fim: "2027-11-02", dias_uteis: 1, semaforo: "verde" }).select().single();
      expect(error).toBeNull();
      criados.push(data.id);
      expect(data).toMatchObject({ semaforo: "vermelho", estado: "pedido" });
    });
  });

  describe("nível Operações", () => {
    it("nunca vê filhos: só recebe o dia extra, sem nome", async () => {
      expect(await linhas(op.from("equipa_filhos").select("*"))).toEqual([]);
      const { data } = await op.rpc("equipa_dias_filhos", { p_ano: 2027 });
      expect(data).toEqual([{ user_id: id.gl2, dia: "2027-02-12" }]);
    });
    it("nunca aprova uma exceção", async () => {
      expect((await muda(op, "equipa_ferias", { estado: "aprovado" }, VERMELHO)).erro).toMatch(/vermelho/);
      expect((await muda(op, "equipa_ferias", { semaforo: "verde" }, VERMELHO)).erro).toMatch(/cor/);
      await op.from("equipa_ferias").update({ estado: "excecao_pendente" }).eq("id", VERMELHO);
      expect((await muda(op, "equipa_ferias", { estado: "aprovado" }, VERMELHO)).erro).toMatch(/Fábio/);
      expect(await estado("equipa_ferias", VERMELHO)).toBe("excecao_pendente");
    });
    it("nunca aprova as suas próprias férias", async () => {
      expect((await muda(op, "equipa_ferias", { estado: "aprovado" }, DA_OPERACOES)).erro).toMatch(/próprias/);
      expect(await estado("equipa_ferias", DA_OPERACOES)).toBe("pedido");
    });
    it("nunca cria nem aprova redistribuições", async () => {
      expect((await muda(op, "equipa_redistribuicoes", { estado: "aprovada" }, REDIST)).n).toBe(0);
      expect(await estado("equipa_redistribuicoes", REDIST)).toBe("sugerida");
      expect((await op.from("equipa_redistribuicoes").insert({ origem: "ferias", ausente_id: id.gl2, inicio: "2027-08-09", fim: "2027-08-20", estado: "aprovada" })).error).toBeTruthy();
    });
    it("não muda a sua ficha, nem o nível de ninguém", async () => {
      expect((await op.from("equipa_fichas").update({ dias_ferias_ano: 40 }).eq("user_id", id.op)).error?.message).toMatch(/própria ficha/);
      expect((await op.from("equipa_fichas").update({ nivel: "operacoes" }).eq("user_id", id.gl2)).error?.message).toMatch(/nível/);
    });
    it("não decide o seu próprio ponto nem as suas faltas", async () => {
      expect((await op.from("equipa_ponto_dias").update({ estado_extra: "aceite" }).eq("user_id", id.op)).error?.message).toMatch(/próprio ponto/);
      expect((await op.from("equipa_faltas").insert({ user_id: id.op, dia: "2027-03-01", motivo: "x", estado: "justificada" })).error?.message).toMatch(/próprias faltas/);
    });
    it("aprova um pedido verde e decide faltas, e fica registado quem decidiu", async () => {
      expect((await muda(op, "equipa_ferias", { estado: "aprovado" }, VERDE)).n).toBe(1);
      const { data } = await admin.from("equipa_ferias").select("estado,decidido_por").eq("id", VERDE).single();
      expect(data).toEqual({ estado: "aprovado", decidido_por: id.op });
      expect((await muda(op, "equipa_faltas", { estado: "justificada" }, FALTA)).n).toBe(1);
    });
    it("não vê leads, histórico, conversas, matches nem o registo de atividade", async () => {
      for (const t of ["leads", "lead_events", "lead_tasks", "client_messages", "cloudtalk_events", "audit_log"]) {
        expect((await linhas(admin.from(t).select("*").limit(1))).length, `${t} tem dados`).toBeGreaterThan(0);
        expect(await linhas(op.from(t).select("*").limit(1)), t).toEqual([]);
      }
      for (const [f, a] of [["leads_today", { p_client: null, p_q: null }], ["leads_fila", {}], ["leads_pipeline_board", { p_client: null, p_label: null, p_q: null, p_mine: false, p_sort: "created_at", p_dir: 1, p_limit: 5, p_kpis: false }]]) {
        const { data } = await op.rpc(f, a);
        const vazio = !data || (Array.isArray(data) ? data.length === 0 : !Object.values(data.cols ?? {}).flat().length);
        expect(vazio, f).toBe(true);
      }
    });
    it("sem os dois passos não gere nada", async () => {
      expect((await opSemMfa.rpc("equipa_meu_acesso")).data).toMatchObject({ nivel: "operacoes", gere: false, por_aprovar: 0 });
      expect((await opSemMfa.rpc("equipa_pessoas_hoje")).error).toBeTruthy();
      expect(await linhas(opSemMfa.from("equipa_faltas").select("id"))).toEqual([]);
    });
    it("vê a equipa e os clientes, e a entrada fica registada com o botão Iniciar o dia", async () => {
      // Se o dia já estiver iniciado, o botão responde com um aviso e a entrada mantém-se.
      await op.rpc("equipa_picar", { p_acao: "entrar" });
      const { data } = await op.rpc("equipa_pessoas_hoje");
      expect(data.length).toBeGreaterThanOrEqual(4);
      expect(data.find((p) => p.user_id === id.op).desde).toBeTruthy();
      expect((await op.rpc("equipa_clientes")).data.length).toBeGreaterThan(0);
    });
    it("cria clientes, mas não repete nomes, não atribui gestores e não desativa", async () => {
      const { data: cs } = await op.rpc("equipa_clientes");
      const a = cs.find((c) => c.name === "Cliente Teste A");
      expect((await op.rpc("equipa_criar_cliente", { p_nome: "cliente teste a", p_cor: "#3B6FE0", p_alias: "repetido-teste" })).error.message).toMatch(/Já existe/);
      expect((await op.rpc("leads_set_managers", { p_client_id: a.id, p_manager_ids: [] })).error).toBeTruthy();
      expect((await op.rpc("leads_deactivate_client", { p_client_id: a.id })).error).toBeTruthy();
    });
  });

  describe("convites pelo nível Operações", () => {
    const convida = async (sb, extra) => {
      const { data: s } = await sb.auth.getSession();
      const res = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/leads-users`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: env.VITE_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${s.session.access_token}` },
        body: JSON.stringify({ action: "invite", name: "Pessoa Teste", email: USERS.aUser, redirect_to: "http://localhost:5173/leads/", ...extra }),
      });
      return { status: res.status, erro: (await res.json()).error };
    };
    it("pode convidar para um cliente, mas nunca para a equipa OPERA, e só com os dois passos", async () => {
      const a = (await op.rpc("equipa_clientes")).data.find((c) => c.name === "Cliente Teste A").id;
      // Email que já tem acesso: passa a permissão e pára antes de enviar qualquer convite.
      expect((await convida(op, { role: "cliente", client_id: a })).erro).toMatch(/já tem acesso/);
      expect((await convida(op, { role: "gestor" })).status).toBe(403);
      expect((await convida(op, { role: "admin" })).status).toBe(403);
      expect((await convida(opSemMfa, { role: "cliente", client_id: a })).status).toBe(403);
      expect((await convida(closer, { role: "cliente", client_id: a })).status).toBe(403);
    });
    it("não dá acesso às leads a si própria nem a colegas", async () => {
      const a = (await op.rpc("equipa_clientes")).data.find((c) => c.name === "Cliente Teste A").id;
      for (const email of [USERS.operacoes, USERS.closer]) expect((await convida(op, { role: "cliente_admin", client_id: a, email })).erro).toMatch(/equipa OPERA/);
    });
  });

  it("o admin abre a exceção e vê os pedidos de todos", async () => {
    expect((await muda(admin, "equipa_ferias", { estado: "aprovado" }, VERMELHO)).n).toBe(1);
    expect((await admin.rpc("equipa_meu_acesso")).data).toMatchObject({ admin: true, gere: true });
  });
  it("um cliente, ou quem não tem login, não vê nada da equipa", async () => {
    expect((await cliente.rpc("equipa_meu_acesso")).data).toBeNull();
    for (const sb of [cliente, anon]) {
      for (const t of ["equipa_fichas", "equipa_ferias", "equipa_faltas", "equipa_atividades", "equipa_config"]) expect(await linhas(sb.from(t).select("*")), t).toEqual([]);
    }
  });
});
