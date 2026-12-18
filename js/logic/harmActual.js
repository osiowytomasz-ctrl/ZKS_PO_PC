// Harmonogram – faktyczne godziny pracy z raportów (karty pracy modułu Raporty): opcja wyświetlania, w której pasek operacji jest pocięty
// na odcinki pracy (kolor jak zwykle) i przerwy (bez koloru). Czyste funkcje – testy: test/harm-actual.test.js.
//
// Skąd odcinki:
//   • wpis karty pracy (dzień, zmiana, pracownik, operacje 1–4: zlecenie „c”, godziny „h”) leży w zmianie od jej początku (I 6:00, II 14:00, III 22:00),
//     kolejne operacje pracownika jedna po drugiej (np. 3 h + 5 h → 6–9 i 9–14);
//   • zlecenie = komis operacji harmonogramu (26/833), maszyna = K_Wew pracownika albo kod „##” operacji (606-01-24 → Union) → stanowisko harmonogramu;
//   • odcinek trafia do operacji (liścia) tego komisu na tym stanowisku, z którą pokrywa się w czasie (przycięty do jej planu); część poza planami
//     wszystkich takich operacji – do najbliższej w czasie. Gdy maszyny nie da się ustalić, liczy się tylko część pokrywająca się z planem operacji komisu.
import { SHIFT_START, weekStart, dayIndex, cellKey, rowKey, SHIFTS, SLOTS, opCodes, opText, rowName } from './raporty.js';

const HOUR = 3600000;
const num = (v) => { const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.').trim()); return Number.isFinite(n) ? n : 0; };
/** Klucz komisu do porównań: „ 26/833 ” → „26/833”. */
export const komisKey = (s) => String(s ?? '').toUpperCase().replace(/\s+/g, '');
const dayMs = (iso) => Date.parse(iso + 'T00:00:00Z');

/**
 * Odcinki pracy z kart: [cards] – { iso: { rows: { "I_0": { ops: [{t, c, h, s?}], n } } } }, [obstByWeek] – { poniedziałek: { "I_0_2": nazwisko } },
 * [komisOf](nazwisko) – K_Wew pracownika (np. 606-01-24), [stationOf](K_Wew) – nazwa stanowiska harmonogramu albo ''.
 * Zwraca [{ komis, station, from, to, name, iso, shift }] (czas lokalny zapisany jak UTC – jak w harmonogramie).
 */
export function reportIntervals(cards, obstByWeek, { komisOf = () => '', stationOf = () => '' } = {}) {
  const out = [];
  for (const iso of Object.keys(cards || {}).sort()) {
    const card = cards[iso] || {}, cells = (obstByWeek || {})[weekStart(iso)] || {}, d = dayIndex(iso);
    for (const shift of SHIFTS) for (let slot = 0; slot < SLOTS; slot++) {
      const row = (card.rows || {})[rowKey(shift, slot)];
      if (!row || !Array.isArray(row.ops)) continue;
      const name = String(rowName(row, cells[cellKey(shift, slot, d)]) || '').trim();
      let at = dayMs(iso) + SHIFT_START[shift] * HOUR;
      for (const o of row.ops) {
        const h = o ? num(o.h) : 0;
        if (!(h > 0)) continue;
        const from = at; at += h * HOUR;
        const komis = komisKey(o.c);
        if (!komis) continue;
        const kwew = opCodes(opText(o), komisOf(name) || '').stan;
        out.push({ komis, station: (kwew && stationOf(kwew)) || '', from, to: at, name, iso, shift, kwew, t: String(o.t || '').trim(), h, src: 'rap' });
      }
    }
  }
  return out;
}

/** Scalanie odcinków [[from, to]] (posortowane, stykające się połączone). */
export function mergeSegs(segs) {
  const s = [...segs].filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0]), out = [];
  for (const [a, b] of s) { const l = out[out.length - 1]; if (l && a <= l[1]) l[1] = Math.max(l[1], b); else out.push([a, b]); }
  return out;
}
/** [a, b) minus odcinki [wins] (scalone) → reszta jako lista odcinków. */
function minus(a, b, wins) {
  const out = []; let cur = a;
  for (const [p, q] of wins) { if (q <= cur) continue; if (p >= b) break; if (p > cur) out.push([cur, Math.min(p, b)]); cur = Math.max(cur, q); if (cur >= b) break; }
  if (cur < b) out.push([cur, b]);
  return out;
}

