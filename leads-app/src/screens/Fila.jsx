import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { callLead, fila, filaBdCandidatas, filaClienteAtiva, filaClientes, filaEscolher, filaEtapas, filaResultado, getLead, internalClientIds, pausaAbrir, powerAbrir, powerSinal, powerFechar, powerChamada, pausaFechar, ultimaChamada, updateLead } from "../lib/leadsApi.js";
import { meetingIso } from "../lib/setting.js";
import { dueFrom, fmtDate, localInput } from "../lib/format.js";
import { Modal, useAction } from "../ui/feedback.jsx";
import { ClientTag, Icon } from "../ui/bits.jsx";
import LeadModal from "./LeadModal.jsx";
import { MeetingWhatsApp } from "./SettingLeadPanels.jsx";

// "Fila": uma lead de cada vez, pela ordem certa, de todos os clientes do gestor (pedido do Fábio, 2026-11-19).
// A ordem vem da base de dados (leads_fila): leads novas, hora marcada, follow ups por cliente e BD por cliente.
// O resultado da chamada faz o resto sozinho (leads_fila_resultado): tarefa seguinte, etapa e regra das 2 tentativas.

// Ordem dos grupos na fila (pedido do Fábio, 2026-11-30): lead nova (1), reativada pelo WhatsApp (3), hora marcada (2),
// lembrar reunião (6), follow up (4) e BD (5). Os números dos grupos ficam iguais; muda só a prioridade.
const prio = (g) => (g === 3 ? 2 : g === 2 ? 3 : g === 6 ? 3.5 : g);
const urgente = (g) => g >= 1 && g <= 3; // hora marcada, lead nova e reativada pelo WhatsApp
const GRUPO_COR = { 1: "#15803D", 2: "#0B1B3A", 3: "#1D4ED8", 4: "#78350F", 5: "#334155", 6: "#6D28D9" };
const GRUPO_FUNDO = { 1: "#DCFCE7", 2: "#E2E8F0", 3: "#DCE8FF", 4: "#FEF3C7", 5: "#EEF2F7", 6: "#EDE9FE" };

const at = (h, m = 0, dias = 0) => { const d = new Date(); d.setDate(d.getDate() + dias); d.setHours(h, m, 0, 0); return d.getTime(); };
const allDay = (dias) => { const d = new Date(); d.setDate(d.getDate() + dias); return dueFrom(localInput(d).slice(0, 10), ""); };

function opcoesMaisTarde() {
  const now = Date.now();
  const o = [["Daqui a 1 h", now + 3600e3], ["Daqui a 3 h", now + 3 * 3600e3]];
  if (at(18) - now > 3600e3) o.push(["Hoje às 18:00", at(18)]);
  o.push(["Amanhã às 10:00", at(10, 0, 1)], ["Amanhã às 18:00", at(18, 0, 1)]);
  return o;
}
const OPCOES_FU = () => [["Amanhã", allDay(1)], ["Daqui a 3 dias", allDay(3)], ["Daqui a 1 semana", allDay(7)]];

