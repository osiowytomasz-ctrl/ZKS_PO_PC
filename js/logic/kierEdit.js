// Kierownik > Dane: edycja wierszy archiwum raportów (kier_hist) jak w arkuszu – zamiana tekstu komórki na pole wiersza i podmiana wiersza w dokumencie miesiąca.
import { encodeRow, decodeRow, SHIFTS } from './kierownik.js';

/** Kolumny edytowalne: klucz kolumny tabeli → pole wiersza bazy. */
export const EDIT_FIELDS = { date: 'date', shift: 'shift', poz: 'poz', name: 'name', kwew: 'kwew', op: 'op', komis: 'komis', h: 'h', nh: 'nh', lp: 'lp' };

const numIn = (t) => { const s = String(t ?? '').trim().replace(/\s/g, '').replace(',', '.'); if (s === '') return 0; const n = Number(s); return Number.isFinite(n) ? n : NaN; };
function dateIn(t) {
  const s = String(t ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/), y, mo, d;
  if (m) [, y, mo, d] = m; else if ((m = s.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/))) [, d, mo, y] = m; else return null;
  const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const dt = new Date(iso + 'T00:00:00Z');
  return Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== iso ? null : iso;
}

/** Nowy wiersz po zmianie komórki [key] na [text]; błąd → wyjątek z opisem po polsku. */
export function applyCell(row, key, text) {
  const f = EDIT_FIELDS[key];
  if (!f) throw new Error('Ta kolumna jest wyliczana – zmień dane źródłowe (Pracownik, K_Wew, Operacja, Komis).');
  const t = String(text ?? '').replace(/[\t\r\n]+/g, ' ').trim(), next = { ...row };
  if (f === 'date') { const iso = dateIn(t); if (!iso) throw new Error('Data: wpisz dd.mm.rrrr albo rrrr-mm-dd.'); next.date = iso; }
  else if (f === 'shift') { const s = t.toUpperCase(); if (!SHIFTS.includes(s)) throw new Error('Zmiana: I, II albo III.'); next.shift = s; }
  else if (f === 'poz') { const n = numIn(t); if (!Number.isInteger(n) || n < 1) throw new Error('Poz: liczba całkowita od 1.'); next.poz = n; }
  else if (f === 'h' || f === 'nh') { const n = numIn(t); if (!Number.isFinite(n) || n < 0 || n > 24) throw new Error((f === 'h' ? 'h' : 'Nh') + ': liczba od 0 do 24.'); next[f] = n; }
  else if (f === 'name' && !t) throw new Error('Pracownik nie może być pusty.');
  else next[f] = t;
  return next;
}

/**
 * Podmiana wierszy w liniach miesięcy: [months] – { 'RRRR-MM': [linia…] } (stan z bazy), [changes] – [{ orig, next }] (orig – wiersz jak w bazie).
 * Zwraca { months (nowe listy wierszy-obiektów dla zmienionych miesięcy), missing: [orig…] } – missing: wiersza nie ma już w bazie (zmieniony przez kogoś innego).
 */
export function swapRows(months, changes) {
  const rows = {}; for (const [ym, lines] of Object.entries(months)) rows[ym] = lines.map((s) => decodeRow(s, ym));
  const missing = [], touched = new Set();
  for (const { orig, next } of changes) {
    const ym = orig.date.slice(0, 7), list = rows[ym] || [], key = encodeRow(orig);
    const i = list.findIndex((r) => encodeRow(r) === key);
    if (i < 0) { missing.push(orig); continue; }
    list.splice(i, 1); touched.add(ym);
    const ym2 = next.date.slice(0, 7); (rows[ym2] ||= []).push({ ...next }); touched.add(ym2);
  }
  return { months: Object.fromEntries([...touched].map((ym) => [ym, rows[ym] || []])), missing };
}