/**
 * Odcinki pracy operacji: [rows] – wiersze danych harmonogramu (liście: bez komisRow i bez subCount), [result] – terminy (id → {start, end}),
 * [intervals] – z reportIntervals. Zwraca Map(id → [[from, to], …]) – tylko operacje, które mają jakąś pracę w raportach.
 */
export function actualSegments(rows, result, intervals) {
  const out = new Map();
  for (const [id, pieces] of assignIntervals(rows, result, intervals)) out.set(id, mergeSegs(pieces.map((p) => [p.from, p.to])));
  return out;
}

/** Jak actualSegments, ale bez scalania: Map(id → [{ from, to, iv }]) – każdy kawałek z wpisem karty (pracownik, maszyna, opis, źródło). */
export function assignIntervals(rows, result, intervals) {
  const leaves = [];
  for (const r of rows || []) {
    if (r.komisRow || r.subCount) continue;
    const t = result && result.get(r.id);
    if (!t || t.start == null || t.end == null || !(t.end > t.start)) continue;
    leaves.push({ id: r.id, komis: komisKey(r.komis), station: String(r.stanowisko || '').trim(), start: t.start, end: t.end });
  }
  const byKomis = new Map();
  for (const l of leaves) { if (!byKomis.has(l.komis)) byKomis.set(l.komis, []); byKomis.get(l.komis).push(l); }
  const acc = new Map(), add = (id, a, b, iv) => { if (b <= a) return; if (!acc.has(id)) acc.set(id, []); acc.get(id).push({ from: a, to: b, iv }); };
  for (const iv of intervals || []) {
    const all = byKomis.get(iv.komis);
    if (!all) continue;
    const st = iv.station.toLowerCase(), cands = st ? all.filter((l) => l.station.toLowerCase() === st) : all;
    if (!cands.length) continue;
    for (const c of cands) add(c.id, Math.max(iv.from, c.start), Math.min(iv.to, c.end), iv);
    if (!st) continue;   // maszyna nieznana: tylko część w planie operacji komisu
    const wins = mergeSegs(cands.map((c) => [c.start, c.end]));
    for (const [a, b] of minus(iv.from, iv.to, wins)) {
      const dist = (c) => (b <= c.start ? c.start - b : a >= c.end ? a - c.end : 0);
      let best = cands[0];
      for (const c of cands) if (dist(c) < dist(best)) best = c;
      add(best.id, a, b, iv);
    }
  }
  for (const list of acc.values()) list.sort((p, q) => p.from - q.from || String(p.iv.name).localeCompare(String(q.iv.name), 'pl'));
  return acc;
}

/**
 * Zestawienie faktycznych godzin dla operacji: [pieces] – kawałki z assignIntervals (operacji i jej potomków; [lpOf](kawałek) – numer operacji).
 * Zwraca { total, plan (część wg Grafiku, src 'graf'), first, last, days, workers, byStation: [{station, h, ops[], workers[], days, first, last}], byWorker: [{name, h, stations[], days, shifts}],
 * byDay: [{iso, h, workers}], entries: [{iso, shift, from, to, name, station, kwew, lp, t, h, full, src}] } – godziny jako liczby.
 */
