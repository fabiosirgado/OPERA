// Peças dos matches: cartão de cada lado, razões, formulário do imóvel ou da procura e janela do match.
import { useCallback, useEffect, useRef, useState } from "react";
import { EXTRAS, FORCA, MOTIVOS, TIPOS, estadoMatch, euros, faltam, oQue, porCasa, precoFrase, precoTexto, primeiroNome, quando, tipoDeCasa, tituloDe } from "../lib/matches.js";
import { matchEnviar, matchMarcar, matchMensagens, matchResponder, matchTelefone, matchVer } from "../lib/matchesApi.js";
import { fmtWhen, initials, waLink } from "../lib/format.js";
import { Arte, Ic } from "./matchArt.jsx";
import { Modal, useAction, useToast } from "./feedback.jsx";

const Casa = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5" /><path d="M5.5 10v9.5h13V10" /><path d="M10 19.5v-5h4v5" /></svg>
);
const Pessoa = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="8" r="3.6" /><path d="M4.8 20c.8-4 3.7-6 7.2-6s6.4 2 7.2 6" /></svg>
);

export const Forca = ({ m }) => <span className={`mforca ${m.forca}`}>{FORCA[m.forca]}</span>;

// Um lado do match. Com nome é uma lead (ou imóvel) da própria base; sem nome é o cartão anónimo da rede.
export function Lado({ c, titulo, onOpenLead }) {
  const oferta = c.lado === "oferta";
  const dono = Boolean(c.nome);
  const quem = titulo || dono ? titulo || c.nome : c.origem === "investidor" ? "Comprador direto" : oferta ? "Casa de outro consultor" : "Comprador de outro consultor";
  const body = (
    <>
      <span className="mico">{oferta ? <Casa /> : <Pessoa />}</span>
      <span className="mlt">
        <small>{oferta ? "Tem" : "Procura"}{c.negocio === "arrendamento" ? " para arrendar" : ""}</small>
        <b>{quem}</b>
        <span>{oQue(c)}</span>
        <span>{c.zona || "Zona por confirmar"}</span>
        <strong>{precoTexto(c)}</strong>
        {c.extras?.length > 0 && <span className="mext">{oferta ? "" : "Obrigatório: "}{c.extras.join(", ")}</span>}
        {c.estrategia && <span className="mext">{c.estrategia}</span>}
        {c.troca && <span className="mtroca">{oferta ? "Também procura casa" : "Também tem casa para vender"}</span>}
        {dono && c.lead_id && onOpenLead && <span className="mabrir">Abrir ficha</span>}
      </span>
    </>
  );
  return dono && c.lead_id && onOpenLead
    ? <button type="button" className={`mlado ${c.lado}`} onClick={() => onOpenLead(c.lead_id)}>{body}</button>
    : <div className={`mlado ${c.lado}`}>{body}</div>;
}

export const Razoes = ({ m }) => (
  <ul className="mraz">{(m.razoes || []).map((r) => <li key={r.ponto} className={r.ok ? "ok" : ""}><i aria-hidden="true">{r.ok ? "✓" : "?"}</i>{r.texto}</li>)}</ul>
);

// Etiqueta "Forte" ou "Provável" das listas.
export const Etiqueta = ({ m }) => <span className={`met ${m.forca === "forte" ? "ok" : m.forca === "provavel" ? "am" : "cinza"}`}>{m.forca === "forte" ? "Forte" : m.forca === "provavel" ? "Provável" : "A explorar"}</span>;
export const Estado = ({ m }) => { const [t, c] = estadoMatch(m); return <span className={`met ${c}`}>{t}</span>; };

// Porque encaixam: um certo por cada ponto que bate, um ponto de interrogação no que falta confirmar.
export const Encaixa = ({ m, colunas }) => (
  <ul className={`menc ${colunas ? "col" : ""}`}>{(m.razoes || []).map((r) => <li key={r.ponto} className={r.ok ? "ok" : ""}><i aria-hidden="true">{r.ok ? <Ic n="certo" s={15} w={2.6} /> : "?"}</i>{r.texto}</li>)}</ul>
);

