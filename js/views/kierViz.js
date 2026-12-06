// Kierownik – zakładka „Rok do roku 3D”: porównania tych samych okresów w kolejnych latach, maszyn, klientów, pracowników i dowolnie wybranych miesięcy.
// Wykres 3D waterfall (obracany) oraz efektowne wykresy: radar, strumień, ranking (bump), małe wykresy, mapa drzewa, „słońce” (sunburst), Sankey.
import { h, toast } from '../ui.js';
import * as K from '../logic/kierownik.js';
import { createWaterfall } from './kier3d.js';
import { el, colorAt, colorFor, legend, compact, kpi } from './kierCharts.js';
import { section, row, note, select, labeled, chips, pickDialog, f0, f1 } from './kierUi.js';
import { downloadText, exportAllowed } from './kierTable.js';

const CHARTS = [['3d', '🌊 3D waterfall'], ['radar', '🕸 Radar'], ['stream', '🌈 Strumień'], ['bump', '🏁 Ranking'], ['multi', '▦ Małe wykresy'], ['tree', '🟦 Mapa drzewa'], ['sun', '☀ Słońce'], ['sankey', '🔀 Sankey']];
const SERIES_CHARTS = new Set(['3d', 'radar', 'stream', 'bump', 'multi']);
const PRESETS = [
  ['lata', 'Te same okresy w kolejnych latach', 'rok', 'miesiacRoku'], ['maszyny', 'Maszyny między sobą w czasie', 'maszyna', 'miesiac'], ['klienci', 'Klienci między sobą w czasie', 'klient', 'miesiac'],
  ['pracownicy', 'Pracownicy między sobą w czasie', 'pracownik', 'miesiac'], ['rodziny', 'Rodziny operacji w czasie', 'rodzina', 'miesiac'], ['zlecenia', 'Zlecenia w czasie', 'zlecenie', 'miesiac'],
  ['miesiace', 'Dowolnie wybrane miesiące (dzień po dniu)', 'miesiac', 'dzienMies'], ['zmiany', 'Zmiany w czasie', 'zmiana', 'miesiac'],
];
const X_DIMS = ['miesiacRoku', 'kwRoku', 'tydzRoku', 'dzienMies', 'dow', 'rok', 'kwartal', 'miesiac', 'zmiana'];
const S_DIMS = ['rok', 'kwartal', 'miesiac', 'maszyna', 'klient', 'pracownik', 'rodzina', 'zlecenie', 'zmiana', 'rodzaj'];
const MEAS = ['h', 'nh', 'n', 'workers', 'orders', 'days', 'perDay', 'nhPct', 'cost'];
const MONTH_OPTS = K.MONTHS_PL.map((m, i) => [i + 1, m]);

export function tabWizualizacje(box, X) {
  const v = X.view.wizual ||= { chart: '3d', cmp: 'lata', sDim: 'rok', xDim: 'miesiacRoku', measure: 'h', mFrom: 1, mTo: 12, pick: new Set(), months: new Set(), norm: '', style: 'surface', yScale: 1, smooth: true, topN: 8, rotate: false, t1: 'klient', t2: 'zlecenie', sunDims: ['maszyna', 'klient', 'rodzina'], sameY: true };
  const recs = X.recs();
  if (!recs.length) return box.append(h('div', { class: 'panel' }, 'Brak danych dla wybranych filtrów.'));
  const isSeries = SERIES_CHARTS.has(v.chart);
  box.append(row(h('b', {}, 'Wykres:'), chips(CHARTS, v.chart, (c) => { v.chart = c; X.refresh(); })));
  if (isSeries) controlRow(box, X, v, recs);
  const out = h('div', {}); box.append(out);
  const data = isSeries ? matrixOf(X, v, recs) : null;
  if (isSeries && (!data || !data.series.length || !data.xs.length)) return out.append(h('div', { class: 'panel' }, 'Brak danych dla tego układu (zmień zakres, okres w roku albo wybór serii).'));
  const fmt = (x) => (v.measure === 'nhPct' || v.norm ? f1(x) : Math.abs(x) >= 100 ? f0(x) : f1(x));
  const measureLabel = v.norm === 'share' ? 'udział w serii %' : v.norm === 'index' ? 'indeks (średnia = 100)' : K.MEASURES[v.measure].label;
  if (v.chart === '3d') draw3d(out, X, v, data, fmt, measureLabel);
  else if (v.chart === 'radar') out.append(section(`Radar – ${measureLabel}`, radar(data, fmt), legend(data.series.map((s, i) => ({ label: s.label, color: colorFor(s.label, i) })))));
  else if (v.chart === 'stream') out.append(section(`Strumień – ${measureLabel} (suma po seriach, wyśrodkowana)`, stream(data), legend(data.series.map((s, i) => ({ label: s.label, color: colorFor(s.label, i) })))));
  else if (v.chart === 'bump') out.append(section('Ranking serii w kolejnych okresach (1 = najwięcej)', bump(data), note('Linie pokazują zmianę miejsca w rankingu między okresami osi X.')));
  else if (v.chart === 'multi') multi(out, X, v, data, fmt);
  else vizHier(out, X, v, recs);
}

