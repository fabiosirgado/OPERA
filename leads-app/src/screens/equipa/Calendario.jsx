import { useCallback, useEffect, useRef, useState } from "react";
import { diaUtil, fimDeSemana, somaDias } from "../../lib/equipa.js";
import { atividadeNoDia, emLisboa } from "../../lib/equipaPonto.js";
import { REPETICOES, RESPOSTAS, ausenteNasHoras, corteDaSerie, motivoFechado, parteDoDia, primeiraOcorrencia, semanasDoMes } from "../../lib/equipaCalendario.js";
import { REPETIR, diaCurto, diaExtenso, horaCurta, junta, nomeMes, primeiroNome } from "../../lib/equipaTextos.js";
import { atividadeCancelar, atividadeGuardar, atividadeResponder, calendario, calendarioSincronizar } from "../../lib/equipaApi.js";
import { errorText } from "../../lib/format.js";
import { useAction } from "../../ui/feedback.jsx";

const hora = (t) => horaCurta(emLisboa(t).hora);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const AUSENCIA = { ferias: "férias", extra: "dia extra", ausente: "ausente" };
const nova = (dia) => ({ id: null, titulo: "", dia, das: "10:00", ate: "10:30", recorrencia: "", todos: false, convidados: [] });

// O que aparece num dia, já por ordem: entradas, ausências e atividades.
function itensDoDia(d, dia) {
  const nome = (id) => primeiroNome(d.pessoas.find((p) => p.user_id === id)?.nome);
  return [
    ...d.pessoas.filter((p) => p.data_entrada === dia).map((p) => ({ k: `e${p.user_id}`, cls: "entrada", texto: `${nome(p.user_id)} entra` })),
    ...(diaUtil(dia) || fimDeSemana(dia) ? d.ausencias.filter((x) => x.inicio <= dia && dia <= x.fim && !(fimDeSemana(dia) && x.tipo === "ferias")) : [])
      .map((x, i) => ({ k: `x${i}${x.user_id}`, cls: "ausencia", texto: [`${nome(x.user_id)}, ${AUSENCIA[x.tipo]}`, parteDoDia(x)].filter(Boolean).join(" ") })),
    ...d.atividades.filter((a) => atividadeNoDia(a, dia)).sort((a, b) => emLisboa(a.inicio).hora.localeCompare(emLisboa(b.inicio).hora))
      .map((a) => ({ k: a.id, cls: "atividade", a, texto: `${hora(a.inicio)} ${a.titulo}` })),
  ];
}
const Item = ({ x, dia, onAbrir }) => (x.a
  ? <button type="button" className="eq-ev atividade" onClick={() => onAbrir({ id: x.a.id, dia })}>{x.texto}</button>
  : <span className={`eq-ev ${x.cls}`}>{x.texto}</span>);

