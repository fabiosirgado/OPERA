// Dados do módulo Equipa. As leituras passam pelo RLS; o que o RLS não dá (nomes, primeiro sinal do dia, número de
// clientes) vem de funções equipa_* no servidor, que voltam a verificar quem chama.
import { sb, SUPABASE_URL } from "../supabase.js";
import { sessionEnded } from "./api.js";
import { diaUtil, diasExtra, somaDias } from "./equipa.js";
import { atividadeNoDia, emLisboa } from "./equipaTextos.js";

const must = async (query) => {
  const { data, error } = await query;
  if (error) throw error;
  return data;
};

// O que quem está na sessão pode abrir. Nulo: não é da equipa.
export const equipaMeuAcesso = () => must(sb.rpc("equipa_meu_acesso"));
export const equipaRegistarEntrada = () => must(sb.rpc("equipa_registar_entrada"));

// Tudo o que a Visão geral mostra, num só pedido em paralelo.
export async function visaoGeral({ me, admin, agora = Date.now() }) {
  const { dia: hoje, hora } = emLisboa(agora);
  const ano = +hoje.slice(0, 4);
  const mesAnterior = `${somaDias(`${hoje.slice(0, 7)}-01`, -1).slice(0, 7)}-01`;
  const [config, fichas, pessoasHoje, ferias, faltas, horas, meses, atividades, convidados, filhos, redist] = await Promise.all([
    must(sb.from("equipa_config").select("*").eq("id", 1).single()),
    must(sb.from("equipa_fichas").select("user_id,funcao,nivel,data_entrada,data_nascimento,dias_ferias_ano,hora_inicio,hora_fim").eq("ativo", true)),
    must(sb.rpc("equipa_pessoas_hoje")),
    must(sb.from("equipa_ferias").select("*").in("estado", ["pedido", "aprovado", "excecao_pendente"]).gte("fim", `${ano}-01-01`).order("pedido_em")),
    must(sb.from("equipa_faltas").select("*").or(`dia.gte.${hoje},estado.eq.por_decidir`).order("dia")),
    must(sb.from("equipa_ponto_dias").select("user_id,dia,trabalho_min,justificacao").eq("estado_extra", "por_justificar").not("justificacao", "is", null).order("dia")),
    must(sb.from("equipa_ponto_meses").select("user_id").eq("mes", mesAnterior)),
    must(sb.from("equipa_atividades").select("id,titulo,inicio,fim,recorrencia,todos,cancelada").eq("cancelada", false)
      .or(`recorrencia.not.is.null,inicio.gte.${somaDias(hoje, -1)}`).lt("inicio", `${somaDias(hoje, 2)}T00:00:00Z`)),
    must(sb.from("equipa_atividade_convidados").select("atividade_id,user_id,resposta")),
    // O admin vê o nome dos filhos; a pessoa de Operações recebe só os dias, sem o motivo.
    admin ? must(sb.from("equipa_filhos").select("user_id,primeiro_nome,data_nascimento"))
      : Promise.all([ano, ano + 1].map((a) => must(sb.rpc("equipa_dias_filhos", { p_ano: a })))).then((r) => r.flat()),
    admin ? must(sb.from("equipa_redistribuicoes").select("id,ausente_id,inicio,fim,equipa_redistribuicao_itens(client_id)").eq("estado", "sugerida").gte("fim", hoje).order("inicio")) : [],
  ]);
  const info = new Map(pessoasHoje.map((p) => [p.user_id, p]));
  const pessoas = fichas.map((f) => {
    const dela = filhos.filter((x) => x.user_id === f.user_id);
    const extras = [ano, ano + 1].flatMap((a) => diasExtra(f, admin ? dela : [], a))
      .concat(admin ? [] : dela.filter((x) => diaUtil(x.dia)).map((x) => ({ dia: x.dia, motivo: null })));
    return { ...f, nome: info.get(f.user_id)?.nome || "Sem nome", clientes: Number(info.get(f.user_id)?.clientes || 0), desde: info.get(f.user_id)?.desde || null, extras };
  }).sort((a, b) => a.nome.localeCompare(b.nome, "pt"));

  // Por aprovar: cada um só vê o que pode decidir. Os pedidos da própria pessoa e as exceções são do admin.
  const ativa = (x) => info.has(x.user_id);
  const minha = (x) => ativa(x) && (admin || x.user_id !== me);
  return {
    hoje, hora, ano, mesAnterior, config, pessoas, ferias, faltas,
    porAprovar: {
      // Um pedido com outras datas propostas está à espera da resposta da pessoa.
      ferias: ferias.filter((f) => minha(f) && !f.proposta_inicio && (f.estado === "pedido" || (admin && f.estado === "excecao_pendente"))),
      faltas: faltas.filter((f) => minha(f) && f.estado === "por_decidir"),
      horas: horas.filter(minha),
      redist: redist.filter((r) => r.equipa_redistribuicao_itens.length > 0),
    },
    confirmados: new Set(meses.map((m) => m.user_id)),
    atividades: atividades.filter((a) => atividadeNoDia(a, hoje)).map((a) => ({ ...a, convidados: convidados.filter((c) => c.atividade_id === a.id) }))
      .sort((a, b) => emLisboa(a.inicio).hora.localeCompare(emLisboa(b.inicio).hora)),
  };
}

