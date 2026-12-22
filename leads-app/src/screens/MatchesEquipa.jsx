import { useEffect, useState } from "react";
import { matchEmFalta, matchEquipa, matchEstado, matchLista } from "../lib/matchesApi.js";
import { ClientTag } from "../ui/bits.jsx";
import { useAction } from "../ui/feedback.jsx";
import { MatchCard, Razoes } from "../ui/matchBits.jsx";
import { Carteira, ListaAceites, ListaBase } from "./Matches.jsx";

// Equipa OPERA: escolhe o cliente e vê os matches como ele os vê. Só para ver: quem responde é o cliente.
export default function MatchesEquipa({ ctx, version }) {
  const [clientes, setClientes] = useState(null);
  const [escolhido, setEscolhido] = useState(ctx.filterClient || null);
  const [run] = useAction();
  useEffect(() => { run(() => matchEquipa().then(setClientes)); }, [version, ctx.version, run]);
  // Com um só cliente ligado, entra logo nele.
  const client = escolhido ?? (clientes?.length === 1 ? clientes[0].id : "");
  const c = clientes?.find((x) => x.id === client);
  return (
    <>
      <div className="top"><div><h1>Matches</h1><div className="sub">{client ? "Os matches como o cliente os vê. Quem responde é ele." : "Escolhe um cliente para veres quem tem casa e quem a procura."}</div></div>
        {clientes && <label className="f">Cliente<select value={client} onChange={(e) => setEscolhido(e.target.value)}><option value="">Todos os clientes</option>
          {client && !c && <option value={client}>{ctx.clients.find((x) => x.id === client)?.name || "Cliente"}</option>}
          {clientes.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></label>}</div>
      {!clientes ? <div className="empty">A carregar…</div>
        : client ? (c ? <DoCliente key={client} c={c} ctx={ctx} version={version} /> : <div className="panel empty">Este cliente ainda não tem os matches ligados. Liga-se no Dashboard Admin, separador Matches.</div>)
          : <Todos clientes={clientes} ctx={ctx} version={version} onEscolher={setEscolhido} />}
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
  const tabs = [["base", investidor ? "Nas leads dele" : "Na base"], ["rede", investidor ? "Oportunidades" : "Rede OPERA"], ["aceites", "Matches aceites"], ["carteira", investidor ? "O que procura" : "Imóveis ativos"], ...(investidor ? [] : [["falta", "Falta um dado"]])];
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
                  : <div className="panel empty">{d.estado.rede ? "Não há cartões da rede por responder." : "A Rede OPERA não está ligada para este cliente."}</div>}
    </>
  );
}

// Que pergunta vale mais em cada lead.
function Falta({ ctx, client = null, version }) {
  const [falta, setFalta] = useState(null);
  const [run] = useAction();
  useEffect(() => { run(() => matchEmFalta(client).then(setFalta)); }, [client, version, ctx.version, run]);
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