// ---------------------------------------------------------------------------------------------- sterowanie
function controlRow(box, X, v, recs) {
  const preset = PRESETS.find((p) => p[0] === v.cmp);
  const setPreset = (id) => { const p = PRESETS.find((x) => x[0] === id); v.cmp = id; v.sDim = p[2]; v.xDim = p[3]; v.pick = new Set(); X.refresh(); };
  const pickBtn = () => {
    if (v.sDim === 'miesiac') {
      const opts = [...K.groupBy(recs, (r) => r.ym).entries()].sort().reverse().map(([ym, a]) => ({ value: ym, label: K.monthLabel(ym), hint: f0(K.sum(a.map((r) => r.h))) + ' h' }));
      return h('button', { class: 'btn small' + (v.months.size ? ' filtered' : ''), onclick: () => pickDialog({ title: 'Wybierz miesiące do porównania', options: opts, selected: v.months, onApply: (s) => { v.months = s; X.refresh(); } }) }, 'Wybierz miesiące' + (v.months.size ? ` (${v.months.size})` : ' (auto)'));
    }
    const g = K.groupBy(recs, K.DIMS[v.sDim].get), opts = [...g.entries()].map(([value, a]) => ({ value, hint: f0(K.sum(a.map((r) => r.h))) + ' h', w: K.sum(a.map((r) => r.h)) })).sort((a, b) => b.w - a.w);
    return h('button', { class: 'btn small' + (v.pick.size ? ' filtered' : ''), onclick: () => pickDialog({ title: 'Wybierz: ' + K.DIMS[v.sDim].label, options: opts, selected: v.pick, onApply: (s) => { v.pick = s; X.refresh(); } }) }, 'Wybierz serie' + (v.pick.size ? ` (${v.pick.size})` : ` (TOP ${['rok'].includes(v.sDim) ? 'wszystkie' : v.topN})`));
  };
  box.append(section(null,
    row(labeled('Porównuję', select(PRESETS.map((p) => [p[0], p[1]]), preset ? v.cmp : '', setPreset)), labeled('Oś X', select(X_DIMS.map((d) => [d, K.DIMS[d].label]), v.xDim, (d) => { v.xDim = d; X.refresh(); })), labeled('Serie', select(S_DIMS.map((d) => [d, K.DIMS[d].label]), v.sDim, (d) => { v.sDim = d; v.pick = new Set(); X.refresh(); })), pickBtn(),
      v.sDim !== 'rok' && v.sDim !== 'miesiac' ? labeled('TOP', select([4, 6, 8, 12, 16, 24], v.topN, (n) => { v.topN = Number(n); X.refresh(); })) : null),
    row(labeled('Miara', select(MEAS.map((k) => [k, K.MEASURES[k].label]), v.measure, (m) => { v.measure = m; X.refresh(); })), labeled('Okres w roku od', select(MONTH_OPTS, v.mFrom, (m) => { v.mFrom = Number(m); X.refresh(); })), labeled('do', select(MONTH_OPTS, v.mTo, (m) => { v.mTo = Number(m); X.refresh(); })),
      h('button', { class: 'btn small', title: 'Cały rok', onclick: () => { v.mFrom = 1; v.mTo = 12; X.refresh(); } }, 'cały rok'), labeled('Wartości', select([['', 'bezwzględne'], ['share', '% udziału w serii'], ['index', 'indeks (średnia serii = 100)']], v.norm, (n) => { v.norm = n; X.refresh(); })))));
}
function matrixOf(X, v, recs) {
  if (v.sDim === 'miesiac' && !v.months.size) {
    // domyślnie: ten sam miesiąc kalendarzowy co ostatni pełny miesiąc danych, w kolejnych latach
    const ds = X.ds, maxYm = ds.maxDate.slice(0, 7), full = ds.maxDate >= K.addDays(`${maxYm.slice(0, 4)}-${maxYm.slice(5, 7)}-28`, 0) && ds.maxDate.slice(8) >= '28' ? maxYm : K.monthsRange(maxYm, maxYm).length ? (maxYm.slice(5, 7) === '01' ? `${Number(maxYm.slice(0, 4)) - 1}-12` : `${maxYm.slice(0, 4)}-${String(Number(maxYm.slice(5, 7)) - 1).padStart(2, '0')}`) : maxYm;
    const mm = full.slice(5, 7), have = new Set(recs.map((r) => r.ym)); v._autoMonths = [...have].filter((ym) => ym.slice(5, 7) === mm).sort().slice(-6);
  } else v._autoMonths = null;
  return K.seriesMatrix(recs, { xDim: v.xDim, sDim: v.sDim, measure: v.measure, rate: X.rate, pick: v.pick, topN: v.topN, monthFrom: v.mFrom, monthTo: v.mTo, months: v.sDim === 'miesiac' ? (v.months.size ? v.months : new Set(v._autoMonths || [])) : null, norm: v.norm });
}

