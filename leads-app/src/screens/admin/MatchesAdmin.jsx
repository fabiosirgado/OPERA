import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { matchClienteDefinir, matchConfigGuardar, matchLerNotas, matchPainel, matchPainelRede } from "../../lib/matchesApi.js";
import { euros, quando, tituloDe } from "../../lib/matches.js";
import { fmtDate } from "../../lib/format.js";
import { Estado } from "../../ui/matchBits.jsx";
import { Modal, ToastProvider, useAction, useToast } from "../../ui/feedback.jsx";

const PASSOS = [["sugerido", "Sugeridos"], ["visto", "Vistos"], ["aceite", "Aceites"], ["contacto", "Contacto feito"], ["visita", "Visitas"], ["negocio", "Negócios"]];
const FUNIL = [["sugestoes", "Sugestões"], ["resposta", "Com resposta"], ["sim", "Disseram sim"], ["aceites", "Matches aceites"], ["visitas", "Visitas"], ["negocios", "Negócios"]];
const GRUPOS = [["base", "Na própria base"], ["rede", "Entre consultores"], ["direto", "Com investidores"]];

function Painel({ onOpenMatch }) {
  const [d, setD] = useState(null);
  const [r, setR] = useState(null);
  const [per, setPer] = useState({ de: "", ate: "" });
  const [ler, setLer] = useState(null);
  const [edit, setEdit] = useState(null);
  const [precos, setPrecos] = useState(null);
  const [run, busy] = useAction();
  const toast = useToast();
  const load = useCallback(() => Promise.all([matchPainel(per.de || null, per.ate || null), matchPainelRede(per.de || null, per.ate || null)]).then(([x, y]) => { setD(x); setR(y); }), [per]);
  useEffect(() => { run(load); }, [load, run]);
  if (!d || !r) return <p className="sub">A carregar…</p>;
  const soma = (k) => GRUPOS.reduce((n, [g]) => n + d.funil[g][k], 0);
  const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  const precisa = [
    d.parados.length > 0 && `${plural(d.parados.length, "match aceite está parado", "matches aceites estão parados")}.`,
    ...r.clientes.filter((c) => c.sugestoes >= 5 && c.responderam < c.sugestoes / 2 && c.responderam > 0).slice(0, 3).map((c) => `${c.nome} só respondeu a ${c.responderam} das ${c.sugestoes} sugestões.`),
    ...d.clientes.filter((c) => c.ativo && c.em_revisao).map((c) => `${c.nome} está em revisão: vê os matches e decide se já pode vê-los.`),
    ...d.clientes.filter((c) => c.ativo && c.rede && d.config.rede_ligada && !r.clientes.find((x) => x.id === c.id)?.regras_aceites_em).map((c) => `${c.nome} ainda não aceitou as regras da rede.`),
  ].filter(Boolean);
  const guardar = (e) => {
    e.preventDefault();
    const antes = d.clientes.find((c) => c.id === edit.id);
    if (edit.rede && !antes.rede && !window.confirm(`${edit.nome} já assinou o contrato para a rede?`)) return;
    run(() => matchClienteDefinir(edit).then(() => true), "Guardado").then((r) => { if (r) { setEdit(null); load().catch(() => {}); } });
  };
  const set = (k) => (e) => setEdit((x) => ({ ...x, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const rede = () => {
    const ligar = !d.config.rede_ligada;
    if (ligar && !window.confirm("Ligar a Rede OPERA? Os clientes convidados veem as regras e, depois de as aceitarem, passam a ver cartões anónimos uns dos outros. Só depois de o contrato e a comissão estarem fechados.")) return;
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
      <div className="mdtopo">
        <div className="mhero"><b>Matches aceites pelos dois</b><strong>{r.funil.aceites}</strong><span>{r.funil.aceites && !r.funil.visitas && !r.funil.negocios ? "Ainda sem visitas nem negócios." : d.config.rede_ligada || r.funil.aceites ? `${r.funil.visitas} já ${r.funil.visitas === 1 ? "deu" : "deram"} visita e ${r.funil.negocios} ${r.funil.negocios === 1 ? "deu" : "deram"} negócio.` : "A Rede OPERA ainda está desligada."}</span></div>
        <div className="panel mfunil"><h3>Da sugestão ao negócio</h3>{FUNIL.map(([k, l], i) => { const v = r.funil[k], antes = i ? r.funil[FUNIL[i - 1][0]] : 0; return (
          <div key={k}><span>{l}</span><i><i className={`f${i}`} style={{ width: `${r.funil.sugestoes ? Math.max(v ? 1.5 : 0, (100 * v) / r.funil.sugestoes) : 0}%` }} /></i><span><b>{v}</b>{i ? (antes ? `${Math.round((100 * v) / antes)}%` : "") : "na rede"}</span></div>); })}</div>
      </div>
      <div className="panel mfaixa"><h3>Na própria base de cada cliente</h3>{[["sugerido", "matches encontrados"], ["visto", "abertos"], ["aceite", "aceites"], ["visita", "com visita"], ["negocio", "negócios"]].map(([k, l]) => <span key={k}><b>{d.funil.base[k]}</b>{l}</span>)}</div>
      <div className="mdgrid">
        <div className="panel"><h3>Por cliente</h3><p className="sub">Cada match da rede conta para os dois consultores.</p>
          {r.clientes.length ? <div className="tbl"><table><thead><tr><th>Cliente</th><th className="n">Sugestões</th><th className="n">Responderam</th><th className="n">Matches</th><th className="n">Visitas</th><th className="n">Negócios</th></tr></thead>
            <tbody>{r.clientes.map((c) => <tr key={c.id}><td><b>{c.nome}</b></td>{["sugestoes", "responderam", "matches", "visitas", "negocios"].map((k) => <td key={k} className="n">{c[k]}</td>)}</tr>)}</tbody></table></div> : <p className="sub">Ainda não há clientes com os matches ligados.</p>}</div>
        <div className="panel"><h3>Porque passam</h3>{!d.motivos.length && <p className="sub">Ainda ninguém passou um match.</p>}
          {d.motivos.map((x) => <div key={x.motivo} className="mmotivo"><span>{x.motivo}<b>{x.n}</b></span><i><i style={{ width: `${(100 * x.n) / d.motivos[0].n}%` }} /></i></div>)}</div>
        <div className="panel"><h3>Últimos matches aceites</h3>{!r.ultimos.length && <p className="sub">Ainda não há matches aceites.</p>}
          {r.ultimos.map((m) => <button key={m.id} type="button" className="mlinha" onClick={() => onOpenMatch(m.id, m.cliente_id)}><span className="mlx"><b>{m.cliente_oferta === m.cliente_procura ? m.cliente_oferta : `${m.cliente_oferta} e ${m.cliente_procura}`}</b><span>{tituloDe(m.casa)}, {quando(m.aceite_em)}</span></span><Estado m={m} /></button>)}</div>
        <div className="mprecisa"><h3>A precisar de ti</h3>{precisa.length ? precisa.map((t) => <p key={t}>{t}</p>) : <p>Nada parado. Está tudo a andar.</p>}
          {d.parados.slice(0, 5).map((p) => <button key={p.id} type="button" onClick={() => onOpenMatch(p.id, p.cliente_id)}>{p.cliente_oferta === p.cliente_procura ? p.cliente_oferta : `${p.cliente_oferta} e ${p.cliente_procura}`}<small>{p.motivo}, aceite {quando(p.aceite_em)}</small></button>)}</div>
      </div>
      <h2 className="mdh">Receita e definições</h2>
      <div className="stats">
        {[["Valor dos negócios", euros(d.valor)], ["Receita mensal do Match", euros(d.receita_match)], ["Investidores com Match", d.investidores], ["Referências aceites", `${d.referencias.aceites} de ${d.referencias.passadas}`], ["Receita de referências", euros(d.referencias.valor)]].map(([l, v]) => <div key={l} className="stat"><span>{l}</span><b>{v}</b></div>)}
      </div>
      <div className="panel"><h3>Do match ao negócio</h3><div className="tbl"><table><thead><tr><th>Passo</th>{GRUPOS.map(([k, l]) => <th key={k} className="n">{l}</th>)}<th className="n">Total</th></tr></thead>
        <tbody>{PASSOS.map(([k, l]) => <tr key={k}><td>{l}</td>{GRUPOS.map(([g]) => <td key={g} className="n">{d.funil[g][k]}</td>)}<td className="n"><b>{soma(k)}</b></td></tr>)}</tbody></table></div>
        <p className="sub">Visitas e negócios contam o que os clientes respondem. O pedido segue {d.config.dias_seguimento} dias depois do match.</p></div>
      <div className="panel"><h3>Definições de cada cliente</h3><div className="tbl"><table><thead><tr><th>Cliente</th><th>Tipo</th><th>Match</th><th>Rede</th><th>Referências</th><th className="n">Casas</th><th className="n">Procuras</th><th className="n">Por responder</th><th className="n">Aceites</th><th><span className="vh">Editar</span></th></tr></thead>
        <tbody>{d.clientes.map((c) => <tr key={c.id}><td>{c.nome}</td>
          <td>{c.ativo ? (c.tipo === "investidor" ? "Investidor" : "Consultor") : ""}</td>
          <td>{!c.ativo ? "Desligado" : c.em_revisao ? "Em revisão" : c.tipo === "consultor" ? "Ligado" : c.com_acesso ? `${euros(c.mensalidade)}/mês${c.valido_ate ? ` até ${fmtDate(c.valido_ate)}` : ""}` : c.acesso === "completo" ? "Acabou" : "Só amostra"}</td>
          <td>{!c.ativo || !c.rede ? "Não" : r.clientes.find((x) => x.id === c.id)?.regras_aceites_em ? "Sim" : "Falta aceitar as regras"}</td><td>{c.recebe_referencias ? c.zonas_texto : c.tipo === "investidor" && c.ativo ? "Passa" : "Não"}</td>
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
        <label className="radio"><input type="checkbox" checked={edit.rede} disabled={!edit.ativo} onChange={set("rede")} />Convidado para a Rede OPERA (contrato assinado)</label>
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
