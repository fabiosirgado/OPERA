import { useCallback, useEffect, useState } from "react";
import { matchLista, perfilLeadGuardar, perfisLead, referencias, referir, referirRetirar } from "../lib/matchesApi.js";
import { oQue, precoTexto } from "../lib/matches.js";
import { objetivoTipos } from "../lib/format.js";
import { Modal, useAction, useToast } from "../ui/feedback.jsx";
import { MatchCard, PerfilForm, VerMais } from "../ui/matchBits.jsx";

const TODOS = [["oferta", "Imóvel à venda", "Proprietário"], ["procura", "O que procura", "Comprador"]];

// Na ficha da lead: o que tem, o que procura e os matches que já existem com ela.
export default function LeadMatchPanel({ lead, ctx }) {
  const [perfis, setPerfis] = useState(null);
  const [matches, setMatches] = useState([]);
  const [edit, setEdit] = useState(null);
  const [run, busy] = useAction();
  const toast = useToast();
  const client = ctx.opera ? lead.client_id : null;
  // Num investidor, a lead só tem a casa: o que ele procura fica em Matches.
  const investidor = !ctx.opera && ctx.matchInfo?.tipo === "investidor";
  const LADOS = investidor ? TODOS.slice(0, 1) : TODOS;
  const [ref, setRef] = useState(null);
  const [passar, setPassar] = useState(null);
  const load = useCallback(async () => {
    const [p, base, aceites] = await Promise.all([perfisLead(lead.id), matchLista("base", client, lead.id), matchLista("aceites", client, lead.id)]);
    setPerfis(p); setMatches([...aceites, ...base]);
    if (investidor && ctx.matchInfo.acesso) setRef((await referencias()).passadas.find((r) => r.lead_id === lead.id) || null);
  }, [lead.id, client, investidor, ctx.matchInfo?.acesso]);
  // Se a base de dados ainda não tiver os matches, a ficha fica como sempre foi.
  // Só volta a pedir quando muda algo que mexe nos matches (etapa, qualificação, interesse), e não a cada chamada ou nota.
  const mexe = JSON.stringify([lead.stage_id, lead.qualification, lead.interest, lead.do_not_contact]);
  useEffect(() => { load().catch(() => setPerfis(null)); }, [load, mexe]);
  if (!perfis) return null;
  const tipos = objetivoTipos(lead.qualification?.Objetivo);
  const guardar = (lado, p) => run(() => perfilLeadGuardar(lead.id, lado, p)).then(async (r) => {
    if (!r) return;
    toast(r.zonas.length ? "Guardado. Os matches foram atualizados." : "Guardado, mas não reconheci a zona. Escreve a localidade ou o concelho.");
    if (r.zonas.length) setEdit(null);
    await load().catch(() => {}); ctx.onMatches?.();
  });
  return (
    <>
      {LADOS.filter(([lado, , obj]) => perfis[lado] || tipos.includes(obj) || edit === lado).map(([lado, titulo]) => {
        const p = perfis[lado];
        return (
          <div key={lado} className="panel">
            <div className="mph"><h3>{titulo}</h3>
              {edit !== lado && <button type="button" className="link" onClick={() => setEdit(lado)}>{p ? "Editar" : "Preencher"}</button>}</div>
            {edit === lado ? <PerfilForm lado={lado} inicial={p} busy={busy} onCancelar={() => setEdit(null)} onGuardar={(x) => guardar(lado, x)} />
              : p ? (
                <div className="mresumo"><b>{oQue(p)}</b><span className={p.zonas.length ? "" : "falta"}>{p.zona || (p.zonas_texto ? `Zona por reconhecer: ${p.zonas_texto}` : "Falta a zona")}</span>
                  <span>{precoTexto(p)}</span>{p.extras.length > 0 && <span>{p.extras.join(", ")}</span>}
                  {p.fonte === "ia" && <small>Lido da chamada. Editar confirma.</small>}</div>
              ) : <span className="sub" style={{ fontSize: 12 }}>Com a zona, a tipologia e o valor já pode dar match.</span>}
          </div>
        );
      })}
      {investidor && ctx.matchInfo.rede && perfis.oferta?.zonas.length > 0 && (ref ? (
        <div className="panel"><h3>Passada à OPERA</h3><span className="sub" style={{ fontSize: 13 }}>{ref.estado === "aceite" ? `${ref.consultor} ficou com este proprietário.` : "À espera que um consultor da zona aceite."}</span>
          {ref.estado === "disponivel" && <button type="button" className="link" disabled={busy} onClick={() => run(() => referirRetirar(lead.id), "Referência retirada").then(() => load().catch(() => {}))}>Retirar</button>}</div>
      ) : <button type="button" className="btn" onClick={() => setPassar({ ok: false })}>Não nos interessa, passar à OPERA</button>)}
      {passar && <Modal title="Passar à OPERA" onClose={() => setPassar(null)}>
        <span>Um consultor da zona pode ficar com este proprietário. Até ele aceitar vê só a zona, a tipologia e o valor. Depois recebe o nome e o contacto.</span>
        <label className="radio"><input type="checkbox" checked={passar.ok} onChange={(e) => setPassar({ ok: e.target.checked })} />O proprietário autorizou que o contacto seja passado a um consultor da OPERA.</label>
        <div className="actions"><button type="button" className="btn" onClick={() => setPassar(null)}>Voltar</button>
          <button type="button" className="btn primary" disabled={busy || !passar.ok} onClick={() => run(() => referir(lead.id, true), "Passada à OPERA").then((r) => { if (r) { setPassar(null); load().catch(() => {}); ctx.onMatches?.(); } })}>Passar à OPERA</button></div></Modal>}
      {LADOS.some(([lado, , obj]) => !perfis[lado] && !tipos.includes(obj) && edit !== lado) && (
        <div className="chips">{LADOS.filter(([lado, , obj]) => !perfis[lado] && !tipos.includes(obj) && edit !== lado).map(([lado, titulo]) =>
          <button key={lado} type="button" className="chip" onClick={() => setEdit(lado)}>+ {titulo}</button>)}</div>
      )}
      {matches.length > 0 && (
        <div className="panel"><h3>Matches desta lead · {matches.length}</h3>
          <VerMais curta list={matches}>{(m) => <MatchCard key={m.id} m={m} onOpen={(id) => ctx.onOpenMatch(id, client)} />}</VerMais></div>
      )}
    </>
  );
}
