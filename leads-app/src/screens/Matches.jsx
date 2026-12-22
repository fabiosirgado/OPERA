import { useCallback, useEffect, useRef, useState } from "react";
import { carteira, carteiraApagar, carteiraGuardar, carteiraImportar, matchLista, matchMarcar, matchVer, perfisLead, redeEntrar, referenciaResponder, referencias } from "../lib/matchesApi.js";
import { faltam, linhasDeImoveis, oQue, porCasa, precoFrase, precoTexto, primeiroNome, quando, tipoDeCasa, tituloDe } from "../lib/matches.js";
import { fmtDate } from "../lib/format.js";
import { enablePush, pushState } from "../lib/push.js";
import { Modal, useAction, useToast } from "../ui/feedback.jsx";
import { Arte, Ic, Moradia } from "../ui/matchArt.jsx";
import { CartaoRede, EMatch, Encaixa, Estado, Etiqueta, Lado, MatchCard, MinhaLead, PerfilForm, PorCasa, Quem, useResponder } from "../ui/matchBits.jsx";
import { useTelemovel } from "../ui/useTelemovel.js";

// Matches do cliente. Consultor: a própria base, a Rede OPERA, os aceites e os imóveis. Investidor: oportunidades, aceites e critérios.
export default function Matches({ ctx, estado, version, onChanged }) {
  const investidor = estado.tipo === "investidor", semMatch = investidor && !estado.acesso;
  const janela = useTelemovel();
  const tele = ctx.telemovel ?? janela;
  const base = useLista("base", version, ctx.verComo, !semMatch);
  const rede = useLista("rede", version, ctx.verComo, estado.rede);
  const espera = useLista("espera", version, ctx.verComo, estado.rede);
  const aceites = useLista("aceites", version, ctx.verComo);
  const n = (l) => (l[0] ? ` (${l[0].length})` : "");
  const casas = base[0] ? porCasa(base[0]).length : 0;
  const nBase = [investidor ? "Nas tuas leads" : "Na tua base", base[0] ? ` (${casas})` : ""], nRede = [investidor ? "Oportunidades" : "OPERA", estado.rede ? n(rede) : ""];
  const principais = semMatch ? [["rede", nRede]] : investidor ? [["rede", nRede], ["base", nBase]] : [["base", nBase], ...(estado.rede || estado.rede_convite ? [["rede", nRede]] : [])];
  const outras = [["aceites", "Matches aceites"], ["carteira", investidor ? "O que procuras" : "Imóveis ativos"], ...(investidor && !semMatch ? [["passadas", "Passadas à OPERA"]] : []), ...(estado.recebe_referencias ? [["referencias", "Referências"]] : [])];
  const nomes = Object.fromEntries([...principais.map(([k, l]) => [k, l[0]]), ...outras]);
  const [escolhida, setTab] = useState(null);
  const tab = escolhida && (nomes[escolhida] || escolhida === "inicio") ? escolhida : tele ? "inicio" : principais[0][0];
  const ver = !tele && tab === "inicio" ? principais[0][0] : tab;
  const ir = (k) => { setTab(k); if (tele) window.scrollTo?.(0, 0); };
  const conta = { aceites: estado.por_ler, referencias: estado.referencias };
  const corpo = (
    <>
      {(ver === "referencias" || ver === "passadas") && <Referencias key={ver} ctx={ctx} passadas={ver === "passadas"} version={version} onChanged={onChanged} />}
      {ver === "base" && <Base ctx={ctx} tele={tele} investidor={investidor} lista={base} onChanged={onChanged} onVoltar={() => ir("inicio")} />}
      {ver === "rede" && semMatch && <Amostra ctx={ctx} estado={estado} onCriterios={() => ir("carteira")} />}
      {ver === "rede" && !semMatch && (estado.rede_convite ? <Regras tele={tele} investidor={investidor} estado={estado} onEntrou={onChanged} onAgoraNao={() => ir(tele ? "inicio" : "base")} />
        : <Rede ctx={ctx} tele={tele} estado={estado} lista={rede} espera={espera[0]} aceites={aceites} onChanged={onChanged} onVerAceites={() => ir("aceites")} />)}
      {ver === "aceites" && <Aceites ctx={ctx} list={aceites[0]} />}
      {ver === "carteira" && <Carteira investidor={investidor} clientId={ctx.verComo} onChanged={onChanged} />}
    </>
  );
  if (tele) {
    return (
      <div className="mm">
        {ver === "inicio" ? <Inicio ctx={ctx} estado={estado} investidor={investidor} semMatch={semMatch} base={base[0]} rede={rede[0]} outras={outras} conta={conta} nomes={nomes} onIr={ir} />
          : ver === "rede" && estado.rede_convite && !semMatch ? corpo
            : <>{ver !== "base" && <header className="mvolta"><button type="button" aria-label="Voltar" onClick={() => ir("inicio")}><Ic n="voltar" /></button><h1>{nomes[ver]}</h1>{ver === "rede" && rede[0]?.length > 0 && <span>1 de {rede[0].length}</span>}</header>}{corpo}</>}
      </div>
    );
  }
  return (
    <div className="mpc">
      <div className="top"><div><h1>Matches</h1>
        <div className="sub">{ver === "rede" ? "Casas e compradores de outros consultores, antes de chegarem ao mercado." : investidor ? "Casas fora do mercado que encaixam no que procuras." : "Vendedores e compradores da tua base que encaixam."}</div></div>
        {principais.length > 1 && <div className="mtoggle" role="group" aria-label="Tipo de match">{principais.map(([k, l]) => <button key={k} type="button" aria-pressed={ver === k} onClick={() => ir(k)}>{l}</button>)}</div>}</div>
      <div className="msec">{outras.map(([k, l]) => <button key={k} type="button" className={ver === k ? "on" : ""} aria-pressed={ver === k} onClick={() => ir(k)}>{l}{conta[k] > 0 && <span className="ubadge">{conta[k]}</span>}</button>)}</div>
      {!ctx.verComo && <LigarAvisos />}
      {corpo}
    </div>
  );
}

