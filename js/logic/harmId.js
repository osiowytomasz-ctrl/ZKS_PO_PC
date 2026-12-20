// Numer operacji w Harmonogramie: RR/KKK.NLaa – komis (RR/KKK, np. 25/803), kropka, numer operacji (liczba) i litery:
//   25/803.1   operacja,   25/803.2a   suboperacja,   25/803.2ba   subsuboperacja (dwie litery to najwyżej).
// Komis jest częścią numeru (nie ma osobnej kolumny ani pola w bazie): paski podsumowania komisów powstają z numerów.
// Zależności (Z1–Z4) zawierają pełne numery, np. 25/803.1 albo 26/903.1.
export const KOMIS_RE = /^\d{1,4}\/\d{1,6}$/;
export const ID_RE = /^(\d{1,4}\/\d{1,6})\.(\d{1,15})(\p{L}{0,2})$/u;
/** Komis zastępczy dla operacji bez komisu (migracja ze starego formatu). */
export const NO_KOMIS = '00/000';

/** Rozbiór numeru: { komis, num, letters, rest } (rest = część po kropce, np. „2ba”) albo null, gdy to nie nowy numer. */
export function parseId(id) {
  const m = ID_RE.exec(String(id ?? '').trim());
  return m ? { komis: m[1], num: m[2], letters: m[3], rest: m[2] + m[3] } : null;
}
export const isNewId = (id) => ID_RE.test(String(id ?? '').trim());
/** Komis z numeru („25/803.2a” → „25/803”); pusty tekst dla numeru w starym formacie. */
export const komisOfId = (id) => { const p = parseId(id); return p ? p.komis : ''; };
/** Część po kropce („25/803.2ba” → „2ba”); dla starego numeru – cały numer. */
export const restOfId = (id) => { const p = parseId(id); return p ? p.rest : String(id ?? ''); };
/** Same litery po numerze („25/803.2ba” → „ba”). */
export const lettersOfId = (id) => { const p = parseId(id); return p ? p.letters : ''; };
export const makeId = (komis, rest) => `${String(komis).trim()}.${String(rest).trim()}`;

/**
 * Klucze w dokumentach Firestore nie mogą zawierać „.” ani „/” (ścieżki pól `ops.<klucz>`), więc w bazie numer jest zapisany jako
 * `RR-KKK_NLaa` („25/803.2ba” → „25-803_2ba”). Numery w starym formacie (i inne teksty) przechodzą bez zmian.
 */
export const encodeKey = (id) => { const p = parseId(id); return p ? `${p.komis.replace('/', '-')}_${p.rest}` : String(id); };
const KEY_RE = /^(\d{1,4})-(\d{1,6})_(\d{1,15}\p{L}{0,2})$/u;
export const decodeKey = (key) => { const m = KEY_RE.exec(String(key)); return m ? `${m[1]}/${m[2]}.${m[3]}` : String(key); };
/** Obiekt operacji z kluczami w postaci bazy ↔ programu. */
export const decodeOps = (ops) => Object.fromEntries(Object.entries(ops || {}).map(([k, v]) => [decodeKey(k), v]));
export const encodeOps = (ops) => Object.fromEntries(Object.entries(ops || {}).map(([k, v]) => [encodeKey(k), v]));

/** Komis w postaci znormalizowanej (spacje, „25 / 803” → „25/803”) albo null, gdy nie ma formy RR/KKK. */
export function normalizeKomis(text) {
  const t = String(text ?? '').replace(/\s+/g, '').replace(/\\/g, '/');
  return KOMIS_RE.test(t) ? t : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Filtrowanie i sortowanie kolumny lp. – trzy sposoby (filtry kolejnych sposobów się sumują):
//   cell  – jak w komórkach (pełny numer),   komis – po komisach (RR/KKK),   rest – po numerach po kropce (np. 2ba).
// ---------------------------------------------------------------------------------------------------------------------
export const LP_MODES = [['cell', 'Jak w komórkach'], ['komis', 'Po komisach'], ['rest', 'Po numerach po kropce']];
/** Wartość numeru dla sposobu [mode]. */
export function lpValue(id, mode) {
  const t = String(id ?? '').trim();
  if (mode === 'komis') return komisOfId(t);
  if (mode === 'rest') return restOfId(t) === t && !parseId(t) ? '' : restOfId(t);
  return t;
}
