import { useState } from "react";
import Calendario from "./Calendario.jsx";
import EspacoPessoal from "./EspacoPessoal.jsx";
import Faltas from "./Faltas.jsx";
import HorasRegras from "./HorasRegras.jsx";
import Ferias from "./Ferias.jsx";
import VisaoGeral from "./VisaoGeral.jsx";
import "./equipa.css";

// Módulo Equipa. A gestão (admin e nível Operações) vê os separadores todos; um colaborador vê O meu espaço e o Calendário.
const GESTAO = [["geral", "Visão geral"], ["calendario", "Calendário"], ["ferias", "Férias"], ["ponto", "Ponto e faltas"], ["documentos", "Documentos"],
  ["pessoas", "Pessoas"], ["regras", "Horas a mais, saídas e regras"]];
const COLABORADOR = [["espaco", "O meu espaço"], ["calendario", "Calendário"]];

export default function EquipaOpera({ me, acesso, onMudou }) {
  const tabs = acesso.gere ? [...GESTAO, ...(acesso.tem_ficha ? [COLABORADOR[0]] : [])] : COLABORADOR;
  const [tab, setTab] = useState(tabs[0][0]);
  const geral = tab === "geral" || tab === "pessoas";
  const pills = (
    <div className="pills" role="group" aria-label="Separadores da Equipa">
      {tabs.map(([k, t]) => <button key={k} type="button" className={`pill ${tab === k ? "on" : ""}`} aria-pressed={tab === k} onClick={() => setTab(k)}>{t}</button>)}
    </div>
  );
  if (acesso.gere && geral) return <VisaoGeral me={me} admin={acesso.admin} pills={pills} verPessoas={tab === "pessoas"} onTab={setTab} onMudou={onMudou} />;
  if (acesso.gere && tab === "ferias") return <Ferias admin={acesso.admin} me={me} pills={pills} onMudou={onMudou} />;
  if (acesso.gere && tab === "ponto") return <Faltas admin={acesso.admin} me={me} pills={pills} onMudou={onMudou} />;
  if (acesso.gere && tab === "regras") return <HorasRegras admin={acesso.admin} me={me} pills={pills} onMudou={onMudou} />;
  if (tab === "calendario") return <Calendario me={me} gere={acesso.gere} pills={pills} />;
  if (tab === "espaco" && acesso.tem_ficha) return <EspacoPessoal me={me} acesso={acesso} pills={pills} onMudou={onMudou} />;
  return (
    <>
      <div className="top"><div><h1>{tabs.find(([k]) => k === tab)[1]}</h1></div></div>
      {pills}
      <div className="panel"><div className="empty" style={{ padding: 0 }}>Em construção.</div></div>
    </>
  );
}