function Atividade({ a, dia, d, me, gere, onMudar, onFechar, onFeito }) {
  const [run, busy] = useAction();
  const agora = Date.now(), hoje = emLisboa(agora).dia;
  const nome = (id) => primeiroNome(d.pessoas.find((p) => p.user_id === id)?.nome) || "Sem nome";
  const quem = a.todos ? d.pessoas.map((p) => p.user_id) : a.convidados.map((c) => c.user_id);
  const resposta = (id) => a.convidados.find((c) => c.user_id === id)?.resposta || "pendente";
  const dadas = quem.filter((id) => resposta(id) !== "pendente"), faltam = quem.filter((id) => resposta(id) === "pendente");
  const aberta = a.recorrencia ? !a.recorrencia_fim || a.recorrencia_fim >= hoje : Date.parse(a.inicio) > agora;
  const faz = (fn, ok, fecha) => async () => { if (await run(fn, ok)) { if (fecha) onFechar(); onFeito(); } };
  return (
    <section className="panel eq-panel" aria-label={a.titulo}>
      <div className="eq-head"><h2>{a.titulo}</h2><button type="button" className="btn sm" style={{ marginLeft: "auto" }} onClick={onFechar}>Fechar</button></div>
      <p>{cap(diaExtenso(dia))}, das {hora(a.inicio)} às {hora(a.fim)}. {a.recorrencia ? REPETIR[a.recorrencia] : ""}</p>
      <p><b>Convidados:</b> {a.todos ? "toda a equipa" : junta(quem.map(nome))}.</p>
      <p><b>Respostas:</b> {dadas.length ? dadas.map((id) => `${nome(id)} ${RESPOSTAS[resposta(id)] === "talvez" ? "respondeu talvez" : RESPOSTAS[resposta(id)]}.`).join(" ") : "ainda nenhuma."}{dadas.length > 0 && faltam.length > 0 ? ` Sem resposta: ${junta(faltam.map(nome))}.` : ""}</p>
      {aberta && quem.includes(me) && (
        <div className="eq-item"><b>A tua resposta{a.recorrencia ? ", para todas as datas" : ""}</b>
          <div className="pills" role="group" aria-label="A tua resposta">
            {[["aceitou", "Aceitar"], ["talvez", "Talvez"], ["recusou", "Recusar"]].map(([k, t]) => (
              <button key={k} type="button" className={`pill ${resposta(me) === k ? "on" : ""}`} aria-pressed={resposta(me) === k} disabled={busy}
                onClick={faz(() => atividadeResponder(a.id, k), "Resposta guardada")}>{t}</button>))}
          </div></div>
      )}
      {gere && aberta && (
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn" disabled={busy} onClick={() => onMudar(a)}>Mudar</button>
          <button type="button" className="btn eq-perigo" disabled={busy} onClick={() => confirm(a.recorrencia
            ? "Cancelar todas as datas daqui para a frente? As que já passaram ficam no ponto." : "Cancelar esta atividade? Os convidados são avisados.")
            && faz(() => atividadeCancelar(a.id), "Atividade cancelada", true)()}>Cancelar atividade</button>
        </div>
      )}
    </section>
  );
}

