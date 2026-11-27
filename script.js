"use strict";

const Calendar = (() => {
  const pad = value => String(value).padStart(2, "0");
  const key = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
  const today = () => `${key(new Date())}-${pad(new Date().getDate())}`;
  const date = (month, day = 1) => new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, day, 12);
  const shift = (month, count) => {
    const result = date(month);
    result.setMonth(result.getMonth() + count);
    return key(result);
  };
  const days = month => date(shift(month, 1), 0).getDate();
  const format = month => {
    const label = date(month).toLocaleDateString("es-CO", { month: "long", year: "numeric" });
    return label.charAt(0).toUpperCase() + label.slice(1);
  };
  return { key, today, date, shift, days, format, current: () => key(new Date()), pad };
})();

const Ledger = (() => {
  const sum = (items, read) => items.reduce((total, item) => total + read(item), 0);
  const empty = (key = Calendar.current()) => ({
    version: 1, salary: 0, limit: 0, recurring: [], goals: [], debts: [], active: key,
    months: { [key]: { salary: 0, limit: 0, emergency: 0, automatic: 0, contributions: {}, entries: [] } }
  });
  const fromFund = entry => entry.funding === "reserve" && entry.kind === "extra" && entry.category === "Emergencias";
  const withdrawals = month => sum(month.entries.filter(fromFund), entry => entry.amount);
  const fundChange = month => month.emergency + month.automatic - withdrawals(month);
  const reserve = (state, through = state.active) =>
    sum(Object.entries(state.months).filter(([key]) => key <= through), ([, month]) => fundChange(month));
  function deposits(month, key) {
    if (month.deposits) return month.deposits;
    return month.emergency ? [{ name: "Aporte del mes", date: key + "-01", amount: month.emergency }] : [];
  }
  function journal(month, key) {
    const rows = [
      ...deposits(month, key),
      ...month.entries.filter(fromFund).map(e => ({ name: e.name, date: e.date, amount: -e.amount, entryId: e.id }))
    ];
    rows.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
    if (month.automatic) rows.push({ name: "Sobrante al cierre", date: key + "-" + Calendar.days(key), amount: month.automatic });
    return rows;
  }
  function verifyFund(state) {
    let balance = 0;
    for (const key of Object.keys(state.months).sort()) {
      for (const row of journal(state.months[key], key)) {
        balance += row.amount;
        if (balance < 0) throw Error("El fondo no tiene saldo suficiente en la fecha del movimiento. Revisa la fecha o el valor.");
      }
    }
  }
  function closeMonth(month) {
    month.automatic = 0;
    const result = totals(month);
    month.automatic = Math.max(0, Math.min(month.limit - result.expenses, result.balance));
    month.summary = totals(month);
  }
  function remove(state, key, id, stopRecurring) {
    const month = state.months[key];
    if (!month || !records(month, key).some(e => e.id === id)) throw Error("Este movimiento ya se eliminó.");
    if (id === "salary") {
      month.salary = 0;
      if (stopRecurring) state.salary = 0;
    } else {
      month.entries = month.entries.filter(e => e.id !== id);
      if (stopRecurring) state.recurring = state.recurring.filter(e => e.id !== id);
    }
    if (key < state.active) closeMonth(month);
    verifyFund(state);
  }
  function totals(month) {
    const income = month.salary + sum(month.entries.filter(e => e.kind === "income"), e => e.amount);
    const expenses = sum(month.entries.filter(e => e.kind !== "income"), e => e.amount);
    const goals = sum(Object.values(month.contributions), n => n);
    const emergency = fundChange(month);
    return { income, expenses, goals, emergency, savings: goals + emergency, balance: income - expenses - goals - emergency };
  }
  const goalTotal = (state, id, through = state.active) =>
    sum(Object.entries(state.months).filter(([key]) => key <= through), ([, m]) => m.contributions[id] || 0);
  function contribute(state, month, goal, previous) {
    const amount = Math.min(goal.monthly, Math.max(0, goal.target - goalTotal(state, goal.id, previous)));
    month.contributions[goal.id] = amount;
  }
  function advance(state, until = Calendar.current()) {
    while (state.active < until) {
      const previous = state.active;
      const month = state.months[previous];
      closeMonth(month);
      const next = Calendar.shift(previous, 1);
      const entries = state.recurring.map(item => ({ ...item, date: next + "-01" }));
      const fresh = { salary: state.salary, limit: state.limit, emergency: 0, automatic: 0, contributions: {}, entries };
      state.goals.forEach(goal => contribute(state, fresh, goal, previous));
      state.months[next] = fresh;
      state.active = next;
    }
    return state;
  }
  function records(month, key) {
    const entries = [...month.entries];
    if (month.salary > 0) entries.unshift({ kind: "income", name: "Salario mensual", category: "Salario", amount: month.salary, date: key + "-01", id: "salary" });
    return entries.reverse().sort((a, b) => b.date.localeCompare(a.date));
  }
  function demo() {
    const current = Calendar.current();
    const start = Calendar.shift(current, -2);
    const state = empty(start);
    state.salary = 4800000;
    state.limit = 3200000;
    state.debts.push({ id: "sample-computer", name: "Computador", total: 1800000, count: 6, first: start + "-" + Calendar.days(start), start });
    state.goals = [{ id: "travel", name: "Viaje de vacaciones", target: 4500000, monthly: 300000, start }];
    const samples = [
      [1, "fixed", "Arriendo", "Arriendo", 1100000], [2, "extra", "Mercado del mes", "Alimentación", 245000],
      [4, "extra", "Cena con amigos", "Salidas", 85000], [6, "income", "Diseño freelance", "Freelance", 650000],
      [8, "fixed", "Internet de casa", "Mensualidades", 95000], [10, "extra", "Transporte", "Transporte", 65000],
      [12, "extra", "Compra de mercado", "Alimentación", 145000], [14, "income", "Proyecto adicional", "Freelance", 300000],
      [16, "fixed", "Suscripción de música", "Suscripciones", 25000], [18, "extra", "Salida de fin de semana", "Salidas", 130000],
      [20, "income", "Venta de escritorio", "Ventas", 180000], [22, "extra", "Supermercado", "Alimentación", 125000],
      [24, "extra", "Café con amigos", "Salidas", 45000], [26, "fixed", "Cuota del gimnasio", "Mensualidades", 85000]
    ];
    for (let i = 0; i < 3; i++) {
      const key = Calendar.shift(start, i);
      advance(state, key);
      const month = state.months[key];
      Object.assign(month, { salary: state.salary, limit: state.limit, emergency: 150000, contributions: { travel: 300000 } });
      const end = key === current ? new Date().getDate() : Calendar.days(key);
      month.entries = samples.filter(([d]) => d <= end).map(([d, kind, name, category, amount], index) =>
        ({ id: "sample-" + index, kind, name, category, amount, date: key + "-" + Calendar.pad(d) }));
      if (i < 2) month.entries.push({ id: "sample-payment-" + i, debtId: "sample-computer", name: "Pago de Computador", kind: "fixed", category: "Pago de deuda", amount: 300000, date: key + "-" + Calendar.days(key) });
      if (i === 2 && end >= 3) month.entries.push({ id: "sample-emergency", name: "Reparación urgente", date: key + "-03", kind: "extra", category: "Emergencias", funding: "reserve", amount: 80000 });
    }
    return state;
  }
  return { empty, totals, advance, records, demo, goalTotal, contribute, reserve, fromFund, deposits, journal, verifyFund, remove, withdrawals };
})();

