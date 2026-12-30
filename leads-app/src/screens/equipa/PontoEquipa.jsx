import { useCallback, useEffect, useState } from "react";
import { diasUteis, somaDias } from "../../lib/equipa.js";
import { emLisboa, horasMin, pontoManual } from "../../lib/equipaPonto.js";
import { diaCurto, diaExtenso, nomeMes, primeiroNome } from "../../lib/equipaTextos.js";
import { mesAntes, pontoGestao, pontoIntervalos, pontoLembrar } from "../../lib/equipaApi.js";
import { errorText } from "../../lib/format.js";
import { useAction } from "../../ui/feedback.jsx";
import BarraDia from "./BarraDia.jsx";
import { Numeros } from "./MeuPonto.jsx";
import { horaDe } from "./Ponto.jsx";

const doMes = (d, p) => {
  const dela = (xs) => xs.filter((x) => x.user_id === p.user_id);
  const dias = dela(d.dias), faltas = dela(d.faltas);
  const max = (a, b) => (a > b ? a : b), min = (a, b) => (a < b ? a : b);
  return { dias, faltas, confirmado: dela(d.meses)[0],
    ferias: dela(d.ferias).reduce((n, f) => n + diasUteis(max(f.inicio, d.mes), min(f.fim, d.fim)).length, 0) };
};
const EXTRA = { por_justificar: "por decidir", aceite: "aceite", nao_autorizado: "não autorizado", pedido: "pedido pela gestão" };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// Uma página por pessoa. O PDF sai da janela de impressão do browser ("Guardar como PDF").
function imprimir(w, d) {
  const mes = `${nomeMes(d.mes)} de ${d.mes.slice(0, 4)}`;
  const paginas = d.pessoas.map((p) => {
    const m = doMes(d, p);
    return `<section><h1>Registo de ponto, ${esc(mes)}</h1><h2>${esc(p.nome)}</h2>
      <table><thead><tr><th>Dia</th><th>Início</th><th>Fim</th><th>Trabalho</th><th>Pausas</th><th>Almoço</th><th>Horas a mais</th></tr></thead><tbody>
      ${m.dias.map((x) => `<tr><td>${esc(diaExtenso(x.dia))}</td><td>${x.inicio ? horaDe(x.inicio) : ""}</td><td>${x.fim ? horaDe(x.fim) : ""}</td><td>${horasMin(x.trabalho_min)}</td><td>${horasMin(x.pausa_min)}</td><td>${horasMin(x.almoco_min)}</td><td>${x.estado_extra ? `${horasMin(x.extra_min)}, ${EXTRA[x.estado_extra]}` : ""}</td></tr>`).join("") || '<tr><td colspan="7">Sem registo neste mês.</td></tr>'}
      </tbody></table>
      <p>Total: ${horasMin(m.dias.reduce((n, x) => n + x.trabalho_min, 0))} de trabalho em ${m.dias.length} dias. Faltas: ${m.faltas.length}. Férias: ${m.ferias} dias úteis.</p>
      <p>${m.confirmado ? `Confirmado pela própria pessoa a ${esc(diaExtenso(emLisboa(m.confirmado.confirmado_em).dia))}.` : "Por confirmar pela própria pessoa."}</p></section>`;
  }).join("");
  w.document.write(`<!doctype html><html lang="pt"><head><meta charset="utf-8"><title>Ponto ${esc(mes)}</title><style>
    body{font:12px system-ui,sans-serif;color:#111;margin:24px}section{break-after:page}section:last-child{break-after:auto}h1{font-size:16px;margin:0}h2{font-size:14px;margin:4px 0 12px}
    table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:4px 6px;border-bottom:1px solid #ddd}p{margin:8px 0 0}</style></head><body>${paginas}</body></html>`);
  w.document.close(); w.focus(); w.print();
}

async function resumo(d) {
  const { downloadXlsx } = await import("../../lib/excel.js");
  downloadXlsx(d.pessoas.map((p) => {
    const m = doMes(d, p), n = (e) => m.faltas.filter((f) => f.estado === e).length;
    const aceites = m.dias.filter((x) => ["aceite", "pedido"].includes(x.estado_extra)).reduce((t, x) => t + x.extra_min, 0);
    return { Pessoa: p.nome, "Dias trabalhados": m.dias.filter((x) => x.trabalho_min > 0).length, "Faltas justificadas": n("justificada"), "Faltas injustificadas": n("injustificada"),
      "Faltas por decidir": n("por_decidir") + n("comprovativo_pedido"), "Dias de férias": m.ferias, "Horas a mais aceites ou pedidas": aceites ? horasMin(aceites) : "", "Ponto confirmado": m.confirmado ? "Sim" : "Não" };
  }), `resumo_contabilidade_${d.mes.slice(0, 7)}.xlsx`, "Resumo");
}