function FormAtividade({ f, setF, d, onFeito }) {
  const [run, busy] = useAction();
  const [ausencias, setAusencias] = useState([]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const hoje = emLisboa(Date.now()).dia;
  // Numa atividade que se repete, o aviso é sobre a primeira data.
  const dia = f.dia >= hoje ? primeiraOcorrencia(f.recorrencia, f.dia) : null;
  useEffect(() => {
    let vivo = true;
    setAusencias([]);
    if (dia) calendario(dia, dia).then((r) => vivo && setAusencias(r.ausencias), () => {});
    return () => { vivo = false; };
  }, [dia]);
  const troca = (id) => setF({ ...f, todos: false, convidados: f.convidados.includes(id) ? f.convidados.filter((x) => x !== id) : [...f.convidados, id] });
  const avisos = d.pessoas.map((p) => ({ p, x: ausencias.find((x) => x.user_id === p.user_id && dia && ausenteNasHoras(x, dia, f.das, f.ate)) })).filter((y) => y.x)
    .map(({ p, x }) => ({ id: p.user_id, dentro: f.todos || f.convidados.includes(p.user_id), nome: primeiroNome(p.nome), parte: parteDoDia(x) }));
  const guardar = async (e) => {
    e.preventDefault();
    const r = await run(() => atividadeGuardar({ ...f, recorrencia: f.recorrencia || null }),
      (x) => (x.google === "enviado" ? "Atividade guardada e convites enviados" : "Atividade guardada no Leads"));
    if (r) onFeito(dia || f.dia);
  };
  return (
    <section className="panel eq-panel">
      <div className="eq-head"><h2>{f.id ? "Mudar atividade" : "Nova atividade"}</h2></div>
      <form className="eq-form" onSubmit={guardar}>
        <label className="f">Título<input value={f.titulo} onChange={set("titulo")} maxLength={120} required /></label>
        <div className="eq-dois">
          <label className="f">Dia<input type="date" value={f.dia} min={hoje} onChange={set("dia")} required /></label>
          <label className="f">Repetir<select value={f.recorrencia} onChange={set("recorrencia")}>{REPETICOES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
          <label className="f">Das<input type="time" value={f.das} onChange={set("das")} required /></label>
          <label className="f">Até<input type="time" value={f.ate} onChange={set("ate")} required /></label>
        </div>
        {f.recorrencia && <p>Salta fins de semana, feriados e os dias 24 e 31 de dezembro.{dia ? ` Primeira data: ${diaExtenso(dia)}.` : ""}</p>}
        <div className="f">Convidados
          <div className="pills" role="group" aria-label="Convidados">
            <button type="button" className={`pill ${f.todos ? "on" : ""}`} aria-pressed={f.todos} onClick={() => setF({ ...f, todos: !f.todos, convidados: [] })}>Toda a equipa</button>
            {d.pessoas.map((p) => { const on = f.todos || f.convidados.includes(p.user_id); return <button key={p.user_id} type="button" className={`pill ${on ? "on" : ""}`} aria-pressed={on} onClick={() => troca(p.user_id)}>{primeiroNome(p.nome)}</button>; })}
          </div></div>
        {avisos.map((x) => <div key={x.id} className="banner orange eq-nota" role="status">{x.nome} não está a trabalhar nesse dia{x.parte ? ` ${x.parte}` : ""}. {x.dentro ? "Está nos convidados: escolhe outra hora ou tira o convite." : "Não está nos convidados, por isso não há conflito."}</div>)}
        <div className="banner blue eq-nota">Ao guardar, cada convidado recebe o convite no seu Google Calendar, enviado por "OPERA Equipa".</div>
        <button className="btn primary" disabled={busy || (!f.todos && !f.convidados.length)}>Guardar e enviar convites</button>
        {f.id && <button type="button" className="btn" disabled={busy} onClick={() => setF(nova(hoje))}>Não mudar</button>}
      </form>
    </section>
  );
}

export default function Calendario({ me, gere, pills }) {
  const hoje = emLisboa(Date.now()).dia;
  const [mes, setMes] = useState(`${hoje.slice(0, 7)}-01`);
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const [aberta, setAberta] = useState(null);
  const [f, setF] = useState(() => nova(hoje));
  const pedido = useRef(0), detalhe = useRef(null), form = useRef(null);
  const { primeiro, ultimo, semanas } = semanasDoMes(mes);
  const de = semanas[0][0] < primeiro ? semanas[0][0] : primeiro, ate = semanas.at(-1)[4] > ultimo ? semanas.at(-1)[4] : ultimo;
  const load = useCallback(async () => {
    const n = ++pedido.current;
    try {
      const r = await calendario(de, ate);
      if (n === pedido.current) { setD({ ...r, pessoas: r.pessoas.sort((a, b) => a.nome.localeCompare(b.nome, "pt")) }); setErro(""); }
    } catch (e) { if (n === pedido.current) setErro(errorText(e)); }
  }, [de, ate]);
  useEffect(() => { load(); }, [load]);
  // Ao abrir, traz as respostas dadas no Google. O calendário aparece já, sem esperar por isso.
  const atual = useRef(load);
  useEffect(() => { atual.current = load; }, [load]);
  useEffect(() => { calendarioSincronizar().then(() => atual.current(), () => {}); }, []);
  useEffect(() => { if (aberta) detalhe.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [aberta]);

  const anda = (n) => { setAberta(null); setMes(`${somaDias(primeiro, n < 0 ? -1 : 31).slice(0, 7)}-01`); };
  const a = aberta && d?.atividades.find((x) => x.id === aberta.id);
  const mudar = (x) => {
    const comecou = x.recorrencia && emLisboa(x.inicio).dia < hoje, base = emLisboa(x.inicio).dia;
    setF({ id: x.id, titulo: x.titulo, dia: comecou ? primeiraOcorrencia(x.recorrencia, corteDaSerie(x, Date.now()), base) : base, das: emLisboa(x.inicio).hora, ate: emLisboa(x.fim).hora,
      recorrencia: x.recorrencia || "", todos: x.todos, convidados: x.todos ? [] : x.convidados.map((c) => c.user_id) });
    setTimeout(() => form.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };
  const fds = [];
  for (let x = primeiro; x <= ultimo; x = somaDias(x, 1)) if (d && fimDeSemana(x)) { const itens = itensDoDia(d, x); if (itens.length) fds.push([x, itens]); }
  return (
    <>
      <div className="top"><div><h1>Calendário da equipa</h1>
        <div className="sub">Atividades, férias, faltas e dias extra num só sítio. Tudo o que está aqui conta como trabalho no ponto.</div></div></div>
      {pills}
      {erro && <div className="banner orange" role="alert">{erro} <button type="button" className="link" onClick={load}>Tentar outra vez</button></div>}
      {gere && d && (d.google.erro
        ? <div className="banner orange">O Google Calendar não aceitou a última atualização. O Leads tenta outra vez de 15 em 15 minutos.</div>
        : !d.google.ligado && <div className="banner orange">O Google Calendar ainda não está ligado. As atividades ficam guardadas no Leads e os convites seguem quando for ligado.</div>)}
      {!d ? !erro && <div className="panel"><div className="empty" style={{ padding: 0 }}>A carregar…</div></div> : (
        <>
          <section className="panel eq-panel">
            <div className="eq-head">
              <div className="row" style={{ gap: 6 }}>
                <button type="button" className="btn sm" aria-label="Mês anterior" onClick={() => anda(-1)}>‹</button>
                <button type="button" className="btn sm" aria-label="Mês seguinte" onClick={() => anda(1)}>›</button>
              </div>
              <h2>{cap(nomeMes(mes))} de {mes.slice(0, 4)}</h2>
              <div className="eq-legenda"><span><i className="eq-ev atividade" />Atividade</span><span><i className="eq-ev ausencia" />Ausência</span><span><i className="eq-ev entrada" />Entrada na equipa</span></div>
            </div>
            <div style={{ overflowX: "auto" }}>
              <div className="eq-cal">
                {["Segunda", "Terça", "Quarta", "Quinta", "Sexta"].map((x) => <div key={x} className="eq-h">{x}</div>)}
                {semanas.flat().map((dia) => {
                  const fora = dia < primeiro || dia > ultimo, fechado = motivoFechado(dia);
                  return (
                    <div key={dia} className={`eq-cel ${fora ? "fora" : ""} ${dia === hoje ? "hoje" : ""}`}>
                      <small>{fora ? diaCurto(dia) : +dia.slice(8)}{dia === hoje ? ", hoje" : ""}</small>
                      {fechado && <span className="eq-ev fechado">{fechado}</span>}
                      {itensDoDia(d, dia).map((x) => <Item key={x.k} x={x} dia={dia} onAbrir={setAberta} />)}
                    </div>
                  );
                })}
              </div>
            </div>
            {fds.length > 0 && <div className="eq-item"><b>Ao fim de semana</b>{fds.map(([dia, itens]) => <div key={dia} className="eq-cli"><span>{cap(diaExtenso(dia))}</span>{itens.map((x) => <Item key={x.k} x={x} dia={dia} onAbrir={setAberta} />)}</div>)}</div>}
          </section>
          {(a || gere) && (
            <div className="eq-cols">
              {a && <div ref={detalhe}><Atividade key={a.id} a={a} dia={aberta.dia} d={d} me={me} gere={gere} onMudar={mudar} onFechar={() => setAberta(null)} onFeito={load} /></div>}
              {gere && <div ref={form}><FormAtividade f={f} setF={setF} d={d} onFeito={(x) => { setF(nova(hoje)); setAberta(null); setMes(`${x.slice(0, 7)}-01`); load(); }} /></div>}
            </div>
          )}
        </>
      )}
    </>
  );
}
