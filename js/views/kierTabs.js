// Kierownik – zakładki analityczne 1: Przegląd, Maszyny, Zlecenia, Klienci, Pracownicy, Operacje, Pivot.
import { h, toast } from '../ui.js';
import * as K from '../logic/kierownik.js';
import { columns, lines, hbars, heatmap, donut, gantt, kpi, legend, colorAt, colorFor, gauge, spark, compact } from './kierCharts.js';
import { dataTable, copyText, downloadText, exportAllowed } from './kierTable.js';
import { f0, f1, fh, fp, fdp, plDate, section, row, note, select, labeled, chips } from './kierUi.js';

const sumH = (a) => K.sum(a.map((r) => r.h)), sumN = (a) => K.sum(a.map((r) => r.nh));
const topKeys = (g, n, valOf = (a) => sumH(a)) => [...g.entries()].map(([k, a]) => [k, valOf(a)]).sort((a, b) => b[1] - a[1]).slice(0, n).map((x) => x[0]);
const GRAN = [['ym', 'Miesiące'], ['q', 'Kwartały'], ['y', 'Lata']];
const granLabel = (g, k) => (g === 'ym' ? K.monthLabel(k) : k);
const granKeys = (recs, g) => [...new Set(recs.map((r) => r[g]))].sort();
/** Szereg piętrowy: godziny wg [dim] (top n + pozostałe) w okresach [gran]. */
function stackedSeries(recs, dim, gran, n = 8, measure = (a) => sumH(a)) {
  const keys = granKeys(recs, gran), g = K.groupBy(recs, K.DIMS[dim].get), top = topKeys(g, n, measure);
  const byP = K.groupBy(recs, (r) => r[gran]);
  const series = top.map((k, i) => ({ name: k, color: colorFor(k, i), values: keys.map((p) => measure((byP.get(p) || []).filter((r) => K.DIMS[dim].get(r) === k))) }));
  if (g.size > n) { const rest = new Set(top); series.push({ name: 'pozostałe', color: '#bdbdbd', values: keys.map((p) => measure((byP.get(p) || []).filter((r) => !rest.has(K.DIMS[dim].get(r))))) }); }
  return { keys, series };
}

// =====================================================================================================  PRZEGLĄD
export function tabPrzeglad(box, X) {
  const recs = X.recs(), v = X.view.przeglad ||= { gran: 'ym', dim: 'maszyna' };
  if (!recs.length) return box.append(h('div', { class: 'panel' }, 'Brak danych dla wybranych filtrów.'));
  const hs = sumH(recs), nh = sumN(recs), days = new Set(recs.map((r) => r.date)).size, workers = new Set(recs.map((r) => r.name)).size, orders = new Set(recs.map((r) => r.komis)).size, clients = new Set(recs.map((r) => r.client)).size;
  const first = recs.reduce((m, r) => (r.date < m ? r.date : m), '9999'), last = recs.reduce((m, r) => (r.date > m ? r.date : m), '0000');
  box.append(h('div', { class: 'kr-kpis' }, kpi('Godziny razem', f0(hs), `${plDate(first)} – ${plDate(last)}`), kpi('Nadgodziny', f0(nh), fp(hs ? nh / hs * 100 : 0) + ' godzin'), kpi('Wpisy', f0(recs.length)), kpi('Pracownicy', f0(workers)),
    kpi('Zlecenia', f0(orders)), kpi('Klienci', f0(clients)), kpi('Dni z pracą', f0(days)), kpi('Śr. h / dzień', f0(days ? hs / days : 0), 'wszystkie maszyny'), kpi('Śr. h / pracownika w dniu', f1(hs / Math.max(1, new Set(recs.map((r) => r.name + r.date)).size))), X.rate ? kpi('Wartość', f0(hs * X.rate) + ' zł', `stawka ${X.rate} zł/h`) : null));
  const { keys, series } = stackedSeries(recs, v.dim, v.gran, 8);
  const ma = K.movingAvg(keys.map((_, i) => K.sum(series.map((s) => s.values[i] || 0))), v.gran === 'ym' ? 3 : 2);
  box.append(section('Godziny w czasie', row(chips(GRAN, v.gran, (g) => { v.gran = g; X.refresh(); }), labeled('Podział wg', select([['maszyna', 'maszyn'], ['rodzaj', 'rodzaju zlecenia'], ['zmiana', 'zmian'], ['rodzina', 'rodzin operacji'], ['klient', 'klientów'], ['pracownik', 'pracowników']], v.dim, (d) => { v.dim = d; X.refresh(); }))),
    columns(keys.map((k) => granLabel(v.gran, k)), series, { height: 260, line: { name: 'średnia krocząca', values: ma, color: '#d32f2f' }, onBar: (i, si) => { const s = series[si]; if (s.name !== 'pozostałe') X.drill(v.dim, s.name); } }),
    legend(series.map((s) => ({ label: s.name, color: s.color })).concat([{ label: 'średnia krocząca', color: '#d32f2f' }]))));
  // rok do roku
  const years = [...new Set(recs.map((r) => r.y))].sort();
  if (years.length > 1) {
    const byYM = K.groupBy(recs, (r) => r.y + '|' + r.ym.slice(5, 7));
    const ys = years.map((y, i) => ({ name: y, color: colorAt(i), values: K.MONTHS_SHORT.map((_, m) => { const a = byYM.get(y + '|' + String(m + 1).padStart(2, '0')); return a ? sumH(a) : null; }) }));
    box.append(section('Rok do roku (godziny w danym miesiącu)', lines(K.MONTHS_SHORT, ys, { height: 220, minStep: 50 }), legend(ys.map((s) => ({ label: s.name, color: s.color })))));
  }
  const top = (dim, n = 10) => { const g = K.groupBy(recs, K.DIMS[dim].get); return [...g.entries()].map(([label, a]) => ({ label, value: sumH(a), sub: sumN(a) ? 'Nh ' + f0(sumN(a)) : '' })).sort((a, b) => b.value - a.value).slice(0, n); };
  const klabel = (k) => { const i = X.ds.infMap.get(k); return i && i.desc ? `${k} – ${i.desc}` : k; };
  box.append(h('div', { class: 'kr-grid3' },
    section('TOP 10 zleceń', hbars(top('zlecenie').map((it) => ({ ...it, title: klabel(it.label), label: it.label })), { total: hs, labelW: 90, onClick: (it) => X.drill('zlecenie', it.label) })),
    section('TOP 10 klientów', hbars(top('klient'), { total: hs, labelW: 150, onClick: (it) => X.drill('klient', it.label) })),
    section('TOP 10 pracowników', hbars(top('pracownik'), { total: hs, labelW: 150, onClick: (it) => X.drill('pracownik', it.label) }))));
  const pie = (dim, n = 8) => { const g = K.groupBy(recs, K.DIMS[dim].get); const it = [...g.entries()].map(([label, a]) => ({ label, value: sumH(a) })).sort((a, b) => b.value - a.value); const t = it.slice(0, n).map((x, i) => ({ ...x, color: colorFor(x.label, i) })); if (it.length > n) t.push({ label: 'pozostałe', value: K.sum(it.slice(n).map((x) => x.value)), color: '#bdbdbd' }); return t; };
  box.append(h('div', { class: 'kr-grid3' }, section('Zmiany', donut(pie('zmiana'))), section('Rodzaj zlecenia', donut(pie('rodzaj'))), section('Rodziny operacji', donut(pie('rodzina')))));
}

