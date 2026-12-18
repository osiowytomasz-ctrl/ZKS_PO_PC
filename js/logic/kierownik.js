// Kierownik – analiza historii raportów (Raport_matka: arkusz ZR + słownik zleceń Inf). Czysta logika (bez DOM i bazy): import, normalizacja,
// wymiary/miary, agregacje, statystyki, kontrola jakości. Widok: views/kierownik.js, baza: kierownikStore.js. Testy: test/kierownik.test.js.
//
// Model: jedna linia historii = jedna operacja pracownika w dniu i na zmianie:
//   date, shift (I/II/III), poz (1–4), name, kwew (K_Wew = MPK/maszyna pracownika), op (opis operacji), komis (obciążane zlecenie), h, nh (nadgodziny ⊂ h), lp.
// Słownik zleceń (arkusz Inf): komis → status, klient, opis, budżet całość, budżet PP+PO, masa. Maszyny: kody MPK (606-01-2x) z nazwami.

export const MONTHS_PL = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
export const MONTHS_SHORT = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
export const DOW_PL = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'];
export const SHIFTS = ['I', 'II', 'III'];

/** Domyślne nazwy maszyn (K_Wew) – z arkusza Inf; można je nadpisać w ustawieniach (kier_cfg). */
export const MPK_DEFAULT = {
  '606-01': 'Dozór', '606-01-20': 'Correa', '606-01-21': 'Eustachio', '606-01-22': 'Konwen', '606-01-22f': 'Konwen Firma',
  '606-01-23': 'Schiess', '606-01-24': 'Union', '606-01-25': 'Małe CNC', '606-01-26': 'Koszt ogólny', '666-01': '666-01',
};

