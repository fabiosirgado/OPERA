import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { agendaNoDia, ausenteNasHoras, coberturaNoDia, corteDaSerie, eventoAtividade, eventoFerias, motivoFechado, parteDoDia, prepararAtividade, primeiraOcorrencia, repeticaoGoogle, respostasDoGoogle, semanasDoMes } from "./equipaCalendario.js";
import { atividadeNoDia, emLisboa } from "./equipaPonto.js";
import { PERMISSAO, criaGoogle } from "../../../supabase/functions/equipa-calendario/google.js";
import { sincroniza } from "../../../supabase/functions/equipa-calendario/sincroniza.js";

const AGORA = Date.parse("2027-01-11T10:00:00Z"); // segunda
const form = { titulo: " Formação ", dia: "2027-01-12", das: "15:00", ate: "16:00", recorrencia: "" };
const daily = { id: "0000000a-0000-4000-a000-000000000001", titulo: "Daily", inicio: "2027-01-05T09:30:00Z", fim: "2027-01-05T10:00:00Z", recorrencia: "ter_sex" };

describe("nova atividade", () => {
  it("prepara as horas de Lisboa, também no verão", () => {
    expect(prepararAtividade(form, AGORA).dados).toEqual({ titulo: "Formação", inicio: "2027-01-12T15:00:00.000Z", fim: "2027-01-12T16:00:00.000Z", recorrencia: null });
    expect(prepararAtividade({ ...form, dia: "2027-07-13" }, AGORA).dados.inicio).toBe("2027-07-13T14:00:00.000Z");
  });
  it("recusa título vazio, horas trocadas e dias que já passaram", () => {
    expect(prepararAtividade({ ...form, titulo: " " }, AGORA).erro).toMatch(/título/);
    expect(prepararAtividade({ ...form, ate: "15:00" }, AGORA).erro).toMatch(/depois/);
    expect(prepararAtividade({ ...form, dia: "2027-01-10" }, AGORA).erro).toMatch(/hoje em diante/);
    expect(prepararAtividade({ ...form, dia: "" }, AGORA).erro).toMatch(/dia/);
  });
  it("uma repetição começa no primeiro dia certo", () => {
    expect(primeiraOcorrencia("ter_sex", "2027-01-11")).toBe("2027-01-12");
    expect(primeiraOcorrencia("semanal", "2027-01-01")).toBe("2027-01-08"); // sexta, feriado
    expect(primeiraOcorrencia("mensal", "2027-01-16")).toBe("2027-02-16"); // sábado
  });
  it("mudar uma série vale de hoje em diante, ou de amanhã se a de hoje já começou", () => {
    expect(corteDaSerie(daily, Date.parse("2027-01-12T09:00:00Z"))).toBe("2027-01-12");
    expect(corteDaSerie(daily, Date.parse("2027-01-12T09:45:00Z"))).toBe("2027-01-13");
    expect(corteDaSerie(daily, AGORA)).toBe("2027-01-11");
  });
  it("uma série terminada deixa de contar depois do último dia", () => {
    const a = { ...daily, recorrencia_fim: "2027-01-13" };
    expect([atividadeNoDia(a, "2027-01-13"), atividadeNoDia(a, "2027-01-14")]).toEqual([true, false]);
  });
});

describe("ausências", () => {
  it("só há conflito quando as horas se cruzam", () => {
    const manha = { inicio: "2027-01-12", fim: "2027-01-12", hora_inicio: "09:30:00", hora_fim: "13:00:00" };
    expect(ausenteNasHoras(manha, "2027-01-12", "09:30", "10:00")).toBe(true);
    expect(ausenteNasHoras(manha, "2027-01-12", "13:00", "14:00")).toBe(false);
    expect(ausenteNasHoras({ inicio: "2027-01-11", fim: "2027-01-15" }, "2027-01-12", "15:00", "16:00")).toBe(true);
    expect([parteDoDia(manha), parteDoDia({ hora_inicio: "14:00:00", hora_fim: "18:30:00" }), parteDoDia({})]).toEqual(["de manhã", "de tarde", null]);
  });
});

describe("mês", () => {
  it("mostra semanas de segunda a sexta, com os vizinhos", () => {
    const { semanas } = semanasDoMes("2027-01-01");
    expect(semanas[0]).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"]);
    expect(semanas).toHaveLength(5);
    expect(semanasDoMes("2027-05-01").semanas[0][0]).toBe("2027-05-03"); // 1 de maio é sábado
    expect([motivoFechado("2026-12-31"), motivoFechado("2027-01-01"), motivoFechado("2027-01-04")]).toEqual(["Empresa fechada", "Feriado", null]);
  });
});

