// Põe o Google igual ao Leads e traz as respostas. Primeiro envia, depois lê: uma resposta dada no Leads nunca é
// apagada por uma mais antiga do Google. `db` é a base de dados (index.ts) ou uma simulada (testes).
import { eventoAtividade, eventoFerias, idGoogle, respostasDoGoogle } from "./equipaCalendario.js";

export async function sincroniza({ db, google, nomeCalendario, agora }) {
  const config = await db.config();
  let cal = config.google_calendario_id;
  if (!cal) {
    cal = await google.criarCalendario(nomeCalendario);
    await db.gravaConfig({ google_calendario_id: cal });
  }
  const pessoas = await db.pessoas(); // [{ user_id, nome, email }], só fichas ativas
  const porId = new Map(pessoas.map((p) => [p.user_id, p]));
  const porEmail = new Map(pessoas.map((p) => [p.email.toLowerCase(), p.user_id]));
  let enviados = 0;

  for (const a of await db.atividadesPorEnviar()) {
    const id = a.google_event_id || idGoogle("a", a.id);
    if (a.cancelada) { if (a.google_event_id) await google.apagar(cal, id); }
    else {
      const resposta = new Map(a.convidados.map((c) => [c.user_id, c.resposta]));
      const quem = a.todos ? pessoas : a.convidados.map((c) => porId.get(c.user_id)).filter(Boolean);
      await google.guardar(cal, id, eventoAtividade(a, quem.map((p) => ({ email: p.email, resposta: resposta.get(p.user_id) }))), { avisar: a.google_estado === "pendente", existe: Boolean(a.google_event_id) });
    }
    await db.atividadeEnviada(a, a.cancelada ? null : id);
    enviados++;
  }

  for (const f of await db.feriasPorEnviar()) {
    const p = porId.get(f.user_id), id = f.google_event_id || idGoogle("f", f.id);
    if (f.estado === "aprovado" && !p) continue;
    if (f.estado === "aprovado") await google.guardar(cal, id, eventoFerias(f, p.nome, p.email), { avisar: true, existe: false });
    else await google.apagar(cal, id);
    await db.feriasEnviadas(f, f.estado === "aprovado" ? id : null);
    enviados++;
  }

  // Cinco minutos de folga: relógios diferentes não deixam respostas para trás.
  const desde = config.google_sincronizado_em ? new Date(Date.parse(config.google_sincronizado_em) - 300_000).toISOString() : null;
  const eventos = (await google.alteracoes(cal, desde)).map((e) => ({ id: e.id, respostas: respostasDoGoogle(e) })).filter((e) => e.respostas.length);
  const respostas = eventos.flatMap((e) => e.respostas.map((r) => ({ google_event_id: e.id, user_id: porEmail.get(r.email), resposta: r.resposta }))).filter((r) => r.user_id);
  if (respostas.length) await db.gravaRespostas(respostas);
  await db.gravaConfig({ google_sincronizado_em: new Date(agora).toISOString(), google_erro: null });
  return { enviados, respostas: respostas.length };
}
