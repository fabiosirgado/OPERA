import { useEffect, useRef } from "react";
import { sb } from "../../supabase.js";
import { mountDashboard } from "./dashboard.js";
import { mountAcessos, mountGestao } from "./gestao.js";
import { mountBanco } from "./banco.js";
import { mountDocumentos } from "./documentos.js";
import { mountMatches } from "./MatchesAdmin.jsx";
import "./admin.css";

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
    const pages = nivel === "total" ? { gestao: mountGestao, documentos: mountDocumentos, banco: mountBanco, matches: (el) => mountMatches(el, (id, client) => matchRef.current?.(id, client)), acessos: mountAcessos } : {};
    const dash = mountDashboard(box.current, { load, nivel, pages, onOpenLead: (id) => openRef.current?.(id) });
    return () => dash.destroy();
  }, [nivel]);

  return <div ref={box} />;
}