export function actualSummary(pieces, lpOf = () => '') {
  const hrs = (p) => (p.to - p.from) / HOUR;
  const entries = (pieces || []).map((p) => ({ iso: p.iv.iso, shift: p.iv.shift, from: p.from, to: p.to, name: p.iv.name || '—', station: p.iv.station || '', kwew: p.iv.kwew || '', lp: lpOf(p), t: p.iv.t || '', h: hrs(p), full: p.iv.h != null ? p.iv.h : hrs(p), src: p.iv.src || '' }))
    .sort((a, b) => a.from - b.from || a.name.localeCompare(b.name, 'pl'));
  const group = (key, init, step) => { const m = new Map(); for (const e of entries) { const k = key(e); if (!m.has(k)) m.set(k, init(e)); step(m.get(k), e); } return [...m.values()]; };
  const byStation = group((e) => e.station || '?', (e) => ({ station: e.station || '?', h: 0, plan: 0, ops: new Set(), workers: new Set(), days: new Set(), first: e.from, last: e.to }),
    (g, e) => { g.h += e.h; if (e.src === 'graf') g.plan += e.h; if (e.lp) g.ops.add(e.lp); g.workers.add(e.name); g.days.add(e.iso); g.first = Math.min(g.first, e.from); g.last = Math.max(g.last, e.to); })
    .map((g) => ({ ...g, ops: [...g.ops], workers: [...g.workers], days: g.days.size })).sort((a, b) => b.h - a.h);
  const byWorker = group((e) => e.name, (e) => ({ name: e.name, h: 0, plan: 0, stations: new Set(), days: new Set(), shifts: new Set() }),
    (g, e) => { g.h += e.h; if (e.src === 'graf') g.plan += e.h; g.stations.add(e.station || '?'); g.days.add(e.iso); g.shifts.add(e.shift); })
    .map((g) => ({ ...g, stations: [...g.stations], days: g.days.size, shifts: [...g.shifts] })).sort((a, b) => b.h - a.h || a.name.localeCompare(b.name, 'pl'));
  const byDay = group((e) => e.iso, (e) => ({ iso: e.iso, h: 0, plan: 0, workers: new Set() }), (g, e) => { g.h += e.h; if (e.src === 'graf') g.plan += e.h; g.workers.add(e.name); })
    .map((g) => ({ ...g, workers: [...g.workers] })).sort((a, b) => a.iso.localeCompare(b.iso));
  return { total: entries.reduce((t, e) => t + e.h, 0), plan: entries.reduce((t, e) => t + (e.src === 'graf' ? e.h : 0), 0), first: entries.length ? Math.min(...entries.map((e) => e.from)) : null, last: entries.length ? Math.max(...entries.map((e) => e.to)) : null,
    days: byDay.length, workers: byWorker.length, byStation, byWorker, byDay, entries };
}

/** Koniec danych z raportów: koniec zmiany III ostatniego dnia z kartą (następny dzień 6:00), nie później niż [nowMs]; brak kart → null. */
export function reportHorizon(cards, nowMs) {
  const days = Object.keys(cards || {}).filter((iso) => Object.keys((cards[iso] || {}).rows || {}).length).sort();
  if (!days.length) return null;
  const end = dayMs(days[days.length - 1]) + (24 + SHIFT_START.I) * HOUR;
  return nowMs == null ? end : Math.min(end, nowMs);
}