// ---------------------------------------------------------------------------------------------- 3D
function draw3d(out, X, v, data, fmt, measureLabel) {
  const wf = createWaterfall({ height: Math.max(460, Math.min(720, window.innerHeight - 330)) });
  const viewBtn = (p, l) => h('button', { class: 'btn small', onclick: () => wf.view(p) }, l);
  const rot = h('input', { type: 'checkbox', checked: v.rotate, onchange: (e) => { v.rotate = e.target.checked; wf.rotate(v.rotate); } });
  const tot = K.sum(data.series.map((s) => s.total)), peak = data.series.map((s) => s.values.map((x, k) => [x, s.label, data.xLabels[k]])).flat().sort((a, b) => b[0] - a[0])[0];
  out.append(h('div', { class: 'kr-kpis' }, kpi('Serie × okresy', `${data.series.length} × ${data.xs.length}`), kpi('Maksimum', fmt(data.max), peak ? `${peak[1]} · ${peak[2]}` : ''), !v.norm && ['h', 'nh', 'n', 'cost'].includes(v.measure) ? kpi('Suma', f0(tot)) : null));
  out.append(section(`Waterfall 3D – ${measureLabel}`, row(
    chips([['surface', 'Powierzchnia'], ['ribbons', 'Wstęgi'], ['bars', 'Słupki 3D']], v.style, (s) => { v.style = s; X.refresh(); }), labeled('Wysokość', h('input', { type: 'range', min: 0.4, max: 2.2, step: 0.1, value: v.yScale, oninput: (e) => { v.yScale = Number(e.target.value); wf.update(data, opts()); } })),
    h('label', {}, h('input', { type: 'checkbox', checked: v.smooth, onchange: (e) => { v.smooth = e.target.checked; wf.update(data, opts()); } }), ' wygładzenie'), h('label', {}, rot, ' autoobrót'),
    h('span', { class: 'muted' }, 'Widok:'), viewBtn('iso', 'izometryczny'), viewBtn('front', 'z przodu'), viewBtn('side', 'z boku'), viewBtn('top', 'z góry'), viewBtn('back', 'z tyłu'),
    h('button', { class: 'btn small', onclick: () => { const u = wf.png(); if (!u) return toast('Brak WebGL.', true); const a = document.createElement('a'); a.href = u; a.download = 'waterfall-3d.png'; a.click(); } }, '🖼 Zapisz PNG')),
    wf.el, h('div', { class: 'kr-3d-hint' }, 'Obrót: lewy przycisk myszy · przesuwanie: prawy · zoom: kółko · najedź na punkt, aby zobaczyć wartość. Oś X – ' + K.DIMS[v.xDim].label.toLowerCase() + ', głębokość – ' + K.DIMS[v.sDim].label.toLowerCase() + '.')));
  const opts = () => ({ style: v.style, yScale: v.yScale, smooth: v.smooth, fmt });
  wf.ready.then((ok) => { if (!ok) return; wf.update(data, opts()); wf.rotate(v.rotate); });
  if (exportAllowed()) out.append(h('button', { class: 'btn small', onclick: () => downloadText('serie.csv', K.toCsv([['Seria', ...data.xLabels, 'Razem'], ...data.series.map((s) => [s.label, ...s.values.map((x) => Math.round(x * 100) / 100), Math.round(s.total * 100) / 100])])) }, '⬇ Dane wykresu (CSV)'));
}