// Quem tem a casa ou quem procura, com nome. Com ficha é um botão.
export function Quem({ c, onOpenLead, titulo }) {
  const oferta = c.lado === "oferta", abre = c.lead_id && onOpenLead;
  const El = abre ? "button" : "div";
  return (
    <El {...(abre ? { type: "button", onClick: () => onOpenLead(c.lead_id) } : {})} className={`mquem ${c.lado}`}>
      <span className="mqt"><span className="mqr"><Ic n={oferta ? "casa" : "pessoa"} s={20} />{oferta ? "Tem a casa" : "Procura"}</span>{abre && <span className="mqa">Abrir ficha</span>}</span>
      <b>{c.nome || titulo || (oferta ? "Casa de outro consultor" : c.origem === "investidor" ? "Comprador direto" : "Comprador de outro consultor")}</b>
      <span>{tipoDeCasa(c)}, {c.zona || "zona por confirmar"}</span>
      <span>{precoFrase(c)}{c.extras?.length > 0 && ` · ${oferta ? "" : "obrigatório: "}${c.extras.join(", ")}`}</span>
      {c.estrategia && <span>{c.estrategia}</span>}
    </El>
  );
}

// O cartão da rede, com ilustração.
export function CartaoRede({ m, children }) {
  const c = m.meu_lado === "oferta" ? m.procura : m.oferta;
  return (
    <>
      <div className="mart"><Arte c={c} />{children}</div>
      <div className="mcorpo">
        <small>{c.lado === "oferta" ? "Casa fora do mercado" : c.origem === "investidor" ? "Comprador direto, sem outro consultor" : "Comprador de outro cliente OPERA"}</small>
        <h2>{tituloDe(c)}</h2>
        <strong>{precoFrase(c)}</strong>
        {c.extras?.length > 0 && <span>{c.lado === "oferta" ? "Tem " : "Precisa de "}{c.extras.join(", ")}.</span>}
        {c.estrategia && <span>{c.estrategia}</span>}
      </div>
    </>
  );
}
export const MinhaLead = ({ m }) => {
  const c = m.meu_lado === "oferta" ? m.oferta : m.procura;
  return <div className={`mminhac ${c.lado}`}><b>{c.lado === "oferta" ? "A tua casa" : c.origem === "investidor" ? "O teu critério" : "O teu comprador"}{c.nome ? `: ${c.nome}` : ""}</b><span>{tituloDe(c)}, {precoFrase(c).toLowerCase()}</span></div>;
};

// O momento do match: os dois cartões e o contacto do outro lado.
export function EMatch({ m, onFalar, onContinuar }) {
  const t = m.consultor, eu = m.meu_lado === "oferta" ? m.oferta : m.procura, outro = m.meu_lado === "oferta" ? m.procura : m.oferta;
  const nome = primeiroNome(t?.nome);
  useEffect(() => { const k = (e) => e.key === "Escape" && onContinuar(); document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k); }, [onContinuar]);
  const cartao = (c, l) => <div className={`mfoto ${c.lado}`}><div><Arte c={c} /></div><small>{l}</small><b>{tituloDe(c)}</b><span>{precoFrase(c)}</span></div>;
  return (
    <div className="ematch" role="dialog" aria-modal="true" aria-label="É match"><div>
      <div><h2>É match!</h2><p>Tu e {nome} disseram os dois que sim.</p></div>
      <div className="mfotos">{cartao(outro, outro.lado === "oferta" ? `Casa de ${nome}` : `Comprador de ${nome}`)}{cartao(eu, eu.lado === "oferta" ? "A tua casa" : "O teu comprador")}</div>
      <div className="mcont"><span className="mini">{initials(t?.nome)}</span><span><b>{t?.nome}</b><span>{t?.telefone || t?.email}</span></span>
        {t?.telefone && <a href={`tel:${t.telefone}`} aria-label={`Ligar a ${nome}`} onClick={() => matchMarcar(m.id, "contacto").catch(() => {})}><Ic n="telefone" /></a>}</div>
      <div className="mfim"><button type="button" className="mb branco" onClick={onFalar}>Falar com {nome}</button><button type="button" className="mb nada" onClick={onContinuar}>Continuar a ver cartões</button></div>
    </div></div>
  );
}