// =====================================================================================================  MASZYNY
export function tabMaszyny(box, X) {
  const recs = X.recs(), v = X.view.maszyny ||= { gran: 'ym', norm: '', with: 'pracownik' };
  const ms = K.machineStats(recs, { capacityPerDay: X.cap }), hs = sumH(recs);
  const workDaysAll = new Set(recs.map((r) => r.date)).size || 1;
  box.append(section('Maszyny (K_Wew) – zestawienie', note(`Maszyna = kod K_Wew pracownika (MPK). „Obciążenie” = godziny / (dni z pracą na tej maszynie × ${X.cap} h). „Udział dni” = dni z pracą maszyny / wszystkie dni w zakresie.`),
    dataTable({ name: 'maszyny', height: Math.min(420, 70 + ms.length * 28), rows: ms, sort: { key: 'h', dir: -1 }, onRow: (r) => X.drill('maszyna', r.mpk), cols: [
      { key: 'mpk', label: 'Maszyna', w: 130, station: true }, { key: 'kwew', label: 'K_Wew', w: 90 }, { key: 'h', label: 'Godziny', num: true, sum: true, bar: true, fmt: fh, w: 90 }, { key: 'pct', label: 'Udział', num: true, get: (r) => (hs ? r.h / hs * 100 : 0), fmt: fp, w: 70 },
      { key: 'nh', label: 'Nadgodz.', num: true, sum: true, fmt: fh, w: 80 }, { key: 'nhPct', label: 'Nh %', num: true, fmt: fp, w: 64 }, { key: 'days', label: 'Dni z pracą', num: true, sum: false, w: 84 }, { key: 'dayShare', label: 'Udział dni', num: true, get: (r) => r.days / workDaysAll * 100, fmt: fp, w: 80 },
      { key: 'perDay', label: 'Śr. h/dzień', num: true, fmt: fh, w: 84 }, { key: 'fte', label: 'Osób/dzień', num: true, get: (r) => r.perDay / X.cap, fmt: f1, w: 84, title: 'Średnie godziny na dzień pracy ÷ ' + X.cap + ' h' },
      { key: 'workers', label: 'Pracownicy', num: true, w: 84 }, { key: 'orders', label: 'Zlecenia', num: true, w: 70 }, { key: 'sI', label: 'Zm. I', num: true, get: (r) => r.shifts.I, fmt: fh, w: 70 }, { key: 'sII', label: 'Zm. II', num: true, get: (r) => r.shifts.II, fmt: fh, w: 70 }, { key: 'sIII', label: 'Zm. III', num: true, get: (r) => r.shifts.III, fmt: fh, w: 70 },
      { key: 'topOrder', label: 'Główne zlecenie', w: 110 }, { key: 'topFam', label: 'Główna rodzina op.', w: 170 }, { key: 'first', label: 'Od', fmt: plDate, w: 84 }, { key: 'last', label: 'Do', fmt: plDate, w: 84 }] }).el));
  const { keys, series } = stackedSeries(recs, 'maszyna', v.gran, 10);
  box.append(section('Godziny maszyn w czasie', chips(GRAN, v.gran, (g) => { v.gran = g; X.refresh(); }), columns(keys.map((k) => granLabel(v.gran, k)), series, { height: 240, stacked: true, onBar: (i, si) => X.drill('maszyna', series[si].name) }), legend(series.map((s) => ({ label: s.name, color: s.color })))));
  // udział procentowy 100%
  const pct = series.map((s) => ({ ...s, values: s.values.map((x, i) => { const t = K.sum(series.map((q) => q.values[i] || 0)); return t ? x / t * 100 : 0; }) }));
  box.append(section('Udział maszyn w godzinach (100% = wszystkie maszyny)', columns(keys.map((k) => granLabel(v.gran, k)), pct, { height: 200, fmt: (x) => Math.round(x) + '%', onBar: (i, si) => X.drill('maszyna', series[si].name) })));
  // mapy cieplne
  const mp = ms.sort((a, b) => b.h - a.h).map((m) => m.mpk), byM = K.groupBy(recs, (r) => r.mpk);
  const per = granKeys(recs, v.gran);
  box.append(section('Mapa cieplna: maszyna × okres (godziny)', heatmap(mp, per.map((p) => granLabel(v.gran, p)), (m, pl) => { const p = per.find((x) => granLabel(v.gran, x) === pl); return sumH((byM.get(m) || []).filter((r) => r[v.gran] === p)); }, { rowTotal: (m) => sumH(byM.get(m) || []), onCell: (m) => X.drill('maszyna', m), hue: 200, minW: v.gran === 'ym' ? 36 : 56 })));
  const wk = topKeys(K.groupBy(recs, (r) => r.name), 25), byW = K.groupBy(recs, (r) => r.name);
  box.append(section('Kto pracuje na jakiej maszynie – godziny pracownika wg maszyny (kolor = udział w czasie pracownika)', heatmap(wk, mp, (w, m) => sumH((byW.get(w) || []).filter((r) => r.mpk === m)), { norm: 'row', hue: 28, rowTotal: (w) => sumH(byW.get(w) || []), onCell: (w, m) => X.drill('pracownik', w), minW: 64 })));
  const fams = K.OP_FAMILIES.filter((f) => recs.some((r) => r.fam === f));
  box.append(section('Co robi się na maszynie – godziny wg rodzin operacji (kolor = udział w czasie maszyny)', heatmap(mp, fams, (m, f) => sumH((byM.get(m) || []).filter((r) => r.fam === f)), { norm: 'row', hue: 130, onCell: (m) => X.drill('maszyna', m), minW: 70, rowTotal: (m) => sumH(byM.get(m) || []) })));
  box.append(section('Zmiany i dni tygodnia – godziny wg maszyny', h('div', { class: 'kr-grid2' },
    heatmap(mp, K.SHIFTS, (m, s) => sumH((byM.get(m) || []).filter((r) => r.shift === s)), { norm: 'row', hue: 260, minW: 70 }), heatmap(mp, K.DOW_PL, (m, d) => sumH((byM.get(m) || []).filter((r) => K.DOW_PL[r.dow] === d)), { norm: 'row', hue: 330, minW: 50 }))));
}