describe("agenda da Closer nas férias", () => {
  const cob = [{ de: "Ana Silva", para: "Fábio", inicio: "2027-02-01", fim: "2027-02-05" }];
  it("troca o nome só nessas datas", () => {
    expect(agendaNoDia(["Ana", "Tomás"], cob, "2027-02-03")).toEqual(["Fábio", "Tomás"]);
    expect(agendaNoDia(["Ana", "Tomás"], cob, "2027-02-06")).toEqual(["Ana", "Tomás"]);
    expect(agendaNoDia(["Ana", "Fábio"], cob, "2027-02-01")).toEqual(["Fábio"]);
  });
  it("não confunde pessoas com o mesmo primeiro nome", () => {
    expect(coberturaNoDia("Ana Costa", cob, "2027-02-03")).toBeNull();
    expect(coberturaNoDia("ANA SILVA", cob, "2027-02-03")).toBeTruthy();
  });
});

describe("eventos do Google", () => {
  it("a daily salta feriados e dias de empresa fechada", () => {
    const [regra, exc] = repeticaoGoogle(daily);
    expect(regra).toBe("RRULE:FREQ=WEEKLY;BYDAY=TU,WE,TH,FR");
    expect(exc).toMatch(/^EXDATE;TZID=Europe\/Lisbon:/);
    expect(exc).toContain("20271224T093000");
    expect(exc).toContain("20270326T093000"); // Sexta-feira Santa
    expect(exc).not.toContain("20270501"); // sábado
    // O Google e o Leads mostram os mesmos dias: cada exceção é um dia em que o Leads também não a mostra.
    for (const d of exc.split(":")[1].split(",")) expect(atividadeNoDia(daily, `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`)).toBe(false);
  });
  it("todos os meses salta fins de semana, e uma série terminada leva o último dia", () => {
    const [regra, exc] = repeticaoGoogle({ ...daily, inicio: "2027-01-15T10:00:00Z", recorrencia: "mensal" });
    expect(regra).toBe("RRULE:FREQ=MONTHLY;BYMONTHDAY=15");
    expect(exc).toContain("20270515T100000");
    expect(repeticaoGoogle({ ...daily, recorrencia_fim: "2027-01-13" })).toEqual(["RRULE:FREQ=WEEKLY;BYDAY=TU,WE,TH,FR;UNTIL=20270113T235900Z"]);
  });
  it("férias são de dia inteiro e não levam mais nada além do nome", () => {
    expect(eventoFerias({ inicio: "2027-08-09", fim: "2027-08-20", motivos_vermelho: ["x"] }, "Ana", "a@example.com")).toMatchObject({ summary: "Férias: Ana", start: { date: "2027-08-09" }, end: { date: "2027-08-21" } });
  });
  it("sem resposta no Google não apaga a do Leads, e um dia solto de uma série não conta", () => {
    expect(respostasDoGoogle({ attendees: [{ email: "A@example.com", responseStatus: "accepted" }, { email: "b@example.com", responseStatus: "needsAction" }] })).toEqual([{ email: "a@example.com", resposta: "aceitou" }]);
    expect(respostasDoGoogle({ recurringEventId: "x", attendees: [{ email: "a@example.com", responseStatus: "declined" }] })).toEqual([]);
  });
});

// Um Google de faz de conta, com as mesmas respostas da API.
function googleSimulado() {
  const cals = new Map(), pedidos = [];
  const resp = (status, body = {}) => ({ status, ok: status < 300, json: async () => body });
  const fetch = async (url, { method, headers, body }) => {
    const u = new URL(url);
    pedidos.push({ method, path: u.pathname, avisar: u.searchParams.get("sendUpdates") });
    if (u.hostname === "oauth2.googleapis.com") return new URLSearchParams(body).get("refresh_token") === "certo" ? resp(200, { access_token: "t" }) : resp(400, { error: "invalid_grant" });
    if (headers.Authorization !== "Bearer t") return resp(401);
    const [, , , , cal, , id] = u.pathname.split("/");
    const dados = body ? JSON.parse(body) : null;
    if (!cal) { cals.set("equipa@g", new Map()); return resp(200, { id: "equipa@g", ...dados }); }
    const evs = cals.get(decodeURIComponent(cal));
    if (!evs) return resp(404);
    if (method === "GET") return resp(200, { items: [...evs.values()].filter((e) => e.status !== "cancelled") });
    if (method === "POST") { if (evs.has(dados.id)) return resp(409); evs.set(dados.id, dados); return resp(200, dados); }
    if (!evs.has(id)) return resp(404);
    if (method === "DELETE") { if (evs.get(id).status === "cancelled") return resp(410); evs.get(id).status = "cancelled"; return resp(204); }
    evs.set(id, { id, ...dados }); return resp(200, dados);
  };
  return { fetch, pedidos, eventos: () => cals.get("equipa@g") };
}
function dbSimulada({ atividades = [], ferias = [] }) {
  const config = {};
  return {
    dados: { config, atividades, ferias },
    config: async () => ({ ...config }), gravaConfig: async (x) => { Object.assign(config, x); },
    pessoas: async () => [{ user_id: "u1", nome: "Rita", email: "rita@example.com" }, { user_id: "u2", nome: "Ivo", email: "ivo@example.com" }],
    atividadesPorEnviar: async () => atividades.filter((a) => a.google_estado !== "enviado"),
    atividadeEnviada: async (a, id) => { a.google_event_id = id; a.google_estado = "enviado"; },
    feriasPorEnviar: async () => ferias.filter((f) => (f.estado === "aprovado") !== Boolean(f.google_event_id)),
    feriasEnviadas: async (f, id) => { f.google_event_id = id; },
    gravaRespostas: async (rs) => { for (const r of rs) { const c = atividades.find((a) => a.google_event_id === r.google_event_id)?.convidados.find((x) => x.user_id === r.user_id); if (c) c.resposta = r.resposta; } },
  };
}
const liga = (g, refreshToken = "certo") => criaGoogle({ clientId: "c", clientSecret: "s", refreshToken, fetch: g.fetch });

