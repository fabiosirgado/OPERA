import { useCallback, useEffect, useState } from "react";
import { horasMin } from "../../lib/equipaPonto.js";
import { conta, diaCurto, primeiroNome } from "../../lib/equipaTextos.js";
import { horasAnular, horasGestao, horasPedir } from "../../lib/equipaApi.js";
import { errorText } from "../../lib/format.js";
import { useAction } from "../../ui/feedback.jsx";
import { HorasAMais } from "./Decisoes.jsx";

const TEMPOS = [30, 60, 90, 120, 180, 240];
const VAZIO = { user_id: "", dia: "", minutos: 60, compensacao: "tempo", motivo: "" };

// Horas a mais. As saídas, o equipamento e as datas do Fábio chegam no bloco 5.
export default function HorasRegras({ admin, me, pills, onMudou }) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const [v, setV] = useState(VAZIO);
  const [run, busy] = useAction();
  const load = useCallback(() => horasGestao().then((r) => { setD(r); setErro(""); }, (e) => setErro(errorText(e))), []);
  useEffect(() => { load(); }, [load]);
  const mudou = () => { load(); onMudou(); };
  const nome = (id) => d.pessoas.find((p) => p.user_id === id)?.nome || "";
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const pedir = async (e) => {
    e.preventDefault();
    if (await run(() => horasPedir({ ...v, minutos: +v.minutos, pedido_por: me }), "Pedido registado")) { setV(VAZIO); load(); }
  };
  // O dia de hoje só aparece depois de a pessoa justificar: ainda pode estar a trabalhar.
  const dias = d?.dias.filter((h) => nome(h.user_id) && (h.justificacao || h.dia < d.hoje)) || [];
  return (
    <>
      <div className="top"><div><h1>Horas a mais, saídas e regras</h1><div className="sub">O que não devia acontecer sem pedido, o que acontece quando alguém sai e quem decide quando o Fábio está fora.</div></div></div>
      {pills}
      {erro && <div className="banner orange" role="alert">{erro}</div>}
      <div className="eq-cols">
        <section className="panel eq-panel">
          <div className="eq-head"><h2>Horas a mais por justificar</h2>{dias.length > 0 && <span className="eq-tag pin">{conta(dias.length, "dia", "dias")}</span>}</div>
          <p>Regra: horas a mais só com pedido nosso. Sem pedido, a pessoa tem de justificar e a Mónica decide.</p>
          {!d && !erro && <div className="empty">A carregar…</div>}
          {d && dias.length === 0 && <div className="empty">Não há horas a mais por decidir.</div>}
          <div>{dias.map((h) => <HorasAMais key={h.user_id + h.dia} h={h} hoje={d.hoje} nome={nome(h.user_id)} decidir={admin || h.user_id !== me} onMudou={mudou} />)}</div>
          <div className="banner blue eq-nota">Horário da equipa: 9:30 às 18:30. O Leads faz a conta do dia e só pede justificação a quem passa das 8 horas e 30 minutos de trabalho. Quem ainda não fez as 8 horas não justifica nada. Uma chamada começada antes das 18:30 pode acabar depois sem justificação.</div>
        </section>
        <section className="panel eq-panel">
          <h2>Pedir horas a mais</h2>
          <p>Só o Fábio e a Mónica podem pedir. Fica registado antes de acontecer.</p>
          <form className="eq-form" onSubmit={pedir}>
            <div className="g2">
              <label className="f">Quem<select required value={v.user_id} onChange={set("user_id")}><option value="">Escolher</option>
                {d?.pessoas.filter((p) => p.funcao !== "admin" && (admin || p.user_id !== me)).map((p) => <option key={p.user_id} value={p.user_id}>{p.nome}</option>)}</select></label>
              <label className="f">Dia<input type="date" required min={d?.hoje} value={v.dia} onChange={set("dia")} /></label>
              <label className="f">Quanto tempo<select value={v.minutos} onChange={set("minutos")}>{TEMPOS.map((m) => <option key={m} value={m}>{horasMin(m)}</option>)}</select></label>
            </div>
            <label className="f">Compensação<select value={v.compensacao} onChange={set("compensacao")}><option value="tempo">Compensar em tempo</option><option value="pagamento">Pagar como hora extra</option></select></label>
            <label className="f">Motivo<textarea required maxLength={500} value={v.motivo} onChange={set("motivo")} /></label>
            <button type="submit" className="btn primary" disabled={busy || !d}>{v.user_id ? `Enviar pedido a ${primeiroNome(nome(v.user_id))}` : "Enviar pedido"}</button>
          </form>
          {d?.pedidos.length > 0 && <><h2 className="eq-sec">Pedidos feitos</h2><div>{d.pedidos.map((p) => (
            <div className="eq-item" key={p.id}><div className="eq-head"><b>{nome(p.user_id)}</b><span>{diaCurto(p.dia)}, {horasMin(p.minutos)}, {p.compensacao === "tempo" ? "em tempo" : "paga"}</span>
              <button type="button" className="link" style={{ marginLeft: "auto" }} disabled={busy} onClick={async () => { if (confirm("Anular este pedido?")) { await run(() => horasAnular(p.id), "Pedido anulado"); load(); } }}>Anular</button></div><p>{p.motivo}</p></div>
          ))}</div></>}
        </section>
        <section className="panel eq-panel"><h2>Saídas, equipamento e datas do Fábio</h2><div className="empty">Em construção.</div></section>
      </div>
    </>
  );
}
