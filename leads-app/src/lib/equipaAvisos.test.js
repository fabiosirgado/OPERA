import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { avisosDoDia, emailCliente, proximoDiaUtil, quemDecide, renderAviso } from "./equipaAvisos.js";

const P = (user_id, nome, funcao, nivel = "colaborador", ativo = true) => ({ user_id, nome, funcao, nivel, ativo, email: `${user_id}@example.com` });
const pessoas = [P("fabio", "Filipe Admin", "admin"), P("op", "Olga Operações", "operacoes", "operacoes"), P("gl1", "Gil Gestor", "gl"), P("gl2", "Guida Leads", "gl"), P("cl", "Clara Closer", "closer")];
const base = { pessoas, ferias: [], redistribuicoes: [], clientes: [{ client_id: "c1", emails: ["cliente@example.com"] }, { client_id: "c2", emails: [] }], docs: [], horas: [], ponto: [], confirmados: [], saidas: [] };
const em = (dia, hora, x = {}) => avisosDoDia({ ...base, ...x, agora: `${dia}T${hora}:00Z` }); // inverno: UTC = Lisboa
const RED = { id: "r1", origem: "ferias", estado: "sugerida", ausente_id: "gl1", inicio: "2027-01-18", fim: "2027-01-22", itens: [{ client_id: "c1", para_user_id: "gl2" }, { client_id: "c2", para_user_id: "gl2" }] };

describe("quando saem os avisos", () => {
  const x = { redistribuicoes: [RED] };
  it("só em dias úteis, das 9h às 20h de Lisboa", () => {
    expect(em("2027-01-12", "08:59", x)).toEqual([]);
    expect(em("2027-01-12", "09:00", x)).toHaveLength(1);
    expect(em("2027-01-12", "20:00", x)).toEqual([]);
    expect(em("2027-01-16", "10:00", x)).toEqual([]);
    // Verão: 8h UTC já são 9h em Lisboa.
    expect(avisosDoDia({ ...base, agora: "2027-07-06T08:00:00Z", redistribuicoes: [{ ...RED, inicio: "2027-07-12", fim: "2027-07-16" }] })).toHaveLength(1);
  });
  it("o dia útil seguinte salta fins de semana, feriados e dias de empresa fechada", () => {
    expect(proximoDiaUtil("2026-12-30")).toBe("2027-01-04");
    expect(proximoDiaUtil("2027-01-15")).toBe("2027-01-18");
  });
});

describe("férias e clientes", () => {
  it("redistribuição por aprovar: Fábio e Operações a 7 dias, não antes", () => {
    expect(em("2027-01-07", "10:00", { redistribuicoes: [RED] })).toEqual([]);
    const [a] = em("2027-01-11", "10:00", { redistribuicoes: [RED] });
    expect(a.para).toEqual(["fabio", "op"]);
    expect(a.corpo).toBe("Faltam 7 dias para as férias de Gil e a redistribuição dos clientes ainda não está aprovada.");
  });
  it("se os 7 dias calham ao fim de semana, avisa na sexta", () => {
    expect(em("2027-01-08", "10:00", { redistribuicoes: [{ ...RED, inicio: "2027-01-16" }] })).toHaveLength(1);
  });
  it("o cliente só recebe depois de aprovada, uma semana antes, e só quem tem email", () => {
    const ok = { redistribuicoes: [{ ...RED, estado: "aprovada" }] };
    expect(em("2027-01-07", "10:00", ok)).toEqual([]);
    const r = em("2027-01-11", "10:00", ok);
    expect(r).toHaveLength(1);
    expect(r[0].cliente).toEqual({ client_id: "c1", emails: ["cliente@example.com"], responder: "gl2@example.com" });
    expect(r[0].para).toBeUndefined();
    expect(em("2027-01-11", "10:00", { redistribuicoes: [{ ...RED, estado: "cancelada" }] })).toEqual([]);
    expect(em("2027-01-11", "10:00", { redistribuicoes: [{ ...RED, estado: "aprovada", origem: "falta" }] })).toEqual([]);
  });
  it("texto do cliente: nome de quem acompanha, sem dizer que são férias", () => {
    const t = emailCliente({ inicio: "2027-01-18", fim: "2027-01-22", ausente: "Gil Gestor", para: "Guida Leads" });
    expect(t.titulo).toBe("Quem acompanha as suas leads de 18 a 22 de janeiro");
    expect(t.corpo).toContain("Entre 18 e 22 de janeiro, Gil Gestor vai estar fora. Nesses dias, quem acompanha as suas leads é Guida Leads");
    expect(t.corpo).toContain("A partir de 25 de janeiro, Gil Gestor volta");
    expect(t.corpo + t.titulo).not.toMatch(/férias|falta|[-–—]/);
    expect(emailCliente({ inicio: "2027-01-19", fim: "2027-01-19", ausente: "A", para: "B" }).titulo).toBe("Quem acompanha as suas leads a 19 de janeiro");
  });
  it("nota de passagem na véspera (sexta, se as férias começam na segunda)", () => {
    const ok = { redistribuicoes: [{ ...RED, estado: "aprovada" }], clientes: [] };
    expect(em("2027-01-14", "10:00", ok)).toEqual([]);
    const [a] = em("2027-01-15", "10:00", ok);
    expect(a.para).toEqual(["gl1"]);
    expect(a.corpo).toContain("a Guida.");
    expect(em("2027-01-18", "10:00", ok)).toEqual([]);
  });
});