// Match, verificar, visita e negócio.
export const Fases = ({ m }) => {
  const f = [["Match", true], ["Verificar", Boolean(m.contacto_em)], ["Visita", Boolean(m.visita || m.negocio)], ["Negócio", Boolean(m.negocio)]];
  return <ol className="mfases" aria-label="Fase do negócio">{f.map(([l, on]) => <li key={l} className={on ? "on" : ""}>{l}</li>)}</ol>;
};

// Cartão compacto das listas.
export function MatchCard({ m, onOpen, children }) {
  return (
    <article className="mcard">
      <div className="mtop"><Forca m={m} />
        {m.direto && <span className="mdireto">Comprador direto</span>}
        {!m.visto && m.estado === "sugerido" && <span className="mnovo">Novo</span>}
        {m.por_ler > 0 && <span className="ubadge">{m.por_ler} por ler</span>}
      </div>
      <button type="button" className="mpar" onClick={() => onOpen(m.id)} aria-label="Abrir o match">
        {[m.oferta, m.procura].map((c) => (
          <span key={c.lado} className={`mmini ${c.lado}`}>
            <small>{c.lado === "oferta" ? "Tem" : "Procura"}</small>
            <b>{c.nome || (c.origem === "investidor" ? "Investidor" : "Cliente OPERA")}</b>
            <span>{[c.tipologia, c.zona].filter(Boolean).join(" · ")}</span>
            <strong>{precoTexto(c)}</strong>
          </span>
        ))}
      </button>
      {children}
    </article>
  );
}

// Os primeiros 5 e um botão para abrir os restantes.
export function VerMais({ list, nome = ["match", "matches"], curta, children }) {
  const [todos, setTodos] = useState(false);
  const resto = list.length - 5;
  return (
    <>
      <div className={`mlista ${curta ? "curta" : ""}`}>{(todos ? list : list.slice(0, 5)).map(children)}</div>
      {resto > 0 && <button type="button" className="btn sm mmais" aria-expanded={todos} onClick={() => setTodos(!todos)}>{todos ? "Mostrar só os 5 melhores" : `Ver mais ${resto} ${nome[resto === 1 ? 0 : 1]}`}</button>}
    </>
  );
}

// Uma secção por casa, com os compradores dela.
export function PorCasa({ list, children }) {
  return porCasa(list).map(({ id, casa, matches }) => (
    <section key={id} className="mcasa">
      <div className="mch"><h3>{casa.nome}</h3><span>{[casa.tipologia, casa.zona, precoTexto(casa)].filter(Boolean).join(" · ")}</span><b>{matches.length} {matches.length === 1 ? "comprador" : "compradores"}</b></div>
      <VerMais list={matches} nome={["comprador", "compradores"]}>{children}</VerMais>
    </section>));
}

export function MotivoModal({ onEscolher, onClose }) {
  return (
    <Modal title="Porque não encaixa?" onClose={onClose}>
      <span className="sub" style={{ margin: 0 }}>Um toque chega. Ajuda a mostrar matches melhores.</span>
      <div className="mmot">{MOTIVOS.map((x) => <button key={x} type="button" className="btn" onClick={() => onEscolher(x)}>{x}</button>)}</div>
    </Modal>
  );
}