const Debts = (() => {
  const monthNumber = key => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7));
  function overview(source, key) {
    const paidById = new Map();
    for (const [month, record] of Object.entries(source.months)) {
      if (month > key) continue;
      for (const entry of record.entries) {
        if (entry.debtId) paidById.set(entry.debtId, (paidById.get(entry.debtId) || 0) + entry.amount);
      }
    }
    return source.debts.filter(d => d.start <= key).map(debt => {
      const paid = paidById.get(debt.id) || 0;
      const base = Math.floor(debt.total / debt.count);
      const extra = debt.total % debt.count;
      // Distribute whole pesos across installments, with the extra pesos paid first.
      const accumulated = n => base * n + Math.min(n, extra);
      const firstGroup = accumulated(extra);
      const completed = paid < firstGroup ? Math.floor(paid / (base + 1)) : extra + Math.floor((paid - firstGroup) / base);
      const scheduled = Math.max(0, Math.min(debt.count, monthNumber(key) - monthNumber(debt.first) + 1));
      const remaining = debt.total - paid;
      const nextMonth = remaining ? Calendar.shift(debt.first.slice(0, 7), completed) : null;
      const nextDate = nextMonth && nextMonth + "-" + Calendar.pad(Math.min(Number(debt.first.slice(-2)), Calendar.days(nextMonth)));
      return {
        debt, paid, remaining, completed, nextDate,
        nextAmount: remaining ? accumulated(completed + 1) - paid : 0,
        due: Math.max(0, accumulated(scheduled) - paid)
      };
    });
  }
  function alertText(rows, balance, date) {
    const due = rows.reduce((total, row) => total + row.due, 0);
    if (!due) return "";
    const overdue = rows.some(row => row.nextDate && row.nextDate < date);
    const shortage = due - Math.max(0, balance);
    if (!overdue && shortage <= 0) return "";
    const status = overdue ? "Tienes cuotas vencidas." : "Tienes cuotas pendientes este mes.";
    return status + (shortage > 0 ? ` Faltan ${money(shortage)} para cubrir los ${money(due)} pendientes.` : ` Quedan ${money(due)} por pagar hasta fin de mes.`);
  }
  return { overview, alertText };
})();

const Storage = (() => {
  const key = "nexo.finanzas.v1";
  const exampleKey = "nexo.ejemplo.v1";
  function latest(storageKey = key) {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const state = JSON.parse(raw);
    if (state?.version !== 1 || !state.months?.[state.active] || !Array.isArray(state.goals) || !Array.isArray(state.recurring)) throw Error("No se pudo leer el registro guardado.");
    state.debts ??= [];
    if (state.active < Calendar.current()) save(Ledger.advance(state), storageKey);
    return state;
  }
  const save = (state, storageKey = key) => localStorage.setItem(storageKey, JSON.stringify(state));
  return { key, exampleKey, latest, save };
})();

const Icons = (() => {
  const paths = {
    card: '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M2 9h20M6 15h4"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',
    moon: '<path d="M20 14A8.5 8.5 0 0 1 10 4a8.5 8.5 0 1 0 10 10Z"/>',
    trash: '<path d="M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    exchange: '<path d="M3 7h16m-4-4 4 4-4 4M21 17H5m4-4-4 4 4 4"/>',
    savings: '<path d="M4 10c0-4 4-6 8-6l3 1 4-2v5l2 2v5l-3 1-1 4h-3l-1-2H9l-1 2H5l-1-5-2-2v-3zM9 7h4"/><circle cx="17" cy="10" r=".7"/>',
    history: '<path d="M3 10a9 9 0 1 1 1.5 7M3 4v6h6m3-3v6l4 2"/>',
    user: '<circle cx="12" cy="8.4" r="3.4"/><path d="M5 20a7 7 0 0 1 14 0"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>',
    down: '<path d="m6 9 6 6 6-6"/>', plus: '<path d="M12 5v14M5 12h14"/>',
    wallet: '<path d="M20 8V6a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h14v10H6a3 3 0 0 1-3-3V7"/><path d="M21 12h-5v5h5z"/>',
    in: '<path d="m4 16 6-6 4 4 7-9m-6 0h6v6"/>', out: '<path d="m3 7 7 7 4-4 7 8m-6 0h6v-6"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5zm-9 9 9 5 9-5m-18 5 9 5 9-5"/>',
    edit: '<path d="m4 16 12-12a2 2 0 0 1 4 4L8 20l-5 1 1-5zm10-10 4 4"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>', bag: '<rect x="4" y="7" width="16" height="14" rx="2"/><path d="M8 8V6a4 4 0 0 1 8 0v2"/>',
    coffee: '<path d="M3 9h13v5a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zm13 1h2a3 3 0 0 1 0 6h-2M3 22h15M7 3v3m4-3v3"/>',
    home: '<path d="m2 11 10-8 10 8m-17-2v12h14V9m-10 12v-8h6v8"/>',
    shield: '<path d="m12 3 8 3v6c0 5-5 8-8 10-3-2-8-5-8-10V6l8-3z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    travel: '<path d="m21 3-5 17-4-8-9-4 18-5zm-9 9 9-9"/>', brief: '<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V4h8v3M3 12q9 5 18 0"/>'
  };
  return name => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
})();

