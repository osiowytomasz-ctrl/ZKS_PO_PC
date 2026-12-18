// Wykresy i drobne widżety dla modułu Kierownik: słupki (zwykłe i piętrowe), linie z prognozą, słupki poziome, mapa cieplna, pierścień,
// kalendarz dni, oś czasu (Gantt), kafle KPI. Bez bibliotek – SVG/HTML; kolory tekstu i linii z motywu (var(--text, …)), więc działają w ciemnym trybie.
import { h } from '../ui.js';
import { helmetImg } from './foremanUi.js';

const NS = 'http://www.w3.org/2000/svg';
export const PALETTE = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#86bcb6', '#d37295', '#8cd17d', '#a0cbe8', '#ffbe7d', '#bab0ac', '#499894'];
export const colorAt = (i) => PALETTE[i % PALETTE.length];
/** Kolory stanowisk (Grafik / Harmonogram) dla nazw maszyn: etykieta → kolor. Seria o takiej nazwie dostaje kolor stanowiska zamiast koloru z palety. */
let NAME_COLORS = new Map();
let PERSON_MARK = null;
export const setPersonMarkCharts = (f) => { PERSON_MARK = f; };
const withHelmet = (label) => (PERSON_MARK && PERSON_MARK(String(label)) ? [helmetImg(), String(label)] : [String(label)]);
export const setNameColors = (m) => { NAME_COLORS = m || new Map(); };
export const colorFor = (label, i) => NAME_COLORS.get(String(label)) || colorAt(i);
const nameBar = (t) => { const c = NAME_COLORS.get(String(t)); return c ? { borderLeft: `6px solid ${c}` } : {}; };
export const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : String(v));
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  return e;
};
const TXT = 'var(--text2, #555)', GRID = 'var(--line, #ccc)';
/** Ładne podziałki osi Y: [0, krok, …] do wartości ≥ max. */
export function niceTicks(max, n = 5) {
  if (!(max > 0)) return [0, 1];
  const raw = max / n, mag = 10 ** Math.floor(Math.log10(raw)), f = raw / mag, step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag, out = [];
  for (let v = 0; v < max + step * 0.999; v += step) out.push(Math.round(v / step) * step);
  return out;
}
const compact = (v) => { const a = Math.abs(v); return a >= 1e6 ? (v / 1e6).toFixed(1).replace('.0', '') + ' mln' : a >= 1e4 ? Math.round(v / 1000) + ' tys.' : a >= 1000 ? (v / 1000).toFixed(1).replace('.0', '') + ' tys.' : String(Math.round(v * 10) / 10); };
export { compact };

/** Kafel KPI. */
export function kpi(label, value, sub = '', { color = '', title = '' } = {}) {
  return h('div', { class: 'kr-kpi', title }, h('div', { class: 'kr-kpi-l' }, label), h('div', { class: 'kr-kpi-v', style: color ? { color } : {} }, value), sub ? h('div', { class: 'kr-kpi-s' }, sub) : null);
}
/** Legenda: [{label, color}]. */
export function legend(items, { onToggle = null, off = new Set() } = {}) {
  return h('div', { class: 'kr-legend' }, ...items.map((it) => h('span', { class: 'kr-leg' + (off.has(it.label) ? ' off' : ''), onclick: onToggle ? () => onToggle(it.label) : null, style: onToggle ? { cursor: 'pointer' } : {} }, h('i', { style: { background: it.color } }), it.label)));
}

/**
 * Słupki pionowe. series: [{ name, color, values[] }] (wartości w kolejności labels). stacked – piętrowe.
 * opts: { height, fmt, onBar(labelIdx, seriesIdx), minBar (px na słupek, tworzy przewijanie), line: { name, values } – linia nałożona (np. średnia krocząca) }
 */
