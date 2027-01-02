import { useCallback, useEffect, useRef, useState } from "react";
import { HORAS_FORMACAO, TIPOS, contagem, daEmpresa, passosEntrada, pastaDe, resumoPasta } from "../../lib/equipaDocumentos.js";
import { FUNCOES, conta, diaCurto, junta, primeiroNome } from "../../lib/equipaTextos.js";
import { documentoApagar, documentoCarregar, documentoLembrar, documentosGestao, entradaCriar, exameMarcar, fichaGuardar, passoMarcar } from "../../lib/equipaApi.js";
import { inviteUser, operaTeam } from "../../lib/api.js";
import { errorText } from "../../lib/format.js";
import { Modal, useAction } from "../../ui/feedback.jsx";
import { VerDocumento } from "./VerDocumento.jsx";

const CONTRATOS = ["Sem termo", "A termo certo", "Estágio", "Prestação de serviços"];
const dataAno = (s) => `${diaCurto(s)} ${s.slice(0, 4)}`;
const DA_PESSOA = [...TIPOS.filter((t) => !t.empresa), { tipo: "recibo", nome: "Recibo de vencimento" }];
const DA_EMPRESA = [...TIPOS.filter((t) => t.empresa), { tipo: "outro", nome: "Outro documento", empresa: "ler" }];

export default function Documentos({ admin, me, pills }) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState("");
  const [sel, setSel] = useState(null);
  const [janela, setJanela] = useState(null); // { pessoa } ou { empresa, tipo } ou { nova }
  const load = useCallback(() => documentosGestao().then((r) => { setD(r); setErro(""); }, (e) => setErro(errorText(e))), []);
  useEffect(() => { load(); }, [load]);
  const fecha = () => setJanela(null), feito = () => { fecha(); load(); };
  const pasta = (p) => pastaDe({ userId: p.user_id, docs: d.docs, leituras: d.leituras, hoje: d.hoje });
  const ativas = d?.pessoas.filter((p) => p.ativo) || [], sairam = d?.pessoas.filter((p) => !p.ativo) || [];
  const pessoa = d && (d.pessoas.find((p) => p.user_id === sel) || ativas.find((p) => p.funcao !== "admin") || ativas[0]);
  const botao = (p) => {
    const r = p.ativo ? resumoPasta(pasta(p), p.funcao) : { cls: "", texto: p.data_saida ? `Saiu a ${dataAno(p.data_saida)}` : "Saiu" };
    return <button key={p.user_id} type="button" className={`eq-pessoa ${p === pessoa ? "on" : ""}`} aria-pressed={p === pessoa} onClick={() => setSel(p.user_id)}><b>{p.nome}</b><span className={`eq-tag ${r.cls}`}>{r.texto}</span></button>;
  };
  return (
    <>
      <div className="top"><div><h1>Documentos</h1><div className="sub">Uma pasta por pessoa. O Leads diz o que falta, o que está a expirar e o que precisa de assinatura.</div></div>
        {d && <button type="button" className="btn" onClick={() => setJanela({ nova: true })}>Nova pessoa na equipa</button>}</div>
      {pills}
      {erro && <div className="banner orange" role="alert">{erro}</div>}
      {!d && !erro && <div className="sub">A carregar…</div>}
      {d && (
        <div className="eq-docs">
          <div className="eq-lado">
            <section className="panel eq-panel"><h2>Pessoas</h2><div className="eq-pessoas">{ativas.map(botao)}</div>
              {sairam.length > 0 && <><h2 className="eq-sec">Já saíram</h2><div className="eq-pessoas">{sairam.map(botao)}</div></>}</section>
            <section className="panel eq-panel"><h2>Documentos da empresa</h2>
              <div>{DA_EMPRESA.filter((t) => t.tipo !== "outro").map((t) => <DocEmpresa key={t.tipo} t={t} d={d} onCarregar={() => setJanela({ empresa: true, tipo: t.tipo })} />)}
                {daEmpresa(d.docs).filter((x) => x.tipo === "outro").map((x) => <DocEmpresa key={x.id} t={{ tipo: "outro", nome: x.titulo }} doc={x} d={d} />)}</div>
              <button type="button" className="btn sm" onClick={() => setJanela({ empresa: true, tipo: "outro" })}>Carregar outro documento</button>
            </section>
          </div>
          {pessoa && <Pasta key={pessoa.user_id} p={pessoa} pasta={pasta(pessoa)} d={d} podeFicha={admin || pessoa.user_id !== me} onCarregar={(tipo) => setJanela({ pessoa, tipo })} onMudou={load} />}
        </div>
      )}
      {janela?.nova && <NovaPessoa d={d} admin={admin} onClose={feito} onFeito={feito} />}
      {(janela?.pessoa || janela?.empresa) && <Carregar {...janela} onClose={fecha} onFeito={feito} />}
    </>
  );
}

