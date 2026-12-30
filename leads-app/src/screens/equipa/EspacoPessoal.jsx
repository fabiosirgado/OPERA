import { useCallback, useEffect, useRef, useState } from "react";
import { contaDiasUteis, diasExtra, saldoFerias, somaDias } from "../../lib/equipa.js";
import { conta, diaCurto, intervaloExtenso } from "../../lib/equipaTextos.js";
import { faltaComprovativo, feriasCancelar, feriasPedir, feriasResponder, meuEspaco } from "../../lib/equipaApi.js";
import { errorText } from "../../lib/format.js";
import { useAction } from "../../ui/feedback.jsx";
import { Cor, Datas, Falta, pronta, useAvaliacao } from "./Decisoes.jsx";
import FormFalta from "./FormFalta.jsx";
import MeusDocumentos from "./MeusDocumentos.jsx";
import MeuPonto from "./MeuPonto.jsx";

const ESTADO = { pedido: ["Por decidir", "pin"], excecao_pendente: ["À espera do Fábio", "pin"], aprovado: ["Aprovado", "ok"], recusado: ["Recusado", "no"] };

export default function EspacoPessoal({ me, acesso, pills, onMudou }) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const [datas, setDatas] = useState({ inicio: "", fim: "" });
  const [run, busy] = useAction();
  const load = useCallback(() => meuEspaco(me).then((r) => { setD(r); setErro(""); }, (e) => setErro(errorText(e))), [me]);
  useEffect(() => { load(); }, [load]);
  const mudou = () => { load(); onMudou(); };
  const cor = useAvaliacao(datas);
  const topo = <><div className="top"><div><h1>O meu espaço</h1></div></div>{pills}{erro && <div className="banner orange" role="alert">{erro}</div>}</>;
  if (!d) return <>{topo}{!erro && <div className="sub">A carregar…</div>}</>;

  const ano = +(datas.inicio || d.hoje).slice(0, 4);
  const saldo = saldoFerias(d.ficha, d.ferias, ano);
  // Os pedidos por decidir já reservam os dias.
  const reservados = d.ferias.filter((f) => ["pedido", "excecao_pendente"].includes(f.estado) && f.inicio.startsWith(String(ano))).reduce((n, f) => n + contaDiasUteis(f.inicio, f.fim), 0);
  const extras = [0, 1].flatMap((n) => diasExtra(d.ficha, d.filhos, +d.hoje.slice(0, 4) + n)).filter((x) => x.dia >= d.hoje && x.dia < somaDias(d.hoje, 365));
  // Quem decide: a Mónica, menos nos pedidos dela.
  const quem = acesso.nivel === "operacoes" || acesso.admin ? "ao Fábio" : "à Mónica";
  const pedir = async (e) => {
    e.preventDefault();
    if (await run(() => feriasPedir(datas.inicio, datas.fim), "Pedido enviado")) { setDatas({ inicio: "", fim: "" }); mudou(); }
  };
  const acao = (fn, ok) => async () => { await run(fn, ok); mudou(); };
  const pedidos = d.ferias.filter((f) => f.estado !== "cancelado" && (f.fim >= d.hoje || f.estado !== "recusado"));

  return (
    <>
      {topo}
      <div className="eq-espaco">
        <MeuPonto me={me} funcao={acesso.funcao} />
        <div className="eq-dois">
          <div className="stat"><span>Férias por gozar em {ano}</span><b>{Math.max(0, saldo.livres)} de {saldo.total}</b>{reservados > 0 && <small>Já sem {conta(reservados, "dia", "dias")} à espera de decisão</small>}</div>
          <div className="stat"><span>Dias extra</span><small>{extras.map((x) => <span key={x.dia + x.motivo}>{x.motivo}, {diaCurto(x.dia)}<br /></span>)}24 e 31 dez</small></div>
        </div>
        <section className="panel eq-panel">
          <h2>Pedir férias</h2>
          <form className="eq-form" onSubmit={pedir}>
            <Datas {...datas} min={d.hoje} onChange={(inicio, fim) => setDatas({ inicio, fim })} />
            <Cor r={cor} />
            <button type="submit" className="btn primary" disabled={busy || !pronta(cor)}>Enviar pedido {quem}</button>
          </form>
        </section>
        <MeusDocumentos me={me} hoje={d.hoje} />
        {pedidos.length > 0 && (
          <section className="panel eq-panel">
            <h2>As minhas férias</h2>
            <div>{pedidos.map((f) => (
              <div className="eq-item" key={f.id}>
                <div className="eq-head"><b>{intervaloExtenso(f.inicio, f.fim)}</b><span>{f.dias_uteis} {f.dias_uteis === 1 ? "dia útil" : "dias úteis"}</span>
                  <span className={`eq-tag ${ESTADO[f.estado][1]}`}>{ESTADO[f.estado][0]}</span></div>
                {f.proposta_inicio && <p>Propuseram-te outras datas: <b>{intervaloExtenso(f.proposta_inicio, f.proposta_fim)}</b>. Se aceitares e continuarem livres, ficam logo aprovadas.</p>}
                {["pedido", "excecao_pendente"].includes(f.estado) && (
                  <div className="row" style={{ gap: 8 }}>
                    {f.proposta_inicio && <><button type="button" className="btn sm primary" disabled={busy} onClick={acao(() => feriasResponder(f.id, true), (r) => (r.estado === "aprovado" ? "Férias aprovadas" : "Datas mudadas, à espera de decisão"))}>Aceitar</button>
                      <button type="button" className="btn sm" disabled={busy} onClick={acao(() => feriasResponder(f.id, false), "Proposta recusada")}>Manter as minhas datas</button></>}
                    <button type="button" className="btn sm" disabled={busy} onClick={() => confirm("Cancelar este pedido de férias?") && acao(() => feriasCancelar(f.id), "Pedido cancelado")()}>Cancelar pedido</button>
                  </div>
                )}
              </div>
            ))}</div>
          </section>
        )}
        <section className="panel eq-panel"><h2>Avisar de uma falta</h2><FormFalta me={me} ficha={d.ficha} hoje={d.hoje} botao="Enviar aviso" onFeito={mudou} /></section>
        {d.faltas.length > 0 && (
          <section className="panel eq-panel"><h2>As minhas faltas</h2>
            <div>{d.faltas.map((f) => (
              <Falta key={f.id} f={f} hoje={d.hoje} decidir={false}>{["por_decidir", "comprovativo_pedido"].includes(f.estado) && !f.comprovativo_path && <Anexar f={f} onMudou={mudou} />}</Falta>
            ))}</div>
          </section>
        )}
      </div>
    </>
  );
}

function Anexar({ f, onMudou }) {
  const [run, busy] = useAction();
  const input = useRef(null);
  const enviar = async (e) => {
    const ficheiro = e.target.files[0];
    e.target.value = "";
    if (ficheiro && await run(() => faltaComprovativo(f, ficheiro), "Comprovativo enviado")) onMudou();
  };
  return <div><input ref={input} type="file" hidden accept="application/pdf,image/*" onChange={enviar} /><button type="button" className="btn sm" disabled={busy} onClick={() => input.current.click()}>Anexar comprovativo</button></div>;
}