// Entrada no telemóvel: quantos há, a rede e a própria base.
function Inicio({ ctx, estado, investidor, semMatch, base, rede, outras, conta, nomes, onIr }) {
  const casas = base ? porCasa(base) : [];
  const novos = estado.novos || 0;
  return (
    <>
      <header className="mola"><span>OPERA Leads</span><h1>Olá, {primeiroNome(ctx.nome)}. {novos ? `Tens ${novos} ${novos === 1 ? "match novo" : "matches novos"}.` : "Estes são os teus matches."}</h1></header>
      {!ctx.verComo && <LigarAvisos />}
      {(estado.rede || estado.rede_convite || semMatch) && (
        <section className="mbrede">
          <div className="mbt"><h2>{nomes.rede}</h2><span>{semMatch ? "" : estado.rede_convite ? "Tens convite" : rede ? (rede.length ? `${rede.length} ${rede.length === 1 ? "cartão" : "cartões"} hoje` : "Sem cartões novos") : ""}</span></div>
          <div className="mpilha" aria-hidden="true"><i /><i /><div><Arte c={{ lado: "oferta" }} /></div></div>
          <p>{investidor ? "Casas fora do mercado, antes de chegarem aos portais." : "Casas e compradores de outros consultores, antes de chegarem ao mercado."}</p>
          <button type="button" className="mb" onClick={() => onIr("rede")}>{estado.rede_convite ? "Ver como funciona" : semMatch ? "Ver quantas encaixam" : "Ver cartões"}</button>
        </section>)}
      {!semMatch && <section className="mbase">
        <div className="mbt"><h2>{nomes.base}</h2><span>{base ? `${casas.length} ${casas.length === 1 ? "casa" : "casas"}` : ""}</span></div>
        {casas.slice(0, 4).map((c) => <LinhaCasa key={c.id} casa={c} onClick={() => onIr("base")} />)}
        {base && !casas.length && <p className="sub">Ainda não há matches. Aparecem assim que uma lead tiver casa e outra procurar na mesma zona.</p>}
        {casas.length > 4 && <button type="button" className="mtodas" onClick={() => onIr("base")}>Ver as {casas.length} casas</button>}
      </section>}
      <nav className="mlinks" aria-label="Mais matches">{outras.map(([k, l]) => <button key={k} type="button" onClick={() => onIr(k)}>{l}{conta[k] > 0 && <span className="ubadge">{conta[k]}</span>}<Ic n="abrir" s={18} /></button>)}</nav>
    </>
  );
}