function DocEmpresa({ t, doc, d, onCarregar }) {
  const [run, busy] = useAction();
  const x = doc || daEmpresa(d.docs).find((y) => y.tipo === t.tipo);
  if (!x) return <div className="eq-item"><div className="eq-head"><b>{t.nome}</b></div><p>Ainda não foi carregado.</p><div><button type="button" className="btn sm" onClick={onCarregar}>Carregar</button></div></div>;
  const c = contagem(x, d.pessoas, d.leituras);
  return (
    <div className="eq-item">
      <div className="eq-head"><b>{t.nome}</b></div>
      <p>{x.exige === "assinar" ? "Assinado" : "Lido"} por {c.feitas} de {c.total}.{c.faltam.length > 0 && ` Falta: ${junta(c.faltam.map((p) => primeiroNome(p.nome)))}.`}</p>
      <div className="row" style={{ gap: 12 }}><VerDocumento doc={x} />{c.faltam.length > 0 && <button type="button" className="link" disabled={busy} onClick={() => run(() => documentoLembrar(x.id), (r) => r)}>Lembrar quem falta</button>}{onCarregar && <button type="button" className="link" onClick={onCarregar}>Carregar versão nova</button>}</div>
    </div>
  );
}

function Pasta({ p, pasta, d, podeFicha, onCarregar, onMudou }) {
  const [run, busy] = useAction();
  const [exame, setExame] = useState(null);
  const [editar, setEditar] = useState(false);
  const ano = d.hoje.slice(0, 4), horas = Number(p.formacao?.[ano] || 0);
  const apagar = async (doc) => { if (confirm(`Apagar "${doc.titulo}" da pasta de ${primeiroNome(p.nome)}? O ficheiro não se recupera.`) && await run(() => documentoApagar(doc), "Documento apagado")) onMudou(); };
  const marcar = async (e) => { e.preventDefault(); if (await run(() => exameMarcar(p.user_id, exame), "Exame marcado")) { setExame(null); onMudou(); } };
  const linha = (l) => (
    <tr key={l.tipo + (l.doc?.id || "")}><th scope="row">{l.nome}</th>
      <td><span className={`eq-tag eq-solta ${l.cls}`}>{l.estado}</span></td>
      <td>{l.marcado ? `Exame a ${dataAno(l.marcado)}` : l.doc?.validade ? dataAno(l.doc.validade) : l.tipo === "contrato" && l.doc && p.tipo_contrato === "Sem termo" ? "Sem fim" : l.leitura ? dataAno((l.leitura.assinado_em || l.leitura.lido_em).slice(0, 10)) : ""}</td>
      <td><div className="row" style={{ gap: 12 }}>
        {l.doc && <VerDocumento doc={l.doc} />}
        {l.empresa && l.doc && !l.leitura && p.ativo && p.funcao !== "admin" && podeFicha && <button type="button" className="link" style={{ whiteSpace: "nowrap" }} disabled={busy} onClick={() => run(() => documentoLembrar(l.doc.id, p.user_id), (r) => r)}>{l.doc.exige === "assinar" ? "Pedir assinatura" : "Lembrar"}</button>}
        {!l.empresa && <button type="button" className="link" onClick={() => onCarregar(l.tipo)}>{l.doc ? "Substituir" : "Carregar"}</button>}
        {l.tipo === "aptidao" && !l.doc && <button type="button" className="link" onClick={() => setExame(l.marcado || "")}>{l.marcado ? "Mudar data" : "Marcar exame"}</button>}
        {l.doc && !l.empresa && <button type="button" className="link" disabled={busy} onClick={() => apagar(l.doc)}>Apagar</button>}
      </div></td></tr>
  );
  const passos = passosEntrada({ passos: d.passos.filter((x) => x.user_id === p.user_id), pasta, entrou: p.entrou, equipamento: p.equipamento });
  return (
    <section className="panel eq-panel">
      <div className="eq-head"><h2>{p.nome}, {FUNCOES[p.funcao]}</h2><button type="button" className="btn primary sm" style={{ marginLeft: "auto" }} onClick={() => onCarregar("")}>Carregar documento</button>{podeFicha && <button type="button" className="btn sm" onClick={() => setEditar(true)}>Editar ficha</button>}</div>
      {editar && <EditarFicha p={p} ano={ano} onClose={() => setEditar(false)} onFeito={() => { setEditar(false); onMudou(); }} />}
      <div className="stats eq-stats eq-ficha">
        <div className="stat"><span>Entrada</span><small>{p.data_entrada ? dataAno(p.data_entrada) : "Por registar"}</small></div>
        <div className="stat"><span>Contrato</span><small>{p.tipo_contrato || "Por registar"}</small></div>
        <div className="stat"><span>Fim do período experimental</span><small>{p.fim_experimental ? dataAno(p.fim_experimental) : "Por registar"}</small></div>
        <div className="stat"><span>Formação este ano</span><small>{horas.toLocaleString("pt-PT")} de {HORAS_FORMACAO} horas</small></div>
      </div>
      <div className="eq-tbl"><table>
        <thead><tr><th scope="col">Documento</th><th scope="col">Estado</th><th scope="col">Validade ou data</th><th scope="col">Ação</th></tr></thead>
        <tbody>{pasta.linhas.map(linha)}
          <tr><th scope="row">Recibos de vencimento</th><td><span className="eq-tag eq-solta">{conta(pasta.recibos.length, "recibo", "recibos")}</span></td><td /><td><button type="button" className="link" onClick={() => onCarregar("recibo")}>Carregar</button></td></tr>
          {pasta.recibos.map((r) => <tr key={r.id}><td>{r.titulo}</td><td /><td>{dataAno(r.created_at.slice(0, 10))}</td><td><div className="row" style={{ gap: 12 }}><VerDocumento doc={r} /><button type="button" className="link" disabled={busy} onClick={() => apagar(r)}>Apagar</button></div></td></tr>)}
        </tbody></table></div>
      {exame !== null && <form className="row" style={{ gap: 8 }} onSubmit={marcar}><label className="f">Dia do exame<input type="date" required min={d.hoje} value={exame} onChange={(e) => setExame(e.target.value)} /></label>
        <button type="submit" className="btn sm primary" disabled={busy}>Marcar exame</button><button type="button" className="btn sm" onClick={() => setExame(null)}>Fechar</button></form>}
      {p.ativo && p.funcao !== "admin" && <p>{primeiroNome(p.nome)} só vê a própria pasta. Recebe aviso quando chega um recibo ou há algo para assinar.</p>}
      {passos.length > 0 && <Passos titulo="Entrada na equipa" passos={passos} pode={podeFicha} onMudou={onMudou} />}
    </section>
  );
}

