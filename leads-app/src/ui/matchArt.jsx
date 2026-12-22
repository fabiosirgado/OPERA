// Ilustrações e ícones dos matches (desenho aprovado).
const base = { width: "100%", height: "100%", viewBox: "0 0 350 190", preserveAspectRatio: "xMidYMax slice", "aria-hidden": true };
const R = ({ x, y, w, h, f }) => <rect x={x} y={y} width={w} height={h} fill={f} />;
const AZ = "#2F6BFF", NA = "#0B1530";

const Predio = () => (
  <svg {...base}><R x={0} y={0} w={350} h={190} f="#CFE0FF" /><R x={18} y={96} w={70} h={94} f="#A9C5FF" /><R x={268} y={80} w={64} h={110} f="#A9C5FF" />
    <R x={106} y={34} w={138} h={156} f="#fff" /><R x={106} y={26} w={138} h={10} f={NA} />
    {[52, 92, 132].flatMap((y) => [122, 162, 202].map((x) => (x === 162 && y === 132 ? null : <R key={`${x}${y}`} x={x} y={y} w={26} h={24} f={x === 162 && y === 92 ? "#FFC23D" : AZ} />)))}
    <R x={160} y={138} w={30} h={52} f={NA} />{[76, 116].flatMap((y) => [118, 198].map((x) => <R key={`${x}${y}`} x={x} y={y} w={34} h={4} f={NA} />))}</svg>
);
const Moradia = () => (
  <svg {...base}><R x={0} y={0} w={350} h={190} f="#D6EFE3" /><R x={0} y={160} w={350} h={30} f="#8CCFB0" />
    <circle cx="52" cy="112" r="30" fill="#5FB48D" /><R x={48} y={120} w={8} h={46} f={NA} /><R x={98} y={88} w={160} h={82} f="#fff" /><path d="M84 92L178 32l94 60z" fill={NA} />
    <R x={118} y={108} w={36} h={30} f={AZ} /><R x={204} y={108} w={36} h={30} f="#FFC23D" /><R x={164} y={112} w={30} h={58} f={AZ} />
    <circle cx="308" cy="126" r="22" fill="#5FB48D" /><R x={305} y={132} w={6} h={34} f={NA} /></svg>
);
const Compradores = () => (
  <svg {...base}><R x={0} y={0} w={350} h={190} f="#FFE3A6" /><circle cx="128" cy="84" r="28" fill={NA} /><path d="M74 190c2-46 24-66 54-66s52 20 54 66z" fill={NA} />
    <circle cx="218" cy="92" r="26" fill={AZ} /><path d="M168 190c2-42 22-60 50-60s48 18 50 60z" fill={AZ} /></svg>
);
export const Arte = ({ c }) => (c.lado === "procura" ? <Compradores /> : c.tipo === "moradia" ? <Moradia /> : <Predio />);
export { Moradia };

const P = {
  voltar: <path d="M15 5l-7 7l7 7" />, certo: <path d="M5 12.500l4.500 4.500L19 7.500" />, x: <path d="M6 6l12 12M18 6L6 18" />, seta: <path d="M5 12h14M13 6l6 6l-6 6" />, abrir: <path d="M9 5l7 7l-7 7" />,
  cadeado: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  casa: <><path d="M4 11l8-7l8 7v9H4z" /><path d="M10 20v-6h4v6" /></>, pessoa: <><circle cx="12" cy="8" r="4" /><path d="M4 20c1-4.500 4-6 8-6s7 1.500 8 6" /></>,
  conversa: <path d="M4 5h16v11H10l-5 4v-4H4z" />, lista: <path d="M5 7h14M5 12h14M5 17h9" />, menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  coracao: <path d="M12 20s-7.500-4.600-7.500-10A4.300 4.300 0 0 1 12 7.200A4.300 4.300 0 0 1 19.500 10c0 5.400-7.500 10-7.500 10z" />,
  telefone: <path d="M6 3h3l2 5l-2.500 1.500a11 11 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z" />,
};
export const Ic = ({ n, s = 22, w = 2 }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[n]}</svg>;
