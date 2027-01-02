import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { avaliarFerias, avaliarPedido, contaDiasUteis, contaDoDia, diaUtil, diasExtra, distribuir, feriados, pesoCliente, saldoFerias, semanasLivres, somaDiasUteis, sugerirRedistribuicao } from "./equipa.js";

const h = (hh, mm = 0) => Date.UTC(2027, 0, 12, hh, mm);
const pessoas = [
  { user_id: "andre", funcao: "gl", dias_ferias_ano: 22 },
  { user_id: "barbara", funcao: "gl", dias_ferias_ano: 22 },
  { user_id: "ana", funcao: "closer", dias_ferias_ano: 22 },
  { user_id: "monica", funcao: "operacoes", dias_ferias_ano: 22 },
];
const aprovado = (user_id, inicio, fim) => ({ id: `${user_id}-${inicio}`, user_id, inicio, fim, estado: "aprovado" });

describe("Dias úteis e feriados", () => {
  it("conhece os feriados móveis de 2027", () => {
    const f = feriados(2027);
    expect(f.has("2027-03-26")).toBe(true); // Sexta-feira Santa
    expect(f.has("2027-05-27")).toBe(true); // Corpo de Deus
    expect(f.has("2027-12-25")).toBe(true);
  });

  it("duas semanas de agosto são 10 dias úteis", () => {
    expect(contaDiasUteis("2027-08-09", "2027-08-20")).toBe(10);
  });

  it("24 e 31 de dezembro não gastam saldo", () => {
    expect(diaUtil("2027-12-24")).toBe(false);
    expect(diaUtil("2027-12-31")).toBe(false);
    expect(contaDiasUteis("2027-12-20", "2027-12-31")).toBe(8);
  });

  it("soma dias úteis saltando o fim de semana", () => {
    expect(somaDiasUteis("2027-01-08", 1)).toBe("2027-01-11");
    expect(somaDiasUteis("2027-01-11", -1)).toBe("2027-01-08");
  });
});

describe("Dias extra e saldo", () => {
  it("aniversário ao fim de semana não dá dia extra", () => {
    // 13 de março de 2027 é sábado; 15 de março é segunda.
    expect(diasExtra({ data_nascimento: "1990-03-13" }, [], 2027)).toEqual([]);
    expect(diasExtra({ data_nascimento: "1990-03-15" }, [], 2027)).toEqual([{ dia: "2027-03-15", motivo: "Aniversário" }]);
  });

  it("só os filhos menores dão dia extra", () => {
    const filhos = [{ primeiro_nome: "Rita", data_nascimento: "2018-06-03" }, { primeiro_nome: "Tomás", data_nascimento: "2008-06-04" }];
    expect(diasExtra({}, filhos, 2027)).toEqual([{ dia: "2027-06-03", motivo: "Aniversário de Rita" }]);
  });

  it("o saldo desconta os dias úteis aprovados e pedidos", () => {
    const ferias = [aprovado("andre", "2027-08-09", "2027-08-20"), { ...aprovado("andre", "2027-10-04", "2027-10-04"), estado: "recusado" }];
    expect(saldoFerias(pessoas[0], ferias, 2027)).toEqual({ total: 22, gastos: 10, livres: 12 });
  });
});