/** Dni (ISO) od [fromMs] do [toMs] włącznie, najwyżej [max] ostatnich (karty czyta się po jednym dokumencie na dzień). */
export function daysToLoad(fromMs, toMs, max = 92) {
  if (fromMs == null || toMs == null || toMs < fromMs) return [];
  const out = []; const last = Math.floor(toMs / (24 * HOUR)) * 24 * HOUR;
  for (let t = Math.max(Math.floor(fromMs / (24 * HOUR)) * 24 * HOUR, last - (max - 1) * 24 * HOUR); t <= last; t += 24 * HOUR) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/** Godziny w odcinkach. */
export const segHours = (segs) => (segs || []).reduce((t, [a, b]) => t + (b - a) / HOUR, 0);

/**
 * Odcinki z archiwum Kierownika (kier_hist – linie raportów przeniesione z Raportów): [rows] – [{date, shift, poz, name, kwew, komis, h}],
 * [stationOf](K_Wew) – stanowisko. Kolejność w zmianie pracownika wg poz (jak na karcie). [skipDays] – dni pominięte (są w kartach Raportów).
 * Zwraca odcinki jak reportIntervals.
 */
export function historyIntervals(rows, { stationOf = () => '', skipDays = new Set() } = {}) {
  const groups = new Map();
  for (const r of rows || []) {
    if (!r || !r.date || skipDays.has(r.date) || !(num(r.h) > 0) || !SHIFT_START[r.shift]) continue;
    const k = `${r.date}|${r.shift}|${String(r.name || '').trim().toLowerCase()}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const out = [];
  for (const list of groups.values()) {
    list.sort((p, q) => (Number(p.poz) || 0) - (Number(q.poz) || 0));
    const r0 = list[0]; let at = dayMs(r0.date) + SHIFT_START[r0.shift] * HOUR;
    for (const r of list) {
      const from = at; at += num(r.h) * HOUR;
      const komis = komisKey(r.komis);
      if (!komis) continue;
      out.push({ komis, station: (r.kwew && stationOf(String(r.kwew).trim())) || '', from, to: at, name: String(r.name || '').trim(), iso: r.date, shift: r.shift, kwew: String(r.kwew || '').trim(), t: String(r.op || '').trim(), h: num(r.h), src: 'arch' });
    }
  }
  return out.sort((p, q) => p.from - q.from);
}
/** Zakres dni w archiwum: { first, last } (ISO) albo null. */
export function historySpan(rows) {
  let first = null, last = null;
  for (const r of rows || []) { if (!r || !r.date) continue; if (!first || r.date < first) first = r.date; if (!last || r.date > last) last = r.date; }
  return first ? { first, last } : null;
}
/** Koniec doby roboczej dnia [iso] (następny dzień 6:00). */
export const dayEndMs = (iso) => dayMs(iso) + (24 + SHIFT_START.I) * HOUR;

// ---------- plan wg Grafiku (dni bez wpisów w raportach i archiwum) ----------
/**
 * Okna pracy stanowiska w dobie produkcyjnej [iso] (6:00 – 6:00) z karty graf_norm: dla każdego miejsca pracy stanowiska okna zmian z kodu
 * (a od 6:00, b od 14:00, c od 22:00, tyle godzin, ile w kodzie). Te same okna kilku miejsc są łączone (lista operatorów).
 * [daysByKey] – { iso: { "1Si1": "a8", … } }, [slotsOf](daysByKey, iso) – miejsca stanowiska [{slot, code}] (daySlots), [nameOf](iso, slot) – operator albo ''.
 * Zwraca [{ from, to, shift, slots[], names[] }] posortowane.
 */
export function stationDayWindows(slots, iso, shiftWindows, nameOf = () => '') {
  const day0 = dayMs(iso) + SHIFT_START.I * HOUR, byKey = new Map();
  for (const s of slots || []) for (const w of shiftWindows(s.code, day0)) {
    const k = w.from + '|' + w.to;
    if (!byKey.has(k)) byKey.set(k, { from: w.from, to: w.to, shift: { a: 'I', b: 'II', c: 'III' }[w.shift] || w.shift, slots: [], names: [] });
    const e = byKey.get(k); e.slots.push(s.slot); const n = nameOf(iso, s.slot); if (n) e.names.push(n);
  }
  return [...byKey.values()].sort((p, q) => p.from - q.from || p.to - q.to);
}

/**
 * Kawałki planu wg Grafiku dla operacji (liście ze stanowiskiem): w ich terminie [start, end], tylko w dobach produkcyjnych spoza [reported]
 * (dni z kartą w Raportach albo liniami w archiwum). [windowsOf](station, iso) → okna jak stationDayWindows.
 * Zwraca Map(id → [{ from, to, iv }]) – iv jak wpis karty (src 'graf', name – operatorzy z Grafiku albo miejsca pracy).
 */
export function grafikPieces(rows, result, windowsOf, reported = new Set()) {
  const out = new Map(), DAYMS = 24 * HOUR;
  for (const r of rows || []) {
    if (r.komisRow || r.subCount) continue;
    const station = String(r.stanowisko || '').trim(), t = result && result.get(r.id);
    if (!station || !t || t.start == null || t.end == null || !(t.end > t.start)) continue;
    const list = [];
    for (let d = Math.floor((t.start - SHIFT_START.I * HOUR) / DAYMS) * DAYMS; d < t.end - SHIFT_START.I * HOUR; d += DAYMS) {
      const iso = new Date(d).toISOString().slice(0, 10);
      if (reported.has(iso)) continue;
      for (const w of windowsOf(station, iso) || []) {
        const a = Math.max(w.from, t.start), b = Math.min(w.to, t.end);
        if (b > a) list.push({ from: a, to: b, iv: { komis: komisKey(r.komis), station, from: w.from, to: w.to, name: w.names.length ? w.names.join(', ') : w.slots.join(', '), iso, shift: w.shift, kwew: w.slots.join(', '), t: 'wg Grafiku', h: (b - a) / HOUR, src: 'graf' } });
      }
    }
    if (list.length) out.set(r.id, list);
  }
  return out;
}
