import { useCallback, useEffect, useState } from "react";
import { cargaDe, contaDiasUteis, diaSemana, pesoCliente, sobrepoe, somaDias } from "../../lib/equipa.js";
import { conta, diaCurto, intervaloExtenso, primeiroNome } from "../../lib/equipaTextos.js";
import { feriasAnular, feriasGestao, feriasRegistar, redistribuicaoAprovar } from "../../lib/equipaApi.js";
import { errorText } from "../../lib/format.js";
import { Modal, useAction } from "../../ui/feedback.jsx";
import { Cor, Datas, PedidoFerias, pronta, useAvaliacao } from "./Decisoes.jsx";

const TRIMESTRES = [["Janeiro a março", "01", "03-31"], ["Abril a junho", "04", "06-30"], ["Julho a setembro", "07", "09-30"], ["Outubro a dezembro", "10", "12-31"]];
const CLASSES = { pesado: "pesado", medio: "médio", leve: "leve" };

function Mapa({ d, admin }) {
  // Abre no trimestre do primeiro pedido por decidir; sem pedidos, no de hoje.
  const [t, setT] = useState(() => {
    const dia = d.ferias.filter((f) => f.estado !== "aprovado" && f.fim >= d.hoje).map((f) => f.inicio).sort()[0] || d.hoje;
    return { ano: +dia.slice(0, 4), q: Math.floor((+dia.slice(5, 7) - 1) / 3) };
  });
  const [titulo, mes, fim] = TRIMESTRES[t.q];
  const semanas = [];
  const primeiro = `${t.ano}-${mes}-01`;
  for (let s = somaDias(primeiro, (8 - diaSemana(primeiro)) % 7); s <= `${t.ano}-${fim}`; s = somaDias(s, 7)) semanas.push(s);
  // A semana que começa no mês anterior também entra, se tiver dias úteis deste trimestre.
  if (diaSemana(primeiro) > 1 && diaSemana(primeiro) < 6) semanas.unshift(somaDias(primeiro, 1 - diaSemana(primeiro)));
  const celula = (p, s) => {
    const f = d.ferias.filter((x) => x.user_id === p.user_id && sobrepoe(x, { inicio: s, fim: somaDias(s, 4) }));
    if (!f.length) return <div key={s} className="eq-w" />;
    const [cls, txt] = f.some((x) => x.estado !== "aprovado" && x.semaforo === "vermelho") ? ["no", "Conflito"] : f.some((x) => x.estado !== "aprovado") ? ["pe", "À espera"] : ["ok", "Aprovado"];
    return <div key={s} className={`eq-w ${cls}`} role="img" title={`${p.nome}, ${f.map((x) => intervaloExtenso(x.inicio, x.fim)).join(" e ")}`} aria-label={`${txt}, semana de ${diaCurto(s)}`} />;
  };
  const linha = (p) => [<b key={p.user_id}>{primeiroNome(p.nome)}</b>, ...semanas.map((s) => <Celula key={p.user_id + s}>{celula(p, s)}</Celula>)];
  const gls = d.pessoas.filter((p) => p.funcao === "gl"), outros = d.pessoas.filter((p) => p.funcao !== "gl");
  const anda = (n) => { const x = t.ano * 4 + t.q + n; setT({ ano: Math.floor(x / 4), q: x % 4 }); };
  const agora = +d.hoje.slice(0, 4);
  return (
    <section className="panel eq-panel">
      <div className="eq-head"><h2>{titulo} de {t.ano}, toda a equipa</h2>
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className="btn sm" aria-label="Três meses antes" disabled={t.ano === agora && t.q === 0} onClick={() => anda(-1)}>‹</button>
          <button type="button" className="btn sm" aria-label="Três meses depois" disabled={t.ano === agora + 2 && t.q === 3} onClick={() => anda(1)}>›</button>
        </div>
        <div className="eq-legenda"><span><i className="eq-w ok" />Aprovado</span><span><i className="eq-w pe" />{admin ? "À espera de ti" : "Por decidir"}</span><span><i className="eq-w no" />Conflito</span></div>
      </div>
      <div style={{ overflowX: "auto" }}>
        <div className="eq-mapa" style={{ gridTemplateColumns: `90px repeat(${semanas.length},minmax(0,1fr))` }}>
          <div />{semanas.map((s) => <div key={s} className="eq-h">{diaCurto(s)}</div>)}
          {gls.map(linha)}
          {outros.length > 0 && gls.length > 0 && <div className="eq-outros">Outras funções</div>}
          {outros.map(linha)}
        </div>
      </div>
      <div className="sub" style={{ margin: 0, fontSize: 13 }}>Gestores de Leads: um de cada vez, no máximo 10 dias úteis seguidos e 2 semanas por pessoa entre julho e setembro. Closer e Assistente de Operações nunca ao mesmo tempo, porque é o Fábio que cobre as duas.</div>
    </section>
  );
}
const Celula = ({ children }) => children;