// =====================================================================================================  ZLECENIA
export function tabZlecenia(box, X) {
  const v = X.view.zlecenia ||= { hideMpk: true, minH: 0, open: false };
  let recs = X.recs(); if (v.hideMpk) recs = recs.filter((r) => r.kind !== 'Centrum kosztów (MPK)');
  let os = K.orderStats(recs, { rate: X.rate });
  if (v.open) os = os.filter((o) => o.status !== 'Zakończone');
  if (v.minH) os = os.filter((o) => o.h >= v.minH);
  const hs = K.sum(os.map((o) => o.h)), maxDate = X.ds.maxDate;
  const par = K.pareto(os.map((o) => ({ key: o.komis, value: o.h })));
  const withBudget = os.filter((o) => o.burn !== null && o.burn !== undefined), over = withBudget.filter((o) => o.burn > 100);
  box.append(row(h('label', {}, h('input', { type: 'checkbox', checked: v.hideMpk, onchange: (e) => { v.hideMpk = e.target.checked; X.refresh(); } }), ' bez centrów kosztów (606-…, 604-… itp.)'),
    h('label', {}, h('input', { type: 'checkbox', checked: v.open, onchange: (e) => { v.open = e.target.checked; X.refresh(); } }), ' tylko niezakończone'), labeled('Min. godzin', h('input', { type: 'number', min: 0, value: v.minH || '', style: { width: '80px' }, onchange: (e) => { v.minH = Number(e.target.value) || 0; X.refresh(); } }))));
  const med = K.median(os.map((o) => o.h)), conc = K.concentration(os.map((o) => o.h), 10);
  box.append(h('div', { class: 'kr-kpis' }, kpi('Zleceń', f0(os.length)), kpi('Godziny', f0(hs)), kpi('Średnio h / zlecenie', f0(K.mean(os.map((o) => o.h)))), kpi('Mediana h', f0(med)), kpi('Zleceń = 80% godzin', f0(par.n80), os.length ? fp(par.n80 / os.length * 100) + ' wszystkich' : ''), kpi('Udział TOP 10', fp(conc.top)),
    kpi('Ze słownikiem budżetu', f0(withBudget.length), over.length ? `${over.length} przekroczyło 100%` : 'żadne >100%', { color: over.length ? '#d32f2f' : '' }), kpi('Śr. czas trwania', f0(K.mean(os.map((o) => o.span))) + ' dni')));
  box.append(section('Zlecenia (kliknij wiersz – karta zlecenia)', note('„Godziny/budżet” = godziny z historii do wartości „Budżet całość” z arkusza Inf (jednostka jak w arkuszu). „h/t” = godziny na tonę masy.'),
    dataTable({ name: 'zlecenia', height: 520, rows: os, sort: { key: 'h', dir: -1 }, onRow: (r) => X.drill('zlecenie', r.komis), cols: [
      { key: 'komis', label: 'Zlecenie', w: 100 }, { key: 'client', label: 'Klient', w: 140 }, { key: 'desc', label: 'Opis', w: 240 }, { key: 'status', label: 'Status', w: 90 }, { key: 'kind', label: 'Rodzaj', w: 140 },
      { key: 'h', label: 'Godziny', num: true, sum: true, bar: true, fmt: fh, w: 90 }, { key: 'nh', label: 'Nadg.', num: true, sum: true, fmt: fh, w: 64 }, { key: 'nhPct', label: 'Nh %', num: true, fmt: fp, w: 56 }, { key: 'workers', label: 'Prac.', num: true, w: 50 }, { key: 'machines', label: 'Masz.', num: true, w: 50 }, { key: 'days', label: 'Dni pracy', num: true, w: 70 },
      { key: 'first', label: 'Pierwszy wpis', fmt: plDate, w: 96 }, { key: 'last', label: 'Ostatni wpis', fmt: plDate, w: 96 }, { key: 'span', label: 'Trwa (dni)', num: true, w: 76 }, { key: 'idle', label: 'Dni od ost. wpisu', num: true, get: (r) => (maxDate ? K.daysBetween(r.last, maxDate) : 0), w: 110 },
      { key: 'topMpk', label: 'Główna maszyna', w: 110, station: true }, { key: 'topFam', label: 'Główna rodzina op.', w: 160 }, { key: 'budget', label: 'Budżet', num: true, fmt: (x) => (x ? f0(x) : ''), w: 80 }, { key: 'burn', label: 'Godz./budżet', num: true, w: 110, fmt: (x) => (x === null || x === undefined ? '' : f0(x) + '%'), render: (r) => (r.burn === null || r.burn === undefined ? '' : gauge(r.burn)) },
      { key: 'masa', label: 'Masa', num: true, fmt: (x) => (x ? f0(x) : ''), w: 70 }, { key: 'hPerT', label: 'h/t', num: true, fmt: (x) => (x ? f1(x) : ''), w: 60 }, X.rate ? { key: 'cost', label: 'Wartość zł', num: true, sum: true, fmt: f0, w: 90 } : null].filter(Boolean) }).el));
  box.append(h('div', { class: 'kr-grid2' },
    section('Krzywa Pareto zleceń (skumulowany udział godzin)', lines(par.items.slice(0, 80).map((_, i) => String(i + 1)), [{ name: 'skumulowany %', color: '#4e79a7', values: par.items.slice(0, 80).map((x) => x.cum), area: true }], { height: 200, fmt: (x) => Math.round(x) + '%', minStep: 10 }), note(`${par.n80} z ${os.length} zleceń daje 80% godzin.`)),
    section('Rozkład godzin na zlecenie', (() => { const edges = [0, 8, 24, 80, 240, 800, 2400, 1e9]; const labs = ['<8 h', '8–24', '24–80', '80–240', '240–800', '800–2400', '>2400']; return hbars(labs.map((l, i) => ({ label: l, value: os.filter((o) => o.h >= edges[i] && o.h < edges[i + 1]).length })), { fmt: (x) => f0(x) + ' zleceń', labelW: 90 }); })())));
  const g = os.slice().sort((a, b) => b.h - a.h).slice(0, 30);
  if (g.length) box.append(section('Oś czasu – 30 największych zleceń (od pierwszego do ostatniego wpisu)', gantt(g.map((o, i) => ({ label: `${o.komis} ${o.client === '(nie ma w słowniku)' ? '' : o.client}`.trim(), from: o.first, to: o.last, value: o.h, komis: o.komis, color: colorAt(i) })), g.reduce((m, o) => (o.first < m ? o.first : m), '9999-12-31'), g.reduce((m, o) => (o.last > m ? o.last : m), '0000-01-01'), { onClick: (it) => X.drill('zlecenie', it.komis) })));
  const yrs = K.groupBy(os.filter((o) => o.ky), (o) => String(o.ky));
  if (yrs.size > 1) box.append(section('Zlecenia wg roku zlecenia (z numeru)', hbars([...yrs.entries()].sort().map(([y, a]) => ({ label: y, value: K.sum(a.map((o) => o.h)), sub: `${a.length} zleceń` })), { fmt: f0, labelW: 60 })));
  if (over.length) box.append(section('⚠ Zlecenia powyżej budżetu', hbars(over.sort((a, b) => b.burn - a.burn).slice(0, 15).map((o) => ({ label: o.komis, value: o.burn, sub: `${f0(o.h)} h · ${o.client}`, color: '#d32f2f' })), { fmt: (x) => f0(x) + '%', labelW: 90, onClick: (it) => X.drill('zlecenie', it.label) })));
}