// Lista de passos com barra. Os que o Leads vê sozinho não têm botão.
export function Passos({ titulo, passos, pode, onMudou, numeros }) {
  const [run, busy] = useAction();
  const feitos = passos.filter((x) => x.feito).length;
  const marcar = async (x, v) => { if (await run(() => passoMarcar(x.id, v), v ? "Passo feito" : "Passo por fazer")) onMudou(); };
  return (
    <>
      <div className="eq-head eq-sec">{titulo && <h2 style={{ border: 0, padding: 0 }}>{titulo}</h2>}<span>{feitos} de {passos.length} passos</span></div>
      <div className="eq-barra eq-progresso"><i style={{ width: `${(feitos / passos.length) * 100}%` }} /></div>
      <ul className="eq-passos">{passos.map((x) => (
        <li key={x.id}><label><input type="checkbox" checked={Boolean(x.auto ? x.feito : x.feito_em)} disabled={busy || x.auto || !pode} onChange={(e) => marcar(x, e.target.checked)} />
          <span>{numeros ? `${x.ordem}. ` : ""}{x.passo}{x.auto && <small>O Leads marca sozinho</small>}{x.nota && <small>{x.nota}</small>}</span></label></li>
      ))}</ul>
    </>
  );
}

function Carregar({ pessoa, empresa, tipo: inicial, onClose, onFeito }) {
  const [run, busy] = useAction();
  const tipos = empresa ? DA_EMPRESA : DA_PESSOA;
  const [v, setV] = useState({ tipo: inicial || "", titulo: "", validade: "", exige: "ler" });
  const [ficheiro, setFicheiro] = useState(null);
  const input = useRef(null);
  const t = tipos.find((x) => x.tipo === v.tipo);
  const comTitulo = ["recibo", "outro"].includes(v.tipo);
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const enviar = async (e) => {
    e.preventDefault();
    const ok = await run(() => documentoCarregar({ userId: pessoa?.user_id, tipo: v.tipo, titulo: comTitulo ? v.titulo.trim() : t.nome, validade: t.validade ? v.validade : "",
      exige: empresa ? (v.tipo === "outro" ? v.exige : t.empresa) : "", ficheiro }), "Documento carregado");
    if (ok) onFeito();
  };
  return (
    <Modal title={empresa ? "Documento da empresa" : `Carregar documento de ${primeiroNome(pessoa.nome)}`} onClose={onClose}>
      <form className="eq-form" onSubmit={enviar}>
        <label className="f">Documento<select required value={v.tipo} onChange={set("tipo")}><option value="">Escolher</option>{tipos.map((x) => <option key={x.tipo} value={x.tipo}>{x.nome}</option>)}</select></label>
        {comTitulo && <label className="f">Nome<input required maxLength={120} placeholder={v.tipo === "recibo" ? "Recibo de janeiro de 2027" : ""} value={v.titulo} onChange={set("titulo")} /></label>}
        {t?.validade && <label className="f">Válido até<input type="date" required value={v.validade} onChange={set("validade")} /></label>}
        {v.tipo === "outro" && <label className="f">A equipa tem de<select value={v.exige} onChange={set("exige")}><option value="ler">Ler</option><option value="assinar">Ler e assinar</option></select></label>}
        <input ref={input} type="file" hidden accept="application/pdf,image/*" onChange={(e) => { setFicheiro(e.target.files[0] || null); e.target.value = ""; }} />
        <button type="button" className="btn eq-anexo" onClick={() => input.current.click()}>{ficheiro ? ficheiro.name : "Escolher ficheiro, PDF ou imagem"}</button>
        {v.tipo === "contrato" && <p className="sub" style={{ margin: 0, fontSize: 13 }}>Carrega o contrato já assinado pelos dois.</p>}
        {empresa && v.tipo !== "outro" && v.tipo && <p className="sub" style={{ margin: 0, fontSize: 13 }}>Se já existir um, esta versão substitui-o e a equipa volta a {t.empresa === "assinar" ? "assinar" : "ler"}.</p>}
        <button type="submit" className="btn primary" disabled={busy || !ficheiro}>{busy ? "A carregar…" : "Carregar"}</button>
      </form>
    </Modal>
  );
}