// ---------------------------------------------------------------------------------------------- radar
function radar(data, fmt) {
  const n = data.xs.length, S = 560, c = S / 2, R = S / 2 - 70, svg = el('svg', { width: S, height: S, viewBox: `0 0 ${S} ${S}`, class: 'kr-svg' });
  if (n < 3) return h('div', { class: 'muted' }, 'Radar wymaga co najmniej 3 punktów na osi X.');
  const ang = (k) => -Math.PI / 2 + k * 2 * Math.PI / n, pt = (k, r) => [c + r * Math.cos(ang(k)), c + r * Math.sin(ang(k))];
  for (let t = 1; t <= 5; t++) { svg.append(el('polygon', { points: data.xs.map((_, k) => pt(k, R * t / 5).join(',')).join(' '), fill: 'none', stroke: 'var(--line, #ccc)', 'stroke-opacity': 0.6 })); svg.append(el('text', { x: c + 3, y: c - R * t / 5 - 2, 'font-size': 9, fill: 'var(--text2, #555)' }, fmt(data.max * t / 5))); }
  data.xs.forEach((_, k) => { const [x, y] = pt(k, R); svg.append(el('line', { x1: c, y1: c, x2: x, y2: y, stroke: 'var(--line, #ccc)' })); const [lx, ly] = pt(k, R + 16); svg.append(el('text', { x: lx, y: ly + 4, 'text-anchor': Math.abs(lx - c) < 8 ? 'middle' : lx > c ? 'start' : 'end', 'font-size': 11, fill: 'currentColor' }, data.xLabels[k])); });
  data.series.forEach((s, i) => { const col = colorFor(s.label, i); svg.append(el('polygon', { points: s.values.map((x, k) => pt(k, R * (data.max ? x / data.max : 0)).join(',')).join(' '), fill: col, 'fill-opacity': 0.16, stroke: col, 'stroke-width': 2.2 }, el('title', {}, s.label))); s.values.forEach((x, k) => { const [px, py] = pt(k, R * (data.max ? x / data.max : 0)); svg.append(el('circle', { cx: px, cy: py, r: 3, fill: col }, el('title', {}, `${s.label} · ${data.xLabels[k]}: ${fmt(x)}`))); }); });
  return h('div', { class: 'kr-scroll' }, svg);
}

// ---------------------------------------------------------------------------------------------- strumień
function stream(data) {
  const n = data.xs.length, Wd = Math.max(1000, Math.min(1500, n * 28 + 120)), H = 340, pl = 20, pr = 20, pt = 10, pb = 40; if (n < 2) return h('div', { class: 'muted' }, 'Strumień wymaga co najmniej 2 punktów na osi X.');
  const tot = data.xs.map((_, k) => K.sum(data.series.map((s) => s.values[k] || 0))), mx = Math.max(...tot, 1e-9), x = (k) => pl + k * (Wd - pl - pr) / (n - 1), y = (v) => pt + (H - pt - pb) / 2 - v / mx * (H - pt - pb) / 2 * 1;
  const base = tot.map((t) => -t / 2), svg = el('svg', { width: Wd, height: H, viewBox: `0 0 ${Wd} ${H}`, class: 'kr-svg' });
  const smooth = (pts) => pts.map((p, i) => (i === 0 ? `M${p[0]},${p[1]}` : (() => { const q = pts[i - 1], mxp = (q[0] + p[0]) / 2; return `C${mxp},${q[1]} ${mxp},${p[1]} ${p[0]},${p[1]}`; })())).join(' ');
  let low = base.slice();
  data.series.forEach((s, i) => {
    const hi = low.map((b, k) => b + (s.values[k] || 0)), up = hi.map((v, k) => [x(k), y(v)]), dn = low.map((v, k) => [x(k), y(v)]).reverse();
    svg.append(el('path', { d: smooth(up) + ' L' + dn[0][0] + ',' + dn[0][1] + ' ' + smooth(dn).replace(/^M[^C]*/, '') + ' Z', fill: colorFor(s.label, i), 'fill-opacity': 0.88, stroke: 'var(--surface, #fff)', 'stroke-width': 0.6 }, el('title', {}, `${s.label}: ${compact(s.total)}`)));
    let bk = 0, bv = -1; (s.values).forEach((vv, k) => { if (vv > bv) { bv = vv; bk = k; } });
    if (bv > mx * 0.06) svg.append(el('text', { x: x(bk), y: y(low[bk] + bv / 2) + 4, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 700, fill: '#000', 'pointer-events': 'none' }, s.label.length > 16 ? s.label.slice(0, 15) + '…' : s.label));
    low = hi;
  });
  const every = Math.ceil(n / Math.max(1, Math.floor((Wd - pl) / 52)));
  data.xLabels.forEach((lb, k) => { if (k % every === 0) svg.append(el('text', { x: x(k), y: H - pb + 14, 'text-anchor': 'middle', 'font-size': 10, fill: 'var(--text2, #555)' }, lb)); });
  return h('div', { class: 'kr-scroll' }, svg);
}

