// Ficha da lead de um cliente de setting B2B: qualificação com os campos do cliente, dados da reunião (dia, hora e quem
// faz são obrigatórios para Reunião Agendada; a ligação é opcional), resultado da reunião com um toque e motivo de desqualificação obrigatório.
import { useEffect, useState } from "react";
import { coberturasDaAgenda, updateLead } from "../lib/leadsApi.js";
import { agendaNoDia, coberturaNoDia } from "../lib/equipaCalendario.js";
import { emLisboa } from "../lib/equipaPonto.js";
import { MEETING_KINDS, OUTCOMES, bookingLink, fmtMeeting, isGoogleShortLink, meetingIso, meetingParts } from "../lib/setting.js";

// Campos de qualificação definidos no cliente: texto, sim ou não, escolha.
export function SettingQualPanel({ lead, fields, busy, onSave }) {
  const q = lead.qualification || {};
  const filled = fields.filter((f) => q[f.key]).length;
  return (
    <div className="panel">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h3>Qualificação</h3>
        <span className="tag" style={{ background: "var(--greenSoft)", color: "var(--greenText)" }}>{filled} de {fields.length}</span>
      </div>
      {!fields.length && <span className="sub" style={{ margin: "8px 0 0", fontSize: 12 }}>Este cliente ainda não tem campos de qualificação definidos. Usa as notas.</span>}
      {fields.map((f) => {
        if (f.type === "sim_nao" || f.type === "escolha") {
          const opts = f.type === "sim_nao" ? ["Sim", "Não"] : (f.options || []);
          return (
            <div key={f.key} className="kv"><span>{f.key}</span>
              <div className="pills" role="group" aria-label={f.key}>
                {opts.map((o) => {
                  const on = q[f.key] === o;
                  return <button key={o} type="button" className={`pill ${on ? "on" : ""}`} aria-pressed={on} disabled={busy}
                    onClick={() => onSave(f.key, on ? "" : o)}>{o}</button>;
                })}
              </div></div>
          );
        }
        return (
          <label key={f.key} className="kv"><span>{f.key}</span>
            <input defaultValue={q[f.key] || ""} key={`${f.key}-${lead.updated_at}`} placeholder="Por perguntar"
              onBlur={(e) => e.target.value.trim() !== (q[f.key] || "") && onSave(f.key, e.target.value)} /></label>
        );
      })}
    </div>
  );
}

// Agenda de marcações do cliente (Calendly, Cal.com, Google, Outlook…), aberta aqui dentro para marcar com a lead.
function BookingAgenda({ lead, bookingUrl, clientName, toast, hint }) {
  const [agenda, setAgenda] = useState(false);
  const link = bookingLink(bookingUrl, lead);
  // O link curto do Google não abre aqui dentro: abre logo num separador novo.
  const soSeparador = isGoogleShortLink(bookingUrl);
  useEffect(() => {
    if (!agenda) return undefined;
    // O Calendly avisa quando a marcação fica feita; as outras agendas não, e aí basta preencher o dia e a hora.
    const onMsg = (e) => { if (e?.data?.event === "calendly.event_scheduled") toast?.("Marcado na agenda. Confirma abaixo o dia, a hora e quem faz."); };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [agenda, toast]);
  if (!link) return null;
  const label = `Marcar na agenda${clientName ? ` de ${clientName}` : " do cliente"}`;
  return (
    <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
      <div className="row">
        {soSeparador
          ? <a className="btn" href={link} target="_blank" rel="noopener noreferrer">{label}</a>
          : <button type="button" className="btn" onClick={() => setAgenda((a) => !a)}>{agenda ? "Fechar a agenda" : label}</button>}
        {!soSeparador && <a href={link} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13 }}>Abrir num separador</a>}
      </div>
      {agenda && (<>
        <iframe title="Agenda do cliente" src={link} style={{ width: "100%", height: 640, border: "1px solid var(--line)", borderRadius: 10, background: "#fff" }} />
        <span className="sub" style={{ margin: 0, fontSize: 12 }}>{hint}</span>
      </>)}
    </div>
  );
}