export default function Fila({ ctx }) {
  const { version } = ctx;
  const [internos, setInternos] = useState([]);
  useEffect(() => { internalClientIds().then(setInternos).catch(() => setInternos([])); }, []);
  const clients = ctx.clients.filter((c) => !internos.includes(c.id));
  const [rows, setRows] = useState(null);
  const [mode, setMode] = useState(null);
  const [others, setOthers] = useState(0);
  const [curId, setCurId] = useState(null);
  const [history, setHistory] = useState([]);
  const [skipped, setSkipped] = useState(() => new Map());
  const [pick, setPick] = useState(null);
  const [msg, setMsg] = useState(null);
  const [run, busy] = useAction();
  const topRef = useRef(null);

  const [resumo, setResumo] = useState(null);
  const [etapas, setEtapas] = useState(null);
  const [feitas, setFeitas] = useState([]);
  const [escolher, setEscolher] = useState(false);
  // Cada carregamento tem um número: uma resposta antiga (de outro cliente ou da fila anterior) nunca substitui a mais recente.
  const reqRef = useRef(0);
  const ultimoLoad = useRef(0);
  const loadTimer = useRef(null);
  const load = useCallback(async () => {
    const req = ++reqRef.current;
    ultimoLoad.current = Date.now();
    const r = await fila(mode);
    if (req !== reqRef.current) return;
    setRows(r);
  }, [mode]);
  // Leads novas e horas marcadas de outros clientes (o aviso laranja com um cliente escolhido): só com um cliente
  // escolhido, e no máximo a cada minuto, porque pede a fila inteira.
  const loadOutros = useCallback(() => {
    if (!mode) { setOthers(0); return; }
    fila(null).then((all) => setOthers(all.filter((x) => x.grupo_ordem <= 3 && x.client_id !== mode).length)).catch(() => {});
  }, [mode]);
  const loadPaineis = useCallback(() => {
    filaClientes().then(setResumo).catch(() => setResumo([]));
    filaEtapas().then(setEtapas).catch(() => setEtapas([]));
  }, []);
  useEffect(() => { loadOutros(); }, [loadOutros]);
  useEffect(() => { loadPaineis(); }, [loadPaineis]);
  // Tempo real: quando alguém mexe numa lead, a fila volta a ser pedida, mas no máximo uma vez a cada 5 segundos
  // (com várias pessoas a trabalhar, cada mudança fazia toda a gente pedir a fila outra vez, e a fila é pesada).
  // Ao trocar de cliente (load muda) pede logo; nas mudanças em tempo real espera pelos 5 segundos.
  const loadVisto = useRef(null);
  useEffect(() => {
    const correr = () => {
      loadTimer.current = null;
      load().catch((e) => setMsg({ erro: true, texto: e.message }));
    };
    const trocou = loadVisto.current !== load;
    loadVisto.current = load;
    const espera = ultimoLoad.current + 5000 - Date.now();
    if (trocou || espera <= 0) { clearTimeout(loadTimer.current); correr(); }
    else if (!loadTimer.current) loadTimer.current = setTimeout(correr, espera);
  }, [load, version]);
  useEffect(() => () => clearTimeout(loadTimer.current), []);
  // Rede de segurança do tempo real e horas marcadas a chegar: a cada minuto (com a janela à vista) volta a pedir a fila,
  // os painéis e o aviso dos outros clientes; e logo que se volta à janela.
  useEffect(() => {
    const tudo = () => { load().catch(() => {}); loadPaineis(); loadOutros(); };
    const t = setInterval(() => { if (document.visibilityState === "visible") tudo(); }, 60000);
    const onVisible = () => { if (document.visibilityState === "visible") tudo(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVisible); };
  }, [load, loadPaineis, loadOutros]);

  // Trocar entre a fila automática e um cliente: a fila antiga sai logo, para a próxima lead vir da fila nova.
  const trocar = (m) => {
    vistas.current = null; setChegou(null);
    setMode(m); setRows(null); setCurId(null); setHistory([]); setSkipped(new Map()); setPick(null); setMsg(null);
  };
  const toggleAtiva = (c) => run(() => filaClienteAtiva(c.client_id, !c.ativa),
    c.ativa ? `${c.name} saiu da fila automática` : `${c.name} voltou à fila automática`).then((ok) => { if (ok) { loadPaineis(); load(); } });

  // As que foram passadas com "Seguinte" vão para o fim do seu grupo, por ordem de quando foram passadas.
  const queue = useMemo(() => {
    if (!rows) return [];
    return rows.map((r, i) => ({ ...r, i })).sort((a, b) =>
      prio(a.grupo_ordem) - prio(b.grupo_ordem) || (skipped.get(a.lead_id) ?? 0) - (skipped.get(b.lead_id) ?? 0) || a.i - b.i);
  }, [rows, skipped]);

  useEffect(() => {
    if (!curId && queue.length) setCurId(queue[0].lead_id);
  }, [curId, queue]);

  // Lead nova a entrar, ou chamada/follow up a chegar à hora marcada: vai para o topo da fila e o ecrã salta logo para
  // ela (lead nova primeiro, depois reativada pelo WhatsApp, depois hora marcada). Não salta se já se estiver a ligar ou
  // a escolher um resultado: aí aparece um aviso. Só interrompe a lead aberta uma chegada de um grupo com mais prioridade.
  const [ligouId, setLigouId] = useState(null);
  const [chegou, setChegou] = useState(null);
  const vistas = useRef(null);
  useEffect(() => {
    if (!rows) return;
    const topo = rows.filter((r) => urgente(r.grupo_ordem));
    const chave = (r) => `${r.lead_id}:${r.grupo_ordem}`;
    if (vistas.current === null) { vistas.current = new Set(topo.map(chave)); return; }
    const chegadas = topo.filter((r) => !vistas.current.has(chave(r)));
    topo.forEach((r) => vistas.current.add(chave(r)));
    if (chegou && !rows.some((r) => r.lead_id === chegou.lead_id)) setChegou(null);
    if (!chegadas.length || !curId) return;
    const atual = rows.find((r) => r.lead_id === curId);
    const pa = atual ? prio(atual.grupo_ordem) : 99;
    if (!chegadas.some((r) => prio(r.grupo_ordem) < pa)) return;
    // rows vem pela ordem da fila: a primeira urgente é a que deve ser feita já.
    const n = topo.find((r) => r.lead_id !== curId && prio(r.grupo_ordem) < pa);
    if (!n) return;
    if (atual && ligouId !== curId && !pick) {
      setHistory((h) => [...h, curId]);
      setCurId(n.lead_id); setChegou(null);
      setMsg({ texto: n.grupo_ordem === 2
        ? `Chegou a hora marcada de ${n.name} (${n.client_name}): passou para a frente da fila.`
        : n.grupo_ordem === 3
        ? `${n.name} (${n.client_name}) respondeu no WhatsApp: passou para a frente da fila.`
        : `Entrou uma lead nova (${chegadas[0].name}, ${chegadas[0].client_name}). As leads novas passam à frente: começa por ${n.name}, a que espera há mais tempo.` });
      goTop();
    } else setChegou(n);
  }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const passarPara = () => {
    if (!chegou) return;
    if (curId) setHistory((h) => [...h, curId]);
    setCurId(chegou.lead_id); setChegou(null); setPick(null); setMsg(null); goTop();
  };

  const cur = queue.find((q) => q.lead_id === curId) || null;
  const pos = cur ? queue.indexOf(cur) + 1 : 0;
  const goTop = () => topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

  const seguinte = () => {
    if (!curId) return;
    const sk = new Map(skipped); sk.set(curId, Date.now());
    setSkipped(sk);
    setHistory((h) => [...h, curId]);
    const nextQ = queue.filter((q) => q.lead_id !== curId);
    setCurId(nextQ.length ? nextQ.find((q) => !sk.has(q.lead_id))?.lead_id ?? nextQ[0].lead_id : null);
    setPick(null); setMsg(null); goTop();
  };
  const voltar = () => {
    if (!history.length) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    const sk = new Map(skipped); sk.delete(prev); setSkipped(sk);
    setCurId(prev); setPick(null);
    setMsg({ texto: "Voltaste à lead anterior. Se lhe deste um resultado, corrige-o na ficha (etapa ou tarefas)." });
    goTop();
  };
  const ligar = () => (cur ? (pausaId.current && retomar(), setLigouId(cur.lead_id), run(() => callLead({ id: cur.lead_id, phone: cur.phone }),
    (via) => (via === "cloudtalk" ? `A CloudTalk vai ligar-te primeiro e depois a ${cur.name}` : `A ligar a ${cur.name}`))
    .then((ok) => { if (ok) ctx.onChanged(); return ok; })) : Promise.resolve(false));

  // Antes de desqualificar grava o motivo (obrigatório em todos os clientes); no setting, antes de agendar grava os dados da reunião.
  const curSetting = !!cur && ctx.setting.isSetting(cur.client_id);
  const [reuniao, setReuniao] = useState({ date: "", time: "", with: "", link: "" });
  const [outroMotivo, setOutroMotivo] = useState(null);
  // Chamada a relembrar a reunião. Fica fixo enquanto a lead estiver aberta, mesmo que ela saia da fila entretanto
  // (por exemplo, ao remarcar na ficha): os botões normais mexiam na etapa.
  const lembrarRef = useRef(null);
  if (cur) lembrarRef.current = cur.grupo_ordem === 6 ? cur.lead_id : null;
  const lembrar = !!curId && lembrarRef.current === curId;
  const resultado = (tipo, quando, nota, antes) => {
    const id = curId;
    return run(async () => {
      if (antes) await updateLead(id, antes);
      const r = await filaResultado(id, tipo, quando, nota);
      const lead = queue.find((q) => q.lead_id === id);
      setFeitas((f) => [{ id, name: lead?.name ?? "Lead", client: lead?.client_name, color: lead?.client_color, tipo, at: Date.now() }, ...f]);
      setHistory((h) => [...h, id]);
      setRows(null);
      setPick(null);
      setReuniao({ date: "", time: "", with: "", link: "" }); setOutroMotivo(null);
      const reuniaoMarcada = tipo === "qualificada" && antes?.meeting_at;
      setMsg({ texto: reuniaoMarcada ? "Reunião agendada. O cliente vai ser avisado." : r?.mensagem || "Registado." });
      if (reuniaoMarcada) getLead(id).then((l) => l && setMsg((m) => (m?.texto?.startsWith("Reunião agendada") ? { ...m, reuniao: l } : m))).catch(() => {});
      setCurId(null);
      await load();
      loadPaineis();
      ctx.onChanged();
      goTop();
    });
  };

  // Modo Power (pedido do Fábio, 2026-12-08): a Fila liga sozinha. Antes de cada chamada há 3 segundos para pausar.
  // Quando a chamada acaba, a CloudTalk regista-a (webhook): se não foi atendida, o "Não atendeu" fica registado sozinho
  // e a cadência de sempre agenda a próxima tentativa; se foi atendida, o gestor escolhe o resultado e a próxima chamada
  // começa 3 segundos depois. "Número errado" desqualifica logo com o motivo "Contacto errado".
  // Fica ligado ou desligado em cada computador (guardado no navegador); por defeito está desligado.
  const [power, setPowerState] = useState(() => { try { return localStorage.getItem("opera_fila_power") === "1"; } catch { return false; } });
  const setPower = (v) => { setPowerState(v); try { localStorage.setItem("opera_fila_power", v ? "1" : "0"); } catch { /* sem armazenamento */ } };
  // Utilização do Power: uma sessão desde que se liga até se desligar ou sair da Fila, com um sinal por minuto (se a
  // janela fechar, a sessão acaba no último sinal). Uma falha neste registo nunca impede de trabalhar.
  const sessao = useRef(Promise.resolve(null));
  const motivoFim = useRef("saiu_da_fila");
  const comSessao = (f) => { sessao.current = sessao.current.then(async (id) => { try { return (await f(id)) ?? id; } catch { return id; } }); };
  useEffect(() => {
    if (!power) return undefined;
    motivoFim.current = "saiu_da_fila";
    comSessao(() => powerAbrir());
    const t = setInterval(() => comSessao((id) => (id ? powerSinal(id) : powerAbrir())), 60e3);
    return () => {
      clearInterval(t);
      const motivo = motivoFim.current;
      comSessao((id) => id && powerFechar(id, motivo));
      sessao.current = sessao.current.then(() => null);
    };
  }, [power]);
  const powerFalhou = () => comSessao((id) => id && powerSinal(id, true));
  const [pausa, setPausa] = useState(false);
  const [contagem, setContagem] = useState(null);
  const [aguarda, setAguarda] = useState(null); // { leadId, prevId, desde }: à espera do registo da chamada
  const [atendida, setAtendida] = useState(null);
  const [visivel, setVisivel] = useState(() => document.visibilityState === "visible");
  useEffect(() => {
    const f = () => setVisivel(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);
  const pararPower = (texto) => { setPausa(true); setContagem(null); if (texto) setMsg({ texto }); };
  // Pausa pedida pelo gestor: escolhe o motivo e fica registada (início e fim) para se medir o tempo fora de chamada.
  const MOTIVOS_PAUSA = ["Almoço", "Pausa pessoal", "Mensagens e WhatsApp", "Falar com cliente", "Reunião interna", "Formação", "Outro"];
  const [escolherPausa, setEscolherPausa] = useState(false);
  const pausaId = useRef(null);
  const pausar = async (motivo) => {
    setEscolherPausa(false); pararPower();
    try { pausaId.current = await pausaAbrir(motivo); } catch { pausaId.current = null; }
    setMsg({ texto: `Em pausa: ${motivo}. Carrega em Retomar quando voltares.` });
  };
  const retomar = async () => {
    const id = pausaId.current; pausaId.current = null;
    if (id) { try { await pausaFechar(id); } catch { /* fica aberta; não bloqueia o trabalho */ } }
    setPausa(false); setMsg(null);
  };

  const ligarPower = async () => {
    if (!cur) return;
    const leadId = cur.lead_id;
    let prevId = null;
    try { prevId = (await ultimaChamada(leadId))?.id ?? null; } catch { /* segue sem referência */ }
    setAguarda({ leadId, prevId, desde: Date.now() });
    const ok = await ligar();
    if (ok) comSessao((id) => id && powerChamada(id, leadId));
    else powerFalhou();
    if (!ok) { setAguarda(null); pararPower("A chamada não arrancou: o Power ficou em pausa. Liga à mão ou retoma o Power."); }
  };

  // Contagem de 3 segundos antes de ligar à lead que está aberta (só com a janela à vista e sem nada a meio).
  const podeLigar = power && !pausa && !escolherPausa && !!cur?.phone && !busy && !aguarda && !pick && outroMotivo === null
    && ligouId !== cur?.lead_id && atendida !== cur?.lead_id;
  useEffect(() => {
    if (!podeLigar || !visivel) { setContagem(null); return undefined; }
    setContagem(3);
    const t = setInterval(() => setContagem((n) => (n == null ? null : n - 1)), 1000);
    return () => clearInterval(t);
  }, [podeLigar, curId, visivel]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (contagem === 0 && podeLigar) { setContagem(null); ligarPower(); }
  }, [contagem]); // eslint-disable-line react-hooks/exhaustive-deps

  // À espera do fim da chamada: pergunta a cada 3 segundos. Uma conversa pode ser longa, por isso só ao fim de 1 hora sem
  // registo é que o Power pára; até lá o gestor pode sempre escolher o resultado à mão (e o Power segue para a próxima).
  useEffect(() => {
    if (!aguarda) return undefined;
    let vivo = true;
    const ver = async () => {
      if (!vivo) return;
      if (curId !== aguarda.leadId) { setAguarda(null); return; }
      if (Date.now() - aguarda.desde > 60 * 60e3) {
        powerFalhou(); setAguarda(null); pararPower("Não chegou o registo da chamada da CloudTalk: escolhe o resultado à mão. O Power ficou em pausa.");
        return;
      }
      let c = null;
      try { c = await ultimaChamada(aguarda.leadId); } catch { return; }
      if (!vivo || !c || c.id === aguarda.prevId) return;
      setAguarda(null);
      if (c.meta?.answered) {
        setAtendida(aguarda.leadId);
        setMsg({ texto: "Chamada atendida: escolhe o resultado. A próxima chamada começa 3 segundos depois." });
      } else if (!pick) {
        resultado("nao_atendeu");
      }
    };
    const t = setInterval(ver, 3000);
    return () => { vivo = false; clearInterval(t); };
  }, [aguarda, curId, pick]); // eslint-disable-line react-hooks/exhaustive-deps
  // A CloudTalk só avisa quando a chamada acaba: se ela nunca arrancar, não há aviso. Ao fim de 30 segundos aparece um
  // botão para passar à lead seguinte, sem contar como tentativa. Quem está em conversa não precisa de carregar em nada.
  const [demora, setDemora] = useState(false);
  useEffect(() => {
    setDemora(false);
    if (!aguarda) return undefined;
    const t = setTimeout(() => setDemora(true), 30e3);
    return () => clearTimeout(t);
  }, [aguarda]);
  const naoArrancou = () => { powerFalhou(); setAguarda(null); seguinte(); };
  useEffect(() => { if (atendida && atendida !== curId) setAtendida(null); }, [curId, atendida]);

  const numeroErrado = () => { setAguarda(null); resultado("desqualificada", null, "Desqualificada: Contacto errado (número errado ou não atribuído)", { desq_reason: "Contacto errado" }); };

  const waiting = queue.filter((q) => q.grupo_ordem <= 3).length;
  const grupoLabel = (q) => (q.grupo_ordem === 4 || q.grupo_ordem === 5 ? `${q.grupo} · ${q.client_name}` : q.grupo);
  // "A seguir" por blocos (grupo e, nos follow ups e BD, cliente), pela ordem da fila: cada bloco mostra as primeiras
  // e o número das restantes, para se ver a fila toda de relance (BD incluída). Um bloco pode abrir-se por inteiro.
  const [abertos, setAbertos] = useState(() => new Set());
  const blocos = useMemo(() => {
    const b = [];
    queue.filter((q) => q.lead_id !== curId).forEach((q) => {
      const label = grupoLabel(q);
      const ultimo = b[b.length - 1];
      if (ultimo && ultimo.label === label) ultimo.leads.push(q);
      else b.push({ label, g: q.grupo_ordem, leads: [q] });
    });
    return b;
  }, [queue, curId]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div className="top" ref={topRef}>
        <div><h1>Fila</h1><div className="sub">As leads dos teus clientes, uma de cada vez, pela ordem certa</div></div>
      </div>

      <div className="stats" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
        {(() => {
          // Contactadas hoje: leads com chamada registada hoje (a mesma conta das leads do dia), contra a meta do dia.
          const cs = (resumo ?? []).filter((c) => (mode ? c.client_id === mode : c.ativa));
          const feitas = cs.reduce((n, c) => n + c.hoje, 0);
          const meta = cs.reduce((n, c) => n + c.leads_dia, 0);
          return (
            <div className="stat"><span>Contactadas hoje</span><b>{resumo ? feitas : "…"}</b>
              <small>{resumo ? `de ${meta} · ${meta ? Math.round((feitas / meta) * 100) : 0}% das leads do dia` : "a contar…"}</small></div>
          );
        })()}
        <div className="stat"><span>Na fila</span><b>{rows ? queue.length : "…"}</b><small>{mode ? `só ${clients.find((c) => c.id === mode)?.name ?? ""}` : "todos os teus clientes"}</small></div>
        <div className={`stat ${waiting ? "warn" : ""}`}><span>Leads novas e com hora marcada</span><b>{waiting}</b><small>passam à frente de tudo</small></div>
        <div className="stat"><span>Follow ups</span><b>{queue.filter((q) => q.grupo_ordem === 4).length}</b><small>de hoje ou atrasados</small></div>
        <div className="stat"><span>Reuniões por relembrar</span><b>{queue.filter((q) => q.grupo_ordem === 6).length}</b><small>com chamada marcada para hoje</small></div>
        <div className="stat"><span>BD para hoje</span><b>{queue.filter((q) => q.grupo_ordem === 5).length}</b><small>até às leads do dia de cada cliente</small></div>
      </div>

      <div className="pills" role="group" aria-label="Trabalhar">
        <button type="button" className={`pill ${!mode ? "on" : ""}`} onClick={() => trocar(null)}>Fila automática</button>
        {clients.map((c) => (
          <button key={c.id} type="button" className={`pill ${mode === c.id ? "on" : ""}`} onClick={() => trocar(c.id)}>
            <span className="dot" style={{ width: 8, height: 8, flex: "0 0 8px", background: c.color }}></span>{c.name}</button>
        ))}
      </div>

      <div className="row" style={{ alignItems: "center" }}>
        <button type="button" className={`btn sm ${power ? "dark" : ""}`} onClick={() => { motivoFim.current = "desligou"; setPower(!power); setEscolherPausa(false); retomar(); }}>
          Power {power ? "ligado" : "desligado"}</button>
        {pausa
          ? <button type="button" className="btn sm primary" onClick={retomar}>{power ? "Retomar Power" : "Retomar"}</button>
          : <button type="button" className="btn sm" onClick={() => setEscolherPausa(true)}>Pausar</button>}
        {escolherPausa && (
          <span className="chips">
            {MOTIVOS_PAUSA.map((m) => <button key={m} type="button" className="chip" onClick={() => pausar(m)}>{m}</button>)}
            <button type="button" className="link" onClick={() => setEscolherPausa(false)}>Cancelar</button>
          </span>)}
        <span style={{ fontSize: 12, color: "var(--mute)" }}>
          {pausa ? "Em pausa: carrega em Retomar quando voltares (ligar a uma lead também retoma)."
            : power ? "A fila liga sozinha: não atendidas ficam registadas e seguem; nas atendidas escolhes o resultado e a próxima começa 3 segundos depois."
            : "Liga o Power para a fila ligar sozinha, uma lead de cada vez. Sempre que parares, carrega em Pausar e escolhe o motivo."}</span>
      </div>

      {mode && (
        <div className="row" style={{ alignItems: "center" }}>
          <button type="button" className="btn sm" onClick={() => setEscolher(true)}>Escolher leads de BD</button>
          <span style={{ fontSize: 12, color: "var(--mute)" }}>
            Escolhe as leads de BD de {clients.find((c) => c.id === mode)?.name ?? "este cliente"} que queres na fila: passam à frente da BD automática, dentro das leads do dia.
          </span>
        </div>
      )}
      {escolher && mode && (
        <EscolherBD client={clients.find((c) => c.id === mode)} label={ctx.setting.label} onClose={() => setEscolher(false)}
          onSaved={() => { setEscolher(false); load().catch(() => {}); ctx.onChanged(); }} />
      )}

      {mode && others > 0 && (
        <div className="banner orange" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
          <span style={{ flex: 1, minWidth: 220 }}><b>{others} leads novas ou com hora marcada de outros clientes à espera.</b> O Time to Lead está a contar.</span>
          <button type="button" className="btn dark sm" onClick={() => trocar(null)}>Voltar à fila automática</button>
        </div>
      )}

      {msg && <div className={`banner ${msg.erro ? "orange" : "blue"}`}>{msg.texto}{msg.reuniao && <MeetingWhatsApp lead={msg.reuniao} />}</div>}
      {chegou && chegou.lead_id !== curId && (
        <div className="banner green" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
          <span style={{ flex: 1, minWidth: 220 }}>{chegou.grupo_ordem === 2
            ? <><b>Chegou a hora marcada de {chegou.name}</b> ({chegou.client_name}). {chegou.motivo}.</>
            : chegou.grupo_ordem === 3
            ? <><b>{chegou.name} respondeu no WhatsApp</b> ({chegou.client_name}). {chegou.motivo}.</>
            : <><b>Há leads novas à espera.</b> A que espera há mais tempo é {chegou.name} ({chegou.client_name}). O Time to Lead está a contar.</>}</span>
          <button type="button" className="btn dark sm" onClick={passarPara}>Passar para ela</button>
          <button type="button" className="link" onClick={() => setChegou(null)}>Depois</button>
        </div>
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 18, alignItems: "flex-start" }}>
          <div style={{ flex: "999 1 640px", minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
            {!rows && <div className="empty">A carregar a fila…</div>}
            {rows && !curId && <div className="panel"><b>A fila está vazia.</b><div className="sub">Não há leads para trabalhar agora. Volta a ver mais tarde ou escolhe um cliente em Trabalhar.</div></div>}
            {curId && (<>

            <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 12, position: "sticky", top: 0, zIndex: 4 }}>
              {cur && (
                <div className="tags">
                  <span className="tag" style={{ background: GRUPO_FUNDO[cur.grupo_ordem], color: GRUPO_COR[cur.grupo_ordem] }}>{cur.grupo}</span>
                  <ClientTag name={cur.client_name} color={cur.client_color} />
                  <span style={{ fontSize: 12, color: "var(--mute)" }}>{cur.motivo}</span>
                  <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--mute2)" }}>Posição {pos} de {queue.length}</span>
                </div>
              )}
              {power && !pausa && cur && !cur.phone && !aguarda && (
                <div className="banner orange" style={{ margin: 0 }}>Esta lead não tem telefone: o Power não consegue ligar. Carrega em Seguinte ou trata-a à mão.</div>
              )}
              {power && (contagem != null || aguarda) && (
                <div className="banner blue" style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", margin: 0 }}>
                  <span style={{ flex: 1, minWidth: 200 }}>{aguarda
                    ? <><b>Em chamada com {cur?.name}.</b> Quando desligar, o resultado fica registado sozinho se não atender. Se já desligaste e isto não avança, escolhe o resultado à mão.{demora && " Se o telefone não chegou a tocar, passa à próxima: não conta como tentativa."}</>
                    : <><b>A ligar a {cur?.name} em {contagem}…</b></>}</span>
                  {aguarda && demora && <button type="button" className="btn sm" onClick={naoArrancou}>A chamada não arrancou</button>}
                  {!aguarda && <button type="button" className="btn sm" onClick={() => setEscolherPausa(true)}>Pausar</button>}
                  {!aguarda && <button type="button" className="btn sm dark" onClick={() => { setContagem(null); ligarPower(); }}>Ligar já</button>}
                </div>
              )}
              <div className="row">
                <button type="button" className="btn" disabled={busy || !history.length} onClick={voltar}>Voltar atrás</button>
                <button type="button" className="btn primary" style={{ flex: 1, minWidth: 180, justifyContent: "center" }}
                  disabled={busy || !cur?.phone} onClick={ligar}><Icon.phone />Ligar{cur ? ` a ${cur.name.split(" ")[0]}` : ""}</button>
                <button type="button" className="btn dark" disabled={busy} onClick={seguinte}>Seguinte</button>
              </div>
              {!pick && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <span style={{ fontSize: 12, color: "var(--mute)", fontWeight: 600 }}>Resultado da chamada · o resto é automático</span>
                  <div className="row">
                    {lembrar && <button type="button" className="btn sm green" disabled={busy} onClick={() => resultado("relembrada")}>Relembrada</button>}
                    {atendida !== curId && <button type="button" className="btn sm" disabled={busy} onClick={() => resultado("nao_atendeu")}>Não atendeu</button>}
                    <button type="button" className="btn sm" disabled={busy} onClick={() => setPick("tarde")}>Ligar mais tarde</button>
                    {!lembrar && <button type="button" className="btn sm" disabled={busy} onClick={() => setPick("fu")}>Follow up</button>}
                    {lembrar ? null : curSetting
                      ? <button type="button" className="btn sm green" disabled={busy} onClick={() => setPick("reuniao")}>Agendar reunião</button>
                      : <button type="button" className="btn sm green" disabled={busy} onClick={() => resultado("qualificada")}>Qualificada</button>}
                    <button type="button" className="btn sm" disabled={busy} style={{ color: "#B91C1C" }} onClick={() => setPick("desq")}>Desqualificar</button>
                    <button type="button" className="btn sm" disabled={busy} style={{ color: "#B91C1C" }} onClick={numeroErrado}
                      title="Número errado ou não atribuído: desqualifica já, com o motivo Contacto errado">Número errado</button>
                  </div>
                </div>
              )}
              {pick && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{pick === "tarde" ? "Quando voltar a ligar?" : pick === "fu" ? "Próximo contacto" : pick === "reuniao" ? "Dados da reunião" : "Motivo"}</span>
                  {pick === "reuniao" && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end" }}>
                      <label className="f">Dia<input type="date" value={reuniao.date} onChange={(e) => setReuniao({ ...reuniao, date: e.target.value })} /></label>
                      <label className="f">Hora<input type="time" value={reuniao.time} onChange={(e) => setReuniao({ ...reuniao, time: e.target.value })} /></label>
                      <label className="f" style={{ flex: "1 1 160px" }}>Quem faz a reunião<input value={reuniao.with} placeholder="Ex.: Tomás" onChange={(e) => setReuniao({ ...reuniao, with: e.target.value })} /></label>
                      <label className="f" style={{ flex: "2 1 240px" }}>Ligação (opcional)<input value={reuniao.link} placeholder="https://…" onChange={(e) => setReuniao({ ...reuniao, link: e.target.value })} /></label>
                      <button type="button" className="btn sm green" disabled={busy || !reuniao.date || !reuniao.time || !reuniao.with.trim()}
                        onClick={() => resultado("qualificada", null, null, { meeting_at: meetingIso(reuniao.date, reuniao.time), meeting_with: reuniao.with.trim(), meeting_link: reuniao.link.trim() || null })}>Agendar e avisar cliente</button>
                    </div>
                  )}
                  <div className="chips">
                    {pick === "tarde" && opcoesMaisTarde().map(([l, t]) => (
                      <button key={l} type="button" className="chip" disabled={busy} onClick={() => resultado("mais_tarde", t)}>{l}</button>))}
                    {pick === "fu" && OPCOES_FU().map(([l, t]) => (
                      <button key={l} type="button" className="chip" disabled={busy} onClick={() => resultado("follow_up", t)}>{l}</button>))}
                    {pick === "desq" && ctx.setting.desqReasons(cur.client_id).map((m) => (
                      <button key={m} type="button" className="chip" disabled={busy}
                        onClick={() => (m === "Outro" ? setOutroMotivo("") : resultado("desqualificada", null, `Desqualificada: ${m}`, { desq_reason: m }))}>{m}</button>))}
                    {pick === "desq" && outroMotivo !== null && (
                      <span style={{ display: "inline-flex", gap: 6 }}>
                        <input value={outroMotivo} onChange={(e) => setOutroMotivo(e.target.value)} placeholder="Qual o motivo?" autoFocus style={{ minHeight: 36 }} />
                        <button type="button" className="btn sm" disabled={busy || !outroMotivo.trim()}
                          onClick={() => resultado("desqualificada", null, `Desqualificada: Outro: ${outroMotivo.trim()}`, { desq_reason: `Outro: ${outroMotivo.trim()}` })}>Desqualificar</button>
                      </span>)}
                    
                    <button type="button" className="link" onClick={() => setPick(null)}>Voltar aos resultados</button>
                  </div>
                </div>
              )}
              <span style={{ fontSize: 12, color: "var(--mute2)" }}>
                {lembrar ? "Relembrada: a tarefa fica feita. Não atendeu: volta daqui a 3 h ou na manhã seguinte, até 3 vezes, e a reunião continua marcada. Para mudar o dia ou a hora, usa Reunião na ficha, aqui em baixo." : <>
                Não atendeu à 1.ª: fica marcada a 2.ª tentativa daqui a 3 h. À 2.ª seguida: sai da fila e fica à espera da mensagem de WhatsApp. Volta quando lhe marcares uma chamada ou follow up.</>}
              </span>
            </div>

            <LeadModal key={curId} id={curId} ctx={ctx} inline onClose={seguinte} />
            </>)}
          </div>

          <div style={{ flex: "1 1 280px", minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="panel" style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h3>A seguir</h3><span className="sub" style={{ margin: 0, fontSize: 12 }}>{queue.length} na fila</span>
              </div>
              {blocos.length === 0 && <div className="sub" style={{ fontSize: 13 }}>Nada mais por agora.</div>}
              {blocos.map((bl) => {
                const max = urgente(bl.g) ? 5 : 3;
                const aberto = abertos.has(bl.label);
                const ver = aberto ? bl.leads : bl.leads.slice(0, max);
                const resto = bl.leads.length - ver.length;
                return (
                  <div key={bl.label}>
                    <div style={{ margin: "12px 0 2px", display: "flex", justifyContent: "space-between", gap: 8, fontSize: 11, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: GRUPO_COR[bl.g] }}>
                      <span>{bl.label}</span><span>{bl.leads.length}</span>
                    </div>
                    {ver.map((q) => (
                      <div key={q.lead_id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: "1px solid #EEF2F7" }}>
                        <span className="dot" style={{ background: q.client_color }}></span>
                        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
                          <span style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{q.name}</span>
                          <span style={{ fontSize: 12, color: "var(--mute)" }}>{q.grupo_ordem >= 4 ? q.motivo : q.client_name}</span>
                        </div>
                        {skipped.has(q.lead_id) && <span className="src">passada</span>}
                      </div>
                    ))}
                    {(resto > 0 || aberto) && bl.leads.length > max && (
                      <button type="button" className="link" style={{ fontSize: 12 }}
                        onClick={() => setAbertos((a) => { const n = new Set(a); if (n.has(bl.label)) n.delete(bl.label); else n.add(bl.label); return n; })}>
                        {aberto ? "Mostrar menos" : `+ ${resto} ${resto === 1 ? "lead" : "leads"}`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <details className="panel">
              <summary style={{ cursor: "pointer", fontWeight: 600, minHeight: 28 }}>Regras da fila</summary>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10, fontSize: 13, color: "#334155", lineHeight: 1.5 }}>
                <span>1. Leads novas, pela ordem de chegada: a que espera há mais tempo primeiro. Passam sempre à frente de tudo. Quando entra uma lead nova e estás noutra lead, a fila passa logo para as leads novas (se já estiveres a ligar, aparece um aviso).</span>
                <span>2. Reativadas pelo WhatsApp (responderam à mensagem): vêm logo a seguir às leads novas, primeiro as que disseram que sim.</span>
                <span>3. Chamadas e follow ups com hora marcada, quando chega a hora (até 3 horas depois): vêm a seguir às reativadas. O ecrã salta para eles quando chega a hora, se não houver leads novas nem reativadas à espera (se já estiveres a ligar, aparece um aviso).</span>
                <span>4. Reuniões por relembrar, da mais próxima para a mais distante: as leads com reunião agendada só aparecem quando têm uma chamada ou follow up marcado, no dia e hora dessa tarefa.</span>
                <span>5. Follow ups de hoje ou atrasados, agrupados por cliente. Fazem-se antes de qualquer BD.</span>
                <span>6. BD cliente a cliente, por rondas de 25 (as leads do dia): começa pelo cliente com menos contactos hoje e fica nele um bloco de 5 leads seguidas antes de voltar a escolher. Quem chega às 25 sai da BD até todos os clientes (com BD por trabalhar) chegarem às 25; aí abre a ronda seguinte, até às 50. Os follow ups seguem a mesma ordem de clientes.</span>
                <span>7. Seguinte passa à próxima sem registar resultado: a lead vai para o fim do seu grupo.</span>
                <span>8. Uma lead com tarefa marcada para mais tarde sai da fila e volta à hora certa.</span>
                <span>9. Não atendeu 2 vezes seguidas: sai da fila à espera do WhatsApp. Volta à fila se alguém lhe marcar uma chamada ou follow up.</span>
                <span>10. Leads de BD escolhidas à mão (com um cliente selecionado, "Escolher leads de BD") passam à frente da BD automática desse cliente, mesmo com 2 ou mais tentativas, dentro das leads do dia (25): as que não couberem entram nos dias seguintes. Saem da escolha quando lhes dás um resultado.</span>
                <span>11. Power (botão por cima da fila): a fila liga sozinha, com 3 segundos para pausar antes de cada chamada. Se não atendem, o "Não atendeu" fica registado sozinho e segue a próxima. Se atendem, escolhes o resultado e a próxima começa 3 segundos depois. Número errado ou não atribuído: botão "Número errado", desqualifica com o motivo Contacto errado.</span>
              </div>
            </details>
            <PainelClientes resumo={resumo} busy={busy} onToggle={toggleAtiva} />
            <PainelEtapas etapas={etapas} />
            <PainelFeitas feitas={feitas} />
          </div>
      </div>
    </>
  );
}

const RESULTADO = { relembrada: "Reunião relembrada", nao_atendeu: "Não atendeu", mais_tarde: "Ligar mais tarde", follow_up: "Follow up", qualificada: "Qualificada", desqualificada: "Desqualificada" };
const hora = (t) => new Date(t).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
const Barra = ({ pct, cor }) => (
  <div style={{ height: 8, borderRadius: 999, background: "#EEF2F7", overflow: "hidden" }}>
    <div style={{ width: `${Math.min(100, Math.max(0, pct))}%`, height: "100%", borderRadius: 999, background: cor }} />
  </div>
);

// Leads trabalhadas hoje e na semana por cliente, contra as leads do dia, e se o cliente entra na fila automática.
function PainelClientes({ resumo, busy, onToggle }) {
  return (
    <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <h3>Clientes na fila e leads do dia</h3>
      {!resumo && <div className="sub" style={{ fontSize: 13 }}>A carregar…</div>}
      {resumo?.map((c) => {
        const completo = c.hoje >= c.leads_dia;
        return (
          <div key={c.client_id} style={{ display: "flex", flexDirection: "column", gap: 6, opacity: c.ativa ? 1 : 0.6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span className="dot" style={{ background: c.color }}></span>
              <b style={{ flex: 1, minWidth: 0, fontSize: 14 }}>{c.name}</b>
              <span style={{ fontSize: 13, color: completo ? "var(--greenText)" : "#334155", whiteSpace: "nowrap" }}>hoje {c.hoje} de {c.leads_dia}{completo ? " · completo" : ""}</span>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer", minHeight: 28 }}>
              <input type="checkbox" checked={c.ativa} disabled={busy} onChange={() => onToggle(c)} />Na fila automática
            </label>
            <Barra pct={(c.hoje / Math.max(1, c.leads_dia)) * 100} cor={c.color} />
            <span style={{ fontSize: 12, color: "var(--mute)" }}>Semana: {c.semana} de {c.leads_dia * c.dias}</span>
          </div>
        );
      })}
      <span style={{ fontSize: 12, color: "var(--mute2)", lineHeight: 1.5 }}>
        Cada cliente tem direito a 25 leads trabalhadas por dia por cada slot contratado. Um cliente fora da fila automática deixa de ter
        follow ups e BD na fila (trabalham-se escolhendo o cliente em cima), mas as leads novas e as chamadas com hora marcada dele entram sempre.
      </span>
    </div>
  );
}

// Quantas leads há em cada etapa, em todos os clientes da fila. Atualiza a cada minuto e a cada resultado.
function PainelEtapas({ etapas }) {
  const max = Math.max(1, ...(etapas ?? []).map((e) => e.n));
  return (
    <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h3>Etapas no Pipeline · em tempo real</h3>
      {!etapas && <div className="sub" style={{ fontSize: 13 }}>A carregar…</div>}
      {etapas?.map((e) => (
        <div key={e.stage_id} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 90px 48px", alignItems: "center", gap: 10, fontSize: 13 }}>
          <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{e.name}</span>
          <Barra pct={(e.n / max) * 100} cor={e.color || "#3B6FE0"} />
          <b style={{ textAlign: "right" }}>{e.n.toLocaleString("pt-PT")}</b>
        </div>
      ))}
    </div>
  );
}

// Resultados registados nesta sessão do ecrã (desde que a Fila foi aberta).
function PainelFeitas({ feitas }) {
  return (
    <div className="panel" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h3>Feitas nesta sessão</h3>{feitas.length > 0 && <span className="sub" style={{ margin: 0, fontSize: 12 }}>{feitas.length}</span>}
      </div>
      {feitas.length === 0 && <div className="sub" style={{ fontSize: 13 }}>Ainda nada.</div>}
      {feitas.map((f) => (
        <div key={`${f.id}-${f.at}`} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0", borderBottom: "1px solid #EEF2F7", fontSize: 13 }}>
          <span className="dot" style={{ background: f.color }}></span>
          <span style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontWeight: 600 }}>{f.name}</span>
          <span style={{ color: "var(--mute)" }}>{RESULTADO[f.tipo]}</span>
          <span style={{ color: "var(--mute2)", fontSize: 12 }}>{hora(f.at)}</span>
        </div>
      ))}
    </div>
  );
}

// Escolher à mão as leads de BD de um cliente que entram na fila (pedido do Fábio, 2026-11-20).
// Vêm todas as leads de BD do cliente (todas as etapas de entrada, sem limite); o filtro por etapa e a pesquisa são feitos aqui.
const MOSTRAR = 400;
const so = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function EscolherBD({ client, onClose, onSaved, label = (n) => n }) {
  const [q, setQ] = useState("");
  const [etapa, setEtapa] = useState(null);
  const [list, setList] = useState(null);
  const [inicial, setInicial] = useState(() => new Set());
  const [sel, setSel] = useState(() => new Set());
  const [mostrar, setMostrar] = useState(MOSTRAR);
  const [run, busy] = useAction();
  useEffect(() => {
    let vivo = true;
    filaBdCandidatas(client.id).then((r) => {
      if (!vivo) return;
      const ja = new Set(r.filter((x) => x.escolhida).map((x) => x.lead_id));
      setList(r); setInicial(ja); setSel(new Set(ja));
    }).catch(() => vivo && setList([]));
    return () => { vivo = false; };
  }, [client.id]);
  useEffect(() => { setMostrar(MOSTRAR); }, [q, etapa]);

  const etapas = useMemo(() => {
    const m = new Map();
    (list ?? []).forEach((l) => m.set(label(l.stage_name, client?.id), (m.get(label(l.stage_name, client?.id)) ?? 0) + 1));
    return [...m.entries()];
  }, [list]);
  const visiveis = useMemo(() => {
    const t = so(q.trim());
    const dig = q.replace(/\D/g, "");
    return (list ?? []).filter((l) => (!etapa || label(l.stage_name, client?.id) === etapa)
      && (!t || so(l.name).includes(t) || (dig && String(l.phone || "").replace(/\D/g, "").includes(dig))));
  }, [list, q, etapa]);
  const todasMarcadas = visiveis.length > 0 && visiveis.every((l) => sel.has(l.lead_id));
  const marcarVisiveis = () => setSel((s0) => {
    const n = new Set(s0);
    visiveis.forEach((l) => (todasMarcadas ? n.delete(l.lead_id) : n.add(l.lead_id)));
    return n;
  });
  const toggle = (id) => setSel((s0) => { const n = new Set(s0); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const add = [...sel].filter((id) => !inicial.has(id));
  const rem = [...inicial].filter((id) => !sel.has(id));
  const guardar = () => run(async () => {
    for (let i = 0; i < add.length; i += 500) await filaEscolher(add.slice(i, i + 500), true);
    for (let i = 0; i < rem.length; i += 500) await filaEscolher(rem.slice(i, i + 500), false);
  }, `${sel.size} ${sel.size === 1 ? "lead escolhida" : "leads escolhidas"} para a fila de ${client.name}`).then((ok) => ok && onSaved());

  return (
    <Modal title={`Leads de BD de ${client.name}`} onClose={onClose} wide>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <span className="sub" style={{ margin: 0, fontSize: 13 }}>
          Marca as que queres na fila. Passam à frente da BD automática deste cliente, dentro das leads do dia (25): as que não couberem hoje entram nos dias seguintes. Saem da escolha quando lhes dás um resultado.
          Aparecem todas as leads de BD sem tarefa marcada, de todas as etapas de entrada.
        </span>
        <div className="chips">
          <button type="button" className={`pill ${!etapa ? "on" : ""}`} onClick={() => setEtapa(null)}>Todas · {(list?.length ?? 0).toLocaleString("pt-PT")}</button>
          {etapas.map(([nome, n]) => (
            <button key={nome} type="button" className={`pill ${etapa === nome ? "on" : ""}`} onClick={() => setEtapa(nome)}>{nome} · {n.toLocaleString("pt-PT")}</button>
          ))}
        </div>
        <div className="row" style={{ alignItems: "center" }}>
          <label className="search" style={{ flex: 1, minWidth: 200 }}>
            <input style={{ width: "100%" }} placeholder="Procurar por nome ou telefone" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          </label>
          <button type="button" className="btn sm" disabled={!visiveis.length} onClick={marcarVisiveis}>
            {todasMarcadas ? "Desmarcar" : "Marcar"} {visiveis.length === list?.length ? "todas" : `as ${visiveis.length.toLocaleString("pt-PT")}`}
          </button>
        </div>
        <div style={{ maxHeight: "50vh", overflowY: "auto", border: "1px solid var(--line)", borderRadius: 10 }}>
          {!list && <div className="sub" style={{ padding: 14, fontSize: 13 }}>A carregar todas as leads de BD…</div>}
          {list && visiveis.length === 0 && <div className="sub" style={{ padding: 14, fontSize: 13 }}>Nenhuma lead de BD{q || etapa ? " com este filtro" : ""}.</div>}
          {visiveis.slice(0, mostrar).map((l) => (
            <label key={l.lead_id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: "1px solid #EEF2F7", cursor: "pointer", background: sel.has(l.lead_id) ? "#F0F6FF" : "#fff" }}>
              <input type="checkbox" checked={sel.has(l.lead_id)} onChange={() => toggle(l.lead_id)} />
              <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
                <span style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{l.name}</span>
                <span style={{ fontSize: 12, color: "var(--mute)" }}>
                  {[l.phone, label(l.stage_name, client?.id), `${l.attempts} ${l.attempts === 1 ? "tentativa" : "tentativas"}`,
                    l.last_contact_at ? `último contacto ${fmtDate(l.last_contact_at)}` : "nunca contactada",
                    l.aguarda_whatsapp ? "à espera do WhatsApp" : null].filter(Boolean).join(" · ")}
                </span>
              </div>
            </label>
          ))}
          {visiveis.length > mostrar && (
            <button type="button" className="link" style={{ padding: "10px 14px" }} onClick={() => setMostrar((m) => m + MOSTRAR)}>
              Mostrar mais ({(visiveis.length - mostrar).toLocaleString("pt-PT")} por mostrar)
            </button>
          )}
        </div>
        <div className="row" style={{ alignItems: "center" }}>
          <span style={{ flex: 1, fontSize: 13 }}><b>{sel.size.toLocaleString("pt-PT")}</b> {sel.size === 1 ? "escolhida" : "escolhidas"}{add.length || rem.length ? ` · ${add.length} a juntar, ${rem.length} a tirar` : ""}</span>
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="button" className="btn primary" disabled={busy || (!add.length && !rem.length)} onClick={guardar}>Guardar</button>
        </div>
      </div>
    </Modal>
  );
}