// ---------------------------------------------------------------------------------------------- ranking (bump)
function bump(data) {
  const n = data.xs.length, S = data.series.slice(0, 14), m = S.length; if (n < 2 || m < 2) return h('div', { class: 'muted' }, 'Ranking wymaga co najmniej 2 serii i 2 punktów na osi X.');
  const colW = Math.max(54, Math.min(110, 900 / n)), Wd = 150 + n * colW + 140, rowH = 34, H = 40 + m * rowH, svg = el('svg', { width: Wd, height: H, viewBox: `0 0 ${Wd} ${H}`, class: 'kr-svg' });
  const rank = S.map(() => []); for (let k = 0; k < n; k++) { const order = S.map((s, i) => [i, s.values[k] || 0]).sort((a, b) => b[1] - a[1]); order.forEach(([i], r) => { rank[i][k] = r; }); }
  const x = (k) => 150 + k * colW + colW / 2, y = (r) => 30 + r * rowH + rowH / 2;
  data.xLabels.forEach((lb, k) => svg.append(el('text', { x: x(k), y: 14, 'text-anchor': 'middle', 'font-size': 10, fill: 'var(--text2, #555)' }, lb)));
  S.forEach((s, i) => {
    const col = colorFor(s.label, i), pts = rank[i].map((r, k) => [x(k), y(r)]);
    svg.append(el('path', { d: pts.map((p, k) => (k === 0 ? `M${p[0]},${p[1]}` : `C${(pts[k - 1][0] + p[0]) / 2},${pts[k - 1][1]} ${(pts[k - 1][0] + p[0]) / 2},${p[1]} ${p[0]},${p[1]}`)).join(' '), fill: 'none', stroke: col, 'stroke-width': 5, 'stroke-opacity': 0.85, 'stroke-linecap': 'round' }, el('title', {}, s.label)));
    pts.forEach((p, k) => svg.append(el('circle', { cx: p[0], cy: p[1], r: 11, fill: col }, el('title', {}, `${s.label} · ${data.xLabels[k]}: miejsce ${rank[i][k] + 1}`)), el('text', { x: p[0], y: p[1] + 4, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 700, fill: '#000', 'pointer-events': 'none' }, rank[i][k] + 1)));
    svg.append(el('text', { x: 140, y: y(rank[i][0]) + 4, 'text-anchor': 'end', 'font-size': 12, fill: 'currentColor' }, s.label.length > 20 ? s.label.slice(0, 19) + '…' : s.label), el('text', { x: x(n - 1) + 18, y: y(rank[i][n - 1]) + 4, 'font-size': 12, fill: 'currentColor' }, s.label.length > 20 ? s.label.slice(0, 19) + '…' : s.label));
  });
  return h('div', { class: 'kr-scroll' }, svg);
}

