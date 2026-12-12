import { describe, expect, it } from "vitest";
import { curva2027, META_2027, reunioesSemana } from "./dashboard.js";

describe("curva2027", () => {
  it("antes de 2027 mostra a meta de janeiro e nada acumulado", () => {
    const c = curva2027(new Date(2026, 11, 12));
    expect(c).toMatchObject({ antes: true, mrr: 17400, faturacao: 0, libertado: 0 });
  });
  it("a meio do ano soma os meses fechados e a parte passada do mês", () => {
    const c = curva2027(new Date(2027, 2, 31));
    expect(c.mrr).toBe(26600);
    expect(c.faturacao).toBe(17400 + 22000 + 26600);
    expect(c.libertado).toBe(27700);
  });
  it("no fim do ano chega às metas", () => {
    const c = curva2027(new Date(2027, 11, 31));
    expect(c.faturacao).toBeGreaterThanOrEqual(META_2027.faturacao);
    expect(c.libertado).toBe(META_2027.libertado);
  });
});

describe("reunioesSemana", () => {
  it("pede 5 por semana em janeiro e 9 no fim do ano", () => {
    expect(reunioesSemana(0)).toBe(5);
    expect(reunioesSemana(11)).toBe(9);
  });
});