describe("Semáforo das férias", () => {
  const base = { pessoas, ferias: [], hoje: "2027-01-12" };

  it("um Gestor de Leads sozinho fica verde", () => {
    const r = avaliarFerias({ ...base, pedido: { user_id: "barbara", inicio: "2027-08-09", fim: "2027-08-20" } });
    expect(r).toEqual({ semaforo: "verde", motivos: [], dias_uteis: 10 });
  });

  it("dois Gestores de Leads ao mesmo tempo fica vermelho", () => {
    const r = avaliarFerias({ ...base, ferias: [aprovado("barbara", "2027-08-09", "2027-08-20")], pedido: { user_id: "andre", inicio: "2027-08-16", fim: "2027-08-20" } });
    expect(r.semaforo).toBe("vermelho");
    expect(r.motivos).toContain("Coincide com as férias de outro Gestor de Leads.");
  });

  it("mais de 10 dias úteis seguidos ou no verão fica vermelho", () => {
    const r = avaliarFerias({ ...base, pedido: { user_id: "andre", inicio: "2027-08-02", fim: "2027-08-20" } });
    expect(r.motivos).toContain("Mais de 10 dias úteis seguidos.");
    expect(r.motivos).toContain("Mais de 10 dias úteis entre julho e setembro.");
  });

  it("um dia solto à segunda-feira fica vermelho para um Gestor de Leads", () => {
    const r = avaliarFerias({ ...base, pedido: { user_id: "andre", inicio: "2027-03-01", fim: "2027-03-01" } });
    expect(r.motivos).toEqual(["Dias soltos não podem calhar à segunda-feira."]);
  });

  it("pedido em cima da hora fica vermelho", () => {
    const semana = avaliarFerias({ ...base, pedido: { user_id: "andre", inicio: "2027-02-01", fim: "2027-02-05" } });
    expect(semana.motivos).toEqual(["Pedido com menos de 30 dias de antecedência."]);
    const solto = avaliarFerias({ ...base, pedido: { user_id: "andre", inicio: "2027-01-14", fim: "2027-01-14" } });
    expect(solto.motivos).toEqual(["Pedido com menos de 5 dias úteis de antecedência."]);
  });

  it("a Closer e a Assistente de Operações nunca ao mesmo tempo", () => {
    const r = avaliarFerias({ ...base, ferias: [aprovado("monica", "2027-08-16", "2027-08-27")], pedido: { user_id: "ana", inicio: "2027-08-23", fim: "2027-08-27" } });
    expect(r.motivos).toEqual(["Coincide com as férias da Assistente de Operações."]);
  });

  it("a Assistente de Operações não tira férias no fecho do mês nem com o Fábio fora", () => {
    const fecho = avaliarFerias({ ...base, pedido: { user_id: "monica", inicio: "2027-08-30", fim: "2027-09-03" } });
    expect(fecho.motivos).toEqual(["Apanha os primeiros 5 dias úteis do mês."]);
    const fora = avaliarFerias({ ...base, ausenciasAdmin: [{ inicio: "2027-08-02", fim: "2027-08-13" }], pedido: { user_id: "monica", inicio: "2027-08-09", fim: "2027-08-13" } });
    expect(fora.motivos).toEqual(["O Fábio está fora nessas datas."]);
  });

  it("um Gestor de Leads pode coincidir com a Closer", () => {
    const r = avaliarFerias({ ...base, ferias: [aprovado("ana", "2027-08-09", "2027-08-13")], pedido: { user_id: "andre", inicio: "2027-08-09", fim: "2027-08-13" } });
    expect(r.semaforo).toBe("verde");
  });
});

describe("Conta do dia no ponto", () => {
  const horario = { inicioHorario: h(9, 30), fimHorario: h(18, 30) };
  const dia = (inicio, fim) => [
    { inicio, fim: h(13), tipo: "trabalho" },
    { inicio: h(13), fim: h(14), tipo: "almoco" },
    { inicio: h(14), fim, tipo: "trabalho" },
  ];

  it("9:30 às 18:30 com 1 hora de almoço são 8 horas certas", () => {
    const r = contaDoDia({ ...horario, intervalos: dia(h(9, 30), h(18, 30)) });
    expect(r).toMatchObject({ trabalho_min: 480, almoco_min: 60, extra_min: 0, precisa_justificacao: false, atraso: false });
  });

  it("quem entrou tarde e saiu às 19h não justifica nada", () => {
    const r = contaDoDia({ ...horario, intervalos: dia(h(10), h(19)) });
    expect(r).toMatchObject({ trabalho_min: 480, precisa_justificacao: false, atraso: true });
  });

  it("até 8h30 de trabalho está dentro da margem", () => {
    expect(contaDoDia({ ...horario, intervalos: dia(h(9, 30), h(19)) }).precisa_justificacao).toBe(false);
    const r = contaDoDia({ ...horario, intervalos: dia(h(9, 30), h(19, 17)) });
    expect(r).toMatchObject({ trabalho_min: 527, extra_min: 47, precisa_justificacao: true });
  });

  it("uma chamada começada antes das 18:30 pode acabar depois sem justificação", () => {
    const intervalos = dia(h(9, 30), h(19, 15));
    const dentro = contaDoDia({ ...horario, intervalos, chamadas: [{ inicio: h(18, 20), fim: h(19, 15) }] });
    expect(dentro).toMatchObject({ extra_min: 45, precisa_justificacao: false });
    const fora = contaDoDia({ ...horario, intervalos, chamadas: [{ inicio: h(18, 40), fim: h(19, 15) }] });
    expect(fora.precisa_justificacao).toBe(true);
  });

  it("as pausas não contam como trabalho, o trabalho fora do Leads conta", () => {
    const intervalos = [
      { inicio: h(9, 30), fim: h(11), tipo: "trabalho" },
      { inicio: h(11), fim: h(11, 15), tipo: "pausa" },
      { inicio: h(11, 15), fim: h(12), tipo: "fora_leads" },
    ];
    expect(contaDoDia({ ...horario, intervalos })).toMatchObject({ trabalho_min: 135, pausa_min: 15, fora_leads_min: 45 });
  });
});

