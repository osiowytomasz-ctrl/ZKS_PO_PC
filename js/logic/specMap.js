// Szczegółospisy → Lista detali: które informacje z wiersza szczegółospisu trafiają do pól nowej pozycji (zapis do bazy)
// oraz ustawienia narzędzia (zapamiętywane lokalnie, GOD może je ustawić dla wszystkich – mp_meta/spec).

/** Pola pozycji (jak w tabeli „Dodaj detale”). */
export const SPEC_FIELDS = ['komis', 'rysunek', 'pozycja', 'komplet', 'ilosc', 'nazwa', 'uwagi'];

/** Źródła specjalne (poza literą kolumny arkusza). */
export const SPECIAL_SOURCES = [['@komis', 'Komis ze zlecenia (np. E7_26_456 → 26/456)'], ['#zst/zam', 'Kolumna „zst/zam” (wg nagłówka)'], ['@zlec', 'Zlecenie (folder, cała nazwa)'], ['@parent', 'Zespół nadrzędny'], ['@sheet', 'Arkusz'], ['@row', 'Wiersz'], ['@file', 'Plik']];

/** Domyślne przypisanie: komis ← rok/nr ze zlecenia, nr rysunku ← C, nr poz. ← D (Nr poz.), ilość ← kolumna „zst/zam”, nazwa ← E; reszta pusta (do wpisania). */
export const DEFAULT_MAP = { komis: '@komis', rysunek: 'C', pozycja: 'D', komplet: '', ilosc: '#zst/zam', nazwa: 'E', uwagi: '', _v: 3 };

/** Komis z nazwy zlecenia: rok (2 cyfry) i numer (3 cyfry) – „E7_26_456” → „26/456”; inny zapis – bez zmian. */
export function komisFromZlec(z) {
  const t = String(z ?? '').trim();
  const m = /(?:^|\D)(\d{2})[_\-/. ](\d{3})(?!\d)/.exec(t);
  return m ? `${m[1]}/${m[2]}` : t;
}
const normHead = (t) => String(t ?? '').toLowerCase().replace(/\s+/g, '');

