// Dados do pipeline e da ficha da lead. As listas vêm de funções no servidor, que filtram, ordenam e paginam.
import { sb, SUPABASE_URL } from "../supabase.js";
import { PAGE, dueFrom, isAllDay, localInput } from "./format.js";
import { sessionEnded } from "./api.js";

const must = async (query) => {
  const { data, error } = await query;
  if (error) throw error;
  return data;
};

// ---------- Referências
export const listStages = () => must(sb.from("lead_stages").select("*").order("position"));
export const listLabels = () => must(sb.from("lead_labels").select("*").order("name"));
// Tipo de serviço de cada cliente (imobiliário ou setting) e a configuração do setting. A OPERA vê todos; o cliente, o seu.
// (O link da agenda e quem faz as reuniões vieram depois: se a base de dados ainda não os tiver, lê-se o resto.)
export const clientSettings = () => must(sb.from("clients").select("id,service_type,qual_fields,desq_reasons,meeting_hosts,booking_url,leads_internal,lead_sources"))
  .catch(() => must(sb.from("clients").select("id,service_type,qual_fields,desq_reasons,meeting_hosts,booking_url,leads_internal")))
  .catch(() => must(sb.from("clients").select("id,service_type,qual_fields,desq_reasons,meeting_hosts,booking_url")))
  .catch(() => must(sb.from("clients").select("id,service_type,qual_fields,desq_reasons"))).catch(() => []);
export const clientSettingSave = (client, cfg) => must(sb.rpc("leads_cliente_setting_guardar", {
  p_client: client, p_qual_fields: cfg.qual_fields, p_desq_reasons: cfg.desq_reasons, p_meeting_hosts: cfg.meeting_hosts, p_booking_url: cfg.booking_url,
}));
// Origens que se podem escolher nas leads do cliente. Lista vazia: volta à de sempre.
export const clientSourcesSave = (client, sources) => must(sb.rpc("leads_cliente_origens_guardar", { p_client: client, p_origens: sources }));
// Link da agenda de marcações e quem faz as reuniões, para qualquer cliente (também os de imobiliário).
export const clientAgendaSave = (client, cfg) => must(sb.rpc("leads_cliente_agenda_guardar", {
  p_client: client, p_meeting_hosts: cfg.meeting_hosts, p_booking_url: cfg.booking_url,
}));
// Emails do intermediário de crédito do cliente (aviso automático das leads qualificadas com Crédito). Devolve a lista guardada.
export const clientIcSave = (client, emails) => must(sb.rpc("leads_cliente_ic_guardar", { p_client: client, p_emails: emails }));
export const activeClients = () => must(sb.rpc("leads_clients_overview")).then((cs) => cs.filter((c) => c.leads_status === "ativo"));

// ---------- Pipeline
export const pipeline = ({ client, stage, label, q, mine, sort, dir = 1, offset = 0, limit = PAGE }) =>
  must(sb.rpc("leads_pipeline", {
    p_client: client || null, p_stage: stage || null, p_label: label || null, p_q: q || null,
    p_mine: !!mine, p_sort: sort, p_dir: dir, p_offset: offset, p_limit: limit,
  }));

export const pipelineCounts = ({ client, label, q, mine }) =>
  must(sb.rpc("leads_pipeline_counts", { p_client: client || null, p_label: label || null, p_q: q || null, p_mine: !!mine }))
    .then((rows) => Object.fromEntries(rows.map((r) => [r.stage_id, Number(r.n)])));

// O quadro inteiro num só pedido: contagens, a primeira página de cada etapa e (equipa OPERA) os números do topo.
export const pipelineBoard = ({ client, label, q, mine, sort, dir = 1, limit = PAGE, kpis = false }) =>
  must(sb.rpc("leads_pipeline_board", {
    p_client: client || null, p_label: label || null, p_q: q || null, p_mine: !!mine,
    p_sort: sort, p_dir: dir, p_limit: limit, p_kpis: kpis,
  })).then((r) => ({ counts: Object.fromEntries(Object.entries(r.counts).map(([k, n]) => [k, Number(n)])), cols: r.cols, kpis: r.kpis }));

