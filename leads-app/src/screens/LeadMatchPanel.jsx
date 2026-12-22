import { useCallback, useEffect, useState } from "react";
import { matchLista, perfilLeadGuardar, perfisLead } from "../lib/matchesApi.js";
import { oQue, precoTexto } from "../lib/matches.js";
import { objetivoTipos } from "../lib/format.js";
import { useAction, useToast } from "../ui/feedback.jsx";
import { MatchCard, PerfilForm } from "../ui/matchBits.jsx";

const LADOS = [["oferta", "Imóvel à venda", "Proprietário"], ["procura", "O que procura", "Comprador"]];

// Na ficha da lead: o que tem, o que procura e os matches que já existem com ela.
export default function LeadMatchPanel({ lead, ctx }) {
  const [perfis, setPerfis] = useState(null);
  const [matches, setMatches] = useState([]);
  const [edit, setEdit] = useState(null);
  const [run, busy] = useAction();
  const toast = useToast();
  const client = ctx.opera ? lead.client_id : null;
  const load = useCallback(async () => {
    const [p, base, aceites] = await Promise.all([perfisLead(lead.id), matchLista("base", client, lead.id), matchLista("aceites", client, lead.id)]);
    setPerfis(p); setMatches([...aceites, ...base]);
  }, [lead.id, client]);
  // Se a base de dados ainda não tiver os matches, a ficha fica como sempre foi.
  useEffect(() => { load().catch(() => setPerfis(null)); }, [load, lead.updated_at]);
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
      {LADOS.some(([lado, , obj]) => !perfis[lado] && !tipos.includes(obj) && edit !== lado) && (
        <div className="chips">{LADOS.filter(([lado, , obj]) => !perfis[lado] && !tipos.includes(obj) && edit !== lado).map(([lado, titulo]) =>
          <button key={lado} type="button" className="chip" onClick={() => setEdit(lado)}>+ {titulo}</button>)}</div>
      )}
      {matches.length > 0 && (
        <div className="panel"><h3>Matches desta lead · {matches.length}</h3>
          <div className="mlista curta">{matches.slice(0, 5).map((m) => <MatchCard key={m.id} m={m} onOpen={(id) => ctx.onOpenMatch(id, client)} />)}</div></div>
      )}
    </>
  );
}
