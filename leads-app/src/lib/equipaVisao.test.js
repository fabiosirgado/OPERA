import { describe, it, expect } from "vitest";
import { antecedencia, atividadeNoDia, emLisboa, intervaloExtenso, proximasAusencias, situacaoHoje } from "./equipaTextos.js";

const ficha = { user_id: "a", funcao: "gl", hora_inicio: "09:30:00", hora_fim: "18:30:00" };
const hoje = "2027-01-12"; // terça
const as = (hhmm) => `2027-01-12T${hhmm}:00Z`;
const situacao = (x) => situacaoHoje({ ficha, hoje, hora: "11:00", ...x });

describe("situação de hoje", () => {
  it("até às 9:40 não há atraso; depois das 9:40 há", () => {
    expect(situacao({ desde: as("09:27") })).toEqual({ tipo: "presente", texto: "A trabalhar desde 9:27" });
    expect(situacao({ desde: as("09:40") }).tipo).toBe("presente");
    expect(situacao({ desde: as("09:41") })).toEqual({ tipo: "atraso", texto: "A trabalhar desde 9:41, com atraso" });
  });
  it("sem sinal nenhum, ainda não entrou", () => expect(situacao({ desde: null }).tipo).toBe("fora"));
  it("falta de manhã: ausente até ao fim dela, e depois não conta como atraso", () => {
    const faltas = [{ dia: hoje, hora_inicio: "09:30:00", hora_fim: "13:00:00" }];
    expect(situacao({ faltas })).toEqual({ tipo: "ausente", texto: "Ausente até às 13h" });
    expect(situacao({ faltas, hora: "14:00", desde: as("13:05") }).tipo).toBe("presente");
    expect(situacao({ faltas, hora: "14:00", desde: as("13:20") }).tipo).toBe("atraso");
  });
  it("falta de dia inteiro, férias aprovadas e dia extra são ausência; férias por aprovar não", () => {
    expect(situacao({ faltas: [{ dia: hoje, hora_inicio: null, hora_fim: null }] }).tipo).toBe("ausente");
    expect(situacao({ ferias: [{ estado: "aprovado", inicio: hoje, fim: hoje }] }).texto).toBe("De férias");
    expect(situacao({ ferias: [{ estado: "pedido", inicio: hoje, fim: hoje }], desde: as("09:20") }).tipo).toBe("presente");
    expect(situacao({ extras: [{ dia: hoje }] }).tipo).toBe("ausente");
  });
  it("ao fim de semana e em feriados ninguém está em falta", () => {
    expect(situacao({ hoje: "2027-01-16" }).tipo).toBe("folga");
    expect(situacao({ hoje: "2027-01-01" }).tipo).toBe("folga");
  });
});

describe("atividades que se repetem", () => {
  const daily = { inicio: "2026-12-01T09:30:00Z", recorrencia: "ter_sex" };
  it("a daily é de terça a sexta, sem feriados nem dias antes de começar", () => {
    expect(["2027-01-11", "2027-01-12", "2027-01-15", "2027-01-16", "2027-01-01", "2026-11-27"].map((d) => atividadeNoDia(daily, d)))
      .toEqual([false, true, true, false, false, false]);
  });
  it("uma vez, todas as semanas e todos os meses", () => {
    expect(atividadeNoDia({ inicio: as("15:00") }, hoje)).toBe(true);
    expect(atividadeNoDia({ inicio: as("15:00") }, "2027-01-13")).toBe(false);
    expect(atividadeNoDia({ inicio: as("15:00"), recorrencia: "semanal" }, "2027-01-19")).toBe(true);
    expect(atividadeNoDia({ inicio: as("15:00"), recorrencia: "mensal" }, "2027-02-12")).toBe(true);
    expect(atividadeNoDia({ inicio: as("15:00"), cancelada: true }, hoje)).toBe(false);
  });
});

describe("textos", () => {
  it("próximas ausências por ordem, sem recusadas nem passadas, e sem motivo quando não o há", () => {
    const pessoas = [{ user_id: "a", nome: "Ana Um", extras: [{ dia: "2027-03-12", motivo: null }, { dia: "2027-05-10", motivo: "Aniversário" }] }, { user_id: "b", nome: "Bia Dois" }];
    const ferias = [{ user_id: "b", estado: "pedido", inicio: "2027-08-09", fim: "2027-08-20" }, { user_id: "b", estado: "recusado", inicio: "2027-02-01", fim: "2027-02-02" }];
    expect(proximasAusencias({ pessoas, ferias, hoje }).map((x) => `${x.quando}: ${x.texto}`))
      .toEqual(["12 mar: Ana, dia extra", "10 mai: Ana, aniversário, dia extra", "9 a 20 ago: Bia, férias por aprovar"]);
  });
  it("datas por extenso e antecedência", () => {
    expect(intervaloExtenso("2027-08-09", "2027-08-20")).toBe("9 a 20 de agosto");
    expect(intervaloExtenso("2027-08-30", "2027-09-03")).toBe("30 de agosto a 3 de setembro");
    expect(antecedencia("2027-01-10T10:00:00Z", "2027-08-09")).toBe("6 meses");
    expect(antecedencia("2027-01-10T10:00:00Z", "2027-01-11")).toBe("1 dia");
  });
  it("a hora é a de Lisboa, também no verão", () => expect(emLisboa("2027-07-01T08:30:00Z")).toEqual({ dia: "2027-07-01", hora: "09:30" }));
});
