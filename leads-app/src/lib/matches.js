// Matches: nomes, formatos e leitura do Excel dos imóveis. Sem ligação ao servidor, para se poder testar.
export const TIPOS = { apartamento: "Apartamento", moradia: "Moradia", terreno: "Terreno", predio: "Prédio", comercial: "Espaço comercial", outro: "Outro" };
export const FORCA = { forte: "Match forte", provavel: "Match provável", explorar: "A explorar" };
export const EXTRAS = ["garagem", "elevador", "varanda", "terraço", "jardim", "piscina", "arrecadação", "rés do chão", "remodelado"];
export const MOTIVOS = ["Preço longe", "Zona errada", "Já não está disponível", "Não é a tipologia", "Outro motivo"];

const eur = new Intl.NumberFormat("pt-PT", { maximumFractionDigits: 0, useGrouping: "always" });
export const euros = (n) => (n == null ? "" : `${eur.format(Number(n))} €`);

// "T3 · Apartamento"
export const oQue = (c) => [c.tipologia, c.tipo ? TIPOS[c.tipo] : null].filter(Boolean).join(" · ") || "Imóvel por definir";
export const precoTexto = (c) => (c.preco == null ? "Valor por confirmar" : c.lado === "oferta" ? euros(c.preco) : `até ${euros(c.preco)}`);

// "295 mil €", "1,1 milhões €". Valores que não são certos aos milhares mostram-se inteiros.
export function valorCurto(n) {
  const v = Number(n);
  if (v >= 1e6 && v % 1e4 === 0) return v === 1e6 ? "1\u00a0milhão\u00a0€" : `${String(v / 1e6).replace(".", ",")}\u00a0milhões\u00a0€`;
  return v >= 1e4 && v % 1000 === 0 ? `${v / 1000}\u00a0mil\u00a0€` : euros(v);
}
// Numa casa: "Pede 295 mil €" se é nossa, "Cerca de 295 mil €" se é da rede. Numa procura: "Até 400 mil €".
export const precoFrase = (c) => (c.preco == null ? "Valor por confirmar"
  : `${c.lado === "procura" ? "Até" : c.nome ? "Pede" : "Cerca de"} ${valorCurto(c.preco)}${c.negocio === "arrendamento" ? " por mês" : ""}`);
// "T3 em Miraflores", "Moradia T4 em Parede", "Procura T2 em Oeiras e mais 2 zonas".
export function tituloDe(c) {
  const zonas = (c.zona || "").split(" · ").filter(Boolean).map((z) => z.split(",")[0]);
  const tipo = !c.tipo || c.tipo === "apartamento" ? (c.tipologia ? "" : c.lado === "oferta" ? "Casa" : "casa") : c.lado === "oferta" ? TIPOS[c.tipo] : TIPOS[c.tipo].toLowerCase();
  const onde = zonas.length ? ` em ${zonas[0]}${zonas.length > 1 ? ` e mais ${zonas.length - 1} ${zonas.length === 2 ? "zona" : "zonas"}` : ""}` : "";
  return `${c.lado === "procura" ? "Procura " : ""}${[tipo, c.tipologia].filter(Boolean).join(" ")}${onde}`;
}
export const tipoDeCasa = (c) => [c.tipo ? TIPOS[c.tipo] : null, c.tipologia].filter(Boolean).join(" ") || "Imóvel por definir";
export const primeiroNome = (n) => String(n || "").trim().split(/\s+/)[0] || "";
// Em que ponto está um match aceite, e a cor da etiqueta.
export function estadoMatch(m, agora = Date.now()) {
  if (m.negocio) return ["Negócio fechado", "ok"];
  if (m.negocio === false) return ["Não deu negócio", "cinza"];
  if (m.visita) return ["Visita feita", "azul"];
  if (m.visita_marcada_em) return ["Visita marcada", "ok"];
  if (m.aceite_em && agora - new Date(m.aceite_em) > 7 * 864e5 && !m.contacto_em) return ["Parado", "laranja"];
  return m.contacto_em || m.conversa ? ["Em conversa", "azul"] : ["Aceite", "ok"];
}
// "hoje às 16:20", "ontem", "12 dez"
export function quando(d, agora = new Date()) {
  if (!d) return "";
  const x = new Date(d), dia = (y) => y.toDateString();
  if (dia(x) === dia(agora)) return `hoje às ${x.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" })}`;
  return dia(x) === dia(new Date(agora - 864e5)) ? "ontem" : `a ${x.toLocaleDateString("pt-PT", { day: "numeric", month: "short" })}`;
}