export function columns(labels, series, { height = 240, fmt = compact, stacked = true, onBar = null, minBar = 14, line = null, unit = '' } = {}) {
  const padL = 46, padR = 10, padT = 10, padB = 38, n = labels.length, S = series.length;
  const totals = labels.map((_, i) => (stacked ? series.reduce((s, x) => s + (x.values[i] || 0), 0) : Math.max(0, ...series.map((x) => x.values[i] || 0))));
  const max = Math.max(0, ...totals, ...(line ? line.values : []));
  const ticks = niceTicks(max), top = ticks[ticks.length - 1] || 1;
  const bw = Math.max(minBar, 600 / Math.max(n, 1)), W = padL + padR + n * bw, H = height;
  const y = (v) => padT + (H - padT - padB) * (1 - v / top);
  const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'kr-svg' });
  for (const t of ticks) { svg.append(el('line', { x1: padL, x2: W - padR, y1: y(t), y2: y(t), stroke: GRID, 'stroke-opacity': 0.5 }), el('text', { x: padL - 5, y: y(t) + 4, 'text-anchor': 'end', 'font-size': 10, fill: TXT }, fmt(t))); }
  const every = Math.ceil(n / Math.max(1, Math.floor((W - padL) / 42)));
  labels.forEach((lb, i) => {
    const x0 = padL + i * bw, gap = Math.min(3, bw * 0.15);
    if (i % every === 0) { const t = el('text', { x: x0 + bw / 2, y: H - padB + 12, 'text-anchor': 'end', 'font-size': 10, fill: TXT, transform: `rotate(-45 ${x0 + bw / 2} ${H - padB + 12})` }, lb); svg.append(t); }
    if (stacked) {
      let acc = 0;
      series.forEach((s, si) => { const v = s.values[i] || 0; if (!(v > 0)) return; const r = el('rect', { x: x0 + gap, y: y(acc + v), width: Math.max(1, bw - gap * 2), height: Math.max(0.5, y(acc) - y(acc + v)), fill: s.color, style: onBar ? 'cursor:pointer' : '' }, el('title', {}, `${lb} · ${s.name}: ${fmt(v)}${unit}`)); if (onBar) r.addEventListener('click', () => onBar(i, si)); svg.append(r); acc += v; });
    } else {
      const w = (bw - gap * 2) / S;
      series.forEach((s, si) => { const v = s.values[i] || 0; if (!(v > 0)) return; const r = el('rect', { x: x0 + gap + si * w, y: y(v), width: Math.max(1, w - 0.5), height: Math.max(0.5, y(0) - y(v)), fill: s.color, style: onBar ? 'cursor:pointer' : '' }, el('title', {}, `${lb} · ${s.name}: ${fmt(v)}${unit}`)); if (onBar) r.addEventListener('click', () => onBar(i, si)); svg.append(r); });
    }
  });
  if (line) {
    const pts = line.values.map((v, i) => `${padL + i * bw + bw / 2},${y(v || 0)}`).join(' ');
    svg.append(el('polyline', { points: pts, fill: 'none', stroke: line.color || '#d32f2f', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  }
  svg.append(el('line', { x1: padL, x2: W - padR, y1: y(0), y2: y(0), stroke: TXT }));
  return h('div', { class: 'kr-scroll' }, svg);
}

/** Wykres liniowy. series: [{ name, color, values[], dashed?, from? (indeks, od którego rysujemy), area? }]. */
export function lines(labels, series, { height = 240, fmt = compact, minStep = 14, markFrom = null } = {}) {
  const padL = 46, padR = 12, padT = 10, padB = 38, n = labels.length, step = Math.max(minStep, 600 / Math.max(n - 1, 1)), W = padL + padR + (n - 1) * step + 10, H = height;
  const max = Math.max(0, ...series.flatMap((s) => s.values.map((v) => v || 0))), ticks = niceTicks(max), top = ticks[ticks.length - 1] || 1;
  const y = (v) => padT + (H - padT - padB) * (1 - v / top), x = (i) => padL + i * step;
  const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'kr-svg' });
  for (const t of ticks) svg.append(el('line', { x1: padL, x2: W - padR, y1: y(t), y2: y(t), stroke: GRID, 'stroke-opacity': 0.5 }), el('text', { x: padL - 5, y: y(t) + 4, 'text-anchor': 'end', 'font-size': 10, fill: TXT }, fmt(t)));
  const every = Math.ceil(n / Math.max(1, Math.floor((W - padL) / 46)));
  labels.forEach((lb, i) => { if (i % every === 0) svg.append(el('text', { x: x(i), y: H - padB + 12, 'text-anchor': 'end', 'font-size': 10, fill: TXT, transform: `rotate(-45 ${x(i)} ${H - padB + 12})` }, lb)); });
  if (markFrom !== null && markFrom < n) svg.append(el('rect', { x: x(markFrom) - step / 2, y: padT, width: W - padR - x(markFrom) + step / 2, height: H - padT - padB, fill: 'currentColor', 'fill-opacity': 0.06 }), el('text', { x: x(markFrom), y: padT + 10, 'font-size': 10, fill: TXT }, 'prognoza'));
  series.forEach((s) => {
    const idx = s.values.map((v, i) => (v === null || v === undefined ? null : i)).filter((i) => i !== null); if (!idx.length) return;
    if (s.area) svg.append(el('polygon', { points: `${x(idx[0])},${y(0)} ` + idx.map((i) => `${x(i)},${y(s.values[i])}`).join(' ') + ` ${x(idx[idx.length - 1])},${y(0)}`, fill: s.color, 'fill-opacity': 0.15 }));
    svg.append(el('polyline', { points: idx.map((i) => `${x(i)},${y(s.values[i])}`).join(' '), fill: 'none', stroke: s.color, 'stroke-width': s.width || 2, 'stroke-dasharray': s.dashed ? '5 4' : null, 'stroke-linejoin': 'round' }));
    if (idx.length <= 40) for (const i of idx) svg.append(el('circle', { cx: x(i), cy: y(s.values[i]), r: 2.5, fill: s.color }, el('title', {}, `${labels[i]} · ${s.name}: ${fmt(s.values[i])}`)));
  });
  svg.append(el('line', { x1: padL, x2: W - padR, y1: y(0), y2: y(0), stroke: TXT }));
  return h('div', { class: 'kr-scroll' }, svg);
}

