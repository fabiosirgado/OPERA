import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addNote, addTask, businessMinutes, updateTask, clientUsers, completeTask, deleteTask, taskNotDone, eraseSubject, getLead, leadEvents, leadTasks,
  callAnalysis, callLead, callNote, callRecording, snoozeTask, toggleLabel, updateEvent, updateLead, waBloquear,
} from "../lib/leadsApi.js";
import { exportSubject } from "../lib/exportSubject.js";
import {
  LABEL_COLORS, OBJETIVOS, QUALIFIED_POSITION, QUAL_FIELDS, TASK_TYPES, objetivoTipos, dueFrom, dueParts, fmtDur, fmtRel, waLink,
} from "../lib/format.js";
import { Modal, useAction, useToast } from "../ui/feedback.jsx";
import { ClientTag, Icon, LabelTags, TaskTag } from "../ui/bits.jsx";
import LeadMatchPanel from "./LeadMatchPanel.jsx";
import { DesqPanel, MeetingPanel, OutcomePanel, SaMeetingPanel, SettingQualPanel, useCoberturas } from "./SettingLeadPanels.jsx";

const EVENT_ICON = {
  call: ["TEL", "#DCE8FF", "#1E3A8A"], note: ["NOTA", "#FEF3C7", "#78350F"], auto: ["AUTO", "#ECE3FB", "#5B21B6"],
  stage: ["ETAPA", "#E8F8EF", "#14532D"], act: ["FEITO", "#F1F5F9", "#334155"],
};
const OUTCOMES = ["Não atendeu", "Pediu para ligar mais tarde", "Número errado", "Sem interesse", "Marcou visita"];

function presetTime(key) {
  const n = Date.now();
  if (key === "3h") return n + 3 * 3600e3;
  if (key === "3d") return n + 3 * 864e5;
  if (key === "tom") { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0); return d.getTime(); }
  return n + 3600e3;
}
// Formulário de tarefa: tipo, dia, hora (opcional) e nota.
const newTask = (ms = Date.now() + 3600e3, extra = {}) => ({ type: "call", ...dueParts(ms), note: "", ...extra });

function TaskFields({ form, set }) {
  return (
    <>
      <div className="chips" role="group" aria-label="Tipo de tarefa">
        {Object.entries(TASK_TYPES).map(([k, v]) => (
          <button key={k} type="button" className={`btn xs ${form.type === k ? "on" : ""}`} aria-pressed={form.type === k}
            onClick={() => set({ ...form, type: k })}>{v}</button>
        ))}
      </div>
      <div className="g2">
        <label className="f">Dia<input type="date" value={form.date} onChange={(e) => set({ ...form, date: e.target.value })} /></label>
        <label className="f">Hora <span style={{ fontWeight: 400, color: "var(--mute)" }}>(opcional)</span>
          <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input type="time" value={form.time} onChange={(e) => set({ ...form, time: e.target.value })} style={{ flex: 1 }} />
            {form.time && <button type="button" className="link" onClick={() => set({ ...form, time: "" })}>Sem hora</button>}
          </span>
        </label>
      </div>
      <label className="f">Nota da tarefa<input value={form.note} onChange={(e) => set({ ...form, note: e.target.value })}
        placeholder={form.type === "meeting" ? "Ex.: Reunião por videochamada" : form.type === "followup" ? "Ex.: Enviar imóveis" : "Ex.: Ligar de novo"} /></label>
    </>
  );
}

// Estado do WhatsApp da lead (reativação), como aparece na ficha.
const WA_ESTADO = {
  enviada: "mensagem enviada", entregue: "mensagem entregue", lida: "mensagem lida", respondeu_sim: "respondeu sim",
  respondeu_mais_tarde: "respondeu mais tarde", respondeu_ja_nao: "já não procura", nao_contactar: "não contactar",
  respondeu_texto: "respondeu por escrito", falhou: "entrega falhou", sem_resposta: "sem resposta",
  reativada_sem_contacto: "reativada sem contacto", so_fim_de_semana: "só fim de semana",
};