describe("sincronização com um Google simulado", () => {
  const nova = () => ({ ...daily, recorrencia: null, google_estado: "pendente", convidados: [{ user_id: "u1", resposta: "pendente" }] });
  const corre = (db, g, t) => sincroniza({ db, google: liga(g, t), nomeCalendario: "OPERA Equipa testes", agora: AGORA });

  it("pede só acesso aos calendários criados pelo Leads", () => { expect(PERMISSAO).toMatch(/calendar\.app\.created$/); });
  it("cria o calendário, envia o convite uma vez e traz a resposta", async () => {
    const g = googleSimulado(), a = nova(), db = dbSimulada({ atividades: [a] });
    expect(await corre(db, g)).toEqual({ enviados: 1, respostas: 0 });
    expect(db.dados.config.google_calendario_id).toBe("equipa@g");
    const ev = [...g.eventos().values()][0];
    expect(ev).toMatchObject({ id: "a0000000a00004000a000000000000001", summary: "Daily", attendees: [{ email: "rita@example.com" }] });
    ev.attendees[0].responseStatus = "accepted";
    expect(await corre(db, g)).toEqual({ enviados: 0, respostas: 1 });
    expect(a.convidados[0].resposta).toBe("aceitou");
    expect(g.eventos().size).toBe(1);
  });
  it("se a gravação falhar a meio, repetir não cria um segundo evento", async () => {
    const g = googleSimulado(), a = nova(), db = dbSimulada({ atividades: [a] });
    const certa = db.atividadeEnviada; db.atividadeEnviada = async () => { throw new Error("falhou"); };
    await expect(corre(db, g)).rejects.toThrow("falhou");
    db.atividadeEnviada = certa;
    await corre(db, g);
    expect(g.eventos().size).toBe(1);
  });
  it("cancelar apaga o evento, e responder no Leads não volta a enviar emails", async () => {
    const g = googleSimulado(), a = nova(), db = dbSimulada({ atividades: [a] });
    await corre(db, g);
    a.convidados[0].resposta = "recusou"; a.google_estado = "pendente_sem_aviso";
    await corre(db, g);
    expect(g.pedidos.filter((p) => p.method === "PUT").map((p) => p.avisar)).toEqual(["none"]);
    expect(a.convidados[0].resposta).toBe("recusou");
    a.cancelada = true; a.google_estado = "pendente";
    await corre(db, g);
    expect([...g.eventos().values()][0].status).toBe("cancelled");
  });
  it("férias aprovadas entram, canceladas saem e voltam a entrar", async () => {
    const g = googleSimulado(), f = { id: "0000000b-0000-4000-a000-000000000001", user_id: "u2", inicio: "2027-08-09", fim: "2027-08-20", estado: "aprovado" }, db = dbSimulada({ ferias: [f] });
    const estado = () => [...g.eventos().values()][0].status;
    await corre(db, g); expect(estado()).toBe("confirmed");
    f.estado = "cancelado"; await corre(db, g); expect(estado()).toBe("cancelled");
    f.estado = "aprovado"; await corre(db, g); expect(estado()).toBe("confirmed");
  });
  it("com o token errado para antes de mexer em alguma coisa e não o mostra no erro", async () => {
    const g = googleSimulado(), a = nova(), db = dbSimulada({ atividades: [a] });
    const erro = await corre(db, g, "segredo-errado").catch((e) => e.message);
    expect(erro).toBe("Google recusou a ligação (invalid_grant).");
    expect(a.google_estado).toBe("pendente");
  });
  it("a atividade da equipa toda convida toda a gente", () => {
    expect(eventoAtividade(daily, [{ email: "a@example.com" }]).attendees).toEqual([{ email: "a@example.com", responseStatus: "needsAction" }]);
    expect(emLisboa(daily.inicio).hora).toBe("09:30");
  });
});

it("a cópia do servidor é igual à da app", () => {
  for (const f of ["equipa.js", "equipaPonto.js", "equipaCalendario.js"]) {
    expect(readFileSync(new URL(`../../../supabase/functions/equipa-calendario/${f}`, import.meta.url), "utf8"), f).toBe(readFileSync(new URL(`./${f}`, import.meta.url), "utf8"));
  }
});