// "T3 em Miraflores · Edite vende, 6 compradores"
function LinhaCasa({ casa: { casa, matches }, onClick, on }) {
  const quem = casa.lead_id ? `${primeiroNome(casa.nome)} ${casa.negocio === "arrendamento" ? "arrenda" : "vende"}` : casa.nome;
  return (
    <button type="button" className={`mlinha ${on ? "on" : ""}`} aria-pressed={on} onClick={onClick}>
      <span className={`mli ${casa.tipo === "moradia" ? "v" : ""}`}><Ic n="casa" /></span>
      <span className="mlx"><b>{tituloDe(casa)}</b><span>{quem}, {matches.length === 1 ? `${primeiroNome(matches[0].procura.nome)} procura` : `${matches.length} compradores`}</span></span>
      <Etiqueta m={matches[0]} />
    </button>
  );
}

// Quem ainda não tem as notificações ligadas neste dispositivo é convidado a ligá-las aqui, onde fazem falta.
function LigarAvisos() {
  const [mostrar, setMostrar] = useState(false);
  const [run, busy] = useAction();
  useEffect(() => { pushState().then((s) => setMostrar(s === "desligadas")).catch(() => {}); }, []);
  if (!mostrar) return null;
  return (
    <div className="banner blue mph"><span>Queres saber na hora quando houver um match? Liga as notificações neste dispositivo.</span>
      <button type="button" className="btn sm primary" disabled={busy} onClick={() => run(enablePush).then((r) => r === "ativas" && setMostrar(false))}>Ligar notificações</button></div>
  );
}

function useLista(vista, version, client = null, ligada = true) {
  const [list, setList] = useState(null);
  const [run] = useAction();
  const load = useCallback(() => (ligada ? matchLista(vista, client) : Promise.resolve([])).then(setList), [vista, client, ligada]);
  useEffect(() => { run(load); }, [load, run, version]);
  return [list, setList, load];
}

// Investidor sem o Match (ou com ele acabado): vê o número, não as casas.
function Amostra({ ctx, estado, onCriterios }) {
  const n = estado.amostra || 0;
  return (
    <div className="panel mamostra">
      <b className="mnum">{n}</b>
      <h2>{n === 1 ? "casa fora do mercado encaixa no que procuras" : "casas fora do mercado encaixam no que procuras"}</h2>
      <p>{estado.valido_ate ? "O teu acesso ao Match acabou. " : ""}Com o Match vês cada casa e falas diretamente com o consultor, antes de ela chegar aos portais.</p>
      <div className="row"><button type="button" className="btn primary" onClick={() => ctx.onGo("conversa")}>Falar com a OPERA</button>
        <button type="button" className="btn" onClick={onCriterios}>Mudar o que procuras</button></div>
    </div>
  );
}