// Responder com tudo o que pode acontecer: falta o telefone, já foi respondido, limite do dia.
export function useResponder(onFeito) {
  const [run, busy] = useAction();
  const [tel, setTel] = useState(null);
  const [passar, setPassar] = useState(null);
  const responder = useCallback((m, sim, motivo) => run(async () => {
    try {
      const r = await matchResponder(m.id, sim, motivo);
      onFeito(r, sim);
      return r;
    } catch (e) {
      if (/CONTACTO_EM_FALTA/.test(e.message)) { setTel({ m, valor: "" }); return null; }
      throw e;
    }
  }), [run, onFeito]);
  const extra = (
    <>
      {passar && <MotivoModal onClose={() => setPassar(null)} onEscolher={(x) => { const m = passar; setPassar(null); responder(m, false, x); }} />}
      {tel && (
        <Modal title="O teu telemóvel" onClose={() => setTel(null)}>
          <span className="sub" style={{ margin: 0 }}>É o número que o outro lado vê, só depois de os dois dizerem que sim. Fica guardado para os próximos matches.</span>
          <form style={{ display: "flex", flexDirection: "column", gap: 14 }} onSubmit={(e) => {
            e.preventDefault();
            run(async () => { await matchTelefone(tel.valor); const m = tel.m; setTel(null); await responder(m, true); return true; });
          }}>
            <label className="f">Telemóvel<input type="tel" autoComplete="tel" autoFocus required value={tel.valor} onChange={(e) => setTel({ ...tel, valor: e.target.value })} placeholder="912 345 678" /></label>
            <div className="actions"><button type="submit" className="btn primary" disabled={busy}>Guardar e dizer que sim</button></div>
          </form>
        </Modal>
      )}
    </>
  );
  return { responder, passar: setPassar, busy, extra };
}

// Conversa entre os dois consultores. sugestao: outro match para a mesma lead.
export function ConversaMatch({ m, privada, onChanged, sugestao, onSugestao, onOpenLead, inteira }) {
  const [msgs, setMsgs] = useState(null);
  const [texto, setTexto] = useState("");
  const [run, busy] = useAction();
  const box = useRef(null);
  const load = useCallback(() => matchMensagens(m.id).then(setMsgs), [m.id]);
  // Em "Ver como o cliente", a equipa vê o ecrã mas nunca as mensagens.
  useEffect(() => {
    if (privada) return undefined;
    run(load);
    const t = setInterval(() => document.visibilityState === "visible" && load().catch(() => {}), 15000);
    return () => clearInterval(t);
  }, [load, run, privada]);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [msgs, sugestao]);
  const enviar = (e) => {
    e.preventDefault();
    if (!texto.trim()) return;
    run(async () => { await matchEnviar(m.id, texto.trim()); setTexto(""); await load(); onChanged?.(); });
  };
  const eu = m.meu_lado === "oferta" ? m.oferta : m.procura, nome = primeiroNome(m.consultor?.nome);
  return (
    <div className={`mconv ${inteira ? "" : "panel"}`}>
      {!inteira && <h3>Conversa</h3>}
      <div className="mmsgs" ref={box} role="log">
        {inteira && <button type="button" className="mctx" disabled={!eu.lead_id} onClick={() => onOpenLead(eu.lead_id)}>
          <small>Match aceite {quando(m.aceite_em)}{eu.lead_id ? ". Abrir a tua lead" : ""}</small><b>{eu.lado === "oferta" ? tituloDe(eu) : `${eu.nome} ${tituloDe(eu).replace("Procura", "procura")}`}</b><span>{precoFrase(eu)}. {eu.lado === "oferta" ? `O comprador é de ${nome}.` : `A casa é de ${nome}.`}</span></button>}
        {msgs && !msgs.length && <span className="sub">Ainda sem mensagens. Um olá chega para começar.</span>}
        {privada && <span className="sub">As mensagens são privadas: só os dois consultores as veem.</span>}
        {(msgs || []).map((x) => <div key={x.id} className={`mmsg ${x.minha ? "minha" : ""}`}><small><b>{primeiroNome(x.autor)}</b> {fmtWhen(x.criado_em)}</small>{x.texto}</div>)}
        {sugestao && <button type="button" className="mmaisum" onClick={() => onSugestao(sugestao.id)}><span className="mma"><Arte c={sugestao.meu_lado === "oferta" ? sugestao.procura : sugestao.oferta} /></span>
          <span><b>A OPERA encontrou mais um</b><span>{tituloDe(sugestao.meu_lado === "oferta" ? sugestao.procura : sugestao.oferta)}. Encaixa com {eu.nome}.</span><span className="mver2">Ver cartão <Ic n="seta" s={18} /></span></span></button>}
      </div>
      {!privada && (
        <form onSubmit={enviar}>
          <input aria-label="Mensagem" value={texto} maxLength={4000} onChange={(e) => setTexto(e.target.value)} placeholder={nome ? `Escreve a ${nome}` : "Escrever mensagem"} />
          <button type="submit" className="btn primary" aria-label="Enviar" disabled={busy || !texto.trim()}><span className="mtxt">Enviar</span><Ic n="seta" s={20} /></button>
        </form>
      )}
    </div>
  );
}

