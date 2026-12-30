import { useCallback, useEffect, useState } from "react";
import { pastaDe } from "../../lib/equipaDocumentos.js";
import { diaCurto } from "../../lib/equipaTextos.js";
import { documentoConfirmar, meusDocumentos } from "../../lib/equipaApi.js";
import { errorText } from "../../lib/format.js";
import { useAction } from "../../ui/feedback.jsx";
import { VerDocumento } from "./VerDocumento.jsx";

// A minha pasta: o que falta, o que tenho de ler ou assinar, e os recibos. Só o próprio vê isto aqui.
export default function MeusDocumentos({ me, hoje }) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const load = useCallback(() => meusDocumentos(me).then((r) => { setD(r); setErro(""); }, (e) => setErro(errorText(e))), [me]);
  useEffect(() => { load(); }, [load]);
  if (!d) return erro ? <div className="banner orange" role="alert">{erro}</div> : null;
  const { linhas, recibos } = pastaDe({ userId: me, docs: d.docs, leituras: d.leituras, hoje });
  const porTratar = linhas.filter((l) => l.empresa && l.doc && !l.leitura);
  return (
    <section className="panel eq-panel">
      <div className="eq-head"><h2>Os meus documentos</h2>{porTratar.length > 0 && <span className="eq-tag pin">{porTratar.length} por ler ou assinar</span>}</div>
      <div>
        {porTratar.map((l) => <Confirmar key={l.doc.id} l={l} onFeito={load} />)}
        {linhas.filter((l) => !porTratar.includes(l) && !l.semFicheiro).map((l) => (
          <div className="eq-item" key={l.tipo + (l.doc?.id || "")}><div className="eq-head"><b>{l.nome}</b>{l.doc && <VerDocumento doc={l.doc} />}
            <span className={`eq-tag ${l.cls}`}>{l.estado}{l.leitura ? ` a ${diaCurto((l.leitura.assinado_em || l.leitura.lido_em).slice(0, 10))}` : ""}</span></div></div>
        ))}
        {recibos.map((r) => <div className="eq-item" key={r.id}><div className="eq-head"><b>{r.titulo}</b><VerDocumento doc={r} /></div></div>)}
      </div>
      <p>Só tu, a Mónica e o Fábio veem esta pasta. Se faltar algum documento, entrega-o à Mónica.</p>
    </section>
  );
}

// Primeiro abre o documento, depois confirma. A assinatura é o nome escrito pela própria pessoa.
function Confirmar({ l, onFeito }) {
  const [run, busy] = useAction();
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState("");
  const assina = l.doc.exige === "assinar";
  const confirmar = async (e) => {
    e.preventDefault();
    if (await run(() => documentoConfirmar(l.doc.id, assina ? nome : null), assina ? "Documento assinado" : "Leitura registada")) onFeito();
  };
  return (
    <form className="eq-item" onSubmit={confirmar}>
      <div className="eq-head"><b>{l.nome}</b><VerDocumento doc={l.doc} texto="Abrir" onAberto={() => setAberto(true)} /><span className="eq-tag no">{l.estado}</span></div>
      {!aberto && <p>Abre o documento para o {assina ? "poderes assinar" : "marcares como lido"}.</p>}
      {aberto && assina && <label className="f">Escreve o teu nome completo para assinar<input required autoComplete="off" value={nome} onChange={(e) => setNome(e.target.value)} /></label>}
      {aberto && assina && <p>Ao assinares, confirmas que leste e aceitas este documento. Ficam registados o teu nome, a data e a hora.</p>}
      {aberto && <div><button type="submit" className="btn sm primary" disabled={busy || (assina && !nome.trim())}>{assina ? "Li e assino" : "Já li"}</button></div>}
    </form>
  );
}
