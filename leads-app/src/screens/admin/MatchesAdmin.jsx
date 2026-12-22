import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { matchClienteDefinir, matchConfigGuardar, matchLerNotas, matchPainel } from "../../lib/matchesApi.js";
import { euros } from "../../lib/matches.js";
import { fmtDate } from "../../lib/format.js";
import { ToastProvider, useAction, useToast } from "../../ui/feedback.jsx";

const PASSOS = [["sugerido", "Sugeridos"], ["visto", "Vistos"], ["aceite", "Aceites"], ["contacto", "Contacto feito"], ["visita", "Visitas"], ["negocio", "Negócios"]];
const GRUPOS = [["base", "Na própria base"], ["rede", "Entre consultores"], ["direto", "Com investidores"]];

function Painel({ onOpenMatch }) {
  const [d, setD] = useState(null);
  const [per, setPer] = useState({ de: "", ate: "" });
  const [ler, setLer] = useState(null);
  const [run, busy] = useAction();
  const toast = useToast();
  const load = useCallback(() => matchPainel(per.de || null, per.ate || null).then(setD), [per]);
  useEffect(() => { run(load); }, [load, run]);
  if (!d) return <p className="sub">A carregar…</p>;
  const soma = (k) => GRUPOS.reduce((n, [g]) => n + d.funil[g][k], 0);
  const cliente = (c, patch) => run(() => matchClienteDefinir({ ...c, ...patch }), "Guardado").then(load);
  const rede = () => {
    const ligar = !d.config.rede_ligada;
    if (ligar && !window.confirm("Ligar a Rede OPERA? Os clientes com a rede aceite passam a ver cartões anónimos uns dos outros. Só depois de o contrato e a comissão estarem fechados.")) return;
    run(() => matchConfigGuardar({ ...d.config, rede_ligada: ligar }), ligar ? "Rede ligada" : "Rede desligada").then(load);
  };
  const lerNotas = () => run(async () => {
    let lidas = 0, r;
    do { r = await matchLerNotas(); lidas += r.lidas; setLer(lidas); } while (r.ha_mais);
    toast(`${lidas} leads lidas${r.falhas ? `, ${r.falhas} falharam` : ""}`); await load();
  }).then(() => setLer(null));
  return (
    <div className="madm">
      <div className="row inline-f"><label className="f">De<input type="date" value={per.de} onChange={(e) => setPer({ ...per, de: e.target.value })} /></label>
        <label className="f">Até<input type="date" value={per.ate} onChange={(e) => setPer({ ...per, ate: e.target.value })} /></label></div>
      <div className="stats">
        {[["Matches aceites", soma("aceite")], ["Visitas", soma("visita")], ["Negócios", soma("negocio")], ["Valor dos negócios", euros(d.valor)]].map(([l, v]) => <div key={l} className="stat"><span>{l}</span><b>{v}</b></div>)}
      </div>
      <div className="panel"><h3>Do match ao negócio</h3><div className="tbl"><table><thead><tr><th>Passo</th>{GRUPOS.map(([k, l]) => <th key={k} className="n">{l}</th>)}<th className="n">Total</th></tr></thead>
        <tbody>{PASSOS.map(([k, l]) => <tr key={k}><td>{l}</td>{GRUPOS.map(([g]) => <td key={g} className="n">{d.funil[g][k]}</td>)}<td className="n"><b>{soma(k)}</b></td></tr>)}</tbody></table></div>
        <p className="sub">Visitas e negócios contam o que os clientes respondem. O pedido segue {d.config.dias_seguimento} dias depois do match.</p></div>
      {d.parados.length > 0 && <div className="panel"><h3>Parados · {d.parados.length}</h3>{d.parados.map((p) => (
        <button key={p.id} type="button" className="mfalta" onClick={() => onOpenMatch(p.id, p.cliente_id)}><span><b>{p.cliente_oferta === p.cliente_procura ? p.cliente_oferta : `${p.cliente_oferta} e ${p.cliente_procura}`}</b><small>Aceite a {fmtDate(p.aceite_em)}</small></span><span className="mperg">{p.motivo}</span></button>))}</div>}
      {d.motivos.length > 0 && <div className="panel"><h3>Porque passam</h3><div className="bars">{d.motivos.map((x) => <div key={x.motivo} className="bar"><span className="bl">{x.motivo}</span><span className="bt"><span className="bf" style={{ width: `${(100 * x.n) / d.motivos[0].n}%` }} /></span><span className="bv">{x.n}</span></div>)}</div></div>}
      <div className="panel"><h3>Clientes</h3><div className="tbl"><table><thead><tr><th>Cliente</th><th>Matches</th><th>Tipo</th><th>Rede aceite</th><th className="n">Casas</th><th className="n">Procuras</th><th className="n">Por responder</th><th className="n">Aceites</th></tr></thead>
        <tbody>{d.clientes.map((c) => <tr key={c.id}><td>{c.nome}</td>
          <td><input type="checkbox" aria-label={`Matches de ${c.nome}`} checked={c.ativo} disabled={busy} onChange={(e) => cliente(c, { ativo: e.target.checked, rede: e.target.checked && c.rede })} /></td>
          <td><select aria-label={`Tipo de ${c.nome}`} value={c.tipo} disabled={busy} onChange={(e) => cliente(c, { tipo: e.target.value })}><option value="consultor">Consultor</option><option value="investidor">Investidor</option></select></td>
          <td><input type="checkbox" aria-label={`Rede de ${c.nome}`} checked={c.rede} disabled={busy || !c.ativo} onChange={(e) => (!e.target.checked || window.confirm(`${c.nome} já assinou a autorização para a rede?`)) && cliente(c, { rede: e.target.checked })} /></td>
          <td className="n">{c.ofertas}</td><td className="n">{c.procuras}</td><td className="n">{c.por_ver}</td><td className="n">{c.aceites}</td></tr>)}</tbody></table></div></div>
      <div className="panel mph"><div><h3>Rede OPERA {d.config.rede_ligada ? "ligada" : "desligada"}</h3><p className="sub">{d.config.limite_diario} cartões por dia e {d.config.horas_resposta} horas para responder. {d.repetidas > 0 && `${d.repetidas} pares bloqueados porque os dois clientes já têm a mesma pessoa.`}</p></div>
        <button type="button" className={`btn ${d.config.rede_ligada ? "" : "primary"}`} disabled={busy} onClick={rede}>{d.config.rede_ligada ? "Desligar a rede" : "Ligar a rede"}</button></div>
      <div className="panel mph"><div><h3>Leads antigas</h3><p className="sub">A IA lê as notas das leads já qualificadas e preenche o que têm e o que procuram.</p></div>
        <button type="button" className="btn" disabled={busy} onClick={lerNotas}>{ler != null ? `A ler… ${ler}` : "Ler as notas"}</button></div>
    </div>
  );
}

// O Dashboard Admin não é React: este separador monta-se dentro dele.
export function mountMatches(el, onOpenMatch) {
  const root = createRoot(el);
  root.render(<ToastProvider><Painel onOpenMatch={onOpenMatch} /></ToastProvider>);
  return () => setTimeout(() => root.unmount(), 0);
}