function Redistribuicao({ r, d, admin, onMudou }) {
  const [run, busy] = useAction();
  const [trocar, setTrocar] = useState(false);
  const [para, setPara] = useState({});
  const nome = (id) => primeiroNome(d.pessoas.find((p) => p.user_id === id)?.nome) || "Fábio";
  const itens = r.itens.map((i) => ({ ...i, para_user_id: para[i.client_id] || i.para_user_id }));
  const gls = d.pessoas.filter((p) => p.funcao === "gl");
  const livres = gls.filter((p) => p.user_id !== r.ausente_id && !d.ferias.some((f) => f.user_id === p.user_id && f.estado === "aprovado" && sobrepoe(f, r)));
  // 100% é a carga média de um Gestor de Leads num dia normal.
  const media = gls.reduce((n, p) => n + cargaDe(p.user_id, d.linhas), 0) / (gls.length || 1);
  const pct = (x) => Math.round((x / media) * 100);
  const cliente = (id) => d.linhas.find((l) => l.client_id === id);
  const ferias = d.ferias.find((f) => f.id === r.ferias_id);
  const sugerida = r.estado === "sugerida";
  const aprovar = async () => { await run(() => redistribuicaoAprovar(r.id, itens), "Redistribuição aprovada"); onMudou(); };
  const mostra = livres.filter((p) => trocar || itens.some((i) => i.para_user_id === p.user_id));
  return (
    <section className="panel eq-panel">
      <div className="eq-head"><h2>{sugerida ? "Redistribuição sugerida" : "Redistribuição aprovada"}</h2>
        <span className={`eq-tag ${sugerida ? "pin" : "ok"}`}>{sugerida ? (admin ? "À espera de ti" : "À espera do Fábio") : "Aprovada"}</span></div>
      <div className="sub" style={{ margin: 0 }}>{nome(r.ausente_id)}, {r.origem === "ferias" ? "de férias" : "falta"}: {intervaloExtenso(r.inicio, r.fim)}.{ferias?.decidido_por ? ` Aprovado por ${nome(ferias.decidido_por)}.` : ""}</div>
      {itens.length === 0 ? <div className="empty">{livres.length ? "Não há clientes para passar." : "Não há outro Gestor de Leads disponível nestas datas."}</div> : (
        <>
          <div className="eq-tbl"><table className="eq-redist">
            <thead><tr><th scope="col">Fica com</th><th scope="col">Clientes de {nome(r.ausente_id)}</th><th scope="col">Carga do GL</th></tr></thead>
            <tbody>{mostra.map((p) => {
              const meus = itens.filter((i) => i.para_user_id === p.user_id);
              const antes = cargaDe(p.user_id, d.linhas), depois = antes + meus.reduce((n, i) => n + Number(i.peso), 0);
              return (
                <tr key={p.user_id}><th scope="row">{nome(p.user_id)}</th>
                  <td>{meus.map((i) => {
                    const c = cliente(i.client_id), classe = c && pesoCliente(c).classe;
                    return (
                      <div key={i.client_id} className="eq-cli">{c?.nome || "Cliente"}{classe && <span className={`eq-peso ${classe}`}>{CLASSES[classe]}</span>}
                        {trocar && <select aria-label={`Quem fica com ${c?.nome}`} value={i.para_user_id} onChange={(e) => setPara({ ...para, [i.client_id]: e.target.value })}>{livres.map((g) => <option key={g.user_id} value={g.user_id}>{nome(g.user_id)}</option>)}</select>}
                      </div>
                    );
                  })}</td>
                  <td>{media > 0 && <><small>{pct(antes)}% para {pct(depois)}%</small>
                    <div className="eq-barra" role="img" aria-label={`Carga de ${pct(antes)} para ${pct(depois)} por cento`}>
                      <i style={{ width: `${Math.min(100, (antes / Math.max(depois, media * 1.5)) * 100)}%` }} /><i style={{ width: `${Math.min(100, ((depois - antes) / Math.max(depois, media * 1.5)) * 100)}%` }} /></div></>}</td></tr>
              );
            })}</tbody>
          </table></div>
          <div className="banner blue eq-nota">O peso de cada cliente vem dos últimos 30 dias: leads novas por dia e chamadas feitas. 100% é a carga média de um GL hoje. A base de dados destes clientes não entra na Fila automática de quem os cobre.</div>
          {admin && sugerida && (
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn primary" disabled={busy} onClick={aprovar}>Aprovar redistribuição</button>
              {livres.length > 1 && <button type="button" className="btn" onClick={() => setTrocar(!trocar)}>{trocar ? "Fechar trocas" : "Trocar clientes"}</button>}
            </div>
          )}
          <div className="sub" style={{ margin: 0, fontSize: 13 }}>{!admin && sugerida ? "Só o Fábio aprova. " : ""}Nestas datas, a Fila e os avisos destes clientes passam para quem os cobre. No regresso tudo volta à carteira de {nome(r.ausente_id)}.</div>
        </>
      )}
    </section>
  );
}

