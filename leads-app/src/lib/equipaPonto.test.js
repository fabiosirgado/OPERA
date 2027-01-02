import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { instante, montarDia, perguntaDoDia } from "./equipaPonto.js";

const dia = "2027-01-12"; // terça
const h = (x) => instante(dia, x);
const de = (a, b, resto) => ({ inicio: h(a), fim: h(b), ...resto });
const ficha = { hora_inicio: "09:30:00", hora_fim: "18:30:00" };
const base = { funcao: "gl", dia, agora: h("23:00"), ficha };
const lista = (r) => r.intervalos.map((x) => [x.tipo, new Date(x.inicio).toISOString().slice(11, 16), new Date(x.fim).toISOString().slice(11, 16)]);

describe("Ponto automático dos Gestores de Leads", () => {
  it("até 10 minutos sem atividade é trabalho, mais do que isso é pausa e o Leads pergunta", () => {
    const r = montarDia({ ...base, fontes: { sinais: [de("09:26", "11:00"), de("11:10", "12:00"), de("12:40", "13:00")] } });
    expect(lista(r)).toEqual([["trabalho", "09:26", "12:00"], ["pausa", "12:00", "12:40"], ["trabalho", "12:40", "13:00"]]);
    expect(perguntaDoDia(r.intervalos, "gl")).toMatchObject({ inicio: h("12:00") });
    expect(r.conta).toMatchObject({ trabalho_min: 174, pausa_min: 40, atraso: false });
  });
  it("chamadas e ações nas leads também são atividade", () => {
    const r = montarDia({ ...base, fontes: { eventos: [h("09:40"), h("09:45")], chamadas: [de("09:50", "10:20")] } });
    expect(lista(r)).toEqual([["trabalho", "09:40", "10:20"]]);
  });
  it("a resposta da pessoa muda a pausa, mas nunca o que já era trabalho", () => {
    const r = montarDia({ ...base, fontes: { sinais: [de("09:30", "12:00"), de("12:40", "13:00")], respostas: [de("11:00", "12:40", { tipo: "fora_leads", descricao: "Chamada" })] } });
    expect(lista(r)).toEqual([["trabalho", "09:30", "12:00"], ["fora_leads", "12:00", "12:40"], ["trabalho", "12:40", "13:00"]]);
    expect(perguntaDoDia(r.intervalos, "gl")).toBeNull();
    expect(r.conta).toMatchObject({ trabalho_min: 210, fora_leads_min: 40 });
  });
  it("o motivo escolhido no Power explica a pausa e os minutos à volta", () => {
    const r = montarDia({ ...base, fontes: { sinais: [de("09:30", "13:00"), de("14:05", "15:00")], pausas: [de("13:02", "14:03", { motivo: "Almoço" })] } });
    expect(lista(r)).toEqual([["trabalho", "09:30", "13:00"], ["almoco", "13:00", "14:05"], ["trabalho", "14:05", "15:00"]]);
  });
  it("o calendário conta como trabalho, menos para quem está ausente", () => {
    const atividades = [{ titulo: "Formação", inicio: "2027-01-05T15:00:00Z", fim: "2027-01-05T16:00:00Z", recorrencia: "semanal" }];
    const sinais = [de("09:30", "15:00"), de("16:05", "17:00")];
    expect(lista(montarDia({ ...base, fontes: { sinais, atividades } })).map((x) => x[0])).toEqual(["trabalho", "atividade", "trabalho"]);
    expect(montarDia({ ...base, fontes: { atividades, ausente: true } })).toBeNull();
    expect(montarDia({ ...base, fontes: { atividades, faltas: [{ hora_inicio: null, hora_fim: null }] } })).toBeNull();
  });
  it("uma falta de manhã não é pausa nem atraso", () => {
    const r = montarDia({ ...base, fontes: { sinais: [de("14:05", "18:30")], faltas: [{ hora_inicio: "09:30:00", hora_fim: "14:00:00" }] } });
    expect(r.conta).toMatchObject({ atraso: false, pausa_min: 0 });
    const meio = montarDia({ ...base, fontes: { sinais: [de("09:30", "11:00"), de("12:00", "13:00")], faltas: [{ hora_inicio: "11:00:00", hora_fim: "12:00:00" }] } });
    expect(meio.conta).toMatchObject({ pausa_min: 0, trabalho_min: 150 });
  });
  it("entrar depois das 9:40 é atraso, ao fim de semana não", () => {
    expect(montarDia({ ...base, fontes: { sinais: [de("09:41", "10:00")] } }).conta.atraso).toBe(true);
    const s = (x) => instante("2027-01-16", x);
    expect(montarDia({ ...base, dia: "2027-01-16", fontes: { sinais: [{ inicio: s("11:00"), fim: s("12:00") }] } }).conta.atraso).toBe(false);
  });
  it("as horas são de Lisboa também no verão", () => {
    expect(new Date(instante("2027-07-12", "09:30")).toISOString()).toBe("2027-07-12T08:30:00.000Z");
  });
});

describe("Ponto com botões", () => {
  const manual = { ...base, funcao: "operacoes" };
  const picagens = [de("09:30", "13:00", { tipo: "trabalho" }), de("13:00", "14:00", { tipo: "almoco" }), { tipo: "trabalho", inicio: h("14:00"), fim: null }];
  it("conta o que a pessoa marcou e não faz perguntas", () => {
    const r = montarDia({ ...manual, agora: h("18:30"), fontes: { picagens } });
    expect(r.conta).toMatchObject({ trabalho_min: 480, almoco_min: 60, extra_min: 0 });
    expect(perguntaDoDia(r.intervalos, "operacoes")).toBeNull();
    expect(r.esquecido).toBe(false);
  });
  it("não usa o uso da app nem as ações nas leads", () => {
    expect(montarDia({ ...manual, fontes: { sinais: [de("09:30", "12:00")], eventos: [h("10:00")] } })).toBeNull();
  });
  it("quem se esquece de terminar o dia fica com o fim do horário até o corrigir", () => {
    const r = montarDia({ ...manual, agora: h("12:00") + 86_400_000, fontes: { picagens } });
    expect(r).toMatchObject({ esquecido: true, conta: { trabalho_min: 480, fim: h("18:30") } });
  });
});

it("a cópia do servidor é igual à da app", () => {
  for (const f of ["equipa.js", "equipaPonto.js"]) {
    expect(readFileSync(new URL(`../../../supabase/functions/equipa-ponto/${f}`, import.meta.url), "utf8"), f).toBe(readFileSync(new URL(`./${f}`, import.meta.url), "utf8"));
  }
});