export const pipelineKpis =(client) => must(sb.rpc("leads_pipeline_kpis", { p_client: client || null })).then((r) => r[0]);
// Tarefas do ecrã Hoje. Sem período: atrasadas, hoje e amanhã. Com período: até "to" (e desde "from", no personalizado).
export const today = (client, q, per = {}) => must(sb.rpc("leads_today", {
  p_client: client || null, p_q: q || null, ...(per.to ? { p_to: per.to } : {}), ...(per.from ? { p_from: per.from } : {}),
}));
export const search = (q) => must(sb.rpc("leads_search", { p_q: q }));
// Fila: as leads do gestor pela ordem certa (novas, hora marcada, follow ups, BD) e o resultado de cada chamada.
// Clientes internos (a própria OPERA) não entram na Fila.
export const internalClientIds = () => must(sb.from("clients").select("id").eq("leads_internal", true)).then((r) => r.map((c) => c.id));
// A fila pode passar das 1000 linhas (muitas leads de BD escolhidas): pede-se às páginas, como as candidatas.
export async function fila(client) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const page = await must(sb.rpc("leads_fila", { p_client: client || null }).range(from, from + 999));
    all.push(...page);
    if (page.length < 1000) return all;
  }
}
export const filaClientes = () => must(sb.rpc("leads_fila_clientes_resumo"));
export const filaClienteAtiva = (client, ativa) => must(sb.rpc("leads_fila_cliente_ativa", { p_client: client, p_ativa: ativa }));
// A API devolve no máximo 1000 linhas de cada vez: as leads de BD de um cliente pedem-se às páginas, até virem todas.
export async function filaBdCandidatas(client) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const page = await must(sb.rpc("leads_fila_bd_candidatas", { p_client: client, p_q: null }).range(from, from + 999));
    all.push(...page);
    if (page.length < 1000) return all;
  }
}
export const filaEscolher = (ids, escolher) => (ids.length ? must(sb.rpc("leads_fila_escolher", { p_leads: ids, p_escolher: escolher })) : Promise.resolve(0));
export const filaEtapas = () => must(sb.rpc("leads_fila_etapas"));
export const filaResultado = (leadId, resultado, quando, nota) => must(sb.rpc("leads_fila_resultado", {
  p_lead: leadId, p_resultado: resultado, p_quando: quando ? new Date(quando).toISOString() : null, p_nota: nota || null,
}));

// ---------- Lead
export const getLead = (id) =>
  must(sb.from("leads").select("*, client:clients(id,name,color), links:lead_label_links(label_id)").eq("id", id).maybeSingle());

export const leadEvents = (id) =>
  must(sb.from("lead_events").select("*, author:profiles!lead_events_author_id_fkey(full_name,email)")
    .eq("lead_id", id).order("created_at", { ascending: false }).limit(300));

export const leadTasks = (id) =>
  must(sb.from("lead_tasks").select("*, doer:profiles!lead_tasks_done_by_fkey(full_name)")
    .eq("lead_id", id).is("canceled_at", null).order("due_at"));

export const clientUsers = (clientId) =>
  must(sb.from("profiles").select("id,full_name,email").eq("client_id", clientId).eq("leads_status", "ativo")
    .in("leads_role", ["cliente_admin", "cliente"]).order("full_name"));

export const updateLead = (id, patch) => must(sb.from("leads").update(patch).eq("id", id).select("id"))
  .then((r) => { if (!r.length) throw new Error("Sem permissão para mudar esta lead."); });

export const createLead = (p) => must(sb.rpc("leads_create", { p }));
export const findDuplicate = (clientId, phone, email) =>
  must(sb.rpc("leads_find_duplicate", { p_client_id: clientId, p_phone: phone || null, p_email: email || null })).then((r) => r[0] || null);
// Time to Lead: minutos dentro do horário de trabalho (segunda a sexta, 9:30 às 18:30, sem feriados), como no Dashboard.
export const businessMinutes = (from, to) => must(sb.rpc("leads_business_minutes", { p_from: from, p_to: to })).then(Number);
export const registerCall = (id, meta = {}) => must(sb.rpc("leads_register_call", { p_lead_id: id, p_meta: meta }));

// ---------- CloudTalk (função leads-cloudtalk; as chaves ficam no servidor)
async function cloudtalk(payload, asBlob = false) {
  const { data: s } = await sb.auth.getSession();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/leads-cloudtalk`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${s.session?.access_token ?? ""}`,
    },
    body: JSON.stringify(payload),
  });
  if (res.status === 401) await sessionEnded();
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || "A CloudTalk não respondeu. Tenta outra vez.");
  }
  return asBlob ? res.blob() : res.json();
}

