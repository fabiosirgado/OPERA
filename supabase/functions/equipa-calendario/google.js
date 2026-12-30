// Ligação ao Google Calendar. A permissão usada (calendar.app.created) só deixa ver e mexer em calendários criados por
// esta ligação: os calendários pessoais ficam fora do alcance, mesmo por engano. O token vem dos segredos da função.
export const PERMISSAO = "https://www.googleapis.com/auth/calendar.app.created";
const API = "https://www.googleapis.com/calendar/v3/calendars";

export function criaGoogle({ clientId, clientSecret, refreshToken, fetch = globalThis.fetch }) {
  let token = null;
  async function entra() {
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }).toString(),
    });
    const b = await r.json().catch(() => ({}));
    // Só o código do erro: a resposta nunca vai para os registos.
    if (!r.ok || !b.access_token) throw new Error(`Google recusou a ligação (${b.error || r.status}).`);
    token = b.access_token;
  }
  async function pede(method, path, body) {
    if (!token) await entra();
    const r = await fetch(`${API}${path}`, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, ok: r.ok, body: await r.json().catch(() => ({})) };
  }
  const falha = (r) => new Error(`Google respondeu ${r.status}${r.body?.error?.errors?.[0]?.reason ? ` (${r.body.error.errors[0].reason})` : ""}.`);
  const ev = (cal, id, q) => `/${encodeURIComponent(cal)}/events${id ? `/${id}` : ""}?${new URLSearchParams(q)}`;

  return {
    async criarCalendario(nome) {
      const r = await pede("POST", "", { summary: nome, timeZone: "Europe/Lisbon" });
      if (!r.ok) throw falha(r);
      return r.body.id;
    },
    // Cria ou atualiza. Um evento com este id que já exista, mesmo apagado, é atualizado.
    async guardar(cal, id, evento, { avisar, existe }) {
      const q = { sendUpdates: avisar ? "all" : "none" };
      let r = existe ? await pede("PUT", ev(cal, id, q), evento) : await pede("POST", ev(cal, null, q), { id, ...evento });
      if (existe && [404, 410].includes(r.status)) r = await pede("POST", ev(cal, null, q), { id, ...evento });
      else if (!existe && r.status === 409) r = await pede("PUT", ev(cal, id, q), evento);
      if (!r.ok) throw falha(r);
    },
    async apagar(cal, id, { avisar = true } = {}) {
      const r = await pede("DELETE", ev(cal, id, { sendUpdates: avisar ? "all" : "none" }));
      if (!r.ok && ![404, 410].includes(r.status)) throw falha(r);
    },
    // Eventos do calendário da equipa mudados desde um instante. Se o Google já não o aceitar, lê todos.
    async alteracoes(cal, desde) {
      const todos = [];
      let pagina = null, q = { maxResults: "250", ...(desde ? { updatedMin: desde } : {}) };
      do {
        const r = await pede("GET", ev(cal, null, { ...q, ...(pagina ? { pageToken: pagina } : {}) }));
        if (r.status === 410 && q.updatedMin) { q = { maxResults: "250" }; pagina = null; todos.length = 0; continue; }
        if (!r.ok) throw falha(r);
        todos.push(...(r.body.items || []));
        pagina = r.body.nextPageToken || null;
        if (!pagina) break;
      } while (true);
      return todos;
    },
  };
}