// O que aconteceu depois do match: contacto, visita e negócio.
function Seguimento({ m, onFeito }) {
  const [run, busy] = useAction();
  const [valor, setValor] = useState(null);
  const marcar = (p, v) => run(() => matchMarcar(m.id, p, v), "Atualizado").then((r) => { if (r) { setValor(null); onFeito(r); } });
  if (m.negocio != null) return <div className={`banner ${m.negocio ? "green" : "blue"}`}>{m.negocio ? `Negócio fechado${m.negocio_valor ? ` por ${euros(m.negocio_valor)}` : ""}. Parabéns!` : "Este match não deu negócio."}</div>;
  return (
    <div className="panel mseg">
      <h3>{m.visita == null ? "Já houve visita?" : "Deu negócio?"}</h3>
      {valor != null ? (
        <form className="row" onSubmit={(e) => { e.preventDefault(); marcar("negocio", valor ? Number(valor) : null); }}>
          <label className="f" style={{ flex: 1 }}>Valor do negócio (opcional)<input type="number" min="1" inputMode="numeric" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="Ex.: 285000" /></label>
          <button type="submit" className="btn green" disabled={busy}>Guardar negócio</button>
          <button type="button" className="btn" onClick={() => setValor(null)}>Cancelar</button>
        </form>
      ) : m.visita == null ? (
        <div className="row">
          <button type="button" className="btn primary" disabled={busy} onClick={() => marcar("visita")}>Sim, houve visita</button>
          <button type="button" className="btn" disabled={busy} onClick={() => marcar("sem_visita")}>Não vai haver</button>
          {!m.contacto_em && <button type="button" className="btn" disabled={busy} onClick={() => marcar("contacto")}>Já falámos</button>}
        </div>
      ) : (
        <div className="row">
          <button type="button" className="btn green" disabled={busy} onClick={() => setValor("")}>Sim, fechámos</button>
          <button type="button" className="btn" disabled={busy} onClick={() => marcar("sem_negocio")}>Não deu</button>
        </div>
      )}
    </div>
  );
}

