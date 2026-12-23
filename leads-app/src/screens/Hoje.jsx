import { useEffect, useState } from "react";
import { callLead, completeTask, today } from "../lib/leadsApi.js";
import { useAction } from "../ui/feedback.jsx";
import { ClientTag, Icon, TaskTag } from "../ui/bits.jsx";
import { isAllDay } from "../lib/format.js";

// "Hoje": tarefas de todos os clientes, por ordem de urgência. Por defeito, atrasadas, de hoje e de amanhã; pode
// escolher-se outro período (pedido do Fábio, 2026-11-30). As atrasadas aparecem sempre que o período começa hoje ou antes.
const PERIODS = [["amanha", "Até amanhã"], ["hoje", "Só hoje"], ["7", "Próximos 7 dias"], ["30", "Próximos 30 dias"], ["custom", "Personalizado"]];
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dayStart = (iso) => new Date(`${iso}T00:00:00`);
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

export default function Hoje({ ctx }) {
  const { clients, versionLista: version } = ctx;
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState("");
  const [period, setPeriod] = useState("amanha");
  const [range, setRange] = useState(() => ({ from: isoDay(new Date()), to: isoDay(addDays(new Date(), 7)) }));
  const rangeOk = range.from && range.to && range.from <= range.to;
  const [run, busy] = useAction();
  const client = ctx.filterClient;

  // Fim do período (exclusivo) e, no personalizado, o início.
  const per = (() => {
    const t0 = dayStart(isoDay(new Date()));
    if (period === "hoje") return { to: addDays(t0, 1).toISOString() };
    if (period === "7") return { to: addDays(t0, 8).toISOString() };
    if (period === "30") return { to: addDays(t0, 31).toISOString() };
    if (period === "custom") return rangeOk ? { from: dayStart(range.from).toISOString(), to: addDays(dayStart(range.to), 1).toISOString() } : null;
    return {};
  })();
  const perKey = JSON.stringify(per);

  useEffect(() => {
    if (!per) return undefined;
    const t = setTimeout(() => run(() => today(client, q, per)).then((r) => r && setRows(r)), q ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, q, version, run, perKey]);

  const now = Date.now();
  const endToday = new Date(); endToday.setHours(23, 59, 59, 999);
  const endTomorrow = addDays(endToday, 1);
  const all = rows || [];
  const showLate = period !== "custom" || dayStart(range.from) <= endToday;
  const fmtDay = (d) => new Intl.DateTimeFormat("pt-PT", { weekday: "long", day: "2-digit", month: "2-digit" }).format(d);
  // Depois de amanhã, um grupo por dia.
  const later = [];
  for (const r of all.filter((x) => new Date(x.due_at) > endTomorrow)) {
    const k = new Date(r.due_at).toDateString();
    const g = later.find((x) => x.k === k);
    if (g) g.items.push(r); else later.push({ k, title: fmtDay(new Date(r.due_at)), items: [r] });
  }
  const groups = [
    ...(showLate ? [["Atrasadas", "#C2410C", all.filter((r) => new Date(r.due_at) < now)]] : []),
    ...(period === "custom" && dayStart(range.from) > endToday ? [] : [["Ainda hoje", "#1D4ED8", all.filter((r) => new Date(r.due_at) >= now && new Date(r.due_at) <= endToday)]]),
    ...(period === "hoje" || (period === "custom" && (dayStart(range.to) <= endToday || dayStart(range.from) > endTomorrow)) ? []
      : [["Amanhã", "#475569", all.filter((r) => new Date(r.due_at) > endToday && new Date(r.due_at) <= endTomorrow)]]),
    ...later.map((g) => [g.title.charAt(0).toUpperCase() + g.title.slice(1), "#475569", g.items]),
  ];
  const whenText = (d) => {
    const x = new Date(d);
    return x < now && x.toDateString() !== new Date().toDateString()
      ? x.toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" })
      : isAllDay(x) ? "Sem hora" : x.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
  };
  const call = (r) => run(() => callLead({ id: r.lead_id, phone: r.phone }),
    (via) => (via === "cloudtalk" ? `A CloudTalk vai ligar-te primeiro e depois a ${r.lead_name}` : `A ligar a ${r.lead_name}`))
    .then((ok) => ok && ctx.onChanged());

  return (
    <>
      <div className="top">
        <div><h1>Hoje</h1><div className="sub">Todas as tarefas de todos os clientes, por ordem de urgência</div></div>
        <label className="search"><Icon.search /><span className="vh">Procurar</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar" /></label>
      </div>
      <div className="pills" role="group" aria-label="Período">
        {PERIODS.map(([v, l]) => <button key={v} type="button" className={`pill ${period === v ? "on" : ""}`} aria-pressed={period === v} onClick={() => setPeriod(v)}>{l}</button>)}
      </div>
      {period === "custom" && (
        <div className="row periodo" role="group" aria-label="Período personalizado">
          <label className="f">De
            <input type="date" value={range.from} max={range.to || undefined} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} /></label>
          <label className="f">Até
            <input type="date" value={range.to} min={range.from || undefined} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} /></label>
          {!rangeOk && <span className="sub" role="alert" style={{ margin: 0, color: "var(--redText)" }}>A data de início tem de ser antes da data de fim.</span>}
        </div>
      )}
      <div className="pills" role="group" aria-label="Filtrar por cliente">
        <button type="button" className={`pill ${!client ? "on" : ""}`} onClick={() => ctx.setFilterClient(null)}>Todos os clientes</button>
        {clients.map((c) => (
          <button key={c.id} type="button" className={`pill ${client === c.id ? "on" : ""}`} onClick={() => ctx.setFilterClient(c.id)}>
            <span className="dot" style={{ width: 8, height: 8, flex: "0 0 8px", background: c.color }}></span>{c.name}</button>
        ))}
      </div>
      {!rows && <div className="empty">A carregar…</div>}
      {rows && groups.map(([title, color, items]) => (
        <div key={title} style={{ display: "contents" }}>
          <h3 className="grpT" style={{ color }}>{title} · {items.length}</h3>
          <div className="list">
            {items.length === 0 && <div className="empty">Nada aqui.</div>}
            {items.slice(0, 150).map((r) => (
              <div key={r.task_id} className="item">
                <span className="t" style={{ color }}>{whenText(r.due_at)}</span>
                <span className="ty"><TaskTag type={r.task_type} /></span>
                <div className="who">
                  <div className="tags"><b>{r.lead_name}</b><ClientTag name={r.client_name} color={r.client_color} /><span className="src">{ctx.setting.labelByClientName(r.stage_name, r.client_name)}</span></div>
                  <span className="cint">{r.task_note || r.interest}</span>
                </div>
                <div className="row">
                  {r.phone && <button type="button" className="btn primary sm" disabled={busy} onClick={() => call(r)}><Icon.phone />Ligar</button>}
                  <button type="button" className="btn sm" onClick={() => ctx.onOpenLead(r.lead_id)}>Abrir</button>
                  <button type="button" className="btn sm" disabled={busy}
                    onClick={() => run(() => completeTask(r.task_id), "Tarefa concluída").then((ok) => ok && ctx.onChanged())}>Feita</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