/** Słupki poziome (HTML). items: [{ label, value, sub?, color?, title? }]. opts: { fmt, onClick, max, total (do udziału %) }. */
export function hbars(items, { fmt = (v) => compact(v), onClick = null, max = null, total = null, labelW = 170, valueText = null } = {}) {
  const m = max ?? Math.max(1, ...items.map((x) => x.value || 0));
  return h('div', { class: 'kr-hbars' }, ...items.map((it, i) => h('div', { class: 'kr-hrow' + (onClick ? ' click' : ''), title: it.title || '', onclick: onClick ? () => onClick(it) : null },
    h('div', { class: 'kr-hl', style: { width: labelW + 'px' }, title: it.label }, ...withHelmet(it.label)), h('div', { class: 'kr-hbar' }, h('i', { style: { width: Math.max(0.5, (it.value || 0) / m * 100) + '%', background: it.color || colorFor(it.label, i) } })),
    h('div', { class: 'kr-hv' }, valueText ? valueText(it) : fmt(it.value) + (total ? ` · ${Math.round((it.value || 0) / total * 1000) / 10}%` : ''), it.sub ? h('span', { class: 'muted' }, ' ' + it.sub) : null))));
}

/** Mapa cieplna (HTML): rows/cols – etykiety, cell(r, c) → liczba|null. opts: { fmt, onCell(r,c), hue, rowTotals, colTotals, scale: 'lin'|'sqrt', cmp: 'row'|'col'|null (normalizacja po wierszu/kolumnie) }. */
export function heatmap(rows, cols, cell, { fmt = (v) => compact(v), onCell = null, hue = 210, rowTotal = null, colTotal = null, scale = 'sqrt', norm = null, corner = '', maxRows = 0, rowTitle = null, minW = 40 } = {}) {
  const vals = rows.map((r) => cols.map((c) => cell(r, c)));
  let gmax = 0; for (const row of vals) for (const v of row) if (v > gmax) gmax = v;
  const rmax = vals.map((row) => Math.max(0, ...row.map((v) => v || 0))), cmax = cols.map((_, ci) => Math.max(0, ...vals.map((row) => row[ci] || 0)));
  const shade = (v, ri, ci) => { const m = norm === 'row' ? rmax[ri] : norm === 'col' ? cmax[ci] : gmax; if (!(v > 0) || !m) return ''; let t = v / m; if (scale === 'sqrt') t = Math.sqrt(t); return `background:hsla(${hue},70%,50%,${0.08 + t * 0.78});`; };
  const tbl = h('table', { class: 'kr-heat' });
  tbl.append(h('thead', {}, h('tr', {}, h('th', { class: 'kr-corner' }, corner), ...cols.map((c) => h('th', { style: { minWidth: minW + 'px', ...nameBar(c) }, title: String(c) }, ...withHelmet(c))), rowTotal ? h('th', {}, 'Σ') : null)));
  const body = h('tbody', {});
  rows.forEach((r, ri) => {
    if (maxRows && ri >= maxRows) return;
    body.append(h('tr', {}, h('th', { class: 'kr-rowh', style: nameBar(r), title: rowTitle ? rowTitle(r) : String(r) }, ...withHelmet(r)), ...cols.map((c, ci) => { const v = vals[ri][ci]; return h('td', { style: shade(v, ri, ci) + (onCell ? 'cursor:pointer;' : ''), title: v ? `${r} · ${c}: ${fmt(v)}` : '', onclick: onCell && v ? () => onCell(r, c) : null }, v ? fmt(v) : ''); }), rowTotal ? h('td', { class: 'kr-tot' }, fmt(rowTotal(r))) : null));
  });
  if (colTotal) body.append(h('tr', { class: 'kr-totrow' }, h('th', { class: 'kr-rowh' }, 'Σ'), ...cols.map((c) => h('td', { class: 'kr-tot' }, fmt(colTotal(c)))), rowTotal ? h('td', { class: 'kr-tot' }, '') : null));
  tbl.append(body);
  return h('div', { class: 'kr-scroll xy' }, tbl);
}

