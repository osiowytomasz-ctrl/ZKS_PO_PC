// Zestawienie operacji harmonogramu (poziomy III, II, I): terminy, czas założony, czas trwania start → koniec
// i czas zrealizowany przez pracowników wg kart pracy (kawałki z harmActual.assignIntervals) – z podziałem na zmiany I, II, III.
const HOUR = 3600000;
export const LEVEL_NAMES = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV' };   // IV – komis (pasek podsumowania komisu)
const num = (v) => { const n = Number(String(v ?? '').replace('Σ', '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };

/** Potomkowie (z węzłem) każdej operacji: Map(id → [id, …]). */
export function subtreeIds(rows) {
  const kids = new Map();
  for (const r of rows || []) if (r.parent) { if (!kids.has(r.parent)) kids.set(r.parent, []); kids.get(r.parent).push(r.id); }
  const memo = new Map();
  const walk = (id) => {
    if (memo.has(id)) return memo.get(id);
    const out = [id];
    for (const k of kids.get(id) || []) out.push(...walk(k));
    memo.set(id, out); return out;
  };
  for (const r of rows || []) walk(r.id);
  return memo;
}

/**
 * Wiersze zestawienia: [rows] – wiersze harmonogramu (bez komisRow), [result] – Map(id → {start, end}), [pieces] – Map(id → [{from, to, iv}]) albo null,
 * [scope] – id operacji (tylko jej gałąź) albo { rootId?, komis? } (tylko gałąź / tylko komis). Bez gałęzi dochodzą wiersze komisów (poziom IV,
 * id 'komis:<komis>', każdy nad swoimi operacjami): terminy, godziny i pracownicy z operacji głównych komisu, subCount – liczba operacji, status – ile zakończonych. Zwraca [{ id, lp, level, levelName, komis, client, element, stanowisko, status, start, end, plan, dur,
 * act, actRap, actGraf, sh: {I, II, III}, workers[], days, first, last, pct, subCount }] w kolejności wierszy.
 */
export function summaryRows(rows, result, pieces, scope = null, komisInfo = null) {   // [komisInfo] – Map(komis → pasek komisu z harmModel: wysyłka, dostawa, late)
  const { rootId = null, komis: onlyKomis = null } = typeof scope === 'string' ? { rootId: scope } : scope || {};
  const kOf = (r) => String(r.komis || '').trim();
  const list = (rows || []).filter((r) => !r.komisRow && (onlyKomis == null || kOf(r) === String(onlyKomis).trim()));
  const tree = subtreeIds(list);
  const keep = rootId ? new Set(tree.get(rootId) || [rootId]) : null;
  const out = [];
  for (const r of list) {
    if (keep && !keep.has(r.id)) continue;
    const t = (result && result.get(r.id)) || {};
    const start = t.start ?? null, end = t.end ?? null;
    const sh = { I: 0, II: 0, III: 0 }, workers = new Set(), days = new Set();
    let act = 0, actGraf = 0, first = null, last = null;
    for (const id of tree.get(r.id) || [r.id]) for (const p of (pieces && pieces.get(id)) || []) {
      const hh = (p.to - p.from) / HOUR;
      act += hh; if (p.iv && p.iv.src === 'graf') actGraf += hh;
      const s = p.iv && p.iv.shift; if (s && sh[s] != null) sh[s] += hh;
      if (p.iv && p.iv.name) workers.add(p.iv.name);
      if (p.iv && p.iv.iso) days.add(p.iv.iso);
      first = first == null ? p.from : Math.min(first, p.from); last = last == null ? p.to : Math.max(last, p.to);
    }
    const plan = num(r.hours) || num(r.hoursShown);
    out.push({
      id: r.id, lp: r.lp || r.id, level: r.level || 1, levelName: LEVEL_NAMES[r.level] || String(r.level || ''), depth: r.depth || 0,
      komis: r.komis || '', client: r.client || '', element: r.element || '', stanowisko: r.stanowisko || '', status: r.status || '',
      start, end, plan, dur: start != null && end != null && end > start ? (end - start) / HOUR : 0,
      act, actRap: act - actGraf, actGraf, sh, workers: [...workers].sort((a, b) => a.localeCompare(b, 'pl')), days: days.size, first, last,
      pct: plan > 0 ? act / plan * 100 : null, subCount: r.subCount || 0, wysylka: r.wysylka || '', dostawa: r.dostawa || '', _days: days,
    });
  }
  if (rootId) return out.map(({ _days, ...x }) => x);
  // poziom IV: komisy
  const groups = new Map();
  for (const r of out) { const k = kOf(r) || '—'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  const komisRows = [];
  for (const [k, ops] of groups) {
    const top = ops.filter((r) => !r.depth), sh = { I: 0, II: 0, III: 0 }, workers = new Set(), days = new Set();
    let start = null, end = null, first = null, last = null, plan = 0, act = 0, actGraf = 0;
    for (const r of top) {
      if (r.start != null) start = start == null ? r.start : Math.min(start, r.start);
      if (r.end != null) end = end == null ? r.end : Math.max(end, r.end);
      if (r.first != null) first = first == null ? r.first : Math.min(first, r.first);
      if (r.last != null) last = last == null ? r.last : Math.max(last, r.last);
      plan += r.plan; act += r.act; actGraf += r.actGraf;
      for (const x of ['I', 'II', 'III']) sh[x] += r.sh[x];
      r.workers.forEach((w) => workers.add(w)); r._days.forEach((d) => days.add(d));
    }
    const zak = ops.filter((r) => String(r.status).trim().toLowerCase() === 'zak.').length, c0 = ops.find((r) => r.client), ki = komisInfo && komisInfo.get(k);
    komisRows.push({
      id: 'komis:' + k, lp: k, level: 4, levelName: 'IV', depth: -1, komisRow: true, komis: k, client: c0 ? c0.client : '', element: 'Komis ' + k + (c0 ? ' – ' + c0.client : ''),
      stanowisko: [...new Set(ops.filter((r) => r.level === 1 && r.stanowisko).map((r) => r.stanowisko))].join(', '), status: `zak. ${zak}/${ops.length}`,
      start, end, plan, dur: start != null && end != null && end > start ? (end - start) / HOUR : 0, act, actRap: act - actGraf, actGraf, sh,
      workers: [...workers].sort((a, b) => a.localeCompare(b, 'pl')), days: days.size, first, last, pct: plan > 0 ? act / plan * 100 : null, subCount: ops.length,
      wysylka: (ki && ki.wysylka) || '', dostawa: (ki && ki.dostawa) || '', late: !!(ki && ki.late),
    });
  }
  // kolejność: komis, pod nim jego operacje (w kolejności harmonogramu)
  return komisRows.flatMap((k) => [k, ...groups.get(k.komis)]).map(({ _days, ...x }) => x);
}

/**
 * Pracownicy na zmianach: jeden wiersz na operację (liść) × dzień × zmianę × pracownika. [pieces] – Map(id → kawałki), [rowsById] – Map(id → wiersz),
 * [keep] – zbiór id (gałąź) albo null. Zwraca [{ id, lp, komis, element, iso, shift, name, station, kwew, h, from, to, src, t }].
 */
export function shiftRows(pieces, rowsById, keep = null) {
  const m = new Map();
  for (const [id, list] of pieces || []) {
    if (keep && !keep.has(id)) continue;
    const r = (rowsById && rowsById.get(id)) || {};
    for (const p of list) {
      const iv = p.iv || {};
      const k = [id, iv.iso, iv.shift, iv.name, iv.src].join('|');
      if (!m.has(k)) m.set(k, { id, lp: r.lp || id, komis: r.komis || '', element: r.element || '', iso: iv.iso || '', shift: iv.shift || '', name: iv.name || '—', station: iv.station || '', kwew: iv.kwew || '', h: 0, from: p.from, to: p.to, src: iv.src || '', t: new Set() });
      const g = m.get(k);
      g.h += (p.to - p.from) / HOUR; g.from = Math.min(g.from, p.from); g.to = Math.max(g.to, p.to);
      if (iv.t) g.t.add(iv.t);
    }
  }
  const ord = { I: 1, II: 2, III: 3 };
  return [...m.values()].map((g) => ({ ...g, t: [...g.t].join('; ') }))
    .sort((a, b) => a.iso.localeCompare(b.iso) || (ord[a.shift] || 9) - (ord[b.shift] || 9) || a.name.localeCompare(b.name, 'pl') || String(a.lp).localeCompare(String(b.lp), 'pl'));
}
