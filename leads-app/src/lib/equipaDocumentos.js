// Documentos, passos de entrada e de saída. Sem base de dados, para se poder testar.
import { cargaDe, distribuir, pesoCliente, saldoFerias, somaDias } from "./equipa.js";

// O que cada pasta tem de ter, pela ordem do ecrã. empresa: o ficheiro é igual para todos e cada um lê ou assina.
export const TIPOS = [
  { tipo: "contrato", nome: "Contrato de trabalho" },
  { tipo: "identificacao", nome: "Documento de identificação", validade: true },
  { tipo: "iban", nome: "Comprovativo de IBAN" },
  { tipo: "aptidao", nome: "Ficha de aptidão médica", validade: true },
  { tipo: "gravacao", nome: "Informação sobre gravação de chamadas", empresa: "assinar" },
  { tipo: "ferias_faltas", nome: "Regras de férias e faltas", empresa: "ler" },
];
export const A_EXPIRAR_DIAS = 60;
export const HORAS_FORMACAO = 40;

const ativos = (docs) => docs.filter((d) => !d.arquivado_em);
export const daEmpresa = (docs) => ativos(docs).filter((d) => !d.user_id);

// Linhas da pasta de uma pessoa. cls: ok | pin (a tratar) | no (em falta).
export function pastaDe({ userId, docs, leituras, hoje }) {
  const meus = ativos(docs).filter((d) => d.user_id === userId), empresa = daEmpresa(docs);
  const linhaEmpresa = (d, nome) => {
    const l = leituras.find((x) => x.documento_id === d.id && x.user_id === userId);
    const assina = d.exige === "assinar";
    return { tipo: d.tipo, nome, doc: d, leitura: l || null, empresa: true, cls: l ? "ok" : "no", estado: l ? (assina ? "Assinado" : "Lido") : assina ? "Por assinar" : "Por ler" };
  };
  const linhas = TIPOS.map((t) => {
    if (t.empresa) {
      const d = empresa.find((x) => x.tipo === t.tipo);
      // Sem ficheiro da empresa, a falta não é da pessoa.
      return d ? linhaEmpresa(d, t.nome) : { tipo: t.tipo, nome: t.nome, doc: null, empresa: true, cls: "", estado: "Por carregar", semFicheiro: true };
    }
    const d = meus.find((x) => x.tipo === t.tipo && x.path), marcado = meus.find((x) => x.tipo === t.tipo && !x.path && x.marcado_para);
    if (!d) return { tipo: t.tipo, nome: t.nome, doc: null, cls: "no", estado: "Em falta", marcado: marcado?.marcado_para || null };
    if (d.validade && d.validade < hoje) return { tipo: t.tipo, nome: t.nome, doc: d, cls: "no", estado: "Expirado" };
    if (d.validade && d.validade <= somaDias(hoje, A_EXPIRAR_DIAS)) return { tipo: t.tipo, nome: t.nome, doc: d, cls: "pin", estado: "A expirar" };
    return { tipo: t.tipo, nome: t.nome, doc: d, cls: "ok", estado: t.tipo === "contrato" ? "Assinado" : "Recebido" };
  });
  const outros = empresa.filter((d) => d.tipo === "outro").map((d) => linhaEmpresa(d, d.titulo));
  return { linhas: [...linhas, ...outros], recibos: meus.filter((d) => d.tipo === "recibo").sort((a, b) => b.created_at.localeCompare(a.created_at)) };
}

// Etiqueta da lista de pessoas. O administrador não tem de ter a pasta completa.
export function resumoPasta(pasta, funcao) {
  const falta = pasta.linhas.filter((l) => l.cls === "no").length, expira = pasta.linhas.filter((l) => l.cls === "pin").length;
  if (funcao === "admin") return { cls: "", texto: `${pasta.linhas.filter((l) => l.doc && !l.empresa).length + pasta.recibos.length} na pasta` };
  if (falta) return { cls: "no", texto: `${falta} em falta` };
  return expira ? { cls: "pin", texto: `${expira} a expirar` } : { cls: "ok", texto: "Completo" };
}

