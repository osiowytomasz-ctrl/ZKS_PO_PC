// Karta technologiczna (KT, plik Excel w katalogu zlecenia „06. KT”) – odczyt istotnych pól. Wejście: arkusze [{ name, aoa }] (wiersze tekstów jak z SheetJS
// sheet_to_json header:1). Szukanie po etykietach, nie po adresach komórek – działa też przy przesuniętych wierszach w kolejnych rewizjach wzoru (KT_3.4 rev.7):
//   Strona tytułowa: „NR ZLECENIA:” (wartość pod etykietą), „1. DANE PODSTAWOWE” → „Zamawiający:” (wartość z prawej), „rev.” (wartość z prawej);
//   Część techniczna: sekcja „5. PALENIE I PRZYGOTOWANIE DETALI” → „Obróbka mechaniczna:”, sekcja „12. OBRÓBKA MECHANICZNA KOŃCOWA” → „Zakres obróbki:”,
//   „Operacje przed i po obróbce:”. W sekcji: etykieta w wierszu, opis w wierszu (wierszach) pod nią, z prawej „Dokument / instrukcja:”, kolumny Status, Odpowiedzialny, Uwagi.
import { komisList } from './specMap.js';

export const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/\s+/g, ' ').trim();
const txt = (v) => String(v ?? '').replace(/\r/g, '').trim();
const isErr = (v) => /^#(VALUE|REF|N\/A|NAME|DIV\/0)!?/i.test(txt(v));
const val = (v) => (isErr(v) ? '' : txt(v));
const isLabel = (v) => /:\s*$/.test(txt(v));
const SECTION = /^(\d{1,2})\.\s+\S/;

/** Pierwsza komórka (wiersz, kolumna) pasująca do [test] w wierszach [from, to). */
function find(aoa, test, from = 0, to = aoa.length) {
  for (let r = Math.max(0, from); r < Math.min(to, aoa.length); r++) { const row = aoa[r] || []; for (let c = 0; c < row.length; c++) if (txt(row[c]) && test(norm(row[c]))) return { r, c }; }
  return null;
}
/** Wartość z prawej od etykiety: pierwsza niepusta komórka, która nie jest kolejną etykietą. */
function rightOf(aoa, at) {
  const row = aoa[at.r] || [];
  for (let c = at.c + 1; c < row.length; c++) { const v = val(row[c]); if (!v) continue; if (isLabel(v)) return ''; return v; }
  return '';
}
const sheetOf = (sheets, re) => sheets.find((s) => re.test(norm(s.name)));

/** Zakres wierszy sekcji o numerze [no] (od nagłówka do następnego nagłówka sekcji) i kolumny Status / Odpowiedzialny / Uwagi / Dokument. */
function section(aoa, no) {
  // nagłówek sekcji: „12. OBRÓBKA MECHANICZNA KOŃCOWA” – numer i wielkie litery (opis w komórce zaczynający się od „5. …” nie jest nagłówkiem)
  const isHead = (v) => { const t = txt(v), m = SECTION.exec(t); return !!m && t === t.toUpperCase() && /[A-ZĄĆĘŁŃÓŚŹŻ]{3}/.test(t) ? +m[1] : null; };
  let head = null;
  for (let r = 0; r < aoa.length && !head; r++) { const row = aoa[r] || []; for (let c = 0; c < row.length; c++) if (isHead(row[c]) === no) { head = { r, c }; break; } }
  if (!head) return null;
  let end = aoa.length;
  for (let r = head.r + 1; r < aoa.length; r++) if (isHead((aoa[r] || [])[head.c]) !== null) { end = r; break; }
  const row = aoa[head.r] || [], col = (re) => { for (let c = 0; c < row.length; c++) if (re.test(norm(row[c]))) return c; return -1; };
  return { from: head.r, to: end, c: head.c, status: col(/^status/), resp: col(/^odpowiedzialny/), notes: col(/^uwagi/) };
}

/** Pole sekcji: etykieta [labelRe]; opis – wiersze pod etykietą do następnej etykiety (kolumny przed „Status”); dokument, status, odpowiedzialny, uwagi z wiersza etykiety. */
export function sectionField(aoa, no, labelRe) {
  const s = section(aoa, no); if (!s) return null;
  const at = find(aoa, (x) => labelRe.test(x), s.from + 1, s.to); if (!at) return null;
  const limit = s.status > 0 ? s.status : Infinity, row = aoa[at.r] || [];
  const docAt = row.findIndex((v, c) => c > at.c && c < limit && /^dokument/.test(norm(v)));
  let doc = '';
  if (docAt >= 0) for (let c = docAt + 1; c < Math.min(row.length, limit); c++) { const v = val(row[c]); if (v && !isLabel(v)) { doc = v; break; } }
  const lines = [];
  for (let r = at.r + 1; r < s.to; r++) {
    const cells = (aoa[r] || []).slice(0, Math.min((aoa[r] || []).length, limit));
    if (cells.some((v, c) => c <= at.c + 1 && isLabel(v))) break;   // następna etykieta w sekcji
    const t = cells.map(val).filter(Boolean).join(' ');
    if (t) lines.push(t);
    if (r > at.r + 6) break;
  }
  const at2 = (c) => (c >= 0 ? val(row[c]) : '');
  return { text: lines.join('\n'), doc, status: at2(s.status), resp: at2(s.resp), notes: at2(s.notes) };
}