// Ligar: pela CloudTalk quando está configurada; senão pelo telefone, como antes. Devolve "cloudtalk" ou "telefone".
export async function callLead(lead) {
  const r = await cloudtalk({ action: "call", lead_id: lead.id });
  if (r.configured) return "cloudtalk";
  window.location.href = `tel:${lead.phone}`;
  await registerCall(lead.id, { via: "telefone" });
  return "telefone";
}
// Modo Power da Fila: a última chamada feita a uma lead que JÁ ACABOU. O registo nasce quando se manda ligar, ainda sem
// resultado; só quando a chamada acaba é que o webhook da CloudTalk lhe junta o call_id e se foi atendida. As chamadas
// recebidas ficam de fora: não são o resultado da chamada que o Power fez.
export const ultimaChamada = (leadId) => must(sb.from("lead_events").select("id, created_at, meta").eq("lead_id", leadId).eq("type", "call")
  .not("meta->>call_id", "is", null).is("meta->>direction", null)
  .order("created_at", { ascending: false }).limit(1)).then((r) => r[0] || null);
// Pausas com motivo (modo Power): abrir regista o início; retomar regista o fim.
export const pausaAbrir = (motivo) => must(sb.from("lead_pausas").insert({ motivo }).select("id").single()).then((r) => r.id);
export const pausaFechar = (id) => must(sb.from("lead_pausas").update({ fim: new Date().toISOString() }).eq("id", id));
// Utilização do Power: sessão (ligar, sinal de vida, desligar) e as chamadas que ele fez.
export const powerAbrir = () => must(sb.rpc("leads_power_abrir"));
export const powerSinal = (id, falha = false) => must(sb.rpc("leads_power_sinal", { p_id: id, p_falha: falha }));
export const powerFechar = (id, motivo) => must(sb.rpc("leads_power_fechar", { p_id: id, p_motivo: motivo }));
export const powerChamada = (id, leadId) => must(sb.rpc("leads_power_chamada", { p_id: id, p_lead_id: leadId }));
export const callRecording = (callId) => cloudtalk({ action: "recording", call_id: callId }, true);
export const callAnalysis = (callId) => cloudtalk({ action: "ci", call_id: callId });
// Nota da chamada escrita pelo Claude a partir da transcrição (pede outra vez, mesmo que já exista).
export const callNote = (callId) => cloudtalk({ action: "nota", call_id: callId });
export const eraseSubject = (id) => must(sb.rpc("leads_erase_subject", { p_lead_id: id, p_confirm: "APAGAR" }));

export const toggleLabel = (leadId, labelId, on) => on
  ? must(sb.from("lead_label_links").insert({ lead_id: leadId, label_id: labelId }))
  : must(sb.from("lead_label_links").delete().eq("lead_id", leadId).eq("label_id", labelId));

export const addTask = async (leadId, type, dueAt, note) => {
  const { data: s } = await sb.auth.getUser();
  return must(sb.from("lead_tasks").insert({ lead_id: leadId, type, due_at: new Date(dueAt).toISOString(), note: note || null, created_by: s.user.id }));
};
export const completeTask = (taskId) => must(sb.from("lead_tasks").update({ done_at: new Date().toISOString() }).eq("id", taskId));
// Adiar 1 dia: a tarefa sem hora continua sem hora (no dia seguinte, mesmo com mudança de hora de verão).
export const snoozeTask = (task) => {
  const base = new Date(Math.max(new Date(task.due_at), Date.now()) + 864e5);
  const due = isAllDay(task.due_at) ? dueFrom(localInput(base).slice(0, 10), "") : base.toISOString();
  return must(sb.from("lead_tasks").update({ due_at: due }).eq("id", task.id));
};
export const updateTask = (taskId, { type, due, note }) =>
  must(sb.from("lead_tasks").update({ type, due_at: due, note: note || null }).eq("id", taskId).select("id"))
    .then((r) => { if (!r.length) throw new Error("Sem permissão para mudar esta tarefa."); });
