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
    for (const k of ['fi', 'fo', 'pk', 'wyc']) if (o[k] && !e[k]) { e[k] = o[k]; moved = true; }   // narzędzia scalone (logic/fused.js), sztuk w opakowaniu i „nie kupujemy” (logic/pswtOrder.js) – ustawiane w programie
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

// ---------- numer produktu wg grupy narzędzi (kolumna D) ----------
/** Bloki numeracji (kolumna A) do szukania „domu” grupy – podział od użytkownika (płytki 1–349, części 350–899, gwintowniki od 3000…) i z formuł PSWT. */
export const LP_BLOCKS = [[1, 349], [350, 899], [900, 999], [1000, 1999], [2000, 2999], [3000, 3999], [4000, 9999], [10000, 10199], [10200, 999999]];
const numA = (e) => { const a = Number(String(((e && e.v) || {}).A ?? '').trim().replace(',', '.')); return Number.isInteger(a) && a > 0 ? a : null; };
const blockOf = (a) => LP_BLOCKS.find(([f, t]) => a >= f && a <= t) || null;
/**
 * Zakres numerów grupy [group] (wartość kolumny D, wielkość liter bez znaczenia) wyliczony z produktów: blok z największą liczbą produktów tej grupy,
 * w nim najmniejszy i największy numer grupy. Wynik { from, to (granice bloku), min, max, count (w bloku), total (wszystkich w grupie), next } albo null (grupa bez numerów).
 * next – pierwszy wolny numer po największym numerze grupy w bloku; gdy blok dalej zajęty – pierwszy wolny w bloku; null – blok pełny.
 */
export function groupLp(entries, group) {
  const g = String(group ?? '').trim().toLowerCase(); if (!g) return null;
  const used = new Set(), mine = [];
  for (const e of entries || []) { const a = numA(e); if (a == null) continue; used.add(a); if (String(((e && e.v) || {}).D ?? '').trim().toLowerCase() === g) mine.push(a); }
  if (!mine.length) return null;
  const cnt = new Map();
  for (const a of mine) { const b = blockOf(a); if (b) cnt.set(b, (cnt.get(b) || 0) + 1); }
  if (!cnt.size) return null;
  const [blk] = [...cnt.entries()].sort((x, y) => y[1] - x[1] || x[0][0] - y[0][0])[0];
  const inB = mine.filter((a) => a >= blk[0] && a <= blk[1]), min = Math.min(...inB), max = Math.max(...inB);
  let next = null;
  for (let a = max + 1; a <= blk[1]; a++) if (!used.has(a)) { next = a; break; }
  if (next == null) for (let a = blk[0]; a <= blk[1]; a++) if (!used.has(a)) { next = a; break; }
  return { from: blk[0], to: blk[1], min, max, count: inB.length, total: mine.length, next };
}
/** Przegląd numeracji wszystkich grup (okno „Zakresy numerów”): [{ group, ...groupLp }] posortowane po początku zakresu; grupy bez numeru – na końcu z count 0. */
export function groupLpSummary(entries) {
  const names = new Map();
  for (const e of entries || []) { const d = String(((e && e.v) || {}).D ?? '').trim(); if (d && !names.has(d.toLowerCase())) names.set(d.toLowerCase(), d); }
  return [...names.values()].map((g) => ({ group: g, ...(groupLp(entries, g) || { count: 0, total: 0, next: null }) }))
    .sort((x, y) => (x.min ?? Infinity) - (y.min ?? Infinity) || x.group.localeCompare(y.group, 'pl'));
}

/** Kolumny parametrów narzędzia podpowiadane wg rodzaju (E): F–N. */
export const KIND_PARAM_COLS = ['F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N'];
const lo = (x) => String(x ?? '').trim().toLowerCase();
/**
 * Podpowiedź pól F–N dla rodzaju narzędzia [kind] (E) w grupie [group] (D): z produktów tego rodzaju (w grupie; gdy w grupie brak – z całej bazy) dla każdej kolumny
 * udział wypełnionych i najczęstsza wartość. Wynik { count, cols: { F: { share, example, used } } } – used: wypełniona w ≥ [min] produktów; count 0 – brak wzorców.
 */
