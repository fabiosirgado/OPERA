// Separador "Calendário" do Dashboard Admin (só nível total): o que há a receber (prestações) e a pagar (custos)
// em cada dia do mês, com o saldo previsto. Não grava nada: lê opera_pagamentos, opera_custos e opera_saldo.
// As datas andam sempre em texto AAAA-MM-DD para não dependerem do fuso horário.

const eur = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); Object.assign(e, props); kids.forEach((k) => k != null && e.append(k)); return e; };
const p2 = (n) => String(n).padStart(2, "0");
const iso = (ano, mes, dia) => `${ano}-${p2(mes)}-${p2(dia)}`;
const dataPT = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
const diasNoMes = (ano, mes) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();
const diaSemana = (s) => (new Date(s + "T00:00:00Z").getUTCDay() + 6) % 7; // 0 = segunda
export const hojeISO = () => { const d = new Date(); return iso(d.getFullYear(), d.getMonth() + 1, d.getDate()); };

// Último dia útil do mês (segunda a sexta; não conta feriados).
export function ultimoDiaUtil(ano, mes) {
  let d = diasNoMes(ano, mes);
  while (diaSemana(iso(ano, mes, d)) > 4) d -= 1;
  return d;
}

// Dia em que um custo mensal sai num dado mês: 0 = último dia útil, 1 a 31 = dia fixo, vazio = dia em que o custo começou.
export function dataDoCusto(c, ano, mes) {
  if (c.tipo === "pontual") return c.inicio;
  const regra = c.dia_pagamento == null ? Number(c.inicio.slice(8, 10)) : Number(c.dia_pagamento);
  const dia = regra === 0 ? ultimoDiaUtil(ano, mes) : Math.min(regra, diasNoMes(ano, mes));
  return iso(ano, mes, dia);
}

// Movimentos de um mês: prestações (recebidas na data em que entraram, por receber na data prevista) e custos.
export function movimentosDoMes(ano, mes, { pagamentos = [], custos = [], comissoes = [] }, hoje = hojeISO()) {
  const pref = `${ano}-${p2(mes)}`;
  const out = [];
  for (const p of pagamentos) {
    if (p.estado === "cancelado") continue;
    const pago = p.estado === "pago";
    const data = pago ? (p.data_pagamento || p.data_prevista) : p.data_prevista;
    if (!data || !data.startsWith(pref)) continue;
    out.push({ data, tipo: "receber", valor: Number(p.valor) || 0, nome: p.cliente || "Cliente", detalhe: `Prestação ${p.numero}`, estado: pago ? "recebido" : data < hoje ? "atrasado" : "previsto" });
  }
  for (const c of custos) {
    const data = dataDoCusto(c, ano, mes);
    if (!data.startsWith(pref)) continue;
    if (c.tipo !== "pontual" && (data < c.inicio || (c.fim && data > c.fim))) continue;
    // Salário (último dia útil) de quem entra a meio do mês: no 1.º mês só conta os dias desde a entrada.
    const dias = diasNoMes(ano, mes), d0 = Number(c.inicio.slice(8, 10));
    const parcial = c.tipo !== "pontual" && Number(c.dia_pagamento) === 0 && c.dia_pagamento != null && c.inicio.startsWith(pref) && d0 > 1;
    const valor = (Number(c.valor_mensal) || 0) * (parcial ? (dias - d0 + 1) / dias : 1);
    out.push({ data, tipo: "pagar", valor: Math.round(valor * 100) / 100, nome: c.descricao, detalhe: c.tipo === "pontual" ? "Custo pontual" : parcial ? `1.º mês: proporcional desde ${dataPT(c.inicio)} (${dias - d0 + 1} de ${dias} dias)` : "Custo mensal", estado: data < hoje ? "passado" : "previsto" });
  }
  // Comissões comerciais: o período fecha a 25 e a comissão sai com o salário desse mês (último dia útil).
  // Período fechado = comissão sobre o que já foi recebido; período aberto = previsão com as prestações por receber.
  for (const k of comissoes) {
    if (!k.fim || !k.fim.startsWith(pref) || !(Number(k.valor) > 0)) continue;
    const data = iso(ano, mes, ultimoDiaUtil(ano, mes));
    out.push({ data, tipo: "pagar", valor: Number(k.valor), nome: `Comissões: ${k.nome || "comercial"}`, detalhe: `Período até ${dataPT(k.fim)}${k.fechado ? "" : " · previsão, só sobre o que for recebido"}`, estado: data < hoje ? "passado" : "previsto" });
  }
  return out.sort((a, b) => a.data.localeCompare(b.data) || a.tipo.localeCompare(b.tipo) || b.valor - a.valor);
}

