// Kierownik – wspólne elementy importu i eksportu tabel: źródło danych (pliki .xlsx / .csv / .tsv albo tekst wklejony z Excela / Arkuszy Google)
// i zapis tabeli do .xlsx. Rozpoznawanie danych: logic/kierIO.js.
import { h, clear, toast } from '../ui.js';
import { readXlsx } from '../logic/xlsxRead.js';
import { buildXlsx } from '../logic/xlsx.js';
import { parseDelimited, sheetFromAoa } from '../logic/kierIO.js';

/** Plik → arkusze (jak z readXlsx). .xlsx – wszystkie arkusze; CSV / TSV / TXT – jeden arkusz. */
export async function sheetsFromFile(f) {
  if (/\.xlsx$/i.test(f.name)) return readXlsx(await f.arrayBuffer());
  return [sheetFromAoa(parseDelimited(await f.text()), f.name.replace(/\.[^.]+$/, ''))];
}

/**
 * Źródło danych importu: wybór plików albo pole do wklejenia (Ctrl+V z Excela / Arkuszy Google). [onSheets](arkusze, opis) – po wczytaniu.
 * Zwraca element do wstawienia w okno.
 */
export function importSource(onSheets, { accept = '.xlsx,.csv,.tsv,.txt', multiple = false } = {}) {
  const info = h('span', { class: 'muted', style: { fontSize: '12px' } });
  const file = h('input', { type: 'file', accept, multiple, onchange: async () => {
    const files = [...file.files]; if (!files.length) return;
    info.textContent = 'Czytam pliki…';
    try { const all = []; for (const f of files) all.push(...(await sheetsFromFile(f)).map((s) => ({ ...s, file: f.name }))); info.textContent = ''; onSheets(all, files.map((f) => f.name).join(', ')); }
    catch (e) { info.textContent = ''; toast('Nie udało się odczytać pliku: ' + (e.message || e), true); }
  } });
  const ta = h('textarea', { rows: 6, placeholder: 'Albo wklej tutaj zakres skopiowany z Excela / Arkuszy Google (Ctrl+V) – najlepiej z wierszem nagłówków', style: { width: '100%', fontFamily: 'monospace', fontSize: '12px', boxSizing: 'border-box' } });
  const useText = () => { const aoa = parseDelimited(ta.value); if (!aoa.length) return toast('Wklej dane do pola.', true); onSheets([sheetFromAoa(aoa, 'Wklejone')], `wklejone (${aoa.length} wierszy)`); };
  ta.addEventListener('paste', () => setTimeout(useText, 0));
  return h('div', {},
    h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', flexWrap: 'wrap' } }, h('b', {}, 'Plik:'), file, info),
    h('div', { style: { margin: '6px 0 2px' } }, ta),
    h('button', { class: 'btn small', onclick: useText }, 'Wczytaj wklejone'));
}

/** Pobranie pliku z bajtów. */
export function downloadBytes(name, bytes, type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type })); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

/** Tabela → plik .xlsx: [head] – nagłówki, [rows] – wiersze (tekst / liczba). Nagłówek pogrubiony, zamrożony. */
export function exportXlsx(name, sheetName, head, rows) {
  const bold = { bold: true, bg: '#e8eef7', border: true };
  const bytes = buildXlsx({ name: sheetName, rows: [head.map((v) => ({ v, style: bold })), ...rows], freeze: { row: 1, col: 0 }, colWidths: head.map((t) => Math.max(10, Math.min(40, String(t).length + 6))) });
  downloadBytes(name, bytes);
}

/** Pole podglądu importu: czyści i wstawia elementy. */
export const fill = (box, ...kids) => { clear(box).append(...kids.filter(Boolean)); };
