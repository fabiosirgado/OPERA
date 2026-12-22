import { useEffect, useState } from "react";
import { matchEmFalta, matchEstado, matchLista } from "../lib/matchesApi.js";
import { ClientTag } from "../ui/bits.jsx";
import { useAction } from "../ui/feedback.jsx";
import { MatchCard, PorCasa } from "../ui/matchBits.jsx";
import { Carteira } from "./Matches.jsx";

// Equipa OPERA: que pergunta vale mais em cada lead e os matches de cada cliente (só para ver, quem responde é o cliente).
export default function MatchesEquipa({ ctx, version }) {
  const [client, setClient] = useState(ctx.filterClient || "");
  const [falta, setFalta] = useState(null);
  const [listas, setListas] = useState(null);
  const [estado, setEstado] = useState(null);
  const [run] = useAction();
  useEffect(() => { run(() => matchEmFalta(client || null).then(setFalta)); }, [client, version, ctx.version, run]);
  useEffect(() => {
    setListas(null); setEstado(null);
    if (!client) return undefined;
    let vivo = true;
    run(async () => {
      const e = await matchEstado(client);
      const [aceites, base, rede] = e.ativo ? await Promise.all(["aceites", "base", "rede"].map((v) => matchLista(v, client))) : [[], [], []];
      if (vivo) { setEstado(e); setListas({ aceites, base, rede }); }
    });
    return () => { vivo = false; };
  }, [client, version, run]);
  return (
    <>
      <div className="top"><div><h1>Matches</h1><div className="sub">Primeiro as leads em que uma pergunta abre mais matches.</div></div>
        <label className="f">Cliente<select value={client} onChange={(e) => setClient(e.target.value)}><option value="">Todos os clientes</option>{ctx.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label></div>
      {(!estado || estado.tipo !== "investidor") && (
        <div className="panel"><h3>Falta um dado para dar match{falta ? ` · ${falta.length === 200 ? "200+" : falta.length}` : ""}</h3>
          {falta && !falta.length && <div className="empty">Não falta nada nas leads qualificadas dos clientes com matches ligados.</div>}
          {(falta || []).map((x) => (
            <button key={x.lead_id + x.lado} type="button" className="mfalta" onClick={() => ctx.onOpenLead(x.lead_id)}>
              <span><b>{x.nome}</b><small>{x.lado === "oferta" ? "Tem casa para vender" : "Procura casa"}</small></span>
              <ClientTag name={x.cliente} color={x.cor} />
              <span className="mperg">Perguntar: {x.falta.join(", ")}</span>
              <small>{x.lado === "oferta" ? `${x.abre} ${x.abre === 1 ? "comprador" : "compradores"} na base` : `${x.abre} ${x.abre === 1 ? "casa" : "casas"} na base`}</small>
            </button>))}
        </div>
      )}
      {client && estado && !estado.ativo && <div className="panel empty">Este cliente ainda não tem os matches ligados. Liga-se no Dashboard Admin, separador Matches.</div>}
      {listas && estado?.ativo && [["aceites", "Aceites"], ["base", "Por responder na própria base"], ["rede", "Cartões da rede por responder"]].map(([k, t]) => listas[k].length > 0 && (
        <div key={k} className="panel"><h3>{t} · {listas[k].length}</h3>
          {k === "base" ? <PorCasa key={client} list={listas[k]}>{(m) => <MatchCard key={m.id} m={m} onOpen={(id) => ctx.onOpenMatch(id, client)} />}</PorCasa>
            : <div className="mlista">{listas[k].map((m) => <MatchCard key={m.id} m={m} onOpen={(id) => ctx.onOpenMatch(id, client)} />)}</div>}</div>))}
      {client && estado?.ativo && <Carteira key={client} investidor={estado.tipo === "investidor"} clientId={client} />}
    </>
  );
}
