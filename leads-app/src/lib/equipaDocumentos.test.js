import { describe, expect, it } from "vitest";
import { contagem, equipamentoRegistado, feriasNaSaida, passosEntrada, passosSaida, pastaDe, resumoPasta, sugerirSaida } from "./equipaDocumentos.js";

const hoje = "2027-01-12";
const doc = (id, tipo, x = {}) => ({ id, user_id: "a", tipo, titulo: tipo, path: `a/${id}`, created_at: "2027-01-01", ...x });
const empresa = (id, tipo, exige, x = {}) => doc(id, tipo, { user_id: null, exige, path: `empresa/${id}`, ...x });
const base = [doc("1", "contrato"), doc("2", "identificacao", { validade: "2031-03-01" }), doc("3", "iban"), doc("4", "aptidao", { validade: "2028-01-01" }),
  empresa("5", "gravacao", "assinar"), empresa("6", "ferias_faltas", "ler")];
const lidas = [{ documento_id: "5", user_id: "a" }, { documento_id: "6", user_id: "a" }];
const pasta = (docs, leituras = lidas) => pastaDe({ userId: "a", docs, leituras, hoje });
const estado = (p, tipo) => p.linhas.find((l) => l.tipo === tipo).estado;

describe("pasta de uma pessoa", () => {
  it("completa quando está tudo recebido, lido e assinado", () => {
    expect(resumoPasta(pasta(base), "gl")).toEqual({ cls: "ok", texto: "Completo" });
  });
  it("conta o que falta, incluindo o que está por ler e por assinar", () => {
    const p = pasta(base.filter((d) => d.tipo !== "iban"), []);
    expect([estado(p, "iban"), estado(p, "gravacao"), estado(p, "ferias_faltas")]).toEqual(["Em falta", "Por assinar", "Por ler"]);
    expect(resumoPasta(p, "gl").texto).toBe("3 em falta");
  });
  it("a leitura de um colega não conta como minha", () => {
    expect(estado(pasta(base, [{ documento_id: "5", user_id: "b" }]), "gravacao")).toBe("Por assinar");
  });
  it("avisa 60 dias antes de expirar, e o expirado conta como falta", () => {
    const com = (validade) => pasta(base.map((d) => (d.id === "2" ? { ...d, validade } : d)));
    expect(resumoPasta(com("2027-03-13"), "gl")).toEqual({ cls: "pin", texto: "1 a expirar" });
    expect(resumoPasta(com("2027-03-14"), "gl").cls).toBe("ok");
    expect(estado(com("2027-01-11"), "identificacao")).toBe("Expirado");
  });
  it("uma versão nova de um documento da empresa pede nova assinatura", () => {
    const docs = [...base.map((d) => (d.id === "5" ? { ...d, arquivado_em: "2027-01-10" } : d)), empresa("7", "gravacao", "assinar")];
    expect(estado(pasta(docs), "gravacao")).toBe("Por assinar");
  });
  it("sem ficheiro da empresa, a falta não é da pessoa; o administrador não tem faltas", () => {
    expect(resumoPasta(pasta(base.filter((d) => d.user_id), []), "gl").texto).toBe("Completo");
    expect(resumoPasta(pasta([]), "admin").texto).toBe("0 na pasta");
  });
});

it("conta quem leu, sem o administrador nem quem já saiu", () => {
  const p = (user_id, funcao = "gl", ativo = true) => ({ user_id, funcao, ativo });
  const r = contagem(base[4], [p("a"), p("b"), p("c", "admin"), p("d", "gl", false)], lidas);
  expect([r.feitas, r.total, r.faltam.map((x) => x.user_id)]).toEqual([1, 2, ["b"]]);
});

describe("passos", () => {
  const passo = (processo, chave, ordem, feito_em = null) => ({ processo, chave, ordem, feito_em });
  it("entrada: o Leads vê sozinho o convite, o exame, os documentos e o equipamento", () => {
    const passos = [passo("entrada", "equipamento", 5), passo("entrada", "contrato", 1, "x"), passo("entrada", "convite", 2), passo("entrada", "exame", 3), passo("entrada", "documentos", 4)];
    const eq = { portatil: "empresa", auscultadores: "entregues", cloudtalk: "ativo" };
    expect(passosEntrada({ passos, pasta: pasta(base), entrou: true, equipamento: eq }).map((p) => [p.chave, p.feito])).toEqual(
      [["contrato", true], ["convite", true], ["exame", true], ["documentos", true], ["equipamento", true]]);
    expect(passosEntrada({ passos, pasta: pasta([], []), entrou: false, equipamento: {} }).filter((p) => p.feito).map((p) => p.chave)).toEqual(["contrato"]);
    expect(equipamentoRegistado({ portatil: "empresa" })).toBe(false);
  });
  it("saída: os acessos só ficam feitos com o corte do Leads e a confirmação do resto", () => {
    const ver = (saida, feito, clientes = 1) => Object.fromEntries(passosSaida({ passos: [passo("saida", "acessos", 4, feito), passo("saida", "carteira", 2)], saida, clientes }).map((p) => [p.chave, p.feito]));
    expect(ver({}, "x").acessos).toBe(false);
    expect(ver({ acessos_cortados_em: "x" }, null).acessos).toBe(false);
    expect(ver({ acessos_cortados_em: "x" }, "x").acessos).toBe(true);
    expect([ver({}, null).carteira, ver({ carteira_aprovada_em: "x" }, null).carteira, ver({ carteira_passada_em: "x" }, null).carteira, ver({}, null, 0).carteira]).toEqual([false, false, true, true]);
  });
});

it("férias por gozar: conta as gozadas até ao último dia, sem pedidos por decidir nem as marcadas para depois", () => {
  const f = (inicio, fim, estado = "aprovado") => ({ user_id: "a", inicio, fim, estado });
  const ferias = [f("2027-02-01", "2027-02-05"), f("2027-03-01", "2027-03-05", "pedido"), f("2027-04-28", "2027-05-05"), f("2027-08-02", "2027-08-06")];
  // 5 dias em fevereiro e 28, 29 e 30 de abril.
  expect(feriasNaSaida({ user_id: "a", dias_ferias_ano: 22 }, ferias, "2027-04-30")).toEqual({ total: 22, livres: 14 });
});

it("saída: só passa clientes a GL que ficam e têm lugar, e salta os que já têm outro gestor", () => {
  const p = (user_id, funcao = "gl", ativo = true) => ({ user_id, funcao, ativo });
  const l = (client_id, ...gestores) => ({ client_id, gestores, novas: 22, chamadas: 22 });
  const cheio = Array.from({ length: 8 }, (_, i) => l(`cheio${i}`, "cheio"));
  const r = sugerirSaida({ sai: "a", pessoas: [p("a"), p("b"), p("cheio"), p("c", "closer"), p("d"), p("e", "gl", false)], saidas: [{ user_id: "a" }, { user_id: "d" }],
    linhas: [l("1", "a"), l("2", "a", "b"), l("3", "a"), ...cheio] });
  expect(r.clientes).toBe(2);
  expect(r.itens.map((i) => [i.client_id, i.para_user_id])).toEqual([["1", "b"], ["3", "b"]]);
});
