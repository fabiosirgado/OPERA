import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { matchClienteDefinir, matchConfigGuardar, matchLerNotas, matchPainel } from "../../lib/matchesApi.js";
import { euros } from "../../lib/matches.js";
import { fmtDate } from "../../lib/format.js";
import { Modal, ToastProvider, useAction, useToast } from "../../ui/feedback.jsx";

const PASSOS = [["sugerido", "Sugeridos"], ["visto", "Vistos"], ["aceite", "Aceites"], ["contacto", "Contacto feito"], ["visita", "Visitas"], ["negocio", "Negócios"]];
const GRUPOS = [["base", "Na própria base"], ["rede", "Entre consultores"], ["direto", "Com investidores"]];

function Painel({ onOpenMatch }) {
  const [d, setD] = useState(null);
  const [per, setPer] = useState({ de: "", ate: "" });
  const [ler, setLer] = useState(null);
  const [edit, setEdit] = useState(null);
  const [precos, setPrecos] = useState(null);
  const [run, busy] = useAction();
  const toast = useToast();
  const load = useCallback(() => matchPainel(per.de || null, per.ate || null).then(setD), [per]);
  useEffect(() => { run(load); }, [load, run]);
  if (!d) return <p className="sub">A carregar…</p>;
  const soma = (k) => GRUPOS.reduce((n, [g]) => n + d.funil[g][k], 0);
  const guardar = (e) => {
    e.preventDefault();
    const antes = d.clientes.find((c) => c.id === edit.id);
    if (edit.rede && !antes.rede && !window.confirm(`${edit.nome} já assinou a autorização para a rede?`)) return;
    run(() => matchClienteDefinir(edit).then(() => true), "Guardado").then((r) => { if (r) { setEdit(null); load().catch(() => {}); } });
  };
  const set = (k) => (e) => setEdit((x) => ({ ...x, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const rede = () => {
    const ligar = !d.config.rede_ligada;
    if (ligar && !window.confirm("Ligar a Rede OPERA? Os clientes com a rede aceite passam a ver cartões anónimos uns dos outros. Só depois de o contrato e a comissão estarem fechados.")) return;
    run(() => matchConfigGuardar({ ...d.config, rede_ligada: ligar }), ligar ? "Rede ligada" : "Rede desligada").then(load);
  };
  const lerNotas = () => run(async () => {
    let faltam = await matchLerNotas(), parado = 0;
    if (!faltam) { toast("Não há notas novas para ler"); return; }
    // A leitura corre no servidor: aqui só se acompanha. Sem progresso durante 2 minutos, deixa de esperar.
    while (faltam > 0 && parado < 24) {
      setLer(faltam);
      await new Promise((r) => setTimeout(r, 5000));
      const agora = await matchLerNotas(false);
      parado = agora < faltam ? 0 : parado + 1; faltam = agora;
    }
    toast(faltam ? `Ficaram ${faltam} leads por ler. O servidor volta a tentar sozinho.` : "Notas lidas"); await load();
  }).then(() => setLer(null));
  return (
    <div className="madm">
      <div className="row inline-f"><label className="f">De<input type="date" value={per.de} onChange={(e) => setPer({ ...per, de: e.target.value })} /></label>
        <label className="f">Até<input type="date" value={per.ate} onChange={(e) => setPer({ ...per, ate: e.target.value })} /></label></div>
      <div className="stats">
        {[["Matches aceites", soma("aceite")], ["Visitas", soma("visita")], ["Negócios", soma("negocio")], ["Valor dos negócios", euros(d.valor)], ["Receita mensal do Match", euros(d.receita_match)], ["Investidores com Match", d.investidores], ["Referências aceites", `${d.referencias.aceites} de ${d.referencias.passadas}`], ["Receita de referências", euros(d.referencias.valor)]].map(([l, v]) => <div key={l} className="stat"><span>{l}</span><b>{v}</b></div>)}
      </div>
      <div className="panel"><h3>Do match ao negócio</h3><div className="tbl"><table><thead><tr><th>Passo</th>{GRUPOS.map(([k, l]) => <th key={k} className="n">{l}</th>)}<th className="n">Total</th></tr></thead>
        <tbody>{PASSOS.map(([k, l]) => <tr key={k}><td>{l}</td>{GRUPOS.map(([g]) => <td key={g} className="n">{d.funil[g][k]}</td>)}<td className="n"><b>{soma(k)}</b></td></tr>)}</tbody></table></div>
        <p className="sub">Visitas e negócios contam o que os clientes respondem. O pedido segue {d.config.dias_seguimento} dias depois do match.</p></div>
      {d.parados.length > 0 && <div className="panel"><h3>Parados · {d.parados.length}</h3>{d.parados.map((p) => (
        <button key={p.id} type="button" className="mfalta" onClick={() => onOpenMatch(p.id, p.cliente_id)}><span><b>{p.cliente_oferta === p.cliente_procura ? p.cliente_oferta : `${p.cliente_oferta} e ${p.cliente_procura}`}</b><small>Aceite a {fmtDate(p.aceite_em)}</small></span><span className="mperg">{p.motivo}</span></button>))}</div>}
      {d.motivos.length > 0 && <div className="panel"><h3>Porque passam</h3><div className="bars">{d.motivos.map((x) => <div key={x.motivo} className="bar"><span className="bl">{x.motivo}</span><span className="bt"><span className="bf" style={{ width: `${(100 * x.n) / d.motivos[0].n}%` }} /></span><span className="bv">{x.n}</span></div>)}</div></div>}
      <div className="panel"><h3>Clientes</h3><div className="tbl"><table><thead><tr><th>Cliente</th><th>Tipo</th><th>Match</th><th>Rede</th><th>Referências</th><th className="n">Casas</th><th className="n">Procuras</th><th className="n">Por responder</th><th className="n">Aceites</th><th><span className="vh">Editar</span></th></tr></thead>
        <tbody>{d.clientes.map((c) => <tr key={c.id}><td>{c.nome}</td>
          <td>{c.ativo ? (c.tipo === "investidor" ? "Investidor" : "Consultor") : ""}</td>
          <td>{!c.ativo ? "Desligado" : c.em_revisao ? "Em revisão" : c.tipo === "consultor" ? "Ligado" : c.com_acesso ? `${euros(c.mensalidade)}/mês${c.valido_ate ? ` até ${fmtDate(c.valido_ate)}` : ""}` : c.acesso === "completo" ? "Acabou" : "Só amostra"}</td>
          <td>{c.ativo && c.rede ? "Sim" : "Não"}</td><td>{c.recebe_referencias ? c.zonas_texto : c.tipo === "investidor" && c.ativo ? "Passa" : "Não"}</td>
          <td className="n">{c.ofertas}</td><td className="n">{c.procuras}</td><td className="n">{c.por_ver}</td><td className="n">{c.aceites}</td><td><button type="button" className="link" onClick={() => setEdit({ ...c, mensalidade: c.mensalidade ?? d.config.match_investidor_valor, valido_ate: c.valido_ate ?? "", zonas_texto: c.zonas_texto ?? "" })}>Editar</button></td></tr>)}</tbody></table></div></div>
      <div className="panel mph"><div><h3>Rede OPERA {d.config.rede_ligada ? "ligada" : "desligada"}</h3><p className="sub">{d.config.limite_diario} cartões por dia e {d.config.horas_resposta} horas para responder. {d.repetidas > 0 && `Pares bloqueados porque os dois clientes já têm a mesma pessoa: ${d.repetidas}.`}</p></div>
        <button type="button" className={`btn ${d.config.rede_ligada ? "" : "primary"}`} disabled={busy} onClick={rede}>{d.config.rede_ligada ? "Desligar a rede" : "Ligar a rede"}</button></div>
      <div className="panel mph"><div><h3>Preços</h3><p className="sub">Match para investidores: {euros(d.config.match_investidor_valor)} por mês, além do SA. Referência aceite por um consultor: {euros(d.config.referencia_valor)}. Valores sem IVA.</p></div>
        <button type="button" className="btn" onClick={() => setPrecos({ ...d.config })}>Mudar</button></div>
      {d.referencias_por_faturar.length > 0 && <div className="panel"><h3>Referências a faturar no período</h3>{d.referencias_por_faturar.map((r) => <div key={r.cliente} className="mcart"><b>{r.cliente}</b><span>{r.n} × referência · {euros(r.valor)}</span></div>)}</div>}
      <div className="panel mph"><div><h3>Leitura das notas</h3><p className="sub">A IA lê sozinha as notas novas das leads qualificadas dos clientes com matches ligados. O botão lê já as que faltam.</p></div>
        <button type="button" className="btn" disabled={busy} onClick={lerNotas}>{ler != null ? `A ler, faltam ${ler}` : "Ler as notas"}</button></div>
      {edit && <Modal title={edit.nome} onClose={() => setEdit(null)}><form className="mform" onSubmit={guardar}>
        <label className="radio"><input type="checkbox" checked={edit.ativo} onChange={(e) => setEdit({ ...edit, ativo: e.target.checked, rede: e.target.checked && edit.rede })} />Matches ligados</label>
        {edit.ativo && <label className="f">Quem vê<select value={edit.em_revisao ? "opera" : "cliente"} onChange={(e) => setEdit({ ...edit, em_revisao: e.target.value === "opera" })}><option value="opera">Só a OPERA (em revisão)</option><option value="cliente">OPERA e cliente</option></select></label>}
        <label className="f">Tipo de cliente<select value={edit.tipo} onChange={set("tipo")}><option value="consultor">Consultor</option><option value="investidor">Investidor (SA + Match)</option></select></label>
        <label className="radio"><input type="checkbox" checked={edit.rede} disabled={!edit.ativo} onChange={set("rede")} />Aceitou a Rede OPERA por escrito</label>
        {edit.tipo === "investidor" ? <>
          <label className="f">Acesso ao Match<select value={edit.acesso} onChange={set("acesso")}><option value="amostra">Só amostra (ainda não paga)</option><option value="completo">Completo</option></select></label>
          <div className="g2"><label className="f">Match por mês (€)<input type="number" min="0" step="any" required value={edit.mensalidade} onChange={set("mensalidade")} /></label>
            <label className="f">Pago até (opcional)<input type="date" value={edit.valido_ate} onChange={set("valido_ate")} /></label></div></>
          : <><label className="radio"><input type="checkbox" checked={edit.recebe_referencias} onChange={set("recebe_referencias")} />Recebe referências de investidores ({euros(d.config.referencia_valor)} cada)</label>
            {edit.recebe_referencias && <label className="f">Zonas em que trabalha<input required value={edit.zonas_texto} onChange={set("zonas_texto")} placeholder="Ex.: Odivelas, Loures" /></label>}</>}
        <div className="actions"><button type="button" className="btn" onClick={() => setEdit(null)}>Cancelar</button><button type="submit" className="btn primary" disabled={busy}>Guardar</button></div></form></Modal>}
      {precos && <Modal title="Preços" onClose={() => setPrecos(null)}><form className="mform" onSubmit={(e) => { e.preventDefault(); run(() => matchConfigGuardar(precos).then(() => true), "Guardado").then((r) => { if (r) { setPrecos(null); load().catch(() => {}); } }); }}>
        <label className="f">Match para investidores, por mês (€)<input type="number" min="0" step="any" required value={precos.match_investidor_valor} onChange={(e) => setPrecos({ ...precos, match_investidor_valor: e.target.value })} /></label>
        <label className="f">Cada referência aceite (€)<input type="number" min="0" step="any" required value={precos.referencia_valor} onChange={(e) => setPrecos({ ...precos, referencia_valor: e.target.value })} /></label>
        <span className="sub" style={{ margin: 0 }}>O novo valor do Match vale para clientes novos. O das referências vale para as próximas que forem aceites.</span>
        <div className="actions"><button type="submit" className="btn primary" disabled={busy}>Guardar</button></div></form></Modal>}
    </div>
  );
}

// O Dashboard Admin não é React: este separador monta-se dentro dele.
export function mountMatches(el, onOpenMatch) {
  const root = createRoot(el);
  root.render(<ToastProvider><Painel onOpenMatch={onOpenMatch} /></ToastProvider>);
  return () => setTimeout(() => root.unmount(), 0);
}
