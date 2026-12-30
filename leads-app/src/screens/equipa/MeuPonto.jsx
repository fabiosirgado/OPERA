import { useCallback, useEffect, useState } from "react";
import { horasMin, pontoManual } from "../../lib/equipaPonto.js";
import { conta, diaExtenso, nomeMes } from "../../lib/equipaTextos.js";
import { meuPonto, pontoConfirmar, pontoIntervalos, pontoJustificar, pontoMeu } from "../../lib/equipaApi.js";
import { errorText } from "../../lib/format.js";
import { useAction } from "../../ui/feedback.jsx";
import BarraDia, { TIPOS } from "./BarraDia.jsx";
import { Botoes, Pausa, horaDe, pontoMudou, usePontoMudou } from "./Ponto.jsx";

const ms = (t) => new Date(t).getTime();

export default function MeuPonto({ me, funcao }) {
  const manual = pontoManual(funcao);
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const [dia, setDia] = useState(null);
  const [ints, setInts] = useState([]);
  const [corrigir, setCorrigir] = useState(null);
  const [run, busy] = useAction();
  // O servidor atualiza o dia de hoje e fecha os anteriores antes de se ler.
  const load = useCallback(() => pontoMeu().then(() => meuPonto(me)).then((r) => { setD(r); setErro(""); }, (e) => setErro(errorText(e))), [me]);
  useEffect(() => { load(); }, [load]);
  usePontoMudou(load);
  const visto = dia || d?.hoje;
  useEffect(() => {
    if (!visto) return undefined;
    let vivo = true;
    pontoIntervalos(me, visto).then((r) => vivo && setInts(r), (e) => vivo && setErro(errorText(e)));
    return () => { vivo = false; };
  }, [me, visto, d]);
  if (erro) return <div className="banner orange" role="alert">{erro}</div>;
  if (!d) return <section className="panel eq-panel"><h2>O meu ponto</h2><div className="empty">A carregar…</div></section>;

  const x = d.dias.find((y) => y.dia === visto);
  const fechado = d.confirmado && visto < `${d.hoje.slice(0, 7)}-01`;
  const porJustificar = d.dias.filter((y) => y.estado_extra === "por_justificar" && !y.justificacao && y.dia < d.hoje);
  const doMes = d.dias.filter((y) => y.dia.slice(0, 7) === d.anterior.slice(0, 7));
  const pausas = ints.filter((i) => ["pausa", "almoco", "fora_leads"].includes(i.tipo));
  const EXTRA = { por_justificar: x?.justificacao ? "Horas a mais, à espera de decisão." : "", aceite: "Horas a mais aceites. Compensas em tempo.", nao_autorizado: "Horas a mais não autorizadas.", pedido: "Horas a mais pedidas pela gestão." };
  return (
    <>
      {porJustificar.map((y) => <Justificar key={y.dia} y={y} onFeito={load} />)}
      {!d.confirmado && doMes.length > 0 && (
        <section className="panel eq-panel">
          <h2>Confirmar o ponto de {nomeMes(d.anterior)}</h2>
          <p>{conta(doMes.length, "dia", "dias")} com registo, {horasMin(doMes.reduce((n, y) => n + y.trabalho_min, 0))} de trabalho. Vê os dias em baixo e corrige o que estiver errado. Depois de confirmares, já não muda.</p>
          <button type="button" className="btn primary" disabled={busy} onClick={async () => {
            if (confirm(`Confirmar o ponto de ${nomeMes(d.anterior)}? Depois já não o podes corrigir.`) && await run(() => pontoConfirmar(me, d.anterior), "Ponto confirmado")) load();
          }}>Confirmar {nomeMes(d.anterior)}</button>
        </section>
      )}
      <section className="panel eq-panel">
        <div className="eq-head"><h2>O meu ponto</h2>
          <input type="date" className="eq-data" aria-label="Dia" min={d.anterior} max={d.hoje} value={visto} onChange={(e) => { if (e.target.value) { setDia(e.target.value); setCorrigir(null); } }} /></div>
        {manual && visto === d.hoje && <div className="eq-picar"><Botoes /></div>}
        <BarraDia intervalos={ints} manual={manual} />
        {x && ints.length > 0 && <Numeros x={x} />}
        {x?.atraso && <p>Entrada depois das 9:40, fica marcada como atraso.</p>}
        {EXTRA[x?.estado_extra] && <p>{EXTRA[x.estado_extra]}</p>}
        {!manual && pausas.length > 0 && (
          <div>{pausas.map((i) => (
            <div className="eq-item" key={i.inicio}>
              <div className="eq-head"><b>{horaDe(i.inicio)} a {horaDe(i.fim)}</b><span>{TIPOS[i.tipo]}{i.descricao && i.tipo === "fora_leads" ? `: ${i.descricao}` : ""}</span>
                {!fechado && <button type="button" className="link" style={{ marginLeft: "auto" }} onClick={() => setCorrigir(corrigir === i.inicio ? null : i.inicio)}>{corrigir === i.inicio ? "Fechar" : "Corrigir"}</button>}</div>
              {corrigir === i.inicio && <Pausa corrigir p={{ inicio: ms(i.inicio), fim: ms(i.fim) }} onFeito={() => { setCorrigir(null); pontoMudou(); }} />}
            </div>
          ))}</div>
        )}
        {fechado && <p>Já confirmaste este mês.</p>}
        {!manual && <small className="sub" style={{ margin: 0, fontSize: 12 }}>O Leads guarda só a hora a que usas a app, nunca o que vês ou escreves.</small>}
      </section>
    </>
  );
}

function Justificar({ y, onFeito }) {
  const [run, busy] = useAction();
  const [texto, setTexto] = useState("");
  return (
    <section className="panel eq-panel">
      <h2>Horas a mais, {diaExtenso(y.dia)}</h2>
      <form className="eq-form" onSubmit={async (e) => { e.preventDefault(); if (await run(() => pontoJustificar(y.dia, texto), "Justificação enviada")) onFeito(); }}>
        <p>Trabalhaste {horasMin(y.trabalho_min)}. Passaste das 8 horas e 30 minutos, por isso precisamos de saber porquê.</p>
        <label className="f">Justificação<textarea required maxLength={1000} value={texto} onChange={(e) => setTexto(e.target.value)} /></label>
        <button type="submit" className="btn primary" disabled={busy || !texto.trim()}>Enviar justificação</button>
      </form>
    </section>
  );
}

export function Numeros({ x }) {
  return (
    <div className="eq-nums">
      <div><small>Início</small><b>{x.inicio ? horaDe(x.inicio) : ""}</b></div><div><small>Fim</small><b>{x.fim ? horaDe(x.fim) : ""}</b></div>
      <div><small>Trabalho</small><b>{horasMin(x.trabalho_min)}</b></div><div><small>Pausas e almoço</small><b>{horasMin(x.pausa_min + x.almoco_min)}</b></div>
    </div>
  );
}
