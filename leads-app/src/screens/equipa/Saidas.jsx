import { useCallback, useEffect, useState } from "react";
import { feriasNaSaida, passosSaida, sugerirSaida } from "../../lib/equipaDocumentos.js";
import { conta, diaCurto, intervaloExtenso, primeiroNome } from "../../lib/equipaTextos.js";
import { adminForaAnular, adminForaMarcar, fichaGuardar, saidaAnular, saidaCarteira, saidaIniciar, saidasGestao } from "../../lib/equipaApi.js";
import { errorText } from "../../lib/format.js";
import { useAction } from "../../ui/feedback.jsx";
import { Passos } from "./Documentos.jsx";

const EQUIPAMENTO = [["portatil", "Portátil", { empresa: "Da empresa", proprio: "Próprio" }], ["auscultadores", "Auscultadores", { entregues: "Entregues", proprios: "Próprios" }],
  ["cloudtalk", "Número CloudTalk", { ativo: "Ativo", nao_usa: "Não usa" }]];
const dataAno = (s) => `${diaCurto(s)} ${s.slice(0, 4)}`;

export default function Saidas({ admin, me }) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const load = useCallback(() => saidasGestao().then((r) => { setD(r); setErro(""); }, (e) => setErro(errorText(e))), []);
  useEffect(() => { load(); }, [load]);
  if (!d) return erro ? <div className="banner orange" role="alert">{erro}</div> : <div className="sub">A carregar…</div>;
  return (
    <>
      <div className="eq-cols" style={{ marginTop: 16 }}>
        <Fora d={d} admin={admin} onMudou={load} />
        {d.saidas.map((s) => <Saida key={s.id} s={s} d={d} admin={admin} me={me} onMudou={load} />)}
        {(admin || d.saidas.length === 0) && <NovaSaida d={d} admin={admin} onMudou={load} />}
      </div>
      <Equipamento d={d} admin={admin} me={me} onMudou={load} />
    </>
  );
}

function Fora({ d, admin, onMudou }) {
  const [run, busy] = useAction();
  const [v, setV] = useState({ inicio: "", fim: "" });
  const marcar = async (e) => { e.preventDefault(); if (await run(() => adminForaMarcar(v.inicio, v.fim), "Datas marcadas")) { setV({ inicio: "", fim: "" }); onMudou(); } };
  return (
    <section className="panel eq-panel">
      <h2>Quando o Fábio está fora</h2>
      {admin && <form className="eq-form" onSubmit={marcar}><div className="g2">
        <label className="f">De<input type="date" required min={d.hoje} value={v.inicio} onChange={(e) => setV({ inicio: e.target.value, fim: v.fim < e.target.value ? e.target.value : v.fim })} /></label>
        <label className="f">Até<input type="date" required min={v.inicio || d.hoje} value={v.fim} onChange={(e) => setV({ ...v, fim: e.target.value })} /></label></div>
        <button type="submit" className="btn" disabled={busy}>Marcar datas</button></form>}
      {d.ausencias.length === 0 && <div className="empty">Sem datas marcadas.</div>}
      <div>{d.ausencias.map((a) => <div className="eq-item" key={a.id}><div className="eq-head"><b>{intervaloExtenso(a.inicio, a.fim)}</b>
        {admin && <button type="button" className="link" style={{ marginLeft: "auto" }} disabled={busy} onClick={async () => { if (confirm("Retirar estas datas?") && await run(() => adminForaAnular(a.id), "Datas retiradas")) onMudou(); }}>Retirar</button>}</div></div>)}</div>
      <p>Nestas datas a Mónica aprova o que está verde. Exceções e redistribuições esperam. A Ana e a Mónica não podem marcar férias aqui.</p>
    </section>
  );
}

