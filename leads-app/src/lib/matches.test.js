import { describe, expect, it } from "vitest";
import { euros, faltam, linhasDeImoveis, numero, estadoMatch, porCasa, precoFrase, precoTexto, tituloDe, valorCurto } from "./matches.js";

describe("matches", () => {
  it("lê preços escritos de várias formas", () => {
    expect(numero("299.500,00 €")).toBe(299500);
    expect(numero("299 500")).toBe(299500);
    expect(numero("1.250.000")).toBe(1250000);
    expect(numero(240000)).toBe(240000);
    expect(numero("sob consulta")).toBeNull();
  });
  it("transforma linhas do Excel em imóveis", () => {
    const [a, ...resto] = linhasDeImoveis([
      { Referência: "AB12", Freguesia: "Ramada", Concelho: "Odivelas", Tipologia: "T3", Tipo: "Apartamento", "Preço (€)": "299.500 €", Link: "https://exemplo.pt/1", Extras: "Garagem; Elevador" },
      { Referência: "", Freguesia: "", Tipologia: "" },
    ]);
    expect(resto).toHaveLength(0);
    expect(a).toMatchObject({ titulo: "AB12", zonas_texto: "Ramada, Odivelas", quartos_min: 3, tipo: "apartamento", preco: 299500, ligacao: "https://exemplo.pt/1", extras: ["garagem", "elevador"], negocio: "venda" });
  });
  it("só aceita ligações http", () => {
    expect(linhasDeImoveis([{ Zona: "Loures", Link: "javascript:alert(1)" }])[0].ligacao).toBeNull();
  });
  it("mostra o prazo e o valor", () => {
    expect(faltam(new Date(5 * 3600e3 + 10).toISOString(), 0)).toBe("5 horas");
    expect(precoTexto({ lado: "procura", preco: 300000 })).toBe(`até ${euros(300000)}`);
    expect(precoTexto({ lado: "oferta", preco: null })).toBe("Valor por confirmar");
  });
  it("junta os compradores da mesma casa sem perder nenhum", () => {
    const m = (id, casa) => ({ id, casa, oferta: { nome: casa } });
    const r = porCasa([m(1, "a"), m(2, "b"), m(3, "a"), ...[4, 5, 6, 7, 8].map((n) => m(n, "a"))]);
    expect(r.map((c) => [c.id, c.matches.length])).toEqual([["a", 7], ["b", 1]]);
  });
  it("escreve títulos e valores curtos", () => {
    const n = (s) => s.replace(/\u00a0/g, " ");
    expect(n(valorCurto(295000))).toBe("295 mil €");
    expect(n(valorCurto(1100000))).toBe("1,1 milhões €");
    expect(valorCurto(299500)).toBe(euros(299500));
    expect(n(precoFrase({ lado: "oferta", preco: 295000 }))).toBe("Cerca de 295 mil €");
    expect(n(precoFrase({ lado: "oferta", nome: "Helena", preco: 295000 }))).toBe("Pede 295 mil €");
    expect(precoFrase({ lado: "procura", preco: null })).toBe("Valor por confirmar");
    expect(tituloDe({ lado: "oferta", tipo: "moradia", tipologia: "T3", zona: "Alenquer" })).toBe("Moradia T3 em Alenquer");
    expect(tituloDe({ lado: "procura", tipo: "apartamento", tipologia: "T2", zona: "Ramada, Odivelas · Loures · Sintra" })).toBe("Procura T2 em Ramada e mais 2 zonas");
    expect(tituloDe({ lado: "oferta", tipo: null, tipologia: null, zona: "" })).toBe("Casa");
  });
  it("diz em que ponto está um match aceite", () => {
    const agora = Date.now(), antes = new Date(agora - 9 * 864e5).toISOString();
    expect(estadoMatch({ aceite_em: antes }, agora)[0]).toBe("Parado");
    expect(estadoMatch({ aceite_em: antes, contacto_em: antes }, agora)[0]).toBe("Em conversa");
    expect(estadoMatch({ aceite_em: antes, visita_marcada_em: antes }, agora)[0]).toBe("Visita marcada");
    expect(estadoMatch({ negocio: true, visita: true }, agora)[0]).toBe("Negócio fechado");
  });
});
