import { useCallback, useEffect, useState } from "react";
import { matchConversas, matchLista, matchMarcar } from "../lib/matchesApi.js";
import { estadoMatch, porCasa, precoFrase, tituloDe } from "../lib/matches.js";
import { initials } from "../lib/format.js";
import { useAction } from "../ui/feedback.jsx";
import { Ic } from "../ui/matchArt.jsx";
import { ConversaMatch, Fases } from "../ui/matchBits.jsx";
import { useTelemovel } from "../ui/useTelemovel.js";
import { Thread } from "./Conversas.jsx";

const outro = (m) => (m.meu_lado === "oferta" ? m.procura : m.oferta);
const minha = (m) => (m.meu_lado === "oferta" ? m.oferta : m.procura);
const hora = (d) => { const x = new Date(d); return x.toDateString() === new Date().toDateString() ? x.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" }) : x.toLocaleDateString("pt-PT", { day: "numeric", month: "short" }); };

// Conversas do cliente com matches: as sugestões em cima, depois os consultores com quem houve match e a equipa OPERA.
export default function ConversasMatch({ ctx, geral, chatVersion, version, selected, onSelect, onRead, onChanged }) {
  const [d, setD] = useState(null);
  const [run] = useAction();
  const janela = useTelemovel();
  const tele = ctx.telemovel ?? janela;
  const load = useCallback(() => Promise.all([matchConversas(ctx.verComo ?? null), matchLista("rede", ctx.verComo ?? null), matchLista("base", ctx.verComo ?? null)])
    .then(([conversas, rede, base]) => setD({ conversas, rede, base })), [ctx.verComo]);
  useEffect(() => { run(load); }, [load, run, version]);
  if (!d) return <div className="empty">A carregar…</div>;
  // Uma sugestão por cartão da rede e uma por casa da própria base, só as fortes: até 4.
  const igual = (m) => { const c = outro(m); return [c.lado, tituloDe(c), c.preco].join("|"); };
  const sugestoes = [...d.rede.filter((m, i) => d.rede.findIndex((x) => igual(x) === igual(m)) === i).map((m) => ({ m, c: outro(m) })), ...porCasa(d.base.filter((m) => m.forca === "forte")).map(({ matches }) => ({ m: matches.find((x) => !x.visto) ?? matches[0], c: matches[0].oferta, n: matches.length }))].slice(0, 4);
  const lista = [...d.conversas.map((m) => ({ id: m.id, m, em: m.ultima?.criado_em ?? m.aceite_em })), ...(ctx.verComo ? [] : [{ id: "opera", em: geral?.last_at }])].sort((a, b) => (b.em || "").localeCompare(a.em || ""));
  const id = lista.some((x) => x.id === selected) ? selected : tele ? null : lista[0]?.id;
  const m = d.conversas.find((x) => x.id === id);
  const mudou = () => { load().catch(() => {}); onChanged?.(); };
  const itens = (
    <div className="chatList mclist">
      {sugestoes.map(({ m: s, c, n }) => (
        <button key={s.id} type="button" className="msug" onClick={() => ctx.onOpenMatch(s.id)}>
          <span className={`mli ${c.lado === "procura" ? "p" : c.tipo === "moradia" ? "v" : ""}`}><Ic n={c.lado === "procura" ? "pessoa" : "casa"} /></span>
          <span className="cl"><em>Sugestão de match</em><b>{tituloDe(c)}</b><small>{n ? `${n} ${n === 1 ? "comprador" : "compradores"} na tua base` : precoFrase(c)}</small></span>
          <span className="cr"><small>{hora(s.criado_em)}</small>{!s.visto && <i className="mponto" aria-label="Por ver" />}</span></button>))}
      {lista.map((x) => x.id === "opera" ? (
        <button key="opera" type="button" className={id === "opera" ? "on" : ""} aria-current={id === "opera" ? "true" : undefined} onClick={() => onSelect("opera")}>
          <span className="mini op">OP</span><span className="cl"><b>Equipa OPERA</b><small>{geral?.last_at ? geral.last_body : "Fala aqui com a tua equipa"}</small></span>
          <span className="cr">{geral?.last_at && <small>{hora(geral.last_at)}</small>}{geral?.unread > 0 && <span className="ubadge">{geral.unread}</span>}</span></button>
      ) : (
        <button key={x.id} type="button" className={id === x.id ? "on" : ""} aria-current={id === x.id ? "true" : undefined} onClick={() => onSelect(x.id)}>
          <span className="mini">{initials(x.m.consultor?.nome)}</span><span className="cl"><b>{x.m.consultor?.nome}</b><small>{x.m.ultima ? `${x.m.ultima.minha ? "Tu: " : ""}${x.m.ultima.texto}` : `É match: ${tituloDe(x.m.oferta)}`}</small></span>
          <span className="cr"><small>{hora(x.em)}</small>{x.m.por_ler > 0 && <span className="ubadge">{x.m.por_ler}</span>}</span></button>))}
    </div>
  );
  const voltar = tele ? () => { onSelect(null); load().catch(() => {}); } : null;
  const conversa = m ? <ComConsultor key={m.id} m={m} ctx={ctx} tele={tele} onVoltar={voltar} onChanged={mudou} sugestao={d.rede.find((x) => minha(x).lead_id && minha(x).lead_id === minha(m).lead_id)} />
    : id === "opera" ? <Thread ctx={ctx} clientId={ctx.myClient.id} title="Equipa OPERA" chatVersion={chatVersion} onRead={onRead} onBack={voltar} />
      : !tele && <div className="thread empty-thread"><div className="empty">As conversas com quem fizeres match aparecem aqui.</div></div>;
  if (tele) return <div className="mm">{conversa || <><header className="mola curto"><h1>Conversas</h1></header>{itens}</>}</div>;
  return (
    <div className="mpc"><div className="top"><div><h1>Conversas</h1><div className="sub">Com a equipa OPERA e com os consultores com quem fizeste match.</div></div></div>
      <div className="chat">{itens}{conversa}</div></div>
  );
}

function ComConsultor({ m, ctx, tele, onVoltar, onChanged, sugestao }) {
  const t = m.consultor || {};
  const comissao = !m.direto && <span className="met ok">{tele ? "50/50 aceite" : "Comissão 50/50 aceite"}</span>;
  return (
    <section className="thread mth" aria-label={`Conversa com ${t.nome}`}>
      <header className="th">{onVoltar && <button type="button" className="mvb" aria-label="Voltar" onClick={onVoltar}><Ic n="voltar" /></button>}
        <b>{t.nome}</b>{!tele && <><span>{t.telefone}</span>{comissao}</>}
        {t.telefone && <a className="btn sm" href={`tel:${t.telefone}`} onClick={() => matchMarcar(m.id, "contacto").then(onChanged).catch(() => {})}>Ligar</a>}</header>
      <div className="mfase"><div><b>{tituloDe(m.oferta)}</b>{tele ? comissao : <button type="button" className="link" onClick={() => ctx.onOpenMatch(m.id)}>{estadoMatch(m)[0]}. Atualizar</button>}</div><Fases m={m} />
        {tele && <button type="button" className="link" onClick={() => ctx.onOpenMatch(m.id)}>Já houve visita ou negócio? Atualizar</button>}</div>
      <ConversaMatch m={m} clientId={ctx.verComo ?? null} inteira onChanged={onChanged} sugestao={sugestao} onSugestao={ctx.onOpenMatch} onOpenLead={ctx.onOpenLead} />
    </section>
  );
}