function NovaSaida({ d, admin, onMudou }) {
  const [run, busy] = useAction();
  const [v, setV] = useState({ user_id: "", dia: "" });
  const podem = d.pessoas.filter((p) => p.ativo && p.funcao !== "admin" && !d.saidas.some((s) => s.user_id === p.user_id));
  const nome = primeiroNome(podem.find((p) => p.user_id === v.user_id)?.nome);
  const iniciar = async (e) => {
    e.preventDefault();
    if (!confirm(`Iniciar a saída de ${nome}? Os acessos são cortados a ${dataAno(v.dia)}, às 19h. Até lá podes mudar a data ou anular.`)) return;
    if (await run(() => saidaIniciar(v.user_id, v.dia), "Saída iniciada")) { setV({ user_id: "", dia: "" }); onMudou(); }
  };
  return (
    <section className="panel eq-panel">
      <h2>Saída de um colaborador</h2>
      {!admin ? <div className="empty">Não há saídas a decorrer. Só o Fábio inicia uma saída.</div> : (
        <form className="eq-form" onSubmit={iniciar}><div className="g2">
          <label className="f">Quem sai<select required value={v.user_id} onChange={(e) => setV({ ...v, user_id: e.target.value })}><option value="">Escolher</option>{podem.map((p) => <option key={p.user_id} value={p.user_id}>{p.nome}</option>)}</select></label>
          <label className="f">Último dia<input type="date" required min={d.hoje} value={v.dia} onChange={(e) => setV({ ...v, dia: e.target.value })} /></label></div>
          <button type="submit" className="btn eq-perigo" disabled={busy}>Iniciar saída</button></form>
      )}
      <p>O passo 4 corre sozinho no último dia, às 19h. Os outros são da Mónica.</p>
    </section>
  );
}

function Saida({ s, d, admin, me, onMudou }) {
  const [run, busy] = useAction();
  const [dia, setDia] = useState(null);
  const p = d.pessoas.find((x) => x.user_id === s.user_id);
  const nome = primeiroNome(p?.nome), cortado = Boolean(s.acessos_cortados_em);
  const sugestao = sugerirSaida({ sai: s.user_id, pessoas: d.pessoas, saidas: d.saidas, linhas: d.linhas });
  const ferias = feriasNaSaida(p, d.ferias, s.ultimo_dia);
  const passos = passosSaida({ passos: d.passos.filter((x) => x.user_id === s.user_id), saida: s, clientes: sugestao.clientes }).map((x) => ({ ...x,
    nota: x.chave === "ferias" ? `Último dia ${dataAno(s.ultimo_dia)}. ${conta(ferias.livres, "dia", "dias")} por gozar, de ${ferias.total}. Confirmar com a contabilidade.`
      : x.chave === "acessos" ? `${cortado ? "Leads cortado." : `Leads corta a ${dataAno(s.ultimo_dia)}, às 19h.`} Marca quando o CloudTalk e o WhatsApp estiverem cortados.`
        : x.chave === "carteira" && s.carteira_aprovada_em && !s.carteira_passada_em ? "Aprovada. Passa às 19h do último dia." : null }));
  const anular = async () => {
    if (confirm(`Anular a saída de ${nome}?${cortado ? " Volta a ter acesso ao Leads. Os clientes já passados ficam com quem estão." : ""}`) && await run(() => saidaAnular(s.user_id), "Saída anulada")) onMudou();
  };
  const mudar = async (e) => { e.preventDefault(); if (await run(() => saidaIniciar(s.user_id, dia), "Data mudada")) { setDia(null); onMudou(); } };
  return (
    <section className="panel eq-panel">
      <div className="eq-head"><h2>Saída de {p?.nome}</h2><span className={`eq-tag ${cortado ? "no" : "pin"}`}>{cortado ? "Acessos cortados" : `Último dia ${diaCurto(s.ultimo_dia)}`}</span></div>
      {s.erro && <div className="banner orange" role="alert">Os clientes não passaram: {s.erro}</div>}
      <Passos passos={passos} numeros pode={admin || s.user_id !== me} onMudou={onMudou} />
      {!s.carteira_passada_em && sugestao.clientes > 0 && <Carteira s={s} d={d} admin={admin} nome={nome} sugestao={sugestao} onMudou={onMudou} />}
      <p>O passo 4 corre sozinho no último dia, às 19h. Os outros são da Mónica. A pasta e o histórico ficam guardados.</p>
      {admin && dia !== null && <form className="row" style={{ gap: 8 }} onSubmit={mudar}><label className="f">Último dia<input type="date" required min={d.hoje} value={dia} onChange={(e) => setDia(e.target.value)} /></label><button type="submit" className="btn sm primary" disabled={busy}>Guardar</button></form>}
      {admin && <div className="row" style={{ gap: 8 }}>{!cortado && <button type="button" className="btn sm" onClick={() => setDia(dia === null ? s.ultimo_dia : null)}>{dia === null ? "Mudar data" : "Fechar"}</button>}
        <button type="button" className="btn sm" disabled={busy} onClick={anular}>Anular saída</button></div>}
    </section>
  );
}