// Férias da Closer: nessas datas é o Fábio que faz as reuniões. Clientes e contas de fora recebem uma lista vazia.
export function useCoberturas() {
  const [xs, setXs] = useState([]);
  useEffect(() => { let vivo = true; coberturasDaAgenda().then((r) => vivo && setXs(r), () => {}); return () => { vivo = false; }; }, []);
  return xs;
}
function AvisoCobertura({ nome, dia, coberturas, onUsar }) {
  const c = dia && coberturaNoDia(nome, coberturas, dia);
  if (!c) return null;
  const curto = (n) => n.trim().split(/\s+/)[0];
  return <div className="banner orange" role="status" style={{ marginTop: 8 }}>{curto(c.de)} está de férias nesse dia. Quem faz a reunião é {curto(c.para)}. <button type="button" className="link" onClick={() => onUsar(c.para)}>Pôr {curto(c.para)}</button></div>;
}

// Clientes de imobiliário (SA): reunião ou visita marcada na agenda do consultor. Opcional e sem mudar a etapa;
// se ficar marcada antes de qualificar, vai no aviso de lead qualificada ao cliente.
export function SaMeetingPanel({ lead, busy, after, bookingUrl, hosts: daAgenda = [], coberturas = [], clientName, toast }) {
  const p = meetingParts(lead.meeting_at);
  const [f, setF] = useState({ kind: lead.meeting_kind || "reuniao", date: p.date, time: p.time, with: lead.meeting_with || "", link: lead.meeting_link || "" });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const visita = f.kind === "visita";
  const hosts = agendaNoDia(daAgenda, coberturas, f.date || emLisboa(Date.now()).dia);
  const ok = f.date && f.time;
  const guardar = () => after(() => updateLead(lead.id, {
    meeting_kind: f.kind, meeting_at: meetingIso(f.date, f.time), meeting_with: f.with.trim() || null, meeting_link: f.link.trim() || null,
  }), visita ? "Visita marcada" : "Reunião marcada");
  const tirar = () => window.confirm("Tirar esta marcação da lead? (Na agenda do consultor tem de ser desmarcada lá.)")
    && after(() => updateLead(lead.id, { meeting_kind: null, meeting_at: null, meeting_with: null, meeting_link: null }), "Marcação tirada");
  const atual = lead.meeting_kind === "visita" ? "Visita" : "Reunião";
  return (
    <div className="panel">
      <h3>Reunião ou visita</h3>
      {lead.meeting_at
        ? <span className="sub" style={{ margin: "6px 0 0", fontSize: 13 }}><b>{atual} {fmtMeeting(lead.meeting_at)}</b>{lead.meeting_with ? ` com ${lead.meeting_with}` : ""}</span>
        : <span className="sub" style={{ margin: "6px 0 0", fontSize: 12 }}>Opcional. Se ficar marcada antes de qualificar, vai no aviso ao cliente.</span>}
      <BookingAgenda lead={lead} bookingUrl={bookingUrl} clientName={clientName} toast={toast}
        hint="Depois de marcar, preenche aqui o dia, a hora e quem faz. Se a agenda não abrir aqui, usa Abrir num separador." />
      <div className="pills" role="group" aria-label="O que fica marcado" style={{ marginTop: 10 }}>
        {MEETING_KINDS.map(([k, nome]) => (
          <button key={k} type="button" className={`pill ${f.kind === k ? "on" : ""}`} aria-pressed={f.kind === k} disabled={busy}
            onClick={() => setF({ ...f, kind: k })}>{nome}</button>))}
      </div>
      <div className="g2" style={{ marginTop: 10 }}>
        <label className="f">Dia *<input type="date" value={f.date} onChange={set("date")} disabled={busy} /></label>
        <label className="f">Hora *<input type="time" value={f.time} onChange={set("time")} disabled={busy} /></label>
      </div>
      <label className="f" style={{ marginTop: 8 }}>Com quem<input value={f.with} onChange={set("with")} placeholder={hosts[0] ? `Ex.: ${hosts[0]}` : "Ex.: consultor"} disabled={busy} list={`sa-hosts-${lead.id}`} /></label>
      {hosts.length > 0 && <datalist id={`sa-hosts-${lead.id}`}>{hosts.map((h) => <option key={h} value={h} />)}</datalist>}
      <AvisoCobertura nome={f.with} dia={f.date} coberturas={coberturas} onUsar={(x) => setF({ ...f, with: x })} />
      <label className="f" style={{ marginTop: 8 }}>{visita ? "Morada do imóvel" : "Local ou ligação"}
        <input value={f.link} onChange={set("link")} placeholder={visita ? "Ex.: Rua das Flores 12, Cascais" : "Ex.: escritório ou https://meet.google.com/…"} disabled={busy} /></label>
      {lead.meeting_link && /^https?:\/\//i.test(lead.meeting_link) && (
        <a href={lead.meeting_link} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13, marginTop: 6, display: "inline-block" }}>Abrir a ligação</a>)}
      <div className="row" style={{ marginTop: 10 }}>
        <button type="button" className="btn" disabled={busy || !ok} onClick={guardar}>{lead.meeting_at ? "Guardar alterações" : `Guardar ${visita ? "visita" : "reunião"}`}</button>
        {lead.meeting_at && <button type="button" className="btn sm" style={{ color: "#B91C1C" }} disabled={busy} onClick={tirar}>Tirar marcação</button>}
        {!ok && <span style={{ fontSize: 12, color: "var(--mute)" }}>Preenche o dia e a hora.</span>}
      </div>
    </div>
  );
}

