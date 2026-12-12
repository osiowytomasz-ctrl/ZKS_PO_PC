// PSWT w bazie Firebase – Etap 1 przejścia z arkusza (docs/MIGRACJA_ARKUSZ_DO_BAZY.md): wpisy { n (numer wiersza arkusza), v: { A…AU: tekst jak w arkuszu, bez kolumn liczonych }, [qv], [ah95] },
// kolumny ƒ liczy logic/pswtEngine.js. Kolumny AV–BG (dane generatora konturów) zostają poza tym modelem (kontury są w bazie osobno: nd_*). Czyste funkcje – testy: test/pswt-engine.test.js.
import { COMPUTED, computePswt } from './pswtEngine.js';
import { parseNumber } from './destroyed.js';
import { parseDate } from './common.js';
import { ROW_LEN, EXTRA_CUT, EXTRA_ACC, toLogicalValues } from './pswtLayout.js';

export const LAST_COL = 46;   // AU (indeks od 0) – ostatnia kolumna w bazie
const letter = (i) => { let s = '', n = i + 1; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const index = (l) => [...l].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
export { letter as colLetter, index as colIndex };
/** Kolumny wpisywane w bazie (indeksy logiczne): A…AU oraz dodatkowe miejsca płytek 8–10 i części 6–10 (patrz logic/pswtLayout.js). */
export const DATA_COLS = [...Array.from({ length: LAST_COL + 1 }, (_, i) => i), ...EXTRA_CUT, ...EXTRA_ACC];
/**
 * Dane z baseSheet('PSWT') (układ fizyczny karty – stary albo nowy z 10 + 10 miejscami na płytki i części) → { layout, values, flags, rawAJ } w układzie logicznym; flagi i cena AJ
 * (liczone po stronie serwera, literami logicznymi) są przekazywane bez zmian.
 */
export function logicalSheet(d) {
  const t = toLogicalValues((d && d.values) || []);
  return { layout: t.layout, values: t.values, flags: (d && d.flags) || null, rawAJ: (d && d.rawAJ) || null };
}

/** Wartości karty PSWT (baseSheet; wiersz 1 = nagłówki, produkty od wiersza 2) + flagi wariantów formuł → { headers, entries }. Wiersze bez żadnej wartości wpisywanej pomijane. flags[i] = [qv, ah95, [litery kolumn liczonych ze stałą zamiast formuły]], rawAJ[i] = cena (liczba). */
export function entriesFromSheet(values, flags, rawAJ = null) {
  const v = values || [], headers = (v[0] || []).slice(0, LAST_COL + 1).map((x) => String(x ?? '')), out = [];
  const skip = new Set(COMPUTED);
  for (let i = 1; i < v.length; i++) {
    const row = v[i] || [], m = {};
    for (const c of DATA_COLS) { const l = letter(c); if (skip.has(l)) continue; const t = String(row[c] ?? ''); if (t.trim() !== '') m[l] = t; }
    if (!Object.keys(m).length) continue;
    const e = { n: i + 1, v: m }, f = (flags || [])[i];
    const ay = String(row[index('AY')] ?? '').trim(); if (ay !== '') e.ay = ay;   // PSWT AY = dawny kontur trzonu (pary x_y) – potrzebny katalogowi narzędzi; poza zakresem A–AU, osobne pole
    if (f && f[0] === 2) e.qv = 2;
    if (f && f[1] === 1) e.ah95 = 1;
    if (f && Array.isArray(f[2]) && f[2].length) { e.ov = {}; for (const l of f[2]) e.ov[l] = String(row[index(l)] ?? ''); }   // stałe w miejsce formuł (kolumny liczone)
    const aj = rawAJ && rawAJ[i]; if (typeof aj === 'number' && Number.isFinite(aj)) e.aj = aj;   // cena (AJ) w pełnej precyzji – wyświetlana jest zaokrąglona do groszy
    out.push(e);
  }
  return { headers, entries: out };
}

/**
 * Import z arkusza zastępuje wpisy w bazie – dane, których arkusz nie ma, przenosimy ze starych wpisów (po symbolu B, pierwszy wiersz): typ narzędzia (`tt`) i narzędzia scalone (`fi`, `fo`) zawsze, a dodatkowe miejsca płytek 8–10
 * i części 6–10 (CW…DD) tylko gdy karta jest jeszcze w starym układzie (nie ma na nie kolumn) i wpis ich nie ma. Zwraca liczbę wpisów, którym coś przeniesiono.
 */
export function carryOver(newEntries, oldEntries, layout = 'old') {
  const by = new Map();
  for (const o of oldEntries || []) { const k = String((o.v || {}).B ?? '').trim().toLowerCase(); if (k && !by.has(k)) by.set(k, o); }
  let n = 0;
  for (const e of newEntries) {
    const o = by.get(String((e.v || {}).B ?? '').trim().toLowerCase()); if (!o) continue;
    let moved = false;
    if (o.tt && !e.tt) { e.tt = o.tt; moved = true; }
    for (const k of ['fi', 'fo']) if (o[k] && !e[k]) { e[k] = o[k]; moved = true; }   // narzędzia scalone (logic/fused.js) – ustawiane w programie
    if (layout !== 'new') for (const c of [...EXTRA_CUT, ...EXTRA_ACC]) { const l = letter(c); if ((o.v || {})[l] && !(e.v || {})[l]) { e.v[l] = o.v[l]; moved = true; } }
    if (moved) n++;
  }
  return n;
}

/** Znacznik czasu z komórki karty N („dd.mm.rrrr gg:mm:ss”) do wyboru najnowszej lokalizacji. */
export const parseTs = (t) => { const d = parseDate(t); return d ? d.getTime() : null; };

const fmt = (x) => (typeof x === 'number' ? String(Math.round(x * 1e6) / 1e6).replace('.', ',') : String(x ?? ''));
/** Tabela do widoku Produkty: wiersze (tablice w układzie logicznym: A…AU, dalej miejsca 100–107 – płytki 8–10 i części 6–10) z kolumnami ƒ policzonymi; numery wierszy w `rowNumbers` (równolegle do wierszy). */
export function tableRows(entries, ctx) {
  const comp = computePswt(entries, ctx), rows = [], numbers = [];
  for (const e of [...entries].sort((a, b) => a.n - b.n)) {
    const r = Array(ROW_LEN).fill(''), c = comp.get(e.n) || {};
    for (const [l, t] of Object.entries(e.v || {})) r[index(l)] = t;
    for (const l of COMPUTED) r[index(l)] = fmt(c[l]);
    rows.push(r); numbers.push(e.n);
  }
  return { rows, numbers, computed: comp };
}

/** Kolumny stanu (AQ, AR) arkusz wyświetla zaokrąglone do całości (0,8 → „1”), program trzyma dokładną wartość. */
const DISPLAY_ROUNDED = new Set(['AQ', 'AR']);
const roundHalfAway = (x) => (x < 0 ? -Math.round(-x) : Math.round(x));
const eqText = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
/**
 * Porównanie kolumn liczonych: wartości z arkusza (baseSheet) z tym, co liczy program z bazy – po numerze wiersza, każda kolumna ƒ. Liczby z tolerancją 0,01 (arkusz pokazuje je zaokrąglone),
 * Wynik: { sheet, db, onlySheet, onlyDb, diffs, expected, ok, byColumn }.
 */
export function comparePswt(sheetValues, entries, ctx) {
  const sheetEntries = entriesFromSheet(sheetValues, null).entries, mdb = new Map(entries.map((e) => [e.n, e])), seen = new Set(), diffs = [], onlySheet = [];
  const comp = computePswt(entries, ctx), byColumn = {}, expected = [];
  for (const e of sheetEntries) {
    const o = mdb.get(e.n);
    if (!o) { onlySheet.push(e.n); continue; }
    seen.add(e.n);
    const raw = sheetValues[e.n - 1] || [], c = comp.get(e.n);
    // kolumny wpisywane (wartości z bazy = z arkusza)
    for (const [l, t] of Object.entries(e.v)) { const d = (o.v || {})[l]; if (!eqText(t, d)) diffs.push({ n: e.n, field: l, sheet: t, db: d ?? '' }); }
    for (const l of COMPUTED) {
      const s = String(raw[index(l)] ?? ''), d = c[l], sn = parseNumber(s);
      let same;
      if (typeof d === 'number') same = sn != null ? (Math.abs(sn - d) <= 0.0101 || (DISPLAY_ROUNDED.has(l) && Number.isInteger(sn) && roundHalfAway(d) === sn)) : (s.trim() === '' && d === 0);   // liczba z tolerancją (arkusz pokazuje zaokrąglone); puste = 0
      else if (d === '') same = s.trim() === '';
      else same = eqText(s, d);
      if (!same) {
        if (s.trim() === '' && d !== '' && d !== 0) { expected.push({ n: e.n, field: l, sheet: s, db: fmt(d) }); continue; }   // arkusz nie policzył (brak formuły w komórce), program policzył
        diffs.push({ n: e.n, field: l, sheet: s, db: fmt(d) + (l === 'AI' && c.aiMiss ? ` (brak komponentu ${c.aiMiss})` : '') }); byColumn[l] = (byColumn[l] || 0) + 1;
      }
    }
  }
  const onlyDb = entries.filter((e) => !seen.has(e.n)).map((e) => e.n);
  return { sheet: sheetEntries.length, db: entries.length, onlySheet, onlyDb, diffs, expected, ok: !onlySheet.length && !onlyDb.length && !diffs.length, byColumn };
}

/** Zakresy numerów produktu (kolumna A): numer < 1000 – FastService (stan, kolor), 1000–9999, od 10000 (osprzęt 10000–10199 i dalej). */
export const LP_RANGES = [{ from: 1, to: 999, label: '1–999 (FastService)' }, { from: 1000, to: 9999, label: '1000–9999' }, { from: 10000, to: Infinity, label: 'od 10000' }];
/**
 * Numer (lp., kolumna A) nowego produktu: dla każdego zakresu następny po najwyższym zajętym (pierwszy w zakresie, gdy pusty; null – zakres pełny).
 * Domyślny zakres – ten, do którego należy ostatnio dodany produkt (najwyższy numer wiersza [n] z liczbowym A). Zwraca { ranges: [{ from, to, label, next }], def, next }.
 */
export function nextLp(entries) {
  const nums = [], last = { n: -Infinity, a: null };
  for (const e of entries || []) {
    const a = Number(String(((e && e.v) || {}).A ?? '').trim().replace(',', '.'));
    if (!Number.isInteger(a) || a <= 0) continue;
    nums.push(a);
    if ((Number(e.n) || 0) > last.n) { last.n = Number(e.n) || 0; last.a = a; }
  }
  const ranges = LP_RANGES.map((r) => {
    const inR = nums.filter((a) => a >= r.from && a <= r.to);
    const next = inR.length ? Math.max(...inR) + 1 : r.from;
    return { ...r, next: next <= r.to ? next : null };
  });
  let def = last.a == null ? 0 : ranges.findIndex((r) => last.a >= r.from && last.a <= r.to);
  if (def < 0 || ranges[def].next == null) def = ranges.findIndex((r) => r.next != null);
  return { ranges, def, next: def >= 0 ? ranges[def].next : null };
}

// ---------- listy wyboru w formularzu nowego produktu (pswt_deliv/lists: { lists: { kolumna: [wartości dopisane] }, hidden: { kolumna: [wartości ukryte] } }) ----------
/** Kolumny z rozwijaną listą: D grupa, E rodzaj, M i N mocowania, P firma, T typ. */
export const LIST_COLS = ['D', 'E', 'M', 'N', 'P', 'T'];
const lkey = (x) => String(x ?? '').trim().toLowerCase();
/** Wartości do wyboru w kolumnie [col]: użyte w produktach + dopisane do listy, bez ukrytych; bez powtórzeń (wielkość liter bez znaczenia), posortowane. */
export function listOptions(entries, saved, col) {
  const hidden = new Set(((saved && saved.hidden && saved.hidden[col]) || []).map(lkey)), seen = new Map();
  const add = (v) => { const t = String(v ?? '').trim(), k = lkey(t); if (t && !hidden.has(k) && !seen.has(k)) seen.set(k, t); };
  ((saved && saved.lists && saved.lists[col]) || []).forEach(add);
  for (const e of entries || []) add(((e && e.v) || {})[col]);
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'pl', { numeric: true, sensitivity: 'base' }));
}
/** Zapis edycji listy kolumny [col]: [lines] – lista po edycji; wartości z produktów usunięte z listy trafiają do ukrytych. Zwraca nowy dokument { lists, hidden }. */
export function editList(entries, saved, col, lines) {
  const keep = [...new Map((lines || []).map((x) => String(x ?? '').trim()).filter(Boolean).map((x) => [lkey(x), x])).values()], want = new Set(keep.map(lkey));
  const used = new Set((entries || []).map((e) => lkey(((e && e.v) || {})[col])).filter(Boolean));
  const lists = { ...((saved && saved.lists) || {}) }, hidden = { ...((saved && saved.hidden) || {}) };
  lists[col] = keep.filter((x) => !used.has(lkey(x)));
  hidden[col] = [...used].filter((k) => !want.has(k));
  return { lists, hidden };
}
