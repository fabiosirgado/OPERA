// Avisos do módulo Equipa que dependem do calendário: o que há para avisar numa certa manhã, a quem e com que texto.
// Sem base de dados, para se poder testar. O servidor (equipa-avisos) usa uma cópia exata deste ficheiro e corre-o várias
// vezes por dia: cada aviso tem uma chave e só sai uma vez. Os avisos imediatos (um pedido, uma decisão) nascem na base de dados.
import { diaUtil, somaDias, utc, DIA } from "./equipa.js";
import { conta, diaCurto, emLisboa, intervaloExtenso, junta, nomeMes, primeiroNome } from "./equipaTextos.js";
import { A_EXPIRAR_DIAS } from "./equipaDocumentos.js";

export const HORAS_LEMBRAR = 2;  // dias para Operações decidir horas a mais
export const HORAS_FABIO = 5;    // dias sem decisão até avisar o Fábio
export const ATRASOS_MES = 3;
export const CLIENTES_ANTES = 7; // dias antes das férias

const comAno = (s) => `${diaCurto(s)} ${s.slice(0, 4)}`;
const dias = (a, b) => Math.round((utc(b) - utc(a)) / DIA);
export function proximoDiaUtil(s) {
  let d = somaDias(s, 1);
  while (!diaUtil(d)) d = somaDias(d, 1);
  return d;
}
// "Entre 12 e 16 de janeiro", "No dia 12 de janeiro", "Entre 29 de janeiro e 2 de fevereiro".
const nosDias = (i, f) => (i === f ? `No dia ${intervaloExtenso(i, f)}`
  : `Entre ${+i.slice(8, 10)}${i.slice(0, 7) === f.slice(0, 7) ? "" : ` de ${nomeMes(i)}`} e ${+f.slice(8, 10)} de ${nomeMes(f)}`);

// Quem decide pelas Operações. Se quem o faz está de férias, ou é a própria pessoa, o aviso vai para o Fábio.
export function quemDecide(pessoas, ferias, hoje, sobre = null) {
  const ativos = pessoas.filter((p) => p.ativo), fabio = ativos.filter((p) => p.funcao === "admin").map((p) => p.user_id);
  const op = ativos.filter((p) => p.nivel === "operacoes" && p.user_id !== sobre
    && !ferias.some((f) => f.user_id === p.user_id && f.inicio <= hoje && hoje <= f.fim)).map((p) => p.user_id);
  return { fabio, operacoes: op.length ? op : fabio };
}

// Email ao cliente. Não diz porque é que a pessoa está fora.
export function emailCliente({ inicio, fim, ausente, para }) {
  return {
    titulo: `Quem acompanha as suas leads ${inicio === fim ? "a" : "de"} ${intervaloExtenso(inicio, fim)}`,
    corpo: `Olá,\n\n${nosDias(inicio, fim)}, ${ausente} vai estar fora. ${inicio === fim ? "Nesse dia" : "Nesses dias"}, quem acompanha as suas leads é ${para}, também da equipa OPERA.\n\n`
      + `Não precisa de fazer nada. A partir de ${intervaloExtenso(proximoDiaUtil(fim), proximoDiaUtil(fim))}, ${ausente} volta a acompanhar as suas leads.\n\nSe tiver alguma dúvida, responda a este email.`,
  };
}

