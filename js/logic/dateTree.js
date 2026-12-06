// Filtr kolumny z datami jak w Excelu: wartości pogrupowane Rok › Miesiąc › Dzień (drzewo z polami wyboru).
import { parseDate } from './common.js';

export const MONTHS_PL = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'];
const DATE_RE = /^\s*\d{1,4}[.\-/]\d{1,2}[.\-/]\d{1,4}(\s|T|$)/;

/** Data z wartości komórki („04.12.2026”, „04.12.2026 14:00”, „2026-12-04”) albo null. */
export function cellDate(v) { const t = String(v ?? '').trim(); return t && DATE_RE.test(t) ? parseDate(t.replace('T', ' ')) : null; }

/** Czy kolumna jest kolumną dat: co najmniej 2 niepuste wartości i ≥ 80% z nich to daty. */
export function isDateColumn(values) {
  const vals = (values || []).filter((v) => v !== '' && v != null);
  return vals.length >= 2 && vals.filter((v) => cellDate(v)).length >= vals.length * 0.8;
}

/**
 * Drzewo opcji filtra [options] ({ value, count }): { years: [{ y, count, values, months: [{ m (1–12), label, count, values, days: [{ d, label, count, values }] }] }], other: [opcje bez daty] }.
 * `values` – wartości komórek należące do węzła (jeden dzień może mieć kilka wartości, np. z godziną). Lata, miesiące i dni rosnąco.
 */
export function dateTree(options) {
  const years = new Map(), other = [];
  for (const o of options || []) {
    const dt = cellDate(o.value);
    if (!dt) { other.push(o); continue; }
    const y = dt.getUTCFullYear(), m = dt.getUTCMonth() + 1, d = dt.getUTCDate();
    const Y = years.get(y) || (years.set(y, { y, count: 0, values: [], months: new Map() }), years.get(y));
    const M = Y.months.get(m) || (Y.months.set(m, { m, label: MONTHS_PL[m - 1], count: 0, values: [], days: new Map() }), Y.months.get(m));
    const D = M.days.get(d) || (M.days.set(d, { d, label: String(d).padStart(2, '0'), count: 0, values: [] }), M.days.get(d));
    for (const n of [Y, M, D]) { n.count += Number(o.count) || 0; n.values.push(o.value); }
  }
  const byKey = (k) => (a, b) => a[k] - b[k];
  return {
    years: [...years.values()].sort(byKey('y')).map((Y) => ({ ...Y, months: [...Y.months.values()].sort(byKey('m')).map((M) => ({ ...M, days: [...M.days.values()].sort(byKey('d')) })) })),
    other,
  };
}

/** Stan pola wyboru węzła: 'all' | 'some' | 'none' wg zaznaczonych wartości [selected] (Set). */
export function nodeState(values, selected) {
  let n = 0; for (const v of values) if (selected.has(v)) n++;
  return n === 0 ? 'none' : n === values.length ? 'all' : 'some';
}
