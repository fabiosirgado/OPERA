// Matches: tudo passa por funções no servidor, que decidem o que cada cliente pode ver.
import { sb, SUPABASE_URL } from "../supabase.js";
import { sessionEnded } from "./api.js";

const rpc = async (name, args) => {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw error;
  return data;
};

export const matchEstado = (client = null) => rpc("match_estado", { p_client: client });
export const matchLista = (vista, client = null, lead = null) => rpc("match_lista", { p_vista: vista, p_client: client, p_lead: lead });
export const matchVer = (id, client = null) => rpc("match_ver", { p_match: id, p_client: client });
export const matchResponder = (id, sim, motivo = null) => rpc("match_responder", { p_match: id, p_sim: sim, p_motivo: motivo });
export const matchMarcar = (id, passo, valor = null) => rpc("match_marcar", { p_match: id, p_passo: passo, p_valor: valor });
export const matchTelefone = (telefone) => rpc("match_telefone_guardar", { p_telefone: telefone });
export const matchMensagens = (id, client = null) => rpc("match_mensagens_ver", { p_match: id, p_client: client });
export const matchEnviar = (id, texto) => rpc("match_mensagem_enviar", { p_match: id, p_texto: texto });

export const perfisLead = (lead) => rpc("match_perfis_lead", { p_lead: lead });
export const perfilLeadGuardar = (lead, lado, p) => rpc("match_perfil_lead_guardar", { p_lead: lead, p_lado: lado, p });
export const carteira = (client = null) => rpc("match_carteira", { p_client: client });
export const carteiraGuardar = (p, id = null, client = null) => rpc("match_carteira_guardar", { p, p_id: id, p_client: client });
export const carteiraImportar = (linhas, client = null) => rpc("match_carteira_importar", { p_linhas: linhas, p_client: client });
export const carteiraApagar = (id, client = null) => rpc("match_carteira_apagar", { p_id: id, p_client: client });

export const matchEmFalta = (client = null) => rpc("match_em_falta", { p_client: client });
export const matchPainel = (de = null, ate = null) => rpc("match_painel", { p_de: de, p_ate: ate });
export const matchClienteDefinir = (c) => rpc("match_cliente_definir", { p_client: c.id, p: {
  ativo: c.ativo, tipo: c.tipo, rede: c.rede, acesso: c.acesso, mensalidade: c.mensalidade, valido_ate: c.valido_ate, recebe_referencias: c.recebe_referencias, zonas_texto: c.zonas_texto,
} });
export const matchConfigGuardar = (c) => rpc("match_config_guardar", { p_rede: c.rede_ligada, p_limite: c.limite_diario, p_horas: c.horas_resposta, p_match_valor: c.match_investidor_valor, p_referencia_valor: c.referencia_valor });

export const referencias = (client = null) => rpc("match_referencias_lista", { p_client: client });
export const referir = (lead, autorizado) => rpc("match_referir", { p_lead: lead, p_autorizado: autorizado });
export const referirRetirar = (lead) => rpc("match_referir_retirar", { p_lead: lead });
export const referenciaResponder = (id, sim, valor = null) => rpc("match_referencia_responder", { p_id: id, p_sim: sim, p_valor: valor });

// Leitura das notas antigas pela IA (só admin): poucas leads de cada vez, o ecrã repete até acabar.
export async function matchLerNotas() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return sessionEnded();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/leads-cloudtalk`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ action: "match_notas" }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || "Não foi possível ler as notas.");
  return body;
}