// ---------- Férias, faltas e ponto: as funções do servidor fazem as contas e gravam
async function chamaFn(nome, payload) {
  const { data: s } = await sb.auth.getSession();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${nome}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${s.session?.access_token ?? ""}`,
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) await sessionEnded();
  if (!res.ok) throw new Error(body.error || "Não foi possível concluir o pedido.");
  return body;
}

// ---------- Calendário da equipa
export const calendario = (de, ate) => must(sb.rpc("equipa_calendario", { p_de: de, p_ate: ate }));
export const calendarioSincronizar = () => chamaFn("equipa-calendario", { action: "sincronizar" });
export const atividadeGuardar = (a) => chamaFn("equipa-calendario", { action: "guardar", ...a });
export const atividadeCancelar = (id) => chamaFn("equipa-calendario", { action: "cancelar", id });
// O Google é atualizado a seguir, sem fazer esperar. Se falhar, a atualização de 15 em 15 minutos trata disso.
async function comGoogle(p) {
  const r = await p;
  calendarioSincronizar().catch(() => {});
  return r;
}
export const atividadeResponder = (id, resposta) => comGoogle(must(sb.rpc("equipa_responder", { p_atividade: id, p_resposta: resposta })));

const feriasFn = (payload) => chamaFn("equipa-ferias", payload);
export const feriasAvaliar = (p) => feriasFn({ action: "avaliar", ...p });
export const feriasPedir = (inicio, fim) => feriasFn({ action: "pedir", inicio, fim });
export const feriasRegistar = (v) => comGoogle(feriasFn({ action: "registar", ...v }));
export const feriasAnular = (id) => comGoogle(feriasFn({ action: "anular", id }));
export const feriasCancelar = (id) => comGoogle(feriasFn({ action: "cancelar", id }));
export const feriasDecidir = (id, decisao) => comGoogle(feriasFn({ action: "decidir", id, decisao }));
export const feriasPropor = (id, inicio, fim) => feriasFn({ action: "propor", id, inicio, fim });
export const feriasResponder = (id, aceita) => comGoogle(feriasFn({ action: "responder", id, aceita }));

const PASTA = "equipa-documentos";
async function guardaFicheiro(pasta, ficheiro) {
  if (ficheiro.size > 10 * 1024 * 1024) throw new Error("O ficheiro tem mais de 10 MB.");
  const ext = (ficheiro.name.match(/\.([a-z0-9]{1,5})$/i)?.[1] || "bin").toLowerCase();
  const path = `${pasta}/${crypto.randomUUID()}.${ext}`;
  await must(sb.storage.from(PASTA).upload(path, ficheiro, { contentType: ficheiro.type || undefined }));
  return path;
}
const guardaComprovativo = (userId, ficheiro) => guardaFicheiro(`${userId}/comprovativos`, ficheiro);
export async function faltaAvisar({ para, ficheiro, ...falta }) {
  const comprovativo_path = ficheiro ? await guardaComprovativo(para, ficheiro) : null;
  return feriasFn({ action: "faltar", ...falta, user_id: para, comprovativo_path });
}
export const faltaComprovativo = async (f, ficheiro) =>
  feriasFn({ action: "comprovativo", id: f.id, path: await guardaComprovativo(f.user_id, ficheiro) });
export async function faltaDecidir(id, estado) {
  const r = await must(sb.from("equipa_faltas").update({ estado }).eq("id", id).select("id"));
  if (!r.length) throw new Error("Não foi possível decidir esta falta.");
}
// Link privado do comprovativo, válido por um minuto.
export const comprovativoUrl = async (path) => (await must(sb.storage.from(PASTA).createSignedUrl(path, 60))).signedUrl;

// O meu espaço: só dados da própria pessoa.
export async function meuEspaco(me) {
  const { dia: hoje } = emLisboa(Date.now());
  const [ficha, filhos, ferias, faltas] = await Promise.all([
    must(sb.from("equipa_fichas").select("*").eq("user_id", me).single()),
    must(sb.from("equipa_filhos").select("primeiro_nome,data_nascimento").eq("user_id", me)),
    must(sb.from("equipa_ferias").select("*").eq("user_id", me).gte("fim", `${hoje.slice(0, 4)}-01-01`).order("inicio")),
    must(sb.from("equipa_faltas").select("*").eq("user_id", me).gte("dia", somaDias(hoje, -60)).order("dia", { ascending: false })),
  ]);
  return { hoje, ficha, filhos, ferias, faltas };
}

const pessoasAtivas = async () => {
  const [fichas, nomes] = await Promise.all([
    must(sb.from("equipa_fichas").select("user_id,funcao,hora_inicio,hora_fim").eq("ativo", true)), must(sb.rpc("equipa_pessoas_hoje"))]);
  return fichas.map((f) => ({ ...f, nome: nomes.find((n) => n.user_id === f.user_id)?.nome || "Sem nome" })).sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
};

// Férias: mapa, pedidos por decidir e redistribuições.
export async function feriasGestao() {
  const { dia: hoje } = emLisboa(Date.now());
  const [pessoas, ferias, redist, linhas] = await Promise.all([
    pessoasAtivas(),
    must(sb.from("equipa_ferias").select("*").in("estado", ["pedido", "aprovado", "excecao_pendente"]).gte("fim", `${hoje.slice(0, 4)}-01-01`).order("pedido_em")),
    must(sb.from("equipa_redistribuicoes").select("*,equipa_redistribuicao_itens(client_id,para_user_id,peso)").in("estado", ["sugerida", "aprovada", "ativa"]).gte("fim", hoje).order("inicio")),
    must(sb.rpc("equipa_carga_clientes")),
  ]);
  return { hoje, pessoas, linhas, ferias: ferias.filter((f) => pessoas.some((p) => p.user_id === f.user_id)),
    redist: redist.map(({ equipa_redistribuicao_itens: itens, ...r }) => ({ ...r, itens })) };
}
export const redistribuicaoAprovar = (id, itens) =>
  must(sb.rpc("equipa_redistribuicao_aprovar", { p_id: id, p_itens: itens.map(({ client_id, para_user_id }) => ({ client_id, para_user_id })) }));

// Lista de faltas dos últimos 60 dias em diante, e as que ainda não têm decisão.
export async function faltasGestao() {
  const { dia: hoje } = emLisboa(Date.now());
  const [pessoas, faltas] = await Promise.all([pessoasAtivas(),
    must(sb.from("equipa_faltas").select("*").or(`dia.gte.${somaDias(hoje, -60)},estado.in.(por_decidir,comprovativo_pedido)`).order("dia", { ascending: false }))]);
  return { hoje, pessoas, faltas };
}

// ---------- Ponto
export const pontoMeu = (dia) => chamaFn("equipa-ponto", { action: "meu", dia });
export const pontoResponder = (inicio, tipo, descricao) => chamaFn("equipa-ponto", { action: "responder", inicio, tipo, descricao });
export const pontoSinal = () => must(sb.rpc("equipa_sinal"));
export const pontoPicar = (acao, hora, dia) => must(sb.rpc("equipa_picar", { p_acao: acao, p_hora: hora || null, p_dia: dia || null }));
export const pontoJustificar = (dia, texto) => must(sb.rpc("equipa_justificar", { p_dia: dia, p_texto: texto }));
export const pontoConfirmar = (me, mes) => must(sb.from("equipa_ponto_meses").insert({ user_id: me, mes }));
export const pontoIntervalos = (userId, dia) => must(sb.from("equipa_ponto_intervalos").select("*").eq("user_id", userId).eq("dia", dia).order("inicio"));

const fimDoMes = (mes) => somaDias(`${somaDias(mes, 31).slice(0, 7)}-01`, -1);
export const mesAntes = (mes) => `${somaDias(mes, -1).slice(0, 7)}-01`;

// Os meus dias, deste mês e do anterior.
export async function meuPonto(me) {
  const { dia: hoje } = emLisboa(Date.now()), mes = `${hoje.slice(0, 7)}-01`, anterior = mesAntes(mes);
  const [dias, meses] = await Promise.all([
    must(sb.from("equipa_ponto_dias").select("*").eq("user_id", me).gte("dia", anterior).order("dia", { ascending: false })),
    must(sb.from("equipa_ponto_meses").select("mes").eq("user_id", me).gte("mes", anterior)),
  ]);
  return { hoje, anterior, dias, confirmado: meses.some((m) => m.mes === anterior) };
}

// Um mês da equipa toda. Antes de ler, o servidor fecha os dias em falta.
export async function pontoGestao(mes, { atualizar = true } = {}) {
  if (atualizar) await chamaFn("equipa-ponto", { action: "equipa" });
  const { dia: hoje } = emLisboa(Date.now()), fim = fimDoMes(mes);
  const [pessoas, dias, faltas, ferias, meses] = await Promise.all([
    pessoasAtivas(),
    must(sb.from("equipa_ponto_dias").select("*").gte("dia", mes).lte("dia", fim).order("dia")),
    must(sb.from("equipa_faltas").select("user_id,dia,hora_inicio,hora_fim,estado").gte("dia", mes).lte("dia", fim)),
    must(sb.from("equipa_ferias").select("user_id,inicio,fim").eq("estado", "aprovado").gte("fim", mes).lte("inicio", fim)),
    must(sb.from("equipa_ponto_meses").select("user_id,confirmado_em").eq("mes", mes)),
  ]);
  return { hoje, mes, fim, pessoas, dias, faltas, ferias, meses };
}

// Horas a mais: as que esperam justificação ou decisão, e os pedidos feitos de hoje em diante.
export async function horasGestao() {
  await chamaFn("equipa-ponto", { action: "equipa" });
  const { dia: hoje } = emLisboa(Date.now());
  const [pessoas, dias, pedidos] = await Promise.all([pessoasAtivas(),
    must(sb.from("equipa_ponto_dias").select("*").eq("estado_extra", "por_justificar").order("dia")),
    must(sb.from("equipa_horas_pedidos").select("*").gte("dia", hoje).order("dia"))]);
  return { hoje, pessoas, dias, pedidos };
}
export async function horasDecidir(userId, dia, estado) {
  const r = await must(sb.from("equipa_ponto_dias").update({ estado_extra: estado }).eq("user_id", userId).eq("dia", dia).select("dia"));
  if (!r.length) throw new Error("Não foi possível decidir estas horas.");
}
export const horasPedir = (p) => must(sb.from("equipa_horas_pedidos").insert(p));
export const horasAnular = (id) => must(sb.from("equipa_horas_pedidos").delete().eq("id", id));

// ---------- Clientes e acessos (nível Operações)
export const equipaClientes = () => must(sb.rpc("equipa_clientes"));
export const equipaClienteUtilizadores = (id) => must(sb.rpc("equipa_cliente_utilizadores", { p_client: id }));
export const equipaCriarCliente = ({ nome, cor, alias }) => must(sb.rpc("equipa_criar_cliente", { p_nome: nome, p_cor: cor, p_alias: alias }));

// ---------- Documentos, entradas e saídas
const fichasTodas = async () => {
  const [fichas, nomes] = await Promise.all([must(sb.from("equipa_fichas").select("*")), must(sb.rpc("equipa_convites"))]);
  return fichas.map((f) => { const n = nomes.find((x) => x.user_id === f.user_id); return { ...f, nome: n?.nome || "Sem nome", entrou: Boolean(n?.entrou) }; })
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
};
export async function documentosGestao() {
  const [pessoas, docs, leituras, passos, candidatos] = await Promise.all([fichasTodas(),
    must(sb.from("equipa_documentos").select("*").is("arquivado_em", null)), must(sb.from("equipa_documento_leituras").select("*")),
    must(sb.from("equipa_passos").select("*").eq("processo", "entrada")), must(sb.rpc("equipa_candidatos"))]);
  return { hoje: emLisboa(Date.now()).dia, pessoas, docs, leituras, passos, candidatos };
}
export async function meusDocumentos(me) {
  const [docs, leituras] = await Promise.all([must(sb.from("equipa_documentos").select("*").is("arquivado_em", null).or(`user_id.eq.${me},user_id.is.null`)),
    must(sb.from("equipa_documento_leituras").select("*").eq("user_id", me))]);
  return { docs, leituras };
}
// userId nulo: documento da empresa. A marca do ficheiro (sha256) fica guardada para se saber o que foi assinado.
export async function documentoCarregar({ userId, tipo, titulo, validade, exige, ficheiro }) {
  const marca = await crypto.subtle.digest("SHA-256", await ficheiro.arrayBuffer());
  const sha256 = [...new Uint8Array(marca)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const path = await guardaFicheiro(userId || "empresa", ficheiro);
  try {
    await must(sb.from("equipa_documentos").insert({ user_id: userId || null, tipo, titulo, validade: validade || null, exige: exige || null, path, sha256 }));
  } catch (e) {
    await sb.storage.from(PASTA).remove([path]);
    throw e;
  }
}
export async function documentoApagar(doc) {
  const r = await must(sb.from("equipa_documentos").delete().eq("id", doc.id).select("id"));
  if (!r.length) throw new Error("Não foi possível apagar este documento.");
  if (doc.path) await must(sb.storage.from(PASTA).remove([doc.path]));
}
export const exameMarcar = (userId, dia) => must(sb.from("equipa_documentos").insert({ user_id: userId, tipo: "aptidao", titulo: "Ficha de aptidão médica", marcado_para: dia }));
// Lembretes: no máximo um por dia a cada pessoa. Devolve o texto a mostrar.
const lembrar = async (p) => { const n = await must(sb.rpc("equipa_lembrar", p)); return n === 0 ? "Já foi lembrado hoje" : n === 1 ? "Lembrete enviado" : `Lembrete enviado a ${n} pessoas`; };
export const documentoLembrar = (id, userId) => lembrar({ p_tipo: "documento", p_id: id, p_user: userId || null });
export const pontoLembrar = (userId, mes) => lembrar({ p_tipo: "ponto", p_user: userId, p_mes: mes });
export const documentoConfirmar = (id, nome) => must(sb.rpc("equipa_documento_confirmar", { p_id: id, p_nome: nome || null }));
export const entradaCriar = (v) => must(sb.rpc("equipa_entrada_criar", { p_user: v.user_id, p_funcao: v.funcao, p_entrada: v.entrada, p_contrato: v.contrato, p_experimental: v.experimental || null, p_nascimento: v.nascimento || null }));
export const passoMarcar = (id, feito) => must(sb.rpc("equipa_passo_marcar", { p_id: id, p_feito: feito }));
export async function fichaGuardar(userId, mudancas) {
  const r = await must(sb.from("equipa_fichas").update(mudancas).eq("user_id", userId).select("user_id"));
  if (!r.length) throw new Error("Não foi possível guardar.");
}

export async function saidasGestao() {
  const { dia: hoje } = emLisboa(Date.now());
  const [pessoas, saidas, passos, ferias, linhas, ausencias] = await Promise.all([fichasTodas(),
    must(sb.from("equipa_saidas").select("*,equipa_saida_itens(client_id,para_user_id)").is("anulada_em", null).order("ultimo_dia", { ascending: false })),
    must(sb.from("equipa_passos").select("*").eq("processo", "saida")),
    must(sb.from("equipa_ferias").select("*").eq("estado", "aprovado").gte("fim", `${hoje.slice(0, 4)}-01-01`)),
    must(sb.rpc("equipa_carga_clientes")),
    must(sb.from("equipa_admin_ausencias").select("*").gte("fim", hoje).order("inicio"))]);
  return { hoje, pessoas, passos, ferias, linhas, ausencias, saidas: saidas.map(({ equipa_saida_itens: itens, ...s }) => ({ ...s, itens })) };
}
export const saidaIniciar = (userId, dia) => must(sb.rpc("equipa_saida_iniciar", { p_user: userId, p_ultimo_dia: dia }));
export const saidaAnular = (userId) => must(sb.rpc("equipa_saida_anular", { p_user: userId }));
export const saidaCarteira = (userId, itens) => must(sb.rpc("equipa_saida_carteira", { p_user: userId, p_itens: itens.map(({ client_id, para_user_id }) => ({ client_id, para_user_id })) }));
export const adminForaMarcar = (inicio, fim) => must(sb.from("equipa_admin_ausencias").insert({ inicio, fim }));
export const adminForaAnular = (id) => must(sb.from("equipa_admin_ausencias").delete().eq("id", id));
