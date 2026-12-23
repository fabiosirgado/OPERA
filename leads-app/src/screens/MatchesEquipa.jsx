import { useEffect, useMemo, useState } from "react";
import { definirSoVer, matchEmFalta, matchEquipa, matchEstado, matchLista } from "../lib/matchesApi.js";
import { ClientTag } from "../ui/bits.jsx";
import { useAction, useToast } from "../ui/feedback.jsx";
import { NavTelemovel } from "../ui/NavTelemovel.jsx";
import ConversasMatch from "./ConversasMatch.jsx";
import { MatchCard, MatchModal, Razoes } from "../ui/matchBits.jsx";
import Matches, { Carteira, ListaAceites, ListaBase } from "./Matches.jsx";

// Equipa OPERA: escolhe o cliente e vê os matches como ele os vê. Só para ver: quem responde é o cliente.
export default function MatchesEquipa({ ctx, version }) {
  const [clientes, setClientes] = useState(null);
  const [escolhido, setEscolhido] = useState(ctx.filterClient || null);
  const [verComo, setVerComo] = useState(false);
  const [run] = useAction();
  useEffect(() => { run(() => matchEquipa().then(setClientes)); }, [version, ctx.versionLista, run]);
  // Com um só cliente ligado, entra logo nele.
  const client = escolhido ?? (clientes?.length === 1 ? clientes[0].id : "");
  const c = clientes?.find((x) => x.id === client);
  if (c && verComo) return <VerComo key={c.id} c={c} ctx={ctx} version={version} onSair={() => setVerComo(false)} />;
  return (
    <>
      <div className="top"><div><h1>Matches</h1><div className="sub">{client ? "Os matches como o cliente os vê. Quem responde é ele." : "Escolhe um cliente para veres quem tem casa e quem a procura."}</div></div>
        {c && <button type="button" className="btn primary" onClick={() => setVerComo(true)}>Ver como o cliente</button>}
        {clientes && <label className="f">Cliente<select value={client} onChange={(e) => setEscolhido(e.target.value)}><option value="">Todos os clientes</option>
          {client && !c && <option value={client}>{ctx.clients.find((x) => x.id === client)?.name || "Cliente"}</option>}
          {clientes.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></label>}</div>
      {!clientes ? <div className="empty">A carregar…</div>
        : client ? (c ? <DoCliente key={client} c={c} ctx={ctx} version={version} /> : <div className="panel empty">Este cliente ainda não tem os matches ligados. Liga-se no Dashboard Admin, separador Matches.</div>)
          : <Todos clientes={clientes} ctx={ctx} version={version} onEscolher={setEscolhido} />}
    </>
  );
}

// O ecrã verdadeiro do cliente, com os dados dele. As gravações ficam bloqueadas enquanto aqui se está.
function VerComo({ c, ctx, version, onSair }) {
  const [estado, setEstado] = useState(null);
  const [pronto, setPronto] = useState(false);
  const [telemovel, setTelemovel] = useState(true);
  const [match, setMatch] = useState(null);
  const [pagina, setPagina] = useState("matches");
  const [conversa, setConversa] = useState(null);
  const [run] = useAction();
  useEffect(() => { definirSoVer(true); setPronto(true); return () => definirSoVer(false); }, []);
  useEffect(() => { run(() => matchEstado(c.id).then(setEstado)); }, [c.id, version, run]);
  const toast = useToast();
  // A ficha da lead é a da equipa e grava a sério, por isso daqui não se abre.
  const dele = useMemo(() => ({ ...ctx, opera: false, verComo: c.id, nome: c.nome, telemovel: telemovel || undefined, onFalar: (id) => { setMatch(null); setPagina("conversa"); setConversa(id); }, onOpenMatch: setMatch, onOpenLead: () => toast("Para o cliente abre-se aqui a ficha da lead. Vê-a na vista da equipa."), onGo: () => {} }), [ctx, c.id, c.nome, telemovel, toast]);
  return (
    <>
      <div className="banner orange mver"><span><b>A ver como {c.nome}.</b> {c.em_revisao ? "Ele ainda não vê isto: é o que vai ver quando o ligares. " : ""}Podes carregar em tudo, nada fica gravado.</span>
        <span className="row"><button type="button" className="btn sm mlarg" onClick={() => setTelemovel(!telemovel)}>{telemovel ? "Ver em computador" : "Ver em telemóvel"}</button>
          <button type="button" className="btn sm primary" onClick={onSair}>Voltar à vista da equipa</button></span></div>
      {!estado || !pronto ? <div className="empty">A carregar…</div> : <div className={telemovel ? "mtele" : "mpcv"}>{pagina === "matches" ? <Matches key={telemovel} ctx={dele} estado={estado} version={version} onChanged={() => {}} /> : <ConversasMatch ctx={dele} version={version} selected={conversa} onSelect={setConversa} />}
        <NavTelemovel semMenu view={pagina} onGo={(k) => { if (k === "pipeline") toast("As leads do cliente vês na vista da equipa."); else { setConversa(null); setPagina(k); } }} /></div>}
      {match && <MatchModal key={match} id={match} clientId={c.id} opera={false} onClose={() => setMatch(null)} onOpenLead={dele.onOpenLead} onFalar={dele.onFalar} />}
    </>
  );
}

function Todos({ clientes, ctx, version, onEscolher }) {
  if (!clientes.length) return <div className="panel empty">Ainda não há clientes com os matches ligados. Ligam-se no Dashboard Admin, separador Matches.</div>;
  return (
    <>
      <div className="mlista">{clientes.map((x) => (
        <button key={x.id} type="button" className="mcard mcli" onClick={() => onEscolher(x.id)}>
          <span className="mtop"><ClientTag name={x.nome} color={x.cor} />{x.em_revisao && <span className="mnovo">Em revisão</span>}</span>
          <span className="mnums"><span><b className="f">{x.fortes}</b>{x.fortes === 1 ? "forte" : "fortes"}</span><span><b>{x.provaveis}</b>{x.provaveis === 1 ? "provável" : "prováveis"}</span><span><b>{x.aceites}</b>{x.aceites === 1 ? "aceite" : "aceites"}</span></span>
          <span className="mabrir">{!x.casas ? "Ainda sem matches na base" : x.casas === 1 ? "Ver 1 casa com comprador" : `Ver ${x.casas} casas com comprador`}</span>
        </button>))}</div>
      <Falta ctx={ctx} version={version} />
    </>
  );
}

function DoCliente({ c, ctx, version }) {
  const investidor = c.tipo === "investidor";
  const [tab, setTab] = useState("base");
  const [d, setD] = useState(null);
  const [run] = useAction();
  useEffect(() => {
    let vivo = true;
    run(async () => {
      const [estado, base, rede, aceites] = await Promise.all([matchEstado(c.id), ...["base", "rede", "aceites"].map((v) => matchLista(v, c.id))]);
      if (vivo) setD({ estado, base, rede, aceites });
    });
    return () => { vivo = false; };
  }, [c.id, version, run]);
  const abrir = (id) => ctx.onOpenMatch(id, c.id);
  const tabs = [["base", investidor ? "Nas leads dele" : "Na base"], ["rede", investidor ? "Oportunidades" : "Com outros clientes"], ["aceites", "Matches aceites"], ["carteira", investidor ? "O que procura" : "Imóveis ativos"], ...(investidor ? [] : [["falta", "Falta um dado"]])];
  const cartao = (m) => (
    <MatchCard key={m.id} m={m} onOpen={abrir}>
      <Razoes m={m} />
      <div className="actions">
        {m.oferta.lead_id && <button type="button" className="btn sm" onClick={() => ctx.onOpenLead(m.oferta.lead_id)}>Ficha de quem tem</button>}
        {m.procura.lead_id && <button type="button" className="btn sm" onClick={() => ctx.onOpenLead(m.procura.lead_id)}>Ficha de quem procura</button>}
      </div>
    </MatchCard>);
  return (
    <>
      {c.em_revisao && <div className="banner blue">Em revisão: {c.nome} ainda não vê nada disto nem recebe avisos. Mostra-se no Dashboard Admin, separador Matches.</div>}
      <div className="pills mtabs" role="tablist">{tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`pill ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === "carteira" ? <Carteira investidor={investidor} clientId={c.id} />
        : tab === "falta" ? <Falta ctx={ctx} client={c.id} version={version} />
          : !d ? <div className="empty">A carregar…</div>
            : tab === "base" ? (d.base.length ? <ListaBase list={d.base}>{cartao}</ListaBase> : <div className="panel empty">Ainda não há matches na base deste cliente. O separador Falta um dado mostra o que perguntar.</div>)
              : tab === "aceites" ? (d.aceites.length ? <ListaAceites list={d.aceites} onOpen={abrir} /> : <div className="panel empty">Ainda não aceitou nenhum match.</div>)
                : d.rede.length ? <div className="mlista">{d.rede.map(cartao)}</div>
                  : <div className="panel empty">{d.estado.rede ? "Não há cartões por responder." : "Os matches com outros clientes não estão ligados para este cliente."}</div>}
    </>
  );
}

// Que pergunta vale mais em cada lead.
function Falta({ ctx, client = null, version }) {
  const [falta, setFalta] = useState(null);
  const [run] = useAction();
  useEffect(() => { run(() => matchEmFalta(client).then(setFalta)); }, [client, version, ctx.versionLista, run]);
  if (!falta) return <div className="empty">A carregar…</div>;
  return (
    <div className="panel"><h3>Falta um dado para dar match · {falta.length === 200 ? "200+" : falta.length}</h3>
      <span className="sub" style={{ margin: 0, fontSize: 13 }}>Primeiro as leads em que uma pergunta abre mais matches.</span>
      {!falta.length && <div className="empty">Não falta nada nas leads qualificadas.</div>}
      {falta.map((x) => (
        <button key={x.lead_id + x.lado} type="button" className="mfalta" onClick={() => ctx.onOpenLead(x.lead_id)}>
          <span><b>{x.nome}</b><small>{x.lado === "oferta" ? "Tem casa para vender" : "Procura casa"}</small></span>
          {client ? <span /> : <ClientTag name={x.cliente} color={x.cor} />}
          <span className="mperg">Perguntar: {x.falta.join(", ")}</span>
          <small>{x.lado === "oferta" ? `${x.abre} ${x.abre === 1 ? "comprador" : "compradores"} na base` : `${x.abre} ${x.abre === 1 ? "casa" : "casas"} na base`}</small>
        </button>))}
    </div>
  );
}
