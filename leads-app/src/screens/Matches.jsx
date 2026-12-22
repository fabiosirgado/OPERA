import { useCallback, useEffect, useRef, useState } from "react";
import { carteira, carteiraApagar, carteiraGuardar, carteiraImportar, matchLista } from "../lib/matchesApi.js";
import { faltam, linhasDeImoveis, oQue, precoTexto } from "../lib/matches.js";
import { enablePush, pushState } from "../lib/push.js";
import { Modal, useAction, useToast } from "../ui/feedback.jsx";
import { Forca, Lado, MatchCard, PerfilForm, Razoes, useResponder } from "../ui/matchBits.jsx";

// Matches do cliente. Consultor: a própria base, a Rede OPERA, os aceites e os imóveis. Investidor: oportunidades, aceites e critérios.
export default function Matches({ ctx, estado, version, onChanged }) {
  const investidor = estado.tipo === "investidor";
  const tabs = investidor
    ? [["rede", "Oportunidades"], ["aceites", "Os vossos matches"], ["carteira", "O que procuram"]]
    : [["base", "Na vossa base"], ["rede", "Rede OPERA"], ["aceites", "Matches aceites"], ["carteira", "Imóveis ativos"]];
  const [tab, setTab] = useState(tabs[0][0]);
  return (
    <>
      <div className="top"><div><h1>Matches</h1>
        <div className="sub">{investidor ? "Casas fora do mercado que encaixam no que procuram." : "Quem tem casa e quem a procura, antes de chegar aos portais."}</div></div></div>
      <LigarAvisos />
      <div className="pills mtabs" role="tablist">
        {tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`pill ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>{l}{k === "aceites" && estado.por_ler > 0 && <span className="ubadge">{estado.por_ler}</span>}</button>)}
      </div>
      {tab === "base" && <Base ctx={ctx} version={version} onChanged={onChanged} />}
      {tab === "rede" && <Rede ctx={ctx} estado={estado} version={version} onChanged={onChanged} />}
      {tab === "aceites" && <Aceites ctx={ctx} version={version} />}
      {tab === "carteira" && <Carteira investidor={investidor} onChanged={onChanged} />}
    </>
  );
}

// Quem ainda não tem as notificações ligadas neste dispositivo é convidado a ligá-las aqui, onde fazem falta.
function LigarAvisos() {
  const [mostrar, setMostrar] = useState(false);
  const [run, busy] = useAction();
  useEffect(() => { pushState().then((s) => setMostrar(s === "desligadas")).catch(() => {}); }, []);
  if (!mostrar) return null;
  return (
    <div className="banner blue mph"><span>Querem saber na hora quando houver um match? Liguem as notificações neste dispositivo.</span>
      <button type="button" className="btn sm primary" disabled={busy} onClick={() => run(enablePush).then((r) => r === "ativas" && setMostrar(false))}>Ligar notificações</button></div>
  );
}

function useLista(vista, version) {
  const [list, setList] = useState(null);
  const [run] = useAction();
  const load = useCallback(() => matchLista(vista).then(setList), [vista]);
  useEffect(() => { run(load); }, [load, run, version]);
  return [list, setList, load];
}

function Base({ ctx, version, onChanged }) {
  const [list, setList] = useLista("base", version);
  const toast = useToast();
  const feito = useCallback((r, sim) => { setList((l) => l.filter((x) => x.id !== r.id)); toast(sim ? "Match aceite. Está em Matches aceites." : "Match passado"); onChanged(); if (sim) ctx.onOpenMatch(r.id); }, [setList, toast, onChanged, ctx]);
  const { responder, passar, busy, extra } = useResponder(feito);
  if (!list) return <div className="empty">A carregar…</div>;
  if (!list.length) return <div className="panel empty">Ainda não há matches na vossa base. Aparecem assim que uma lead tiver casa e outra procurar na mesma zona.</div>;
  return (
    <>
      <div className="mlista">{list.map((m) => (
        <MatchCard key={m.id} m={m} onOpen={(id) => ctx.onOpenMatch(id)}>
          <Razoes m={m} />
          <div className="actions"><button type="button" className="btn sm" disabled={busy} onClick={() => passar(m)}>Passar</button>
            <button type="button" className="btn sm primary" disabled={busy} onClick={() => responder(m, true)}>Aceitar match</button></div>
        </MatchCard>))}</div>
      {extra}
    </>
  );
}

// Um cartão de cada vez: arrastar para o lado, ou os botões.
function Rede({ ctx, estado, version, onChanged }) {
  const [list, setList, reload] = useLista("rede", version);
  const [espera] = useLista("espera", version);
  const [dx, setDx] = useState(0);
  const [match, setMatch] = useState(null);
  const start = useRef(null);
  const toast = useToast();
  const feito = useCallback((r, sim) => {
    setDx(0); setList((l) => l.filter((x) => x.id !== r.id)); onChanged();
    if (r.estado === "aceite") setMatch(r); else toast(sim ? "Sim registado. Avisamos assim que o outro lado responder." : "Cartão passado");
    reload().catch(() => {});
  }, [setList, reload, onChanged, toast]);
  const { responder, passar, busy, extra } = useResponder(feito);
  if (!estado.rede) return <div className="panel empty">A Rede OPERA ainda não está ligada para vocês. Quando estiver, aparecem aqui casas e compradores de outros clientes da OPERA, sem nomes nem contactos até os dois lados dizerem que sim.</div>;
  if (!list) return <div className="empty">A carregar…</div>;
  const m = list[0];
  const largar = () => {
    if (start.current == null) return;
    start.current = null;
    if (m && dx > 110) responder(m, true).then((r) => { if (!r || r === true) setDx(0); }); else { if (m && dx < -110) passar(m); setDx(0); }
  };
  return (
    <div className="mrede">
      <div className="mdeck">
        {m ? (
          <>
            <div className="mswipe" style={{ transform: `translateX(${dx}px) rotate(${dx / 40}deg)`, transition: start.current == null ? "transform .2s" : "none" }}
              onPointerDown={(e) => { if (!busy && !e.target.closest("button,a")) { start.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); } }}
              onPointerMove={(e) => start.current != null && setDx(e.clientX - start.current)} onPointerUp={largar} onPointerCancel={() => { start.current = null; setDx(0); }}>
              <div className="mtop"><Forca m={m} />{m.expira_em && <span className="mnovo">O outro lado já disse que sim · faltam {faltam(m.expira_em)}</span>}</div>
              {m.direto && m.meu_lado === "oferta" && <div className="banner blue">Comprador direto. Não há outro consultor do lado da compra.</div>}
              <Lado c={m.meu_lado === "oferta" ? m.procura : m.oferta} />
              <Razoes m={m} />
              <div className="mminha"><small>{ctx && estado.tipo === "investidor" ? "O vosso critério" : "A vossa lead"}</small><b>{(m.meu_lado === "oferta" ? m.oferta : m.procura).nome}</b>
                <span>{oQue(m.meu_lado === "oferta" ? m.oferta : m.procura)} · {precoTexto(m.meu_lado === "oferta" ? m.oferta : m.procura)}</span></div>
            </div>
            <div className="mbot"><button type="button" className="btn" disabled={busy} onClick={() => passar(m)}>Passar</button>
              <button type="button" className="btn primary" disabled={busy} onClick={() => responder(m, true)}>Interessa</button></div>
            <span className="sub mcent">{list.length === 1 ? "Último cartão de hoje" : `${list.length} cartões por ver hoje`} · os nomes só aparecem depois dos dois sins</span>
          </>
        ) : <div className="panel empty">{estado.respondidos_hoje >= estado.limite ? "Já viram os cartões de hoje. Amanhã há mais." : "Não há cartões novos. Avisamos quando houver."}</div>}
      </div>
      {espera?.length > 0 && <div className="panel"><h3>À espera do outro lado · {espera.length}</h3>
        <div className="mlista curta">{espera.map((x) => <MatchCard key={x.id} m={x} onOpen={(id) => ctx.onOpenMatch(id)}><span className="sub" style={{ margin: 0, fontSize: 12 }}>Faltam {faltam(x.expira_em)}</span></MatchCard>)}</div></div>}
      {match && (
        <Modal title="É match!" onClose={() => setMatch(null)}>
          <div className="mfesta"><b>{match.consultor?.nome}</b><span>{match.consultor?.cliente}</span><a href={`tel:${match.consultor?.telefone}`}>{match.consultor?.telefone}</a></div>
          <div className="actions"><button type="button" className="btn primary" onClick={() => { const id = match.id; setMatch(null); ctx.onOpenMatch(id); }}>Abrir o match e falar</button></div>
        </Modal>
      )}
      {extra}
    </div>
  );
}

function Aceites({ ctx, version }) {
  const [list] = useLista("aceites", version);
  if (!list) return <div className="empty">A carregar…</div>;
  if (!list.length) return <div className="panel empty">Os matches aceites ficam aqui, com o contacto e a conversa.</div>;
  return <div className="mlista">{list.map((m) => (
    <MatchCard key={m.id} m={m} onOpen={(id) => ctx.onOpenMatch(id)}>
      {m.consultor && <div className="mminha"><small>{m.direto && m.meu_lado === "oferta" ? "Comprador" : "Consultor"}</small><b>{m.consultor.nome}</b><span>{[m.consultor.cliente, m.consultor.telefone].filter(Boolean).join(" · ")}</span></div>}
      <span className="sub" style={{ margin: 0, fontSize: 12 }}>{m.negocio ? "Negócio fechado" : m.negocio === false ? "Não deu negócio" : m.visita ? "Visita feita" : m.visita === false ? "Sem visita" : m.contacto_em ? "Já falaram" : "Falta o primeiro contacto"}</span>
    </MatchCard>))}</div>;
}

// Imóveis ativos do consultor (um a um ou por Excel) ou critérios do investidor.
export function Carteira({ investidor, clientId = null, onChanged }) {
  const [list, setList] = useState(null);
  const [edit, setEdit] = useState(null);
  const [avisos, setAvisos] = useState(null);
  const [run, busy] = useAction();
  const toast = useToast();
  const file = useRef(null);
  const load = useCallback(() => carteira(clientId).then(setList), [clientId]);
  useEffect(() => { run(load); }, [load, run]);
  const guardar = (p) => run(() => carteiraGuardar(p, edit.id ?? null, clientId)).then(async (r) => {
    if (!r) return;
    if (r.zonas.length) { setEdit(null); toast("Guardado. Os matches foram atualizados."); } else { setEdit(r); toast("Não reconheci a zona. Escrevam a localidade ou o concelho."); }
    await load(); onChanged?.();
  });
  const importar = (f) => run(async () => {
    const { readWorkbookRows } = await import("../lib/matchesExcel.js");
    const linhas = linhasDeImoveis(readWorkbookRows(await f.arrayBuffer()));
    if (!linhas.length) throw new Error("Não encontrei imóveis no ficheiro. Usem colunas como Referência, Zona, Tipologia, Preço e Link.");
    const r = await carteiraImportar(linhas, clientId);
    setAvisos(r); await load(); onChanged?.();
  });
  const lado = investidor ? "procura" : "oferta";
  return (
    <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="mph"><h3>{investidor ? "O que procuram" : "Imóveis ativos"}{list ? ` · ${list.length}` : ""}</h3>
        <div className="row">{!investidor && <><input ref={file} type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) importar(f); }} />
          <button type="button" className="btn sm" disabled={busy} onClick={() => file.current.click()}>Importar Excel</button></>}
          <button type="button" className="btn sm primary" onClick={() => setEdit({})}>{investidor ? "Juntar critério" : "Juntar imóvel"}</button></div></div>
      {!investidor && <span className="sub" style={{ margin: 0 }}>Juntem os imóveis que já angariaram e cruzamos com quem procura. No Excel bastam as colunas Referência, Zona, Tipologia, Preço e Link.</span>}
      {avisos && <div className={`banner ${avisos.avisos.length ? "orange" : "green"}`}>{avisos.guardados} {avisos.guardados === 1 ? "imóvel guardado" : "imóveis guardados"}.{avisos.avisos.slice(0, 8).map((a) => <div key={a.linha}>Linha {a.linha}: {a.erro}</div>)}</div>}
      {list && !list.length && <div className="empty">{investidor ? "Digam o que procuram e mostramos as casas que encaixam." : "Ainda sem imóveis."}</div>}
      {(list || []).map((p) => (
        <div key={p.id} className="mcart"><div className="mresumo"><b>{p.titulo || oQue(p)}</b><span className={p.zonas.length ? "" : "falta"}>{p.zona || `Zona por reconhecer: ${p.zonas_texto || "vazia"}`}</span><span>{oQue(p)} · {precoTexto({ ...p, lado })}</span></div>
          <div className="row">
            <button type="button" className="link" disabled={busy} onClick={() => run(() => carteiraGuardar({ ...p, estado: p.estado === "pausado" ? "ativo" : "pausado" }, p.id, clientId)).then(load)}>{p.estado === "pausado" ? "Voltar a ligar" : "Pausar"}</button>
            <button type="button" className="link" onClick={() => setEdit(p)}>Editar</button>
            <button type="button" className="link" style={{ color: "#B91C1C" }} disabled={busy} onClick={() => window.confirm("Retirar dos matches?") && run(() => carteiraApagar(p.id, clientId)).then(load)}>Retirar</button></div></div>
      ))}
      {edit && <Modal title={edit.id ? "Editar" : investidor ? "Novo critério" : "Novo imóvel"} onClose={() => setEdit(null)}>
        <PerfilForm key={edit.id || "novo"} lado={lado} origem={investidor ? "investidor" : "carteira"} inicial={edit} busy={busy} onCancelar={() => setEdit(null)} onGuardar={guardar} /></Modal>}
    </div>
  );
}