describe("prazos", () => {
  const doc = (validade, extra) => ({ docs: [{ id: "d", user_id: "gl2", titulo: "Documento de identificação", validade, ...extra }] });
  it("documentos a expirar e expirados: Operações", () => {
    expect(em("2027-01-12", "10:00", doc("2027-03-14"))).toEqual([]);
    expect(em("2027-01-12", "10:00", doc("2027-03-13"))[0]).toMatchObject({ para: ["op"], chave: "documento:d:a_expirar" });
    expect(em("2027-01-12", "10:00", doc("2027-01-11"))[0].chave).toBe("documento:d:expirado");
    expect(em("2027-01-12", "10:00", doc("2027-01-11", { arquivado_em: "x" }))).toEqual([]);
  });
  it("horas a mais: Operações aos 2 dias, Fábio aos 5; as da própria pessoa de Operações vão sempre para o Fábio", () => {
    const h = (user_id, desde) => ({ horas: [{ user_id, dia: "2027-01-05", desde }] });
    expect(em("2027-01-12", "10:00", h("gl2", "2027-01-11"))).toEqual([]);
    expect(em("2027-01-12", "10:00", h("gl2", "2027-01-10"))[0].para).toEqual(["op"]);
    expect(em("2027-01-12", "10:00", h("gl2", "2027-01-07"))[0]).toMatchObject({ para: ["fabio"], chave: "horas:gl2:2027-01-05:5dias" });
    expect(em("2027-01-12", "10:00", h("op", "2027-01-10"))[0].para).toEqual(["fabio"]);
  });
  it("três atrasos no mês: Fábio, e hoje só conta depois das 19h", () => {
    const ponto = ["2027-01-05", "2027-01-07", "2027-01-12"].map((dia) => ({ user_id: "gl2", dia, atraso: true }));
    const confirmados = pessoas.map((p) => p.user_id);
    expect(em("2027-01-12", "10:00", { ponto, confirmados })).toEqual([]);
    expect(em("2027-01-12", "19:00", { ponto, confirmados })[0]).toMatchObject({ para: ["fabio"], chave: "atrasos:gl2:2027-01" });
    expect(em("2027-02-02", "19:00", { ponto, confirmados })).toEqual([]);
  });
  it("confirmar o mês: só quem tem ponto e ainda não confirmou", () => {
    const ponto = [{ user_id: "gl1", dia: "2027-01-05" }, { user_id: "gl2", dia: "2027-01-05" }];
    expect(em("2027-02-01", "10:00", { ponto, confirmados: ["gl1"] })[0]).toMatchObject({ para: ["gl2"], chave: "mes:2027-01" });
  });
  it("saída: passos por fazer no último dia e três dias depois; clientes por aprovar ao Fábio", () => {
    const passos = [{ chave: "clientes", passo: "Clientes avisados com o novo nome" }, { chave: "devolvido", passo: "Equipamento devolvido", feito_em: "x" }, { chave: "acessos", passo: "Acessos cortados" }];
    const s = (extra) => ({ saidas: [{ id: "s", user_id: "gl2", ultimo_dia: "2027-01-14", passos, clientes: 2, carteira_aprovada_em: "x", ...extra }] });
    expect(em("2027-01-13", "10:00", s())).toEqual([]);
    expect(em("2027-01-14", "10:00", s())[0]).toMatchObject({ para: ["op"], corpo: "Por fazer: clientes avisados com o novo nome." });
    expect(em("2027-01-18", "10:00", s())[0].corpo).toBe("Guida saiu a 14 jan e ainda faltam 2 passos.");
    expect(em("2027-01-11", "10:00", s({ carteira_aprovada_em: null }))[0]).toMatchObject({ para: ["fabio"], chave: "saida:s:carteira" });
  });
  it("com Operações de férias, os seus avisos vão para o Fábio", () => {
    expect(quemDecide(pessoas, [{ user_id: "op", inicio: "2027-01-11", fim: "2027-01-15" }], "2027-01-12").operacoes).toEqual(["fabio"]);
  });
});

it("o email escapa o texto e o do cliente não tem botão nem link", () => {
  expect(renderAviso({ titulo: "<b>", corpo: "a & b", url: "https://x/?equipa=ferias" }).html).toMatch(/&lt;b&gt;[\s\S]*a &amp; b[\s\S]*Abrir no Leads/);
  const c = renderAviso({ titulo: "T", corpo: "C", url: "https://x", cliente: true });
  expect(c.html + c.text).not.toContain("https://x");
});

it("o servidor usa cópias exatas destas regras", () => {
  for (const f of ["equipa.js", "equipaPonto.js", "equipaTextos.js", "equipaDocumentos.js", "equipaAvisos.js"]) {
    expect(readFileSync(new URL(`../../../supabase/functions/equipa-avisos/${f}`, import.meta.url), "utf8"), f).toBe(readFileSync(new URL(`./${f}`, import.meta.url), "utf8"));
  }
});
