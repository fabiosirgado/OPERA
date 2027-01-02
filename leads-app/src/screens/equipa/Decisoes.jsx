import { useEffect, useState } from "react";
import { horasMin } from "../../lib/equipaPonto.js";
import { antecedencia, conta, diaCurto, intervaloExtenso, primeiroNome, quandoFalta } from "../../lib/equipaTextos.js";
import { comprovativoUrl, faltaDecidir, feriasAvaliar, feriasDecidir, feriasPropor, horasDecidir } from "../../lib/equipaApi.js";
import { Modal, useAction } from "../../ui/feedback.jsx";

// Só se pode enviar depois de o servidor responder.
export const pronta = (r) => Boolean(r?.semaforo);

// Pergunta ao servidor a cor das datas escolhidas, um instante depois da última mudança.
export function useAvaliacao({ id, user_id, inicio, fim }) {
  const [r, setR] = useState(null);
  useEffect(() => {
    setR(inicio && fim ? { aVerificar: true } : null);
    if (!inicio || !fim) return undefined;
    let vivo = true;
    const t = setTimeout(() => feriasAvaliar({ id, user_id, inicio, fim }).then((x) => vivo && setR(x), (e) => vivo && setR({ erro: e.message })), 350);
    return () => { vivo = false; clearTimeout(t); };
  }, [id, user_id, inicio, fim]);
  return r;
}

export function Cor({ r }) {
  if (!r) return null;
  if (r.aVerificar) return <div className="sub" role="status" style={{ margin: 0 }}>A verificar as datas…</div>;
  if (r.erro) return <div className="eq-cor no" role="status">{r.erro}</div>;
  if (r.semaforo === "verde") return <div className="eq-cor ok" role="status">{conta(r.dias_uteis, "dia útil", "dias úteis")}. Cumpre todas as regras.</div>;
  return (
    <div className="eq-cor no" role="status">{conta(r.dias_uteis, "dia útil", "dias úteis")}. {r.motivos.join(" ")} Só o Fábio pode abrir a exceção.
      {r.livres?.length > 0 && <> Semanas livres mais próximas: {r.livres.map((l) => intervaloExtenso(l.inicio, l.fim)).join(" ou ")}.</>}
    </div>
  );
}

export function Datas({ inicio, fim, min, onChange }) {
  return (
    <div className="g2">
      <label className="f">De<input type="date" required min={min} value={inicio} onChange={(e) => onChange(e.target.value, fim && fim >= e.target.value ? fim : e.target.value)} /></label>
      <label className="f">Até<input type="date" required min={inicio || min} value={fim} onChange={(e) => onChange(inicio, e.target.value)} /></label>
    </div>
  );
}

function ProporDatas({ f, nome, onClose, onMudou }) {
  const [run, busy] = useAction();
  const [livres, setLivres] = useState(null);
  const [d, setD] = useState({ inicio: "", fim: "" });
  useEffect(() => { feriasAvaliar({ id: f.id }).then((r) => setLivres(r.livres), () => setLivres([])); }, [f.id]);
  const r = useAvaliacao({ id: f.id, ...d });
  const enviar = async (e) => {
    e.preventDefault();
    if (await run(() => feriasPropor(f.id, d.inicio, d.fim), "Proposta enviada")) { onClose(); onMudou(); }
  };
  return (
    <Modal title="Propor outras datas" onClose={onClose}>
      <form onSubmit={enviar} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="sub">{nome} pediu {intervaloExtenso(f.inicio, f.fim)}. Se aceitar datas a verde, as férias ficam logo aprovadas.</div>
        {livres?.length > 0 && (
          <div className="f">Semanas livres mais próximas
            <div className="row" style={{ gap: 8 }}>{livres.map((l) => (
              <button key={l.inicio} type="button" className="btn sm" aria-pressed={l.inicio === d.inicio && l.fim === d.fim} onClick={() => setD({ inicio: l.inicio, fim: l.fim })}>{intervaloExtenso(l.inicio, l.fim)}</button>
            ))}</div>
          </div>
        )}
        <Datas {...d} onChange={(inicio, fim) => setD({ inicio, fim })} />
        <Cor r={r} />
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn primary" disabled={busy || !pronta(r)}>Enviar proposta</button>
        </div>
      </form>
    </Modal>
  );
}

