// Dados do módulo Equipa. As leituras passam pelo RLS; o que o RLS não dá (nomes, primeiro sinal do dia, número de
// clientes) vem de funções equipa_* no servidor, que voltam a verificar quem chama.
import { sb } from "../supabase.js";
import { atividadeNoDia, diaUtil, diasExtra, emLisboa, somaDias } from "./equipa.js";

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
  const [config, fichas, pessoasHoje, ferias, faltas, horas, meses, atividades, convidados, filhos] = await Promise.all([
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
      ferias: ferias.filter((f) => minha(f) && (f.estado === "pedido" || (admin && f.estado === "excecao_pendente"))),
      faltas: faltas.filter((f) => minha(f) && f.estado === "por_decidir"),
      horas: horas.filter(minha),
    },
    confirmados: new Set(meses.map((m) => m.user_id)),
    atividades: atividades.filter((a) => atividadeNoDia(a, hoje)).map((a) => ({ ...a, convidados: convidados.filter((c) => c.atividade_id === a.id) }))
      .sort((a, b) => emLisboa(a.inicio).hora.localeCompare(emLisboa(b.inicio).hora)),
  };
}

// ---------- Clientes e acessos (nível Operações)
export const equipaClientes = () => must(sb.rpc("equipa_clientes"));
export const equipaClienteUtilizadores = (id) => must(sb.rpc("equipa_cliente_utilizadores", { p_client: id }));
export const equipaCriarCliente = ({ nome, cor, alias }) => must(sb.rpc("equipa_criar_cliente", { p_nome: nome, p_cor: cor, p_alias: alias }));