const $ = id => document.getElementById(id);
const esc = value => String(value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
const integer = new Intl.NumberFormat("es-CO");
const money = n => (n < 0 ? "−$" : "$") + integer.format(Math.abs(n));
const short = n => Math.abs(n) >= 1000000 ? (n / 1000000).toLocaleString("es-CO", { maximumFractionDigits: 1 }) + " M" : Math.abs(n) >= 1000 ? (n / 1000).toLocaleString("es-CO", { maximumFractionDigits: 0 }) + " mil" : integer.format(n);
const badge = (icon, color, cls = "row-icon") => `<span class="${cls} ${color}">${Icons(icon)}</span>`;
const edit = (action, label) => `<button class="icon-button" data-action="${action}" aria-label="${label}" title="${label}">${Icons("edit")}</button>`;
const linkButton = (action, label) => `<button class="text-btn" data-action="${action}">${label}</button>`;
let state, demo, selectedMonth, storageProblem = "";
let chartMode = "Saldo", filter = "Todos", editorMode = "", editorMonth = "";
let removal = null;
const viewKey = "nexo.vista.v1";
function restoreView() {
  try {
    const view = JSON.parse(localStorage.getItem(viewKey));
    if (!view) return;
    if (Object.hasOwn(state.months, view.month)) selectedMonth = view.month;
    if (["Saldo", "Ingresos", "Gastos"].includes(view.series)) chartMode = view.series;
    if (["Todos", "Ingresos", "Gastos fijos", "Gastos extras"].includes(view.filter)) filter = view.filter;
  } catch { /* Defaults keep the panel usable if preferences are unavailable. */ }
}
function saveView() {
  try {
    const month = selectedMonth === state.active ? null : selectedMonth;
    localStorage.setItem(viewKey, JSON.stringify({month, series:chartMode, filter}));
  } catch { toast("No se pudieron guardar las preferencias de vista."); }
}
function reloadData() {
  try {
    state = Storage.latest();
    demo = !state;
    if (demo) state = Storage.latest(Storage.exampleKey) || Ledger.demo();
    storageProblem = "";
  } catch {
    storageProblem = "No se pudo acceder a tus datos guardados. Revisa el almacenamiento de este navegador.";
    demo = true;
    state = Ledger.demo();
  }
  if (!state.months[selectedMonth]) selectedMonth = state.active;
}
function terrain() {
  const curves = Array.from({ length: 26 }, (_, i) => {
    const x = i * 5;
    return `<path d="M ${30 + x} -24 C ${145 + x} 9 ${-46 + x} 62 ${42 + x} 97 S ${95 + x} 131 ${50 + x} 169"/>`;
  }).join("");
  return `<svg class="terrain" viewBox="0 0 180 150" preserveAspectRatio="none" fill="none" stroke="#6b8d4e" stroke-width=".78" aria-hidden="true">${curves}</svg>`;
}
function metric(label, value, foot, color, icon, texture = false) {
  return `<article class="metric ${texture ? "balance" : ""}"><div class="metric-head">${badge(icon, color, "metric-icon")}${label}</div><strong>${money(value)}</strong><span class="meta">${foot}</span>${texture ? terrain() : ""}</article>`;
}
function metrics(t) {
  return `<section class="metrics" aria-label="Indicadores mensuales">${metric("Saldo disponible", t.balance, "Después de gastos y ahorros", "lime", "wallet", true)}${metric("Ingresos del mes", t.income, "Salario e ingresos extras", "cyan", "in")}${metric("Gastos del mes", t.expenses, "Gastos fijos y extras", "coral", "out")}${metric("Ahorro del mes", t.savings, "Emergencias y metas", "purple", "layers")}</section>`;
}
function chart(month) {
  const chartColor = { Saldo: "var(--cyan)", Ingresos: "var(--lime)", Gastos: "var(--coral)" }[chartMode];
  return `<article class="panel"><div class="panel-head"><div><h2>Flujo de dinero</h2><p class="meta">Evolución diaria de tu dinero</p></div><div class="switch" aria-label="Serie del gráfico">${["Saldo", "Ingresos", "Gastos"].map(k => `<button data-series="${k}" aria-pressed="${k === chartMode}" class="${k === chartMode ? "selected" : ""}">${k}</button>`).join("")}</div></div><div class="chart-box" id="chart"></div><div class="chart-note"><i class="legend-dot" style="background:${chartColor}"></i>${chartMode === "Saldo" ? "Saldo disponible" : chartMode + " acumulados"}</div></article>`;
}
function drawChart() {
  const box = $("chart");
  if (!box) return;
  const month = state.months[selectedMonth];
  const days = Calendar.days(selectedMonth);
  const end = selectedMonth === Calendar.current() ? new Date().getDate() : days;
  let income = month.salary, expense = 0, emergency = 0;
  const fundRows = Ledger.journal(month, selectedMonth);
  const values = [];
  const goals = Object.values(month.contributions).reduce((a, b) => a + b, 0);
  for (let d = 1; d <= end; d++) {
    for (const item of month.entries.filter(e => Number(e.date.slice(-2)) === d)) {
      if (item.kind === "income") income += item.amount;
      else expense += item.amount;
    }
    emergency += fundRows.filter(row => Number(row.date.slice(-2)) === d).reduce((n, row) => n + row.amount, 0);
    values.push(chartMode === "Ingresos" ? income : chartMode === "Gastos" ? expense : income - expense - goals - emergency);
  }
  const w = Math.max(230, box.clientWidth), h = box.clientHeight, left = 52, right = w - 11, top = 12, bottom = h - 25;
  const lo = Math.min(...values), hi = Math.max(...values);
  const spread = Math.max(hi - lo, hi * 0.18, 1000);
  const rough = spread / 3;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].find(n => n * magnitude >= rough) || 10) * magnitude;
  const floor = Math.floor(lo / step) * step;
  const ceil = Math.max(floor + step * 3, Math.ceil(hi / step) * step);
  const x = d => left + (d - 1) * (right - left) / (days - 1);
  const y = v => bottom - (v - floor) * (bottom - top) / (ceil - floor);
  const points = values.map((v, i) => [x(i + 1), y(v)]);
  const line = points.map(([px, py], i) => (i ? "L" : "M") + px.toFixed(2) + " " + py.toFixed(2)).join(" ");
  const [lastX, lastY] = points.at(-1);
  const color = { Saldo: "var(--cyan)", Ingresos: "var(--lime)", Gastos: "var(--coral)" }[chartMode];
  const axis = Array.from({ length: Math.round((ceil - floor) / step) + 1 }, (_, i) => {
    const val = floor + i * step, py = y(val);
    return `<path d="M${left} ${py}H${right}" stroke="var(--line)" stroke-dasharray="3 5"/><text x="0" y="${py + 4}">${short(val)}</text>`;
  }).join("");
  const label = Calendar.date(selectedMonth).toLocaleDateString("es-CO", { month: "short" }).replace(".", "");
  box.innerHTML = `<svg class="chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${chartMode} al día ${end}: ${money(values.at(-1))}"><defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${color}" stop-opacity=".24"/><stop offset="100%" stop-color="${color}" stop-opacity=".01"/></linearGradient></defs>${axis}<path d="${line} L${lastX} ${bottom} H${left}Z" fill="url(#area)"/><path d="${line}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linejoin="round"/><circle cx="${lastX}" cy="${lastY}" r="4" fill="${color}" stroke="#191a1e" stroke-width="2"/>${[1, 6, 12, 18, 24, days].map(d => `<text x="${x(d)}" y="${h - 2}" text-anchor="${d === 1 ? "start" : d === days ? "end" : "middle"}">${d} ${label}</text>`).join("")}${points.map(([px, py], i) => `<circle cx="${px}" cy="${py}" r="7" fill="transparent"><title>${i + 1} ${label} · ${money(values[i])}</title></circle>`).join("")}</svg>`;
}
function budget(month, totals) {
  const pct = month.limit ? Math.round(totals.expenses / month.limit * 100) : 0;
  const available = month.limit - totals.expenses;
  const color = pct >= 90 ? "var(--coral)" : "var(--lime)";
  return `<article class="panel"><div class="panel-head"><div><h2>Límite de gastos</h2><p class="meta">Presupuesto mensual</p></div>${selectedMonth === state.active ? edit("limit", "Editar límite de gastos") : ""}</div>
    <div class="budget-body"><div class="ring"><svg viewBox="0 0 128 128" aria-hidden="true"><circle cx="64" cy="64" r="54" fill="none" stroke="#303333" stroke-width="12"/><circle cx="64" cy="64" r="54" fill="none" stroke="${color}" stroke-width="12" pathLength="100" stroke-dasharray="${Math.min(pct, 100)} 100" stroke-linecap="${pct ? "round" : "butt"}"/></svg><div class="ring-copy"><strong>${month.limit ? pct + "%" : "—"}</strong><span>del límite usado</span></div></div></div>
    <div class="budget-line"><i class="dot" style="background:${color}"></i>Gastado<strong>${money(totals.expenses)}</strong></div>
    <div class="budget-line"><i class="dot" style="background:#696b71"></i>${available < 0 ? "Exceso" : "Disponible"}<strong>${month.limit ? money(Math.abs(available)) : "—"}</strong></div>
    <div class="divider"></div><div class="limit-total">Límite mensual<b>${month.limit ? money(month.limit) : "Sin definir"}</b></div></article>`;
}
function deleteButton(entry) {
  return `<button type="button" class="icon-button delete-button" data-remove="${esc(entry.id)}" aria-label="Eliminar ${esc(entry.name)}" title="Eliminar movimiento">${Icons("trash")}</button>`;
}
function entryRow(entry) {
  const income = entry.kind === "income";
  const icon = income ? "brief" : ({ Salidas: "coffee", Arriendo: "home", Alimentación: "bag" }[entry.category] || "wallet");
  const color = income ? "cyan" : entry.kind === "fixed" ? "purple" : "coral";
  const day = Calendar.date(entry.date.slice(0, 7), Number(entry.date.slice(8))).toLocaleDateString("es-CO", { day: "numeric", month: "short" });
  return `<div class="row">${badge(Ledger.fromFund(entry) ? "shield" : icon, color)}<div class="row-main"><strong>${esc(entry.name)}</strong><small>${esc(entry.category)} · ${Ledger.fromFund(entry) ? "Retiro del fondo" : income ? "Ingreso" : entry.kind === "fixed" ? "Gasto fijo" : "Gasto extra"}</small></div><div class="row-amount"><strong class="${income ? "positive" : ""}">${income ? "+" : "−"}${money(entry.amount)}</strong><small>${day}</small></div>${deleteButton(entry)}</div>`;
}
function movements(month) {
  const list = Ledger.records(month, selectedMonth);
  const kinds = { "Ingresos": "income", "Gastos fijos": "fixed", "Gastos extras": "extra" };
  const filtered = list.filter(e => !kinds[filter] || e.kind === kinds[filter]);
  return `<section class="panel"><div class="panel-head"><h3>Registro de movimientos</h3>${selectedMonth === state.active ? linkButton("salary", "Editar salario") : ""}</div>
    <div class="filters">${["Todos", ...Object.keys(kinds)].map(k => `<button class="chip ${filter === k ? "active" : ""}" data-filter="${k}" aria-pressed="${filter === k}">${k}</button>`).join("")}</div>
    <div class="recent-list">${filtered.length ? filtered.map(entryRow).join("") : '<p class="empty">Todavía no hay movimientos en esta vista.</p>'}</div></section>`;
}
function goalRow(goal) {
  const saved = Ledger.goalTotal(state, goal.id, selectedMonth);
  const pct = Math.min(100, Math.floor(saved / goal.target * 100));
  return `<div class="goal purple"><div class="goal-top">${badge(goal.id === "travel" ? "travel" : "target", "purple")}<div><strong>${esc(goal.name)}</strong><small>${money(saved)} de ${money(goal.target)}</small></div><span class="goal-percent">${pct}%</span></div><div class="progress"><i style="width:${pct}%"></i></div><small>Aporte mensual de ${money(goal.monthly)}</small></div>`;
}
function fundHistory(month) {
  let balance = Ledger.reserve(state, Calendar.shift(selectedMonth, -1));
  const rows = Ledger.journal(month, selectedMonth).map(row => {
    balance += row.amount;
    const date = Calendar.date(selectedMonth, Number(row.date.slice(-2))).toLocaleDateString("es-CO", { day: "numeric", month: "short" });
    return `<div class="row">${badge(row.amount > 0 ? "in" : "out", row.amount > 0 ? "cyan" : "coral")}<div class="row-main"><strong>${esc(row.name)}</strong><small>${date} · ${row.entryId ? "Retiro por emergencia" : "Aporte al fondo"}</small></div><div class="row-amount"><strong class="${row.amount > 0 ? "positive" : ""}">${row.amount > 0 ? "+" : ""}${money(row.amount)}</strong><small>Saldo ${money(balance)}</small></div>${row.entryId ? deleteButton({ id: row.entryId, name: row.name }) : ""}</div>`;
  }).reverse();
  return `<section class="panel"><div class="panel-head"><div><h3>Movimientos del fondo</h3><p class="meta">${Calendar.format(selectedMonth)}</p></div></div>${rows.join("") || '<p class="empty">Este mes aún no hay aportes ni retiros.</p>'}</section>`;
}
function savings(month) {
  const goals = state.goals.filter(g => g.start <= selectedMonth);
  const balance = Ledger.reserve(state, selectedMonth);
  return `<div class="layout"><section class="panel"><div class="panel-head"><h3>Metas de ahorro</h3></div><div class="goals-list">${goals.length ? goals.map(goalRow).join("") : '<p class="empty">Crea una meta y elige cuánto ahorrar cada mes.</p>'}</div></section>
    <section class="panel fund-panel"><div class="panel-head"><h3>Fondo de emergencias</h3>${selectedMonth === state.active ? edit("emergency", "Editar aporte a emergencias") : ""}</div><strong class="savings-total">${money(balance)}</strong><p class="meta">Disponible en el fondo</p><div class="divider"></div><div class="budget-line">Aporte del mes<strong>${money(month.emergency)}</strong></div><div class="budget-line">Retiros del mes<strong>${money(Ledger.withdrawals(month))}</strong></div><div class="budget-line">Sobrante al cierre<strong>${money(month.automatic)}</strong></div>${selectedMonth === state.active ? '<div class="saving-actions"><button class="button" data-action="withdraw">Registrar retiro</button></div>' : ""}</section></div>${fundHistory(month)}`;
}
function history() {
  const keys = Object.keys(state.months).filter(key => key <= selectedMonth && state.months[key].summary).sort().reverse();
  if (!keys.length) return '<section class="panel"><h3>Cierres mensuales</h3><p class="empty">Aquí aparecerá el primer cierre cuando termine el mes.</p></section>';
  return keys.map(key => {
    const t = state.months[key].summary;
    return `<article class="panel history-item"><div class="panel-head"><h3>${Calendar.format(key)}</h3></div><div class="history-grid">${[["Ingresos", t.income], ["Gastos", t.expenses], ["Emergencias", t.emergency], ["Metas de ahorro", t.goals]].map(([label, n]) => `<div><span class="meta">${label}</span><strong>${money(n)}</strong></div>`).join("")}</div></article>`;
  }).join("");
}
function debtPage(rows, month, date) {
  const cards = rows.map(row => {
    const { debt, paid, remaining, completed, nextDate, nextAmount } = row;
    const percent = remaining ? Math.min(99, Math.floor(100 * (paid / debt.total))) : 100;
    const status = !remaining ? "Pagada" : nextDate < date ? "Cuota vencida" : "Próxima cuota";
    const dueDate = nextDate && Calendar.date(nextDate.slice(0, 7), Number(nextDate.slice(-2))).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" });
    return `<article class="goal purple"><div class="goal-top">${badge("card", "purple")}<div class="row-main"><strong>${esc(debt.name)}</strong><small>${completed} de ${debt.count} cuotas pagadas</small></div><span class="goal-percent">${percent}%</span></div>
      <div class="progress" role="progressbar" aria-label="Porcentaje pagado de ${esc(debt.name)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><i style="width:${percent}%"></i></div>
      <div class="budget-line">Pagado<strong>${money(paid)} de ${money(debt.total)}</strong></div><div class="budget-line">Pendiente<strong>${money(remaining)}</strong></div>
      <div class="budget-line">${status}${remaining ? ` · ${dueDate}<strong>${money(nextAmount)}</strong>` : ""}</div>
      ${remaining && selectedMonth === state.active ? `<div class="saving-actions"><button class="button" data-pay="${esc(debt.id)}">Registrar pago</button></div>` : ""}</article>`;
  });
  const payments = Ledger.records(month, selectedMonth).filter(e => e.debtId);
  return `<div class="layout"><section class="panel"><div class="panel-head"><h3>Progreso de pago</h3></div><div class="goals-list">${cards.join("") || '<p class="empty">Registra una deuda con su importe y número de cuotas.</p>'}</div></section>
    <section class="panel"><div class="panel-head"><div><h3>Pagos registrados</h3><p class="meta">${Calendar.format(selectedMonth)}</p></div></div><div class="recent-list">${payments.length ? payments.map(entryRow).join("") : '<p class="empty">Este mes aún no se han registrado pagos de deudas.</p>'}</div></section></div>`;
}
function render() {
  const month = state.months[selectedMonth], t = Ledger.totals(month);
  $("space-label").textContent = demo ? "Vista de ejemplo" : "Mi espacio";
  document.querySelector(".avatar").innerHTML = Icons("user");
  $("month-trigger").innerHTML = Icons("calendar") + Calendar.format(selectedMonth).replace(" de ", " ") + Icons("down");
  $("month-menu").innerHTML = Object.keys(state.months).sort().reverse().map(k => `<button data-month="${k}">${Calendar.format(k)}</button>`).join("");
  for (const button of document.querySelectorAll("[data-create]")) button.hidden = selectedMonth !== state.active;
  const alert = month.limit && t.expenses >= month.limit * .9 ? `Tus gastos alcanzaron el ${(t.expenses / month.limit * 100).toLocaleString("es-CO", { maximumFractionDigits: 1 })} % del límite mensual.` : "";
  const debts = Debts.overview(state, selectedMonth);
  const asOf = selectedMonth === state.active ? Calendar.today() : selectedMonth + "-" + Calendar.days(selectedMonth);
  const debtAlert = Debts.alertText(debts, t.balance, asOf);
  $("notice").textContent = [storageProblem, alert, debtAlert].filter(Boolean).join(" ");
  $("debt-notice").textContent = debtAlert;
  $("debt-notice").hidden = !debtAlert;
  $("notice").hidden = !$("notice").textContent;
  $("summary-body").innerHTML = metrics(t) + `<div class="layout">${chart(month)}${budget(month, t)}</div>`;
  $("movement-body").innerHTML = movements(month);
  $("savings-body").innerHTML = savings(month);
  $("debt-body").innerHTML = debtPage(debts, month, asOf);
  $("history-body").innerHTML = history();
  drawChart();
}
const Form = (() => {
  const amount = (name, label, value = "", min = 1) => `<label>${label}<input name="${name}" type="number" min="${min}" max="999999999999" step="1" inputmode="numeric" required value="${value}" placeholder="0"></label>`;
  const nameInput = (name, label, placeholder) => `<label>${label}<input name="${name}" required maxlength="70" placeholder="${placeholder}"></label>`;
  const options = rows => rows.map(([val, title]) => `<option value="${val}">${title}</option>`).join("");
  const categories = { fixed: ["Arriendo", "Suscripciones", "Mensualidades", "Créditos", "Otro"], extra: ["Salidas", "Emergencias", "Alimentación", "Transporte", "Otro"], income: ["Freelance", "Ventas", "Regalos", "Otro"] };
  const types = [["extra", "Gasto extra"], ["fixed", "Gasto fijo"], ["income", "Ingreso extra"], ["salary", "Salario mensual"]];
  const titles = { movement: "Nuevo movimiento", salary: "Salario mensual", limit: "Límite de gastos", emergency: "Aporte a emergencias", goal: "Nueva meta de ahorro", settings: "Configurar mis finanzas", withdraw: "Retiro por emergencia", remove: "Eliminar movimiento" };
  titles.debt = "Nueva deuda";
  titles.payment = "Registrar pago de cuota";
  let payment;
  let exampleOnly = false;
  function fundingFields() {
    return `<label id="funding-field" hidden>Pagar con<select name="funding" disabled><option value="reserve">Fondo de emergencias</option><option value="balance">Saldo disponible</option></select></label>`;
  }
  function movementFields(kind) {
    const live = demo ? Ledger.empty() : state;
    if (kind === "salary") return amount("amount", "Salario mensual (COP)", live.salary || "", 0) + '<p class="helper">Este salario se aplicará cada mes hasta que lo actualices.</p>';
    const date = Calendar.today();
    return nameInput("name", "Descripción", kind === "income" ? "Ej. Proyecto freelance" : "Ej. Compra de mercado") +
      `<label>Categoría<select name="category">${options(categories[kind].map(v => [v, v]))}</select></label>` +
      nameInput("custom", "Nombre de la categoría", "Ej. Educación").replace("<label>", '<label id="custom-label" hidden>').replace(" required", " disabled") +
      (kind === "extra" ? fundingFields() : "") +
      amount("amount", "Valor (COP)") + `<label>Fecha<input name="date" type="date" required min="${Calendar.current()}-01" max="${date}" value="${date}"></label>` +
      (kind === "fixed" ? '<label>Frecuencia<select name="recurrence"><option value="monthly">Repetir cada mes</option><option value="once">Solo este mes</option></select></label>' : "");
  }
  function open(mode, entry = null) {
    editorMode = mode;
    editorMonth = state.active;
    removal = mode === "remove" ? { key: selectedMonth, entry: { ...entry } } : null;
    payment = mode === "payment" ? entry : null;
    exampleOnly = demo && ["remove", "withdraw", "payment"].includes(mode);
    const live = demo && !exampleOnly ? Ledger.empty() : state;
    const month = live.months[live.active];
    let fields = "";
    if (mode === "debt") fields = nameInput("name", "Nombre de la deuda", "Ej. Computador") +
      amount("total", "Total pendiente (COP)") + amount("count", "Número de cuotas pendientes") +
      `<label>Primer vencimiento<input type="date" name="first" required value="${Calendar.today()}"></label><p class="helper">Las cuotas son mensuales. El saldo se descuenta cuando registras cada pago.</p>`;
    if (mode === "payment") fields = `<p class="helper">${esc(payment.debt.name)} · Cuota ${payment.completed + 1} de ${payment.debt.count}</p>
      <div class="budget-line">Valor a pagar<strong>${money(payment.nextAmount)}</strong></div><div class="budget-line">Saldo disponible<strong>${money(Ledger.totals(month).balance)}</strong></div>
      <p class="helper">El pago se registrará hoy como gasto fijo.</p>`;
    if (mode === "movement") fields = `<label>Tipo de movimiento<select name="kind">${options(types)}</select></label><div id="movement-inputs">${movementFields("extra")}</div>`;
    if (mode === "withdraw") fields = `<p class="helper">Disponible en el fondo <strong>${money(Ledger.reserve(live))}</strong></p>` +
      nameInput("name", "Motivo de la emergencia", "Ej. Reparación urgente") + amount("amount", "Valor del retiro (COP)") +
      `<label>Fecha del gasto<input name="date" type="date" required min="${live.active}-01" max="${Calendar.today()}" value="${Calendar.today()}"></label><p class="helper">Este retiro se registrará como gasto extra en la categoría Emergencias.</p>`;
    if (mode === "remove") {
      fields = `<p class="helper">¿Eliminar <strong>${esc(entry.name)}</strong> por <strong>${money(entry.amount)}</strong> de ${Calendar.format(selectedMonth).toLowerCase()}?</p>`;
      if (Ledger.fromFund(entry)) fields += '<p class="helper">El valor del retiro volverá al fondo de emergencias.</p>';
      if (entry.debtId) fields += '<p class="helper">El importe volverá a quedar pendiente en la deuda.</p>';
      if (entry.id === "salary" || live.recurring.some(e => e.id === entry.id)) fields += '<label>Repetición mensual<select name="scope"><option value="once">Eliminar solo este movimiento</option><option value="future">Eliminar y detener futuras repeticiones</option></select></label>';
    }
    if (mode === "settings" || mode === "salary") fields += amount("salary", "Salario mensual (COP)", live.salary || "", 0) + '<p class="helper">Se repite cada mes. Puedes actualizarlo si cambia tu sueldo.</p>';
    if (mode === "settings" || mode === "limit") fields += amount("limit", "Límite mensual de gastos (COP)", live.limit || "", mode === "settings" ? 0 : 1) + '<p class="helper">Recibirás una alerta al usar el 90 % del límite. Al cierre, el sobrante del presupuesto disponible pasa a emergencias.</p>';
    if (mode === "emergency") fields = amount("emergency", "Aporte de este mes (COP)", month.emergency, 0) + '<p class="helper">Este valor se descuenta del saldo y se define de nuevo cada mes.</p>';
    if (mode === "goal") fields = nameInput("name", "Nombre de la meta", "Ej. Mi computador") + amount("target", "Valor de la meta (COP)") + amount("monthly", "Aporte mensual (COP)") + '<p class="helper">El primer aporte se descuenta este mes. Los aportes terminan al alcanzar la meta.</p>';
    if (demo) fields = (exampleOnly ? '<p class="helper">Estás probando el registro de ejemplo.</p>' : '<p class="helper">Tu primer registro inicia tu espacio personal con saldo en cero y sin los datos de ejemplo.</p>') + fields;
    const submit = $("edit-form").querySelector('[type="submit"]');
    submit.textContent = { remove: "Eliminar", withdraw: "Registrar retiro", payment: "Confirmar pago" }[mode] || "Guardar";
    submit.classList.toggle("destructive", mode === "remove");
    $("dialog-title").textContent = titles[mode];
    $("fields").innerHTML = fields;
    $("form-error").textContent = "";
    $("editor").showModal();
    if (mode === "remove") $("editor").querySelector(".dialog-actions [data-action=close]").focus();
  }
  function update(target) {
    if (target.name === "kind") $("movement-inputs").innerHTML = movementFields(target.value);
    if (target.name === "category") {
      const custom = $("custom-label"), show = target.value === "Otro";
      custom.hidden = !show;
      custom.firstElementChild.disabled = !show;
      custom.firstElementChild.required = show;
      const funding = $("funding-field");
      if (funding) {
        funding.hidden = target.value !== "Emergencias";
        funding.querySelector("select").disabled = funding.hidden;
      }
    }
  }
  function apply(data, source) {
    const month = source.months[source.active];
    const get = k => String(data.get(k) || "").trim();
    const num = (k, min = 1) => {
      const input = get(k), n = Number(input);
      if (!input || !Number.isSafeInteger(n) || n < min || n > 999999999999) throw Error("Ingresa un valor válido en pesos enteros.");
      return n;
    };
    const label = k => { const v = get(k); if (!v) throw Error("Completa el nombre o la descripción."); return v.slice(0, 70); };
    const id = () => crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
    if (editorMode === "debt") {
      const total = num("total"), count = num("count"), first = get("first");
      if (count > total) throw Error("Cada cuota debe ser de al menos un peso. Revisa la cantidad de cuotas.");
      const key = first.slice(0, 7), day = Number(first.slice(8));
      if (!/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(first) || day < 1 || day > Calendar.days(key)) throw Error("Revisa la fecha del primer vencimiento.");
      source.debts.push({ id: id(), name: label("name"), total, count, first, start: source.active });
      return;
    }
    if (editorMode === "payment") {
      const current = Debts.overview(source, source.active).find(row => row.debt.id === payment.debt.id);
      if (!current?.remaining || current.paid !== payment.paid) throw Error("Los pagos de esta deuda cambiaron. Cierra la ventana y revisa el saldo.");
      if (Ledger.totals(month).balance < current.nextAmount) throw Error("Tu saldo disponible no alcanza para esta cuota. El pago sigue pendiente.");
      month.entries.push({
        id: id(), debtId: current.debt.id, name: "Pago de " + current.debt.name, date: Calendar.today(),
        kind: "fixed", category: "Pago de deuda", amount: current.nextAmount
      });
      return;
    }
    if (editorMode === "remove") {
      const { key, entry } = removal;
      const latest = Ledger.records(source.months[key], key).find(e => e.id === entry.id);
      if (latest?.amount !== entry.amount) throw Error("El movimiento cambió. Cierra la ventana y revisa el registro.");
      Ledger.remove(source, key, entry.id, get("scope") === "future");
      return;
    }
    if (editorMode === "settings" || editorMode === "salary") month.salary = source.salary = num("salary", 0);
    if (editorMode === "settings" || editorMode === "limit") month.limit = source.limit = num("limit", editorMode === "settings" ? 0 : 1);
    if (editorMode === "emergency") {
      const n = num("emergency", 0);
      if (n > Math.max(month.emergency, Ledger.totals(month).balance + month.emergency)) throw Error("El aporte supera tu saldo disponible.");
      const delta = n - month.emergency;
      if (delta) month.deposits = [...Ledger.deposits(month, source.active), { name: delta > 0 ? "Aporte al fondo" : "Ajuste del aporte", date: Calendar.today(), amount: delta }];
      month.emergency = n;
      Ledger.verifyFund(source);
    }
    if (editorMode === "goal") {
      const goal = { id: id(), name: label("name"), target: num("target"), monthly: num("monthly"), start: source.active };
      if (Math.min(goal.monthly, goal.target) > Ledger.totals(month).balance) throw Error("El primer aporte supera tu saldo. Registra un ingreso o reduce el aporte.");
      source.goals.push(goal);
      Ledger.contribute(source, month, goal, Calendar.shift(source.active, -1));
    }
    if (editorMode === "movement" || editorMode === "withdraw") {
      const withdrawal = editorMode === "withdraw";
      const kind = withdrawal ? "extra" : get("kind");
      if (kind === "salary") month.salary = source.salary = num("amount", 0);
      else {
        const date = get("date");
        const category = withdrawal ? "Emergencias" : get("category");
        if (!categories[kind]?.includes(category) || date.slice(0, 7) !== source.active || date > Calendar.today()) throw Error("Revisa la categoría y la fecha del movimiento.");
        const entry = { id: id(), kind, date, name: label("name"), amount: num("amount"), category: category === "Otro" ? label("custom") : category };
        if (withdrawal || get("funding") === "reserve") {
          if (kind !== "extra" || category !== "Emergencias") throw Error("Para retirar del fondo, selecciona la categoría Emergencias.");
          entry.funding = "reserve";
        }
        month.entries.push(entry);
        if (Ledger.fromFund(entry)) Ledger.verifyFund(source);
        if (kind === "fixed" && get("recurrence") === "monthly") source.recurring.push({ ...entry });
      }
    }
  }
  return { open, update, apply, get exampleOnly() { return exampleOnly; } };
})();

