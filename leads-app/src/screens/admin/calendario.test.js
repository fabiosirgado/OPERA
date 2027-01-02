import { describe, expect, it } from "vitest";
import { dataDoCusto, movimentosDoMes, saldoPrevisto, ultimoDiaUtil } from "./calendario.js";

const salario = { descricao: "GL", tipo: "mensal", valor_mensal: 1500, inicio: "2027-01-05", fim: null, dia_pagamento: 0 };
const debito = { descricao: "CloudTalk", tipo: "mensal", valor_mensal: 173, inicio: "2026-12-02", fim: null, dia_pagamento: null };
const improove = { descricao: "Improove", tipo: "mensal", valor_mensal: 1000, inicio: "2026-12-17", fim: "2027-02-17", dia_pagamento: null };
const pontual = { descricao: "REF", tipo: "pontual", valor_mensal: 300, inicio: "2026-12-30", fim: "2026-12-30", dia_pagamento: null };

describe("dia de pagamento dos custos", () => {
  it("o último dia útil salta o fim de semana", () => {
    expect(ultimoDiaUtil(2027, 1)).toBe(29); // 31 jan 2027 é domingo
    expect(ultimoDiaUtil(2026, 12)).toBe(31);
  });
  it("salários no último dia útil, débitos diretos no dia em que começaram", () => {
    expect(dataDoCusto(salario, 2027, 1)).toBe("2027-01-29");
    expect(dataDoCusto(debito, 2027, 2)).toBe("2027-02-02");
    expect(dataDoCusto({ ...debito, dia_pagamento: 31 }, 2027, 2)).toBe("2027-02-28");
  });
});

describe("movimentosDoMes", () => {
  const pagamentos = [
    { numero: 1, valor: 1000, data_prevista: "2027-01-03", estado: "pendente", cliente: "A" },
    { numero: 2, valor: 600, data_prevista: "2026-12-20", data_pagamento: "2027-01-04", estado: "pago", cliente: "B" },
    { numero: 3, valor: 900, data_prevista: "2027-01-10", estado: "cancelado", cliente: "C" },
  ];
  it("junta prestações e custos do mês e ignora o que está cancelado ou fora do prazo do custo", () => {
    const m = movimentosDoMes(2027, 1, { pagamentos, custos: [salario, debito, improove, pontual] }, "2027-01-04");
    expect(m.map((x) => [x.data, x.tipo, x.valor, x.estado])).toEqual([
      ["2027-01-02", "pagar", 173, "passado"],
      ["2027-01-03", "receber", 1000, "atrasado"],
      ["2027-01-04", "receber", 600, "recebido"],
      ["2027-01-17", "pagar", 1000, "previsto"],
      ["2027-01-29", "pagar", 1306.45, "previsto"],
    ]);
    expect(movimentosDoMes(2027, 3, { custos: [improove] })).toEqual([]);
    expect(movimentosDoMes(2026, 12, { custos: [salario, pontual] }, "2026-12-31").map((x) => x.nome)).toEqual(["REF"]);
  });
});

describe("saldoPrevisto", () => {
  it("parte do saldo registado e soma o que entra e sai depois dele", () => {
    const dados = {
      saldo: { data: "2026-12-30", valor: 10000 },
      pagamentos: [
        { numero: 1, valor: 1000, data_prevista: "2026-12-20", estado: "pendente" }, // em atraso: conta hoje
        { numero: 2, valor: 2000, data_prevista: "2027-01-15", estado: "pendente" },
        { numero: 3, valor: 500, data_prevista: "2026-12-28", data_pagamento: "2026-12-29", estado: "pago" }, // já está no saldo
      ],
      custos: [salario, debito, pontual],
    };
    const dez = saldoPrevisto(2026, 12, dados, "2026-12-31");
    expect(dez.dias).toEqual([{ data: "2026-12-31", saldo: 11000 }]);
    const jan = saldoPrevisto(2027, 1, dados, "2026-12-31");
    expect(jan.dias[0]).toEqual({ data: "2027-01-01", saldo: 11000 });
    expect(jan.minimo).toEqual({ data: "2027-01-02", saldo: 10827 });
    expect(jan.fim).toBe(11000 - 173 + 2000 - 1306.45);
    expect(saldoPrevisto(2026, 11, dados, "2026-12-31")).toBeNull();
  });
});

describe("comissões", () => {
  const comissoes = [{ nome: "Ana", fim: "2026-12-25", fechado: true, valor: 555 }, { nome: "Ana", fim: "2027-01-25", fechado: false, valor: 300 }, { nome: "Ana", fim: "2027-02-25", fechado: false, valor: 0 }];
  it("saem com o salário do mês em que o período fecha", () => {
    expect(movimentosDoMes(2027, 1, { comissoes }, "2026-12-31").map((x) => [x.data, x.tipo, x.valor, x.nome])).toEqual([["2027-01-29", "pagar", 300, "Comissões: Ana"]]);
    expect(movimentosDoMes(2027, 2, { comissoes })).toEqual([]);
  });
  it("entram no saldo previsto só depois do saldo registado", () => {
    const dados = { saldo: { data: "2026-12-31", valor: 1000 }, pagamentos: [], custos: [], comissoes };
    expect(saldoPrevisto(2027, 1, dados, "2026-12-31").fim).toBe(700);
  });
});

describe("salário no mês de entrada", () => {
  it("conta só os dias desde a entrada e o mês inteiro a partir do seguinte", () => {
    const joana = { descricao: "GL: Joana", tipo: "mensal", valor_mensal: 1500, inicio: "2027-01-11", fim: null, dia_pagamento: 0 };
    expect(movimentosDoMes(2027, 1, { custos: [joana] })[0].valor).toBe(1016.13);
    expect(movimentosDoMes(2027, 2, { custos: [joana] })[0].valor).toBe(1500);
    expect(movimentosDoMes(2027, 1, { custos: [{ ...joana, inicio: "2027-01-01" }] })[0].valor).toBe(1500);
    expect(movimentosDoMes(2027, 1, { custos: [{ ...joana, dia_pagamento: null }] })[0].valor).toBe(1500);
  });
});