// ---------------------------------------------------------------------------------------------- małe wykresy
function multi(out, X, v, data, fmt) {
  const n = data.xs.length, cw = 250, ch = 110; const mx = v.sameY ? data.max : null;
  out.append(row(h('label', {}, h('input', { type: 'checkbox', checked: v.sameY, onchange: (e) => { v.sameY = e.target.checked; X.refresh(); } }), ' ta sama skala Y we wszystkich wykresach')));
  const cells = data.series.map((s, i) => {
    const m = mx || Math.max(...s.values, 1e-9), svg = el('svg', { width: cw, height: ch, viewBox: `0 0 ${cw} ${ch}`, class: 'kr-svg' }), col = colorFor(s.label, i);
    const x = (k) => 8 + (n > 1 ? k * (cw - 16) / (n - 1) : (cw - 16) / 2), y = (val) => ch - 22 - (val / m) * (ch - 40);
    svg.append(el('line', { x1: 8, x2: cw - 8, y1: y(0), y2: y(0), stroke: 'var(--line, #ccc)' }));
    if (n > 1) svg.append(el('polygon', { points: `${x(0)},${y(0)} ${s.values.map((val, k) => `${x(k)},${y(val)}`).join(' ')} ${x(n - 1)},${y(0)}`, fill: col, 'fill-opacity': 0.25 }), el('polyline', { points: s.values.map((val, k) => `${x(k)},${y(val)}`).join(' '), fill: 'none', stroke: col, 'stroke-width': 2 }));
    const mi = s.values.indexOf(Math.max(...s.values)); svg.append(el('circle', { cx: x(mi), cy: y(s.values[mi]), r: 3.5, fill: col }, el('title', {}, `${s.label} · ${data.xLabels[mi]}: ${fmt(s.values[mi])}`)), el('text', { x: 8, y: ch - 6, 'font-size': 9, fill: 'var(--text2, #555)' }, data.xLabels[0]), el('text', { x: cw - 8, y: ch - 6, 'text-anchor': 'end', 'font-size': 9, fill: 'var(--text2, #555)' }, data.xLabels[n - 1]));
    return h('div', { class: 'kr-mini' }, h('div', { class: 'kr-mini-h' }, h('b', {}, s.label), h('span', { class: 'muted' }, ` Σ ${compact(s.total)}${data.unit && data.unit !== 'h' ? ' ' + data.unit : ''}`)), svg);
  });
  out.append(h('div', { class: 'kr-minis' }, ...cells));
}