function toast(msg) {
  $("toast").textContent = msg;
  $("toast").hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $("toast").hidden = true, 3200);
}
function closeMenu() {
  $("month-menu").hidden = true;
  $("month-trigger").setAttribute("aria-expanded", "false");
}

function initScrollMotion() {
  const sections = Array.from(document.querySelectorAll(".scroll-section"));
  const atmosphere = document.querySelector(".atmosphere");
  const motion = matchMedia("(prefers-reduced-motion: no-preference)");
  let ranges = [], maxScroll = 0, frame = 0, measure = true;

  function draw() {
    frame = 0;
    const y = window.scrollY;
    if (measure) {
      // Measure the stationary section, never the children being transformed.
      const height = document.documentElement.clientHeight;
      maxScroll = Math.max(0, document.documentElement.scrollHeight - height);
      ranges = sections.map(section => {
        const top = section.getBoundingClientRect().top + y;
        return { section, start: top - height, end: Math.min(maxScroll, top - height * 0.52) };
      });
      measure = false;
    }
    for (const { section, start, end } of ranges) {
      if (y < start || y >= end || end <= start) {
        if (section.hasAttribute("data-entering")) {
          section.removeAttribute("data-entering");
          section.style.removeProperty("--depth");
        }
        continue;
      }
      const p = (y - start) / (end - start);
      // Ease to a flat, stationary surface when the section reaches reading height.
      const depth = 1 - p * p * (3 - 2 * p);
      section.style.setProperty("--depth", depth.toFixed(4));
      section.toggleAttribute("data-entering", true);
    }
    const progress = maxScroll ? Math.max(0, Math.min(1, y / maxScroll)) : 0;
    atmosphere.style.setProperty("--contour-offset", (-90 * progress).toFixed(2) + "px");
  }
  function schedule() {
    if (motion.matches && !frame) frame = requestAnimationFrame(draw);
  }
  function layoutChanged() {
    measure = true;
    schedule();
  }
  const observer = new ResizeObserver(layoutChanged);
  function configure() {
    if (motion.matches) {
      window.addEventListener("scroll", schedule, { passive: true });
      window.addEventListener("resize", layoutChanged);
      observer.observe(document.body);
      sections.forEach(section => observer.observe(section));
      layoutChanged();
    } else {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", layoutChanged);
      observer.disconnect();
      cancelAnimationFrame(frame);
      frame = 0;
      for (const section of sections) {
        section.removeAttribute("data-entering");
        section.style.removeProperty("--depth");
      }
      atmosphere.style.removeProperty("--contour-offset");
    }
  }
  motion.addEventListener("change", configure);
  configure();
}