// Consultor: proprietários que um investidor não vai comprar. Investidor: os que já passou.
function Referencias({ ctx, passadas, version, onChanged }) {
  const [d, setD] = useState(null);
  const [aceitar, setAceitar] = useState(null);
  const [run, busy] = useAction();
  const load = useCallback(() => referencias(ctx.verComo).then(setD), [ctx.verComo]);
  useEffect(() => { run(load); }, [load, run, version]);
  if (!d) return <div className="empty">A carregar…</div>;
  const responder = (r, sim) => run(() => referenciaResponder(r.id, sim), sim ? "A lead já está na tua base" : "Referência recusada")
    .then(async (x) => { setAceitar(null); await load().catch(() => {}); onChanged(); if (x?.lead_id) ctx.onOpenLead(x.lead_id); });
  if (passadas) return !d.passadas.length
    ? <div className="panel empty">Quando uma casa não te interessar, abre a lead e passa-a à OPERA. Com a autorização do proprietário, um consultor da zona fica com ela.</div>
    : <div className="panel">{d.passadas.map((r) => <button key={r.id} type="button" className="mfalta" onClick={() => ctx.onOpenLead(r.lead_id)}><span><b>{r.nome}</b><small>{oQue(r.cartao)} · {r.cartao.zona}</small></span><span className="mperg">{r.estado === "aceite" ? `Ficou com ${r.consultor}` : "À espera de um consultor"}</span></button>)}</div>;
  return (
    <>
      <div className="mlista">{d.disponiveis.map((r) => (
        <article key={r.id} className="mcard"><div className="mtop"><span className="mforca provavel">Proprietário referenciado</span></div>
          <Lado c={r.cartao} titulo="Quer vender" />
          <span className="sub" style={{ margin: 0, fontSize: 13 }}>Passado por um investidor, com autorização do proprietário. O primeiro a aceitar fica com ele.</span>
          <div className="actions"><button type="button" className="btn sm" disabled={busy} onClick={() => responder(r, false)}>Recusar</button>
            <button type="button" className="btn sm primary" disabled={busy} onClick={() => setAceitar(r)}>Aceitar referência</button></div></article>))}</div>
      {!d.disponiveis.length && <div className="panel empty">Não há referências na tua zona. Avisamos-te quando houver.</div>}
      {d.recebidas.length > 0 && <div className="panel"><h3>Já recebidas · {d.recebidas.length}</h3>{d.recebidas.map((r) => (
        <button key={r.id} type="button" className="mfalta" disabled={!r.lead_id} onClick={() => ctx.onOpenLead(r.lead_id)}><span><b>{r.nome || "Lead apagada"}</b><small>Passada por {r.investidor || "um investidor"}</small></span><span>{fmtDate(r.aceite_em)}</span></button>))}</div>}
      {aceitar && <Modal title="Aceitar esta referência?" onClose={() => setAceitar(null)}>
        <span>A lead entra na tua base com o nome e o contacto do proprietário.</span>
        <div className="actions"><button type="button" className="btn" onClick={() => setAceitar(null)}>Voltar</button><button type="button" className="btn primary" disabled={busy} onClick={() => responder(aceitar, true)}>Aceitar referência</button></div></Modal>}
    </>
  );
}

// Conta como visto quando o match aparece aberto. Na vista da equipa não conta.
function useVisto(m, client) {
  const id = m && !m.visto ? m.id : null;
  useEffect(() => { if (id && !client) matchVer(id).catch(() => {}); }, [id, client]);
}

