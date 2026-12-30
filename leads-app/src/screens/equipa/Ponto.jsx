import { useCallback, useEffect, useRef, useState } from "react";
import { emLisboa, horasMin, pontoManual } from "../../lib/equipaPonto.js";
import { diaCurto } from "../../lib/equipaTextos.js";
import { pontoMeu, pontoPicar, pontoResponder, pontoSinal } from "../../lib/equipaApi.js";
import { useAction } from "../../ui/feedback.jsx";
import "./equipa.css";

export const horaDe = (t) => { const h = emLisboa(t).hora; return `${+h.slice(0, 2)}:${h.slice(3)}`; };
// O ponto aparece no menu e em O meu espaço: quando muda num sítio, o outro volta a ler.
const EVENTO = "equipa-ponto";
export const pontoMudou = () => window.dispatchEvent(new Event(EVENTO));
export function usePontoMudou(fn) {
  useEffect(() => { window.addEventListener(EVENTO, fn); return () => window.removeEventListener(EVENTO, fn); }, [fn]);
}

// No menu, em todos os ecrãs. Gestores de Leads: automático. As outras funções: botões.
export default function Ponto({ funcao }) {
  return pontoManual(funcao) ? <div className="eq-picar menu"><Botoes /></div> : <Automatico />;
}

// Fábio, Closer e Assistente de Operações: a própria pessoa diz quando começa, para e acaba.
export function Botoes() {
  const [p, setP] = useState(null);
  const [erro, setErro] = useState(false);
  const [outra, setOutra] = useState(false);
  const [hora, setHora] = useState("");
  const [saida, setSaida] = useState("");
  const [run, busy] = useAction();
  const load = useCallback(() => pontoMeu().then((r) => { setP(r); setErro(false); }, () => setErro(true)), []);
  useEffect(() => { load(); }, [load]);
  usePontoMudou(load);
  // De volta ao ecrã (outro dia, outro aparelho): confirma o estado.
  useEffect(() => {
    const ver = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", ver);
    return () => document.removeEventListener("visibilitychange", ver);
  }, [load]);
  if (!p) return <small>{erro ? <>Não foi possível ler o ponto. <button type="button" className="eq-mini" onClick={load}>Tentar outra vez</button></> : "A ler o ponto…"}</small>;

  const picar = (acao, ok) => async () => {
    if (outra && !hora) return;
    if (await run(() => pontoPicar(acao, outra ? hora : null), ok)) { setOutra(false); setHora(""); }
    pontoMudou();
  };
  const guardarSaida = async (e) => {
    e.preventDefault();
    if (await run(() => pontoPicar("sair", saida, p.esquecido).then(() => pontoMeu(p.esquecido)), "Dia terminado")) setSaida("");
    pontoMudou();
  };
  const B = (t, acao, ok, cls = "") => <button key={acao} type="button" className={cls} disabled={busy || (outra && !hora)} onClick={picar(acao, ok)}>{t}</button>;
  const { aberta } = p;
  const texto = !aberta ? (p.terminado ? `Dia terminado às ${horaDe(p.terminado)}` : "Ainda não iniciaste o dia")
    : aberta.tipo === "trabalho" ? `A trabalhar desde ${horaDe(p.inicio ?? aberta.inicio)}`
      : `${aberta.tipo === "almoco" ? "Almoço" : "Em pausa"} desde ${horaDe(aberta.inicio)}`;
  return (
    <>
      {p.esquecido && (
        <form className="eq-esq" onSubmit={guardarSaida}>
          <span>Não terminaste o dia {diaCurto(p.esquecido)}. A que horas acabaste?</span>
          <div><input type="time" required aria-label="Hora a que acabaste" value={saida} onChange={(e) => setSaida(e.target.value)} /><button type="submit" disabled={busy}>Guardar</button></div>
        </form>
      )}
      <b role="status">{texto}</b>
      <div className="eq-botoes">
        {!aberta && B(p.terminado ? "Voltar ao trabalho" : "Iniciar o dia", "entrar", "Dia iniciado", "on")}
        {aberta?.tipo === "trabalho" && [B("Pausa", "pausa", "Em pausa"), B("Almoço", "almoco", "Bom almoço"), B("Terminar o dia", "sair", "Dia terminado")]}
        {aberta && aberta.tipo !== "trabalho" && [B("Retomar", "retomar", "De volta ao trabalho", "on"), B("Terminar o dia", "sair", "Dia terminado")]}
      </div>
      {outra
        ? <div className="eq-outra"><label>Foi às <input type="time" value={hora} onChange={(e) => setHora(e.target.value)} /></label><button type="button" className="eq-mini" onClick={() => { setOutra(false); setHora(""); }}>Usar a hora de agora</button></div>
        : <button type="button" className="eq-mini" onClick={() => setOutra(true)}>Esqueci-me, foi a outra hora</button>}
    </>
  );
}