// ---------------------------------------------------------------------------------------------- wykresy hierarchiczne (mapa drzewa, słońce, Sankey)
const HDIMS = ['maszyna', 'klient', 'zlecenie', 'rodzina', 'pracownik', 'rodzaj', 'zmiana', 'rok', 'operacja'];
function vizHier(out, X, v, recs) {
  const hs = K.sum(recs.map((r) => r.h)); const dimSel = (key, label) => labeled(label, select(HDIMS.map((d) => [d, K.DIMS[d].label]), v[key], (d) => { v[key] = d; X.refresh(); }));
  if (v.chart === 'tree') {
    out.append(row(dimSel('t1', 'Grupy'), dimSel('t2', 'Pola w grupie'), note('Powierzchnia = godziny. Kliknij pole, aby otworzyć kartę.')));
    const g1 = K.groupBy(recs, K.DIMS[v.t1].get), W0 = 1180, H0 = 560;
    const top = [...g1.entries()].map(([k, a]) => ({ key: k, value: K.sum(a.map((r) => r.h)), recs: a })).sort((a, b) => b.value - a.value);
    const lay = K.treemap(top.slice(0, 24).concat(top.length > 24 ? [{ key: 'pozostałe', value: K.sum(top.slice(24).map((x) => x.value)), recs: top.slice(24).flatMap((x) => x.recs) }] : []), W0, H0), svg = el('svg', { width: W0, height: H0, viewBox: `0 0 ${W0} ${H0}`, class: 'kr-svg' });
    lay.forEach((t, gi) => {
      const col = t.item.key === 'pozostałe' ? '#9e9e9e' : colorFor(t.item.key, gi), g = K.groupBy(t.item.recs, K.DIMS[v.t2].get), items = [...g.entries()].map(([k, a]) => ({ key: k, value: K.sum(a.map((r) => r.h)) })), pad = 3;
      svg.append(el('rect', { x: t.x, y: t.y, width: t.w, height: t.h, fill: col, 'fill-opacity': 0.2, stroke: col, 'stroke-width': 2 }));
      const inner = K.treemap(items, Math.max(1, t.w - pad * 2), Math.max(1, t.h - pad * 2 - (t.h > 40 ? 16 : 0)));
      for (const c of inner) { const rx = t.x + pad + c.x, ry = t.y + pad + (t.h > 40 ? 16 : 0) + c.y, rect = el('rect', { x: rx, y: ry, width: Math.max(0, c.w - 1), height: Math.max(0, c.h - 1), fill: col, 'fill-opacity': 0.5 + 0.4 * (c.item.value / (items[0] ? Math.max(...items.map((q) => q.value)) : 1)), style: 'cursor:pointer' }, el('title', {}, `${t.item.key} › ${c.item.key}: ${f0(c.item.value)} h (${f1(hs ? c.item.value / hs * 100 : 0)}%)`)); rect.addEventListener('click', () => X.drill(v.t2, c.item.key)); svg.append(rect); if (c.w > 56 && c.h > 15) svg.append(el('text', { x: rx + 4, y: ry + 12, 'font-size': 10, fill: '#000', 'pointer-events': 'none' }, c.item.key.length > Math.floor(c.w / 6) ? c.item.key.slice(0, Math.floor(c.w / 6)) + '…' : c.item.key)); }
      if (t.h > 40 && t.w > 40) svg.append(el('text', { x: t.x + 5, y: t.y + 13, 'font-size': 12, 'font-weight': 700, fill: 'currentColor', 'pointer-events': 'none' }, `${t.item.key.length > Math.floor(t.w / 7) ? t.item.key.slice(0, Math.floor(t.w / 7)) + '…' : t.item.key} · ${f0(t.item.value)} h`));
    });
    out.append(section('Mapa drzewa', h('div', { class: 'kr-scroll xy' }, svg)));
  } else if (v.chart === 'sun') {
    const dims = v.sunDims, R = 270, rings = dims.length, rw = (R - 40) / rings, svg = el('svg', { width: R * 2 + 20, height: R * 2 + 20, viewBox: `${-R - 10} ${-R - 10} ${R * 2 + 20} ${R * 2 + 20}`, class: 'kr-svg' });
    const arc = (a0, a1, r0, r1) => { const p = (a, r) => [r * Math.cos(a), r * Math.sin(a)], l = a1 - a0 > Math.PI ? 1 : 0, [x0, y0] = p(a0, r1), [x1, y1] = p(a1, r1), [x2, y2] = p(a1, r0), [x3, y3] = p(a0, r0); return `M${x0},${y0} A${r1},${r1} 0 ${l} 1 ${x1},${y1} L${x2},${y2} A${r0},${r0} 0 ${l} 0 ${x3},${y3} Z`; };
    const walk = (list, level, a0, a1, color) => {
      if (level >= rings) return; const g = K.groupBy(list, K.DIMS[dims[level]].get), tot = K.sum(list.map((r) => r.h)); if (!tot) return;
      let items = [...g.entries()].map(([k, a]) => ({ key: k, recs: a, value: K.sum(a.map((r) => r.h)) })).sort((a, b) => b.value - a.value); if (items.length > 9) { const rest = items.slice(8); items = items.slice(0, 8).concat([{ key: 'inne', recs: rest.flatMap((x) => x.recs), value: K.sum(rest.map((x) => x.value)) }]); }
      let a = a0; items.forEach((it, i) => { const span = (a1 - a0) * it.value / tot, c = level === 0 ? colorFor(it.key, i) : color; const path = el('path', { d: arc(a, a + Math.max(span, 0.001), 40 + level * rw + 1, 40 + (level + 1) * rw - 1), fill: c, 'fill-opacity': level === 0 ? 0.92 : 0.9 - level * 0.2 + 0.08 * (i % 3), stroke: 'var(--surface, #fff)', 'stroke-width': 0.7, style: 'cursor:pointer' }, el('title', {}, `${K.DIMS[dims[level]].label}: ${it.key} – ${f0(it.value)} h (${f1(hs ? it.value / hs * 100 : 0)}%)`)); path.addEventListener('click', () => { if (it.key !== 'inne') X.drill(dims[level], it.key); }); svg.append(path); if (span > 0.16 && level < 3) { const am = a + span / 2, rm = 40 + level * rw + rw / 2; svg.append(el('text', { x: rm * Math.cos(am), y: rm * Math.sin(am) + 3, 'text-anchor': 'middle', 'font-size': 9.5, fill: '#000', 'pointer-events': 'none', transform: `rotate(${(am * 180 / Math.PI + (Math.cos(am) < 0 ? 180 : 0))} ${rm * Math.cos(am)} ${rm * Math.sin(am)})` }, it.key.length > 14 ? it.key.slice(0, 13) + '…' : it.key)); } walk(it.recs, level + 1, a, a + span, c); a += span; });
    };
    walk(recs, 0, -Math.PI / 2, Math.PI * 1.5, '#000'); svg.append(el('text', { x: 0, y: -2, 'text-anchor': 'middle', 'font-size': 18, 'font-weight': 700, fill: 'currentColor' }, compact(hs)), el('text', { x: 0, y: 16, 'text-anchor': 'middle', 'font-size': 11, fill: 'var(--text2, #555)' }, 'godzin'));
    out.append(section('Wykres „słońce” – podział godzin na poziomy (od środka)', row(...dims.map((d, i) => labeled(`Pierścień ${i + 1}`, select(HDIMS.map((x) => [x, K.DIMS[x].label]), d, (nd) => { v.sunDims = dims.map((q, j) => (j === i ? nd : q)); X.refresh(); })))), h('div', { class: 'kr-scroll' }, svg)));
  } else {
    const dims = v.sunDims.slice(0, 3), Wd = 1100, H = 560, pad = 8, nodeW = 16, svg = el('svg', { width: Wd, height: H, viewBox: `0 0 ${Wd} ${H}`, class: 'kr-svg' });
    const cols = dims.map((d) => { const g = K.groupBy(recs, K.DIMS[d].get); let items = [...g.entries()].map(([k, a]) => ({ key: k, value: K.sum(a.map((r) => r.h)) })).sort((a, b) => b.value - a.value); if (items.length > 9) { const rest = items.slice(8); items = items.slice(0, 8).concat([{ key: 'inne', value: K.sum(rest.map((x) => x.value)), others: new Set(rest.map((x) => x.key)) }]); } return items; });
    const keyOf = (ci, r) => { const k = K.DIMS[dims[ci]].get(r); const it = cols[ci].find((x) => x.key === k) || cols[ci].find((x) => x.others && x.others.has(k)); return it ? it.key : null; };
    const scale = (H - 30 - pad * 9) / Math.max(1, ...cols.map((c) => K.sum(c.map((x) => x.value)))), colX = (ci) => 20 + ci * ((Wd - 40 - nodeW - 160) / Math.max(1, dims.length - 1));
    cols.forEach((c, ci) => { let y = 24; for (const it of c) { it.y = y; it.h = Math.max(2, it.value * scale); it.out = 0; it.inn = 0; y += it.h + pad; } });
    for (let ci = 0; ci < dims.length - 1; ci++) {
      const lk = new Map(); for (const r of recs) { const a = keyOf(ci, r), b = keyOf(ci + 1, r); if (a === null || b === null) continue; const k = a + '\u0001' + b; lk.set(k, (lk.get(k) || 0) + r.h); }
      const list = [...lk.entries()].map(([k, val]) => ({ a: cols[ci].find((x) => x.key === k.split('\u0001')[0]), b: cols[ci + 1].find((x) => x.key === k.split('\u0001')[1]), val })).sort((p, q) => p.a.y - q.a.y || p.b.y - q.b.y);
      for (const l of list) { const th = l.val * scale, y0 = l.a.y + l.a.out + th / 2, y1 = l.b.y + l.b.inn + th / 2; l.a.out += th; l.b.inn += th; const x0 = colX(ci) + nodeW, x1 = colX(ci + 1), mx = (x0 + x1) / 2; svg.append(el('path', { d: `M${x0},${y0} C${mx},${y0} ${mx},${y1} ${x1},${y1}`, fill: 'none', stroke: colorFor(l.a.key, cols[ci].indexOf(l.a)), 'stroke-width': Math.max(1, th), 'stroke-opacity': 0.38 }, el('title', {}, `${l.a.key} → ${l.b.key}: ${f0(l.val)} h`))); }
    }
    cols.forEach((c, ci) => c.forEach((it, i) => { const r = el('rect', { x: colX(ci), y: it.y, width: nodeW, height: it.h, fill: colorFor(it.key, i), style: 'cursor:pointer' }, el('title', {}, `${it.key}: ${f0(it.value)} h`)); r.addEventListener('click', () => { if (it.key !== 'inne') X.drill(dims[ci], it.key); }); svg.append(r, el('text', { x: colX(ci) + nodeW + 5, y: it.y + Math.min(it.h / 2 + 4, 14), 'font-size': 11, fill: 'currentColor', 'pointer-events': 'none' }, `${it.key.length > 22 ? it.key.slice(0, 21) + '…' : it.key} · ${f0(it.value)}`)); }));
    cols.forEach((c, ci) => svg.append(el('text', { x: colX(ci), y: 12, 'font-size': 12, 'font-weight': 700, fill: 'currentColor' }, K.DIMS[dims[ci]].label)));
    out.append(section('Przepływ godzin (Sankey)', row(...dims.map((d, i) => labeled(`Kolumna ${i + 1}`, select(HDIMS.map((x) => [x, K.DIMS[x].label]), d, (nd) => { v.sunDims = dims.map((q, j) => (j === i ? nd : q)); X.refresh(); })))), h('div', { class: 'kr-scroll xy' }, svg)));
  }
}
