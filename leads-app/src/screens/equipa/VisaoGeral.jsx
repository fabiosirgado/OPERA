import { useCallback, useEffect, useRef, useState } from "react";
import { saldoFerias, somaDias } from "../../lib/equipa.js";
import {
  FUNCOES, REPETIR, conta, diaCurto, diaExtenso, emLisboa, intervaloExtenso, junta, nomeMes, primeiroNome, proximasAusencias, situacaoHoje,
} from "../../lib/equipaTextos.js";
import { visaoGeral } from "../../lib/equipaApi.js";
import { errorText } from "../../lib/format.js";
import { Falta, PedidoFerias } from "./Decisoes.jsx";

const hm = (min) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
// "09:30" → "9:30".
const hora = (t) => { const h = emLisboa(t).hora; return `${+h.slice(0, 2)}:${h.slice(3)}`; };

// As horas a mais chegam com o ponto (bloco 3): até lá os botões ficam à vista, mas desligados.
const Botoes = ({ nomes }) => (
  <div className="row" style={{ gap: 8 }}>
    {nomes.map((n) => <button key={n} type="button" className="btn sm" disabled title="Em construção">{n}</button>)}
  </div>
);

export default function VisaoGeral({ me, admin, pills, verPessoas, onTab, onMudou }) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const load = useCallback(() => visaoGeral({ me, admin }).then((r) => { setD(r); setErro(""); }, (e) => setErro(errorText(e))), [me, admin]);
  // Atualiza de minuto a minuto, só com o ecrã à vista.
  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 60_000);
    return () => clearInterval(t);
  }, [load]);
  const mudou = () => { load(); onMudou(); };
  const tabela = useRef(null);
  const pronto = Boolean(d);
  useEffect(() => { if (verPessoas && pronto) tabela.current?.scrollIntoView({ block: "start" }); }, [verPessoas, pronto]);

  const topo = (
    <>
      <div className="top"><div><h1>Equipa</h1>
        <div className="sub">Quem está, quem falta e o que precisa de decisão hoje{d ? `, ${diaExtenso(d.hoje)}` : ""}.</div></div></div>
      {pills}
      {erro && <div className="banner orange" role="alert">{erro}</div>}
    </>
  );
  if (!d) return <>{topo}{!erro && <div className="sub">A carregar…</div>}</>;

  const nomeDe = (id) => d.pessoas.find((p) => p.user_id === id)?.nome || "";
  const pessoas = d.pessoas.map((p) => {
    const faltas = d.faltas.filter((f) => f.user_id === p.user_id), ferias = d.ferias.filter((f) => f.user_id === p.user_id);
    return { ...p, situacao: situacaoHoje({ ficha: p, desde: p.desde, faltas, ferias, extras: p.extras, hoje: d.hoje, hora: d.hora, regras: d.config }), saldo: saldoFerias(p, ferias, d.ano) };
  });
  // O admin não conta nos números da equipa, mesmo que tenha ficha.
  const equipa = pessoas.filter((p) => p.funcao !== "admin");
  const com = (...tipos) => equipa.filter((p) => tipos.includes(p.situacao.tipo));
  const nomes = (ps) => junta(ps.map((p) => primeiroNome(p.nome)));
  const aTrabalhar = com("presente", "atraso");
  const notas = [
    com("ausente").length && `${nomes(com("ausente"))}: ausente`,
    com("fora").length && `${nomes(com("fora"))}: ainda sem entrada`,
    com("atraso").length && `${nomes(com("atraso"))}: com atraso`,
  ].filter(Boolean);

  const diaSem = (new Date(`${d.hoje}T00:00:00Z`).getUTCDay() + 6) % 7;
  const segunda = somaDias(d.hoje, -diaSem), domingo = somaDias(segunda, 6);
  const daEquipa = d.ferias.filter((f) => f.estado === "aprovado" && equipa.some((p) => p.user_id === f.user_id));
  const estaSemana = new Set(daEquipa.filter((f) => f.inicio <= domingo && f.fim >= segunda).map((f) => f.user_id));
  const proxima = daEquipa.filter((f) => f.inicio > domingo).sort((a, b) => a.inicio.localeCompare(b.inicio))[0];

  const { ferias, faltas, horas, redist } = d.porAprovar;
  const total = ferias.length + faltas.length + horas.length + redist.length;
  const partes = [ferias.length && `${ferias.length} férias`, faltas.length && conta(faltas.length, "falta", "faltas"), horas.length && `${horas.length} horas a mais`, redist.length && conta(redist.length, "redistribuição", "redistribuições")].filter(Boolean);
  // Quem já cá estava no mês anterior tem de confirmar o ponto desse mês.
  const doMes = equipa.filter((p) => !p.data_entrada || p.data_entrada < `${d.hoje.slice(0, 7)}-01`);
  const ausencias = proximasAusencias({ pessoas: equipa, ferias: d.ferias, faltas: d.faltas, hoje: d.hoje });

  const quem = (a) => {
    const rep = REPETIR[a.recorrencia] ? ` ${REPETIR[a.recorrencia]}` : "";
    if (a.todos) return `Todos.${rep}`;
    if (!a.convidados.length) return `Sem convidados.${rep}`;
    const sim = a.convidados.filter((c) => c.resposta === "aceitou").length, n = a.convidados.length;
    return `${junta(a.convidados.map((c) => primeiroNome(nomeDe(c.user_id))))}.${rep} ${sim === n ? "Convite aceite por todos." : `Convite aceite por ${sim} de ${n}.`}`;
  };

  return (
    <>
      {topo}
      <div className="stats eq-stats">
        <div className="stat"><span>A trabalhar hoje</span><b>{aTrabalhar.length} de {equipa.length}</b><small>{notas.join(". ") || (com("folga").length ? "Dia sem trabalho" : "Equipa completa")}</small></div>
        <div className="stat"><span>De férias esta semana</span><b>{estaSemana.size}</b><small>{proxima ? `Próximas: ${primeiroNome(nomeDe(proxima.user_id))}, ${diaCurto(proxima.inicio)}` : "Sem férias aprovadas a seguir"}</small></div>
        <div className={`stat ${total ? "warn" : ""}`}><span>Por aprovar</span><b>{total}</b><small>{partes.join(", ") || "Nada por decidir"}</small></div>
        <div className="stat"><span>Ponto de {nomeMes(d.mesAnterior)}</span><b>{doMes.filter((p) => d.confirmados.has(p.user_id)).length} de {doMes.length}</b><small>confirmados pelo próprio</small></div>
      </div>

      <div className="eq-cols">
        <section className="panel eq-panel">
          <h2>Por aprovar</h2>
          {total === 0 && <div className="empty">Não há nada por decidir.</div>}
          <div>
            {ferias.map((f) => <PedidoFerias key={f.id} f={f} nome={nomeDe(f.user_id)} admin={admin} onMudou={mudou} />)}
            {faltas.map((f) => <Falta key={f.id} f={f} nome={nomeDe(f.user_id)} hoje={d.hoje} onMudou={mudou} />)}
            {redist.map((r) => (
              <div className="eq-item" key={r.id}>
                <div className="eq-head"><b>{nomeDe(r.ausente_id)}</b><span>Redistribuição de clientes, {intervaloExtenso(r.inicio, r.fim)}</span></div>
                <div className="row" style={{ gap: 8 }}><button type="button" className="btn sm" onClick={() => onTab("ferias")}>Ver sugestão</button></div>
              </div>
            ))}
            {horas.map((h) => (
              <div className="eq-item" key={`${h.user_id}${h.dia}`}>
                <div className="eq-head"><b>{nomeDe(h.user_id)}</b><span>{diaCurto(h.dia)}, {hm(h.trabalho_min)} de trabalho</span><span className="eq-tag pin">Horas a mais</span></div>
                <p>Justificação: "{h.justificacao}"</p>
                <Botoes nomes={["Aceitar e compensar", "Não autorizado"]} />
              </div>
            ))}
          </div>
        </section>
        <section className="panel eq-panel">
          <div className="eq-head"><h2>Atividades de hoje</h2><button type="button" className="link" style={{ marginLeft: "auto" }} onClick={() => onTab("calendario")}>Agendar atividade</button></div>
          {d.atividades.length === 0 && <div className="empty">Sem atividades marcadas para hoje.</div>}
          {d.atividades.map((a) => <div className="eq-line" key={a.id}><b>{hora(a.inicio)} a {hora(a.fim)}</b><div>{a.titulo}<small>{quem(a)}</small></div></div>)}
          <h2 className="eq-sec">Próximas ausências</h2>
          {ausencias.length === 0 && <div className="empty">Sem ausências marcadas.</div>}
          {ausencias.map((a) => <div className="eq-line" key={`${a.inicio}${a.texto}`}><b>{a.quando}</b><div>{a.texto}</div></div>)}
        </section>
      </div>

      <section className="panel eq-panel" ref={tabela}>
        <h2>Pessoas</h2>
        <div className="eq-tbl"><table>
          <thead><tr><th scope="col">Nome</th><th scope="col">Função</th><th scope="col">Hoje</th><th scope="col">Férias por gozar</th><th scope="col">Clientes</th></tr></thead>
          <tbody>
            {pessoas.length === 0 && <tr><td colSpan={5}>Ainda não há fichas de colaboradores.</td></tr>}
            {pessoas.map((p) => (
              <tr key={p.user_id}><th scope="row">{p.nome}</th><td>{FUNCOES[p.funcao]}</td><td className={`eq-${p.situacao.tipo}`}>{p.situacao.texto}</td>
                <td>{Math.max(0, p.saldo.livres)} de {p.saldo.total}</td><td>{p.funcao === "gl" ? p.clientes : ""}</td></tr>
            ))}
          </tbody>
        </table></div>
      </section>
    </>
  );
}