// Dados da reunião. Antes de agendar: o botão grava os dados e passa a lead para Reunião Agendada no mesmo pedido.
export function MeetingPanel({ lead, stage, qualificadaId, busy, after, refEl, bookingUrl, hosts: daAgenda = [], coberturas = [], clientName, toast }) {
  const p = meetingParts(lead.meeting_at);
  const [f, setF] = useState({ date: p.date, time: p.time, with: lead.meeting_with || "", link: lead.meeting_link || "" });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const agendada = stage.key === "qualificada";
  const desq = stage.key === "desq";
  const hosts = agendaNoDia(daAgenda, coberturas, f.date || emLisboa(Date.now()).dia);
  const ok = f.date && f.time && f.with.trim();
  const patch = () => ({ meeting_at: meetingIso(f.date, f.time), meeting_with: f.with.trim(), meeting_link: f.link.trim() || null });
  const agendar = () => after(() => updateLead(lead.id, { ...patch(), stage_id: qualificadaId }),
    lead.reschedules ? "Reunião remarcada. O cliente vai ser avisado." : "Reunião agendada. O cliente vai ser avisado.");
  const guardar = () => after(() => updateLead(lead.id, patch()), "Dados da reunião guardados");
  return (
    <div className="panel" ref={refEl}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <h3>Reunião</h3>
        {lead.reschedules > 0 && <span className="tag" style={{ background: "#FFEDD5", color: "#9A3412" }}>
          {lead.reschedules === 1 ? "1 remarcação" : `${lead.reschedules} remarcações`}</span>}
      </div>
      {agendada && lead.meeting_at && <span className="sub" style={{ margin: "6px 0 0", fontSize: 13 }}><b>{fmtMeeting(lead.meeting_at)}</b> com {lead.meeting_with}</span>}
      {!desq && <BookingAgenda lead={lead} bookingUrl={bookingUrl} clientName={clientName} toast={toast}
        hint="Depois de marcar, preenche aqui o dia, a hora e quem faz. Se a agenda não abrir aqui, usa Abrir num separador." />}
      <div className="g2" style={{ marginTop: 10 }}>
        <label className="f">Dia *<input type="date" value={f.date} onChange={set("date")} disabled={busy || desq} /></label>
        <label className="f">Hora *<input type="time" value={f.time} onChange={set("time")} disabled={busy || desq} /></label>
      </div>
      <label className="f" style={{ marginTop: 8 }}>Quem faz a reunião *<input value={f.with} onChange={set("with")} placeholder={hosts[0] ? `Ex.: ${hosts[0]}` : "Ex.: Tomás"} disabled={busy || desq} list={`hosts-${lead.id}`} /></label>
      {hosts.length > 0 && <datalist id={`hosts-${lead.id}`}>{hosts.map((h) => <option key={h} value={h} />)}</datalist>}
      <AvisoCobertura nome={f.with} dia={f.date} coberturas={coberturas} onUsar={(x) => setF({ ...f, with: x })} />
      <label className="f" style={{ marginTop: 8 }}>Ligação da reunião (opcional)<input value={f.link} onChange={set("link")} placeholder="Não é preciso se a marcação foi feita na agenda" disabled={busy || desq} /></label>
      {lead.meeting_link && /^https?:\/\//i.test(lead.meeting_link) && (
        <a href={lead.meeting_link} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13, marginTop: 6, display: "inline-block" }}>Abrir a ligação</a>)}
      {!desq && (
        <div className="row" style={{ marginTop: 10 }}>
          {agendada
            ? <button type="button" className="btn" disabled={busy || !ok} onClick={guardar}>Guardar alterações</button>
            : <button type="button" className="btn green" disabled={busy || !ok} onClick={agendar}>Agendar reunião e avisar cliente</button>}
          {!ok && <span style={{ fontSize: 12, color: "var(--mute)" }}>Preenche o dia, a hora e quem faz a reunião.</span>}
        </div>
      )}
    </div>
  );
}

