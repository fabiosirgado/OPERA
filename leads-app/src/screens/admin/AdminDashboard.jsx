import { useEffect, useRef } from "react";
import { sb } from "../../supabase.js";
import { mountDashboard } from "./dashboard.js";
import { mountAcessos, mountGestao } from "./gestao.js";
import { mountBanco } from "./banco.js";
import { mountCalendario } from "./calendario.js";
import { mountDocumentos } from "./documentos.js";
import { mountMatches } from "./MatchesAdmin.jsx";
import "./admin.css";

// Dados do separador Calendário: prestações (sem contratos cancelados), custos, comissões e o último saldo registado.
async function dadosCalendario() {
  const [pags, custos, saldo, admin] = await Promise.all([
    sb.from("opera_pagamentos").select("numero,valor,data_prevista,data_pagamento,estado,c:opera_contratos!inner(cliente,estado)").neq("estado", "cancelado"),
    sb.from("opera_custos").select("descricao,tipo,valor_mensal,inicio,fim,dia_pagamento"),
    sb.from("opera_saldo").select("valor,data").order("data", { ascending: false }).order("created_at", { ascending: false }).limit(1),
    sb.rpc("opera_admin_dados", { p_inicio: null, p_fim: null }),
  ]);
  const erro = pags.error || custos.error || saldo.error;
  if (erro) throw erro;
  return {
    pagamentos: pags.data.filter((p) => p.c.estado !== "cancelado").map((p) => ({ ...p, cliente: p.c.cliente })),
    custos: custos.data,
    // Comissões da Ana por período (26 a 25). Se esta parte falhar, o calendário abre na mesma, sem comissões.
    comissoes: (admin.error ? [] : admin.data?.ana_controlo || []).map((r) => ({ nome: "Ana", fim: r.fim, fechado: r.fechado, valor: r.fechado ? r.comissao_garantida : r.comissao_prevista })),
    saldo: saldo.data[0] ? { data: saldo.data[0].data, valor: Number(saldo.data[0].valor) } : null,
  };
}

// Dashboard Admin: KPIs comerciais, financeiros e de operação da própria OPERA.
// Só aparece a quem está em opera_admin_acessos; o servidor volta a verificar o nível em cada pedido.
export default function AdminDashboard({ nivel, onOpenLead, onOpenMatch }) {
  const box = useRef(null);
  const openRef = useRef(onOpenLead);
  openRef.current = onOpenLead;
  const matchRef = useRef(onOpenMatch);
  matchRef.current = onOpenMatch;

  useEffect(() => {
    const load = async (inicio, fim) => {
      const [dados, metas] = await Promise.all([
        sb.rpc("opera_admin_dados", { p_inicio: inicio, p_fim: fim }),
        nivel === "total" ? sb.rpc("opera_admin_metas", { p_ano: 2027 }) : Promise.resolve({ data: null }),
      ]);
      if (dados.error) throw dados.error;
      // As metas não bloqueiam o resto do painel: se falharem, o bloco fica com "—".
      return { ...(dados.data || {}), ...(metas.error ? {} : metas.data || {}) };
    };
    const pages = nivel === "total" ? { calendario: (el) => mountCalendario(el, dadosCalendario), gestao: mountGestao, documentos: mountDocumentos, banco: mountBanco, matches: (el) => mountMatches(el, (id, client) => matchRef.current?.(id, client)), acessos: mountAcessos } : {};
    const dash = mountDashboard(box.current, { load, nivel, pages, onOpenLead: (id) => openRef.current?.(id) });
    return () => dash.destroy();
  }, [nivel]);

  return <div ref={box} />;
}