// Gestores de Leads: guarda só que a app está a ser usada (no máximo uma vez por minuto) e pergunta o que foi uma pausa.
const NAO_AGORA = "equipa-pausa-vista";
function Automatico() {
  const [pergunta, setPergunta] = useState(null);
  const ultimo = useRef(0);
  const load = useCallback(() => pontoMeu().then((r) => setPergunta(r.pergunta && sessionStorage.getItem(NAO_AGORA) !== String(r.pergunta.inicio) ? r.pergunta : null), () => {}), []);
  usePontoMudou(load);
  useEffect(() => {
    const usar = () => {
      if (document.visibilityState !== "visible" || Date.now() - ultimo.current < 60_000) return;
      const primeira = !ultimo.current;
      ultimo.current = Date.now();
      pontoSinal().then((voltou) => { if (voltou || primeira) load(); }, () => {});
    };
    usar();
    const eventos = ["pointerdown", "keydown", "wheel", "touchmove"];
    for (const e of eventos) window.addEventListener(e, usar, { passive: true });
    return () => { for (const e of eventos) window.removeEventListener(e, usar); };
  }, [load]);
  if (!pergunta) return null;
  return (
    <div className="eq-pergunta" role="dialog" aria-label="O que foi esta pausa">
      <Pausa p={pergunta} onFeito={() => { setPergunta(null); pontoMudou(); }} />
      <button type="button" className="link" onClick={() => { sessionStorage.setItem(NAO_AGORA, String(pergunta.inicio)); setPergunta(null); }}>Agora não, fica como pausa</button>
    </div>
  );
}

// "Estiveste 40 minutos sem atividade. O que foi?" p: { inicio, fim } em ms.
export function Pausa({ p, onFeito, corrigir }) {
  const [run, busy] = useAction();
  const [trabalho, setTrabalho] = useState(false);
  const [texto, setTexto] = useState("");
  const enviar = async (tipo) => { if (await run(() => pontoResponder(p.inicio, tipo, texto), "Ponto atualizado")) onFeito(); };
  const min = Math.round((p.fim - p.inicio) / 60_000);
  return (
    <form className="eq-form" onSubmit={(e) => { e.preventDefault(); enviar("fora_leads"); }}>
      {!corrigir && <b>Estiveste {min < 60 ? `${min} minutos` : horasMin(min)} sem atividade</b>}
      <span>Das {horaDe(p.inicio)} às {horaDe(p.fim)}. O que foi?</span>
      {trabalho
        ? (
          <>
            <label className="f">O que estiveste a fazer?<input autoFocus required maxLength={300} value={texto} onChange={(e) => setTexto(e.target.value)} /></label>
            <div className="row" style={{ gap: 8 }}><button type="submit" className="btn sm primary" disabled={busy || !texto.trim()}>Guardar</button><button type="button" className="btn sm" onClick={() => setTrabalho(false)}>Voltar</button></div>
          </>
        ) : (
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn sm" disabled={busy} onClick={() => enviar("pausa")}>Pausa</button>
            <button type="button" className="btn sm" disabled={busy} onClick={() => enviar("almoco")}>Almoço</button>
            <button type="button" className="btn sm primary" disabled={busy} onClick={() => setTrabalho(true)}>Trabalho fora do Leads</button>
          </div>
        )}
    </form>
  );
}
