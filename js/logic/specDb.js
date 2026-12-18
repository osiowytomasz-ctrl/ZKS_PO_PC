/**
 * Baza szczegółospisów – logika bez okien (testowana): rozpoznanie szczegółospisu (nagłówek zgodny ze wzorem w 80%),
 * przycinanie arkuszy, scalanie z poprzednią bazą (pliki bez zmian – bez ponownego czytania), lista do przeszukania,
 * przypomnienia o aktualizacji (po 7 dniach, potem co godzinę).
 */

export const DB_KIND = 'zks-szczegolospisy';
export const DAY = 86400000;
export const HOUR = 3600000;
export const REMIND_AFTER = 7 * DAY;
export const NO_DATA = 'brak danych';          // zlecenie bez folderu „3.…”
export const NO_SPEC = 'brak szczegółospisu';  // folder „3.…” jest, ale żaden plik nie ma nagłówka szczegółospisu

/** Tekst do porównań: małe litery, bez polskich znaków. */
export const plainTxt = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'l').toLowerCase();
/**
 * Rozpoznanie szczegółospisu po NAGŁÓWKU dokumentu (wzór ZKS: Nazwa obiektu, Data, Zamawiający, Nr zlecenia, Lp., Nr rysunku, Nr poz., Masa netto…).
 * Tytuł „Szczegółospis” bywa zastąpiony numerem dokumentu (np. 944/SS/26, 26/SS/944), rewizja bywa w innym polu, kolumny bywają dopisane –
 * więc liczy się udział etykiet wzoru znalezionych w pierwszych wierszach arkusza (w dowolnych komórkach). Od 80% – szczegółospis.
 */
export const HEADER_LABELS = ['Nazwa obiektu', 'Data', 'Zamawiający', 'Nazwisko', 'Nr zlecenia', 'Odbiór', 'Rys. zestawieniowy', 'Podpis', 'Rev',
  'Lp', 'Szt./zam.', 'Nr rysunku', 'Nr poz.', 'Nazwa przedmiotu, wymiary', 'Materiał wsadowy', 'Gatunek', 'Ilość', 'Jedn', 'Źródło',
  'Masa 1 szt', 'Masa netto', 'Masa brutto', 'Masa odpad', 'Atest', 'Rew', 'Uwagi', 'Komentarz'];
export const SPEC_MIN = 0.8;          // próg dopasowania nagłówka
export const HEADER_ROWS = 10;        // tyle pierwszych wierszy przeszukujemy
export const RULE = 3;                // wersja reguły rozpoznawania – zmiana wymusza ponowne przeczytanie plików przy aktualizacji bazy
const key = (s) => plainTxt(s).replace(/[^a-z0-9]/g, '');
const LABEL_KEYS = HEADER_LABELS.map(key);
/** Dopasowanie nagłówka arkusza do wzoru: { score 0–1, found, of, title (jest „Szczegółospis”), doc (numer dokumentu z „SS”) }. */
export function headerScore(aoa) {
  const cells = [], raw = [], top = [];   // top – wiersze 1–3 (pole tytułu dokumentu)
  (aoa || []).slice(0, HEADER_ROWS).forEach((row, i) => { for (const v of row || []) { const t = String(v ?? '').trim(); if (t) { raw.push(t); cells.push(key(t)); if (i < 3) top.push(key(t)); } } });
  let found = 0;
  for (const k of LABEL_KEYS) if (cells.some((c) => c.includes(k))) found++;
  const title = top.some((c) => c.includes('szczegolospis'));
  const doc = raw.find((t) => /(^|[^a-z])ss([^a-z]|$)/i.test(t) && /\d/.test(t) && t.length <= 40) || '';
  return { score: found / LABEL_KEYS.length, found, of: LABEL_KEYS.length, title, doc };
}
/**
 * Dlaczego arkusz jest szczegółospisem: 'tytuł' – napis „Szczegółospis” w wierszach 1–3 (wystarczy sam);
 * gdy napisu nie ma – po układzie: 'układ' (nagłówek zgodny ze wzorem w co najmniej 80%) albo 'nr SS + układ' (numer dokumentu z „SS” i co najmniej 50% wzoru).
 * '' – to nie jest szczegółospis.
 */
export function specReason(h) {
  if (h.title) return 'tytuł';
  if (h.score >= SPEC_MIN) return 'układ';
  if (h.doc && h.score >= 0.5) return 'nr SS + układ';
  return '';
}
export const isSpecSheet = (aoa) => !!specReason(headerScore(aoa));
/** Folder szczegółospisu w zleceniu: „3.…”, „03. …” (nie „30…”) albo z „Szczegółospis” w nazwie (inny numer). */
export const isSpecDir = (n) => /^0*3(?!\d)/.test(String(n).trim()) || plainTxt(n).includes('szczegolospis');   // „3.…” albo „4. Szczegółospis”

/** Arkusz bez pustych końcówek: komórki jako tekst, puste wiersze w środku → [] (numery wierszy bez zmian). */
export function trimAoa(aoa) {
  const out = (aoa || []).map((row) => {
    const r = (row || []).map((v) => (v == null ? '' : String(v)));
    let n = r.length; while (n && r[n - 1].trim() === '') n--;
    return r.slice(0, n);
  });
  let m = out.length; while (m && !out[m - 1].length) m--;
  return out.slice(0, m);
}