// Resultado da reunião, com um toque. Não compareceu devolve a lead à OPERA para remarcar.
export function OutcomePanel({ lead, outcomeStage, busy, after }) {
  const passou = lead.meeting_at && new Date(lead.meeting_at) <= Date.now();
  const marcar = (o, nome) => {
    const s = outcomeStage(o);
    if (!s) return;
    if (o === "nao_compareceu" && !window.confirm(`${lead.name} não compareceu? A lead volta à OPERA para remarcar.`)) return;
    after(() => updateLead(lead.id, { stage_id: s.id }), o === "nao_compareceu" ? "Registado. A OPERA vai remarcar." : `Resultado: ${nome}`);
  };
  return (
    <div className="panel" style={{ borderColor: passou ? "var(--blue)" : undefined }}>
      <h3>Resultado da reunião</h3>
      <span className="sub" style={{ margin: "4px 0 10px", fontSize: 12 }}>
        {passou ? "A reunião já passou. Marquem o resultado com um toque." : `A reunião é ${fmtMeeting(lead.meeting_at)}. Depois dela, marquem aqui o resultado.`}</span>
      <div className="row">
        {OUTCOMES.map(([o, nome]) => (
          <button key={o} type="button" className={`btn sm ${o === "fechado" ? "green" : ""}`} disabled={busy}
            style={o === "perdido" || o === "nao_compareceu" ? { color: "#B91C1C" } : undefined} onClick={() => marcar(o, nome)}>{nome}</button>
        ))}
      </div>
    </div>
  );
}

// Motivo de desqualificação (obrigatório nos clientes de setting).
export function DesqPanel({ lead, reasons, desqId, busy, after, onCancel }) {
  const [outro, setOutro] = useState(null);
  const desq = (motivo) => after(() => updateLead(lead.id, { desq_reason: motivo, stage_id: desqId }), "Lead desqualificada");
  return (
    <div className="panel" style={{ borderColor: "#FCA5A5" }}>
      <h3>Motivo da desqualificação</h3>
      <span className="sub" style={{ margin: "4px 0 10px", fontSize: 12 }}>Obrigatório. As tarefas em aberto são canceladas.</span>
      <div className="chips">
        {reasons.map((m) => (
          <button key={m} type="button" className="chip" disabled={busy}
            onClick={() => (m === "Outro" ? setOutro("") : desq(m))}>{m}</button>))}
      </div>
      {outro !== null && (
        <div className="row" style={{ marginTop: 10 }}>
          <input value={outro} onChange={(e) => setOutro(e.target.value)} placeholder="Qual o motivo?" autoFocus style={{ flex: 1, minHeight: 38 }} />
          <button type="button" className="btn sm" disabled={busy || !outro.trim()} onClick={() => desq(`Outro: ${outro.trim()}`)}>Desqualificar</button>
        </div>
      )}
      <button type="button" className="link" style={{ marginTop: 8 }} onClick={onCancel}>Cancelar</button>
    </div>
  );
}