// Férias já combinadas: a gestão regista por alguém e pode anular o que já está aprovado.
function RegistarFerias({ d, admin, me, onClose, onMudou }) {
  const [run, busy] = useAction();
  const [v, setV] = useState({ user_id: "", inicio: "", fim: "" });
  const r = useAvaliacao(v.user_id ? v : {});
  const pessoas = d.pessoas.filter((p) => admin || (p.user_id !== me && p.funcao !== "admin"));
  const primeiro = primeiroNome(pessoas.find((p) => p.user_id === v.user_id)?.nome || "");
  const marcadas = d.ferias.filter((f) => f.user_id === v.user_id && f.estado === "aprovado").sort((a, b) => a.inicio.localeCompare(b.inicio));
  const vermelho = r?.semaforo === "vermelho";
  const enviar = async (e) => {
    e.preventDefault();
    if (vermelho && admin && !confirm(`Estas datas estão a vermelho. Registar as férias de ${primeiro} na mesma?`)) return;
    if (await run(() => feriasRegistar(v), (x) => (x.ferias.estado === "aprovado" ? "Férias registadas" : "Enviado ao Fábio para decidir"))) { setV({ ...v, inicio: "", fim: "" }); onMudou(); }
  };
  const anular = async (f) => {
    if (confirm(`Anular as férias de ${primeiro}, ${intervaloExtenso(f.inicio, f.fim)}?`) && await run(() => feriasAnular(f.id), "Férias anuladas")) onMudou();
  };
  return (
    <Modal title="Registar férias por alguém" onClose={onClose}>
      <form className="eq-form" onSubmit={enviar}>
        <label className="f">Pessoa<select required value={v.user_id} onChange={(e) => setV({ ...v, user_id: e.target.value })}><option value="">Escolher</option>
          {pessoas.map((p) => <option key={p.user_id} value={p.user_id}>{p.nome}</option>)}</select></label>
        <Datas inicio={v.inicio} fim={v.fim} min={`${d.hoje.slice(0, 4)}-01-01`} onChange={(inicio, fim) => setV({ ...v, inicio, fim })} />
        <Cor r={r} />
        <button type="submit" className="btn primary" disabled={busy || !v.user_id || !pronta(r)}>{vermelho && !admin ? "Enviar ao Fábio" : "Registar férias"}</button>
      </form>
      {marcadas.length > 0 && <><h2 className="eq-sec">Férias aprovadas de {primeiro}</h2>
        <div>{marcadas.map((f) => <div className="eq-item" key={f.id}><div className="eq-head"><b>{intervaloExtenso(f.inicio, f.fim)}</b><span>{conta(f.dias_uteis, "dia útil", "dias úteis")}</span>
          <button type="button" className="link" style={{ marginLeft: "auto" }} disabled={busy} onClick={() => anular(f)}>Anular</button></div></div>)}</div></>}
    </Modal>
  );
}