// =====================================================================================================  KLIENCI
export function tabKlienci(box, X) {
  const recs = X.recs().filter((r) => r.kind !== 'Centrum kosztów (MPK)'), v = X.view.klienci ||= { gran: 'y' };
  const g = K.groupBy(recs, (r) => r.client), hs = sumH(recs);
  const cs = [...g.entries()].map(([client, a]) => { const os = K.orderStats(a, { rate: X.rate }); const h0 = sumH(a); return { client, h: h0, nh: sumN(a), orders: os.length, workers: new Set(a.map((r) => r.name)).size, first: a.reduce((m, r) => (r.date < m ? r.date : m), '9999'), last: a.reduce((m, r) => (r.date > m ? r.date : m), '0000'), masa: K.sum(os.map((o) => o.masa)), budget: K.sum(os.map((o) => o.budget)), hPerT: K.sum(os.map((o) => o.masa)) ? h0 / (K.sum(os.map((o) => o.masa)) / 1000) : null, perOrder: os.length ? h0 / os.length : 0 }; });
  const conc = K.concentration(cs.map((c) => c.h), 5);
  box.append(h('div', { class: 'kr-kpis' }, kpi('Klientów', f0(cs.length)), kpi('Godziny (bez MPK)', f0(hs)), kpi('Udział TOP 5', fp(conc.top)), kpi('Koncentracja HHI', f0(conc.hhi), conc.hhi > 2500 ? 'wysoka' : conc.hhi > 1500 ? 'umiarkowana' : 'niska')));
  box.append(section('Klienci', dataTable({ name: 'klienci', height: 420, rows: cs, sort: { key: 'h', dir: -1 }, onRow: (r) => X.drill('klient', r.client), cols: [
    { key: 'client', label: 'Klient', w: 220 }, { key: 'h', label: 'Godziny', num: true, sum: true, bar: true, fmt: fh, w: 100 }, { key: 'pct', label: 'Udział', num: true, get: (r) => (hs ? r.h / hs * 100 : 0), fmt: fp, w: 70 }, { key: 'nh', label: 'Nadg.', num: true, sum: true, fmt: fh, w: 70 }, { key: 'orders', label: 'Zleceń', num: true, sum: true, w: 70 }, { key: 'perOrder', label: 'h / zlecenie', num: true, fmt: fh, w: 90 }, { key: 'workers', label: 'Pracownicy', num: true, w: 84 },
    { key: 'first', label: 'Pierwszy wpis', fmt: plDate, w: 96 }, { key: 'last', label: 'Ostatni wpis', fmt: plDate, w: 96 }, { key: 'masa', label: 'Masa', num: true, fmt: (x) => (x ? f0(x) : ''), w: 80 }, { key: 'hPerT', label: 'h/t', num: true, fmt: (x) => (x ? f1(x) : ''), w: 60 }, { key: 'budget', label: 'Budżet', num: true, fmt: (x) => (x ? f0(x) : ''), w: 90 }] }).el));
  const { keys, series } = stackedSeries(recs, 'klient', v.gran, 8);
  box.append(section('Godziny klientów w czasie', chips(GRAN, v.gran, (x) => { v.gran = x; X.refresh(); }), columns(keys.map((k) => granLabel(v.gran, k)), series, { height: 240, onBar: (i, si) => { if (series[si].name !== 'pozostałe') X.drill('klient', series[si].name); } }), legend(series.map((s) => ({ label: s.name, color: s.color })))));
  const top = cs.sort((a, b) => b.h - a.h).slice(0, 20).map((c) => c.client), yrs = granKeys(recs, 'y');
  box.append(section('Klient × rok (godziny)', heatmap(top, yrs, (c, y) => sumH((g.get(c) || []).filter((r) => r.y === y)), { rowTotal: (c) => sumH(g.get(c) || []), onCell: (c) => X.drill('klient', c), hue: 20, minW: 70 })));
}

// =====================================================================================================  PRACOWNICY
export function tabPracownicy(box, X) {
  const recs = X.recs(), v = X.view.pracownicy ||= { top: 25 };
  const ws = K.workerStats(recs), hs = sumH(recs), months = K.monthsRange(recs.reduce((m, r) => (r.date < m ? r.date : m), '9999-12').slice(0, 7), recs.reduce((m, r) => (r.date > m ? r.date : m), '0000-01').slice(0, 7));
  const byW = K.groupBy(recs, (r) => r.name);
  const sparkOf = (name) => { const a = byW.get(name) || [], m = K.groupBy(a, (r) => r.ym); return months.slice(-24).map((x) => (m.has(x) ? sumH(m.get(x)) : 0)); };
  box.append(h('div', { class: 'kr-kpis' }, kpi('Pracowników', f0(ws.length)), kpi('Godziny', f0(hs)), kpi('Nadgodziny', f0(sumN(recs)), fp(hs ? sumN(recs) / hs * 100 : 0)), kpi('Śr. h / pracownika', f0(ws.length ? hs / ws.length : 0)), kpi('Pracujący w weekendy', f0(ws.filter((w) => w.weekendDays).length), 'osób')));
  box.append(section('Pracownicy (kliknij – karta pracownika)', dataTable({ name: 'pracownicy', height: 460, rows: ws, sort: { key: 'h', dir: -1 }, onRow: (r) => X.drill('pracownik', r.name), cols: [
    { key: 'name', label: 'Pracownik', w: 160, person: true }, { key: 'h', label: 'Godziny', num: true, sum: true, bar: true, fmt: fh, w: 90 }, { key: 'pct', label: 'Udział', num: true, get: (r) => (hs ? r.h / hs * 100 : 0), fmt: fp, w: 64 }, { key: 'nh', label: 'Nadg.', num: true, sum: true, fmt: fh, w: 70 }, { key: 'nhPct', label: 'Nh %', num: true, fmt: fp, w: 56 },
    { key: 'days', label: 'Dni', num: true, w: 50 }, { key: 'perDay', label: 'Śr. h/dzień', num: true, fmt: fh, w: 84 }, { key: 'maxDay', label: 'Max h w dniu', num: true, fmt: fh, w: 94 }, { key: 'orders', label: 'Zleceń', num: true, w: 64 }, { key: 'machines', label: 'Maszyn', num: true, w: 64 },
    { key: 'topMpk', label: 'Główna maszyna', w: 110, station: true }, { key: 'topMpkPct', label: '% na niej', num: true, fmt: fp, w: 70 }, { key: 'sI', label: 'Zm. I', num: true, get: (r) => r.shifts.I, fmt: fh, w: 64 }, { key: 'sII', label: 'Zm. II', num: true, get: (r) => r.shifts.II, fmt: fh, w: 64 }, { key: 'sIII', label: 'Zm. III', num: true, get: (r) => r.shifts.III, fmt: fh, w: 64 },
    { key: 'weekendDays', label: 'Dni w weekend', num: true, w: 90 }, { key: 'topOrder', label: 'Główne zlecenie', w: 100 }, { key: 'first', label: 'Od', fmt: plDate, w: 84 }, { key: 'last', label: 'Do', fmt: plDate, w: 84 },
    { key: 'spark', label: 'Ostatnie 24 mies.', get: (r) => 0, filter: false, w: 110, render: (r) => spark(sparkOf(r.name), { w: 100 }) }] }).el));
  const topN = ws.sort((a, b) => b.h - a.h).slice(0, v.top).map((w) => w.name);
  box.append(section('Mapa cieplna: pracownik × miesiąc (godziny)', row(labeled('Pokaż', select([[15, 'TOP 15'], [25, 'TOP 25'], [40, 'TOP 40'], [200, 'wszystkich']], v.top, (x) => { v.top = Number(x); X.refresh(); }))),
    heatmap(topN, months.map(K.monthLabel), (w, ml) => { const m = months.find((x) => K.monthLabel(x) === ml); return sumH((byW.get(w) || []).filter((r) => r.ym === m)); }, { rowTotal: (w) => sumH(byW.get(w) || []), onCell: (w) => X.drill('pracownik', w), hue: 150, minW: 34 })));
  const ms = topKeys(K.groupBy(recs, (r) => r.mpk), 12);
  box.append(section('Macierz kompetencji: pracownik × maszyna (kolor = udział maszyny w czasie pracownika)', heatmap(topN, ms, (w, m) => sumH((byW.get(w) || []).filter((r) => r.mpk === m)), { norm: 'row', hue: 28, rowTotal: (w) => sumH(byW.get(w) || []), onCell: (w) => X.drill('pracownik', w), minW: 70 })));
  const fams = K.OP_FAMILIES.filter((f) => recs.some((r) => r.fam === f));
  box.append(section('Profil operacji: pracownik × rodzina operacji (kolor = udział w czasie pracownika)', heatmap(topN, fams, (w, f) => sumH((byW.get(w) || []).filter((r) => r.fam === f)), { norm: 'row', hue: 280, onCell: (w) => X.drill('pracownik', w), minW: 66 })));
  box.append(h('div', { class: 'kr-grid2' }, section('Wszechstronność (liczba maszyn z ≥10% czasu pracownika)', hbars(ws.map((w) => ({ label: w.name, value: [...K.groupBy(byW.get(w.name) || [], (r) => r.mpk).values()].filter((a) => sumH(a) / w.h >= 0.1).length })).sort((a, b) => b.value - a.value).slice(0, 15), { fmt: f0, labelW: 150, onClick: (it) => X.drill('pracownik', it.label) })),
    section('Pracownicy wg godzin dziennie (śr. h w dniu pracy)', hbars(ws.filter((w) => w.days >= 5).map((w) => ({ label: w.name, value: w.perDay })).sort((a, b) => b.value - a.value).slice(0, 15), { fmt: f1, labelW: 150, onClick: (it) => X.drill('pracownik', it.label) }))));
}