/** Pierścień: items [{label, value, color}]. */
export function donut(items, { size = 170, fmt = (v) => compact(v), center = '' } = {}) {
  const total = items.reduce((s, x) => s + (x.value || 0), 0) || 1, r = size / 2 - 8, cx = size / 2, cy = size / 2, sw = 26;
  const svg = el('svg', { width: size, height: size, viewBox: `0 0 ${size} ${size}`, class: 'kr-svg' });
  let a0 = -Math.PI / 2;
  for (const it of items) {
    const v = it.value || 0; if (!(v > 0)) continue; const a1 = a0 + (v / total) * Math.PI * 2 - (items.length > 1 ? 0.01 : 0);
    const large = a1 - a0 > Math.PI ? 1 : 0, p = (a, rr) => `${cx + rr * Math.cos(a)},${cy + rr * Math.sin(a)}`;
    if (v >= total * 0.9999) svg.append(el('circle', { cx, cy, r, fill: 'none', stroke: it.color, 'stroke-width': sw }, el('title', {}, `${it.label}: ${fmt(v)}`)));
    else svg.append(el('path', { d: `M ${p(a0, r)} A ${r} ${r} 0 ${large} 1 ${p(a1, r)}`, fill: 'none', stroke: it.color, 'stroke-width': sw }, el('title', {}, `${it.label}: ${fmt(v)} (${Math.round(v / total * 1000) / 10}%)`)));
    a0 += (v / total) * Math.PI * 2;
  }
  if (center) svg.append(el('text', { x: cx, y: cy + 5, 'text-anchor': 'middle', 'font-size': 15, 'font-weight': 700, fill: 'currentColor' }, center));
  return h('div', { class: 'kr-donut' }, svg, h('div', { class: 'kr-dleg' }, ...items.map((it) => h('div', {}, h('i', { style: { background: it.color } }), `${it.label}: ${fmt(it.value || 0)} (${Math.round((it.value || 0) / total * 1000) / 10}%)`))));
}

