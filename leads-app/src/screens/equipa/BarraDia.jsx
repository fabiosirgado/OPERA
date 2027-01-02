import { horaDe } from "./Ponto.jsx";

export const TIPOS = { trabalho: "No Leads", atividade: "Atividade do calendário", fora_leads: "Trabalho fora do Leads", pausa: "Pausa", almoco: "Almoço" };
const ms = (t) => new Date(t).getTime();

// O dia numa só barra. manual: quem marca com botões, onde "No Leads" passa a "Trabalho".
export default function BarraDia({ intervalos, manual }) {
  if (!intervalos.length) return <div className="empty">Sem registo neste dia.</div>;
  const de = ms(intervalos[0].inicio), ate = ms(intervalos.at(-1).fim), pct = (t) => ((ms(t) - de) / (ate - de)) * 100;
  const nome = (t) => (manual && t === "trabalho" ? "Trabalho" : TIPOS[t]);
  // Horas certas, sem encostar às pontas.
  const passo = 3_600_000 * (ate - de > 6 * 3_600_000 ? 2 : 1), marcas = [];
  for (let t = Math.ceil(de / passo) * passo; t < ate; t += passo) if (pct(t) > 12 && pct(t) < 88) marcas.push(t);
  return (
    <div>
      <div className="eq-legenda eq-leg-dia">{Object.keys(TIPOS).filter((t) => intervalos.some((i) => i.tipo === t)).map((t) => <span key={t}><i className={`eq-dia ${t}`} />{nome(t)}</span>)}</div>
      <div className="eq-barradia">{intervalos.map((i) => (
        <div key={i.inicio} className={`eq-dia ${i.tipo}`} style={{ left: `${pct(i.inicio)}%`, width: `${pct(i.fim) - pct(i.inicio)}%` }} role="img"
          aria-label={`${nome(i.tipo)}, ${horaDe(i.inicio)} a ${horaDe(i.fim)}`} title={`${nome(i.tipo)}, ${horaDe(i.inicio)} a ${horaDe(i.fim)}${i.descricao ? `: ${i.descricao}` : ""}`} />
      ))}</div>
      <div className="eq-horas"><span style={{ left: 0 }}>{horaDe(de)}</span>{marcas.map((t) => <span key={t} className="m" style={{ left: `${pct(t)}%` }}>{horaDe(t)}</span>)}<span style={{ right: 0 }}>{horaDe(ate)}</span></div>
    </div>
  );
}
