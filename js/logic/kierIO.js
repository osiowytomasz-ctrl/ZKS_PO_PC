// Kierownik – import i eksport tabel (Słownik zleceń, Dane): tekst wklejony z Excela / Arkuszy Google (TSV), pliki CSV (; , albo tabulator) i .xlsx.
// Czyste funkcje – testy: test/kier-io.test.js.
import { parseKierWorkbook, parseZrSheet, komisKey } from './kierownik.js';

/** Tekst CSV / TSV → tablica wierszy. Separator: tabulator, średnik albo przecinek (wg pierwszej linii); cudzysłowy jak w Excelu. */
export function parseDelimited(text) {
  const s = String(text ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const first = s.split('\n', 1)[0];
  const sep = first.includes('\t') ? '\t' : (first.split(';').length >= first.split(',').length ? ';' : ',');
  const out = []; let row = [], cell = '', q = false, start = true;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"' && start) { q = true; start = false; continue; }
    if (ch === sep) { row.push(cell); cell = ''; start = true; continue; }
    if (ch === '\n') { row.push(cell); out.push(row); row = []; cell = ''; start = true; continue; }
    cell += ch; start = false;
  }
  if (cell !== '' || row.length) { row.push(cell); out.push(row); }
  return out.filter((r) => r.some((c) => String(c).trim() !== ''));
}

const colRef = (n, row) => { let s = ''; for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s; return s + row; };
/** Tablica wierszy → arkusz w postaci jak z readXlsx ({ name, cells: Map('A1' → {v}), maxRow, maxCol }). */
export function sheetFromAoa(aoa, name = 'Arkusz1') {
  const cells = new Map(); let maxCol = 0;
  (aoa || []).forEach((row, r) => row.forEach((v, c) => { if (v !== '' && v != null) cells.set(colRef(c + 1, r + 1), { v }); maxCol = Math.max(maxCol, c + 1); }));
  return { name, cells, maxRow: (aoa || []).length, maxCol };
}
/** Arkusz z readXlsx → tablica wierszy (wartości jak w komórkach). */
export function aoaFromSheet(ws) {
  const out = [];
  for (let r = 1; r <= ws.maxRow; r++) { const row = []; for (let c = 1; c <= ws.maxCol; c++) { const x = ws.cells.get(colRef(c, r)); row.push(x ? x.v : ''); } out.push(row); }
  return out;
}

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9+]/g, '');
/** Tekst jest liczbą (spacje tysięcy i przecinek dziesiętny dozwolone). */
export const isNumText = (v) => { const t = String(v ?? '').replace(/\s|\u00a0/g, '').replace(',', '.'); return t !== '' && Number.isFinite(Number(t)); };
/** Liczba z komórki (tekst „20 000”, „7,5”); pusta / nie-liczba – 0. */
export const numOf = (v) => { if (typeof v === 'number') return v; const t = String(v ?? '').replace(/\s| /g, '').replace(',', '.'); return t !== '' && Number.isFinite(Number(t)) ? Number(t) : 0; };
const strOf = (v) => String(v ?? '').trim();

/** Kolumny słownika zleceń (kolejność tabeli i eksportu). */
export const INF_COLS = [
  { key: 'komis', title: 'Komis', names: ['komis', 'zlecenie', 'nrzlecenia'] },
  { key: 'status', title: 'Status', names: ['status'] },
  { key: 'client', title: 'Klient', names: ['klient'] },
  { key: 'desc', title: 'Opis', names: ['opis'] },
  { key: 'budget', title: 'Budżet', num: true, names: ['budzet', 'budzetcalosc'] },
  { key: 'budgetPP', title: 'Budżet PP+PO', num: true, names: ['budzetpp+po', 'budzetpppo', 'budzetpp'] },
  { key: 'masa', title: 'Masa', num: true, names: ['masa'] },
];

/**
 * Tabela (wiersze) → zlecenia słownika. Nagłówki rozpoznawane po nazwach (Komis, Status, Klient, Opis, Budżet, Budżet PP+PO, Masa);
 * bez nagłówka – kolumny w kolejności tabeli. Zwraca { list, header, skipped }.
 */
export function infFromAoa(aoa) {
  const rows = (aoa || []).filter((r) => r && r.some((c) => strOf(c) !== ''));
  if (!rows.length) return { list: [], header: false, skipped: 0 };
  const head = rows[0].map(norm), idx = {};
  for (const c of INF_COLS) { const i = head.findIndex((x) => c.names.includes(x)); if (i >= 0) idx[c.key] = i; }
  const header = idx.komis !== undefined;
  if (!header) INF_COLS.forEach((c, i) => { idx[c.key] = i; });
  const list = []; let skipped = 0;
  for (const r of header ? rows.slice(1) : rows) {
    const g = (k) => (idx[k] === undefined ? '' : r[idx[k]]);
    const komis = strOf(g('komis'));
    if (!komis) { skipped++; continue; }
    const o = { komis };
    for (const c of INF_COLS.slice(1)) o[c.key] = c.num ? numOf(g(c.key)) : strOf(g(c.key));
    list.push(o);
  }
  return { list, header, skipped };
}

const sameInf = (a, b) => INF_COLS.every((c) => (c.num ? numOf(a[c.key]) === numOf(b[c.key]) : strOf(a[c.key]) === strOf(b[c.key])));
/**
 * Połączenie słownika [cur] z zaimportowanym [inc]. mode: 'merge' – nowe dopisane, istniejące (ten sam komis) zastąpione;
 * 'replace' – słownik = tylko import. Zwraca { list, added, changed, same, removed }.
 */
export function mergeInf(cur, inc, mode = 'merge') {
  const byKey = new Map((cur || []).map((o) => [komisKey(o.komis), o]));
  const incMap = new Map(); for (const o of inc || []) incMap.set(komisKey(o.komis), o);   // powtórzony komis w imporcie – liczy się ostatni
  let added = 0, changed = 0, same = 0;
  for (const [k, o] of incMap) { const old = byKey.get(k); if (!old) added++; else if (sameInf(old, o)) same++; else changed++; }
  if (mode === 'replace') return { list: [...incMap.values()], added, changed, same, removed: [...byKey.keys()].filter((k) => !incMap.has(k)).length };
  const list = (cur || []).map((o) => incMap.get(komisKey(o.komis)) || o);
  for (const [k, o] of incMap) if (!byKey.has(k)) list.push(o);
  return { list, added, changed, same, removed: 0 };
}

/** Kolumny historii (Dane) do eksportu i importu – nagłówki jak w arkuszu ZR. */
export const HIST_HEAD = ['lp.', 'Data', 'Zmiana', 'poz', 'Pracownik', 'K_Wew', 'Operacja', 'Komis', 'h', 'Nh'];
export const histRow = (r) => [r.lp || '', r.date, r.shift, r.poz, r.name, r.kwew || '', r.op || '', r.komis || '', r.h, r.nh || ''];

/**
 * Historia raportów z arkuszy (readXlsx albo sheetFromAoa): skoroszyt Raport_matka (ZR + Inf) albo zwykła tabela z nagłówkami jak ZR
 * (Data, Pracownik, h – wymagane; lp., Zmiana, poz, K_Wew, Operacja, Komis, Nh). Zwraca { rows, inf, skipped, found }.
 */
export function histFromSheets(sheets) {
  const w = parseKierWorkbook(sheets);
  if (!w.rows.length) for (const ws of sheets) { const z = parseZrSheet(ws); if (z.ok && z.rows.length) { w.rows.push(...z.rows); w.skipped += z.skipped; w.found.push(ws.name); break; } }
  return w;
}