export default function Ferias({ admin, me, pills, onMudou }) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const [registar, setRegistar] = useState(false);
  const load = useCallback(() => feriasGestao().then((r) => { setD(r); setErro(""); }, (e) => setErro(errorText(e))), []);
  useEffect(() => { load(); }, [load]);
  const mudou = () => { load(); onMudou(); };

  // As exceções primeiro. Quem não é admin não vê botões nos seus pedidos nem nos que já foram para o Fábio.
  const pedidos = d?.ferias.filter((f) => f.estado !== "aprovado" && (admin || (f.user_id !== me && f.estado === "pedido")))
    .sort((a, b) => b.semaforo.localeCompare(a.semaforo) || a.pedido_em.localeCompare(b.pedido_em)) || [];
  const doFabio = d && !admin ? d.ferias.filter((f) => f.estado === "excecao_pendente" || (f.user_id === me && f.estado === "pedido")) : [];
  const nome = (id) => d.pessoas.find((p) => p.user_id === id)?.nome || "";
  const nota = (f) => {
    if (!admin || f.semaforo === "verde") return null;
    const gls = d.pessoas.filter((p) => p.funcao === "gl");
    if (!gls.some((p) => p.user_id === f.user_id)) return null;
    const ficam = gls.filter((p) => p.user_id !== f.user_id && !d.ferias.some((x) => x.user_id === p.user_id && x.estado === "aprovado" && sobrepoe(x, f))).length;
    return `Se aprovares, ${ficam === 1 ? "fica" : "ficam"} ${ficam} GL a segurar ${conta(d.linhas.filter((l) => l.gestores.length).length, "cliente", "clientes")} durante ${conta(contaDiasUteis(f.inicio, f.fim), "dia", "dias")}.`;
  };
  return (
    <>
      <div className="top"><div><h1>Férias</h1><div className="sub">{admin ? "A Mónica aprova o que está verde. Aqui chegam as exceções e a redistribuição de clientes." : "Aprovas o que está verde. As exceções e a redistribuição de clientes são decididas pelo Fábio."}</div></div>
        {d && <button type="button" className="btn" onClick={() => setRegistar(true)}>Registar férias por alguém</button>}</div>
      {pills}
      {erro && <div className="banner orange" role="alert">{erro}</div>}
      {!d && !erro && <div className="sub">A carregar…</div>}
      {registar && <RegistarFerias d={d} admin={admin} me={me} onClose={() => setRegistar(false)} onMudou={mudou} />}
      {d && (
        <>
          <Mapa d={d} admin={admin} />
          <div className="eq-cols">
            <section className="panel eq-panel">
              <h2>Para decidir</h2>
              {pedidos.length === 0 && <div className="empty">Não há pedidos por decidir.</div>}
              <div>{pedidos.map((f) => <PedidoFerias key={f.id} f={f} nome={nome(f.user_id)} admin={admin} nota={nota(f)} onMudou={mudou} />)}</div>
              {doFabio.length > 0 && <><h2 className="eq-sec">À espera do Fábio</h2>
                <div>{doFabio.map((f) => <div className="eq-item" key={f.id}><div className="eq-head"><b>{nome(f.user_id)}</b><span>Férias, {intervaloExtenso(f.inicio, f.fim)}</span></div></div>)}</div></>}
              <h2 className="eq-sec">Quem cobre quem</h2>
              <p><b>Gestor de Leads:</b> os outros GL, com redistribuição por peso aprovada pelo Fábio.</p>
              <p><b>Closer:</b> o Fábio fica com as reuniões.</p>
              <p><b>Assistente de Operações:</b> o Fábio aprova pedidos. Nunca nos primeiros 5 dias úteis do mês, por causa do fecho e das faturas.</p>
            </section>
            {d.redist.map((r) => <Redistribuicao key={r.id} r={r} d={d} admin={admin} onMudou={mudou} />)}
          </div>
        </>
      )}
    </>
  );
}