/** Komis z nazwy katalogu zlecenia („26-901 Correa…” → „26/901”) albo null. */
export function komisFromDir(name) { const k = komisList([name])[0]; return k && k.y !== null ? k.komis : null; }

/**
 * Pola KT: { order – numer zlecenia (z katalogu, inaczej z karty), orderSheet – numer z karty, client – Zamawiający, rev, ktNo – numer karty,
 *   tech / designer / approved – Technolog / Spawalnik, Konstruktor, Zatwierdził ({ name, date }),
 *   cut – 5. Obróbka mechaniczna, scope – 12. Zakres obróbki, ops – 12. Operacje przed i po obróbce } (pola sekcji: { text, doc, status, resp, notes }).
 */
export function parseKt(sheets, dirName = '') {
  const title = sheetOf(sheets, /tytul/) || sheets[0] || { aoa: [] }, tech = sheetOf(sheets, /techniczn/) || sheets[1] || { aoa: [] };
  const no = find(title.aoa, (s) => /^nr zlecenia/.test(s));
  let orderSheet = '';
  if (no) { const below = val(((title.aoa[no.r + 1] || [])[no.c])); orderSheet = below && below !== '0' ? below : rightOf(title.aoa, no); if (orderSheet === '0') orderSheet = ''; }
  const cl = find(title.aoa, (s) => /^zamawiajacy/.test(s)), rev = find(title.aoa, (s) => s === 'rev.' || s === 'rev');
  const empty = { text: '', doc: '', status: '', resp: '', notes: '' };
  // numer karty: „nr [G] / KT / [K]” (komórki między „nr” a „rev.”), np. „26-901/KT/01”; puste części – brak numeru
  let ktNo = '';
  const nr = find(title.aoa, (s) => s === 'nr' || s === 'nr:');
  if (nr) {
    const row = title.aoa[nr.r] || [], parts = [];
    for (let c = nr.c + 1; c < row.length && !(rev && rev.r === nr.r && c >= rev.c); c++) { const v = val(row[c]); if (v) parts.push(v); }
    if (parts.some((v) => !/^\/?\s*kt\s*\/?$/i.test(v))) ktNo = parts.join(' ').replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ').trim();
  }
  // opracowano przez: osoba i data z wierszy „Technolog / Spawalnik:”, „Konstruktor:”, „Zatwierdził:”
  const person = (re) => {
    const at = find(title.aoa, (s) => re.test(s)); if (!at) return { name: '', date: '' };
    const d = find(title.aoa, (s) => /^data:?$/.test(s), at.r, at.r + 1);
    return { name: rightOf(title.aoa, at), date: d ? rightOf(title.aoa, d) : '' };
  };
  return {
    order: komisFromDir(dirName) || orderSheet || dirName,
    orderSheet,
    client: cl ? rightOf(title.aoa, cl) : '',
    ktNo,
    tech: person(/^technolog/), designer: person(/^konstruktor/), approved: person(/^zatwierdzil/),
    rev: rev ? (rightOf(title.aoa, rev) || val(((title.aoa[rev.r + 1] || [])[rev.c + 1]))) : '',
    cut: sectionField(tech.aoa, 5, /^obrobka mechaniczna/) || empty,
    scope: sectionField(tech.aoa, 12, /^zakres obrobki/) || empty,
    ops: sectionField(tech.aoa, 12, /^operacje przed i po obrobce/) || empty,
  };
}

/** Czy to plik KT do przeszukania (Excel, bez plików tymczasowych „~$”). */
export const isKtFile = (name) => !/^~\$/.test(name) && /\.(xlsx|xlsm|xls)$/i.test(name);
/** Czy katalog to „06. KT” (numer 06/6 i „KT” w nazwie). */
export const isKtDir = (name) => /^0?6[\s._-]*kt\b/.test(norm(name));
/** Rewizja z nazwy pliku („KT_3.4_rev.7.xlsx” → 7) albo -1. */
export const revOfName = (name) => { const m = /rev[ ._-]*(\d+)/i.exec(String(name)); return m ? +m[1] : -1; };
/** Najnowsza rewizja każdej karty w zleceniu: klucz – zlecenie + nazwa pliku bez rewizji i rozszerzenia. */
export function latestOnly(items) {
  const best = new Map();
  for (const x of items) {
    const k = x.dir + '|' + norm(x.name.replace(/\.[^.]+$/, '').replace(/[ ._-]*rev[ ._-]*\d+/i, ''));
    const b = best.get(k);
    if (!b || revOfName(x.name) > revOfName(b.name) || (revOfName(x.name) === revOfName(b.name) && (x.mod || 0) > (b.mod || 0))) best.set(k, x);
  }
  return items.filter((x) => [...best.values()].includes(x));
}