/** Kalendarz roku (jak wkład GitHub): byDay – Map('RRRR-MM-DD' → liczba). */
export function calendar(year, byDay, { fmt = (v) => compact(v), onDay = null, hue = 140 } = {}) {
  const cell = 13, gap = 2, padL = 26, padT = 16, start = new Date(Date.UTC(year, 0, 1)), startDow = (start.getUTCDay() + 6) % 7;
  let max = 0; for (const [d, v] of byDay) if (d.startsWith(String(year)) && v > max) max = v;
  const weeks = Math.ceil((startDow + 365 + (year % 4 === 0 ? 1 : 0)) / 7), W = padL + weeks * (cell + gap) + 4, H = padT + 7 * (cell + gap) + 4;
  const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'kr-svg' });
  ['Pn', 'Śr', 'Pt', 'Nd'].forEach((t, i) => svg.append(el('text', { x: 0, y: padT + [0, 2, 4, 6][i] * (cell + gap) + 10, 'font-size': 9, fill: TXT }, t)));
  const days = year % 4 === 0 ? 366 : 365; let lastM = -1;
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.UTC(year, 0, 1 + i)), iso = d.toISOString().slice(0, 10), col = Math.floor((startDow + i) / 7), row = (startDow + i) % 7, v = byDay.get(iso) || 0;
    if (d.getUTCMonth() !== lastM && row < 4) { lastM = d.getUTCMonth(); svg.append(el('text', { x: padL + col * (cell + gap), y: 10, 'font-size': 9, fill: TXT }, ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'][lastM])); }
    const t = max ? Math.sqrt(v / max) : 0;
    const r = el('rect', { x: padL + col * (cell + gap), y: padT + row * (cell + gap), width: cell, height: cell, rx: 2, fill: v > 0 ? `hsl(${hue},60%,${Math.round(92 - t * 55)}%)` : 'currentColor', 'fill-opacity': v > 0 ? 1 : 0.07, style: onDay ? 'cursor:pointer' : '' }, el('title', {}, `${iso}: ${v ? fmt(v) : 'brak'}`));
    if (onDay) r.addEventListener('click', () => onDay(iso)); svg.append(r);
  }
  return h('div', { class: 'kr-scroll' }, svg);
}

/** Oś czasu zleceń: items [{ label, from, to, value, color }] (daty ISO); pasek od pierwszego do ostatniego wpisu. */
export function gantt(items, minDate, maxDate, { onClick = null, labelW = 190, fmt = (v) => compact(v) } = {}) {
  const t0 = Date.parse(minDate), t1 = Date.parse(maxDate), span = Math.max(1, t1 - t0), rowH = 20, W = 900, padT = 22, H = padT + items.length * rowH + 4;
  const svg = el('svg', { width: labelW + W + 10, height: H, viewBox: `0 0 ${labelW + W + 10} ${H}`, class: 'kr-svg' });
  const y0 = Number(minDate.slice(0, 4)), y1 = Number(maxDate.slice(0, 4));
  for (let y = y0; y <= y1 + 1; y++) { const x = labelW + ((Date.parse(`${y}-01-01`) - t0) / span) * W; if (x < labelW - 1 || x > labelW + W + 1) continue; svg.append(el('line', { x1: x, x2: x, y1: padT - 4, y2: H, stroke: GRID, 'stroke-opacity': 0.6 }), el('text', { x: x + 3, y: 12, 'font-size': 10, fill: TXT }, String(y))); }
  items.forEach((it, i) => {
    const y = padT + i * rowH, xa = labelW + ((Date.parse(it.from) - t0) / span) * W, xb = labelW + ((Date.parse(it.to) - t0) / span) * W;
    const g = el('g', { style: onClick ? 'cursor:pointer' : '' }, el('text', { x: labelW - 6, y: y + 14, 'text-anchor': 'end', 'font-size': 11, fill: 'currentColor' }, it.label.length > 30 ? it.label.slice(0, 29) + '…' : it.label), el('rect', { x: xa, y: y + 3, width: Math.max(3, xb - xa), height: rowH - 7, rx: 3, fill: it.color || colorAt(i) }), el('title', {}, `${it.label}\n${it.from} → ${it.to}\n${fmt(it.value)} h`));
    if (onClick) g.addEventListener('click', () => onClick(it)); svg.append(g);
  });
  return h('div', { class: 'kr-scroll xy' }, svg);
}

/** Mały wykres słupkowy w komórce tabeli. */
export function spark(values, { w = 90, hgt = 22, color = '#4e79a7' } = {}) {
  const max = Math.max(1, ...values), bw = w / Math.max(1, values.length), svg = el('svg', { width: w, height: hgt, viewBox: `0 0 ${w} ${hgt}` });
  values.forEach((v, i) => svg.append(el('rect', { x: i * bw, y: hgt - (v / max) * hgt, width: Math.max(1, bw - 0.6), height: Math.max(0, (v / max) * hgt), fill: color })));
  return svg;
}
/** Pasek postępu (np. wykorzystanie budżetu): pct 0–150+. */
export function gauge(pct, { warn = 90, over = 100 } = {}) {
  const c = pct >= over ? '#d32f2f' : pct >= warn ? '#f9a825' : '#43a047';
  return h('div', { class: 'kr-gauge', title: Math.round(pct) + '%' }, h('i', { style: { width: Math.min(100, pct) + '%', background: c } }), h('span', {}, Math.round(pct) + '%'));
}