// =====================================================================================================  OPERACJE
export function tabOperacje(box, X) {
  const recs = X.recs(), v = X.view.operacje ||= { by: 'fam', gran: 'y' };
  const hs = sumH(recs);
  box.append(row(chips([['fam', 'Rodziny operacji'], ['op', 'Opisy operacji'], ['at', 'Kod @@']], v.by, (x) => { v.by = x; X.refresh(); })), note('Opis operacji jest czyszczony: bez kodów „##nn” i „@@n” (kody dostępne jako osobny wymiar), z poprawionymi najczęstszymi literówkami; rodzina wg pierwszych słów opisu.'));
  const dim = v.by === 'fam' ? 'rodzina' : v.by === 'op' ? 'operacja' : 'kodAt';
  const g = K.groupBy(recs, K.DIMS[dim].get);
  const rows = [...g.entries()].map(([key, a]) => ({ key, fam: a[0].fam, h: sumH(a), nh: sumN(a), n: a.length, workers: new Set(a.map((r) => r.name)).size, orders: new Set(a.map((r) => r.komis)).size, machines: new Set(a.map((r) => r.mpk)).size, avg: sumH(a) / a.length, first: a.reduce((m, r) => (r.date < m ? r.date : m), '9999'), last: a.reduce((m, r) => (r.date > m ? r.date : m), '0000'), top: topKeys(K.groupBy(a, (r) => r.mpk), 1)[0] || '' }));
  box.append(h('div', { class: 'kr-kpis' }, kpi('Różnych pozycji', f0(rows.length)), kpi('Godziny', f0(hs)), kpi('Śr. h / wpis', f1(recs.length ? hs / recs.length : 0))));
  box.append(section(v.by === 'fam' ? 'Rodziny operacji' : v.by === 'op' ? 'Opisy operacji (po oczyszczeniu)' : 'Kody @@ w opisach', dataTable({ name: 'operacje', height: 460, rows, sort: { key: 'h', dir: -1 }, onRow: (r) => X.drill(dim, r.key), cols: [
    { key: 'key', label: v.by === 'fam' ? 'Rodzina' : v.by === 'op' ? 'Operacja' : 'Kod', w: v.by === 'op' ? 380 : 220 }, v.by === 'op' ? { key: 'fam', label: 'Rodzina', w: 170 } : null, { key: 'h', label: 'Godziny', num: true, sum: true, bar: true, fmt: fh, w: 90 }, { key: 'pct', label: 'Udział', num: true, get: (r) => (hs ? r.h / hs * 100 : 0), fmt: fp, w: 64 }, { key: 'nh', label: 'Nadg.', num: true, sum: true, fmt: fh, w: 70 }, { key: 'n', label: 'Wpisów', num: true, sum: true, w: 70 }, { key: 'avg', label: 'Śr. h/wpis', num: true, fmt: fh, w: 80 },
    { key: 'workers', label: 'Prac.', num: true, w: 54 }, { key: 'orders', label: 'Zleceń', num: true, w: 64 }, { key: 'machines', label: 'Masz.', num: true, w: 54 }, { key: 'top', label: 'Główna maszyna', w: 110 }, { key: 'first', label: 'Pierwszy', fmt: plDate, w: 84 }, { key: 'last', label: 'Ostatni', fmt: plDate, w: 84 }].filter(Boolean) }).el));
  if (v.by !== 'op') {
    const { keys, series } = stackedSeries(recs, dim, v.gran, 10);
    box.append(section('W czasie', chips(GRAN, v.gran, (x) => { v.gran = x; X.refresh(); }), columns(keys.map((k) => granLabel(v.gran, k)), series, { height: 230, onBar: (i, si) => { if (series[si].name !== 'pozostałe') X.drill(dim, series[si].name); } }), legend(series.map((s) => ({ label: s.name, color: s.color })))));
  }
  const ms = topKeys(K.groupBy(recs, (r) => r.mpk), 10), top = topKeys(g, 18);
  box.append(section(`Mapa cieplna: ${K.DIMS[dim].label.toLowerCase()} × maszyna`, heatmap(top, ms, (k, m) => sumH((g.get(k) || []).filter((r) => r.mpk === m)), { norm: 'row', hue: 200, rowTotal: (k) => sumH(g.get(k) || []), onCell: (k) => X.drill(dim, k), minW: 70 })));
}