// Saldo previsto no fim de cada dia, de hoje até ao fim do mês pedido. Parte do último saldo registado e junta:
// o que já entrou depois desse registo, o que falta receber (o atrasado conta como a entrar hoje) e os custos depois do registo.
export function saldoPrevisto(ano, mes, dados, hoje = hojeISO()) {
  const s = dados.saldo;
  const fimMes = iso(ano, mes, diasNoMes(ano, mes));
  if (!s || fimMes < hoje) return null;
  const mov = [];
  for (const p of dados.pagamentos || []) {
    if (p.estado === "pago") { if (p.data_pagamento && p.data_pagamento > s.data) mov.push([p.data_pagamento, Number(p.valor) || 0]); }
    else if (p.estado === "pendente" && p.data_prevista) mov.push([p.data_prevista < hoje ? hoje : p.data_prevista, Number(p.valor) || 0]);
  }
  let [a, m] = [Number(s.data.slice(0, 4)), Number(s.data.slice(5, 7))];
  while (a < ano || (a === ano && m <= mes)) {
    for (const x of movimentosDoMes(a, m, { custos: dados.custos, comissoes: dados.comissoes }, hoje)) if (x.data > s.data) mov.push([x.data, -x.valor]);
    m += 1; if (m > 12) { m = 1; a += 1; }
  }
  const inicio = `${ano}-${p2(mes)}` === hoje.slice(0, 7) ? hoje : iso(ano, mes, 1);
  const dias = [];
  for (let d = Number(inicio.slice(8, 10)); d <= diasNoMes(ano, mes); d += 1) {
    const dia = iso(ano, mes, d);
    dias.push({ data: dia, saldo: Math.round(mov.reduce((t, [quando, v]) => (quando <= dia ? t + v : t), Number(s.valor) || 0) * 100) / 100 });
  }
  const minimo = dias.reduce((lo, x) => (x.saldo < lo.saldo ? x : lo), dias[0]);
  return { dias, fim: dias[dias.length - 1].saldo, minimo };
}

const curto = (v) => (Math.abs(v) >= 1000 ? (v / 1000).toLocaleString("pt-PT", { maximumFractionDigits: 1 }) + "k" : String(Math.round(v)));

