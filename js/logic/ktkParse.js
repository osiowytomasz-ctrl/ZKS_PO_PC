// Karta technologii i kontroli (KTK, wzór „KartaTechnIKon 8.37”, pliki w katalogu zlecenia „13. Obróbka mechaniczna” › „KTK”) – odczyt nagłówka i operacji.
// Wejście: arkusz w układzie SheetJS (obiekt komórek „A1” → { v, w, h }, „!merges”, „!ref”) – bez biblioteki, testy budują go ręcznie.
// Nagłówek szukany po etykietach (wartość w komórce zaraz za scaloną etykietą): Opracował (E1), Nr (G2), Komis (I2), Klient (K2), Numer Id elementu (N2),
// Nazwa wyrobu (E3), Waga (I3), Nr rysunku (E4), ilość (I4); G1 – długość fragmentu klienta / rysunku w kodzie operacji, H1 = „x” – kody wyłączone w Excelu.
// Operacje: wiersze pod nagłówkiem „Nr oper.” do stopki „Technologię opracował…”: A – nr operacji, B – treść (HTML z formatowaniem), I – stanowisko, M – uwagi.
// Kody QR jak w Excelu (i jak czyta Skaner – registers.js parseDocCode / parseOperCode):
//   dokument: *komis*#nr#^KTK^$nazwa$!rysunek!~id~!@(największy nr operacji / 10)@
//   operacja: *komis*#nr#@nr operacji@^klient[0..G1)^$rysunek[0..G1)$

export const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/\s+/g, ' ').trim();
const col = (c) => { let s = ''; for (c += 1; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + ((c - 1) % 26)) + s; return s; };
const addr = (r, c) => col(c) + (r + 1);
const decodeRef = (ref) => { const m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(String(ref || '')); if (!m) return null; const dc = (s) => [...s].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1; return { r1: +(m[4] || m[2]) - 1, c1: dc(m[3] || m[1]) }; };
const isErr = (t) => /^#(VALUE|REF|N\/A|NAME|DIV\/0)!?/i.test(t);

/** Tekst komórki (wyświetlany, bez \r, bez błędów Excela). */
export function cellText(ws, r, c) { const x = ws[addr(r, c)]; if (!x) return ''; const t = String(x.w ?? x.v ?? '').replace(/\r/g, '').trim(); return isErr(t) ? '' : t; }

/** Komórka z etykietą pasującą do [re] (po norm) w wierszach [from, rows) i pierwszych [cols] kolumnach. */
function findLabel(ws, re, rows = 8, cols = 20, from = 0) {
  for (let r = from; r < rows; r++) for (let c = 0; c < cols; c++) { const t = cellText(ws, r, c); if (t && re.test(norm(t))) return { r, c }; }
  return null;
}
/** Koniec scalenia zaczynającego się w (r, c) – kolumna i wiersz; bez scalenia – ta sama komórka. */
function mergeEnd(ws, r, c) { const m = (ws['!merges'] || []).find((x) => x.s.r === r && x.s.c === c); return m ? { r: m.e.r, c: m.e.c } : { r, c }; }
/** Wartość za etykietą: komórka zaraz za scaloną etykietą (pusta we wzorze – pusta wartość, bez sięgania dalej). */
function valueRight(ws, at) {
  if (!at) return '';
  const e = mergeEnd(ws, at.r, at.c), t = cellText(ws, at.r, e.c + 1);
  return /:\s*$/.test(t) && t.length < 30 ? '' : t;
}

/** Czy arkusz to karta KTK (nagłówek „Nr oper.” i „Treść operacji”). */
export const isKtkSheet = (ws) => !!findLabel(ws, /^nr oper/, 20, 6) && !!findLabel(ws, /^tresc operacji/, 20, 10);

/** Nagłówki tabel operacji („Nr oper.” z „Treść operacji” w tym samym wierszu) w całym arkuszu – każdy to osobna karta (przewodnik). */
function blockHeads(ws) {
  const last = (decodeRef(ws['!ref']) || { r1: 200 }).r1, out = [];
  for (let r = 0; r <= Math.min(last, 5000); r++) for (let c = 0; c < 6; c++) {
    if (!/^nr oper/.test(norm(cellText(ws, r, c)))) continue;
    if (findLabel(ws, /^tresc operacji/, r + 2, 20, r)) out.push({ r, c });
    break;
  }
  return out;
}

/**
 * Karty z arkusza – zwykle jedna, ale przewodnik może mieć kilka kart jedna pod drugą (każda z własnym nagłówkiem i tabelą „Nr oper.”).
 * Karta: { sheet, block (1…), nr, komis, klient, id, nazwa, rysunek, waga, ilosc, opracowal, qrLen, qrOff, docQr, row, ops: [{ nr, text, html, station, notes, row, qr }] }.
 * Dane nagłówka szukane między końcem poprzedniej karty a jej tabelą operacji; brak – jak w poprzedniej karcie arkusza (np. kopia bez nagłówka).
 * [html] – treść operacji z formatowaniem (HTML z SheetJS: cellHTML; tylko do pokazania po oczyszczeniu – views/ktkBrowser.js).
 */
export function parseKtkSheetAll(ws, sheet = '') {
  if (!ws) return [];
  const heads = blockHeads(ws), cards = [];
  let top = 0, prev = null;
  heads.forEach((head, i) => {
    const card = parseBlock(ws, sheet, top, head, heads[i + 1] ? heads[i + 1].r : Infinity, prev);
    card.block = i + 1; cards.push(card); prev = card;
    top = card.end + 1;
  });
  return cards;
}

/** Pierwsza karta arkusza albo null (zgodność). */
export function parseKtkSheet(ws, sheet = '') { return parseKtkSheetAll(ws, sheet)[0] || null; }