const num = (v) => { const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.').trim()); return Number.isFinite(n) ? n : 0; };
const str = (v) => (v === null || v === undefined ? '' : String(v)).replace(/[\t\r\n]+/g, ' ').trim();
const pad2 = (n) => String(n).padStart(2, '0');
export const round2 = (x) => Math.round(x * 100) / 100;

// ---------------------------------------------------------------- daty
const toDate = (iso) => new Date(iso + 'T00:00:00Z');
export const isoOfDate = (d) => d.toISOString().slice(0, 10);
export const addDays = (iso, n) => { const d = toDate(iso); d.setUTCDate(d.getUTCDate() + n); return isoOfDate(d); };
export const dowOf = (iso) => (toDate(iso).getUTCDay() + 6) % 7;
export const mondayOf = (iso) => addDays(iso, -dowOf(iso));
export const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);
export const monthKey = (iso) => iso.slice(0, 7);
export const quarterKey = (iso) => `${iso.slice(0, 4)}-Q${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1}`;
/** Numer tygodnia ISO 8601 (rok-Tnn). */
export function isoWeek(iso) {
  const d = toDate(iso); const day = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - day + 3);
  const y = d.getUTCFullYear(), first = new Date(Date.UTC(y, 0, 4)); const w = 1 + Math.round(((d - first) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
  return `${y}-T${pad2(w)}`;
}
export const monthLabel = (ym) => `${MONTHS_SHORT[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
export const monthsRange = (from, to) => { const out = []; let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7)); const ye = Number(to.slice(0, 4)), me = Number(to.slice(5, 7)); while (y < ye || (y === ye && m <= me)) { out.push(`${y}-${pad2(m)}`); m++; if (m > 12) { m = 1; y++; } } return out; };

// ---------------------------------------------------------------- zapis wiersza w bazie (tekst rozdzielony tabulatorem: Firestore nie zna tablic w tablicach)
/** Wiersz → tekst: dzień\tzmiana\tpoz\tpracownik\tK_Wew\toperacja\tkomis\th\tnh\tlp. */
export const encodeRow = (r) => [pad2(Number(r.date.slice(8, 10))), r.shift, r.poz, r.name, r.kwew, r.op, r.komis, r.h, r.nh || '', r.lp || ''].map((x) => String(x ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t');
export function decodeRow(s, ym) {
  const a = String(s).split('\t');
  return { date: `${ym}-${a[0]}`, shift: a[1], poz: num(a[2]) || 1, name: a[3] || '', kwew: a[4] || '', op: a[5] || '', komis: a[6] || '', h: num(a[7]), nh: num(a[8]), lp: a[9] || '' };
}
export const ROWS_PER_DOC = 2500;
/** Wiersze (obiekty) → dokumenty miesięczne: { 'RRRR-MM': [tekst…] } (kolejność: dzień, zmiana, lp). */
export function packMonths(rows) {
  const by = {};
  for (const r of rows) (by[monthKey(r.date)] ||= []).push(r);
  const out = {};
  for (const ym of Object.keys(by)) out[ym] = by[ym].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : SHIFTS.indexOf(a.shift) - SHIFTS.indexOf(b.shift) || a.poz - b.poz)).map(encodeRow);
  return out;
}
/** Podział listy tekstów miesiąca na dokumenty (limit 1 MiB na dokument): id 'RRRR-MM' lub 'RRRR-MM~2'… */
export function splitMonthDocs(ym, lines) {
  const docs = [];
  for (let i = 0, p = 1; i < Math.max(lines.length, 1); i += ROWS_PER_DOC, p++) docs.push({ id: p === 1 ? ym : `${ym}~${p}`, ym, part: p, rows: lines.slice(i, i + ROWS_PER_DOC) });
  return docs;
}
export const ymOfDocId = (id) => String(id).split('~')[0];

// ---------------------------------------------------------------- import arkuszy (wejście: wynik readXlsx)
const isErr = (s) => /^#(N\/A|REF!|NAME\?|VALUE!|DIV\/0!)/.test(String(s));
const cellVal = (c) => (c ? c.v : null);
function excelIso(n) { return isoOfDate(new Date(Math.round((Number(n) - 25569) * 86400000))); }
/** Data z komórki: liczba Excela, 'RRRR-MM-DD…', 'dd.mm.rrrr'. */
export function parseDateCell(c) {
  if (!c || c.v === null || c.v === undefined || c.v === '') return null;
  if (typeof c.v === 'number') return c.v > 20000 && c.v < 80000 ? excelIso(c.v) : null;
  const s = String(c.v).trim(); let m;
  if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return `${m[1]}-${m[2]}-${m[3]}`;
  if ((m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s))) return `${m[3]}-${pad2(m[2])}-${pad2(m[1])}`;
  return null;
}
/** Arkusz ZR (wiersz 1 = nagłówek: lp., Data, Zmiana, poz, Pracownik, K_Wew, Operacja, Komis, h, Nh) → { rows, skipped }. */
export function parseZrSheet(ws) {
  const head = {};
  for (let c = 1; c <= Math.min(ws.maxCol || 12, 20); c++) { const v = str(cellVal(ws.cells.get(colRef(c, 1)))).toLowerCase(); if (v) head[v] = c; }
  const col = (...names) => { for (const n of names) if (head[n]) return head[n]; return 0; };
  const C = { lp: col('lp.', 'lp'), date: col('data'), shift: col('zmiana'), poz: col('poz'), name: col('pracownik'), kwew: col('k_wew', 'kwew'), op: col('operacja'), komis: col('komis'), h: col('h'), nh: col('nh') };
  if (!C.date || !C.name || !C.h) return { rows: [], skipped: 0, ok: false };
  const rows = []; let skipped = 0;
  for (let r = 2; r <= ws.maxRow; r++) {
    const g = (k) => (C[k] ? ws.cells.get(colRef(C[k], r)) : null);
    const date = parseDateCell(g('date'));
    const name = str(cellVal(g('name')));
    if (!date || !name) { if (name || cellVal(g('h'))) skipped++; continue; }
    const t = (k) => { const x = str(cellVal(g(k))); return isErr(x) ? '' : x; };
    const shift = t('shift').toUpperCase().replace(/[^I]/g, '') || 'I';
    rows.push({ lp: t('lp'), date, shift: SHIFTS.includes(shift) ? shift : 'I', poz: Math.max(1, Math.round(num(cellVal(g('poz'))) || 1)), name, kwew: t('kwew'), op: t('op'), komis: t('komis'), h: num(cellVal(g('h'))), nh: num(cellVal(g('nh'))) });
  }
  return { rows, skipped, ok: true };
}
const colRef = (n, row) => { let s = ''; let x = n; while (x > 0) { const m = (x - 1) % 26; s = String.fromCharCode(65 + m) + s; x = Math.floor((x - 1) / 26); } return s + row; };

/** Arkusz Inf: kolumny A status, B komis, C klient, D opis, E budżet całość, F budżet PP+PO, K masa (wiersz 1 – nagłówki) → lista { komis, status, client, desc, budget, budgetPP, masa }. */
export function parseInfSheet(ws) {
  const out = [];
  for (let r = 2; r <= ws.maxRow; r++) {
    const g = (c) => cellVal(ws.cells.get(`${c}${r}`));
    const komis = str(g('B')); if (!komis) continue;
    const n = (c) => { const v = g(c); return typeof v === 'number' ? v : (typeof v === 'string' && !isErr(v) && v.trim() !== '' && Number.isFinite(Number(v.replace(',', '.'))) ? Number(v.replace(',', '.')) : 0); };
    out.push({ komis: typeof g('B') === 'number' ? String(g('B')) : komis, status: str(g('A')), client: str(g('C')), desc: str(g('D')), budget: n('E'), budgetPP: n('F'), masa: n('K') });
  }
  return out;
}
/** Skoroszyt (readXlsx) → { rows, inf, sheets }: ZR i Inf rozpoznawane po nazwie / nagłówkach. */
export function parseKierWorkbook(sheets) {
  const out = { rows: [], inf: [], skipped: 0, found: [] };
  for (const ws of sheets) {
    const n = String(ws.name || '').trim().toLowerCase();
    if (n === 'zr' || n.startsWith('zr ') || /raport/.test(n)) { const z = parseZrSheet(ws); if (z.ok) { out.rows.push(...z.rows); out.skipped += z.skipped; out.found.push('ZR'); continue; } }
    if (n === 'inf') { out.inf = parseInfSheet(ws); out.found.push('Inf'); continue; }
    if (!out.found.includes('ZR')) { const z = parseZrSheet(ws); if (z.ok && z.rows.length) { out.rows.push(...z.rows); out.skipped += z.skipped; out.found.push(ws.name); } }
  }
  return out;
}
export const encodeInf = (o) => [o.komis, o.status, o.client, o.desc, o.budget || '', o.budgetPP || '', o.masa || ''].map((x) => String(x ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t');
export const decodeInf = (s) => { const a = String(s).split('\t'); return { komis: a[0] || '', status: a[1] || '', client: a[2] || '', desc: a[3] || '', budget: num(a[4]), budgetPP: num(a[5]), masa: num(a[6]) }; };

// ---------------------------------------------------------------- normalizacja
const strip = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L');
const nameKey = (s) => strip(str(s)).toLowerCase().replace(/\s+/g, ' ');
const isProper = (s) => s.split(' ').every((w) => w && w[0] === w[0].toUpperCase() && w.slice(1) === w.slice(1).toLowerCase());
/**
 * Ujednolicenie nazwisk: warianty różniące się wielkością liter / polskimi znakami → jedna forma (najczęstsza poprawnie napisana).
 * [aliases] – ręczne przekierowania { 'Z' : 'Na' } (z ustawień). Zwraca { canon(name), variants: [{ canon, forms:[{form,n}] }] }.
 */
export function buildNameCanon(names, aliases = {}) {
  const cnt = new Map();
  for (const n of names) { const s = str(n); if (s) cnt.set(s, (cnt.get(s) || 0) + 1); }
  const groups = new Map();
  for (const [form, n] of cnt) { const k = nameKey(aliases[form] || form); const g = groups.get(k) || []; g.push({ form, n }); groups.set(k, g); }
  const canonOf = new Map(), variants = [];
  for (const g of groups.values()) {
    const al = g.find((x) => aliases[x.form]);
    const pick = al ? aliases[al.form] : [...g].sort((a, b) => (isProper(b.form) - isProper(a.form)) || (/[ąćęłńóśźż]/i.test(b.form) - /[ąćęłńóśźż]/i.test(a.form)) || b.n - a.n)[0].form;
    for (const x of g) canonOf.set(x.form, pick);
    if (g.length > 1) variants.push({ canon: pick, forms: g.sort((a, b) => b.n - a.n) });
  }
  return { canon: (n) => canonOf.get(str(n)) || str(n), variants };
}
/** Klucz zlecenia: wielkie litery, bez spacji ('w/21/227' = 'W/21/227'). */
export const komisKey = (s) => str(s).toUpperCase().replace(/\s+/g, '');
/** Rodzaj pozycji „Komis”: zlecenie klienta (RR/nnn), wewnętrzne W/…, reklamacja R/…, centrum kosztów (6xx-…), inne. */
export function komisKind(k) {
  const s = komisKey(k);
  if (/^\d{2}\/\d+[A-Z]*$/.test(s)) return 'Zlecenie klienta';
  if (/^W\/\d{2}\/\d+/.test(s)) return 'Zlecenie wewnętrzne (W/)';
  if (/^R\/?\d{2}\/\d+/.test(s) || /^R\//.test(s)) return 'Reklamacja (R/)';
  if (/^\d{3}-/.test(s) || /^\d{3}$/.test(s)) return 'Centrum kosztów (MPK)';
  return 'Inne';
}
export const isCostCenter = (k) => komisKind(k) === 'Centrum kosztów (MPK)';
/** Rok zlecenia z numeru ('21/373' → 2021; W/21/227 → 2021). */
export function komisYear(k) { const m = /(?:^|\/)(\d{2})\/\d+/.exec(komisKey(k)); return m ? 2000 + Number(m[1]) : null; }

// ---------------------------------------------------------------- operacje
/** Kody w opisie operacji: „Opis##22@@2” – ##nn i @@n (parametry z arkusza; nie są częścią nazwy). */
export function parseOp(raw) {
  const s = str(raw); const at = /@@\s*(\d+)/.exec(s), hs = /##\s*(\d+)/.exec(s);
  let t = s.replace(/@@\s*\d*/g, ' ').replace(/##\s*\d*/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^Bierz[aą]ce\b/i, 'Bieżące').replace(/^Biezace\b/i, 'Bieżące').replace(/^Bierzace\b/i, 'Bieżące').replace(/^Obr[oó]k[ai]\b/i, 'Obróbka').replace(/^Obroba\b/i, 'Obróbka');
  return { text: t, at: at ? Number(at[1]) : null, hash: hs ? Number(hs[1]) : null };
}
const FAMILIES = [
  ['Dozór', /^doz[oó]r/i], ['Narzędziownia', /^narz[eę]dziowni/i], ['Technologia i programy', /^(programy|program\b|technologia|ofertowanie|dokumentacja|rysunki|planowanie)/i],
  ['Prace bieżące / ślusarskie', /^(bie[żz]ące|bierz|biez|prace\s+(ślusarskie|slusarskie|warsztatowe|wydzia|bieżące|pu\b)|ślusarsk|slusarsk)/i],
  ['Transport i porządki', /^(prace\s+(transportowe|porządkowe|porzadkowe)|transport|porz[aą]dk|sprz[aą]tanie|czyszczenie)/i],
  ['Awarie i naprawy', /^(awari|naprawa|regeneracja|przegląd|przeglad|serwis|konserwacja)/i],
  ['Pomiary i kontrola', /^(pomiar|kalibracj|legalizacj|kontrola|sprawdzanie)/i],
  ['Pomoc / pomocnik', /^(pomoc|pomocnik)/i],
  ['Przygotowanie i ustawianie', /^(przygotowanie|ustawianie|ustawienie|mocowanie|trasowanie|przezbrojenie|demonta[żz]|monta[żz]|zerowanie|przykrę|przykre)/i],
  ['Wiercenie / gwintowanie', /^(wiercenie|gwintowanie|rozwiercanie|rozwiert|wytaczanie|pogłębianie)/i],
  ['Toczenie', /^toczenie/i], ['Frezowanie', /^frezowanie/i], ['Szlifowanie / gratowanie', /^(szlifowanie|gratowanie|gratwowanie|gratowanie|docieranie|ostrzenie|polerowanie)/i],
  ['Spawanie', /^spawanie/i], ['Szkolenia', /^(szkolenie|kurs|bhp)/i],
  ['Obróbka (CNC)', /^(obr[oó]b|obr[oó]k|obroba)/i],
];
/** Rodzina operacji wg pierwszych słów opisu. */
export function opFamily(text) { const t = str(text); for (const [name, re] of FAMILIES) if (re.test(t)) return name; return 'Inne'; }
export const OP_FAMILIES = FAMILIES.map(([n]) => n).concat('Inne');
/** Kod „@@” w opisie → grupa (pomaga rozróżnić prace bieżące od zleceń z ilością). */
export function atGroup(at) { return at === null || at === undefined ? '(brak)' : at <= 2 ? '@@' + at : '@@ ilość/masa (' + (at >= 1000 ? '≥1000' : at >= 100 ? '100–999' : '3–99') + ')'; }

// ---------------------------------------------------------------- zbiór danych (wzbogacone rekordy)
/**
 * Buduje zbiór do analizy.
 * @param rows   wiersze historii [{date, shift, poz, name, kwew, op, komis, h, nh, lp}]
 * @param inf    słownik zleceń [{komis, status, client, desc, budget, budgetPP, masa}]
 * @param cfg    { mpk: {kod: nazwa}, aliases: {z: na}, rate (zł/h) }
 * Zwraca { recs, nameCanon, infMap, mpkName(kod), minDate, maxDate, months[] }.
 */
export function buildDataset(rows, inf = [], cfg = {}) {
  const aliases = cfg.aliases || {}, mpkMap = { ...MPK_DEFAULT, ...(cfg.mpk || {}) };
  const infMap = new Map();
  for (const o of inf) infMap.set(komisKey(o.komis), o);
  for (const o of inf) if (isCostCenter(o.komis) && !mpkMap[o.komis] && !MPK_DEFAULT[o.komis]) mpkMap[o.komis] = o.desc || o.komis;
  const nameCanon = buildNameCanon(rows.map((r) => r.name), aliases);
  const mpkName = (k) => (k ? (mpkMap[k] || k) : '(brak)');
  const recs = new Array(rows.length);
  let minDate = '9999', maxDate = '0000';
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], iso = r.date;
    if (iso < minDate) minDate = iso; if (iso > maxDate) maxDate = iso;
    const op = parseOp(r.op), kk = komisKey(r.komis), info = infMap.get(kk) || null;
    const kind = komisKind(r.komis);
    recs[i] = {
      i, date: iso, y: iso.slice(0, 4), ym: iso.slice(0, 7), q: quarterKey(iso), wk: isoWeek(iso), mon: mondayOf(iso), dow: dowOf(iso), shift: r.shift, poz: r.poz,
      name: nameCanon.canon(r.name), nameRaw: r.name, kwew: r.kwew || '', mpk: mpkName(r.kwew), opRaw: r.op, op: op.text || '(bez opisu)', fam: opFamily(op.text), at: op.at, atg: atGroup(op.at), hash: op.hash,
      komis: kk || '(brak)', komisRaw: r.komis, kind, ky: komisYear(r.komis), client: info ? (info.client || '(bez klienta)') : (kind === 'Centrum kosztów (MPK)' ? 'ZKS (wewnętrzne)' : '(nie ma w słowniku)'),
      desc: info ? info.desc : '', status: info ? (info.status || 'Otwarte') : '(nie ma w słowniku)', budget: info ? info.budget : 0, budgetPP: info ? info.budgetPP : 0, masa: info ? info.masa : 0,
      h: r.h, nhRaw: r.nh || 0, nh: Math.min(r.nh || 0, r.h), reg: Math.max(0, r.h - (r.nh || 0)), lp: r.lp || '',
    };
  }
  const months = recs.length ? monthsRange(minDate.slice(0, 7), maxDate.slice(0, 7)) : [];
  return { recs, nameCanon, infMap, mpkName, mpkMap, minDate: recs.length ? minDate : '', maxDate: recs.length ? maxDate : '', months, rate: num(cfg.rate), cfg };
}

// ---------------------------------------------------------------- wymiary i miary
/** Wymiary analizy: klucz → { label, get(rec), sort? }. */
export const DIMS = {
  rok: { label: 'Rok', get: (r) => r.y }, kwartal: { label: 'Kwartał', get: (r) => r.q }, miesiac: { label: 'Miesiąc', get: (r) => r.ym },
  tydzien: { label: 'Tydzień (ISO)', get: (r) => r.wk }, dzien: { label: 'Dzień', get: (r) => r.date },
  dow: { label: 'Dzień tygodnia', get: (r) => DOW_PL[r.dow], order: DOW_PL }, miesiacRoku: { label: 'Miesiąc roku (sezonowość)', get: (r) => MONTHS_SHORT[Number(r.ym.slice(5, 7)) - 1], order: MONTHS_SHORT },
  zmiana: { label: 'Zmiana', get: (r) => r.shift, order: SHIFTS }, pracownik: { label: 'Pracownik', get: (r) => r.name }, maszyna: { label: 'Maszyna (K_Wew)', get: (r) => r.mpk },
  zlecenie: { label: 'Zlecenie (Komis)', get: (r) => r.komis }, klient: { label: 'Klient', get: (r) => r.client }, rodzaj: { label: 'Rodzaj zlecenia', get: (r) => r.kind },
  rokZlecenia: { label: 'Rok zlecenia', get: (r) => (r.ky ? String(r.ky) : '(brak)') }, status: { label: 'Status zlecenia', get: (r) => r.status },
  operacja: { label: 'Operacja', get: (r) => r.op }, rodzina: { label: 'Rodzina operacji', get: (r) => r.fam }, kodAt: { label: 'Kod @@', get: (r) => r.atg }, poz: { label: 'Pozycja w karcie (1–4)', get: (r) => String(r.poz) },
  dzienMies: { label: 'Dzień miesiąca (1–31)', get: (r) => r.date.slice(8, 10), order: Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0')) },
  tydzRoku: { label: 'Tydzień roku (1–53)', get: (r) => 'T' + r.wk.slice(6), order: Array.from({ length: 53 }, (_, i) => 'T' + String(i + 1).padStart(2, '0')) },
  kwRoku: { label: 'Kwartał roku (Q1–Q4)', get: (r) => 'Q' + r.q.slice(-1), order: ['Q1', 'Q2', 'Q3', 'Q4'] },
  nadg: { label: 'Nadgodziny (tak/nie)', get: (r) => (r.nh > 0 ? 'z nadgodzinami' : 'bez nadgodzin') },
};
const distinct = (arr, f) => { const s = new Set(); for (const r of arr) s.add(f(r)); return s.size; };
/** Miary: klucz → { label, fmt, calc(rows[], ctx) }. ctx = { total, rate }. */
export const MEASURES = {
  h: { label: 'Godziny', unit: 'h', calc: (a) => { let s = 0; for (const r of a) s += r.h; return s; } },
  nh: { label: 'Nadgodziny', unit: 'h', calc: (a) => { let s = 0; for (const r of a) s += r.nh; return s; } },
  reg: { label: 'Godziny zwykłe', unit: 'h', calc: (a) => { let s = 0; for (const r of a) s += r.reg; return s; } },
  nhPct: { label: 'Udział nadgodzin', unit: '%', calc: (a) => { let h = 0, n = 0; for (const r of a) { h += r.h; n += r.nh; } return h ? n / h * 100 : 0; } },
  pct: { label: 'Udział w godzinach', unit: '%', calc: (a, c) => { let s = 0; for (const r of a) s += r.h; return c && c.total ? s / c.total * 100 : 0; } },
  n: { label: 'Liczba wpisów', unit: '', calc: (a) => a.length },
  workers: { label: 'Liczba pracowników', unit: '', calc: (a) => distinct(a, (r) => r.name) },
  orders: { label: 'Liczba zleceń', unit: '', calc: (a) => distinct(a, (r) => r.komis) },
  machines: { label: 'Liczba maszyn', unit: '', calc: (a) => distinct(a, (r) => r.mpk) },
  days: { label: 'Liczba dni z pracą', unit: '', calc: (a) => distinct(a, (r) => r.date) },
  avgRow: { label: 'Średnio h na wpis', unit: 'h', calc: (a) => { let s = 0; for (const r of a) s += r.h; return a.length ? s / a.length : 0; } },
  perDay: { label: 'Średnio h na dzień z pracą', unit: 'h', calc: (a) => { let s = 0; for (const r of a) s += r.h; const d = distinct(a, (r) => r.date); return d ? s / d : 0; } },
  perWorkerDay: { label: 'Średnio h na pracownika w dniu', unit: 'h', calc: (a) => { let s = 0; for (const r of a) s += r.h; const d = distinct(a, (r) => r.name + '|' + r.date); return d ? s / d : 0; } },
  cost: { label: 'Wartość (godziny × stawka)', unit: 'zł', calc: (a, c) => { let s = 0; for (const r of a) s += r.h; return s * ((c && c.rate) || 0); } },
};
export const MEASURE_KEYS = Object.keys(MEASURES);

/** Grupowanie rekordów wg funkcji klucza: Map(klucz → [rekordy]). */
export function groupBy(recs, keyFn) { const m = new Map(); for (const r of recs) { const k = keyFn(r); const a = m.get(k); if (a) a.push(r); else m.set(k, [r]); } return m; }
/** Porządek kluczy wymiaru: wg stałej listy (zmiana, dni…), liczbowo/alfabetycznie (daty) albo wg miary malejąco. */
export function orderKeys(dim, keys, valueOf) {
  const d = DIMS[dim];
  if (d && d.order) return [...keys].sort((a, b) => d.order.indexOf(a) - d.order.indexOf(b));
  if (['rok', 'kwartal', 'miesiac', 'tydzien', 'dzien', 'rokZlecenia', 'poz'].includes(dim)) return [...keys].sort();
  return [...keys].sort((a, b) => (valueOf ? valueOf(b) - valueOf(a) : 0) || String(a).localeCompare(String(b), 'pl'));
}
/** Tabela przestawna: wiersze wg [rowDim], kolumny wg [colDim] (albo brak), miara [measure]. Zwraca { rows:[{key, cells:{col: v}, total}], cols:[], colTotals:{}, grand }. */
export function pivot(recs, rowDim, colDim, measure = 'h', { rate = 0, topRows = 0, topCols = 0, sortRows = 'total' } = {}) {
  const M = MEASURES[measure] || MEASURES.h, rd = DIMS[rowDim], cd = colDim ? DIMS[colDim] : null;
  let total = 0; for (const r of recs) total += r.h;
  const ctx = { total, rate };
  const rg = groupBy(recs, rd.get);
  const rowVals = new Map(); for (const [k, a] of rg) rowVals.set(k, M.calc(a, ctx));
  let rkeys = sortRows === 'key' && !(rd.order) ? [...rg.keys()].sort((a, b) => String(a).localeCompare(String(b), 'pl', { numeric: true })) : orderKeys(rowDim, [...rg.keys()], (k) => rowVals.get(k));
  if (topRows > 0 && rkeys.length > topRows) rkeys = rkeys.slice(0, topRows);
  let cols = [];
  if (cd) {
    const cg = groupBy(recs, cd.get); const cv = new Map(); for (const [k, a] of cg) cv.set(k, M.calc(a, ctx));
    cols = orderKeys(colDim, [...cg.keys()], (k) => cv.get(k)); if (topCols > 0 && cols.length > topCols) cols = cols.slice(0, topCols);
  }
  const colSet = new Set(cols), colTotals = {};
  const rows = rkeys.map((key) => {
    const arr = rg.get(key), cells = {};
    if (cd) { const sub = groupBy(arr, cd.get); for (const c of cols) { const a = sub.get(c); cells[c] = a ? M.calc(a, ctx) : null; } }
    return { key, cells, total: rowVals.get(key), n: arr.length };
  });
  if (cd) { const cg = groupBy(recs, cd.get); for (const c of cols) colTotals[c] = M.calc(cg.get(c) || [], ctx); }
  return { rows, cols, colTotals, grand: M.calc(recs, ctx), measure, rowDim, colDim, unit: M.unit };
}

/**
 * Tabela przestawna wielopoziomowa: wiersze wg kilku wymiarów [rowDims] (hierarchia, np. dzień › maszyna › operacja › pracownik), kolumny wg [colDims] (0+ poziomów),
 * miary [measures] (1–2, wartości obok siebie). Kolejność na każdym poziomie jak w pivot (stała lista / daty / wg pierwszej miary malejąco) – w obrębie rodzica.
 * opts: { rate, topRows (liczba wierszy-liści, 0 = wszystkie), topCols, subtotals (wiersze sum częściowych poziomów nadrzędnych; grupa z jednym wierszem – bez sumy) }.
 * Zwraca { rows: [{ keys[], level (poziom sumy częściowej albo -1 – liść), cells: { kolKlucz: [v…] }, total: [v…], n }], cols: [{ keys[], key }],
 *          colTotals: { kolKlucz: [v…] }, grand: [v…], units: [], rowDims, colDims, measures, truncatedRows, truncatedCols }.
 */
export const PIVOT_SEP = ' › ';
export function pivotMulti(recs, rowDims, colDims = [], measures = ['h'], { rate = 0, topRows = 0, topCols = 0, subtotals = true } = {}) {
  const Ms = measures.filter((m) => MEASURES[m]).map((m) => MEASURES[m]); if (!Ms.length) Ms.push(MEASURES.h);
  const rds = rowDims.filter((d) => DIMS[d]), cds = colDims.filter((d) => DIMS[d]);
  let total = 0; for (const r of recs) total += r.h;
  const ctx = { total, rate }, calc = (a) => Ms.map((M) => M.calc(a, ctx));
  const ckey = (r) => cds.map((d) => DIMS[d].get(r)).join('\u0001');
  // kolumny: kombinacje wartości w kolejności hierarchii
  const cols = [];
  const walkCols = (a, depth, keys) => {
    if (depth === cds.length) { cols.push({ keys, key: keys.join('\u0001') }); return; }
    const d = cds[depth], g = groupBy(a, DIMS[d].get), v1 = new Map([...g].map(([k, x]) => [k, Ms[0].calc(x, ctx)]));
    for (const k of orderKeys(d, [...g.keys()], (k) => v1.get(k))) walkCols(g.get(k), depth + 1, [...keys, k]);
  };
  if (cds.length) walkCols(recs, 0, []);
  const truncatedCols = topCols > 0 && cols.length > topCols ? cols.length - topCols : 0;
  if (truncatedCols) cols.length = topCols;
  const cellsOf = (a) => { if (!cds.length) return {}; const g = groupBy(a, ckey), out = {}; for (const c of cols) { const x = g.get(c.key); out[c.key] = x ? calc(x) : null; } return out; };
  const rows = []; let leaves = 0, truncatedRows = 0;
  const walkRows = (a, depth, keys) => {
    const d = rds[depth], g = groupBy(a, DIMS[d].get), v1 = new Map([...g].map(([k, x]) => [k, Ms[0].calc(x, ctx)]));
    for (const k of orderKeys(d, [...g.keys()], (k) => v1.get(k))) {
      const sub = g.get(k), ks = [...keys, k];
      if (depth === rds.length - 1) {
        if (topRows > 0 && leaves >= topRows) { truncatedRows++; continue; }
        leaves++; rows.push({ keys: ks, level: -1, cells: cellsOf(sub), total: calc(sub), n: sub.length });
      } else {
        if (topRows > 0 && leaves >= topRows) { truncatedRows += new Set(sub.map((r) => rds.slice(depth + 1).map((x) => DIMS[x].get(r)).join('\u0001'))).size; continue; }
        const at = rows.length;
        walkRows(sub, depth + 1, ks);
        if (subtotals && rows.length - at > 1) rows.push({ keys: ks, level: depth, cells: cellsOf(sub), total: calc(sub), n: sub.length });
      }
    }
  };
  if (rds.length) walkRows(recs, 0, []);
  const colTotals = cellsOf(recs);
  return { rows, cols, colTotals, grand: calc(recs), units: Ms.map((M) => M.unit), rowDims: rds, colDims: cds, measures: Ms.map((M) => Object.keys(MEASURES).find((k) => MEASURES[k] === M)), truncatedRows, truncatedCols };
}

// ---------------------------------------------------------------- macierze serii (wykresy 3D i porównania)
/** Wymiary osi X, w których puste wartości pomijamy / uzupełniamy: czas ciągły → wszystkie okresy z zakresu. */
const TIME_FILL = { miesiac: (a, b) => monthsRange(a, b), rok: (a, b) => { const o = []; for (let y = Number(a); y <= Number(b); y++) o.push(String(y)); return o; }, kwartal: (a, b) => { const o = []; let y = Number(a.slice(0, 4)), q = Number(a.slice(6)); const ye = Number(b.slice(0, 4)), qe = Number(b.slice(6)); while (y < ye || (y === ye && q <= qe)) { o.push(`${y}-Q${q}`); q++; if (q > 4) { q = 1; y++; } } return o; } };
/**
 * Macierz „seria × oś X” dla wykresów porównawczych. opts: { xDim, sDim, measure, rate, pick:Set|null (wybrane serie), topN, monthFrom, monthTo (1–12, okres w roku),
 * months:Set|null (wybrane miesiące 'RRRR-MM', gdy sDim='miesiac'), norm:''|'share'|'index' }.
 * Zwraca { xs, series:[{ key, label, values[], total }], max, unit, measure }.
 */
export function seriesMatrix(recs, { xDim = 'miesiacRoku', sDim = 'rok', measure = 'h', rate = 0, pick = null, topN = 8, monthFrom = 1, monthTo = 12, months = null, norm = '' } = {}) {
  let a = recs;
  if (monthFrom > 1 || monthTo < 12) a = a.filter((r) => { const m = Number(r.ym.slice(5, 7)); return monthFrom <= monthTo ? m >= monthFrom && m <= monthTo : m >= monthFrom || m <= monthTo; });
  if (sDim === 'miesiac' && months && months.size) a = a.filter((r) => months.has(r.ym));
  if (pick && pick.size && sDim !== 'miesiac') a = a.filter((r) => pick.has(DIMS[sDim].get(r)));
  const p = pivot(a, sDim, xDim, measure, { rate, topRows: pick && pick.size ? 0 : (sDim === 'rok' || sDim === 'miesiac' ? 0 : topN), topCols: 0 });
  let xs = p.cols; const xd = DIMS[xDim];
  if (TIME_FILL[xDim] && xs.length) xs = TIME_FILL[xDim](xs[0], xs[xs.length - 1]);
  else if (xd.order && ['miesiacRoku', 'kwRoku', 'dow', 'zmiana'].includes(xDim)) xs = xd.order.slice();
  else if (xd.order && xs.length) { const i0 = xd.order.indexOf(xs[0]), i1 = xd.order.indexOf(xs[xs.length - 1]); xs = xd.order.slice(i0, i1 + 1); }
  let rows = p.rows; if (sDim === 'rok' || sDim === 'miesiac' || sDim === 'kwartal') rows = [...rows].sort((x, y) => String(x.key).localeCompare(String(y.key)));
  const series = rows.map((r) => { let values = xs.map((x) => r.cells[x] || 0); const total = values.reduce((s, v) => s + v, 0); if (norm === 'share') values = values.map((v) => (total ? v / total * 100 : 0)); else if (norm === 'index') { const m = total / (values.length || 1); values = values.map((v) => (m ? v / m * 100 : 0)); } return { key: r.key, label: sDim === 'miesiac' ? monthLabel(r.key) : r.key, values, total }; });
  const max = Math.max(0, ...series.flatMap((x) => x.values));
  return { xs, xLabels: xs.map((x) => (xDim === 'miesiac' ? monthLabel(x) : x)), series, max, unit: norm ? '%' : (MEASURES[measure] || MEASURES.h).unit, measure };
}
/** Paleta „jet” (jak na wykresie MATLAB-a): t 0–1 → [r,g,b] 0–1. */
export function jet(t) { const x = Math.max(0, Math.min(1, t)), f = (v) => Math.max(0, Math.min(1, v)); return [f(1.5 - Math.abs(4 * x - 3)), f(1.5 - Math.abs(4 * x - 2)), f(1.5 - Math.abs(4 * x - 1))]; }
/** Mapa drzewa (squarified treemap): items [{ value, … }] malejąco → prostokąty { x, y, w, h, item } w obszarze (0,0,W,H). */
export function treemap(items, W, H) {
  const list = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value), total = list.reduce((s, i) => s + i.value, 0), out = [];
  if (!total) return out;
  const scale = (W * H) / total; let rect = { x: 0, y: 0, w: W, h: H }; const nodes = list.map((i) => ({ item: i, area: i.value * scale }));
  const worst = (row, side) => { const s = row.reduce((t, n) => t + n.area, 0), mx = Math.max(...row.map((n) => n.area)), mn = Math.min(...row.map((n) => n.area)); return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn)); };
  let row = [];
  const layout = (r) => {
    const s = r.reduce((t, n) => t + n.area, 0), horiz = rect.w >= rect.h, side = horiz ? rect.h : rect.w, thick = s / side; let off = 0;
    for (const n of r) { const len = n.area / thick; out.push(horiz ? { x: rect.x, y: rect.y + off, w: thick, h: len, item: n.item } : { x: rect.x + off, y: rect.y, w: len, h: thick, item: n.item }); off += len; }
    if (horiz) rect = { x: rect.x + thick, y: rect.y, w: rect.w - thick, h: rect.h }; else rect = { x: rect.x, y: rect.y + thick, w: rect.w, h: rect.h - thick };
  };
  for (const n of nodes) { const side = Math.min(rect.w, rect.h); if (!row.length || worst(row.concat(n), side) <= worst(row, side)) row.push(n); else { layout(row); row = [n]; } }
  if (row.length) layout(row);
  return out;
}

// ---------------------------------------------------------------- filtry
/** Filtr zbioru: { from, to, shifts:Set, mpk:Set, names:Set, komis:Set, clients:Set, kinds:Set, fams:Set, q:'tekst', onlyNh:bool }. */
export function applyFilter(recs, f = {}) {
  const has = (s) => s && s.size;
  const q = f.q ? nameKey(f.q) : '';
  const act = f.from || f.to || has(f.shifts) || has(f.mpk) || has(f.names) || has(f.komis) || has(f.clients) || has(f.kinds) || has(f.fams) || q || f.onlyNh;
  if (!act) return recs;
  return recs.filter((r) => {
    if (f.from && r.date < f.from) return false; if (f.to && r.date > f.to) return false;
    if (has(f.shifts) && !f.shifts.has(r.shift)) return false; if (has(f.mpk) && !f.mpk.has(r.mpk)) return false; if (has(f.names) && !f.names.has(r.name)) return false;
    if (has(f.komis) && !f.komis.has(r.komis)) return false; if (has(f.clients) && !f.clients.has(r.client)) return false; if (has(f.kinds) && !f.kinds.has(r.kind)) return false; if (has(f.fams) && !f.fams.has(r.fam)) return false;
    if (f.onlyNh && !(r.nh > 0)) return false;
    if (q && !(nameKey(r.op + ' ' + r.komis + ' ' + r.name + ' ' + r.desc + ' ' + r.client + ' ' + r.mpk).includes(q))) return false;
    return true;
  });
}
export const filterActive = (f = {}) => !!(f.from || f.to || (f.shifts && f.shifts.size) || (f.mpk && f.mpk.size) || (f.names && f.names.size) || (f.komis && f.komis.size) || (f.clients && f.clients.size) || (f.kinds && f.kinds.size) || (f.fams && f.fams.size) || f.q || f.onlyNh);
/** Gotowe zakresy dat względem [today] i dostępnych danych [maxDate]. */
export function presetRange(key, maxDate, today) {
  const end = maxDate && maxDate < today ? maxDate : today; const y = Number(end.slice(0, 4)), m = Number(end.slice(5, 7));
  switch (key) {
    case 'all': return { from: '', to: '' };
    case 'm': return { from: `${y}-${pad2(m)}-01`, to: end };
    case 'm1': { const d = m === 1 ? `${y - 1}-12` : `${y}-${pad2(m - 1)}`; return { from: d + '-01', to: addDays(`${y}-${pad2(m)}-01`, -1) }; }
    case 'q': { const q0 = Math.floor((m - 1) / 3) * 3 + 1; return { from: `${y}-${pad2(q0)}-01`, to: end }; }
    case 'y': return { from: `${y}-01-01`, to: end };
    case 'y1': return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    case '90': return { from: addDays(end, -89), to: end };
    case '365': return { from: addDays(end, -364), to: end };
    default: return { from: '', to: '' };
  }
}

// ---------------------------------------------------------------- statystyki
export const sum = (a) => a.reduce((s, x) => s + x, 0);
export const mean = (a) => (a.length ? sum(a) / a.length : 0);
export const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const percentile = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
export const stdev = (a) => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(sum(a.map((x) => (x - m) ** 2)) / (a.length - 1)); };
/** Regresja liniowa y = a + b·x (x = 0…n-1): { a, b, r2 }. */
export function linreg(ys) {
  const n = ys.length; if (n < 2) return { a: ys[0] || 0, b: 0, r2: 0 };
  const xs = ys.map((_, i) => i), mx = mean(xs), my = mean(ys); let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  const b = sxx ? sxy / sxx : 0, a = my - b * mx; return { a, b, r2: sxx && syy ? (sxy * sxy) / (sxx * syy) : 0 };
}
export const movingAvg = (ys, w = 3) => ys.map((_, i) => { const s = Math.max(0, i - w + 1); return mean(ys.slice(s, i + 1)); });
/** Prognoza kolejnych [k] wartości: trend liniowy z ostatnich [window] punktów + indeks sezonowy (jeśli [season] = 12 wartości). */
export function forecast(ys, k = 3, window = 12, season = null, startIdx = 0) {
  const tail = ys.slice(-window), lr = linreg(tail), out = [];
  for (let j = 1; j <= k; j++) { let v = lr.a + lr.b * (tail.length - 1 + j); if (season) v *= season[(startIdx + ys.length - 1 + j) % 12] || 1; out.push(Math.max(0, v)); }
  return out;
}
/** Indeks sezonowy miesięcy (średnia miesiąca / średnia roczna), 12 wartości; [byMonth] – mapa 'RRRR-MM' → wartość. */
export function seasonality(byMonth) {
  const sums = Array(12).fill(0), cnt = Array(12).fill(0);
  for (const [ym, v] of Object.entries(byMonth)) { const m = Number(ym.slice(5, 7)) - 1; sums[m] += v; cnt[m]++; }
  const avgs = sums.map((s, i) => (cnt[i] ? s / cnt[i] : 0)), all = mean(avgs.filter((x, i) => cnt[i]));
  return avgs.map((x, i) => (cnt[i] && all ? x / all : 1));
}
export const cagr = (first, last, years) => (first > 0 && last > 0 && years > 0 ? (Math.pow(last / first, 1 / years) - 1) * 100 : null);
/** Wskaźnik koncentracji Herfindahla-Hirschmana (0–10000) i udział TOP-n. */
export function concentration(values, topN = 5) { const t = sum(values); if (!t) return { hhi: 0, top: 0 }; const s = [...values].sort((a, b) => b - a); return { hhi: Math.round(sum(values.map((v) => (v / t * 100) ** 2))), top: sum(s.slice(0, topN)) / t * 100 }; }
/** Krzywa Pareto: [{ key, value, cum%}] malejąco + liczba pozycji do 80%. */
export function pareto(items) { const s = [...items].sort((a, b) => b.value - a.value), t = sum(s.map((x) => x.value)); let c = 0, n80 = 0; const out = s.map((x, i) => { c += x.value; const p = t ? c / t * 100 : 0; if (!n80 && p >= 80) n80 = i + 1; return { ...x, cum: p }; }); return { items: out, n80, total: t }; }
/** Zmiana procentowa (null przy zerze w bazie). */
export const pctChange = (a, b) => (a ? (b - a) / a * 100 : null);
/** Szereg miesięczny: [{ ym, v }] dla wszystkich miesięcy zakresu (brak = 0). */
export function monthSeries(recs, measure = 'h', months = null, ctx = {}) {
  const g = groupBy(recs, (r) => r.ym), M = MEASURES[measure] || MEASURES.h; let total = 0; for (const r of recs) total += r.h;
  const list = months || (g.size ? monthsRange([...g.keys()].sort()[0], [...g.keys()].sort().slice(-1)[0]) : []);
  return list.map((ym) => ({ ym, v: g.has(ym) ? M.calc(g.get(ym), { total, ...ctx }) : 0 }));
}

// ---------------------------------------------------------------- zestawienia
/** Statystyki zleceń (Komis): jedna linia na zlecenie. */
export function orderStats(recs, { rate = 0 } = {}) {
  const out = [];
  for (const [komis, a] of groupBy(recs, (r) => r.komis)) {
    let h = 0, nh = 0, first = '9999', last = '0000'; const workers = new Set(), mpk = new Map(), days = new Set(), fam = new Map(), shifts = { I: 0, II: 0, III: 0 };
    for (const r of a) { h += r.h; nh += r.nh; if (r.date < first) first = r.date; if (r.date > last) last = r.date; workers.add(r.name); days.add(r.date); mpk.set(r.mpk, (mpk.get(r.mpk) || 0) + r.h); fam.set(r.fam, (fam.get(r.fam) || 0) + r.h); shifts[r.shift] += r.h; }
    const r0 = a[0], top = (m) => [...m.entries()].sort((x, y) => y[1] - x[1])[0];
    const budget = r0.budget || 0, budgetPP = r0.budgetPP || 0;
    out.push({
      komis, kind: r0.kind, client: r0.client, desc: r0.desc, status: r0.status, ky: r0.ky, h, nh, nhPct: h ? nh / h * 100 : 0, n: a.length, workers: workers.size, days: days.size, machines: mpk.size,
      first, last, span: daysBetween(first, last) + 1, topMpk: top(mpk) ? top(mpk)[0] : '', topMpkPct: top(mpk) && h ? top(mpk)[1] / h * 100 : 0, topFam: top(fam) ? top(fam)[0] : '', shifts, budget, budgetPP, masa: r0.masa || 0,
      burn: budget ? h / budget * 100 : null, hPerT: r0.masa ? h / (r0.masa / 1000) : null, cost: h * rate,
    });
  }
  return out;
}
/** Statystyki pracowników. */
export function workerStats(recs) {
  const out = [];
  for (const [name, a] of groupBy(recs, (r) => r.name)) {
    let h = 0, nh = 0, first = '9999', last = '0000'; const days = new Set(), mpk = new Map(), ord = new Map(), shifts = { I: 0, II: 0, III: 0 }, sat = new Set();
    for (const r of a) { h += r.h; nh += r.nh; if (r.date < first) first = r.date; if (r.date > last) last = r.date; days.add(r.date); mpk.set(r.mpk, (mpk.get(r.mpk) || 0) + r.h); ord.set(r.komis, (ord.get(r.komis) || 0) + r.h); shifts[r.shift] += r.h; if (r.dow >= 5) sat.add(r.date); }
    const top = (m) => [...m.entries()].sort((x, y) => y[1] - x[1])[0];
    const dayH = groupBy(a, (r) => r.date); const perDay = [...dayH.values()].map((x) => sum(x.map((r) => r.h)));
    out.push({ name, h, nh, nhPct: h ? nh / h * 100 : 0, n: a.length, days: days.size, perDay: days.size ? h / days.size : 0, orders: ord.size, machines: mpk.size, topMpk: top(mpk) ? top(mpk)[0] : '', topMpkPct: top(mpk) && h ? top(mpk)[1] / h * 100 : 0, topOrder: top(ord) ? top(ord)[0] : '', first, last, shifts, weekendDays: sat.size, maxDay: perDay.length ? Math.max(...perDay) : 0 });
  }
  return out;
}
/** Statystyki maszyn (K_Wew). */
export function machineStats(recs, { capacityPerDay = 8 } = {}) {
  const out = [];
  for (const [mpk, a] of groupBy(recs, (r) => r.mpk)) {
    let h = 0, nh = 0; const workers = new Set(), days = new Set(), ord = new Map(), shifts = { I: 0, II: 0, III: 0 }, fam = new Map(), kwew = a[0].kwew; let first = '9999', last = '0000';
    for (const r of a) { h += r.h; nh += r.nh; workers.add(r.name); days.add(r.date); ord.set(r.komis, (ord.get(r.komis) || 0) + r.h); shifts[r.shift] += r.h; fam.set(r.fam, (fam.get(r.fam) || 0) + r.h); if (r.date < first) first = r.date; if (r.date > last) last = r.date; }
    const top = (m) => [...m.entries()].sort((x, y) => y[1] - x[1])[0];
    out.push({ mpk, kwew, h, nh, nhPct: h ? nh / h * 100 : 0, n: a.length, workers: workers.size, days: days.size, perDay: days.size ? h / days.size : 0, orders: ord.size, shifts, topOrder: top(ord) ? top(ord)[0] : '', topFam: top(fam) ? top(fam)[0] : '', first, last, slots: days.size * capacityPerDay });
  }
  return out;
}
/** Dni robocze (pn–pt) w zakresie. */
export function workDays(from, to) { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) if (dowOf(d) < 5) out.push(d); return out; }

// ---------------------------------------------------------------- jakość danych
/** Raport jakości: lista { code, level:'błąd'|'ostrzeżenie'|'info', title, hint, count, rows:[indeksy rekordów], examples:[tekst] }. */
export function qualityReport(ds, { today = '' } = {}) {
  const recs = ds.recs, issues = [];
  const add = (code, level, title, hint, idx, examples = []) => { if (idx.length || examples.length) issues.push({ code, level, title, hint, count: idx.length || examples.length, rows: idx.slice(0, 5000), all: idx, examples: examples.slice(0, 12) }); };
  // 1. dokładne duplikaty
  const seen = new Map(), dup = [];
  for (const r of recs) { const k = [r.date, r.shift, r.poz, r.name, r.kwew, r.opRaw, r.komisRaw, r.h, r.nh, r.lp].join('|'); if (seen.has(k)) dup.push(r.i); else seen.set(k, r.i); }
  add('dup', 'błąd', 'Powtórzone identyczne wiersze', 'Ta sama linia (data, zmiana, pracownik, operacja, komis, godziny, lp) występuje więcej niż raz – prawdopodobnie podwójny wpis.', dup);
  // 2. warianty nazwisk
  const nv = ds.nameCanon.variants; add('names', 'ostrzeżenie', 'Różne zapisy tego samego nazwiska', 'Analiza łączy je automatycznie (wielkość liter / polskie znaki); popraw je w ustawieniach (aliasy) albo w źródle.', [], nv.map((v) => `${v.canon}  ←  ${v.forms.map((f) => `${f.form} (${f.n})`).join(', ')}`));
  // 3. warianty komisu
  const kv = new Map(); for (const r of recs) { const k = r.komis; const s = kv.get(k) || new Map(); s.set(r.komisRaw, (s.get(r.komisRaw) || 0) + 1); kv.set(k, s); }
  const kvEx = [...kv.entries()].filter(([, s]) => s.size > 1).map(([k, s]) => `${k}  ←  ${[...s.entries()].map(([f, n]) => `„${f}” (${n})`).join(', ')}`);
  add('komisVar', 'info', 'Różne zapisy tego samego zlecenia', 'Wielkość liter i spacje są ujednolicane (np. „w/21/227” = „W/21/227”).', [], kvEx);
  // 4. zlecenia spoza słownika
  const miss = recs.filter((r) => r.status === '(nie ma w słowniku)' && r.kind !== 'Centrum kosztów (MPK)');
  const missBy = groupBy(miss, (r) => r.komis);
  add('notInInf', 'ostrzeżenie', 'Zlecenia bez wpisu w słowniku (arkusz Inf)', 'Brak klienta, opisu, budżetu i masy – uzupełnij słownik zleceń.', miss.map((r) => r.i), [...missBy.entries()].sort((a, b) => sum(b[1].map((r) => r.h)) - sum(a[1].map((r) => r.h))).slice(0, 12).map(([k, a]) => `${k} – ${round2(sum(a.map((r) => r.h)))} h`));
  // 5. K_Wew bez nazwy / puste
  const noK = recs.filter((r) => !r.kwew); add('noKwew', 'błąd', 'Brak K_Wew (maszyny)', 'Wiersz nie jest przypisany do żadnej maszyny.', noK.map((r) => r.i));
  const unk = recs.filter((r) => r.kwew && !ds.mpkMap[r.kwew]); const unkBy = groupBy(unk, (r) => r.kwew); add('unkKwew', 'ostrzeżenie', 'K_Wew spoza listy maszyn', 'Kod nie ma nazwy – dodaj go w ustawieniach modułu.', unk.map((r) => r.i), [...unkBy.entries()].map(([k, a]) => `${k} – ${a.length} wierszy`));
  // 6. nadwyżki godzin na zmianie / w dobie
  const byWS = groupBy(recs, (r) => `${r.name}|${r.date}|${r.shift}`), over = [];
  const ex = [];
  for (const [k, a] of byWS) { const t = sum(a.map((r) => r.h)); if (t > 8.01) { over.push(...a.map((r) => r.i)); if (ex.length < 12) ex.push(`${a[0].name}, ${a[0].date}, zmiana ${a[0].shift}: ${round2(t)} h`); } }
  add('overShift', 'ostrzeżenie', 'Więcej niż 8 h jednego pracownika na jednej zmianie', 'Suma godzin wszystkich operacji pracownika w danej zmianie przekracza 8 (poza nadgodzinami wpisanymi w kolumnie Nh).', over, ex);
  const byWD = groupBy(recs, (r) => `${r.name}|${r.date}`), over2 = [], ex2 = [];
  for (const a of byWD.values()) { const t = sum(a.map((r) => r.h)); if (t > 16.01) { over2.push(...a.map((r) => r.i)); if (ex2.length < 12) ex2.push(`${a[0].name}, ${a[0].date}: ${round2(t)} h`); } }
  add('overDay', 'błąd', 'Więcej niż 16 h jednego pracownika w ciągu dnia', 'Prawdopodobny błąd wpisu (np. ta sama praca na dwóch zmianach).', over2, ex2);
  // 7. godziny podejrzane
  add('hOdd', 'błąd', 'Godziny ≤ 0 lub > 24 w jednym wpisie', '', recs.filter((r) => !(r.h > 0) || r.h > 24).map((r) => r.i));
  add('nhGtH', 'ostrzeżenie', 'Nadgodziny większe niż godziny wpisu', 'Nh powinno mieścić się w h – analiza obcina Nh do h.', recs.filter((r) => r.nhRaw > r.h || false).map((r) => r.i));
  // 8. przyszłość, weekendy
  if (today) add('future', 'błąd', 'Daty w przyszłości', '', recs.filter((r) => r.date > today).map((r) => r.i));
  add('weekend', 'info', 'Praca w soboty i niedziele', 'Informacyjnie – sprawdź, czy mają zezwolenia (Raporty → Zezwolenia).', recs.filter((r) => r.dow >= 5).map((r) => r.i));
  // 9. zlecenia zakończone z godzinami po 60 dniach od ostatniego wpisu
  if (ds.maxDate) {
    const lastBy = new Map(); for (const r of recs) if (!lastBy.has(r.komis) || lastBy.get(r.komis) < r.date) lastBy.set(r.komis, r.date);
    const idx = recs.filter((r) => r.status === 'Zakończone' && daysBetween(r.date, ds.maxDate) < 45 && r.kind !== 'Centrum kosztów (MPK)').map((r) => r.i);
    add('doneActive', 'ostrzeżenie', 'Zlecenia oznaczone „Zakończone” z godzinami w ostatnich 45 dniach', 'Zlecenie mogło zostać otwarte ponownie lub status w słowniku jest nieaktualny.', idx);
  }
  // 10. operacje bez rodziny
  const inne = recs.filter((r) => r.fam === 'Inne'); const inneBy = groupBy(inne, (r) => r.op);
  add('famOther', 'info', 'Operacje nieprzypisane do rodziny', 'Opisy, których pierwsze słowo nie pasuje do żadnej rodziny (najczęstsze poniżej).', inne.map((r) => r.i), [...inneBy.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 12).map(([k, a]) => `${k} (${a.length})`));
  // 11. dni robocze bez wpisów
  if (ds.minDate) {
    const have = new Set(recs.map((r) => r.date)), gaps = workDays(ds.minDate, ds.maxDate).filter((d) => !have.has(d)); const byM = groupBy(gaps.map((d) => ({ d })), (x) => x.d.slice(0, 7));
    add('gaps', 'info', 'Dni robocze (pn–pt) bez żadnego wpisu', 'Święta, urlopy zakładowe albo brakujące raporty.', [], [...byM.entries()].filter(([, a]) => a.length >= 3).slice(0, 12).map(([m, a]) => `${m}: ${a.length} dni (${a.slice(0, 6).map((x) => x.d.slice(8)).join(', ')}${a.length > 6 ? '…' : ''})`));
  }
  // 12. pracownicy z minimalną liczbą wpisów
  const wc = groupBy(recs, (r) => r.name); const rare = [...wc.entries()].filter(([, a]) => a.length <= 3);
  add('rareNames', 'info', 'Nazwiska z co najwyżej 3 wpisami', 'Możliwa literówka albo wykonawca zewnętrzny.', rare.flatMap(([, a]) => a.map((r) => r.i)), rare.slice(0, 12).map(([k, a]) => `${k} (${a.length})`));
  const order = { 'błąd': 0, 'ostrzeżenie': 1, info: 2 };
  return issues.sort((a, b) => order[a.level] - order[b.level] || b.count - a.count);
}

/** Krótkie nazwy problemów do kolumny „Jakość” w Kierownik > Dane. */
export const QUALITY_SHORT = { dup: 'duplikat', notInInf: 'brak w słowniku', noKwew: 'brak K_Wew', unkKwew: 'K_Wew spoza listy', overShift: '> 8 h na zmianie', overDay: '> 16 h w dobie', hOdd: 'godziny ≤ 0 / > 24', nhGtH: 'Nh > h', future: 'data w przyszłości', weekend: 'weekend', doneActive: 'zlecenie zakończone', famOther: 'operacja bez rodziny', rareNames: 'rzadkie nazwisko' };
/** Problemy jakości przypisane do wierszy: Map(indeks wiersza → [{ code, level, short }]) – z raportu [rep] (qualityReport). */
export function rowIssues(rep) {
  const m = new Map();
  for (const it of rep || []) for (const i of it.all || it.rows || []) { const a = m.get(i) || []; if (!a.some((x) => x.code === it.code)) a.push({ code: it.code, level: it.level, short: QUALITY_SHORT[it.code] || it.title }); m.set(i, a); }
  return m;
}
/** Tekst komórki „Jakość”: ⛔ błędy, ⚠ ostrzeżenia, ℹ informacje. */
export const issueText = (a) => (a || []).map((x) => (x.level === 'błąd' ? '⛔ ' : x.level === 'ostrzeżenie' ? '⚠ ' : 'ℹ ') + x.short).join('; ');

// ---------------------------------------------------------------- scalanie przy imporcie i synchronizacji
/** Zastępuje w [existing] (obiekty wierszy) wszystkie wiersze z dni należących do [fresh] i dopisuje [fresh]. */
export function replaceDates(existing, fresh) { const days = new Set(fresh.map((r) => r.date)); return existing.filter((r) => !days.has(r.date)).concat(fresh); }
/** Wiersze zestawienia Raportów (flattenZt) → wiersze historii. */
export const fromZt = (rows) => rows.filter((r) => r.h > 0).map((r) => ({ lp: r.lp, date: r.date, shift: r.shift, poz: r.poz, name: r.name, kwew: r.komis || '', op: r.op || '', komis: r.konto || '', h: r.h, nh: r.nadg || 0 }));

// ---------------------------------------------------------------- eksport tekstowy
const tsvCell = (v) => { const s = String(v ?? ''); return /[\t\n"]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export const toTsv = (rows) => rows.map((r) => r.map(tsvCell).join('\t')).join('\n');
const csvCell = (v) => { const s = String(v ?? ''); return /[;\n"]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export const toCsv = (rows) => '﻿' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n');
export const fmtNum = (x, d = 1) => (x === null || x === undefined || Number.isNaN(x) ? '' : (Math.round(x * 10 ** d) / 10 ** d).toLocaleString('pl-PL', { minimumFractionDigits: 0, maximumFractionDigits: d }));

// ---------------------------------------------------------------- przenoszenie miesięcy z Raportów do archiwum (kier_hist)
/** Raport miesiąca można przenieść do archiwum dopiero po upływie miesiąca: od 1. dnia następnego miesiąca (nie wcześniej). */
export function monthElapsed(ym, todayIso) { const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)); const next = m === 12 ? `${y + 1}-01-01` : `${y}-${pad2(m + 1)}-01`; return todayIso >= next; }
export const firstDayOf = (ym) => `${ym}-01`;
export const lastDayOf = (ym) => { const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)); return `${ym}-${pad2(new Date(Date.UTC(y, m, 0)).getUTCDate())}`; };
/** Klucz identyczności linii historii (jak w kontroli „Powtórzone identyczne wiersze”). */
export const rowKey = (r) => [r.date, r.shift, r.poz, r.name, r.kwew || '', r.op || '', r.komis || '', r.h, r.nh || 0, r.lp || ''].join('|');
/** Linie bez powtórzeń (pierwsze wystąpienie zostaje) + liczba usuniętych. */
export function dedupeRows(rows) { const seen = new Set(), out = []; for (const r of rows) { const k = rowKey(r); if (seen.has(k)) continue; seen.add(k); out.push(r); } return { rows: out, removed: rows.length - out.length }; }
/**
 * Kontrola przed przeniesieniem miesięcy [yms] z Raportów ([incoming]) do archiwum ([archive] = wiersze historii).
 * Zwraca { months: [{ ym, incoming, dupInside (powtórzone linie w raporcie), inArchive (wiersze miesiąca w archiwum), overlapDays (dni, które już są w archiwum i zostaną zastąpione), alreadyIdentical (linie raportu identyczne z archiwalnymi) }], dupInside, ok }.
 */
export function archiveCheck(incoming, archive, yms) {
  const months = yms.map((ym) => {
    const inc = incoming.filter((r) => monthKey(r.date) === ym), arc = archive.filter((r) => monthKey(r.date) === ym);
    const arcKeys = new Set(arc.map(rowKey)), arcDays = new Set(arc.map((r) => r.date)), incDays = new Set(inc.map((r) => r.date));
    return { ym, incoming: inc.length, dupInside: inc.length - dedupeRows(inc).rows.length, inArchive: arc.length, overlapDays: [...incDays].filter((d) => arcDays.has(d)).length, alreadyIdentical: inc.filter((r) => arcKeys.has(rowKey(r))).length };
  });
  return { months, dupInside: months.reduce((a, m) => a + m.dupInside, 0), ok: months.every((m) => m.incoming > 0) };
}

// ---------------------------------------------------------------- pamięć podręczna historii (kier_hist)
// Harmonogram i Kierownik czytają historię tylko z pamięci podręcznej komputera; pobranie z bazy – tylko na żądanie użytkownika GOD albo MASTER
// (poziom w module Kierownik). Dane starsze niż HIST_STALE_DAYS – informacja o aktualizacji (program sam nie pobiera).
export const HIST_STALE_DAYS = 7;
/** Czy poziom modułu Kierownik pozwala pobrać historię do pamięci podręcznej. */
export const canDownloadHistory = (level) => ['god', 'master'].includes(String(level || '').toLowerCase());
/**
 * Stan kopii: [cache] – { rows, at, rev } albo null, [rev] – znacznik zmiany danych z kier_cfg (0/brak – nieznany).
 * Zwraca { has, at, ageDays, stale, newer } – newer: w bazie zapisano zmiany po pobraniu kopii.
 */
export function histCacheState(cache, rev, nowMs = Date.now()) {
  if (!cache || !Array.isArray(cache.rows)) return { has: false, at: null, ageDays: null, stale: false, newer: false };
  const at = Number(cache.at) || 0, ageDays = at ? Math.floor((nowMs - at) / 86400000) : null;
  return { has: true, at: at || null, ageDays, stale: ageDays == null || ageDays >= HIST_STALE_DAYS, newer: !!(rev && cache.rev && Number(rev) > Number(cache.rev)) };
}
/** Opis kopii do paska stanu i komunikatów: „pobrana 03.12.2026 14:05 (7 dni temu) – dane starsze niż tydzień, zaktualizuj”. */
export function histCacheText(s) {
  if (!s || !s.has) return 'brak danych w pamięci podręcznej';
  const d = s.at ? new Date(s.at) : null;
  const when = d ? `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : 'nieznana data';
  const ago = s.ageDays == null ? '' : s.ageDays === 0 ? ' (dziś)' : s.ageDays === 1 ? ' (wczoraj)' : ` (${s.ageDays} dni temu)`;
  return `pobrane ${when}${ago}` + (s.stale ? ' – dane starsze niż tydzień, zaktualizuj' : s.newer ? ' – w bazie są nowsze dane, zaktualizuj' : '');
}