const LETTER = /^[A-Z]{1,3}$/;
/** Numer kolumny z litery (A = 0, Z = 25, AA = 26); zła litera – -1. */
export function colIndex(letter) {
  const s = String(letter || '').trim().toUpperCase();
  if (!LETTER.test(s)) return -1;
  let n = 0; for (const ch of s) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Poprawne przypisanie: tylko znane pola, wartość to '' / źródło specjalne / litera kolumny; braki z DEFAULT_MAP. */
export function normMap(map) {
  const out = { ...DEFAULT_MAP };
  const ok = new Set(SPECIAL_SOURCES.map(([k]) => k));
  // starsze ustawienia (bez _v): komis brany z całej nazwy zlecenia i pusta ilość → teraz rok/nr komisu i kolumna „zst/zam”
  const old = map && !map._v ? { ...map, ...(map.komis === '@zlec' ? { komis: '@komis' } : {}), ...(!String(map.ilosc ?? '').trim() ? { ilosc: '#zst/zam' } : {}) } : map;
  // ustawienia sprzed _v 3: nr poz. brany z kolumny A (Lp. – numer kolejny wiersza) → teraz z kolumny D (Nr poz.)
  const fixed = old && (old._v || 0) < 3 && String(old.pozycja ?? '').trim().toUpperCase() === 'A' ? { ...old, pozycja: 'D' } : old;
  for (const f of SPEC_FIELDS) {
    if (!fixed || !(f in fixed)) continue;
    const v = String(fixed[f] ?? '').trim();
    const up = v.toUpperCase();
    out[f] = v === '' ? '' : ok.has(v) || /^#.+/.test(v) ? v : LETTER.test(up) ? up : out[f];
  }
  out._v = 3;
  return out;
}

/** Numer kolumny o nagłówku [name] (bez spacji i wielkości liter; najpierw równy, potem zawierający) albo -1. headers: { numer: tekst } albo tablica. */
export function headerIndex(headers, name) {
  const want = normHead(name), list = Object.entries(headers || {}).filter(([, t]) => String(t ?? '').trim());
  const hit = list.find(([, t]) => normHead(t) === want) || list.find(([, t]) => normHead(t).includes(want));
  return hit ? Number(hit[0]) : -1;
}

/** Wartość jednego źródła dla wiersza wyniku { zlec, sheet, r, path, parent, cells, headers }. */
export function sourceValue(row, src) {
  if (!src) return '';
  const pick = { '@zlec': row.zlec, '@komis': komisFromZlec(row.zlec), '@parent': row.parent, '@sheet': row.sheet, '@row': row.r, '@file': row.path }[src];
  const ci = String(src).startsWith('#') ? headerIndex(row.headers, src.slice(1)) : colIndex(src);
  const v = pick !== undefined ? pick : ci >= 0 ? (row.cells || [])[ci] : '';
  return String(v ?? '').replace(/\s+/g, ' ').trim();
}

/** Domyślna pozycja z wiersza szczegółospisu (strzałka ←). */
export function mapSpecRow(row, map) {
  const m = normMap(map);
  return Object.fromEntries(SPEC_FIELDS.map((f) => [f, sourceValue(row, m[f])]));
}

/** Klucz wiersza szczegółospisu: plik, arkusz, wiersz (powiązanie z pozycją po lewej). */
export const specKey = (row) => `${row.path}|${row.sheet}|${row.r}`;

/** Ustawienia narzędzia – tylko znane klucze (zapis lokalny i wspólny GOD). */
export const CFG_KEYS = ['crits', 'logic', 'ci', 'pref', 'fname', 'sub', 'every', 'hdr', 'from', 'colmode', 'range', 'parent', 'hide', 'map'];
export function cleanCfg(cfg) {
  const out = {};
  if (!cfg || typeof cfg !== 'object') return out;
  for (const k of CFG_KEYS) if (cfg[k] !== undefined) out[k] = cfg[k];
  if (out.crits !== undefined) out.crits = Array.isArray(out.crits) ? out.crits.filter((c) => c && typeof c === 'object').map((c) => ({ col: String(c.col ?? ''), op: String(c.op ?? 'contains'), val: String(c.val ?? '') })) : undefined;
  if (out.hide !== undefined) out.hide = Array.isArray(out.hide) ? out.hide.map(String) : [];
  if (out.map !== undefined) out.map = normMap(out.map);
  for (const k of ['ci', 'sub', 'parent']) if (out[k] !== undefined) out[k] = !!out[k];
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

/** Czy przyjąć ustawienia wspólne: nowsze niż ostatnio przyjęte na tym komputerze. */
export const takeShared = (shared, seenAt) => !!(shared && shared.cfg && Number(shared.at) > (Number(seenAt) || 0));

/** Stały klucz wiersza szczegółospisu do zapisanych dopasowań (niezależny od folderu wybranego na danym komputerze i od przypisania pól):
 *  komis ze zlecenia, nazwa pliku, arkusz, Lp. (A) i nr rysunku (C). */
export function linkKeyOf(row) {
  const n = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const file = String(row.path || '').split(/[\\/]/).pop();
  return [komisFromZlec(row.zlec), file, row.sheet, (row.cells || [])[0], (row.cells || [])[2]].map(n).join('|');
}

/**
 * Plik „Zapisz wyniki .xlsx” (arkusz Wyniki: Zlecenie, Plik, Arkusz, Wiersz, [Zespół nadrzędny], „C – Nr rysunku”, …) → wiersze do odtworzenia.
 * [aoa] – wiersze arkusza (sheet_to_json header:1). Zwraca null, gdy to nie jest plik wyników;
 * inaczej { rows: [{ zlec, path, sheet, r, parent, cells }], cols: [indeksy kolumn], headers: { indeks: nazwa }, parent: bool }.
 */
export function resultsFromAoa(aoa = []) {
  // wiersz nagłówka: jeden z pierwszych 5 (np. gdy w Excelu dopisano tytuł), wielkość liter i spacje bez znaczenia
  const low = (v) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  const hr = aoa.slice(0, 5).findIndex((r) => r && low(r[0]) === 'zlecenie' && low(r[1]) === 'plik' && low(r[2]) === 'arkusz' && low(r[3]) === 'wiersz');
  if (hr < 0) return null;
  const head = aoa[hr].map((v) => String(v ?? '').trim());
  const parent = low(head[4]) === 'zespół nadrzędny', from = parent ? 5 : 4;
  const cols = [], headers = {}, at = [];
  for (let j = from; j < head.length; j++) {
    const m = head[j].match(/^([A-Z]{1,3})(?:\s+[–-]\s+(.*))?$/); if (!m) continue;
    let i = 0; for (const ch of m[1]) i = i * 26 + ch.charCodeAt(0) - 64; i -= 1;
    cols.push(i); at.push([j, i]); if (m[2]) headers[i] = m[2].trim();
  }
  if (!cols.length) return null;
  const rows = [];
  for (const row of aoa.slice(hr + 1)) {
    if (!row || !row.some((v) => String(v ?? '').trim() !== '')) continue;
    const cells = []; for (const [j, i] of at) cells[i] = row[j] ?? '';
    for (let i = 0; i < cells.length; i++) if (cells[i] === undefined) cells[i] = '';
    rows.push({ zlec: String(row[0] ?? '').trim(), path: String(row[1] ?? '').trim(), sheet: String(row[2] ?? '').trim(), r: parseInt(row[3], 10) || 0, parent: parent ? String(row[4] ?? '').trim() : '', cells });
  }
  return { rows, cols: cols.sort((a, b) => a - b), headers, parent };
}

/**
 * Przeglądarka komisów: nazwy folderów zleceń (np. „C1_26_833”, „K2_26_844”) → { name, komis: '26/833', y: 26, n: 833 },
 * po kolei wg roku i numeru (litery z przodu bez znaczenia); nazwy bez roku i numeru – na końcu, alfabetycznie.
 */
export function komisList(names = []) {
  const out = names.map((name) => {
    const m = /(?:^|\D)(\d{2})[_\-/. ](\d{3})(?!\d)/.exec(String(name ?? ''));
    return m ? { name, komis: `${m[1]}/${m[2]}`, y: +m[1], n: +m[2] } : { name, komis: String(name ?? ''), y: null, n: null };
  });
  return out.sort((a, b) => (a.y === null) - (b.y === null) || (a.y ?? 0) - (b.y ?? 0) || (a.n ?? 0) - (b.n ?? 0) ||
    String(a.name).localeCompare(String(b.name), 'pl', { numeric: true }));
}

/** Porównanie nazw zleceń jak w przeglądarce komisów: rok, potem numer (litery z przodu bez znaczenia); bez roku i numeru – na końcu. */
export function komisCmp(a, b) {
  const k = (z) => { const m = /(?:^|\D)(\d{2})[_\-/. ](\d{3})(?!\d)/.exec(String(z ?? '')); return m ? [+m[1], +m[2]] : null; };
  const x = k(a), y = k(b);
  if (!x || !y) return (!x) - (!y) || String(a ?? '').localeCompare(String(b ?? ''), 'pl', { numeric: true });
  return x[0] - y[0] || x[1] - y[1] || String(a).localeCompare(String(b), 'pl', { numeric: true });
}
