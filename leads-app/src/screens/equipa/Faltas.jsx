import { useCallback, useEffect, useState } from "react";
import { faltasGestao } from "../../lib/equipaApi.js";
import { errorText } from "../../lib/format.js";
import { Modal } from "../../ui/feedback.jsx";
import { Falta } from "./Decisoes.jsx";
import FormFalta from "./FormFalta.jsx";
import PontoEquipa from "./PontoEquipa.jsx";

// Ponto e faltas da equipa.
export default function Faltas({ admin, me, pills, onMudou }) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const [registar, setRegistar] = useState(false);
  const load = useCallback(() => faltasGestao().then((r) => { setD(r); setErro(""); }, (e) => setErro(errorText(e))), []);
  useEffect(() => { load(); }, [load]);
  const mudou = () => { load(); onMudou(); };
  const faltas = d?.faltas.filter((f) => d.pessoas.some((p) => p.user_id === f.user_id)) || [];
  return (
    <>
      <div className="top"><div><h1>Ponto e faltas</h1><div className="sub">Horário da equipa: 9:30 às 18:30, com 1 hora de almoço. O Leads regista sozinho, a pessoa só corrige o que estava errado e confirma o mês. Fábio, Closer e Assistente de Operações marcam o ponto com botões.</div></div></div>
      {pills}
      {erro && <div className="banner orange" role="alert">{erro}</div>}
      <PontoEquipa me={me} />
      <div className="eq-cols">
        <section className="panel eq-panel">
          <div className="eq-head"><h2>Faltas</h2><button type="button" className="btn sm" style={{ marginLeft: "auto" }} disabled={!d} onClick={() => setRegistar(true)}>Registar falta por alguém</button></div>
          {!d && !erro && <div className="empty">A carregar…</div>}
          {d && faltas.length === 0 && <div className="empty">Sem faltas nos últimos 60 dias.</div>}
          <div>{faltas.map((f) => <Falta key={f.id} f={f} hoje={d.hoje} nome={d.pessoas.find((p) => p.user_id === f.user_id).nome} decidir={admin || f.user_id !== me} onMudou={mudou} />)}</div>
          <div className="banner blue eq-nota">O motivo só é visto pelo próprio, pela Mónica e pelo Fábio. Para a equipa aparece apenas "ausente".</div>
        </section>
      </div>
      {registar && (
        <Modal title="Registar falta por alguém" onClose={() => setRegistar(false)}>
          <FormFalta me={me} pessoas={d.pessoas} hoje={d.hoje} botao="Registar falta" onFeito={() => { setRegistar(false); mudou(); }} />
        </Modal>
      )}
    </>
  );
}