export default function PontoEquipa({ me }) {
  const [hoje] = useState(() => emLisboa(Date.now()).dia);
  const [mes, setMes] = useState(() => mesAntes(`${hoje.slice(0, 7)}-01`));
  const [lido, setLido] = useState(null);
  const [erro, setErro] = useState("");
  const [quem, setQuem] = useState("");
  const [dia, setDia] = useState(hoje);
  const [lida, setLida] = useState(null);
  const [run, busy] = useAction();
  const load = useCallback(() => { pontoGestao(mes).then((r) => { setLido(r); setErro(""); }, (e) => setErro(errorText(e))); }, [mes]);
  useEffect(() => { load(); }, [load]);
  // Ao mudar de mês, a lista de pessoas fica e só a tabela espera.
  const d = lido?.mes === mes ? lido : null;
  const pessoas = lido?.pessoas || [];
  const pessoa = pessoas.find((p) => p.user_id === quem) || pessoas[0];
  const id = pessoa?.user_id;
  useEffect(() => {
    if (!id) return undefined;
    let vivo = true;
    Promise.all([pontoIntervalos(id, dia), pontoGestao(`${dia.slice(0, 7)}-01`, { atualizar: false })])
      .then(([ints, m]) => vivo && setLida({ id, dia, ints, x: m.dias.find((y) => y.user_id === id && y.dia === dia) }), (e) => vivo && setErro(errorText(e)));
    return () => { vivo = false; };
  }, [id, dia]);
  const vista = lida?.id === id && lida?.dia === dia ? lida : null;
  // A janela abre já no clique: depois de esperar, o browser bloqueava-a.
  const pdf = () => { const w = window.open("", "_blank"); if (w) imprimir(w, d); else setErro("O browser bloqueou a janela do PDF. Autoriza as janelas deste site e tenta outra vez."); };
  const corrigidos = vista?.ints.filter((i) => i.origem === "colaborador" && (i.tipo === "fora_leads" || pontoManual(pessoa.funcao))) || [];
  const faltam = d ? pessoas.filter((p) => !doMes(d, p).confirmado) : [];
  return (
    <div className="eq-cols">
      <section className="panel eq-panel">
        <div className="eq-head"><h2>{pessoa ? `${pessoa.nome}, ${diaExtenso(dia)}` : "Ponto"}</h2></div>
        <div className="g2">
          <label className="f">Pessoa<select value={id || ""} onChange={(e) => setQuem(e.target.value)}>{pessoas.map((p) => <option key={p.user_id} value={p.user_id}>{p.nome}</option>)}</select></label>
          <label className="f">Dia<input type="date" max={hoje} value={dia} onChange={(e) => e.target.value && setDia(e.target.value)} /></label>
        </div>
        {erro && <div className="banner orange" role="alert">{erro}</div>}
        {vista ? <BarraDia intervalos={vista.ints} manual={pontoManual(pessoa.funcao)} /> : !erro && <div className="empty">A carregar…</div>}
        {vista?.x && <Numeros x={vista.x} />}
        {vista?.x?.atraso && <div className="eq-head"><span className="eq-tag pin" style={{ margin: 0 }}>Atraso</span><span>Entrada depois das 9:40.</span></div>}
        {corrigidos.length > 0 && <div className="banner blue eq-nota" style={{ flexDirection: "column", alignItems: "flex-start" }}>{corrigidos.map((i) => (
          <div key={i.inicio}>{horaDe(i.inicio)} a {horaDe(i.fim)}: {i.tipo === "fora_leads" ? `estava marcado como pausa. ${primeiroNome(pessoa.nome)} corrigiu para trabalho fora do Leads: "${i.descricao}".` : "hora indicada pela própria pessoa, não na altura."}</div>
        ))}</div>}
      </section>
      <section className="panel eq-panel">
        <div className="eq-head"><h2>Fecho de {nomeMes(mes)}</h2>
          <div className="row" style={{ gap: 6 }}><button type="button" className="btn sm" aria-label="Mês anterior" onClick={() => setMes(mesAntes(mes))}>‹</button>
            <button type="button" className="btn sm" aria-label="Mês seguinte" disabled={mes >= `${hoje.slice(0, 7)}-01`} onClick={() => setMes(`${somaDias(mes, 31).slice(0, 7)}-01`)}>›</button></div></div>
        {!d ? !erro && <div className="empty">A carregar…</div> : (
          <div className="eq-tbl"><table className="eq-fecho">
            <thead><tr><th scope="col">Pessoa</th><th scope="col">Dias</th><th scope="col">Atrasos</th><th scope="col">Faltas</th><th scope="col">Confirmação</th></tr></thead>
            <tbody>{pessoas.map((p) => { const m = doMes(d, p); const atrasos = m.dias.filter((x) => x.atraso);
              return <tr key={p.user_id}><th scope="row">{p.nome}</th><td>{m.dias.length}</td><td title={atrasos.map((x) => diaCurto(x.dia)).join(", ")}>{atrasos.length}</td><td>{m.faltas.length}</td><td className={m.confirmado ? "eq-presente" : "eq-ausente"}>{m.confirmado ? "Confirmado" : "Por confirmar"}{!m.confirmado && p.user_id !== me && m.dias.length > 0 && mes < `${hoje.slice(0, 7)}-01` && <button type="button" className="link" style={{ marginLeft: 10 }} disabled={busy} aria-label={`Lembrar ${p.nome}`} onClick={() => run(() => pontoLembrar(p.user_id, mes), (r) => r)}>Lembrar</button>}</td></tr>; })}</tbody>
          </table></div>
        )}
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn" disabled={!d} onClick={pdf}>Exportar mês em PDF</button>
          <button type="button" className="btn" disabled={!d || busy} onClick={() => {
            if (!faltam.length || confirm(`${faltam.length === 1 ? "Falta" : "Faltam"} ${faltam.length} por confirmar. Descarregar o resumo na mesma?`)) run(() => resumo(d), "Resumo descarregado");
          }}>Descarregar resumo para a contabilidade</button>
        </div>
      </section>
    </div>
  );
}