// Junta os matches por casa. A lista já vem do melhor para o pior, por isso as casas e os compradores ficam por essa ordem.
export function porCasa(list) {
  const casas = new Map();
  for (const m of list) { const k = m.casa ?? m.id; if (!casas.has(k)) casas.set(k, []); casas.get(k).push(m); }
  return [...casas].map(([id, matches]) => ({ id, casa: matches[0].oferta, matches }));
}

// Horas que faltam para o match expirar.
export function faltam(expira, agora = Date.now()) {
  if (!expira) return "";
  const h = Math.floor((new Date(expira) - agora) / 3600e3);
  if (h < 1) return "menos de 1 hora";
  return h === 1 ? "1 hora" : h < 48 ? `${h} horas` : `${Math.floor(h / 24)} dias`;
}

const limpo = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
const COLUNAS = {
  titulo: ["titulo", "imovel", "referencia", "ref", "nome", "designacao"],
  zonas_texto: ["zona", "localidade", "freguesia", "localizacao", "concelho"],
  tipologia: ["tipologia", "quartos"],
  tipo: ["tipo", "natureza"],
  preco: ["preco", "valor", "pvp"],
  ligacao: ["link", "ligacao", "url", "anuncio"],
  extras: ["extras", "caracteristicas"],
  negocio: ["negocio", "finalidade"],
};
// "299.500,00 €", "299 500", 299500
export function numero(v) {
  if (typeof v === "number") return v > 0 ? v : null;
  let s = String(v ?? "").replace(/[^\d.,]/g, "");
  if (/[.,]\d{1,2}$/.test(s)) s = s.slice(0, s.search(/[.,]\d{1,2}$/));
  s = s.replace(/[.,]/g, "");
  return Number(s) > 0 ? Number(s) : null;
}
const tipoDe = (v) => {
  const t = limpo(v);
  if (/apart|andar|flat|estudio/.test(t)) return "apartamento";
  if (/morad|casa|vivenda|villa/.test(t)) return "moradia";
  if (/terr|lote/.test(t)) return "terreno";
  if (/predio/.test(t)) return "predio";
  if (/loja|escrit|armaz|comerc/.test(t)) return "comercial";
  return null;
};

// Linhas do Excel (objetos com os nomes das colunas) para imóveis. A zona junta localidade, freguesia e concelho.
export function linhasDeImoveis(rows) {
  return rows.map((row) => {
    const get = {};
    for (const [h, v] of Object.entries(row)) {
      const n = limpo(h);
      const campo = Object.keys(COLUNAS).find((k) => COLUNAS[k].some((s) => n === s || n.startsWith(`${s} `)));
      if (!campo || v === "" || v == null) continue;
      get[campo] = campo === "zonas_texto" && get[campo] ? `${get[campo]}, ${v}` : get[campo] ?? v;
    }
    const q = String(get.tipologia ?? "").match(/\d+/);
    return {
      titulo: get.titulo ? String(get.titulo) : null, zonas_texto: get.zonas_texto ? String(get.zonas_texto) : null,
      quartos_min: q ? Number(q[0]) : null, tipo: tipoDe(get.tipo ?? get.titulo), preco: numero(get.preco),
      ligacao: /^https?:\/\//i.test(String(get.ligacao ?? "")) ? String(get.ligacao).trim() : null,
      extras: String(get.extras ?? "").split(/[,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean),
      negocio: /arrend/.test(limpo(get.negocio)) ? "arrendamento" : "venda",
    };
  }).filter((r) => r.zonas_texto || r.titulo || r.preco);
}
