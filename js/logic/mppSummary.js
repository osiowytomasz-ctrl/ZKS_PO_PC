// Podsumowanie operacji w Przeglądarce MPP: jeden pasek na rodzaj operacji (reguła słów kluczowych, nazwa albo stanowisko / zasób),
// intensywność koloru = ile zadań tego rodzaju trwa naraz (nałożenie). Czysta logika – test: test/mpp-summary.test.js.
import { norm } from './mppRules.js';

/** Nazwa operacji bez numerów i dopisków w nawiasach – „Montaż zespołu 12 (A)” i „Montaż zespołu 3” to jedna grupa. */
export const nameKey = (name) => norm(name).replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[0-9]+([.,/-][0-9]+)*/g, ' ').replace(/[^a-zÀ-ɏ]+/g, ' ').trim();

/**
 * Grupy zadań: [{ key, label, color, tasks: [{start, end}], count, hours, start, end }] – posortowane wg początku.
 * [rows] – wiersze przeglądarki (bez zadań sumarycznych i projektu; tylko z terminem start < end), [by]: 'rule' | 'name' | 'station',
 * [rules] – lista reguł (etykieta i kolor), [colorOf] – kolor grupy dla trybu bez reguł.
 */
export function summaryGroups(rows, { by = 'rule', rules = [], colorOf = () => '#4e79a7' } = {}) {
  const map = new Map();
  for (const r of rows || []) {
    if (!r || r.summary || r.isProject || r.start == null || r.end == null || !(r.end > r.start)) continue;
    let key, label, color;
    if (by === 'rule') {
      const i = r.rule ?? -1, ru = i >= 0 ? rules[i] : null;
      key = ru ? 'r' + i : 'r-'; label = ru ? ru.label || `Reguła ${i + 1}` : '(bez reguły)'; color = ru ? ru.color : '#9e9e9e';
    } else if (by === 'station') {
      label = String(r.station || r.resource || r.resourceText || '').trim() || '(bez stanowiska)'; key = 's' + norm(label);
    } else {
      const k = nameKey(r.name); key = 'n' + k; label = k ? String(r.name || '').trim() : '(bez nazwy)';
    }
    let g = map.get(key);
    if (!g) { g = { key, label, color: color || colorOf(label, map.size), tasks: [], count: 0, hours: 0, start: Infinity, end: -Infinity }; map.set(key, g); }
    g.tasks.push({ start: r.start, end: r.end });
    g.count++; g.hours += Number(r.hours) || 0; g.start = Math.min(g.start, r.start); g.end = Math.max(g.end, r.end);
  }
  return [...map.values()].sort((a, b) => a.start - b.start || b.count - a.count || a.label.localeCompare(b.label, 'pl'));
}

/** Profil nałożenia: odcinki [{ a, b, n }] (n ≥ 1 – liczba zadań trwających w [a, b)) w kolejności czasu, oraz max. */
export function overlapProfile(tasks) {
  const ev = [];
  for (const t of tasks || []) if (t.end > t.start) { ev.push([t.start, 1]); ev.push([t.end, -1]); }
  ev.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const segs = []; let n = 0, max = 0, at = null;
  for (const [ms, d] of ev) {
    if (at != null && ms > at && n > 0) { const last = segs[segs.length - 1]; if (last && last.b === at && last.n === n) last.b = ms; else segs.push({ a: at, b: ms, n }); }
    n += d; at = ms; max = Math.max(max, n);
  }
  return { segs, max };
}

/** Kolor mapy ciepła dla udziału [t] ∈ [0, 1]: niebieski → zielony → żółty → czerwony. */
export function heatColor(t) {
  const stops = [[0, [49, 130, 189]], [0.35, [44, 162, 95]], [0.65, [254, 217, 54]], [1, [215, 25, 28]]];
  const x = Math.max(0, Math.min(1, Number(t) || 0));
  let i = 0; while (i < stops.length - 2 && x > stops[i + 1][0]) i++;
  const [p0, c0] = stops[i], [p1, c1] = stops[i + 1], f = (x - p0) / (p1 - p0 || 1);
  return `rgb(${c0.map((v, k) => Math.round(v + (c1[k] - v) * f)).join(',')})`;
}
