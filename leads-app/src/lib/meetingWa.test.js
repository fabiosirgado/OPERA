import { describe, expect, it } from "vitest";
import { meetingWaText } from "./setting.js";
import { extrair } from "../../../supabase/functions/leads-agenda/extrair.js";

const lead = { name: "Rita Exemplo", meeting_at: "2026-12-29T15:00:00Z", meeting_with: "Diogo", client: { name: "Cliente X" }, meeting_link: "https://meet.google.com/abc-defg-hij" };

describe("mensagem de WhatsApp da reunião", () => {
  it("leva o nome, quem faz, o dia, a hora de Lisboa e o link", () => {
    const t = meetingWaText(lead);
    expect(t).toContain("Olá Rita! A sua reunião com Diogo (Cliente X) fica marcada para terça-feira, 29 de dezembro, às 15:00.");
    expect(t).toContain("https://meet.google.com/abc-defg-hij");
  });
  it("sem link não promete nenhum; uma morada vai como local", () => {
    expect(meetingWaText({ ...lead, meeting_link: null })).not.toMatch(/Para entrar|Local/);
    expect(meetingWaText({ ...lead, meeting_link: "Rua A, 1" })).toContain("Local: Rua A, 1");
    expect(meetingWaText({ name: "A" })).toBe("");
  });
});

describe("aviso da agenda", () => {
  it("lê o webhook do GoHighLevel", () => {
    const x = extrair({ phone: "+351900000000", email: "a@b.pt", calendar: { startTime: "2026-12-29T15:00:00", address: "https://meet.google.com/abc-defg-hij" }, customData: { starts_at: "2026-12-29T15:00:00Z" } });
    expect(x).toEqual({ phone: "+351900000000", email: "a@b.pt", link: "https://meet.google.com/abc-defg-hij", starts_at: "2026-12-29T15:00:00.000Z", cancelada: false });
  });
  it("não usa horas sem fuso, prefere o link dado e reconhece cancelamentos", () => {
    expect(extrair({ calendar: { startTime: "2026-12-29T15:00:00" } }).starts_at).toBeNull();
    expect(extrair({ link: "https://sala.exemplo.pt/x", calendar: { address: "https://zoom.us/j/1" } }).link).toBe("https://sala.exemplo.pt/x");
    expect(extrair({ calendar: { appoinmentStatus: "cancelled" } }).cancelada).toBe(true);
  });
  it("não rebenta com lixo", () => {
    for (const v of [null, "x", 3, [], {}]) expect(extrair(v).link).toBeNull();
  });
});
