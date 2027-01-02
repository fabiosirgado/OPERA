import { useRef, useState } from "react";
import { TIPOS_FALTA } from "../../lib/equipaTextos.js";
import { faltaAvisar } from "../../lib/equipaApi.js";
import { useAction } from "../../ui/feedback.jsx";

// Avisar de uma falta (o próprio) ou registá-la por alguém (a gestão, com a lista de pessoas).
export default function FormFalta({ me, ficha, pessoas, hoje, botao, onFeito }) {
  const [run, busy] = useAction();
  const VAZIO = { para: pessoas ? "" : me, dia: "", parte: "dia", de: "", ate: "", tipo: "outro", motivo: "" };
  const [v, setV] = useState(VAZIO);
  const [ficheiro, setFicheiro] = useState(null);
  const escolher = useRef(null);
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const horario = pessoas ? pessoas.find((p) => p.user_id === v.para) || { hora_inicio: "09:30", hora_fim: "18:30" } : ficha;
  const enviar = async (e) => {
    e.preventDefault();
    const horas = { dia: [null, null], manha: [horario.hora_inicio.slice(0, 5), "13:00"], tarde: ["14:00", horario.hora_fim.slice(0, 5)], horas: [v.de, v.ate] }[v.parte];
    const ok = await run(() => faltaAvisar({ para: v.para, dia: v.dia, hora_inicio: horas[0], hora_fim: horas[1], tipo: v.tipo, motivo: v.motivo, ficheiro }),
      pessoas ? "Falta registada" : "Aviso enviado");
    if (ok) { setV(VAZIO); setFicheiro(null); onFeito(); }
  };
  return (
    <form className="eq-form" onSubmit={enviar}>
      {pessoas && (
        <label className="f">Pessoa<select required value={v.para} onChange={set("para")}><option value="">Escolher</option>
          {pessoas.map((p) => <option key={p.user_id} value={p.user_id}>{p.nome}</option>)}</select></label>
      )}
      <div className="g2">
        <label className="f">Quando<input type="date" required min={pessoas ? undefined : hoje} value={v.dia} onChange={set("dia")} /></label>
        <label className="f">Parte do dia<select value={v.parte} onChange={set("parte")}>
          <option value="dia">Dia inteiro</option><option value="manha">Manhã</option><option value="tarde">Tarde</option><option value="horas">Outras horas</option></select></label>
        {v.parte === "horas" && <><label className="f">Das<input type="time" required value={v.de} onChange={set("de")} /></label><label className="f">Às<input type="time" required value={v.ate} onChange={set("ate")} /></label></>}
        <label className="f">Tipo<select value={v.tipo} onChange={set("tipo")}>{Object.entries(TIPOS_FALTA).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
      </div>
      <label className="f">Motivo, obrigatório<textarea required maxLength={1000} value={v.motivo} onChange={set("motivo")} /></label>
      <input ref={escolher} type="file" hidden accept="application/pdf,image/*" onChange={(e) => { setFicheiro(e.target.files[0] || null); e.target.value = ""; }} />
      <button type="button" className="btn eq-anexo" onClick={() => (ficheiro ? setFicheiro(null) : escolher.current.click())}>
        {ficheiro ? `${ficheiro.name} (retirar)` : "Anexar comprovativo, opcional"}</button>
      <button type="submit" className="btn dark" disabled={busy || !v.motivo.trim()}>{botao}</button>
      <small className="sub" style={{ margin: 0, fontSize: 12 }}>Só a Mónica e o Fábio veem o motivo. A equipa vê "ausente".</small>
    </form>
  );
}
