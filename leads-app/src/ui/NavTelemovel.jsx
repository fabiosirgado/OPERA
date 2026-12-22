import { Ic } from "./matchArt.jsx";

// Barra de baixo no telemóvel, só para clientes com os matches ligados.
export const NavTelemovel = ({ view, novos = {}, onGo, semMenu }) => (
  <nav className="mnav" aria-label="Principal">{[["pipeline", "lista", "Leads"], ["matches", "coracao", "Matches"], ["conversa", "conversa", "Conversas"], ...(semMenu ? [] : [["menu", "menu", "Menu"]])].map(([k, i, l]) => (
    <button key={k} type="button" className={view === k ? "on" : ""} aria-current={view === k ? "page" : undefined} onClick={() => onGo(k)}><Ic n={i} />{l}{novos[k] > 0 && <span className="ubadge">{novos[k]}</span>}</button>))}</nav>
);