function Carteira({ s, d, admin, nome, sugestao, onMudou }) {
  const [run, busy] = useAction();
  const [para, setPara] = useState({});
  const [mudar, setMudar] = useState(false);
  const aprovada = Boolean(s.carteira_aprovada_em), editar = admin && (!aprovada || mudar);
  const clientes = d.linhas.filter((l) => l.gestores.includes(s.user_id) && l.gestores.length === 1);
  const escolha = (id) => para[id] ?? (s.itens.find((i) => i.client_id === id) || sugestao.itens.find((i) => i.client_id === id))?.para_user_id ?? "";
  const quem = (id) => primeiroNome(d.pessoas.find((p) => p.user_id === id)?.nome) || "Por escolher";
  const aprovar = async () => {
    const itens = clientes.map((l) => ({ client_id: l.client_id, para_user_id: escolha(l.client_id) }));
    if (await run(() => { if (itens.some((i) => !i.para_user_id)) throw new Error("Há clientes sem ninguém escolhido."); return saidaCarteira(s.user_id, itens); }, "Passagem aprovada")) { setMudar(false); onMudou(); }
  };
  return (
    <>
      <div className="eq-head eq-sec"><h2 style={{ border: 0, padding: 0 }}>Quem fica com os clientes de {nome}</h2><span className={`eq-tag ${aprovada ? "ok" : "pin"}`}>{aprovada ? "Aprovada" : admin ? "À espera de ti" : "À espera do Fábio"}</span></div>
      <div>{clientes.map((l) => <div className="eq-cli" key={l.client_id}><b>{l.nome}</b>{editar ? (
        <select aria-label={`Quem fica com ${l.nome}`} value={escolha(l.client_id)} onChange={(e) => setPara({ ...para, [l.client_id]: e.target.value })}><option value="">Escolher</option>{sugestao.ficam.map((id) => <option key={id} value={id}>{quem(id)}</option>)}</select>
      ) : <span>passa para {quem(escolha(l.client_id))}</span>}</div>)}</div>
      {editar && <div><button type="button" className="btn primary" disabled={busy} onClick={aprovar}>Aprovar passagem</button></div>}
      {admin && aprovada && !mudar && <div><button type="button" className="btn sm" onClick={() => setMudar(true)}>Trocar clientes</button></div>}
    </>
  );
}

function Equipamento({ d, admin, me, onMudou }) {
  const [run, busy] = useAction();
  const guardar = async (p, k, v) => { if (await run(() => fichaGuardar(p.user_id, { equipamento: { ...p.equipamento, [k]: v || null } }), "Equipamento guardado")) onMudou(); };
  return (
    <section className="panel eq-panel" style={{ marginTop: 16 }}>
      <h2>Equipamento</h2>
      <div className="eq-tbl"><table>
        <thead><tr><th scope="col">Pessoa</th>{EQUIPAMENTO.map(([k, t]) => <th key={k} scope="col">{t}</th>)}</tr></thead>
        <tbody>{d.pessoas.filter((p) => p.ativo || d.saidas.some((s) => s.user_id === p.user_id)).map((p) => (
          <tr key={p.user_id}><th scope="row">{p.nome}</th>{EQUIPAMENTO.map(([k, t, opcoes]) => (
            <td key={k}>{admin || p.user_id !== me ? <select className="eq-sel" aria-label={`${t} de ${p.nome}`} disabled={busy} value={p.equipamento?.[k] || ""} onChange={(e) => guardar(p, k, e.target.value)}><option value="">Por registar</option>{Object.entries(opcoes).map(([o, n]) => <option key={o} value={o}>{n}</option>)}</select>
              : opcoes[p.equipamento?.[k]] || "Por registar"}</td>))}</tr>
        ))}</tbody></table></div>
    </section>
  );
}