export function mountCalendario(box, load) {
  box.innerHTML = "";
  const h = hojeISO();
  let ano = Number(h.slice(0, 4)), mes = Number(h.slice(5, 7)), dados = null, escolhido = null;
  const titulo = el("h2", { className: "cal-mes" });
  const ant = el("button", { className: "op-x", textContent: "‹", title: "Mês anterior" }); ant.setAttribute("aria-label", "Mês anterior");
  const seg = el("button", { className: "op-x", textContent: "›", title: "Mês seguinte" }); seg.setAttribute("aria-label", "Mês seguinte");
  const agora = el("button", { className: "op-x", textContent: "Hoje" });
  const tiles = el("div", { className: "op-tiles" });
  const grelha = el("div", { className: "cal-grid" });
  const detalhe = el("div", { className: "cal-det" });
  const nota = el("p", { className: "note", style: "margin:12px 0 0" });
  box.append(tiles, el("div", { className: "op-card" },
    el("div", { className: "cal-top" }, titulo, el("div", { className: "cal-leg" }, el("span", { className: "pg", textContent: "A pagar" }), el("span", { className: "rc", textContent: "A receber" })), el("div", { className: "cal-nav" }, ant, agora, seg)),
    grelha, detalhe, nota));

  const tile = (lbl, val, sub, cls) => el("div", { className: "op-tile" }, el("div", { className: "lbl", textContent: lbl }), el("div", { className: "val" + (cls ? " " + cls : ""), textContent: val }), el("div", { className: "sub", textContent: sub }));

  function mostraDia(dia, lista) {
    escolhido = dia;
    grelha.querySelectorAll(".cal-dia").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.dia === dia)));
    if (!lista.length) { detalhe.replaceChildren(el("div", { className: "vazio", textContent: `Nada a pagar nem a receber a ${dataPT(dia)}.` })); return; }
    const ROT = { recebido: "recebido", atrasado: "em atraso", previsto: "previsto", passado: "já saiu" };
    detalhe.replaceChildren(el("h3", { textContent: `Dia ${dataPT(dia)}` }), ...lista.map((x) => el("div", { className: "item" },
      el("div", { className: "grow" }, el("b", { textContent: x.nome }), el("span", { className: "tag" + (x.estado === "atrasado" ? " warn" : ""), textContent: ROT[x.estado] }), el("div", { className: "muted", textContent: x.detalhe })),
      el("b", { className: x.tipo === "receber" ? "cal-pos" : "cal-neg", textContent: (x.tipo === "receber" ? "+" : "−") + eur.format(x.valor) }))));
  }

  function render() {
    titulo.textContent = `${MESES[mes - 1]} ${ano}`;
    if (!dados) return;
    const mov = movimentosDoMes(ano, mes, dados, h);
    const soma = (f) => mov.filter(f).reduce((t, x) => t + x.valor, 0);
    const prev = saldoPrevisto(ano, mes, dados, h);
    const porReceber = soma((x) => x.tipo === "receber" && x.estado !== "recebido");
    const atraso = soma((x) => x.estado === "atrasado");
    tiles.replaceChildren(
      tile("A receber no mês", eur.format(soma((x) => x.tipo === "receber")), `${eur.format(soma((x) => x.estado === "recebido"))} já recebidos · ${eur.format(porReceber)} por receber${atraso ? ` (${eur.format(atraso)} em atraso)` : ""}`, "op-good"),
      tile("A pagar no mês", eur.format(soma((x) => x.tipo === "pagar")), `${eur.format(soma((x) => x.tipo === "pagar" && x.estado === "previsto"))} ainda por sair`, "op-bad"),
      tile("Saldo previsto no fim do mês", prev ? eur.format(prev.fim) : "—", dados.saldo ? `A partir do saldo de ${eur.format(dados.saldo.valor)} registado a ${dataPT(dados.saldo.data)}` : "Regista um saldo em Pagamentos e contratos", prev && prev.fim < 0 ? "op-bad" : ""),
      tile("Dia mais apertado", prev ? eur.format(prev.minimo.saldo) : "—", prev ? `Saldo mais baixo do mês, a ${dataPT(prev.minimo.data)}` : "Só para o mês atual e seguintes", prev && prev.minimo.saldo < 0 ? "op-bad" : ""));

    const porDia = new Map();
    mov.forEach((x) => porDia.set(x.data, [...(porDia.get(x.data) || []), x]));
    const saldos = new Map((prev?.dias || []).map((x) => [x.data, x.saldo]));
    const cells = ["S", "T", "Q", "Q", "S", "S", "D"].map((d) => el("div", { className: "cal-h", textContent: d }));
    for (let i = 0; i < diaSemana(iso(ano, mes, 1)); i += 1) cells.push(el("div"));
    for (let d = 1; d <= diasNoMes(ano, mes); d += 1) {
      const dia = iso(ano, mes, d), lista = porDia.get(dia) || [];
      const rec = lista.filter((x) => x.tipo === "receber"), pag = lista.filter((x) => x.tipo === "pagar");
      const b = el("button", { className: "cal-dia" + (dia === h ? " hoje" : "") + (dia < h ? " antes" : "") }, el("span", { className: "n", textContent: String(d) }));
      b.dataset.dia = dia;
      if (rec.length) b.append(el("span", { className: "chip rc" + (rec.some((x) => x.estado === "atrasado") ? " atraso" : ""), textContent: "+" + curto(rec.reduce((t, x) => t + x.valor, 0)) }));
      if (pag.length) b.append(el("span", { className: "chip pg", textContent: "−" + curto(pag.reduce((t, x) => t + x.valor, 0)) }));
      if (saldos.has(dia) && lista.length) b.title = `Saldo previsto no fim do dia: ${eur.format(saldos.get(dia))}`;
      b.addEventListener("click", () => mostraDia(dia, lista));
      cells.push(b);
    }
    grelha.replaceChildren(...cells);
    const abre = escolhido && escolhido.startsWith(`${ano}-${p2(mes)}`) ? escolhido : (mov.find((x) => x.data >= h) || mov[0])?.data;
    if (abre) mostraDia(abre, porDia.get(abre) || []); else detalhe.replaceChildren(el("div", { className: "vazio", textContent: "Nada a pagar nem a receber neste mês." }));
    nota.textContent = "A receber: prestações dos contratos (as recebidas aparecem no dia em que entraram; as em atraso contam no saldo como se entrassem hoje). A pagar: os custos registados, no dia de pagamento de cada um, e as comissões da Ana, que saem com o salário do mês em que o período fecha. Não inclui impostos, Segurança Social nem o bónus trimestral, a não ser que estejam registados como custo.";
  }

  const muda = (n) => { mes += n; if (mes < 1) { mes = 12; ano -= 1; } if (mes > 12) { mes = 1; ano += 1; } escolhido = null; render(); };
  ant.addEventListener("click", () => muda(-1));
  seg.addEventListener("click", () => muda(1));
  agora.addEventListener("click", () => { ano = Number(h.slice(0, 4)); mes = Number(h.slice(5, 7)); escolhido = null; render(); });

  let vivo = true;
  render();
  grelha.replaceChildren(el("div", { className: "vazio", textContent: "A carregar…" }));
  load().then((d) => { if (vivo) { dados = d; render(); } })
    .catch((e) => { if (vivo) grelha.replaceChildren(el("div", { className: "vazio", textContent: e?.message || "Não foi possível carregar." })); });
  return () => { vivo = false; };
}