export function kindHints(entries, group, kind, min = 0.25) {
  const k = lo(kind), g = lo(group);
  let src = k ? (entries || []).filter((e) => lo((e.v || {}).E) === k) : [];
  if (g && src.some((e) => lo((e.v || {}).D) === g)) src = src.filter((e) => lo((e.v || {}).D) === g);
  const cols = {};
  for (const c of KIND_PARAM_COLS) {
    const cnt = new Map(); let n = 0;
    for (const e of src) { const t = String((e.v || {})[c] ?? '').trim(); if (!t) continue; n++; cnt.set(t, (cnt.get(t) || 0) + 1); }
    const example = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0];
    const share = src.length ? n / src.length : 0;
    cols[c] = { share, example: example ? example[0] : '', used: src.length ? share >= min : true };
  }
  return { count: src.length, cols };
}
/** Rodzaje (E) do wyboru w grupie [group]: rodzaje produktów tej grupy (gdy grupa ma produkty), inaczej wszystkie – jak listOptions. */
export function kindOptions(entries, saved, group) {
  const g = lo(group), inG = g ? (entries || []).filter((e) => lo((e.v || {}).D) === g) : [];
  if (!inG.length) return listOptions(entries, saved, 'E');
  return listOptions(inG, { lists: {}, hidden: (saved && saved.hidden) || {} }, 'E');
}

/**
 * Wartości kolumny [col] (mocowanie M / N, firma P, typ T) uszeregowane wg podobieństwa do wpisywanego produktu [vals] ({ D, E, F… }):
 * najpierw z produktów tej samej grupy i rodzaju o tej samej średnicy (F), potem o najbliższej średnicy (do ±25%), potem tej grupy i rodzaju, potem tego rodzaju, potem grupy.
 * Wynik { top: [{ value, count }], share } – top: wartości z najwęższego poziomu, w którym coś jest (malejąco wg liczby), share – udział pierwszej w tym poziomie.
 */
export function rankedValues(entries, col, vals) {
  const v = vals || {}, D = lo(v.D), E = lo(v.E), F = lo(v.F);
  const tiers = [];
  if (D && E && F) tiers.push((x) => lo(x.D) === D && lo(x.E) === E && lo(x.F) === F);
  const f = parseNumber(F);
  if (D && E && f != null) {   // najbliższa średnica w tej grupie i rodzaju (do ±25%) – mocowanie zależy od wymiaru
    let best = Infinity;
    for (const e of entries || []) { const x = e.v || {}; if (lo(x.D) !== D || lo(x.E) !== E) continue; const g = parseNumber(x.F); if (g != null && Math.abs(g - f) < best) best = Math.abs(g - f); }
    if (best <= Math.abs(f) * 0.25) tiers.push((x) => lo(x.D) === D && lo(x.E) === E && parseNumber(x.F) != null && Math.abs(parseNumber(x.F) - f) === best);
  }
  if (D && E) tiers.push((x) => lo(x.D) === D && lo(x.E) === E);
  if (E) tiers.push((x) => lo(x.E) === E);
  if (D) tiers.push((x) => lo(x.D) === D);
  for (const t of tiers) {
    const cnt = new Map(); let n = 0;
    for (const e of entries || []) { const x = e.v || {}; if (!t(x)) continue; const val = String(x[col] ?? '').trim(); if (!val) continue; n++; const k = val.toLowerCase(); const c = cnt.get(k) || { value: val, count: 0 }; c.count++; cnt.set(k, c); }
    if (n) { const top = [...cnt.values()].sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'pl', { numeric: true })); return { top, share: top[0].count / n }; }
  }
  return { top: [], share: 0 };
}

// ---------- podpowiedź kodu produktu (B) ze wzorów istniejących kodów ----------
/** Kolumny, których wartości szukamy w kodach (wymiary, grupa, rodzaj, firma, mocowania). */
export const CODE_COLS = ['D', 'E', 'P', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'T'];
const isNum = (t) => /^\d+([.,]\d+)?$/.test(t);
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Wzór kodu [code] względem wartości produktu [v]: fragmenty równe wartościom kolumn zastąpione znacznikami {F}, {F.} (liczba z kropką zamiast przecinka), {P} …
 * Liczby dopasowywane tylko w całości (nie w środku innej liczby). Zwraca tekst wzoru albo null, gdy nic nie pasuje.
 */