function parseBlock(ws, sheet, top, head, nextHead, prev) {
  const get = (re, k) => { const v = valueRight(ws, findLabel(ws, re, head.r, 20, top)); return v || (prev ? prev[k] : ''); };
  const card = {
    sheet, row: top + 1, opracowal: get(/^opracowal/, 'opracowal'), nr: get(/^nr:?$/, 'nr'), komis: get(/^komis/, 'komis'), klient: get(/^klient/, 'klient'), id: get(/^numer id/, 'id'),
    nazwa: get(/^nazwa wyrobu/, 'nazwa'), waga: get(/^waga/, 'waga'), rysunek: get(/^nr rysunku/, 'rysunek'), ilosc: get(/^ilosc/, 'ilosc'),
  };
  const len = Number((ws.G1 && ws.G1.v) ?? 10); card.qrLen = Number.isFinite(len) && len > 0 ? Math.round(len) : 10;
  card.qrOff = norm(cellText(ws, 0, 7)) === 'x';
  const hb = mergeEnd(ws, head.r, head.c), hr = head.r;
  const hcol = (re, d) => { for (let c = 0; c < 20; c++) for (let r = hr; r <= hb.r; r++) if (re.test(norm(cellText(ws, r, c)))) return c; return d; };
  const cText = hcol(/^tresc operacji/, 1), cSt = hcol(/stanowisko/, 8), cNotes = hcol(/^uwagi/, 12);
  const last = (decodeRef(ws['!ref']) || { r1: 200 }).r1;
  const ops = [];
  let end = Math.min(last, hb.r + 400, nextHead - 1);
  for (let r = hb.r + 1; r <= Math.min(last, hb.r + 400, nextHead - 1); r++) {
    const a = cellText(ws, r, head.c);
    if (/.opracowal/.test(norm(a))) { end = r; break; }   // nie „Opracował:” z nagłówka następnej karty   // stopka „Technologię opracował…”
    const x = ws[addr(r, cText)], text = cellText(ws, r, cText);
    if (!text) continue;
    const nrV = ws[addr(r, head.c)], nr = nrV && typeof nrV.v === 'number' ? nrV.v : Number(a) || (r - hb.r) * 10;
    ops.push({ nr, text, html: (x && typeof x.h === 'string' && x.h) || '', station: cellText(ws, r, cSt), notes: cellText(ws, r, cNotes), row: r + 1 });
  }
  card.ops = ops;
  Object.defineProperty(card, 'end', { value: end, enumerable: false });   // ostatni wiersz karty (do szukania następnej) – nie trafia do bazy
  const t = (s) => String(s ?? '').trim();
  const maxOp = ops.reduce((m, o) => Math.max(m, Number(o.nr) || 0), 0);
  card.docQr = `*${t(card.komis)}*#${t(card.nr)}#^KTK^$${t(card.nazwa)}$!${t(card.rysunek)}!~${t(card.id)}~!@${maxOp / 10}@`;
  for (const o of ops) o.qr = `*${t(card.komis)}*#${t(card.nr)}#@${o.nr}@^${t(card.klient).slice(0, card.qrLen)}^$${t(card.rysunek).slice(0, card.qrLen)}$`;
  return card;
}

/**
 * Wszystkie karty skoroszytu: przewodnik może mieć kilka kart – w osobnych arkuszach albo jedna pod drugą w arkuszu.
 * Każda karta dostaje [idx] (1…) i [of] (liczba kart w pliku). [book] – { SheetNames, Sheets } z SheetJS.
 */
export function parseKtkBook(book) {
  const cards = (book.SheetNames || []).flatMap((n) => parseKtkSheetAll(book.Sheets[n], n));
  cards.forEach((c, i) => { c.idx = i + 1; c.of = cards.length; });
  return cards;
}

/** Opis karty w pliku: „karta 2 z 3 · arkusz KTK_2 (2. w arkuszu)”. */
export function cardLabel(c) {
  if (!c) return '';
  return [c.of > 1 ? `karta ${c.idx} z ${c.of}` : 'karta 1 z 1', c.sheet ? 'arkusz ' + c.sheet + (c.block > 1 ? ` (${c.block}. w arkuszu)` : '') : ''].filter(Boolean).join(' · ');
}

/** Katalog „13. Obróbka mechaniczna” (numer 13 i „obróbka” w nazwie). */
export const isMachDir = (name) => /^13[\s._-]/.test(norm(name)) && /obrobk/.test(norm(name));
/** Katalog „KTK”. */
export const isKtkDir = (name) => /^(\d+[\s._-]*)?ktk\b/.test(norm(name));
/** Plik karty (Excel, bez „~$”). */
export const isKtkFile = (name) => !/^~\$/.test(name) && /\.(xlsx|xlsm|xls)$/i.test(name);

// ---------- wyszukanie karty operacji w bazie KTK („🔎 Znajdź w przewodniku”) ----------
const nk = (x) => String(x ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '').replace(/^0+/, '');
/** Karty bazy [base] (Baza_KTK.json) dla komisu [komis] i nr KTK [ktk] – porównanie bez znaków, spacji i zer wiodących („26/901” = „26-901”, „P-12” = „p12”);
 * komis karty: pole karty, a gdy brak – z nazwy katalogu zlecenia ([komisOf](karta)). Wynik: { hits, ofKomis } – ofKomis: wszystkie karty komisu. */
export function findKtkCards(base, komis, ktk, komisOf = (c) => c.komis || c.dir) {
  const ofKomis = ((base && base.items) || []).filter((c) => nk(komisOf(c)) === nk(komis));
  return { hits: ofKomis.filter((c) => nk(c.nr) === nk(ktk)), ofKomis };
}
