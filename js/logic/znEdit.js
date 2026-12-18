// Karta ZN jak arkusz (Narzędziownia → Zniszczone → 📝 Karta ZN): edycja komórek wpisów w bazie (zn_entries), wklejanie wielu komórek, nowe wiersze.
// Czyste funkcje – testy: test/zn-edit.test.js. Kolumny wpisywane: numer, procent, kto / gdzie, data, opis zniszczeń, przyczyna; pozostałe (ƒ) liczone z PSWT.
const p2 = (n) => String(n).padStart(2, '0');

/** Kolumny wpisywane (klucz → nazwa) w kolejności karty ZN. */
export const EDIT_KEYS = ['code', 'pct', 'who', 'date', 'damage', 'cause'];

/** Procent z tekstu („30”, „30%”, „30,5 %”, „0,3” zostaje 0,3) → liczba 0–100 albo null (puste) albo { error }. */
export function parsePct(text) {
  const s = String(text ?? '').replace('%', '').replace(',', '.').trim();
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > 100) return { error: `„${text}” – procent musi być liczbą 0–100.` };
  return Math.round(n * 10) / 10;
}

/** Data z tekstu: „rrrr-mm-dd”, „dd.mm.rrrr”, „dd.mm.rr”, „dd/mm/rrrr”, z godziną „gg:mm” lub bez → „rrrr-mm-dd[Tgg:mm]”; puste → ''; zła → { error }. */
export function parseDate(text) {
  const s = String(text ?? '').trim();
  if (!s) return '';
  let y, m, d, t = '';
  let x = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2}))?$/.exec(s);
  if (x) { [y, m, d] = [+x[1], +x[2], +x[3]]; if (x[4]) t = `T${p2(x[4])}:${x[5]}`; }
  else if ((x = /^(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/.exec(s))) { [d, m, y] = [+x[1], +x[2], +x[3]]; if (y < 100) y += 2000; if (x[4]) t = `T${p2(x[4])}:${x[5]}`; }
  else return { error: `„${s}” – podaj datę jako dd.mm.rrrr albo rrrr-mm-dd.` };
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return { error: `„${s}” – nie ma takiej daty.` };
  return `${y}-${p2(m)}-${p2(d)}${t}`;
}

/** Data wpisu do komórki: „dd.mm.rrrr[ gg:mm]” (albo tekst z arkusza, gdy daty nie dało się odczytać). */
export function dateCell(e) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/.exec((e && e.date) || '');
  return m ? `${m[3]}.${m[2]}.${m[1]}${m[4] ? ' ' + m[4] : ''}` : String((e && e.dateText) || '');
}
/** Procent do komórki: „30%”. */
export const pctCell = (e) => (e && e.pct != null && e.pct !== '' ? `${Math.round(e.pct * 10) / 10}%` : '');

/** Tekst komórki kolumny wpisywanej. */
export function cellText(e, key) {
  if (key === 'pct') return pctCell(e);
  if (key === 'date') return dateCell(e);
  if (key === 'code') return String((e && e.code) ?? '').toUpperCase();
  return String((e && e[key]) ?? '');
}

/**
 * Zmiana jednej komórki: wpis [e] (nie jest zmieniany) → { entry } (nowy obiekt) albo { error }.
 * Numer narzędzia w zapisanym wpisie nie może być pusty (w szkicu – może, wtedy szkic czeka). Pusty procent = brak procentu.
 */
export function applyCell(e, key, text, { draft = false } = {}) {
  const next = { ...e };
  if (key === 'code') {
    const v = String(text ?? '').trim();
    if (!v && !draft) return { error: 'Numer narzędzia nie może być pusty (usuń cały wiersz przyciskiem 🗑).' };
    next.code = v;
  } else if (key === 'pct') {
    const v = parsePct(text); if (v && v.error) return v; next.pct = v;
  } else if (key === 'date') {
    const v = parseDate(text); if (v && v.error) return v; next.date = v; delete next.dateText;
  } else if (key === 'who' || key === 'damage' || key === 'cause') {
    next[key] = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  } else return { error: 'Ta kolumna jest liczona z PSWT – zmień numer narzędzia.' };
  return { entry: next };
}

/** Pola wpisu do zapisu w bazie (bez pól technicznych widoku). */
export function entryFields(e) {
  const out = { lp: e.lp, code: String(e.code || '').trim(), pct: e.pct == null || e.pct === '' ? null : e.pct, who: e.who || '', date: e.date || '', damage: e.damage || '', cause: e.cause || '' };
  if (e.dateText && !e.date) out.dateText = e.dateText;
  if (e.ov && Object.keys(e.ov).length) out.ov = e.ov;
  return out;
}
/** Czy wpis różni się od zapisanego w bazie (porównanie pól wpisywanych). */
export const changed = (a, b) => JSON.stringify(entryFields(a)) !== JSON.stringify(entryFields(b));

/** Szkic nowego wiersza (jeszcze bez numeru lp). */
export const newDraft = (n) => ({ draft: n, lp: null, code: '', pct: null, who: '', date: '', damage: '', cause: '' });
/** Szkic gotowy do zapisu: ma numer narzędzia (data pusta → dziś, jak w formularzu oględzin). */
export const draftReady = (d) => !!String(d.code || '').trim();