// A própria base: as casas de um lado, o match aberto do outro. No telemóvel, uma coisa de cada vez.
function Base({ ctx, tele, investidor, lista: [list, setList], onChanged, onVoltar }) {
  const [sel, setSel] = useState({ casa: null, id: null });
  const [run] = useAction();
  const toast = useToast();
  const topo = useRef(null);
  const feito = useCallback((r, sim) => { setList((l) => l.filter((x) => x.id !== r.id)); toast(sim ? "Registado. Fica em Matches aceites." : "Não volta a aparecer"); }, [setList, toast]);
  const { responder, passar, busy, extra } = useResponder(feito);
  const casas = list ? porCasa(list) : [];
  const casa = casas.find((c) => c.id === sel.casa) ?? (tele ? null : casas[0]);
  const m = casa && (casa.matches.find((x) => x.id === sel.id) ?? casa.matches[0]);
  useVisto(m, ctx.verComo);
  const abrir = (c, id = null) => { setSel({ casa: c, id }); if (tele) window.scrollTo?.(0, 0); else if (id) topo.current?.scrollIntoView({ block: "nearest" }); };
  // Falar com os dois ou marcar visita é aceitar o match: fica registado de uma vez.
  const tratar = (passo) => responder(m, true).then((r) => (r?.id ? run(() => matchMarcar(r.id, passo)) : null)).then((r) => { if (r) onChanged(); });
  if (!list) return <div className="empty">A carregar…</div>;
  const volta = (t, f) => tele && <header className="mvolta"><button type="button" aria-label="Voltar" onClick={f}><Ic n="voltar" /></button><h1>{t}</h1></header>;
  if (!list.length) return <>{volta(investidor ? "Nas tuas leads" : "Na tua base", onVoltar)}<div className="panel empty">{investidor ? "Nenhuma das tuas leads encaixa ainda no que procuras. Aparecem aqui assim que a OPERA qualificar um proprietário na zona certa." : "Ainda não há matches na tua base. Aparecem assim que uma lead tiver casa e outra procurar na mesma zona."}</div></>;
  const linhas = <div className="mcasas">{casas.map((c) => <LinhaCasa key={c.id} casa={c} on={c.id === casa?.id} onClick={() => abrir(c.id)} />)}</div>;
  if (tele && !m) return <>{volta(investidor ? "Nas tuas leads" : "Na tua base", onVoltar)}{linhas}{extra}</>;
  const liga = (c, cls) => c.telefone && <a className={`mb ${cls}`} href={`tel:${c.telefone}`}>Ligar a {primeiroNome(c.nome)}</a>;
  const detalhe = (
    <section className="mdet" ref={topo}>
      <div className="mdt"><h2>{tituloDe(m.oferta)}</h2><span>Encontrado {quando(m.criado_em)}</span></div>
      <div className="mpares"><Quem c={m.oferta} onOpenLead={ctx.onOpenLead} /><Quem c={m.procura} onOpenLead={ctx.onOpenLead} /></div>
      <div className="mporque"><h3>Porque encaixam</h3><Encaixa m={m} colunas={!tele} /></div>
      {m.oferta.troca && <Tambem key={m.oferta.lead_id} c={m.oferta} casas={casas} onAbrir={abrir} />}
      {tele && (m.oferta.telefone || m.procura.telefone) && <div className="mliga">{liga(m.oferta, "")}{liga(m.procura, "claro")}</div>}
      <div className="macoes">
        <button type="button" className="btn primary" disabled={busy} onClick={() => tratar("marcada")}>Marquei visita</button>
        <button type="button" className="btn" disabled={busy} onClick={() => tratar("contacto")}>Já falei com os dois</button>
        <button type="button" className="btn" disabled={busy} onClick={() => passar(m)}>Não encaixa</button>
      </div>
      {casa.matches.length > 1 && <Compradores key={casa.id} matches={casa.matches} atual={m.id} onEscolher={(id) => abrir(casa.id, id)} />}
    </section>
  );
  return <>{volta(investidor ? "Match nas tuas leads" : "Match na tua base", () => abrir(null))}{tele ? detalhe : <div className="mduas">{linhas}{detalhe}</div>}{extra}</>;
}