// "lida por 4 de 6": só conta quem está na equipa, sem o administrador.
export function contagem(doc, pessoas, leituras) {
  const devem = pessoas.filter((p) => p.ativo && p.funcao !== "admin");
  const faltam = devem.filter((p) => !leituras.some((l) => l.documento_id === doc.id && l.user_id === p.user_id));
  return { feitas: devem.length - faltam.length, total: devem.length, faltam };
}

const COM_EQUIPAMENTO = ["portatil", "auscultadores", "cloudtalk"];
export const equipamentoRegistado = (e) => COM_EQUIPAMENTO.every((k) => e?.[k]);

// Passos com o estado certo: uns são vistos pelo Leads, os outros são marcados à mão.
export function passosEntrada({ passos, pasta, entrou, equipamento }) {
  const linha = (tipo) => pasta.linhas.find((l) => l.tipo === tipo);
  const auto = {
    convite: () => Boolean(entrou),
    exame: () => Boolean(linha("aptidao")?.doc || linha("aptidao")?.marcado),
    documentos: () => { const xs = pasta.linhas.filter((l) => l.empresa); return xs.length > 0 && xs.every((l) => l.leitura); },
    equipamento: () => equipamentoRegistado(equipamento),
  };
  return ordena(passos, "entrada").map((p) => ({ ...p, auto: p.chave in auto, feito: p.chave in auto ? auto[p.chave]() : Boolean(p.feito_em) }));
}

// clientes: quantos clientes ainda são só desta pessoa.
export function passosSaida({ passos, saida, clientes }) {
  return ordena(passos, "saida").map((p) => {
    if (p.chave === "ferias") return { ...p, auto: true, feito: true };
    if (p.chave === "carteira") return { ...p, auto: true, feito: Boolean(saida.carteira_passada_em) || (clientes === 0 && !saida.carteira_aprovada_em) };
    // O Leads corta sozinho; o CloudTalk e os grupos de WhatsApp só contam quando alguém confirma.
    if (p.chave === "acessos") return { ...p, auto: false, feito: Boolean(saida.acessos_cortados_em && p.feito_em) };
    return { ...p, auto: false, feito: Boolean(p.feito_em) };
  });
}
const ordena = (passos, processo) => passos.filter((p) => p.processo === processo).sort((a, b) => a.ordem - b.ordem);

// Férias por gozar no último dia: o que sobra do ano, sem contar pedidos por decidir nem férias marcadas para depois da saída.
export function feriasNaSaida(ficha, ferias, ultimoDia) {
  const ate = ferias.filter((f) => f.user_id === ficha.user_id && f.estado === "aprovado" && f.inicio <= ultimoDia).map((f) => ({ ...f, fim: f.fim > ultimoDia ? ultimoDia : f.fim }));
  const s = saldoFerias(ficha, ate, +ultimoDia.slice(0, 4));
  return { total: s.total, livres: Math.max(0, s.livres) };
}

export const MAX_CLIENTES = 8;
// Quem fica com os clientes de quem sai: por peso, só entre Gestores de Leads que ficam e ainda têm lugar.
// Um cliente que já tem outro gestor não precisa de ninguém novo.
export function sugerirSaida({ sai, pessoas, saidas, linhas }) {
  const quantos = (id) => linhas.filter((l) => l.gestores.includes(id)).length;
  const ficam = pessoas.filter((p) => p.ativo && p.funcao === "gl" && !saidas.some((s) => s.user_id === p.user_id)).map((p) => p.user_id);
  const clientes = linhas.filter((l) => l.gestores.includes(sai) && l.gestores.length === 1)
    .map((l) => { const p = pesoCliente(l); return { id: l.client_id, peso: p.normal, classe: p.classe }; });
  const { itens } = distribuir(clientes, ficam.filter((id) => quantos(id) < MAX_CLIENTES).map((id) => ({ user_id: id, carga: cargaDe(id, linhas) })));
  return { ficam, clientes: clientes.length, itens };
}
