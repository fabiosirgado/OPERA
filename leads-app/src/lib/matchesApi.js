// Matches: tudo passa por funções no servidor, que decidem o que cada cliente pode ver.
import { sb } from "../supabase.js";

const rpc = async (name, args) => {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw error;
  return data;
};

// "Ver como o cliente": a equipa OPERA usa os ecrãs do cliente, mas nada do que lá carrega é gravado.
let soVer = false;
export const definirSoVer = (v) => { soVer = v; };
const gravar = async (name, args) => {
  if (soVer) throw new Error("Estás só a ver como o cliente. Nada ficou gravado.");
  return rpc(name, args);
};

export const matchEstado = (client = null) => rpc("match_estado", { p_client: client });
export const matchConversas = (client = null) => rpc("match_conversas", { p_client: client });
export const matchConversasEquipa = () => rpc("match_conversas_equipa", {});
export const redeEntrar = () => gravar("match_rede_entrar", {}).then(() => true);
export const matchEquipa = () => rpc("match_equipa", {});
export const matchLista = (vista, client = null, lead = null) => rpc("match_lista", { p_vista: vista, p_client: client, p_lead: lead });
export const matchVer = (id, client = null) => rpc("match_ver", { p_match: id, p_client: client });
export const matchResponder = (id, sim, motivo = null) => gravar("match_responder", { p_match: id, p_sim: sim, p_motivo: motivo });
export const matchMarcar = (id, passo, valor = null) => gravar("match_marcar", { p_match: id, p_passo: passo, p_valor: valor });
export const matchTelefone = (telefone) => gravar("match_telefone_guardar", { p_telefone: telefone });
export const matchMensagens = (id, client = null) => rpc("match_mensagens_ver", { p_match: id, p_client: client });
export const matchEnviar = (id, texto) => gravar("match_mensagem_enviar", { p_match: id, p_texto: texto });

export const perfisLead = (lead) => rpc("match_perfis_lead", { p_lead: lead });
export const perfilLeadGuardar = (lead, lado, p) => rpc("match_perfil_lead_guardar", { p_lead: lead, p_lado: lado, p });
export const carteira = (client = null) => rpc("match_carteira", { p_client: client });
export const carteiraGuardar = (p, id = null, client = null) => gravar("match_carteira_guardar", { p, p_id: id, p_client: client });
export const carteiraImportar = (linhas, client = null) => gravar("match_carteira_importar", { p_linhas: linhas, p_client: client });
export const carteiraApagar = (id, client = null) => gravar("match_carteira_apagar", { p_id: id, p_client: client });

export const matchEmFalta = (client = null) => rpc("match_em_falta", { p_client: client });
export const matchPainel = (de = null, ate = null) => rpc("match_painel", { p_de: de, p_ate: ate });
export const matchPainelRede = (de = null, ate = null) => rpc("match_painel_rede", { p_de: de, p_ate: ate });
export const matchClienteDefinir = (c) => rpc("match_cliente_definir", { p_client: c.id, p: {
  ativo: c.ativo, em_revisao: c.em_revisao, tipo: c.tipo, rede: c.rede, acesso: c.acesso, mensalidade: c.mensalidade, valido_ate: c.valido_ate, recebe_referencias: c.recebe_referencias, zonas_texto: c.zonas_texto,
} });
export const matchConfigGuardar = (c) => rpc("match_config_guardar", { p_rede: c.rede_ligada, p_limite: c.limite_diario, p_horas: c.horas_resposta, p_match_valor: c.match_investidor_valor, p_referencia_valor: c.referencia_valor });

export const referencias = (client = null) => rpc("match_referencias_lista", { p_client: client });
export const referir = (lead, autorizado) => rpc("match_referir", { p_lead: lead, p_autorizado: autorizado });
export const referirRetirar = (lead) => rpc("match_referir_retirar", { p_lead: lead });
export const referenciaResponder = (id, sim) => gravar("match_referencia_responder", { p_id: id, p_sim: sim });

// Leitura das notas pela IA (só admin): arranca no servidor e devolve quantas leads faltam.
export const matchLerNotas = (arrancar = true) => rpc("match_ler_notas", { p_arrancar: arrancar });