// Todos os compradores da casa: os 5 melhores e um botão para os restantes.
function Compradores({ matches, atual, onEscolher }) {
  const [todos, setTodos] = useState(false);
  const resto = matches.length - 5;
  return (
    <div className="mcomps"><h3>Compradores para esta casa · {matches.length}</h3>
      {(todos ? matches : matches.slice(0, 5)).map((x) => (
        <button key={x.id} type="button" className={`mlinha ${x.id === atual ? "on" : ""}`} aria-pressed={x.id === atual} onClick={() => onEscolher(x.id)}>
          <span className="mli p"><Ic n="pessoa" /></span><span className="mlx"><b>{x.procura.nome}</b><span>{tipoDeCasa(x.procura)}, {precoFrase(x.procura).toLowerCase()}</span></span><Etiqueta m={x} /></button>))}
      {resto > 0 && <button type="button" className="mtodas" aria-expanded={todos} onClick={() => setTodos(!todos)}>{todos ? "Mostrar só os 5 melhores" : `Ver mais ${resto} ${resto === 1 ? "comprador" : "compradores"}`}</button>}</div>
  );
}

// Quem vende e também quer comprar: o que procura e as casas da mesma base que lhe servem.
function Tambem({ c, casas, onAbrir }) {
  const [p, setP] = useState(null);
  useEffect(() => { perfisLead(c.lead_id).then((r) => setP(r?.procura || null)).catch(() => {}); }, [c.lead_id]);
  const servem = casas.flatMap((x) => x.matches.filter((m) => m.procura.lead_id === c.lead_id).map((m) => [x.id, m.id]));
  return (
    <div className="mtamb"><b>{primeiroNome(c.nome)} também quer comprar</b>
      <span>{p ? `${tituloDe({ ...p, lado: "procura" })}, ${precoFrase({ ...p, lado: "procura" }).toLowerCase()}. ` : ""}{servem.length ? `Há ${servem.length} ${servem.length === 1 ? "casa" : "casas"} na tua base que ${servem.length === 1 ? "encaixa" : "encaixam"}.` : "Ainda não há uma casa na tua base que encaixe."}</span>
      {servem.length > 0 && <button type="button" className="link" onClick={() => onAbrir(...servem[0])}>Ver {servem.length === 1 ? "a casa" : "a melhor"}</button>}</div>
  );
}

// Fortes e prováveis, juntos por casa. O mesmo para o cliente e para a equipa OPERA.
export function ListaBase({ list, children }) {
  const [filtro, setFiltro] = useState(null);
  const fortes = list.filter((m) => m.forca === "forte"), outros = list.filter((m) => m.forca !== "forte");
  const ver = (filtro ?? (fortes.length ? "forte" : "provavel")) === "forte" ? fortes : outros;
  return (
    <>
      <div className="pills">{[["forte", "Fortes", fortes], ["provavel", "Prováveis", outros]].map(([k, l, x]) =>
        <button key={k} type="button" className={`pill ${ver === x ? "on" : ""}`} aria-pressed={ver === x} onClick={() => setFiltro(k)}>{l} · {x.length}</button>)}</div>
      {!ver.length && <div className="panel empty">Nada por responder aqui.</div>}
      <PorCasa key={ver === fortes ? "f" : "p"} list={ver}>{children}</PorCasa>
    </>
  );
}

// As regras, só na primeira vez. Aceita o administrador da conta e fica registado quem e quando.
const REGRAS = [["Antes do match, ninguém vê nomes", "Só aparecem a zona, a tipologia e o valor aproximado."], ["Só há match com dois sins", "Vês logo o nome e o contacto do outro lado. A OPERA regista o match."]];
function Regras({ tele, investidor, estado, onEntrou, onAgoraNao }) {
  const [run, busy] = useAction();
  const regras = [...REGRAS, investidor ? ["Falas com o consultor da casa", "Cada casa é acompanhada pelo consultor que a angariou."] : ["Comissão partilhada 50/50", "Fica aceite antes de começar qualquer conversa."], [`Resposta em ${estado.horas} horas`, "Depois disso, o cartão deixa de estar disponível."]];
  return (
    <section className={`mregras ${tele ? "" : "larga"}`} aria-label="Matches entre clientes OPERA">
      <div className="mrarte"><Moradia /></div>
      <div className="mrtxt"><div><h2>Entra nos matches da OPERA</h2><p>{investidor ? "Casas fora do mercado, com consultores da OPERA." : "Negócios fora do mercado, entre consultores da OPERA."}</p></div>
        <ol>{regras.map(([a, b], i) => <li key={a}><i>{i + 1}</i><span><b>{a}</b><span>{b}</span></span></li>)}</ol>
        {!estado.pode_aceitar_regras && <p>Quem aceita é o administrador da tua conta.</p>}
        <div className="mrbt"><button type="button" className="mb" disabled={busy || !estado.pode_aceitar_regras} onClick={() => run(redeEntrar, "Já estás dentro").then((r) => { if (r) onEntrou(); })}>Aceitar e entrar</button>
          <button type="button" className="mb contorno" onClick={onAgoraNao}>Agora não</button></div></div>
    </section>
  );
}