function EditarFicha({ p, ano, onClose, onFeito }) {
  const [run, busy] = useAction();
  const [v, setV] = useState({ data_entrada: p.data_entrada || "", tipo_contrato: p.tipo_contrato || "", fim_experimental: p.fim_experimental || "", horas: p.formacao?.[ano] || 0 });
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const guardar = async (e) => {
    e.preventDefault();
    if (await run(() => fichaGuardar(p.user_id, { data_entrada: v.data_entrada, tipo_contrato: v.tipo_contrato || null, fim_experimental: v.fim_experimental || null, formacao: { ...p.formacao, [ano]: +v.horas } }), "Ficha guardada")) onFeito();
  };
  return (
    <Modal title={`Ficha de ${primeiroNome(p.nome)}`} onClose={onClose}>
      <form className="eq-form" onSubmit={guardar}>
        <div className="g2">
          <label className="f">Entrada<input type="date" required value={v.data_entrada} onChange={set("data_entrada")} /></label>
          <label className="f">Contrato<select value={v.tipo_contrato} onChange={set("tipo_contrato")}><option value="">Por registar</option>{CONTRATOS.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="f">Fim do período experimental<input type="date" value={v.fim_experimental} onChange={set("fim_experimental")} /></label>
          <label className="f">Horas de formação em {ano}<input type="number" required min="0" max="1000" step="0.5" value={v.horas} onChange={set("horas")} /></label>
        </div>
        <button type="submit" className="btn primary" disabled={busy}>Guardar</button>
      </form>
    </Modal>
  );
}

// Quem ainda não tem conta recebe aqui o convite do Leads. Só o admin convida a equipa, porque o convite dá acesso às leads.
async function convidar(email, name) {
  const r = await inviteUser({ email, name, role: "gestor" });
  return r.user_id || (await operaTeam()).find((u) => u.email?.toLowerCase() === email)?.id;
}

function NovaPessoa({ d, admin, onClose, onFeito }) {
  const [run, busy] = useAction();
  const [v, setV] = useState({ user_id: admin ? "novo" : "", nome: "", email: "", funcao: "gl", entrada: d.hoje, contrato: "Sem termo", experimental: "", nascimento: "" });
  const convites = useRef({});
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const enviar = async (e) => {
    e.preventDefault();
    const novo = v.user_id === "novo", email = v.email.trim().toLowerCase();
    const ok = await run(async () => {
      // Se a ficha falhar depois do convite, a segunda tentativa não volta a convidar.
      if (novo && !convites.current[email]) convites.current[email] = await convidar(email, v.nome.trim());
      await entradaCriar(novo ? { ...v, user_id: convites.current[email] } : v);
    }, novo ? "Convite enviado e ficha criada" : "Ficha criada");
    if (ok) onFeito();
  };
  return (
    <Modal title="Nova pessoa na equipa" onClose={onClose}>
      {!admin && <p>Aqui aparece quem já tem convite do Leads. Para convidar alguém novo, fala com o Fábio.</p>}
      {(admin || d.candidatos.length > 0) && (
        <form className="eq-form" onSubmit={enviar}>
          <label className="f">Pessoa<select required value={v.user_id} onChange={set("user_id")}>{admin ? <option value="novo">Alguém novo, enviar convite</option> : <option value="">Escolher</option>}{d.candidatos.map((c) => <option key={c.user_id} value={c.user_id}>{c.nome}</option>)}</select></label>
          {v.user_id === "novo" && <><div className="g2">
            <label className="f">Nome<input required maxLength={120} value={v.nome} onChange={set("nome")} /></label>
            <label className="f">Email<input type="email" required value={v.email} onChange={set("email")} /></label></div>
            <small className="sub" style={{ margin: 0, fontSize: 12 }}>Recebe um email para criar a conta e passa a ver as leads dos clientes.</small></>}
          <div className="g2">
            <label className="f">Função<select value={v.funcao} onChange={set("funcao")}>{["gl", "closer", "outro"].map((k) => <option key={k} value={k}>{FUNCOES[k]}</option>)}</select></label>
            <label className="f">Entrada<input type="date" required value={v.entrada} onChange={set("entrada")} /></label>
            <label className="f">Contrato<select value={v.contrato} onChange={set("contrato")}>{CONTRATOS.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label className="f">Fim do período experimental<input type="date" min={v.entrada} value={v.experimental} onChange={set("experimental")} /></label>
            <label className="f">Data de nascimento<input type="date" max={d.hoje} value={v.nascimento} onChange={set("nascimento")} /></label>
          </div>
          <button type="submit" className="btn primary" disabled={busy}>{v.user_id === "novo" ? "Enviar convite e criar ficha" : "Criar ficha"}</button>
        </form>
      )}
    </Modal>
  );
}