// =====================================================================================================  PIVOT
const PIV_MAX = 1000;          // maks. wierszy / kolumn tabeli przestawnej
const PIV_CELLS = 60000;       // maks. komórek rysowanych naraz (wiersze × kolumny × miary) – nadmiar kolumn jest pomijany z informacją
/** Bezpiecznik: przy zbyt wielu komórkach obcina kolumny; zwraca liczbę pominiętych kolumn. */
function capCells(nRows, cols, nM) { const fit = Math.max(1, Math.floor(PIV_CELLS / Math.max(1, nRows * nM)) - 1); if (cols.length <= fit) return 0; const cut = cols.length - fit; cols.length = fit; return cut; }
const PIV_NORM = [['', 'wartości'], ['row', '% wiersza'], ['col', '% kolumny'], ['all', '% całości']];
export function tabPivot(box, X) {
  const v = X.view.pivot ||= { ...(() => { try { return JSON.parse(localStorage.getItem('kier.pivot') || '{}'); } catch { return {}; } })() };
  v.rowDim ||= 'maszyna'; v.colDim ??= 'rok'; v.measure ||= 'h'; v.topRows ??= 30; v.topCols ??= 24;
  // limit 1000 wierszy i 1000 kolumn: „wszystkie” (0) i większe wartości z pamięci – 1000 (przy całej historii tabela zawieszała program)
  const cap = (x, d) => { const n = Number(x); return !(n > 0) || n > PIV_MAX ? (n === 0 || n > PIV_MAX ? PIV_MAX : d) : n; };
  v.topRows = cap(v.topRows, 30); v.topCols = cap(v.topCols, 24); v.norm ??= ''; v.heat ??= true; v.rowDim2 ??= '';
  // kilka wymiarów w wierszach i kolumnach (hierarchia) i druga miara – stare ustawienia (jeden wymiar) przechodzą same
  v.rowDims = (Array.isArray(v.rowDims) && v.rowDims.length ? v.rowDims : [v.rowDim]).filter((d) => K.DIMS[d]); if (!v.rowDims.length) v.rowDims = ['maszyna'];
  v.colDims = (Array.isArray(v.colDims) ? v.colDims : v.colDim ? [v.colDim] : []).filter((d) => K.DIMS[d]);
  v.measure2 ??= ''; v.subtotals ??= true;
  v.rowDim = v.rowDims[0]; v.colDim = v.colDims[0] || '';
  const save = () => { try { localStorage.setItem('kier.pivot', JSON.stringify(v)); } catch { /* */ } };
  const recs = X.recs(), dimOpts = Object.entries(K.DIMS).map(([k, d]) => [k, d.label]);
  const multi = v.rowDims.length > 1 || v.colDims.length > 1 || !!v.measure2;
  /** Lista wymiarów (wiersze / kolumny): ◂ ▸ – kolejność poziomów, ✕ – usuń, „+ dodaj…” – kolejny poziom. */
  const dimList = (arr, min) => h('span', { class: 'kr-chips', style: { display: 'inline-flex', flexWrap: 'wrap', gap: '3px', alignItems: 'center' } },
    ...arr.map((d, i) => h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '1px', border: '1px solid #9db4d6', borderRadius: '10px', padding: '0 2px 0 7px', background: '#eef4fc', color: '#123', fontSize: '12px' } },
      (i ? '› ' : '') + K.DIMS[d].label,
      h('button', { class: 'btn small', style: { padding: '0 3px', border: 0, background: 'none' }, title: 'Poziom wyżej', disabled: !i, onclick: () => { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; save(); X.refresh(); } }, '◂'),
      h('button', { class: 'btn small', style: { padding: '0 3px', border: 0, background: 'none' }, title: 'Poziom niżej', disabled: i === arr.length - 1, onclick: () => { [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; save(); X.refresh(); } }, '▸'),
      h('button', { class: 'btn small', style: { padding: '0 3px', border: 0, background: 'none' }, title: 'Usuń poziom', disabled: arr.length <= min, onclick: () => { arr.splice(i, 1); save(); X.refresh(); } }, '✕'))),
    arr.length < 5 ? select([['', '+ dodaj…'], ...dimOpts.filter(([k]) => !arr.includes(k))], '', (x) => { if (x) { arr.push(x); save(); X.refresh(); } }, { title: 'Dodaj kolejny poziom (np. Dzień › Maszyna › Operacja › Pracownik)' }) : null);
  const p = K.pivot(recs, v.rowDim, v.colDim || null, v.measure, { rate: X.rate, topRows: v.topRows, topCols: v.topCols });
  const cutCols = capCells(p.rows.length, p.cols, 1);
  const M = K.MEASURES[v.measure];
  const fmtv0 = (x, unit, pct) => (x === null || x === undefined ? '' : pct ? f1(x) + '%' : unit === '%' ? f1(x) : unit === 'zł' ? f0(x) : (Math.abs(x) >= 100 ? f0(x) : f1(x)));
  const fmtv = (x) => (x === null || x === undefined ? '' : v.norm ? f1(x) + '%' : M.unit === '%' ? f1(x) : M.unit === 'zł' ? f0(x) : (Math.abs(x) >= 100 ? f0(x) : f1(x)));
  box.append(section('Tabela przestawna – dowolne wymiary i miary', row(
    labeled('Wiersze', dimList(v.rowDims, 1)), labeled('Kolumny', dimList(v.colDims, 0)),
    labeled('Miara', select(K.MEASURE_KEYS.map((k) => [k, K.MEASURES[k].label]), v.measure, (x) => { v.measure = x; save(); X.refresh(); })),
    labeled('Druga miara', select([['', '(brak)'], ...K.MEASURE_KEYS.filter((k) => k !== v.measure).map((k) => [k, K.MEASURES[k].label])], v.measure2, (x) => { v.measure2 = x; save(); X.refresh(); })),
    v.rowDims.length > 1 ? h('label', { title: 'Wiersze sum częściowych dla poziomów nadrzędnych' }, h('input', { type: 'checkbox', checked: v.subtotals, onchange: (e) => { v.subtotals = e.target.checked; save(); X.refresh(); } }), ' sumy częściowe') : null,
    labeled('Pokaż', select([['wartości', 'wartości'], ['row', '% wiersza'], ['col', '% kolumny'], ['all', '% całości']].map(([a, b]) => [a === 'wartości' ? '' : a, b]), v.norm, (x) => { v.norm = x; save(); X.refresh(); })), labeled('Max wierszy', select([[10, '10'], [30, '30'], [100, '100'], [300, '300'], [1000, '1000 (maks.)']], v.topRows, (x) => { v.topRows = Number(x); save(); X.refresh(); })), labeled('Max kolumn', select([[12, '12'], [24, '24'], [60, '60'], [200, '200'], [1000, '1000 (maks.)']], v.topCols, (x) => { v.topCols = Number(x); save(); X.refresh(); })),
    h('label', {}, h('input', { type: 'checkbox', checked: v.heat, onchange: (e) => { v.heat = e.target.checked; save(); X.refresh(); } }), ' kolory'),
    ...(exportAllowed() ? [h('button', { class: 'btn small', onclick: () => copyText(K.toTsv(multi ? mm.matrix() : matrix()), 'Skopiowano tabelę przestawną.') }, '⧉ Kopiuj'), h('button', { class: 'btn small', onclick: () => downloadText('pivot.csv', K.toCsv(multi ? mm.matrix() : matrix())) }, '⬇ CSV')] : []))));
  let mm = null;
  if (multi) { mm = pivotMultiView(box, X, recs, v, fmtv0); return; }
  function cellVal(rowObj, c) {
    const raw = c === null ? rowObj.total : rowObj.cells[c]; if (raw === null || raw === undefined) return null;
    if (!v.norm) return raw;
    if (v.norm === 'row') return rowObj.total ? raw / rowObj.total * 100 : 0;
    if (v.norm === 'col') { const t = c === null ? p.grand : p.colTotals[c]; return t ? raw / t * 100 : 0; }
    return p.grand ? raw / p.grand * 100 : 0;
  }
  function matrix() { return [[K.DIMS[v.rowDim].label, ...p.cols, 'Razem'], ...p.rows.map((r) => [r.key, ...p.cols.map((c) => { const x = cellVal(r, c); return x === null ? '' : Math.round(x * 100) / 100; }), Math.round(cellVal(r, null) * 100) / 100]), ['Razem', ...p.cols.map((c) => Math.round((v.norm ? (v.norm === 'col' ? 100 : p.grand ? p.colTotals[c] / p.grand * 100 : 0) : p.colTotals[c]) * 100) / 100), Math.round((v.norm ? 100 : p.grand) * 100) / 100]]; }
  if (!p.rows.length) return box.append(h('div', { class: 'panel' }, 'Brak danych.'));
  const cols = p.cols;
  const rowsKeys = p.rows.map((r) => r.key), byKey = new Map(p.rows.map((r) => [r.key, r]));
  const subsetFor = (rk, ck) => recs.filter((r) => K.DIMS[v.rowDim].get(r) === rk && (ck === null || K.DIMS[v.colDim].get(r) === ck));
  const drillCell = (rk, ck) => X.drill(v.rowDim, rk, { baseRecs: ck === null ? recs : subsetFor(rk, ck), title: `${K.DIMS[v.rowDim].label}: ${rk}${ck !== null ? ` · ${K.DIMS[v.colDim].label}: ${ck}` : ''}` });
  if (cutCols) box.append(h('div', { class: 'muted', style: { fontSize: '12px' } }, `Za dużo komórek naraz – pominięto ${cutCols} kolumn (zmniejsz „Max wierszy” albo zawęź filtry).`));
  if (v.colDim) {
    box.append(heatmap(rowsKeys, cols, (rk, ck) => { const x = cellVal(byKey.get(rk), ck); return x === null ? null : x; }, { fmt: fmtv, rowTotal: (rk) => cellVal(byKey.get(rk), null), colTotal: (ck) => (v.norm ? (v.norm === 'col' ? 100 : p.grand ? p.colTotals[ck] / p.grand * 100 : 0) : p.colTotals[ck]), onCell: drillCell, scale: 'sqrt', hue: 210, corner: K.DIMS[v.rowDim].label + ' ╲ ' + K.DIMS[v.colDim].label, minW: 56 }));
  } else {
    box.append(hbars(p.rows.map((r) => ({ label: r.key, value: r.total })), { fmt: fmtv, labelW: 240, onClick: (it) => drillCell(it.label, null), total: M.unit === 'h' ? p.grand : null }), h('div', { class: 'muted' }, `Razem: ${fmtv(p.grand)} ${M.unit}`));
  }
  const timeDims = ['rok', 'kwartal', 'miesiac', 'tydzien', 'dzien'];
  if (v.colDim && (timeDims.includes(v.colDim) || timeDims.includes(v.rowDim)) && !v.norm && ['h', 'nh', 'reg', 'n', 'cost'].includes(v.measure)) {
    const timeIsCol = timeDims.includes(v.colDim), labels = timeIsCol ? cols : p.rows.map((r) => r.key).sort();
    const cats = timeIsCol ? p.rows.slice(0, 10) : cols.slice(0, 10);
    const series = timeIsCol ? cats.map((r, i) => ({ name: r.key, color: colorFor(r.key, i), values: cols.map((c) => r.cells[c] || 0) })) : cats.map((c, i) => ({ name: c, color: colorFor(c, i), values: labels.map((l) => (byKey.get(l) ? byKey.get(l).cells[c] || 0 : 0)) }));
    if (labels.length <= 366) box.append(section('Wykres', columns(labels.map((l) => (/^\d{4}-\d{2}$/.test(l) ? K.monthLabel(l) : l)), series, { height: 230 }), legend(series.map((s) => ({ label: s.name, color: s.color })))));
  }
}