// Um cartão de cada vez: arrastar para o lado, ou os botões.
function Rede({ ctx, tele, estado, lista: [list, setList, reload], espera, aceites: [aceites, setAceites], onChanged, onVerAceites }) {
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
  const m = estado.rede ? list?.[0] : null;
  useVisto(m, ctx.verComo);
  if (!estado.rede) return <div className="panel empty">Os matches com outros clientes OPERA ainda não estão ligados para ti. Quando estiverem, aparecem aqui casas e compradores de outros clientes da OPERA, sem nomes nem contactos até os dois lados dizerem que sim.</div>;
  if (!list) return <div className="empty">A carregar…</div>;
  const largar = () => {
    if (start.current == null) return;
    start.current = null;
    if (m && dx > 110) responder(m, true).then((r) => { if (!r || r === true) setDx(0); }); else { if (m && dx < -110) passar(m); setDx(0); }
  };
  const minha = m && (m.meu_lado === "oferta" ? m.oferta : m.procura);
  const op = (v) => Math.max(0, Math.min(1, v / 90));
  const cartao = m ? (
    <>
      <div className="mdk"><span className="mfundo" aria-hidden="true" />
        <article className="mcartao arr" style={{ transform: `translateX(${dx}px) rotate(${dx / 40}deg)`, transition: start.current == null ? "transform .2s" : "none" }}
          onPointerDown={(e) => { if (!busy && !e.target.closest("button,a")) { start.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); } }}
          onPointerMove={(e) => start.current != null && setDx(e.clientX - start.current)} onPointerUp={largar} onPointerCancel={() => { start.current = null; setDx(0); }}>
          <CartaoRede m={m}><span className="mselo sim" style={{ opacity: op(dx) }}>Interessa</span><span className="mselo nao" style={{ opacity: op(-dx) }}>Passo</span></CartaoRede>
          {m.expira_em && <div className="mjasim">O outro lado já disse que sim. Faltam {faltam(m.expira_em)}.</div>}
          {tele && <><MinhaLead m={m} /><Encaixa m={m} /></>}
          <span className="mcad"><Ic n="cadeado" s={16} />Nome e contacto só depois do match</span>
        </article></div>
      <div className="mbot"><button type="button" className="mb claro" disabled={busy} onClick={() => passar(m)}><Ic n="x" />Passo</button>
        <button type="button" className="mb" disabled={busy} onClick={() => responder(m, true)}><Ic n="coracao" />Interessa</button></div>
    </>
  ) : <div className="panel empty">{estado.respondidos_hoje >= estado.limite ? "Já viste os cartões de hoje. Amanhã há mais." : "Não há cartões novos. Avisamos-te quando houver."}</div>;
  const aEsperar = espera?.length > 0 && <div className="panel"><h3>À espera do outro lado · {espera.length}</h3>{espera.map((x) => { const o = x.meu_lado === "oferta" ? x.procura : x.oferta; return (
    <button key={x.id} type="button" className="mlinha" onClick={() => ctx.onOpenMatch(x.id)}><span className="mlx"><b>{tituloDe(o)}</b><span>Faltam {faltam(x.expira_em)}</span></span><Ic n="abrir" s={18} /></button>); })}</div>;
  const fim = match && <EMatch m={match} onContinuar={() => setMatch(null)} onFalar={() => { const id = match.id; setMatch(null); ctx.onFalar ? ctx.onFalar(id) : ctx.onOpenMatch(id); }} />;
  if (tele) return <div className="mdeck">{cartao}{aEsperar}{fim}{extra}</div>;
  return (
    <div className="mtres">
      <div>{m && <><h2>{minha.origem === "investidor" ? "O teu critério" : "A tua lead"}</h2><Quem c={minha} onOpenLead={ctx.onOpenLead} /><div className="panel"><h3>Porque encaixam</h3><Encaixa m={m} /></div></>}</div>
      <div className="mdeck"><div className="mdeckt"><h2>Na OPERA</h2>{list.length > 0 && <span>1 de {list.length}</span>}</div>{cartao}</div>
      <div><h2>Os teus matches</h2><TeusMatches ctx={ctx} list={aceites?.filter((x) => x.ambito === "rede")} setList={setAceites} onVerTodos={onVerAceites} />{aEsperar}</div>
      {fim}{extra}
    </div>
  );
}