/** Szczegółospisowe arkusze pliku: { sheets:[{ name, aoa, doc }], score – najlepsze dopasowanie nagłówka (do listy odrzuconych) }. */
export function specSheets(sheets) {
  let best = 0; const out = [];
  for (const s of sheets || []) {
    const h = headerScore(s.aoa); best = Math.max(best, h.score);
    const why = specReason(h);
    if (why) out.push({ name: s.name, aoa: trimAoa(s.aoa), why, ...(h.doc ? { doc: h.doc } : {}) });
  }
  return { sheets: out, score: Math.round(best * 100) / 100 };
}

/** Indeks plików poprzedniej bazy po ścieżce: rel → wpis. */
export function prevIndex(db) {
  const m = new Map();
  for (const o of (db && db.orders) || []) for (const f of o.files || []) m.set(f.rel, f);
  return m;
}
/** Plik bez zmian od ostatniej aktualizacji (ta sama wielkość i data) – bierzemy wpis z bazy. */
export const sameFile = (prev, f) => !!(prev && prev.size === f.size && prev.mtime === f.mtime && prev.rule === RULE);   // nowa reguła rozpoznawania – czytamy od nowa

/** Status zlecenia po przeczytaniu plików. */
export function orderStatus(specDirs, files) {
  if (!specDirs || !specDirs.length) return NO_DATA;
  return files.some((f) => f.sheets && f.sheets.length) ? 'ok' : NO_SPEC;
}

/** Nowa baza: przeczytane lata [scanned] zastępują swoje wpisy, pozostałe lata zostają z poprzedniej bazy. */
export function mergeDb(prev, scannedYears, orders, meta = {}) {
  const ys = new Set(scannedYears.map(String));
  const keep = ((prev && prev.orders) || []).filter((o) => !ys.has(String(o.year)));
  const all = [...keep, ...orders].sort((a, b) => String(a.year).localeCompare(String(b.year), 'pl', { numeric: true }) || String(a.order).localeCompare(String(b.order), 'pl', { numeric: true }));
  const years = { ...((prev && prev.years) || {}) };
  for (const y of ys) years[y] = { updated: meta.updated || Date.now() };
  return { kind: DB_KIND, ver: 1, updated: meta.updated || Date.now(), by: meta.by || '', root: meta.root || (prev && prev.root) || '', years, orders: all };
}

/** Odczyt tekstu bazy (JSON); null – to nie jest baza szczegółospisów. */
export function parseDb(text) {
  try { const o = JSON.parse(text); return o && o.kind === DB_KIND && Array.isArray(o.orders) ? o : null; } catch { return null; }
}

/** Podsumowanie bazy (dla wszystkich lat albo wybranych). */
export function dbStats(db, years) {
  const ys = years && years.length ? new Set(years.map(String)) : null;
  const s = { orders: 0, ok: 0, noData: 0, noSpec: 0, files: 0, sheets: 0, rows: 0, noDataList: [], noSpecList: [], rejected: [], why: {} };
  for (const o of (db && db.orders) || []) {
    if (ys && !ys.has(String(o.year))) continue;
    s.orders++;
    if (o.status === NO_DATA) { s.noData++; s.noDataList.push(o.year + '/' + o.order); }
    else if (o.status === NO_SPEC) { s.noSpec++; s.noSpecList.push(o.year + '/' + o.order); }
    else s.ok++;
    for (const f of o.files || []) {
      if (f.sheets && f.sheets.length) { s.files++; s.sheets += f.sheets.length; for (const sh of f.sheets) { s.rows += sh.aoa.length; s.why[sh.why || 'tytuł'] = (s.why[sh.why || 'tytuł'] || 0) + 1; } }
      else s.rejected.push({ rel: f.rel, order: o.year + '/' + o.order, score: f.score ?? null });
    }
  }
  s.rejected.sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel, 'pl', { numeric: true }));
  return s;
}

/** Pliki bazy do przeszukania (wybrane lata; puste – wszystkie): [{ path, name, zlec, year, sheets }] i zlecenia bez danych. */
export function searchList(db, years) {
  const ys = years && years.length ? new Set(years.map(String)) : null;
  const list = [], miss = [];
  let orders = 0;
  for (const o of (db && db.orders) || []) {
    if (ys && !ys.has(String(o.year))) continue;
    orders++;
    if (o.status === NO_DATA) miss.push(o.order);
    for (const f of o.files || []) if (f.sheets && f.sheets.length) list.push({ path: f.rel, name: f.name, zlec: o.order, year: o.year, sheets: f.sheets });
  }
  return { list, miss, orders };
}

/** Wiek bazy w dniach (zaokrąglony w dół); null – bazy jeszcze nie ma. */
export const ageDays = (mtime, now = Date.now()) => (mtime ? Math.max(0, Math.floor((now - mtime) / DAY)) : null);
/**
 * Czy przypomnieć o aktualizacji: baza starsza niż 7 dni (albo jeszcze nie zrobiona), a od ostatniego przypomnienia minęła co najmniej godzina.
 */
export function remindDue({ configured, mtime, now = Date.now(), lastNag = 0 }) {
  if (!configured) return false;
  if (mtime && now - mtime < REMIND_AFTER) return false;
  return !lastNag || now - lastNag >= HOUR;
}