export const deleteTask = (taskId) => must(sb.from("lead_tasks").delete().eq("id", taskId));
// Não feita: sai das tarefas em aberto e fica no histórico da lead ("Reunião não feita", com o dia e a hora).
export const taskNotDone = (taskId) => must(sb.rpc("leads_task_not_done", { p_task_id: taskId }));

export const addNote = async (leadId, body, pinned, title = "Nota") => {
  const { data: s } = await sb.auth.getUser();
  return must(sb.from("lead_events").insert({ lead_id: leadId, type: "note", title, body, pinned, author_id: s.user.id }));
};
export const updateEvent = (id, patch) => must(sb.from("lead_events").update(patch).eq("id", id).select("id"))
  .then((r) => { if (!r.length) throw new Error("Só podes editar as tuas notas."); });

// ---------- Etapas e etiquetas
export const createStage = (row) => must(sb.from("lead_stages").insert(row));
// Mudar e apagar etapas: o RLS só deixa mexer nas etapas que não são base (a OPERA em todas, o cliente nas suas).
export const updateStage = (id, patch) => must(sb.from("lead_stages").update(patch).eq("id", id).select("id"))
  .then((r) => { if (!r.length) throw new Error("Sem permissão para mudar esta etapa."); });
export const deleteStage = async (id) => {
  const { data, error } = await sb.from("lead_stages").delete().eq("id", id).select("id");
  if (error?.code === "23503") throw new Error("Esta etapa tem leads. Muda-as para outra etapa antes de a apagar.");
  if (error) throw error;
  if (!data.length) throw new Error("Sem permissão para apagar esta etapa.");
};
export const createLabel = (name, color, clientId) => must(sb.from("lead_labels").insert({ name, color, client_id: clientId }));
export const updateLabel = (id, patch) => must(sb.from("lead_labels").update(patch).eq("id", id));
export const deleteLabel = (id) => must(sb.from("lead_labels").delete().eq("id", id));
export const labelUsage = () => must(sb.from("lead_label_links").select("label_id"))
  .then((rows) => rows.reduce((m, r) => ({ ...m, [r.label_id]: (m[r.label_id] || 0) + 1 }), {}));

// ---------- Conversas entre a OPERA e cada cliente (só texto; mudar ou apagar nos primeiros 15 minutos)
export const EDIT_WINDOW_MS = 15 * 60 * 1000;
export const conversations = () => must(sb.rpc("leads_conversations"));
export const conversation = (clientId, before = null, limit = 50) =>
  must(sb.rpc("leads_conversation", { p_client_id: clientId, p_before: before, p_limit: limit })).then((r) => r.reverse());
export const sendMessage = (clientId, body, leadId = null, audio = null) =>
  must(sb.rpc("leads_message_send", {
    p_client_id: clientId, p_body: body || null, p_lead_id: leadId,
    p_audio_path: audio?.path ?? null, p_audio_seconds: audio?.seconds ?? null,
  }));