// Um pedido de férias por decidir. nota: linha extra (quantos ficam a segurar os clientes).
export function PedidoFerias({ f, nome, admin, nota, onMudou }) {
  const [run, busy] = useAction();
  const [propor, setPropor] = useState(false);
  const verde = f.semaforo === "verde";
  const decide = (decisao, ok, pergunta) => async () => {
    if (pergunta && !confirm(pergunta)) return;
    await run(() => feriasDecidir(f.id, decisao), ok);
    // Mesmo com erro (por exemplo, já decidido por outra pessoa) a lista volta a ser lida.
    onMudou();
  };
  const B = (texto, onClick, cls = "") => <button key={texto} type="button" className={`btn sm ${cls}`} disabled={busy} onClick={onClick}>{texto}</button>;
  const recusar = B("Recusar", decide("recusar", "Férias recusadas", `Recusar as férias de ${primeiroNome(nome)}?`));
  const outras = B("Propor outras datas", () => setPropor(true));
  return (
    <div className="eq-item">
      <div className="eq-head"><b>{nome}</b><span>Férias, {intervaloExtenso(f.inicio, f.fim)}</span>
        <span className={`eq-tag ${verde ? "ok" : "no"}`}>{verde ? "Verde" : "Vermelho"}</span></div>
      {verde
        ? <p>{conta(f.dias_uteis, "dia útil", "dias úteis")}. Cumpre todas as regras. Pedido com {antecedencia(f.pedido_em, f.inicio)} de antecedência.</p>
        : <p className="no">{conta(f.dias_uteis, "dia útil", "dias úteis")}. {f.motivos_vermelho.join(" ")}{!admin && " Só o Fábio pode abrir a exceção."}</p>}
      {nota && <p>{nota}</p>}
      {f.proposta_inicio
        ? <p>À espera que {primeiroNome(nome)} responda à proposta: {intervaloExtenso(f.proposta_inicio, f.proposta_fim)}.</p>
        : (
          <div className="row" style={{ gap: 8 }}>
            {verde ? [B("Aprovar", decide("aprovar", "Férias aprovadas"), "primary"), recusar]
              : admin ? [outras, recusar, B("Abrir exceção", decide("aprovar", "Exceção aberta", `Abrir a exceção e aprovar as férias de ${primeiroNome(nome)}?`), "eq-perigo")]
                : [B("Enviar ao Fábio", decide("enviar_fabio", "Enviado ao Fábio")), outras]}
          </div>
        )}
      {propor && <ProporDatas f={f} nome={primeiroNome(nome)} onClose={() => setPropor(false)} onMudou={onMudou} />}
    </div>
  );
}

const ESTADO_FALTA = { por_decidir: ["Por decidir", "pin"], justificada: ["Justificada", "ok"], injustificada: ["Injustificada", "no"], comprovativo_pedido: ["Comprovativo pedido", "pin"] };

export function VerComprovativo({ path }) {
  const [run, busy] = useAction();
  // A janela abre já no clique: depois de esperar pelo link, o browser bloqueava-a.
  const abrir = () => {
    const w = window.open("", "_blank");
    run(() => comprovativoUrl(path).then((u) => { if (w) { w.opener = null; w.location.href = u; } else window.location.href = u; }, (e) => { w?.close(); throw e; }));
  };
  return <button type="button" className="link" disabled={busy} onClick={abrir}>Ver comprovativo</button>;
}

// Uma falta. decidir: mostra os botões (nunca nas faltas da própria pessoa, exceto o admin).
export function Falta({ f, nome, hoje, decidir = true, onMudou, children }) {
  const [run, busy] = useAction();
  const [texto, cor] = ESTADO_FALTA[f.estado];
  const B = (t, estado, ok, cls = "") => (
    <button type="button" className={`btn sm ${cls}`} disabled={busy} onClick={async () => { await run(() => faltaDecidir(f.id, estado), ok); onMudou(); }}>{t}</button>
  );
  return (
    <div className="eq-item">
      <div className="eq-head">{nome && <b>{nome}</b>}<span>Falta, {quandoFalta(f, hoje)}</span><span className={`eq-tag ${cor}`}>{texto}</span></div>
      <p>Motivo escrito: {f.motivo.trim().replace(/\.$/, "")}. {f.comprovativo_path ? <VerComprovativo path={f.comprovativo_path} /> : "Sem comprovativo."}</p>
      {decidir && ["por_decidir", "comprovativo_pedido"].includes(f.estado) && (
        <div className="row" style={{ gap: 8 }}>
          {B("Justificada", "justificada", "Falta justificada", "primary")}{B("Injustificada", "injustificada", "Falta injustificada")}
          {f.estado === "por_decidir" && !f.comprovativo_path && B("Pedir comprovativo", "comprovativo_pedido", "Comprovativo pedido")}
        </div>
      )}
      {children}
    </div>
  );
}

// Horas a mais de um dia, com a justificação da pessoa.
export function HorasAMais({ h, nome, hoje, decidir = true, onMudou }) {
  const [run, busy] = useAction();
  const B = (t, estado, ok, cls = "") => (
    <button type="button" className={`btn sm ${cls}`} disabled={busy} onClick={async () => { await run(() => horasDecidir(h.user_id, h.dia, estado), ok); onMudou(); }}>{t}</button>
  );
  return (
    <div className="eq-item">
      <div className="eq-head"><b>{nome}</b><span>{h.dia === hoje ? "hoje" : diaCurto(h.dia)}, {horasMin(h.trabalho_min)} de trabalho</span><span className="eq-tag pin">{h.justificacao ? "Horas a mais" : "Sem justificação"}</span></div>
      <p>{h.justificacao ? `Justificação: "${h.justificacao}"` : "Ainda não respondeu ao pedido de justificação."}</p>
      {h.justificacao && decidir && (
        <div className="row" style={{ gap: 8 }}>{B("Aceitar e compensar", "aceite", "Horas aceites, a compensar em tempo", "primary")}{B("Não autorizado", "nao_autorizado", "Horas não autorizadas")}</div>
      )}
      {h.justificacao && !decidir && <p>À espera do Fábio.</p>}
    </div>
  );
}