/**
 * Pivot wielopoziomowy (kilka wymiarów w wierszach / kolumnach, do dwóch miar): tabela z nagłówkami kolumn piętrowymi (scalone komórki), w wierszach
 * kolumna na każdy wymiar (powtórzenia wartości nadrzędnych ukryte), sumy częściowe poziomów, Σ wiersza i kolumny, kolor wg wartości (osobno dla każdej miary).
 * Kliknięcie komórki – wiersze źródłowe (drill). Zwraca { matrix() } do kopiowania / CSV.
 */
function pivotMultiView(box, X, recs, v, fmt) {
  const p = K.pivotMulti(recs, v.rowDims, v.colDims, [v.measure, v.measure2].filter(Boolean), { rate: X.rate, topRows: v.topRows, topCols: v.topCols, subtotals: v.subtotals });
  const nM = p.measures.length;
  p.truncatedCols += capCells(p.rows.length, p.cols, nM);   // bezpiecznik liczby komórek
  const mLab = p.measures.map((k) => K.MEASURES[k].label), rds = p.rowDims, cds = p.colDims;
  const api = { matrix: () => [] };
  if (!p.rows.length) { box.append(h('div', { class: 'panel' }, 'Brak danych.')); return api; }
  const norm = (row, ck, m) => {   // wartość komórki z uwzględnieniem „Pokaż: % …”
    const raw = ck === null ? row.total[m] : (row.cells[ck] || [])[m]; if (raw === null || raw === undefined) return null;
    if (!v.norm) return raw;
    if (v.norm === 'row') return row.total[m] ? raw / row.total[m] * 100 : 0;
    if (v.norm === 'col') { const t = ck === null ? p.grand[m] : (p.colTotals[ck] || [])[m]; return t ? raw / t * 100 : 0; }
    return p.grand[m] ? raw / p.grand[m] * 100 : 0;
  };
  const totalRow = { keys: [], level: -2, cells: p.colTotals, total: p.grand };
  const f = (x, m) => fmt(x, p.units[m], !!v.norm);
  // kolor: maksimum każdej miary z komórek liści
  const max = p.measures.map((_, m) => { let x = 0; for (const r of p.rows) if (r.level === -1) for (const c of p.cols) { const y = norm(r, c.key, m); if (y > x) x = y; } return x; });
  const hue = [210, 28];
  const shade = (x, m) => (v.heat && x > 0 && max[m] ? `hsla(${hue[m]},70%,50%,${(0.08 + Math.sqrt(x / max[m]) * 0.7).toFixed(3)})` : '');
  const subsetFor = (row, ck) => {
    const col = ck === null ? null : p.cols.find((c) => c.key === ck);
    return recs.filter((r) => row.keys.every((k, i) => K.DIMS[rds[i]].get(r) === k) && (!col || col.keys.every((k, i) => K.DIMS[cds[i]].get(r) === k)));
  };
  const drill = (row, ck) => {
    if (!row.keys.length && ck === null) return;
    const col = ck === null ? null : p.cols.find((c) => c.key === ck);
    const title = [...row.keys.map((k, i) => `${K.DIMS[rds[i]].label}: ${k}`), ...(col ? col.keys.map((k, i) => `${K.DIMS[cds[i]].label}: ${k}`) : [])].join(' · ');
    X.drill(row.keys.length ? rds[0] : cds[0], row.keys.length ? row.keys[0] : col.keys[0], { baseRecs: subsetFor(row, ck), title });
  };
  // ---- nagłówek ----
  const thead = h('thead', {});
  const hdrRows = Math.max(cds.length, 1) + (nM > 1 ? 1 : 0);
  const corner = (cells) => cells;
  if (cds.length) {
    for (let L = 0; L < cds.length; L++) {
      const tr = h('tr', {});
      if (L === 0) tr.append(...corner(rds.map((d) => h('th', { class: 'kr-rowh kr-corner', rowspan: hdrRows, style: { verticalAlign: 'bottom' } }, K.DIMS[d].label))));
      for (let i = 0; i < p.cols.length;) {
        let j = i + 1; const pre = p.cols[i].keys.slice(0, L + 1).join('\u0001');
        while (j < p.cols.length && p.cols[j].keys.slice(0, L + 1).join('\u0001') === pre) j++;
        tr.append(h('th', { colspan: (j - i) * nM, title: `${K.DIMS[cds[L]].label}: ${p.cols[i].keys[L]}`, style: { textAlign: 'center', borderBottom: '1px solid #c5ccd6' } }, String(p.cols[i].keys[L])));
        i = j;
      }
      if (L === 0) tr.append(h('th', { colspan: nM, rowspan: cds.length, style: { textAlign: 'center' } }, 'Σ'));
      thead.append(tr);
    }
    if (nM > 1) thead.append(h('tr', {}, ...[...p.cols, null].flatMap(() => mLab.map((l, m) => h('th', { style: { fontWeight: 400, fontSize: '10.5px', color: m ? '#8a4b00' : '#0b4a8a' } }, l)))));
  } else {
    thead.append(h('tr', {}, ...rds.map((d) => h('th', { class: 'kr-rowh kr-corner' }, K.DIMS[d].label)), ...mLab.map((l, m) => h('th', { style: { color: nM > 1 ? (m ? '#8a4b00' : '#0b4a8a') : '' } }, l + (nM > 1 ? '' : ' (Σ)')))));
  }
  // ---- wiersze ----
  const tbody = h('tbody', {});
  let prev = [];
  const valueCells = (row, bold) => {
    const out = [];
    for (const c of p.cols) for (let m = 0; m < nM; m++) { const x = norm(row, c.key, m); out.push(h('td', { class: 'click', style: { background: row.level === -1 ? shade(x, m) : '', fontWeight: bold ? 700 : '', cursor: 'pointer' }, title: `${mLab[m]}: ${f(x, m)}`, onclick: () => drill(row, c.key) }, f(x, m))); }
    for (let m = 0; m < nM; m++) { const x = norm(row, null, m); out.push(h('td', { class: 'kr-tot', style: { cursor: 'pointer' }, onclick: () => drill(row, null) }, f(x, m))); }
    return out;
  };
  for (const row of p.rows) {
    const sub = row.level >= 0;
    const heads = rds.map((d, i) => {
      if (sub) return i < row.level ? h('td', { class: 'kr-rowh' }, '') : i === row.level ? h('td', { class: 'kr-rowh', colspan: rds.length - row.level, style: { fontStyle: 'italic' } }, `Σ ${row.keys[i]}`) : null;
      const same = prev.length && row.keys.slice(0, i + 1).every((k, j) => k === prev[j]);
      return h('td', { class: 'kr-rowh', title: `${K.DIMS[d].label}: ${row.keys[i]}`, style: { color: same ? 'transparent' : '' } }, String(row.keys[i]));
    }).filter(Boolean);
    tbody.append(h('tr', { class: sub ? 'kr-totrow' : '' }, ...heads, ...valueCells(row, sub)));
    if (!sub) prev = row.keys;
  }
  tbody.append(h('tr', { class: 'kr-totrow' }, h('td', { class: 'kr-rowh', colspan: rds.length }, 'Razem'), ...valueCells(totalRow, true)));
  const info = [p.truncatedRows ? `pokazano ${p.rows.filter((r) => r.level === -1).length} wierszy – pominięto ${p.truncatedRows} (zwiększ „Max wierszy”)` : '', p.truncatedCols ? `pominięto kolumn: ${p.truncatedCols} (limit „Max kolumn” albo za dużo komórek naraz – zmniejsz „Max wierszy”)` : ''].filter(Boolean).join(' · ');
  box.append(h('div', { style: { overflow: 'auto', maxHeight: 'calc(100vh - 300px)' } }, h('table', { class: 'kr-heat' }, thead, tbody)),
    h('div', { class: 'muted', style: { fontSize: '12px' } }, `Wiersze: ${rds.map((d) => K.DIMS[d].label).join(K.PIVOT_SEP)}${cds.length ? ' · kolumny: ' + cds.map((d) => K.DIMS[d].label).join(K.PIVOT_SEP) : ''} · miary: ${mLab.join(' + ')}. Kliknij komórkę – wiersze źródłowe.${info ? ' ' + info : ''}`));
  api.matrix = () => {
    const head = [...rds.map((d) => K.DIMS[d].label), ...p.cols.flatMap((c) => mLab.map((l) => (nM > 1 ? `${c.keys.join(K.PIVOT_SEP)} · ${l}` : c.keys.join(K.PIVOT_SEP)))), ...mLab.map((l) => (nM > 1 ? 'Razem · ' + l : 'Razem'))];
    const num = (x) => (x === null || x === undefined ? '' : Math.round(x * 100) / 100);
    const line = (row, label) => [...(label || rds.map((_, i) => (row.level >= 0 ? (i < row.level ? row.keys[i] : i === row.level ? 'Σ ' + row.keys[i] : '') : row.keys[i]))), ...p.cols.flatMap((c) => p.measures.map((_, m) => num(norm(row, c.key, m)))), ...p.measures.map((_, m) => num(norm(row, null, m)))];
    return [head, ...p.rows.map((r) => line(r)), line(totalRow, ['Razem', ...rds.slice(1).map(() => '')])];
  };
  return api;
}