function TeusMatches({ ctx, list, setList, onVerTodos }) {
  const [depois, setDepois] = useState([]);
  const [run, busy] = useAction();
  if (!list) return null;
  if (!list.length) return <div className="panel empty">Os matches aceites ficam aqui.</div>;
  const porSaber = list.find((x) => x.visita == null && x.negocio == null && Date.now() - new Date(x.aceite_em) > 2 * 864e5 && !depois.includes(x.id));
  return (
    <>
      <div className="panel mteus">{list.slice(0, 4).map((x) => <button key={x.id} type="button" className="mlinha" onClick={() => (ctx.onFalar ? ctx.onFalar(x.id) : ctx.onOpenMatch(x.id))}><span className="mlx"><b>{x.consultor?.nome}</b><span>{tituloDe(x.oferta)}, {quando(x.aceite_em)}</span></span><Estado m={x} /></button>)}
        {list.length > 4 && <button type="button" className="mtodas" onClick={onVerTodos}>Ver todos</button>}</div>
      {porSaber && <div className="panel"><h3>Já houve visita?</h3><p>{tituloDe(porSaber.oferta)}, com {porSaber.consultor?.nome}.</p>
        <div className="mbot"><button type="button" className="btn" disabled={busy} onClick={() => run(() => matchMarcar(porSaber.id, "visita"), "Registado. Obrigado.").then((r) => { if (r?.id) setList((l) => l.map((y) => (y.id === r.id ? r : y))); })}>Sim</button>
          <button type="button" className="btn" onClick={() => setDepois([...depois, porSaber.id])}>Ainda não</button></div></div>}
    </>
  );
}

function Aceites({ ctx, list }) {
  if (!list) return <div className="empty">A carregar…</div>;
  if (!list.length) return <div className="panel empty">Os matches aceites ficam aqui, com o contacto e a conversa.</div>;
  return <ListaAceites list={list} onOpen={(id) => { const m = list.find((x) => x.id === id); if (m?.ambito === "rede" && ctx.onFalar) ctx.onFalar(id); else ctx.onOpenMatch(id); }} />;
}

export function ListaAceites({ list, onOpen }) {
  return <div className="mlista">{list.map((m) => (
    <MatchCard key={m.id} m={m} onOpen={onOpen}>
      {m.consultor && <div className="mminha"><small>{m.direto && m.meu_lado === "oferta" ? "Comprador" : "Consultor"}</small><b>{m.consultor.nome}</b><span>{[m.consultor.cliente, m.consultor.telefone].filter(Boolean).join(" · ")}</span></div>}
      <div><Estado m={m} /></div>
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