// d: { agora, pessoas (com ativo), ferias (aprovadas), redistribuicoes (com itens), clientes [{client_id, emails}], docs,
//      horas [{user_id, dia, desde}], ponto [{user_id, dia, atraso}], confirmados [user_id] do mês anterior, saidas (com passos) }
export function avisosDoDia(d) {
  const { dia: hoje, hora } = emLisboa(d.agora);
  if (!diaUtil(hoje) || hora < "09:00" || hora >= "20:00") return [];
  const seguinte = proximoDiaUtil(hoje), mes = hoje.slice(0, 7), r = [];
  const pessoa = (id) => d.pessoas.find((p) => p.user_id === id), nome = (id) => primeiroNome(pessoa(id)?.nome);
  const { fabio, operacoes } = quemDecide(d.pessoas, d.ferias, hoje);
  const avisa = (para, chave, titulo, corpo, sep) => { const quem = [...new Set(para)]; if (quem.length) r.push({ para: quem, chave, titulo, corpo, sep }); };
  // Um alvo que calha num fim de semana ou feriado avisa no dia útil anterior.
  const chegou = (alvo) => alvo < seguinte;

  for (const x of d.redistribuicoes) {
    if (x.origem !== "ferias" || !x.itens.length || x.inicio < hoje || !pessoa(x.ausente_id)?.ativo) continue;
    const falta = dias(hoje, x.inicio), ausente = pessoa(x.ausente_id).nome;
    if (x.estado === "sugerida") {
      if (chegou(somaDias(x.inicio, -CLIENTES_ANTES))) {
        avisa([...fabio, ...operacoes], `redistribuicao:${x.id}:7dias`, "Redistribuição por aprovar",
          `${falta === 0 ? "As férias começam hoje" : falta === 1 ? "Falta 1 dia" : `Faltam ${falta} dias`}${falta ? " para as férias" : ""} de ${nome(x.ausente_id)} e a redistribuição dos clientes ainda não está aprovada.`, "ferias");
      }
      continue;
    }
    if (!["aprovada", "ativa"].includes(x.estado)) continue;
    if (chegou(somaDias(x.inicio, -CLIENTES_ANTES))) for (const i of x.itens) {
      const c = d.clientes.find((y) => y.client_id === i.client_id), para = pessoa(i.para_user_id);
      if (c?.emails.length && para) r.push({ cliente: { client_id: c.client_id, emails: c.emails, responder: para.email }, chave: `redistribuicao:${x.id}:cliente:${i.para_user_id}`,
        ...emailCliente({ inicio: x.inicio, fim: x.fim, ausente, para: para.nome }) });
    }
    if (x.inicio > hoje && x.inicio <= seguinte) {
      const quem = [...new Set(x.itens.map((i) => i.para_user_id))].map((id) => nome(id)).filter(Boolean).sort((a, b) => a.localeCompare(b, "pt"));
      avisa([x.ausente_id], `redistribuicao:${x.id}:nota`, "Falta a nota de passagem",
        `As tuas férias começam a ${intervaloExtenso(x.inicio, x.inicio)}. Antes de saíres, envia a nota de passagem dos teus clientes a ${junta(quem)}.`, "espaco");
    }
  }

  for (const x of d.docs) {
    if (!x.user_id || !x.validade || x.arquivado_em || !pessoa(x.user_id)?.ativo) continue;
    if (x.validade < hoje) avisa(operacoes, `documento:${x.id}:expirado`, "Documento expirado", `${x.titulo} de ${nome(x.user_id)} expirou a ${comAno(x.validade)}.`, "documentos");
    else if (x.validade <= somaDias(hoje, A_EXPIRAR_DIAS)) avisa(operacoes, `documento:${x.id}:a_expirar`, "Documento a expirar", `${x.titulo} de ${nome(x.user_id)} é válido até ${comAno(x.validade)}.`, "documentos");
  }

  for (const x of d.horas) {
    if (!pessoa(x.user_id)?.ativo) continue;
    const ha = dias(x.desde, hoje), chave = `horas:${x.user_id}:${x.dia}`;
    if (ha >= HORAS_FABIO) avisa(fabio, `${chave}:5dias`, "Horas a mais sem decisão", `As horas a mais de ${nome(x.user_id)}, de ${diaCurto(x.dia)}, estão há ${ha} dias por decidir.`, "regras");
    else if (ha >= HORAS_LEMBRAR) avisa(quemDecide(d.pessoas, d.ferias, hoje, x.user_id).operacoes, `${chave}:2dias`, "Horas a mais por decidir", `As horas a mais de ${nome(x.user_id)}, de ${diaCurto(x.dia)}, estão há ${ha} dias à espera da tua decisão.`, "regras");
  }

  // Três atrasos no mês. O dia de hoje só conta depois das 19h, quando já não muda.
  for (const p of d.pessoas.filter((y) => y.ativo && y.funcao !== "admin")) {
    const n = d.ponto.filter((x) => x.user_id === p.user_id && x.atraso && x.dia.slice(0, 7) === mes && (x.dia < hoje || hora >= "19:00")).length;
    if (n >= ATRASOS_MES) avisa(fabio, `atrasos:${p.user_id}:${mes}`, `${n} atrasos este mês`, `${primeiroNome(p.nome)} já entrou ${n} vezes com atraso em ${nomeMes(hoje)}.`, "ponto");
  }

  // Confirmar o mês que acabou.
  const anterior = somaDias(`${mes}-01`, -1).slice(0, 7);
  const porConfirmar = d.pessoas.filter((p) => p.ativo && !d.confirmados.includes(p.user_id) && d.ponto.some((x) => x.user_id === p.user_id && x.dia.slice(0, 7) === anterior));
  avisa(porConfirmar.map((p) => p.user_id), `mes:${anterior}`, "Confirma o teu ponto", `Já podes confirmar o teu ponto de ${nomeMes(`${anterior}-01`)}, em O meu espaço.`, "espaco");

  for (const s of d.saidas) {
    const falta = s.passos.filter((p) => !p.feito_em && !["ferias", "carteira", "acessos", "pasta"].includes(p.chave)).map((p) => p.passo.toLowerCase());
    if (!s.carteira_aprovada_em && s.clientes > 0 && s.ultimo_dia >= hoje && chegou(somaDias(s.ultimo_dia, -3))) {
      avisa(fabio, `saida:${s.id}:carteira`, "Passagem de clientes por aprovar", `O último dia de ${nome(s.user_id)} é ${diaCurto(s.ultimo_dia)} e ainda não aprovaste quem fica com os clientes.`, "regras");
    }
    if (s.ultimo_dia >= hoje && s.ultimo_dia < seguinte && falta.length) {
      avisa(operacoes, `saida:${s.id}:ultimo_dia`, `${s.ultimo_dia === hoje ? "Hoje é" : `${diaCurto(s.ultimo_dia)} é`} o último dia de ${nome(s.user_id)}`, `Por fazer: ${junta(falta)}.`, "regras");
    }
    const todos = s.passos.filter((p) => !p.feito_em && !["ferias", "carteira"].includes(p.chave)).length;
    if (todos && s.ultimo_dia < hoje && dias(s.ultimo_dia, hoje) >= 3) {
      avisa(operacoes, `saida:${s.id}:por_fazer`, "Saída por fechar", `${nome(s.user_id)} saiu a ${diaCurto(s.ultimo_dia)} e ${todos === 1 ? "ainda falta" : "ainda faltam"} ${conta(todos, "passo", "passos")}.`, "regras");
    }
  }
  return r;
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Email de um aviso, no estilo dos outros emails do Leads. Para um cliente não há botão: responde ao email.
export function renderAviso({ titulo, corpo, url, cliente }) {
  const botao = url && !cliente
    ? `<p style="margin:24px 0 0"><a href="${esc(url)}" style="background:#1d4ed8;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;display:inline-block">Abrir no Leads</a></p>` : "";
  const html = `<!doctype html><html lang="pt"><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:24px"><div style="background:#fff;border-radius:12px;padding:28px">
<p style="margin:0 0 4px;font-size:13px;color:#64748b"><b style="color:#0f172a">OPERA</b> Leads</p>
<h2 style="margin:0 0 12px;font-size:20px;color:#0f172a">${esc(titulo)}</h2>
${corpo.split("\n\n").map((p) => `<p style="margin:0 0 12px;color:#334155;line-height:1.5">${esc(p)}</p>`).join("")}${botao}
</div>${cliente ? "" : `<p style="font-size:12px;color:#94a3b8;text-align:center">Recebes este email porque não tens as notificações do Leads ligadas.</p>`}</div></body></html>`;
  return { subject: titulo, html, text: `${corpo}${botao ? `\n\nAbrir no Leads: ${url}` : ""}` };
}