// Janela do match, aberta das listas, da ficha da lead e das notificações.
// A conversa não vive aqui: onFalar abre-a em Conversas. deAviso: veio de uma notificação ou email, vai direto à conversa.
export function MatchModal({ id, clientId = null, opera, onClose, onOpenLead, onChanged, onFalar, deAviso }) {
  const [m, setM] = useState(null);
  const toast = useToast();
  const fechar = useRef(onClose); fechar.current = onClose;
  useEffect(() => { matchVer(id, clientId).then(setM).catch((e) => { toast(e.message); fechar.current(); }); }, [id, clientId, toast]);
  const feito = useCallback((r, sim) => {
    onChanged?.();
    if (sim === false) { toast("Match passado"); fechar.current(); return; }
    setM(r);
    if (sim) toast(r.estado === "aceite" ? (r.ambito === "base" ? "Match aceite" : "É match!") : "Sim registado. Falta a resposta do outro lado.");
  }, [onChanged, toast]);
  const { responder, passar, busy, extra } = useResponder(feito);
  // A primeira vez que se abre um match da rede já aceite, mostra-se o momento do match.
  const [festa, setFesta] = useState(false);
  const pronto = m?.id, novoMatch = m?.estado === "aceite" && m.ambito === "rede" && !m.contacto_em && !opera && !clientId;
  useEffect(() => {
    if (!novoMatch) return;
    try { if (localStorage.getItem(`opera-ematch-${pronto}`)) return; localStorage.setItem(`opera-ematch-${pronto}`, "1"); } catch { /* sem armazenamento */ }
    setFesta(true);
  }, [novoMatch, pronto]);
  const falar = useRef(onFalar); falar.current = onFalar;
  useEffect(() => {
    if (!deAviso || opera || m?.estado !== "aceite" || m.ambito !== "rede") return;
    let vista = !novoMatch;
    try { vista = vista || Boolean(localStorage.getItem(`opera-ematch-${m.id}`)); } catch { vista = true; }
    if (vista) falar.current?.(m.id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m?.id]);
  if (festa) return <EMatch m={m} onFalar={() => { setFesta(false); onFalar?.(m.id); }} onContinuar={() => fechar.current()} />;
  if (!m) return <Modal title="A carregar…" onClose={onClose}><div className="empty">A carregar…</div></Modal>;
  const aceite = m.estado === "aceite";
  const abrir = (lead) => { onClose(); onOpenLead(lead); };
  const t = m.consultor;
  return (
    <>
      <Modal title={aceite ? "É match" : FORCA[m.forca]} onClose={onClose} wide>
        {m.direto && <div className="banner blue">{m.meu_lado === "oferta" ? "Comprador direto: é um investidor, sem outro consultor do lado da compra." : "Oportunidade fora do mercado, acompanhada por um consultor da OPERA."}</div>}
        {m.ambito === "rede" && !aceite && m.meu_lado ? <div className="mcartao"><CartaoRede m={m} /><MinhaLead m={m} /></div>
          : <div className="mdois"><Quem c={m.oferta} onOpenLead={abrir} /><Quem c={m.procura} onOpenLead={abrir} /></div>}
        <div className="panel"><h3>Porque encaixam</h3><Encaixa m={m} colunas />
          <span className="sub" style={{ margin: 0, fontSize: 12 }}>É uma sugestão. Zona, valor e estado confirmam-se entre consultores.</span></div>
        {aceite && t && (
          <div className="panel mcontacto">
            <div><small>{m.direto ? (m.meu_lado === "oferta" ? "Comprador" : "Consultor da casa") : "Consultor"}</small><b>{t.nome}</b><span>{t.cliente}</span>
              {t.telefone && <a href={`tel:${t.telefone}`} className="mtel">{t.telefone}</a>}{t.email && <span>{t.email}</span>}</div>
            {t.telefone && !opera && <div className="row"><a className="btn primary" href={`tel:${t.telefone}`} onClick={() => matchMarcar(m.id, "contacto").catch(() => {})}>Ligar</a>
              <a className="btn" href={waLink(t.telefone)} target="_blank" rel="noopener noreferrer" onClick={() => matchMarcar(m.id, "contacto").catch(() => {})}>WhatsApp</a></div>}
          </div>
        )}
        {aceite && !opera && <Seguimento m={m} onFeito={(r) => { setM(r); onChanged?.(); }} />}
        {aceite && m.ambito === "rede" && !opera && onFalar && <button type="button" className="btn primary mfalar" onClick={() => onFalar(m.id)}><Ic n="conversa" s={20} />{`Falar com ${primeiroNome(t?.nome)}`}{m.por_ler > 0 && <span className="ubadge">{m.por_ler}</span>}</button>}
        {!opera && m.estado === "sugerido" && (m.eu_disse_sim
          ? <div className="banner blue">Já disseste que sim. O outro lado tem {faltam(m.expira_em)} para responder.
            <button type="button" className="link" style={{ marginLeft: 10 }} disabled={busy} onClick={() => passar(m)}>Retirar o sim</button></div>
          : (
            <div className="actions">
              <button type="button" className="btn" disabled={busy} onClick={() => passar(m)}>Passar</button>
              <button type="button" className="btn primary" disabled={busy} onClick={() => responder(m, true)}>{m.ambito === "base" ? "Aceitar match" : "Interessa"}</button>
            </div>
          ))}
        {["passado", "expirado", "retirado"].includes(m.estado) && <div className="banner orange">{m.estado === "expirado" ? "O prazo para responder acabou." : m.estado === "passado" ? "Este match foi passado." : "Este match deixou de estar disponível."}</div>}
      </Modal>
      {extra}
    </>
  );
}

const vazio = { zonas_texto: "", tipo: "", quartos_min: "", quartos_max: "", preco: "", extras: [], negocio: "venda", titulo: "", ligacao: "", estrategia: "" };
// Formulário dos dados que dão match. lado: oferta ou procura; origem: lead, carteira ou investidor.
export function PerfilForm({ inicial, lado, origem = "lead", onGuardar, onCancelar, busy }) {
  const [f, setF] = useState(() => Object.fromEntries(Object.entries(vazio).map(([k, v]) => [k, inicial?.[k] ?? v])));
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const oferta = lado === "oferta";
  const casa = !f.tipo || ["apartamento", "moradia"].includes(f.tipo);
  const quartos = (k, label) => (
    <label className="f">{label}<select value={f[k] ?? ""} onChange={set(k)}><option value="">Por confirmar</option>{[0, 1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>T{n}</option>)}</select></label>
  );
  return (
    <form className="mform" onSubmit={(e) => {
      e.preventDefault();
      onGuardar({ ...f, quartos_min: casa ? f.quartos_min : "", quartos_max: casa ? (oferta ? f.quartos_min : f.quartos_max) : "" });
    }}>
      {origem !== "lead" && <label className="f">{origem === "investidor" ? "Nome deste critério" : "Referência ou nome do imóvel"}<input value={f.titulo} onChange={set("titulo")} maxLength={160} placeholder={origem === "investidor" ? "Ex.: Apartamentos para arrendar" : "Ex.: REF 1024"} /></label>}
      <label className="f">{oferta ? "Zona do imóvel" : "Zonas que servem"}<input required value={f.zonas_texto} onChange={set("zonas_texto")} maxLength={300} placeholder={oferta ? "Ex.: Ramada, Odivelas" : "Ex.: Ramada, Loures ou Lisboa"} /></label>
      <div className="g2">
        <label className="f">Tipo<select value={f.tipo ?? ""} onChange={set("tipo")}><option value="">Por confirmar</option>{Object.entries(TIPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="f">Negócio<select value={f.negocio} onChange={set("negocio")}><option value="venda">{oferta ? "Venda" : "Compra"}</option><option value="arrendamento">Arrendamento</option></select></label>
        {casa && (oferta ? quartos("quartos_min", "Tipologia") : <>{quartos("quartos_min", "Tipologia mínima")}{quartos("quartos_max", "Tipologia máxima")}</>)}
        <label className="f">{oferta ? "Preço pretendido (€)" : "Valor máximo (€)"}<input type="number" min="1" step="any" inputMode="numeric" value={f.preco ?? ""} onChange={set("preco")} placeholder="Ex.: 300000" /></label>
      </div>
      <fieldset className="mextras"><legend>{oferta ? "O que tem" : "O que é obrigatório"}</legend>
        {[...new Set([...EXTRAS, ...f.extras])].map((x) => {
          const on = f.extras.includes(x);
          return <button key={x} type="button" className={`pill ${on ? "on" : ""}`} aria-pressed={on} onClick={() => setF((s) => ({ ...s, extras: on ? s.extras.filter((y) => y !== x) : [...s.extras, x] }))}>{x}</button>;
        })}
      </fieldset>
      {origem === "investidor" && <label className="f">Estratégia (os consultores veem isto)<input value={f.estrategia} onChange={set("estrategia")} maxLength={200} placeholder="Ex.: Comprar para arrendar, aceita obras" /></label>}
      {origem === "carteira" && <label className="f">Ligação do anúncio (opcional, só vocês a veem)<input type="url" value={f.ligacao} onChange={set("ligacao")} placeholder="https://" /></label>}
      <div className="actions">
        {onCancelar && <button type="button" className="btn" onClick={onCancelar}>Cancelar</button>}
        <button type="submit" className="btn primary" disabled={busy}>Guardar</button>
      </div>
    </form>
  );
}