describe("Peso das carteiras e distribuição", () => {
  // Valores reais da carteira da Bárbara nos 30 dias até 30 dez 2026.
  const carteira = [
    ["marafuz", 99, 554], ["joana-vicente", 91, 505], ["geracoes", 4, 428],
    ["patricia", 0, 426], ["nani", 0, 339], ["alberto", 0, 262],
  ].map(([id, novas, chamadas]) => { const p = pesoCliente({ novas, chamadas }); return { id, peso: p.ausencia, classe: p.classe }; });

  it("quem tem leads novas todos os dias é pesado, a base de dados é leve", () => {
    expect(Object.fromEntries(carteira.map((c) => [c.id, c.classe]))).toEqual({
      marafuz: "pesado", "joana-vicente": "pesado", geracoes: "leve", patricia: "leve", nani: "leve", alberto: "leve",
    });
  });

  it("os dois pesados nunca ficam na mesma pessoa e cada um recebe dois clientes", () => {
    const colegas = [{ user_id: "andre", carga: 40 }, { user_id: "mafalda", carga: 38 }, { user_id: "joana", carga: 36 }];
    const { itens, cargas } = distribuir(carteira, colegas);
    const de = (id) => itens.find((i) => i.client_id === id).para_user_id;
    expect(de("marafuz")).not.toBe(de("joana-vicente"));
    expect(cargas.map((c) => c.clientes)).toEqual([2, 2, 2]);
    // O mais pesado vai para quem tinha menos carga.
    expect(de("marafuz")).toBe("joana");
  });

  it("com um colega muito mais carregado, os pesados vão para os outros", () => {
    const colegas = [{ user_id: "andre", carga: 80 }, { user_id: "mafalda", carga: 30 }, { user_id: "joana", carga: 30 }];
    const { itens } = distribuir(carteira, colegas);
    const pesadosDoAndre = itens.filter((i) => i.para_user_id === "andre" && ["marafuz", "joana-vicente"].includes(i.client_id));
    expect(pesadosDoAndre).toEqual([]);
  });

  it("sem colegas não distribui nada", () => {
    expect(distribuir(carteira, [])).toEqual({ itens: [], cargas: [] });
  });
});

describe("pedidos já feitos, semanas livres e sugestão de redistribuição", () => {
  const p = (user_id, inicio, fim, pedido_em, estado = "pedido") => ({ id: user_id + inicio, user_id, inicio, fim, pedido_em, estado });
  it("o primeiro a pedir fica verde e o segundo vermelho, até o segundo ser aprovado por exceção", () => {
    const a = p("andre", "2027-08-09", "2027-08-20", "2027-01-10T10:00:00Z"), b = p("barbara", "2027-08-16", "2027-08-20", "2027-01-11T10:00:00Z");
    const cor = (pedido, ferias) => avaliarPedido({ pedido, ferias, pessoas, diaDoPedido: "2027-01-10" }).semaforo;
    expect([cor(a, [a, b]), cor(b, [a, b])]).toEqual(["verde", "vermelho"]);
    expect(cor(a, [a, { ...b, estado: "aprovado" }])).toBe("vermelho");
  });
  it("propõe as semanas verdes mais próximas, antes e depois", () => {
    const pedido = { user_id: "andre", inicio: "2027-08-16", fim: "2027-08-20" };
    const ferias = [aprovado("barbara", "2027-08-09", "2027-08-20")];
    expect(semanasLivres({ pedido, pessoas, ferias, hoje: "2027-01-12" }).map((x) => x.inicio)).toEqual(["2027-08-02", "2027-08-23"]);
  });
  it("passa os clientes só a colegas presentes e deixa os que já têm outro gestor presente", () => {
    const gls = ["a", "b", "c", "d"].map((user_id) => ({ user_id, funcao: "gl" })).concat({ user_id: "x", funcao: "closer" });
    const linhas = [
      { client_id: "1", gestores: ["a"], novas: 60, chamadas: 200 }, { client_id: "2", gestores: ["a"], novas: 60, chamadas: 100 },
      { client_id: "3", gestores: ["a", "b"], novas: 10, chamadas: 10 }, { client_id: "4", gestores: ["b"], novas: 5, chamadas: 5 },
    ];
    const r = sugerirRedistribuicao({ ausente: "a", inicio: "2027-08-09", fim: "2027-08-20", pessoas: gls, linhas, ferias: [aprovado("d", "2027-08-18", "2027-08-19")] });
    expect(r.itens.map((i) => i.client_id).sort()).toEqual(["1", "2"]);
    // Dois pesados: um para cada colega presente.
    expect(r.itens.map((i) => i.para_user_id).sort()).toEqual(["b", "c"]);
  });
  it("o servidor usa exatamente as mesmas regras", () => {
    const ler = (u) => readFileSync(new URL(u, import.meta.url), "utf8");
    expect(ler("../../../supabase/functions/equipa-ferias/equipa.js")).toBe(ler("./equipa.js"));
  });
});