const Appearance = (() => {
  const key = "nexo.apariencia";
  const system = matchMedia("(prefers-color-scheme: dark)");
  const pointer = matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
  const button = $("theme-toggle");
  let preference, activeCard;
  function read() {
    try { preference = localStorage.getItem(key); } catch { preference = null; }
  }
  function paint() {
    const dark = preference === "dark" || (preference !== "light" && system.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    button.innerHTML = Icons("sun") + Icons("moon");
    button.setAttribute("aria-label", "Modo oscuro");
    button.setAttribute("aria-pressed", String(dark));
    button.title = dark ? "Cambiar a modo claro" : "Cambiar a modo oscuro";
    document.querySelector('meta[name="theme-color"]').content = dark ? "#101613" : "#f1f5ed";
  }
  function resetTilt() {
    if (!activeCard) return;
    activeCard.removeAttribute("data-tilted");
    activeCard.style.removeProperty("--tilt-x");
    activeCard.style.removeProperty("--tilt-y");
    activeCard = null;
  }
  function tilt(event) {
    const card = event.target.closest(".panel, .metric");
    if (!pointer.matches || event.pointerType === "touch" || !card) return resetTilt();
    if (card !== activeCard) resetTilt();
    activeCard = card;
    const rect = card.getBoundingClientRect();
    const norm = (value, size) => Math.max(-1, Math.min(1, value / size * 2 - 1));
    card.style.setProperty("--tilt-x", (-norm(event.clientY - rect.top, rect.height) * 2.7).toFixed(2) + "deg");
    card.style.setProperty("--tilt-y", (norm(event.clientX - rect.left, rect.width) * 2.7).toFixed(2) + "deg");
    card.dataset.tilted = "";
  }
  function init() {
    read();
    paint();
    for (const control of document.querySelectorAll("[data-create]")) control.insertAdjacentHTML("afterbegin", Icons("plus"));
    initScrollMotion();
    button.addEventListener("click", () => {
      preference = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      try { localStorage.setItem(key, preference); } catch { toast("Tema aplicado para esta sesión"); }
      paint();
    });
    system.addEventListener("change", paint);
    window.addEventListener("storage", event => {
      if (event.key === key || event.key === null) { read(); paint(); }
    });
    $("content").addEventListener("pointermove", tilt, { passive: true });
    $("content").addEventListener("pointerleave", resetTilt);
    pointer.addEventListener("change", resetTilt);
    $("editor").addEventListener("close", resetTilt);
  }
  return { init };
})();
document.addEventListener("click", event => {
  const el = event.target.closest("button");
  if (el?.id === "month-trigger") {
    const open = $("month-menu").hidden;
    $("month-menu").hidden = !open;
    el.setAttribute("aria-expanded", String(open));
    return;
  }
  closeMenu();
  if (!el) return;
  if (el.dataset.pay) {
    const row = Debts.overview(state, selectedMonth).find(item => item.debt.id === el.dataset.pay);
    if (row?.remaining && selectedMonth === state.active) Form.open("payment", row);
    return;
  }
  if (el.dataset.remove) {
    const entry = Ledger.records(state.months[selectedMonth], selectedMonth).find(e => e.id === el.dataset.remove);
    if (entry) Form.open("remove", entry);
    return;
  }
  if (el.dataset.month || el.dataset.series || el.dataset.filter) {
    if (el.dataset.month) selectedMonth = el.dataset.month;
    if (el.dataset.series) chartMode = el.dataset.series;
    if (el.dataset.filter) filter = el.dataset.filter;
    saveView();
    render();
    if (el.dataset.series) document.querySelector(`[data-series="${chartMode}"]`)?.focus({preventScroll:true});
    if (el.dataset.filter) document.querySelector(`[data-filter="${filter}"]`)?.focus({preventScroll:true});
    return;
  }
  const action = el.dataset.action;
  if (!action) return;
  if (action === "close") { $("editor").close(); return; }
  Form.open(action);
});
$("edit-form").addEventListener("change", e => Form.update(e.target));
$("edit-form").addEventListener("submit", async event => {
  event.preventDefault();
  const submit = event.target.querySelector('[type="submit"]');
  if (submit.disabled) return;
  submit.disabled = true;
  const data = new FormData(event.target);
  const save = () => {
    const saved = Storage.latest();
    if (Form.exampleOnly && (saved || !demo)) throw Error("Tu espacio personal ya está activo. Cierra esta ventana y revisa tus datos.");
    const candidate = Form.exampleOnly ? Storage.latest(Storage.exampleKey) || Ledger.demo() : saved || Ledger.empty();
    if (editorMonth !== candidate.active) throw Error("El mes cambió. Cierra este formulario y vuelve a abrirlo.");
    Form.apply(data, candidate);
    Storage.save(candidate, Form.exampleOnly ? Storage.exampleKey : Storage.key);
    state = candidate;
    demo = Form.exampleOnly;
    storageProblem = "";
    selectedMonth = editorMode === "remove" ? removal.key : state.active;
    saveView();
  };
  try {
    if (navigator.locks) await navigator.locks.request(Storage.key, save);
    else save();
    $("editor").close();
    render();
    toast(Form.exampleOnly ? "Ejemplo actualizado" : editorMode === "remove" ? "Movimiento eliminado" : "Cambios guardados en este dispositivo");
  } catch (error) {
    $("form-error").textContent = error.name === "QuotaExceededError" || error.name === "SecurityError" ? "No se pudo guardar. Comprueba el espacio y los permisos de almacenamiento." : error.message;
  } finally {
    submit.disabled = false;
  }
});
$("editor").querySelector('[data-action="close"]').innerHTML = Icons("close");
document.addEventListener("keydown", e => { if (e.key === "Escape") closeMenu(); });
window.addEventListener("resize", drawChart);
window.addEventListener("storage", e => {
  if (e.key === Storage.key || (demo && e.key === Storage.exampleKey) || e.key === null) { reloadData(); render(); }
});
let lastDay = Calendar.today();
function checkMonth() {
  if (Calendar.current() > state.active) { const previous = state.active; reloadData(); if (selectedMonth === previous) selectedMonth = state.active; render(); }
  else if (Calendar.today() !== lastDay) render();
  lastDay = Calendar.today();
}
window.addEventListener("focus", checkMonth);
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkMonth(); });
setInterval(checkMonth, 30000);
Appearance.init();
reloadData();
restoreView();
render();
