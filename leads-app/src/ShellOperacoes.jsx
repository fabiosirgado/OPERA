import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { sb } from "./supabase.js";
import { initials } from "./lib/format.js";
import { FUNCOES } from "./lib/equipaTextos.js";
import { equipaMeuAcesso } from "./lib/equipaApi.js";
import { forgetDevice } from "./lib/push.js";
import AppSetup from "./ui/AppSetup.jsx";
import VersaoNova from "./ui/VersaoNova.jsx";

const EquipaOpera = lazy(() => import("./screens/equipa/EquipaOpera.jsx"));
const Ponto = lazy(() => import("./screens/equipa/Ponto.jsx"));
const ClientesOperacoes = lazy(() => import("./screens/equipa/ClientesOperacoes.jsx"));
const ITEMS = [["equipa-opera", "Equipa"], ["clientes", "Clientes e acessos"]];

// App de quem entra pela ficha com o nível Operações, sem papel no Leads. Não pede leads, conversas nem matches:
// a base de dados também não lhos dá.
export default function ShellOperacoes({ access }) {
  const { profile } = access;
  const [acesso, setAcesso] = useState(access.equipa);
  const [view, setView] = useState("equipa-opera");
  const [abrir, setAbrir] = useState(null);
  // Acesso retirado entretanto: recarrega, e a entrada volta a verificar tudo. Uma falha de rede não faz nada.
  const refrescar = useCallback(() => { equipaMeuAcesso().then((a) => (a?.gere ? setAcesso(a) : window.location.reload()), () => {}); }, []);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") refrescar(); }, 60_000);
    return () => clearInterval(t);
  }, [refrescar]);
  // Avisos: ?equipa=<separador>, no link do email ou ao tocar na notificação com a app aberta.
  useEffect(() => {
    const abre = (search) => { const tab = new URLSearchParams(search).get("equipa"); if (tab) { setView("equipa-opera"); setAbrir({ tab }); } };
    if (window.location.search) { abre(window.location.search); window.history.replaceState(null, "", window.location.pathname); }
    const onMessage = (e) => { if (e.data?.type === "abrir") abre(new URL(e.data.url).search); };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => navigator.serviceWorker?.removeEventListener("message", onMessage);
  }, []);

  return (
    <div className="app">
      <VersaoNova />
      <nav className="side" aria-label="Menu principal">
        <div className="brand"><b>OPERA</b><span>Leads</span></div>
        {acesso.tem_ficha && <Suspense fallback={null}><Ponto funcao={acesso.funcao} /></Suspense>}
        <div className="nav">
          {ITEMS.map(([k, label]) => (
            <button key={k} type="button" className={view === k ? "on" : ""} aria-current={view === k ? "page" : undefined} onClick={() => { setView(k); refrescar(); }}>
              {label}{k === "equipa-opera" && acesso.por_aprovar > 0 && <span className="badge" title="Por aprovar">{acesso.por_aprovar}</span>}
            </button>
          ))}
        </div>
        <div className="ubox">
          <div className="who">
            <span className="av">{initials(profile.full_name || profile.email)}</span>
            <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
              <b style={{ fontSize: 13 }}>{profile.full_name || profile.email}</b><small>{FUNCOES[acesso.funcao]}</small>
            </div>
          </div>
          <AppSetup />
          <button type="button" onClick={() => forgetDevice().finally(() => sb.auth.signOut())}>Terminar sessão</button>
        </div>
      </nav>
      <main>
        <Suspense fallback={<div className="sub" style={{ padding: 24 }}>A carregar…</div>}>
          {view === "equipa-opera" && <EquipaOpera me={profile.id} acesso={acesso} onMudou={refrescar} abrir={abrir} />}
          {view === "clientes" && <ClientesOperacoes me={profile.id} />}
        </Suspense>
      </main>
    </div>
  );
}