// Mensagens de voz: ficheiro privado na pasta do cliente; ouve-se com um link assinado que dura uma hora.
export const VOICE_MAX_SECONDS = 300;
const VOICE_EXT = { "audio/webm": "webm", "audio/mp4": "mp4", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/aac": "aac" };
export async function uploadVoice(clientId, blob) {
  const type = (blob.type || "audio/webm").split(";")[0];
  const ext = VOICE_EXT[type];
  if (!ext) throw new Error("Este browser grava num formato que não é aceite. Experimenta o Chrome ou o Safari.");
  const path = `${clientId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from("conversas").upload(path, blob, { contentType: type, upsert: false });
  if (error) throw new Error("Não foi possível guardar a gravação. Tenta outra vez.");
  return path;
}
export const voiceUrl = (path) => sb.storage.from("conversas").createSignedUrl(path, 3600).then(({ data, error }) => {
  if (error) throw error;
  return data.signedUrl;
});
export const editMessage = (id, body) => must(sb.rpc("leads_message_edit", { p_id: id, p_body: body }));
export const deleteMessage = (id) => must(sb.rpc("leads_message_delete", { p_id: id }));
export const markConversationRead = (clientId) => must(sb.rpc("leads_conversation_mark_read", { p_client_id: clientId }));
// Leads que se podem juntar a uma mensagem: do mesmo cliente, em qualquer etapa (o cliente só vê as suas).
export const attachableLeads = (clientId, q) => {
  let query = sb.from("leads").select("id,name,stage_id").eq("client_id", clientId).eq("anonymized", false)
    .order("updated_at", { ascending: false }).limit(20);
  const term = (q || "").replace(/[%_,()*\\]/g, " ").trim();
  if (term) query = query.ilike("name", `%${term}%`);
  return must(query);
};
export const exportConversation = (clientId) => must(sb.rpc("leads_messages_export", { p_client_id: clientId }));

// ---------- Tempo real: avisa quando muda alguma coisa nas leads que quem está na sessão pode ver.
// O tempo real filtra pelas regras de acesso com a sessão do momento em que se liga. Logo a seguir à verificação em
// dois passos, a ligação ainda pode ter a sessão anterior (sem os dois passos) e a equipa OPERA não receberia nada:
// por isso entrega-se primeiro a sessão atual e volta-se a ligar quando a sessão muda.
// Lead nova: entrou por uma entrada automática (Meta, portais), ou já existia e fez um novo pedido, e ainda ninguém
// lhe pegou. É o campo new_at (a base de dados apaga-o no primeiro contacto). Igual ao is_new do pipeline.
export const isAutoNewLead = (l) => !!l && !!l.new_at && !l.anonymized;
export const countNewLeads = () => sb.from("leads").select("id", { count: "exact", head: true })
  .not("new_at", "is", null).eq("anonymized", false).then((r) => r.count ?? 0);

export function subscribeChanges(onChange) {
  let ch = null;
  let stopped = false;
  const connect = async () => {
    const { data } = await sb.auth.getSession();
    if (stopped) return;
    if (data.session) await sb.realtime.setAuth(data.session.access_token);
    const again = !!ch;
    if (ch) await sb.removeChannel(ch);
    ch = sb.channel(`leads-${Math.random().toString(36).slice(2)}`);
    for (const table of ["leads", "lead_tasks", "lead_events", "lead_label_links", "client_messages", "client_message_reads"]) {
      ch.on("postgres_changes", { event: "*", schema: "public", table }, (payload) => onChange(table, payload));
    }
    // Ao voltar a ligar, pede os dados outra vez: o que mudou entretanto não se perde.
    ch.subscribe((status) => { if (status === "SUBSCRIBED" && again) onChange("*"); });
  };
  connect();
  const { data: auth } = sb.auth.onAuthStateChange((event) => {
    if (event === "MFA_CHALLENGE_VERIFIED" || event === "TOKEN_REFRESHED" || event === "SIGNED_IN") setTimeout(connect, 0);
  });
  return () => { stopped = true; auth.subscription.unsubscribe(); if (ch) sb.removeChannel(ch); };
}

// ---------- WhatsApp (reativação; ecrã só para admin). Os segredos da Meta ficam no servidor.
export const waPainel = () => must(sb.rpc("wa_painel"));
export const waPrevisao = (client) => must(sb.rpc("wa_previsao", { p_client: client }));
export const waClienteDefinir = (client, p) => must(sb.rpc("wa_cliente_definir", { p_client: client, p }));
export const waDefinicoesGuardar = (p) => must(sb.rpc("wa_definicoes_guardar", { p }));
export const waLigar = (live) => must(sb.rpc("wa_ligar", { p_live: live }));
export const waFilaHoje = () => must(sb.rpc("wa_fila_hoje"));
export const waMetricas = (de, ate) => must(sb.rpc("wa_metricas", { p_de: de, p_ate: ate }));
export const waBloquear = (lead, bloquear) => must(sb.rpc("wa_bloquear", { p_lead: lead, p_bloquear: bloquear }));
export const waContactos = (client, period, from, to) =>
  must(sb.rpc("wa_contactos", { p_client: client || null, p_period: period, p_from: from || null, p_to: to || null }));
export async function waMeta(action) {
  const { data: s } = await sb.auth.getSession();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/wa_send_batch`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${s.session?.access_token ?? ""}`,
    },
    body: JSON.stringify({ action }),
  });
  if (res.status === 401) await sessionEnded();
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || "A função do WhatsApp não respondeu. Tenta outra vez.");
  return body;
}

// Datas em que as reuniões da Closer passam para o administrador (módulo Equipa).
export const coberturasDaAgenda = () => must(sb.rpc("equipa_agenda_coberturas"));
