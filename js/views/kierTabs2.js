// Kierownik – zakładki analityczne 2: Kalendarz, Trendy (z prognozą), Nadgodziny, Porównanie okresów, Raport zarządczy.
import { h, toast } from '../ui.js';
import * as K from '../logic/kierownik.js';
import { columns, lines, hbars, heatmap, calendar, kpi, legend, colorAt, donut } from './kierCharts.js';
import { dataTable, copyText } from './kierTable.js';
import { f0, f1, fh, fp, fd, fdp, plDate, section, row, note, select, labeled, chips, pickDialog } from './kierUi.js';

const sumH = (a) => K.sum(a.map((r) => r.h)), sumN = (a) => K.sum(a.map((r) => r.nh));
const topKeys = (g, n, valOf = sumH) => [...g.entries()].map(([k, a]) => [k, valOf(a)]).sort((a, b) => b[1] - a[1]).slice(0, n).map((x) => x[0]);
const lastDayOfMonth = (ym) => { const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)); return K.addDays(m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`, -1); };
const prevMonth = (ym) => { const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };

// =====================================================================================================  KALENDARZ
export function tabKalendarz(box, X) {
  const recs = X.recs(), v = X.view.kalendarz ||= { year: '', measure: 'h' };
  const years = [...new Set(recs.map((r) => r.y))].sort(); if (!years.length) return box.append(h('div', { class: 'panel' }, 'Brak danych.'));
  if (!years.includes(v.year)) v.year = years[years.length - 1];
  const MEAS = { h: ['Godziny', (a) => sumH(a)], nh: ['Nadgodziny', (a) => sumN(a)], n: ['Wpisy', (a) => a.length], workers: ['Pracownicy', (a) => new Set(a.map((r) => r.name)).size] };
  const [mlabel, mfn] = MEAS[v.measure];
  box.append(row(labeled('Rok', select(years.map((y) => [y, y]), v.year, (y) => { v.year = y; X.refresh(); })), labeled('Miara', select(Object.entries(MEAS).map(([k, [l]]) => [k, l]), v.measure, (m) => { v.measure = m; X.refresh(); }))));
  const byDay = K.groupBy(recs, (r) => r.date), dayVal = new Map([...byDay.entries()].map(([d, a]) => [d, mfn(a)]));
  box.append(section(`Kalendarz ${v.year} – ${mlabel.toLowerCase()} dziennie (kliknij dzień)`, calendar(Number(v.year), dayVal, { onDay: (d) => { if (byDay.has(d)) X.drill('dzien', d); }, hue: v.measure === 'nh' ? 20 : 140 })));
  const inYear = recs.filter((r) => r.y === v.year), g = K.groupBy(inYear, (r) => r.date);
  const days = [...g.keys()].sort(), dseries = days.map((d) => mfn(g.get(d)));
  if (days.length > 2) {
    const weeks = K.groupBy(inYear, (r) => r.mon), wk = [...weeks.keys()].sort();
    box.append(section('Tydzień po tygodniu (suma w tygodniu) i średnia krocząca', lines(wk.map((d) => d.slice(5)), [{ name: mlabel, color: '#4e79a7', values: wk.map((w) => mfn(weeks.get(w))), area: true }, { name: 'średnia 4 tyg.', color: '#d32f2f', values: K.movingAvg(wk.map((w) => mfn(weeks.get(w))), 4) }], { height: 210, minStep: 12 })));
  }
  const byM = K.groupBy(recs, (r) => r.ym.slice(5, 7)), mOrder = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
  box.append(h('div', { class: 'kr-grid2' },
    section('Dzień tygodnia × zmiana (godziny, cały filtr)', heatmap(K.DOW_PL, K.SHIFTS, (d, s) => sumH(recs.filter((r) => K.DOW_PL[r.dow] === d && r.shift === s)), { hue: 210, norm: 'col', minW: 70 })),
    section('Miesiąc roku × dzień tygodnia (średnio h na dzień kalendarzowy z wpisami)', heatmap(mOrder.map((m) => K.MONTHS_SHORT[Number(m) - 1]), K.DOW_PL, (ms, d) => { const a = (byM.get(String(K.MONTHS_SHORT.indexOf(ms) + 1).padStart(2, '0')) || []).filter((r) => K.DOW_PL[r.dow] === d); const nd = new Set(a.map((r) => r.date)).size; return nd ? sumH(a) / nd : 0; }, { hue: 160, fmt: (x) => f0(x), minW: 50 }))));
  const top = [...g.entries()].map(([d, a]) => ({ d, h: sumH(a), nh: sumN(a), workers: new Set(a.map((r) => r.name)).size, orders: new Set(a.map((r) => r.komis)).size })).sort((a, b) => b.h - a.h);
  box.append(section(`Najbardziej obłożone dni ${v.year} (godziny)`, dataTable({ name: 'dni', height: 320, rows: top, sort: { key: 'h', dir: -1 }, onRow: (r) => X.drill('dzien', r.d), cols: [
    { key: 'd', label: 'Dzień', fmt: (d) => `${plDate(d)} ${K.DOW_PL[K.dowOf(d)]}`, w: 130 }, { key: 'h', label: 'Godziny', num: true, bar: true, fmt: fh, w: 90 }, { key: 'nh', label: 'Nadg.', num: true, fmt: fh, w: 70 }, { key: 'workers', label: 'Pracownicy', num: true, w: 90 }, { key: 'orders', label: 'Zleceń', num: true, w: 70 }] }).el));
  void dseries;
}

// =====================================================================================================  TRENDY
export function tabTrendy(box, X) {
  const v = X.view.trendy ||= { dim: '', sel: new Set(), measure: 'h', ma: 3, fc: 6, skipLast: null };
  const recsAll = X.recs();
  if (!recsAll.length) return box.append(h('div', { class: 'panel' }, 'Brak danych.'));
  const dimOpts = [['', 'Wszystko (filtry globalne)'], ['maszyna', 'Maszyna'], ['zlecenie', 'Zlecenie'], ['klient', 'Klient'], ['pracownik', 'Pracownik'], ['rodzina', 'Rodzina operacji'], ['zmiana', 'Zmiana'], ['rodzaj', 'Rodzaj zlecenia']];
  const mOpts = ['h', 'nh', 'nhPct', 'n', 'workers', 'orders', 'days', 'perDay'].map((k) => [k, K.MEASURES[k].label]);
  let recs = recsAll;
  if (v.dim && v.sel.size) recs = recsAll.filter((r) => v.sel.has(K.DIMS[v.dim].get(r)));
  const lastMonth = recs.reduce((m, r) => (r.ym > m ? r.ym : m), '0000-00'), partial = !!X.ds.maxDate && X.ds.maxDate.slice(0, 7) === lastMonth && X.ds.maxDate < lastDayOfMonth(lastMonth);
  if (v.skipLast === null) v.skipLast = !!partial;
  const optsOf = () => { const g = K.groupBy(recsAll, K.DIMS[v.dim].get); return [...g.entries()].map(([value, a]) => ({ value, hint: f0(sumH(a)) + ' h', w: sumH(a) })).sort((a, b) => b.w - a.w); };
  box.append(section('Trendy i prognoza', row(
    labeled('Zakres', select(dimOpts, v.dim, (d) => { v.dim = d; v.sel = new Set(); X.refresh(); })),
    v.dim ? h('button', { class: 'btn small' + (v.sel.size ? ' filtered' : ''), onclick: () => pickDialog({ title: K.DIMS[v.dim].label, options: optsOf(), selected: v.sel, onApply: (s) => { v.sel = s; X.refresh(); } }) }, 'Wybierz wartości' + (v.sel.size ? ` (${v.sel.size})` : ' (wszystkie)')) : null,
    labeled('Miara', select(mOpts, v.measure, (m) => { v.measure = m; X.refresh(); })), labeled('Średnia krocząca', select([[0, 'brak'], [3, '3 mies.'], [6, '6 mies.'], [12, '12 mies.']], v.ma, (m) => { v.ma = Number(m); X.refresh(); })), labeled('Prognoza', select([[0, 'brak'], [3, '3 mies.'], [6, '6 mies.'], [12, '12 mies.']], v.fc, (m) => { v.fc = Number(m); X.refresh(); })),
    h('label', {}, h('input', { type: 'checkbox', checked: v.skipLast, onchange: (e) => { v.skipLast = e.target.checked; X.refresh(); } }), ' pomiń niepełny ostatni miesiąc'))));
  let series = K.monthSeries(recs, v.measure, null, { rate: X.rate }); if (v.skipLast && series.length > 1 && series[series.length - 1].ym === lastMonth) series = series.slice(0, -1);
  if (series.length < 2) return box.append(h('div', { class: 'panel' }, 'Za mało miesięcy do analizy trendu.'));
  const ys = series.map((s) => s.v), labels = series.map((s) => K.monthLabel(s.ym)), n = ys.length;
  const lr = K.linreg(ys), trend = ys.map((_, i) => lr.a + lr.b * i), ma = v.ma ? K.movingAvg(ys, v.ma) : null;
  const sea = K.seasonality(Object.fromEntries(series.map((s) => [s.ym, s.v]))), useSeason = n >= 24 && ['h', 'nh', 'n', 'days'].includes(v.measure);
  const startM = Number(series[0].ym.slice(5, 7)) - 1;
  const fc = v.fc ? K.forecast(ys, v.fc, 12, useSeason ? sea : null, startM) : [];
  const fLabels = fc.map((_, j) => { let y = Number(series[n - 1].ym.slice(0, 4)), m = Number(series[n - 1].ym.slice(5, 7)) + j + 1; while (m > 12) { m -= 12; y++; } return K.monthLabel(`${y}-${String(m).padStart(2, '0')}`); });
  const allLabels = labels.concat(fLabels), pad = (a, front = 0) => [...Array(front).fill(null), ...a];
  const sers = [{ name: K.MEASURES[v.measure].label, color: '#4e79a7', values: ys.concat(fc.map(() => null)), area: true }, { name: 'trend liniowy', color: '#888', values: trend.concat(fc.map((_, j) => lr.a + lr.b * (n + j))), dashed: true, width: 1.5 }];
  if (ma) sers.push({ name: `średnia ${v.ma} mies.`, color: '#d32f2f', values: ma.concat(fc.map(() => null)) });
  if (fc.length) sers.push({ name: 'prognoza', color: '#f28e2b', values: pad(fc, n - 1).map((x, i) => (i === n - 1 ? ys[n - 1] : x)), dashed: true, width: 2.5 });
  box.append(section(null, lines(allLabels, sers, { height: 280, minStep: 12, markFrom: fc.length ? n : null }), legend(sers.map((s) => ({ label: s.name, color: s.color })))));
  // wskaźniki
  const last12 = K.sum(ys.slice(-12)), prev12 = K.sum(ys.slice(-24, -12)), lastV = ys[n - 1], sameLY = n > 12 ? ys[n - 13] : null;
    const maxI = ys.indexOf(Math.max(...ys)), minI = ys.indexOf(Math.min(...ys.filter((x, i) => i > 0 && x > 0)) || 0);
  const isRate = ['nhPct', 'perDay'].includes(v.measure), fm = (x) => (isRate ? f1(x) : f0(x));
  box.append(h('div', { class: 'kr-kpis' }, kpi('Ostatni miesiąc', fm(lastV), labels[n - 1]), kpi('Rok do roku (m/m)', sameLY !== null ? fdp(K.pctChange(sameLY, lastV)) : '—', sameLY !== null ? `vs ${labels[n - 13]}: ${fm(sameLY)}` : 'brak danych'),
    kpi('Ostatnie 12 mies.', isRate ? f1(K.mean(ys.slice(-12))) : f0(last12), prev12 ? fdp(K.pctChange(prev12, last12)) + ' vs poprzednie 12' : ''), kpi('Trend (na miesiąc)', fd(lr.b) , `R² = ${f1(lr.r2 * 100)}%`), kpi('Średnia miesięczna', fm(K.mean(ys)), `odch. std. ${fm(K.stdev(ys))}`), kpi('Mediana', fm(K.median(ys))),
    kpi('Najlepszy miesiąc', fm(ys[maxI]), labels[maxI]), kpi('Najsłabszy (>0)', fm(ys[minI] || 0), labels[minI] || ''), fc.length ? kpi(`Prognoza +${fc.length} mies.`, fm(K.mean(fc)), 'średnio na miesiąc') : null));
  box.append(h('div', { class: 'kr-grid2' },
    section('Sezonowość (indeks 1,00 = średnia roku)', columns(K.MONTHS_SHORT, [{ name: 'indeks', color: '#59a14f', values: sea }], { height: 190, fmt: (x) => f1(x * 100) / 100 + '', minBar: 30, stacked: false })),
    section('Podobne miesiące rok do roku', (() => { const yrs = [...new Set(series.map((s) => s.ym.slice(0, 4)))]; const m = new Map(series.map((s) => [s.ym, s.v])); return lines(K.MONTHS_SHORT, yrs.map((y, i) => ({ name: y, color: colorAt(i), values: K.MONTHS_SHORT.map((_, k) => (m.has(`${y}-${String(k + 1).padStart(2, '0')}`) ? m.get(`${y}-${String(k + 1).padStart(2, '0')}`) : null)) })), { height: 190, minStep: 40 }); })())));
  if (useSeason && fc.length) box.append(note('Prognoza = trend liniowy z ostatnich 12 miesięcy × indeks sezonowy (przy ≥24 miesiącach danych). To szacunek orientacyjny, nie plan.'));
}

// =====================================================================================================  NADGODZINY
export function tabNadgodziny(box, X) {
  const all = X.recs(), recs = all.filter((r) => r.nh > 0), v = X.view.nadgodziny ||= { dim: 'pracownik' };
  const hs = sumH(all), nh = sumN(all);
  if (!recs.length) return box.append(h('div', { class: 'panel' }, 'Brak nadgodzin w wybranym zakresie (kolumna Nh).'));
  const workers = new Set(recs.map((r) => r.name)).size, days = new Set(recs.map((r) => r.date)).size;
  box.append(h('div', { class: 'kr-kpis' }, kpi('Nadgodziny', f0(nh), fp(hs ? nh / hs * 100 : 0) + ' wszystkich godzin'), kpi('Pracownicy z Nh', f0(workers)), kpi('Dni z Nh', f0(days)), kpi('Śr. Nh / dzień z Nh', f1(days ? nh / days : 0)), kpi('Weekendowe Nh', f0(sumN(recs.filter((r) => r.dow >= 5))), fp(nh ? sumN(recs.filter((r) => r.dow >= 5)) / nh * 100 : 0)), X.rate ? kpi('Wartość Nh', f0(nh * X.rate) + ' zł', 'bez dopłat') : null));
  const months = K.monthsRange(all.reduce((m, r) => (r.date < m ? r.date : m), '9999-12').slice(0, 7), all.reduce((m, r) => (r.date > m ? r.date : m), '0000-01').slice(0, 7)), byM = K.groupBy(all, (r) => r.ym);
  const nhM = months.map((m) => sumN(byM.get(m) || [])), pctM = months.map((m) => { const a = byM.get(m) || []; return sumH(a) ? sumN(a) / sumH(a) * 100 : 0; });
  box.append(h('div', { class: 'kr-grid2' }, section('Nadgodziny miesięcznie', columns(months.map(K.monthLabel), [{ name: 'Nh', color: '#e15759', values: nhM }], { height: 210, stacked: false, minBar: 12 })), section('Udział nadgodzin w godzinach (%)', lines(months.map(K.monthLabel), [{ name: 'Nh %', color: '#f28e2b', values: pctM, area: true }, { name: 'średnia 3 mies.', color: '#4e79a7', values: K.movingAvg(pctM, 3) }], { height: 210, fmt: (x) => Math.round(x) + '%', minStep: 12 }))));
  box.append(row(h('b', {}, 'Nadgodziny wg:'), chips([['pracownik', 'pracownika'], ['maszyna', 'maszyny'], ['zlecenie', 'zlecenia'], ['klient', 'klienta'], ['rodzina', 'rodziny operacji'], ['dow', 'dnia tygodnia']], v.dim, (d) => { v.dim = d; X.refresh(); })));
  const g = K.groupBy(all, K.DIMS[v.dim].get);
  const rows = [...g.entries()].map(([key, a]) => ({ key, h: sumH(a), nh: sumN(a), pct: sumH(a) ? sumN(a) / sumH(a) * 100 : 0, days: new Set(a.filter((r) => r.nh > 0).map((r) => r.date)).size, sat: sumN(a.filter((r) => r.dow >= 5)) })).filter((r) => r.nh > 0);
  box.append(section(null, dataTable({ name: 'nadgodziny', height: 380, rows, sort: { key: 'nh', dir: -1 }, onRow: (r) => (['dow'].includes(v.dim) ? null : X.drill(v.dim, r.key)), cols: [{ key: 'key', label: K.DIMS[v.dim].label, w: 220 }, { key: 'nh', label: 'Nadgodziny', num: true, sum: true, bar: true, fmt: fh, w: 100 }, { key: 'h', label: 'Godziny', num: true, sum: true, fmt: fh, w: 90 }, { key: 'pct', label: 'Nh %', num: true, fmt: fp, w: 70 }, { key: 'days', label: 'Dni z Nh', num: true, w: 80 }, { key: 'sat', label: 'Nh w weekend', num: true, fmt: fh, w: 100 }] }).el));
  const top = topKeys(K.groupBy(recs, (r) => r.name), 20, sumN), byW = K.groupBy(recs, (r) => r.name);
  box.append(section('Mapa cieplna: pracownik × miesiąc (nadgodziny)', heatmap(top, months.slice(-30).map(K.monthLabel), (w, ml) => { const m = months.find((x) => K.monthLabel(x) === ml); return sumN((byW.get(w) || []).filter((r) => r.ym === m)); }, { hue: 0, rowTotal: (w) => sumN(byW.get(w) || []), onCell: (w) => X.drill('pracownik', w), minW: 34 })));
  box.append(h('div', { class: 'kr-grid2' }, section('Dzień tygodnia × zmiana (nadgodziny)', heatmap(K.DOW_PL, K.SHIFTS, (d, s) => sumN(recs.filter((r) => K.DOW_PL[r.dow] === d && r.shift === s)), { hue: 0, minW: 70 })),
    section('Dni z największą liczbą nadgodzin', dataTable({ name: 'dni-nh', height: 260, rows: [...K.groupBy(recs, (r) => r.date).entries()].map(([d, a]) => ({ d, nh: sumN(a), workers: new Set(a.map((r) => r.name)).size })), sort: { key: 'nh', dir: -1 }, onRow: (r) => X.drill('dzien', r.d), cols: [{ key: 'd', label: 'Dzień', fmt: (d) => `${plDate(d)} ${K.DOW_PL[K.dowOf(d)]}`, w: 130 }, { key: 'nh', label: 'Nh', num: true, bar: true, fmt: fh, w: 80 }, { key: 'workers', label: 'Pracownicy', num: true, w: 90 }] }).el)));
}

// =====================================================================================================  PORÓWNANIE
export function tabPorownanie(box, X) {
  const ds = X.ds, v = X.view.porownanie ||= {};
  const maxYm = (ds.maxDate || X.today).slice(0, 7), fullMax = ds.maxDate >= lastDayOfMonth(maxYm) ? maxYm : prevMonth(maxYm);
  if (!v.aFrom) { v.bFrom = fullMax + '-01'; v.bTo = lastDayOfMonth(fullMax); const pm = prevMonth(fullMax); v.aFrom = pm + '-01'; v.aTo = lastDayOfMonth(pm); v.dim = 'maszyna'; v.measure = 'h'; }
  const base = K.applyFilter(ds.recs, { ...X.f, from: '', to: '' });
  const inR = (a, f, t) => a.filter((r) => r.date >= f && r.date <= t);
  const A = inR(base, v.aFrom, v.aTo), B = inR(base, v.bFrom, v.bTo);
  const dateIn = (key, val) => h('input', { type: 'date', value: val, onchange: (e) => { v[key] = e.target.value; X.refresh(); } });
  const setPreset = (kind) => {
    const y = Number((ds.maxDate || X.today).slice(0, 4));
    if (kind === 'mom') { v.bFrom = fullMax + '-01'; v.bTo = lastDayOfMonth(fullMax); const pm = prevMonth(fullMax); v.aFrom = pm + '-01'; v.aTo = lastDayOfMonth(pm); }
    if (kind === 'yoyM') { v.bFrom = fullMax + '-01'; v.bTo = lastDayOfMonth(fullMax); const ly = (Number(fullMax.slice(0, 4)) - 1) + fullMax.slice(4); v.aFrom = ly + '-01'; v.aTo = lastDayOfMonth(ly); }
    if (kind === 'qoq') { const m = Number(fullMax.slice(5, 7)), q0 = Math.floor((m - 1) / 3) * 3 + 1, yy = Number(fullMax.slice(0, 4)); v.bFrom = `${yy}-${String(q0).padStart(2, '0')}-01`; v.bTo = lastDayOfMonth(`${yy}-${String(q0 + 2).padStart(2, '0')}`); const pq = q0 === 1 ? [yy - 1, 10] : [yy, q0 - 3]; v.aFrom = `${pq[0]}-${String(pq[1]).padStart(2, '0')}-01`; v.aTo = lastDayOfMonth(`${pq[0]}-${String(pq[1] + 2).padStart(2, '0')}`); }
    if (kind === 'yoy') { v.bFrom = `${y}-01-01`; v.bTo = ds.maxDate || X.today; v.aFrom = `${y - 1}-01-01`; v.aTo = K.addDays(ds.maxDate || X.today, -365); }
    if (kind === 'yfull') { v.bFrom = `${y - 1}-01-01`; v.bTo = `${y - 1}-12-31`; v.aFrom = `${y - 2}-01-01`; v.aTo = `${y - 2}-12-31`; }
    X.refresh();
  };
  box.append(section('Porównanie dwóch okresów', row(h('b', {}, 'Okres A (bazowy):'), dateIn('aFrom', v.aFrom), '–', dateIn('aTo', v.aTo), h('b', { style: { marginLeft: '14px' } }, 'Okres B (porównywany):'), dateIn('bFrom', v.bFrom), '–', dateIn('bTo', v.bTo)),
    row(h('span', { class: 'muted' }, 'Gotowe:'), ...[['mom', 'miesiąc / poprzedni'], ['yoyM', 'miesiąc / rok temu'], ['qoq', 'kwartał / poprzedni'], ['yoy', 'rok do daty / rok temu'], ['yfull', 'pełny rok / poprzedni']].map(([k, l]) => h('button', { class: 'btn small', onclick: () => setPreset(k) }, l)),
      labeled('Wymiar', select(Object.entries(K.DIMS).filter(([k]) => !['dzien', 'tydzien'].includes(k)).map(([k, d]) => [k, d.label]), v.dim, (d) => { v.dim = d; X.refresh(); })), labeled('Miara', select(['h', 'nh', 'n', 'workers', 'orders', 'days', 'perDay', 'nhPct'].map((k) => [k, K.MEASURES[k].label]), v.measure, (m) => { v.measure = m; X.refresh(); }))),
    note('Filtry globalne (poza datami) obowiązują w obu okresach.')));
  const M = K.MEASURES[v.measure], ga = K.groupBy(A, K.DIMS[v.dim].get), gb = K.groupBy(B, K.DIMS[v.dim].get);
  const ctxA = { total: sumH(A), rate: X.rate }, ctxB = { total: sumH(B), rate: X.rate };
  const keys = new Set([...ga.keys(), ...gb.keys()]);
  const rows = [...keys].map((key) => { const a = M.calc(ga.get(key) || [], ctxA), b = M.calc(gb.get(key) || [], ctxB); return { key, a, b, d: b - a, dp: a ? (b - a) / a * 100 : null, sa: ctxA.total ? sumH(ga.get(key) || []) / ctxA.total * 100 : 0, sb: ctxB.total ? sumH(gb.get(key) || []) / ctxB.total * 100 : 0 }; });
  const tot = (X2, c) => M.calc(X2, c);
  box.append(h('div', { class: 'kr-kpis' }, kpi('Okres A', f0(tot(A, ctxA)), `${plDate(v.aFrom)} – ${plDate(v.aTo)} · ${f0(A.length)} wpisów`), kpi('Okres B', f0(tot(B, ctxB)), `${plDate(v.bFrom)} – ${plDate(v.bTo)} · ${f0(B.length)} wpisów`), kpi('Różnica B − A', fd(tot(B, ctxB) - tot(A, ctxA)), fdp(K.pctChange(tot(A, ctxA), tot(B, ctxB)))),
    kpi('Pracownicy A → B', `${new Set(A.map((r) => r.name)).size} → ${new Set(B.map((r) => r.name)).size}`), kpi('Zlecenia A → B', `${new Set(A.map((r) => r.komis)).size} → ${new Set(B.map((r) => r.komis)).size}`)));
  const colored = (x) => x;
  box.append(section(null, dataTable({ name: 'porownanie', height: 420, rows, sort: { key: 'd', dir: -1 }, onRow: (r) => (['dow', 'miesiacRoku', 'zmiana', 'poz', 'nadg', 'kodAt'].includes(v.dim) ? null : X.drill(v.dim, r.key)), cols: [
    { key: 'key', label: K.DIMS[v.dim].label, w: 240 }, { key: 'a', label: 'A', num: true, fmt: fh, sum: v.measure === 'h' || v.measure === 'nh' || v.measure === 'n', w: 90 }, { key: 'b', label: 'B', num: true, fmt: fh, sum: v.measure === 'h' || v.measure === 'nh' || v.measure === 'n', w: 90 },
    { key: 'd', label: 'Δ (B−A)', num: true, fmt: fd, w: 90, cls: (r) => (r.d > 0 ? 'kr-up' : r.d < 0 ? 'kr-down' : ''), sum: v.measure === 'h' || v.measure === 'nh' || v.measure === 'n' }, { key: 'dp', label: 'Δ %', num: true, fmt: fdp, w: 80, cls: (r) => (r.dp > 0 ? 'kr-up' : r.dp < 0 ? 'kr-down' : '') }, { key: 'sa', label: 'Udział A', num: true, fmt: fp, w: 76 }, { key: 'sb', label: 'Udział B', num: true, fmt: fp, w: 76 }] }).el));
  const sorted = rows.slice().sort((a, b) => b.d - a.d), top = sorted.slice(0, 8), bot = sorted.slice(-8).reverse().filter((x) => x.d < 0);
  box.append(h('div', { class: 'kr-grid2' }, section('Największe wzrosty', hbars(top.filter((x) => x.d > 0).map((x) => ({ label: x.key, value: x.d, color: '#43a047' })), { fmt: fd, labelW: 160 })), section('Największe spadki', hbars(bot.map((x) => ({ label: x.key, value: -x.d, color: '#d32f2f' })), { fmt: (x) => '−' + f0(x), labelW: 160 }))));
  void colored;
}

// =====================================================================================================  RAPORT ZARZĄDCZY
export function tabRaport(box, X) {
  const ds = X.ds, v = X.view.raport ||= {};
  const maxYm = (ds.maxDate || X.today).slice(0, 7), fullMax = ds.maxDate >= lastDayOfMonth(maxYm) ? maxYm : prevMonth(maxYm);
  if (!v.from) { v.from = fullMax + '-01'; v.to = lastDayOfMonth(fullMax); v.cmp = 'prev'; v.notes = ''; v.top = 10; }
  const base = K.applyFilter(ds.recs, { ...X.f, from: '', to: '' });
  const span = K.daysBetween(v.from, v.to) + 1;
  const cmpRange = v.cmp === 'ly' ? [K.addDays(v.from, -365), K.addDays(v.to, -365)] : v.cmp === 'prev' ? [K.addDays(v.from, -span), K.addDays(v.from, -1)] : null;
  const cur = base.filter((r) => r.date >= v.from && r.date <= v.to), prev = cmpRange ? base.filter((r) => r.date >= cmpRange[0] && r.date <= cmpRange[1]) : [];
  const dateIn = (key) => h('input', { type: 'date', value: v[key], onchange: (e) => { v[key] = e.target.value; X.refresh(); } });
  const preset = (from, to) => { v.from = from; v.to = to; X.refresh(); };
  box.append(section('Raport zarządczy za okres', row(labeled('Od', dateIn('from')), labeled('Do', dateIn('to')), labeled('Porównaj z', select([['prev', 'poprzednim okresem (tej samej długości)'], ['ly', 'tym samym okresem rok temu'], ['none', 'bez porównania']], v.cmp, (c) => { v.cmp = c; X.refresh(); })), labeled('TOP', select([5, 10, 15, 20], v.top, (n) => { v.top = Number(n); X.refresh(); }))),
    row(h('span', { class: 'muted' }, 'Gotowe:'), h('button', { class: 'btn small', onclick: () => preset(fullMax + '-01', lastDayOfMonth(fullMax)) }, 'ostatni pełny miesiąc'), h('button', { class: 'btn small', onclick: () => { const m = Number(fullMax.slice(5, 7)), yy = Number(fullMax.slice(0, 4)), q0 = Math.floor((m - 1) / 3) * 3 + 1; preset(`${yy}-${String(q0).padStart(2, '0')}-01`, lastDayOfMonth(`${yy}-${String(q0 + 2).padStart(2, '0')}`)); } }, 'kwartał'), h('button', { class: 'btn small', onclick: () => preset(`${fullMax.slice(0, 4)}-01-01`, ds.maxDate) }, 'rok do daty')),
    h('textarea', { placeholder: 'Uwagi kierownika do raportu (pojawią się na wydruku)…', rows: 2, style: { width: '100%' }, value: v.notes, onchange: (e) => { v.notes = e.target.value; X.refresh(); } })));
  if (!cur.length) return box.append(h('div', { class: 'panel' }, 'Brak danych w tym okresie.'));
  const html = buildReportHtml({ X, cur, prev, from: v.from, to: v.to, cmpRange, top: v.top, notes: v.notes });
  const frame = h('iframe', { style: { width: '100%', height: '1100px', border: '1px solid #bbb', background: '#fff' } }); frame.srcdoc = html;
  box.append(row(h('button', { class: 'btn small primary', onclick: () => (window.zks && window.zks.printHtml ? window.zks.printHtml(html) : toast('Drukowanie dostępne w aplikacji.', true)) }, '🖨 Drukuj / PDF'), h('button', { class: 'btn small', onclick: async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html.replace(/^[\s\S]*<body[^>]*>/i, '').replace(/<\/body>[\s\S]*$/i, '')], { type: 'text/html' }), 'text/plain': new Blob([htmlToText(html)], { type: 'text/plain' }) })]); toast('Skopiowano raport (wklej do maila).'); } catch { copyText(htmlToText(html), 'Skopiowano tekst raportu.'); } } }, '✉ Kopiuj do maila')), frame);
}
const htmlToText = (html) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<\/(tr|h\d|p|div)>/g, '\n').replace(/<\/t[dh]>/g, '\t').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n');
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** HTML raportu zarządczego (do podglądu, wydruku i maila). */
export function buildReportHtml({ X, cur, prev, from, to, cmpRange, top, notes }) {
  const hs = sumH(cur), hp = sumH(prev), nh = sumN(cur), np = sumN(prev), has = !!cmpRange;
  const dlt = (a, b) => (has && a ? `<span style="color:${b >= a ? '#2e7d32' : '#c62828'}">${b >= a ? '▲' : '▼'} ${f1(Math.abs((b - a) / a * 100))}%</span>` : '');
  const kp = [['Godziny', hs, hp], ['Nadgodziny', nh, np], ['Udział nadgodzin %', hs ? nh / hs * 100 : 0, hp ? np / hp * 100 : 0], ['Pracownicy', new Set(cur.map((r) => r.name)).size, new Set(prev.map((r) => r.name)).size], ['Zlecenia', new Set(cur.map((r) => r.komis)).size, new Set(prev.map((r) => r.komis)).size], ['Dni z pracą', new Set(cur.map((r) => r.date)).size, new Set(prev.map((r) => r.date)).size]];
  const css = '<style>body{font:12px Segoe UI,Arial,sans-serif;color:#111;margin:18px}h1{font-size:18px;margin:0 0 2px}h2{font-size:14px;margin:16px 0 4px;border-bottom:2px solid #333}table{border-collapse:collapse;width:100%;margin:4px 0}th,td{border:1px solid #999;padding:3px 6px;text-align:left}th{background:#e8e8e8}td.n,th.n{text-align:right}.sub{color:#555}</style>';
  const tbl = (heads, rows) => `<table><tr>${heads.map((x, i) => `<th class="${i ? 'n' : ''}">${esc(x)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c, i) => `<td class="${i ? 'n' : ''}">${i && typeof c === 'string' && c.startsWith('<') ? c : esc(c)}</td>`).join('')}</tr>`).join('')}</table>`;
  const dimTable = (dim, label, n) => {
    const g = K.groupBy(cur, K.DIMS[dim].get), gp = K.groupBy(prev, K.DIMS[dim].get);
    const rows = [...g.entries()].map(([k, a]) => [k, sumH(a), sumN(a), (gp.get(k) ? sumH(gp.get(k)) : 0)]).sort((a, b) => b[1] - a[1]).slice(0, n);
    return tbl([label, 'Godziny', '% całości', 'Nadg.', ...(has ? ['Poprz. okres', 'Zmiana'] : [])], rows.map(([k, a, b, p]) => [k, f1(a), f1(hs ? a / hs * 100 : 0) + '%', f1(b), ...(has ? [f1(p), p ? dlt(p, a) : '—'] : [])]));
  };
  const orderRows = (() => { const os = K.orderStats(cur.filter((r) => r.kind !== 'Centrum kosztów (MPK)'), { rate: X.rate }).sort((a, b) => b.h - a.h).slice(0, top); return tbl(['Zlecenie', 'Klient / opis', 'Godziny', 'Pracownicy', 'Budżet %'], os.map((o) => [o.komis, `${o.client}${o.desc ? ' – ' + o.desc : ''}`.slice(0, 70), f1(o.h), o.workers, o.burn === null || o.burn === undefined ? '' : f0(o.burn) + '%'])); })();
  return `<!doctype html><html><head><meta charset="utf-8">${css}</head><body><h1>Raport zarządczy – produkcja</h1><div class="sub">Okres: ${plDate(from)} – ${plDate(to)}${has ? ` · porównanie z: ${plDate(cmpRange[0])} – ${plDate(cmpRange[1])}` : ''} · wygenerowano ${plDate(X.today)}</div>
  ${notes ? `<h2>Uwagi kierownika</h2><p>${esc(notes).replace(/\n/g, '<br>')}</p>` : ''}
  <h2>Wskaźniki</h2>${tbl(['Wskaźnik', 'Okres', ...(has ? ['Poprz. okres', 'Zmiana'] : [])], kp.map(([l, a, b]) => [l, f1(a), ...(has ? [f1(b), b ? dlt(b, a) : '—'] : [])]))}
  <h2>Maszyny</h2>${dimTable('maszyna', 'Maszyna', 12)}<h2>TOP ${top} zleceń</h2>${orderRows}<h2>Klienci</h2>${dimTable('klient', 'Klient', top)}<h2>Pracownicy</h2>${dimTable('pracownik', 'Pracownik', 30)}<h2>Rodziny operacji</h2>${dimTable('rodzina', 'Rodzina', 14)}</body></html>`;
}