export function codeTemplate(code, v) {
  let t = String(code ?? ''); if (!t.trim()) return null;
  const cand = [];
  for (const c of CODE_COLS) {
    const val = String((v || {})[c] ?? '').trim(); if (!val || (!isNum(val) && val.length < 2)) continue;   // pojedyncza litera tekstu – za dużo przypadkowych trafień
    cand.push([c, val, '']);
    if (isNum(val) && /,/.test(val)) cand.push([c, val.replace(',', '.'), '.']);
  }
  cand.sort((a, b) => b[1].length - a[1].length);
  const marks = []; let hit = false;
  for (const [c, val, f] of cand) {
    const num = isNum(val);
    const re = num ? new RegExp(`(?<![\\d.,])(0*)${esc(val)}(?![\\d]|[.,]\\d)`, 'i') : new RegExp(esc(val), 'i');
    const m = re.exec(t); if (!m) continue;
    let fl = f;
    if (!num && m[0] !== val && m[0] === m[0].toUpperCase()) fl += '^';   // w kodzie wielkimi literami
    const pad = num && m[1] ? '~' + m[0].length : '';                       // zera z przodu (FD012)
    marks.push(`{${c}${fl}${pad}}`);
    t = t.slice(0, m.index) + '\u0001' + (marks.length - 1) + '\u0002' + t.slice(m.index + m[0].length); hit = true;
  }
  if (!hit) return null;
  return t.replace(/\u0001(\d+)\u0002/g, (_, i) => marks[Number(i)]);
}
/** Wypełnienie wzoru wartościami [v]; null, gdy brakuje któregoś pola. */
export function fillTemplate(tpl, v) {
  let ok = true;
  const out = String(tpl).replace(/\{([A-Z]+)([.^]*)(?:~(\d+))?\}/g, (_, c, f, pad) => {
    let val = String((v || {})[c] ?? '').trim(); if (!val) { ok = false; return ''; }
    if (f.includes('.')) val = val.replace(',', '.');
    if (f.includes('^')) val = val.toUpperCase();
    if (pad && /^\d+$/.test(val)) val = val.padStart(Number(pad), '0');
    return val;
  });
  return ok ? out : null;
}
/**
 * Podpowiedź kodu (B) dla wpisywanego produktu [vals]: wzory kodów produktów tej samej grupy i rodzaju (gdy brak – tej grupy), najczęstszy wzór, który da się wypełnić.
 * Narzędzia monolityczne (gwintowniki, wiertła) mają zwykle wzór grupa/rodzaj + wymiar, składane – grupa + firma; program sam wyczytuje to z kodów.
 * Wynik { code, template, count, of } albo – gdy wzoru nie da się jeszcze wypełnić – { code: null, template, missing: [kolumny do uzupełnienia] }; null – brak wzorów.
 */
export function codeHint(entries, vals) {
  const v = vals || {}, D = lo(v.D), E = lo(v.E); if (!D) return null;
  const pools = [];
  if (E) pools.push((x) => lo(x.D) === D && lo(x.E) === E);
  pools.push((x) => lo(x.D) === D);
  let best = null;
  for (const pool of pools) {
    const cnt = new Map(); let of = 0;
    for (const e of entries || []) { const x = e.v || {}; if (!pool(x)) continue; of++; const t = codeTemplate(x.B, x); if (t && /\{/.test(t)) cnt.set(t, (cnt.get(t) || 0) + 1); }
    const ranked = [...cnt.entries()].sort((a, b) => b[1] - a[1]);
    for (const [template, count] of ranked) { const code = fillTemplate(template, v); if (code) return { code, template, count, of }; }
    if (!best && ranked.length) best = { code: null, template: ranked[0][0], count: ranked[0][1], of, missing: [...new Set([...ranked[0][0].matchAll(/\{([A-Z]+)/g)].map((x) => x[1]))].filter((c) => !String(v[c] ?? '').trim()) };
  }
  return best;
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