// Ficha da lead. ctx: { me, opera, stages, labels, clients, onChanged, onOpenLabels }
// Na Fila a ficha aparece dentro do ecrã, sem janela por cima (inline).
function Inline({ title, children }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {typeof title === "string" ? <h2 style={{ margin: 0 }}>{title}</h2> : <div style={{ fontSize: 22, fontWeight: 700, minWidth: 0 }}>{title}</div>}
      {children}
    </div>
  );
}

export default function LeadModal({ id, ctx, onClose, inline = false }) {
  const Frame = inline ? Inline : Modal;
  const { me, opera, stages, labels, clients } = ctx;
  const [lead, setLead] = useState(null);
  const [events, setEvents] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [users, setUsers] = useState([]);
  const [tForm, setTForm] = useState(() => newTask());
  const [editTask, setEditTask] = useState(null);
  const [note, setNote] = useState({ body: "", pinned: false });
  const [editing, setEditing] = useState(null);
  const [audio, setAudio] = useState({});
  const [firstCallMin, setFirstCallMin] = useState(null);
  const [run, busy] = useAction();
  const [desqOpen, setDesqOpen] = useState(false);
  const coberturas = useCoberturas();
  const meetingRef = useRef(null);
  const toast = useToast();

  // onClose fica numa referência: quem abre a ficha (a Fila, por exemplo) pode passar uma função nova a cada desenho,
  // e isso não pode voltar a pedir os dados da lead (era o que tornava o Leads lento com a Fila aberta).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const load = useCallback(async () => {
    const [l, e, t] = await Promise.all([getLead(id), leadEvents(id), leadTasks(id)]);
    if (!l) { toast("Esta lead já não está disponível."); onCloseRef.current(); return; }
    setLead(l); setEvents(e); setTasks(t);
  }, [id, toast, opera]);
  // A equipa do cliente e o tempo até à primeira chamada quase nunca mudam: só se pedem ao abrir a ficha ou quando
  // o cliente ou a primeira chamada mudam, e não a cada mudança na lead.
  const clientId = lead?.client_id, criada = lead?.created_at, primeira = lead?.first_call_at;
  useEffect(() => {
    if (!clientId) return undefined;
    let vivo = true;
    clientUsers(clientId).then((u) => vivo && setUsers(u)).catch(() => vivo && setUsers([]));
    return () => { vivo = false; };
  }, [clientId]);
  useEffect(() => {
    setFirstCallMin(null);
    if (!opera || !primeira) return undefined;
    let vivo = true;
    businessMinutes(criada, primeira).then((m) => vivo && setFirstCallMin(m)).catch(() => {});
    return () => { vivo = false; };
  }, [opera, criada, primeira]);
  useEffect(() => { load().catch((e) => toast(e.message)); }, [load, toast]);
  // Atualiza sozinha quando alguém mexe nesta lead (tempo real). Só quando a mudança é nesta lead,
  // e não ao abrir (aí já carrega acima).
  const seenVersion = useRef(ctx.version);
  useEffect(() => {
    if (ctx.version === seenVersion.current) return;
    seenVersion.current = ctx.version;
    const ch = ctx.changedLeads;
    if (!ch || ch.has("*") || ch.has(id)) load().catch(() => {});
  }, [ctx.version, ctx.changedLeads, id, load]);

  const stageById = useMemo(() => Object.fromEntries(stages.map((s) => [s.id, s])), [stages]);
  const cur = lead && stageById[lead.stage_id];
  // A ficha pode abrir antes das etapas (link ?lead= de um email): espera por elas em vez de falhar.
  if (!lead || !cur) return <Frame title="A carregar…" onClose={onClose} wide><div className="empty">A carregar…</div></Frame>;

  // Setting B2B: etapas com os nomes de setting, sem "Nova lead imóveis", e as regras da reunião e do motivo.
  const setting = ctx.setting.isSetting(lead.client_id);
  const cols = ctx.setting.stagesFor(lead.client_id);
  const sources = ctx.setting.ownSources(lead.client_id);
  const ci = cols.findIndex((s) => s.id === lead.stage_id);
  const openTasks = tasks.filter((t) => !t.done_at);
  const pins = events.filter((e) => e.pinned);
  const labelIds = lead.links.map((x) => x.label_id);
  const after = async (fn, ok) => { const r = await run(fn, ok); if (r) { await load(); ctx.onChanged(); } return r; };

  const save = (patch) => after(() => updateLead(lead.id, patch));
  const moveTo = (s) => {
    if (s.id === lead.stage_id) return;
    if (s.key === "desq") { setDesqOpen(true); return; }
    if (setting && s.key === "qualificada") {
      toast("Para agendar, preenche os dados da reunião e carrega em Agendar reunião.");
      meetingRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    after(() => updateLead(lead.id, { stage_id: s.id }),
      s.key === "qualificada" && cur.position < QUALIFIED_POSITION ? (opera ? `Lead qualificada. ${lead.client.name} vai ser avisado.` : "Lead qualificada.") : `Movida para ${s.name}`);
  };
  const changeClient = (clientId) => {
    const patch = { client_id: clientId, owner_user_id: null };
    if (cur.client_id) patch.stage_id = stages.find((s) => s.key === "qualificada").id;
    after(() => updateLead(lead.id, patch), "Cliente alterado");
  };
  const call = () => after(() => callLead(lead),
    (via) => (via === "cloudtalk" ? `A CloudTalk vai ligar-te primeiro e depois a ${lead.name}` : `A ligar a ${lead.name}`));
  // Gravação da CloudTalk: só a equipa OPERA a ouve, e fica no registo de atividade.
  const listen = (callId) => run(async () => {
    const blob = await callRecording(callId);
    setAudio((a) => ({ ...a, [callId]: URL.createObjectURL(blob) }));
  });
  // Resumo e transcrição da CloudTalk: chegam sozinhos; o botão só volta a pedir quando ainda não chegaram.
  const fetchAnalysis = (callId) => after(async () => {
    const r = await callAnalysis(callId);
    if (r.status !== "processado") throw new Error(r.status === "ignorado" && r.motivo?.includes("chave")
      ? r.motivo : "A CloudTalk ainda não tem o resumo desta chamada. Tenta daqui a uns minutos.");
  }, "Resumo da chamada atualizado");
  const rewriteNote = (callId) => after(() => callNote(callId), "Resumo da chamada escrito de novo");
  const qualSave = (field, value) => {
    const q = { ...lead.qualification };
    if (value.trim()) q[field] = value.trim(); else delete q[field];
    save({ qualification: q });
  };
  const toggleObjetivo = (o) => {
    const cur = objetivoTipos(lead.qualification.Objetivo);
    qualSave("Objetivo", OBJETIVOS.filter((x) => (x === o ? !cur.includes(x) : cur.includes(x))).join(", "));
  };
  const chip = (o) => {
    setNote((n) => ({ ...n, body: n.body ? `${n.body}. ${o}` : o }));
    if (o === "Não atendeu" || o === "Pediu para ligar mais tarde") {
      setTForm(newTask(Date.now() + (o === "Não atendeu" ? 3 : 24) * 3600e3, { note: "Ligar de novo" }));
      toast("Sugestão: cria a chamada seguinte nas tarefas");
    }
    if (o === "Marcou visita") setTForm((t) => ({ ...t, type: "meeting", note: "Visita" }));
  };
  const saveNote = () => {
    if (!note.body.trim()) return toast("Escreve a nota primeiro");
    const isCall = /atendeu|ligar mais tarde|número errado/i.test(note.body);
    after(() => addNote(lead.id, note.body.trim(), note.pinned, isCall ? "Resultado da chamada" : "Nota"), "Nota guardada")
      .then((ok) => ok && setNote({ body: "", pinned: false }));
  };
  const saveTask = () => {
    if (!tForm.date) return toast("Escolhe o dia");
    const due = dueFrom(tForm.date, tForm.time);
    after(() => addTask(lead.id, tForm.type, due, tForm.note.trim()), `${TASK_TYPES[tForm.type]} marcada para ${fmtRel(due)}`)
      .then((ok) => ok && setTForm(newTask()));
  };
  const saveEdit = () => {
    if (!editTask.date) return toast("Escolhe o dia");
    const due = dueFrom(editTask.date, editTask.time);
    after(() => updateTask(editTask.id, { type: editTask.type, due, note: editTask.note.trim() }), "Tarefa atualizada")
      .then((ok) => ok && setEditTask(null));
  };
  const erase = () => {
    if (prompt(`Apagar os dados pessoais de ${lead.name}? Não se pode desfazer. Escreve APAGAR para confirmar.`) !== "APAGAR") return;
    after(() => eraseSubject(lead.id), "Dados pessoais apagados");
  };

  // Histórico: eventos e tarefas concluídas, do mais recente para o mais antigo.
  const timeline = [
    ...events.map((e) => ({ ...e, when: e.created_at, kind: e.type })),
    ...tasks.filter((t) => t.done_at).map((t) => ({
      id: `t${t.id}`, kind: "act", when: t.done_at, title: `${TASK_TYPES[t.type]} concluída`, body: t.note,
      author: t.doer,
    })),
  ].sort((a, b) => new Date(b.when) - new Date(a.when));
  const eventTitle = (e) => {
    if (e.kind === "stage") return "Mudou de etapa";
    if (e.kind === "whatsapp") {
      const estado = { sent: "enviada", delivered: "entregue", read: "lida", failed: "falhou" }[e.meta?.estado];
      return `${e.title || "WhatsApp"}${e.meta?.direcao === "out" && estado ? ` · ${estado}` : ""}`;
    }
    if (e.kind === "call") {
      const m = e.meta || {};
      return `Chamada${m.answered === true ? " atendida" : m.answered === false ? " não atendida" : ""}${m.duration_s ? ` · ${fmtDur(m.duration_s / 60)}` : ""}`;
    }
    return e.title || "Nota";
  };
  const eventBody = (e) => e.kind === "stage"
    ? `${stageById[e.from_stage_id] ? ctx.setting.stageName(stageById[e.from_stage_id], lead.client_id) : "Etapa apagada"} → ${stageById[e.to_stage_id] ? ctx.setting.stageName(stageById[e.to_stage_id], lead.client_id) : "Etapa apagada"}`
    : e.body;
  // Sem autor: escrito pelo sistema (entradas automáticas, CloudTalk, avisos). Com autor apagado: alguém da OPERA.
  const author = (e) => e.author ? (e.author.full_name || e.author.email) : (!e.author_id ? "Automático" : "Equipa OPERA");
  const canEdit = (e) => e.kind === "note" && (opera || e.author_id === me);

  return (
    <Frame wide onClose={onClose} title={
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div className="tags">
          <ClientTag name={lead.client.name} color={lead.client.color} />
          {lead.source && <span className="src">Origem: {lead.source}</span>}
          {cur.key === "desq" && lead.desq_reason && <span className="tag" style={{ background: "#FEE2E2", color: "#B91C1C" }}>Motivo: {lead.desq_reason}</span>}
          {lead.buy_and_sell && <span className="tag" style={{ background: "#DCFCE7", color: "#166534" }}>Compra e venda</span>}
          {opera && lead.wa_status && lead.wa_status !== "nao_enviada" && <span className="src">WhatsApp: {WA_ESTADO[lead.wa_status] ?? lead.wa_status}</span>}
          <span style={{ fontSize: 12, color: "var(--mute)", fontWeight: 400 }}>
            Entrou {fmtRel(lead.created_at)}{opera && firstCallMin != null && ` · Time to Lead ${fmtDur(firstCallMin)}`}
          </span>
        </div>
        <span>{lead.name}</span>
        <LabelTags ids={labelIds} labels={labels} />
      </div>}>
      {pins.length > 0 && (
        <div className="banner pin" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {pins.map((p) => (
            <div key={p.id} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <Icon.pin />
              <span style={{ flex: 1, whiteSpace: "pre-line" }}>{p.body}
                <span style={{ fontSize: 12, opacity: 0.75 }}> · {author({ ...p, kind: p.type })}, {fmtRel(p.created_at)}</span></span>
              {canEdit({ ...p, kind: p.type }) && <button type="button" className="link" onClick={() => after(() => updateEvent(p.id, { pinned: false }), "Nota desafixada")}>Desafixar</button>}
            </div>
          ))}
        </div>
      )}

      {lead.do_not_contact && (
        <div className="banner orange" role="alert" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
          <span style={{ flex: 1, minWidth: 220 }}><b>Pediu para não ser contactado.</b> Não ligar nem enviar mensagens a esta lead.</span>
          {opera && <button type="button" className="link" disabled={busy}
            onClick={() => window.confirm("Desbloquear esta lead? Só se ela pediu para voltar a ser contactada.") && after(() => waBloquear(lead.id, false), "Lead desbloqueada")}>Desbloquear</button>}
        </div>
      )}
      <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="row">
          {opera && <button type="button" className="btn primary" disabled={busy || !lead.phone || lead.anonymized || lead.do_not_contact} onClick={call}
            aria-describedby={!lead.phone && !lead.anonymized ? "sem-telefone" : undefined}><Icon.phone />Ligar</button>}
          {opera && !lead.phone && !lead.anonymized && (
            <span id="sem-telefone" style={{ fontSize: 13, color: "var(--mute)" }}>Sem telemóvel: escreve-o em Contacto para poder ligar.</span>
          )}
          {opera && !lead.do_not_contact && !lead.anonymized && (
            <button type="button" className="link" style={{ marginLeft: "auto", fontSize: 12 }} disabled={busy}
              onClick={() => window.confirm("Marcar como não contactar? Deixa de receber chamadas e mensagens, e as tarefas em aberto são canceladas.")
                && after(() => waBloquear(lead.id, true), "Marcada como não contactar")}>Não contactar</button>
          )}
          {lead.phone && <a className="btn" href={waLink(lead.phone)} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
          {lead.email && <a className="btn" href={`mailto:${lead.email}`}>Email</a>}
          {opera && (
            <label className="f" style={{ flexDirection: "row", alignItems: "center", gap: 8, marginLeft: "auto" }}>Cliente
              <select value={lead.client_id} onChange={(e) => changeClient(e.target.value)} style={{ minHeight: 40 }} disabled={busy}>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="stagesBar" role="group" aria-label="Etapa da lead">
          {cols.map((s, i) => (
            <button key={s.id} type="button" className={i < ci ? "past" : i === ci ? "cur" : ""} aria-pressed={i === ci}
              disabled={busy || lead.anonymized} onClick={() => moveTo(s)}>{s.name}</button>
          ))}
        </div>
      </div>

      <div className="det">
        <aside>
          <div className="panel">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3>Etiquetas</h3>
              {opera && <button type="button" className="link" onClick={() => ctx.onOpenLabels(lead.client_id)}>Gerir etiquetas</button>}
            </div>
            <div className="chips" style={{ marginTop: 10 }} role="group" aria-label="Etiquetas da lead">
              {labels.filter((x) => x.client_id === lead.client_id).map((x) => {
                const on = labelIds.includes(x.id);
                const [bg, fg] = LABEL_COLORS[x.color] || LABEL_COLORS.cinzento;
                return (
                  <button key={x.id} type="button" className="chip" aria-pressed={on} disabled={busy}
                    onClick={() => after(() => toggleLabel(lead.id, x.id, !on))}
                    style={on ? { background: bg, color: fg, borderColor: fg, fontWeight: 600 } : undefined}>{on ? "✓ " : ""}{x.name}</button>
                );
              })}
            </div>
          </div>
          <div className="panel"><h3>Contacto</h3>
            {[["phone", "Telemóvel"], ["email", "Email"], ["interest", setting ? "Interesse" : "Interesse ou imóvel"], ["name", "Nome"], ["referrer", "Referenciador"]].map(([f, label]) => (
              <label key={f} className="kv"><span>{label}</span>
                <input defaultValue={lead[f] || ""} key={`${f}-${lead.updated_at}`}
                  onBlur={(e) => e.target.value.trim() !== (lead[f] || "") && save({ [f]: e.target.value.trim() || (f === "name" ? lead.name : null) })} /></label>
            ))}
            {sources && !lead.anonymized && (
              <label className="kv"><span>Origem</span>
                <select value={lead.source || ""} disabled={busy} onChange={(e) => after(() => updateLead(lead.id, { source: e.target.value }), "Origem alterada")}>
                  {!sources.includes(lead.source || "") && <option value={lead.source || ""}>{lead.source || "Por definir"}</option>}
                  {sources.map((s) => <option key={s} value={s}>{s}</option>)}
                </select></label>
            )}
          </div>
          {desqOpen && cur.key !== "desq" && (
            <DesqPanel lead={lead} reasons={ctx.setting.desqReasons(lead.client_id)} desqId={stages.find((s) => s.key === "desq").id}
              busy={busy} after={(fn, ok) => after(fn, ok).then((r) => { if (r) setDesqOpen(false); return r; })} onCancel={() => setDesqOpen(false)} />
          )}
          {setting && cur.key === "qualificada" && lead.meeting_at && (
            <OutcomePanel lead={lead} outcomeStage={(o) => ctx.setting.outcomeStage(lead.client_id, o)} busy={busy} after={after} />
          )}
          {setting && !lead.anonymized && (
            <MeetingPanel key={`${lead.id}-${lead.updated_at}`} lead={lead} stage={cur} qualificadaId={stages.find((s) => s.key === "qualificada").id}
              busy={busy} after={after} refEl={meetingRef} toast={toast} clientName={lead.client.name}
              bookingUrl={ctx.setting.bookingUrl(lead.client_id)} hosts={ctx.setting.hosts(lead.client_id)} coberturas={coberturas} />
          )}
          {!setting && !lead.anonymized && !ctx.setting.isInternal(lead.client_id) && (
            <SaMeetingPanel key={`sa-${lead.id}-${lead.updated_at}`} lead={lead} busy={busy} after={after} toast={toast}
              clientName={lead.client.name} bookingUrl={ctx.setting.bookingUrl(lead.client_id)} hosts={ctx.setting.hosts(lead.client_id)} coberturas={coberturas} />
          )}
          {setting ? <SettingQualPanel lead={lead} fields={ctx.setting.qualFields(lead.client_id)} busy={busy} onSave={qualSave} /> : (
          <div className="panel">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3>Qualificação</h3>
              <span className="tag" style={{ background: "var(--greenSoft)", color: "var(--greenText)" }}>
                {QUAL_FIELDS.filter((q) => lead.qualification[q]).length} de {QUAL_FIELDS.length}</span>
            </div>
            <div className="kv"><span>Objetivo</span>
              <div className="pills" role="group" aria-label="Objetivo (pode escolher vários)">
                {OBJETIVOS.map((o) => {
                  const on = objetivoTipos(lead.qualification.Objetivo).includes(o);
                  return <button key={o} type="button" className={`pill ${on ? "on" : ""}`} aria-pressed={on} disabled={busy}
                    onClick={() => toggleObjetivo(o)}>{o}</button>;
                })}
              </div></div>
            {QUAL_FIELDS.filter((q) => q !== "Objetivo").map((q) => (
              <label key={q} className="kv"><span>{q}</span>
                <input defaultValue={lead.qualification[q] || ""} key={`${q}-${lead.updated_at}`}
                  placeholder={q === "Budget" ? "Ex.: 400 000 €" : "Por perguntar"}
                  onBlur={(e) => e.target.value.trim() !== (lead.qualification[q] || "") && qualSave(q, e.target.value)} /></label>
            ))}
          </div>
          )}
          {!setting && !lead.anonymized && !ctx.setting.isInternal(lead.client_id) && <LeadMatchPanel lead={lead} ctx={ctx} />}
          <div className="panel"><h3>Responsável no cliente</h3>
            <label className="f" style={{ marginTop: 10 }}><span className="vh">Responsável</span>
              <select value={lead.owner_user_id || ""} disabled={busy} onChange={(e) => save({ owner_user_id: e.target.value || null })}>
                <option value="">Todos os utilizadores do cliente</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.full_name || u.email}</option>)}
              </select>
            </label>
            <span className="sub" style={{ margin: "6px 0 0", fontSize: 12 }}>{setting ? "Quem recebe o aviso quando a reunião é agendada." : "Quem recebe o aviso quando a lead fica qualificada."}</span>
          </div>
          {opera && !setting && cur.position < QUALIFIED_POSITION && !lead.anonymized && (
            <button type="button" className="btn green" disabled={busy} onClick={() => moveTo(stages.find((s) => s.key === "qualificada"))}>
              Marcar qualificada e avisar cliente</button>
          )}
          {opera && !lead.anonymized && (
            <details className="panel">
              <summary style={{ cursor: "pointer", fontWeight: 600, minHeight: 28 }}>Dados pessoais (RGPD)</summary>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                <span className="sub" style={{ margin: 0, fontSize: 12 }}>Para pedidos do titular: acesso aos seus dados ou apagamento.</span>
                <button type="button" className="btn sm" disabled={busy} onClick={() => run(() => exportSubject(lead, events, tasks, labels), "Dados exportados")}>Exportar dados desta pessoa</button>
                <button type="button" className="btn sm" disabled={busy} onClick={erase} style={{ color: "#B91C1C" }}>Apagar a pedido do titular</button>
              </div>
            </details>
          )}
          {cur.key !== "desq" && !lead.anonymized && (
            <button type="button" className="btn" disabled={busy} style={{ color: "#B91C1C" }}
              onClick={() => moveTo(stages.find((s) => s.key === "desq"))}>Desqualificar</button>
          )}
        </aside>

        <section>
          <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3>Tarefas</h3><span className="sub" style={{ margin: 0, fontSize: 12 }}>{openTasks.length} em aberto</span>
            </div>
            {openTasks.length ? openTasks.map((t) => editTask?.id === t.id ? (
              <div key={t.id} className="task" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
                <TaskFields form={editTask} set={setEditTask} />
                <div className="actions">
                  <button type="button" className="btn sm" onClick={() => setEditTask(null)}>Cancelar</button>
                  <button type="button" className="btn sm primary" disabled={busy} onClick={saveEdit}>Guardar</button>
                </div>
              </div>
            ) : (
              <div key={t.id} className="task">
                <span className={`when ${new Date(t.due_at) < Date.now() ? "late" : ""}`}>{fmtRel(t.due_at)}</span>
                <TaskTag type={t.type} /><span className="nt">{t.note}</span>
                <button type="button" className="btn xs" disabled={busy} onClick={() => after(() => completeTask(t.id), "Tarefa concluída")}>Feita</button>
                <button type="button" className="btn xs" disabled={busy} onClick={() => after(() => taskNotDone(t.id), "Marcada como não feita")}>Não feita</button>
                <button type="button" className="btn xs" disabled={busy} onClick={() => after(() => snoozeTask(t))}>Adiar 1 dia</button>
                <button type="button" className="btn xs" onClick={() => setEditTask({ id: t.id, type: t.type, ...dueParts(t.due_at), note: t.note ?? "" })}>Editar</button>
                {opera && <button type="button" className="link" disabled={busy} style={{ color: "var(--mute)" }}
                  onClick={() => after(() => deleteTask(t.id), "Tarefa apagada")}>Apagar</button>}
              </div>
            )) : <div className="sub" style={{ margin: "4px 0" }}>Sem tarefas em aberto. Uma lead sem próxima tarefa é uma lead esquecida.</div>}
            {!lead.anonymized && (
              <div style={{ borderTop: "1px solid var(--line)", marginTop: 10, paddingTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                <span style={{ fontSize: 12, color: "var(--mute)", fontWeight: 600 }}>Nova tarefa</span>
                <TaskFields form={tForm} set={setTForm} />
                <div className="chips">
                  <span style={{ fontSize: 12, color: "var(--mute)" }}>Rápido:</span>
                  {[["1h", "Daqui a 1 h"], ["3h", "Daqui a 3 h"], ["tom", "Amanhã 10:00"], ["3d", "Daqui a 3 dias"]].map(([k, v]) => (
                    <button key={k} type="button" className="chip" onClick={() => setTForm({ ...tForm, ...dueParts(presetTime(k)) })}>{v}</button>
                  ))}
                  <button type="button" className="chip" onClick={() => setTForm({ ...tForm, ...dueParts(presetTime("tom")), time: "" })}>Amanhã, sem hora</button>
                  <button type="button" className="btn sm primary" style={{ marginLeft: "auto" }} disabled={busy} onClick={saveTask}>Criar tarefa</button>
                </div>
              </div>
            )}
          </div>

          {!lead.anonymized && (
            <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <label className="f">Registar nota<textarea value={note.body} onChange={(e) => setNote({ ...note, body: e.target.value })} placeholder="O que aconteceu?" /></label>
              <div className="chips"><span style={{ fontSize: 12, color: "var(--mute)" }}>Resultado rápido:</span>
                {OUTCOMES.map((o) => <button key={o} type="button" className="chip" onClick={() => chip(o)}>{o}</button>)}</div>
              <div className="actions" style={{ alignItems: "center" }}>
                <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, marginRight: "auto" }}>
                  <input type="checkbox" checked={note.pinned} onChange={(e) => setNote({ ...note, pinned: e.target.checked })} />Afixar no topo</label>
                <button type="button" className="btn primary" disabled={busy} onClick={saveNote}>Guardar nota</button>
              </div>
            </div>
          )}

          <div className="panel"><h3 style={{ marginBottom: 6 }}>Histórico</h3>
            {timeline.map((e) => {
              const [label, bg, fg] = EVENT_ICON[e.kind] || EVENT_ICON.act;
              const body = eventBody(e);
              return (
                <div key={e.id} className="tl">
                  <span className="ic" style={{ background: bg, color: fg }}>{label}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <b>{eventTitle(e)}</b>{e.pinned && <span style={{ color: "var(--pinText)" }}> <Icon.pin /></span>}
                    {e.internal && <span className="tag" style={{ marginLeft: 8, background: "#EEF2F7", color: "#334155" }} title="O cliente não vê esta nota">Só equipa OPERA</span>}
                    <span className="w">{fmtRel(e.when)} · {author(e)}{e.edited_at ? " · editada" : ""}</span>
                    {editing?.id === e.id ? (
                      <>
                        <textarea aria-label="Editar nota" autoFocus value={editing.body} onChange={(ev) => setEditing({ ...editing, body: ev.target.value })} />
                        <div className="tools">
                          <button type="button" className="btn xs primary" disabled={busy} onClick={() => {
                            if (!editing.body.trim()) return toast("A nota não pode ficar vazia");
                            after(() => updateEvent(e.id, { body: editing.body.trim() }), "Nota atualizada").then((ok) => ok && setEditing(null));
                          }}>Guardar</button>
                          <button type="button" className="btn xs" onClick={() => setEditing(null)}>Cancelar</button>
                        </div>
                      </>
                    ) : (
                      <>
                        {body && <p>{body}</p>}
                        {e.kind === "call" && opera && e.meta?.call_id && e.meta?.answered && !events.some((n) => n.meta?.ci_call_id === e.meta.call_id) && (
                          <div className="tools"><button type="button" className="link" disabled={busy} onClick={() => fetchAnalysis(e.meta.call_id)}>Buscar resumo da chamada</button></div>
                        )}
                        {e.kind === "note" && opera && e.meta?.ci_call_id && (
                          <div className="tools"><button type="button" className="link" disabled={busy} onClick={() => rewriteNote(e.meta.ci_call_id)}>
                            {e.meta.ai ? "Refazer o resumo detalhado" : "Escrever o resumo detalhado"}</button></div>
                        )}
                        {e.kind === "call" && opera && e.meta?.recorded && e.meta?.call_id && (
                          audio[e.meta.call_id]
                            ? <audio controls autoPlay src={audio[e.meta.call_id]} style={{ width: "100%", marginTop: 6 }} />
                            : <div className="tools"><button type="button" className="link" disabled={busy} onClick={() => listen(e.meta.call_id)}>Ouvir gravação</button></div>
                        )}
                        {canEdit(e) && (
                          <div className="tools">
                            <button type="button" className="link" onClick={() => setEditing({ id: e.id, body: e.body || "" })}>Editar</button>
                            <button type="button" className="link" onClick={() => after(() => updateEvent(e.id, { pinned: !e.pinned }), e.pinned ? "Nota desafixada" : "Nota afixada")}>
                              {e.pinned ? "Desafixar" : "Afixar"}</button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </Frame>
  );
}

