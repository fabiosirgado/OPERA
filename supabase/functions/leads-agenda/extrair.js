// Tira do aviso da agenda o contacto, a hora e o link para entrar na reunião.
const txt = (v) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
const SALAS = /https:\/\/(?:meet\.google\.com|(?:[\w-]+\.)?zoom\.us|teams\.microsoft\.com|teams\.live\.com|whereby\.com|(?:[\w-]+\.)?webex\.com)\/[^\s"'<>\\]+/i;

function objeto(v) {
  if (typeof v === "string" && v.trim().startsWith("{")) { try { return JSON.parse(v); } catch { return {}; } }
  return v && typeof v === "object" && !Array.isArray(v) ? v : {};
}

// Só aceita horas com fuso: sem ele não se sabe se é hora de Lisboa, e aí vale a ordem de chegada.
function hora(v) {
  const s = txt(v);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(Z|[+-]\d{2}:?\d{2})$/.test(s)) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function extrair(body) {
  const b = objeto(body);
  const custom = objeto(b.customData);
  const cal = objeto(b.calendar ?? b.appointment);
  const contacto = objeto(b.contact);
  const de = (...ks) => { for (const o of [custom, b, contacto]) for (const k of ks) if (txt(o[k])) return txt(o[k]); return null; };
  const estado = [cal.appoinmentStatus, cal.appointmentStatus, cal.status, custom.estado].map(txt).join(" ");
  // O link dado de propósito tem prioridade; senão, uma sala conhecida em qualquer campo da reunião ou do aviso.
  const dado = de("link", "meeting_link", "meetingLink");
  const link = (dado && /^https:\/\/\S+$/i.test(dado) ? dado : null)
    ?? JSON.stringify([custom, cal]).match(SALAS)?.[0] ?? JSON.stringify(b).match(SALAS)?.[0] ?? null;
  return {
    phone: de("phone", "telefone"), email: de("email"), link,
    starts_at: hora(custom.starts_at) ?? hora(b.starts_at) ?? hora(cal.startTime),
    cancelada: /cancel/i.test(estado),
  };
}
