// Mistrz PO – model arkusza „Mistrz_PO” w programie. W bazie są tylko dane WPISYWANE (kolumny bez formuł);
// kolumny liczone w arkuszu (formuły) liczy program – funkcje compute* odpowiadają formułom arkusza 1:1 (opis przy każdej kolumnie).
// Wiersz w programie: { row: numer wiersza w arkuszu, v: { A: …, B: … } } – tylko kolumny wpisywane; wynik compute*: { A…, K…, … }.

/** Zakładki arkusza obsługiwane przez moduł (kolejność jak w pliku). input – kolumny wpisywane; calc – kolumny liczone (tytuł, opis formuły). */
export const SHEETS = [
  { key: 'ops', name: 'Rejestr operacji', title: 'Rejestr operacji z przewodnika', first: 3, input: 'ABCDEFGHIJ',
    head: { A: 'Data', B: 'Godz.', C: 'Komis', D: 'Ktk', E: 'Oper', F: 'Klient', G: 'nr rysunku', H: 'Operator', I: 'Status', J: 'Uwagi' },
    calc: { K: ['status g', 'Stan operacji (komis, Ktk, oper): Koniec > W toku > Start; pusty dla „Usunięta”'],
      L: ['zak. oper.', 'Dla oper. 10 ze statusem Koniec: liczba wpisów „Koniec” dla komisu i Ktk'],
      M: ['postęp dok.', 'Postęp z Rejestru dokumentacji (komis + Ktk) albo „Brak dokumentu”'],
      O: ['klucz', 'Komis + Ktk'],
      P: ['status dok.', 'Status z Rejestru dokumentacji (zrobione / ilość operacji)'] } },
  { key: 'docs', name: 'Rejestr dokumentacji', title: 'Rejestr dokumentacji', first: 3, input: 'ABCDEFGHIJ',
    head: { A: 'Data', B: 'godz', C: 'komis', D: 'nr dok', E: 'rodz', F: 'nazwa', G: 'rys', H: 'id', I: 'ilość oper', J: 'rejestrujący' },
    calc: { K: ['Status', 'Zakończone operacje / ilość operacji (z Rejestru operacji, a gdy brak – z Archiwum: „Ar :”)'],
      L: ['klucz', 'Komis + nr dok'],
      M: ['Stat2', 'Postęp: zakończone operacje / ilość operacji'],
      N: ['start obróbki', 'Data i godzina „Start” operacji 10'],
      O: ['czas [h]', 'Koniec obróbki − start obróbki, w godzinach'],
      P: ['Koniec obróbki', 'Data i godzina „Koniec” ostatniej operacji (ilość oper × 10)'] } },
  { key: 'dreg', name: 'Rejestr detali', title: 'Rejestr detali', first: 3, input: 'ABCDEFGH',
    head: { A: 'Data', B: 'G.', C: 'Komis', D: 'nr rysunku', E: 'nr detalu', F: 'kpl.', G: 'szt', H: 'Operator' },
    calc: {} },   // bez kolumn liczonych: sztuki zlicza program i zapisuje w Liście detali (kolumna „szt zrobione”)
  { key: 'dlist', name: 'Lista detali', title: 'Detale', first: 3, input: 'ABCDEFGOP', order: 'ABCDEFGHPLO',
    head: { A: 'lp.', B: 'Komis (xx/yyy)', C: 'Nazwa elementu', D: 'nr rysunku', E: 'nr poz.', F: 'kpl/partia', G: 'szt x kpl', O: 'Uwagi', P: 'szt zrobione' },
    calc: { H: ['qr-code', 'Kod QR detalu (gdy wszystkie pola B–G są wypełnione)'],
      L: ['postęp', 'szt zrobione / szt x kpl'] } },
  { key: 'zkom', name: 'Z.kom', title: 'Komisy', first: 2, input: 'ABCDEFGHI',
    head: { A: 'Status', B: 'Komis', C: 'Uwagi kierownik/mistrza/techno', D: 'Stanowisko', E: 'czy w harmonogramie', F: 'Klient', G: 'Temat', H: 'Termin', I: 'Status' },
    calc: {}, aCalc: true },
  { key: 'opsArch', name: 'Archiwum operacji', title: 'Archiwum operacji', first: 3, input: 'ABCDEFGHIJ', archive: true,
    head: { A: 'Data', B: 'Godz.', C: 'Komis', D: 'Ktk', E: 'Oper', F: 'Klient', G: 'nr rysunku', H: 'Operator', I: 'Status', J: 'Uwagi' },
    calc: { K: ['liczba oper', 'Dla oper. 10 ze statusem Koniec: liczba wpisów „Koniec” dla komisu i Ktk'] } },
  { key: 'docsArch', name: 'Ar. dok', title: 'Archiwum dokumentacji', first: 3, input: 'ABCDEFGHIJ', archive: true,
    head: { A: 'Data', B: 'godz', C: 'komis', D: 'nr dok', E: 'rodz', F: 'nazwa', G: 'rys', H: 'id', I: 'ilość oper', J: 'rejestrujący' },
    calc: { K: ['Status', 'jak w Rejestrze dokumentacji'], L: ['klucz', 'Komis + nr dok'], M: ['Stat2', 'Postęp'], N: ['start obróbki', 'Start operacji 10'],
      O: ['czas [h]', 'Koniec − start, w godzinach'], P: ['Koniec obróbki', 'Koniec ostatniej operacji'] } },
  { key: 'dlistArch', name: 'Archiwum Lista detali', title: 'Lista detali – archiwum', first: 3, input: 'ABCDEFGOP', order: 'ABCDEFGHPLO', archive: true,
    head: { A: 'lp.', B: 'Komis (xx/yyy)', C: 'Nazwa elementu', D: 'nr rysunku', E: 'nr poz.', F: 'kpl/partia', G: 'szt x kpl', O: 'Uwagi', P: 'szt zrobione' },
    calc: { H: ['qr-code', 'Kod QR detalu (gdy wszystkie pola B–G są wypełnione)'],
      L: ['postęp', 'szt zrobione / szt x kpl'] } },
];
export const sheetByKey = (k) => SHEETS.find((s) => s.key === k);

/**
 * Menu modułu Mistrz: przyciski główne (w nagłówku) i podrzędne (pod nagłówkiem, tam gdzie dawniej były zakładki).
 * „Dane Pracowników” otwiera moduł Kompetencje ([module]); pozostałe grupy pokazują zakładki arkusza (key z SHEETS).
 * [color] – kolor przycisku grupy (i jej przycisków podrzędnych); tekst czarny albo biały wg jasności (contrastColor).
 */
export const MENU = [
  { key: 'raporty', label: 'Raporty', module: 'raporty', color: '#f5c518' },   // pierwszy; domyślny po wejściu do Mistrza – obstawa, karty pracy, zestawienie, zezwolenia
  { key: 'dane', label: 'Dane Pracowników', module: 'kompetencje', color: '#f7941d' },
  { key: 'ktk', label: 'Rejestr KTK', color: '#26c6da', tabs: [['ops', 'Rejestr operacji'], ['docs', 'Rejestr dokumentacji']] },
  { key: 'detali', label: 'Rejestr Detali', color: '#2e9e44', tabs: [['dlist', 'Lista detali'], ['dreg', 'Rejestr detali']] },
  { key: 'archiwa', label: 'Archiwa', color: '#4a4a4a', tabs: [['opsArch', 'Archiwum rejestru operacji'], ['docsArch', 'Archiwum rejestru dokumentacji'], ['dlistArch', 'Archiwum rejestru detali']] },
];
/** Zakładka arkusza dostępna w menu (Z.kom nie ma przycisku). */
export const tabInMenu = (tab) => MENU.some((g) => g.tabs && g.tabs.some(([k]) => k === tab));
/** Grupa menu zawierająca zakładkę [tab] (domyślnie pierwsza grupa z zakładkami). */
export const groupOfTab = (tab) => (MENU.find((g) => g.tabs && g.tabs.some(([k]) => k === tab)) || MENU.find((g) => g.tabs)).key;

/** Kolumny zakładki w kolejności liter (wpisywane i liczone) – jak w pliku. */
export function sheetColumns(sh) {
  const all = [...new Set([...sh.input, ...Object.keys(sh.calc)])];
  const letters = sh.order ? [...sh.order].filter((L) => all.includes(L)) : all.sort((a, b) => colNum(a) - colNum(b));   // order – własna kolejność kolumn
  return letters.map((L) => (sh.calc[L] ? { key: L, title: sh.calc[L][0], full: `${L}: ${sh.calc[L][1]} (liczy program)`, calc: true } : { key: L, title: sh.head[L] || L, full: `${L}: ${sh.head[L] || ''} (wpisywane)` }));
}
export const colNum = (L) => { let n = 0; for (const ch of L) n = n * 26 + ch.charCodeAt(0) - 64; return n; };
export const colLetter = (n) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

// ---------- wartości (porównania jak w Arkuszach: tekst bez rozróżniania wielkości liter, liczba = tekst liczby) ----------
const s = (v) => (v === null || v === undefined ? '' : String(v));
/** Klucz porównania: '10' i 10 są równe, 'Koniec' = 'koniec'. */
export const eq = (v) => s(v).trim().toLowerCase();
export const num = (v) => { if (typeof v === 'number') return v; const t = s(v).trim().replace(',', '.'); return t === '' ? NaN : Number(t); };
const empty = (v) => s(v).trim() === '';

/** Data i godzina z kolumn A (rrrr-mm-dd) i B (gg:mm) → milisekundy UTC (do różnicy w godzinach) albo null. */
export function stamp(a, b) {
  const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(s(a)); if (!d) return null;
  const t = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s(b)) || /\s(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s(a));
  return Date.UTC(+d[1], +d[2] - 1, +d[3], t ? +t[1] : 0, t ? +t[2] : 0, t && t[3] ? +t[3] : 0);
}
export const fmtStamp = (ms) => { if (ms === null || ms === undefined || ms === '') return ''; const d = new Date(ms); const p = (n) => String(n).padStart(2, '0'); return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`; };

/** Wartość do wyświetlenia: daty rrrr-mm-dd → dd.mm.rrrr; liczby – z przecinkiem. */
export function display(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100).replace('.', ',');
  const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}:\d{2})(?::\d{2})?)?$/.exec(v);
  if (m) return `${m[3]}.${m[2]}.${m[1]}${m[4] ? ' ' + m[4] : ''}`;
  const t = /^(\d{2}:\d{2}):\d{2}$/.exec(v);
  return t ? t[1] : String(v);
}
export const pct = (x) => (x === '' || x === null || x === undefined || !Number.isFinite(x) ? '' : `${Math.round(x * 100)}%`);

// ---------- obliczenia ----------
const key2 = (...v) => v.map(eq).join('\u0001');
/**
 * Luźny klucz numeru detalu. Arkusz Google zamienia wpisy skanera na daty: „2.1.4” → 2002-01-04 (r.m.d), „06-01” → 06-01 bieżącego
 * roku (m-d), a „2,3” na liczbę 2.3, „0001634638” na 1634638 – mimo to formuły łączą je z Listą detali. Tu tak samo: data i taki tekst dają klucz „miesiąc-dzień”.
 */
export function looseKey(v) {
  const t = eq(v), p2 = (x) => String(+x).padStart(2, '0');
  const md = (m, d) => (+m >= 1 && +m <= 12 && +d >= 1 && +d <= 31 ? `md:${p2(m)}-${p2(d)}` : null);
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (m) return md(m[2], m[3]) || t;
  m = /^(\d{1,4})[./-](\d{1,2})[./-](\d{1,2})$/.exec(t);
  if (m) return md(m[2], m[3]) || t;
  m = /^(\d{1,2})[-/](\d{1,2})$/.exec(t);
  if (m) return md(m[1], m[2]) || t;
  // liczba zapisana jako tekst („0001634638”, „2,3”) = ta sama liczba (SUMIFS w arkuszu porównuje liczbowo)
  const n = t.replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(n) && n.length < 16 ? String(Number(n)) : t;
}
const dkey = (...v) => v.map(looseKey).join('\u0001');

/** Zakończone operacje (komis + Ktk) z rejestru i archiwum razem: liczba różnych numerów operacji ze statusem „Koniec”. */
function doneCount(lists) {
  const seen = new Map();
  for (const list of lists) for (const { v } of list || []) {
    if (eq(v.I) !== 'koniec') continue;
    const k = key2(v.C, v.D); let set = seen.get(k);
    if (!set) { set = new Set(); seen.set(k, set); }
    const e = num(v.E); set.add(Number.isFinite(e) ? String(e) : eq(v.E));   // „10” i 10 – ta sama operacja
  }
  const out = new Map(); for (const [k, set] of seen) out.set(k, set.size);
  return out;
}
/** Najniższy numer zakończonej operacji (komis + Ktk) z obu list – zwykle 10; przy nim kolumna „zak. oper.”. */
function firstDone(lists) {
  const out = new Map();
  for (const list of lists) for (const { v } of list || []) {
    const e = num(v.E);
    if (eq(v.I) !== 'koniec' || !Number.isFinite(e)) continue;
    const k = key2(v.C, v.D);
    if (!out.has(k) || e < out.get(k)) out.set(k, e);
  }
  return out;
}

/**
 * Oznaczenia operacji przewodnika (komis + Ktk) z rejestru i archiwum razem (wpisy „Usunięta” się nie liczą):
 *  noStart – brak operacji startowej (nr 10) – „!” przy operacji (Rejestr operacji, archiwum, Tablica);
 *  skip – pominięte numery tuż przed tą operacją (co 10, od 20 w górę; np. przy 130 brak 100, 110, 120) – fioletowy kwadracik.
 * Zwraca funkcję v → { noStart, skip: [numery malejąco] }.
 */
export function opMarks(ops = [], opsArch = []) {
  const present = new Map(), starts = new Map();   // starts: klucz → Map(numer → najwcześniejszy „Start”)
  for (const list of [ops, opsArch]) for (const { v } of list || []) {
    if (eq(v.I) === 'usunięta' || empty(v.C)) continue;
    const k = key2(v.C, v.D); let set = present.get(k);
    if (!set) { set = new Set(); present.set(k, set); }
    const e = num(v.E); if (!Number.isFinite(e)) continue;
    set.add(e);
    const t = eq(v.I) === 'start' ? stamp(v.A, v.B) : null;
    if (t != null) { let m = starts.get(k); if (!m) { m = new Map(); starts.set(k, m); } if (!m.has(e) || t < m.get(e)) m.set(e, t); }
  }
  return (v) => {
    const k = key2(v.C, v.D), set = present.get(k), e = num(v.E);
    if (!set || !Number.isFinite(e)) return { noStart: false, skip: [], late: null };
    const skip = [];
    if (e % 10 === 0) for (let m = e - 10; m >= 20 && !set.has(m); m -= 10) skip.push(m);
    // operacja 10 wystartowała później niż któraś z kolejnych operacji (zegarek z „!”): late = { op, at: start 10, other: start tamtej }
    let late = null;
    const m = e === 10 ? starts.get(k) : null, t10 = m ? m.get(10) : undefined;
    if (t10 !== undefined) for (const [op, t] of m) if (op > 10 && t < t10 && (!late || t < late.other)) late = { op, at: t10, other: t };
    return { noStart: !set.has(10), skip, late };
  };
}
/**
 * Luka po operacji (kolor magenta w kolumnie „Oper”) – jak w POSORTOWANYM arkuszu (komis, Ktk, numer, czas), niezależnie od kolejności wyświetlania:
 * dostaje ją ostatni (najpóźniejszy) wpis operacji e, gdy w przewodniku nie ma operacji e+10, a są wyższe numery. [lists] – rejestr i archiwum.
 * Zwraca zbiór wierszy (obiektów { row, v } z [rows]) z luką.
 */
export function gapRows(rows = [], other = []) {
  const present = new Map();
  for (const list of [rows, other]) for (const { v } of list || []) {
    if (eq(v.I) === 'usunięta' || empty(v.C)) continue;
    const k = key2(v.C, v.D), e = num(v.E); if (!Number.isFinite(e)) continue;
    let x = present.get(k); if (!x) { x = { set: new Set(), max: -Infinity }; present.set(k, x); }
    x.set.add(e); if (e > x.max) x.max = e;
  }
  const last = new Map();   // klucz + numer → najpóźniejszy wpis (czas, potem numer wiersza)
  for (const r of rows || []) {
    const v = r.v; if (eq(v.I) === 'usunięta' || empty(v.C)) continue;
    const k = key2(v.C, v.D), e = num(v.E), x = present.get(k);
    if (!x || !Number.isFinite(e) || e % 10 !== 0 || x.set.has(e + 10) || e >= x.max) continue;
    const ke = k + '\u0001' + e, t = stamp(v.A, v.B) ?? -Infinity, cur = last.get(ke);
    if (!cur || t > cur.t || (t === cur.t && r.row > cur.r.row)) last.set(ke, { r, t });
  }
  return new Set([...last.values()].map((x) => x.r));
}

/** Opis oznaczeń do podpowiedzi. */
export const lateText = (l) => (l ? `Start operacji 10 (${fmtStamp(l.at)}) jest późniejszy niż start operacji ${l.op} (${fmtStamp(l.other)})` : '');
export const opMarksText = (m) => [m && m.noStart ? 'Brak operacji startowej (10) w tym przewodniku' : '', m && m.late ? lateText(m.late) : '', m && m.skip && m.skip.length ? 'Pominięto operację: ' + m.skip.slice().reverse().join(', ') : ''].filter(Boolean).join('\n');

/**
 * Rejestr operacji (oraz Archiwum operacji – kolumna K jak L). [docsCalc] – wyniki computeDocs (kolumny K, M) do M i P (Rejestr dokumentacji i Ar. dok).
 * [other] – druga lista operacji (dla rejestru: archiwum, dla archiwum: rejestr): stan operacji i liczba zakończonych liczone z obu
 * (część operacji komisu może być już w archiwum, a reszta w rejestrze – kontakt się nie urywa).
 */
export function computeOps(rows, docsCalc = [], archive = false, other = []) {
  const koniec = doneCount([rows, other]), first = firstDone([rows, other]), state = new Map();
  for (const { v } of [...rows, ...(other || [])]) {
    const st = eq(v.I);
    const k3 = key2(v.C, v.D, v.E), cur = state.get(k3) || 0;
    const rank = st === 'koniec' ? 3 : st === 'w toku' ? 2 : st === 'start' ? 1 : 0;
    if (rank > cur) state.set(k3, rank);
  }
  // dokument przewodnika: komis + nr dok porównywane osobno (bez spacji na brzegach, wielkość liter bez znaczenia) – dawniej sklejony tekst
  // „komis+Ktk”: spacja na końcu komisu albo przy numerze w jednym z rejestrów dawała fałszywy „Brak dokumentu”
  const docIdx = new Map();
  for (const d of docsCalc) { if (empty(d.C) || empty(d.D)) continue; const k = key2(d.C, d.D); if (!docIdx.has(k)) docIdx.set(k, d); }
  const marks = opMarks(rows, other), gaps = gapRows(rows, other);
  return rows.map((rowObj) => {
    const { v } = rowObj, gapAfter = gaps.has(rowObj);
    const mk = marks(v);   // _noStart / _skip – tylko do wyświetlenia („!” i fioletowy kwadracik przy numerze operacji)
    // liczba zakończonych przy pierwszej zakończonej operacji (oper. 10, a gdy jej nie zeskanowano – najniższy zakończony numer)
    const L = eq(v.I) === 'koniec' && num(v.E) === first.get(key2(v.C, v.D)) ? koniec.get(key2(v.C, v.D)) || 0 : (archive ? '' : 0);
    if (archive) return { ...v, K: L, _noStart: mk.noStart, _skip: mk.skip, _late: mk.late, _gap: gapAfter };
    const K = eq(v.I) === 'usunięta' ? '' : ['', 'Start', 'W toku', 'Koniec'][state.get(key2(v.C, v.D, v.E)) || 0];
    const O = s(v.C) + s(v.D), d = docIdx.get(key2(v.C, v.D));
    return { ...v, K, L, M: d ? d.M : (empty(v.C) ? '' : 'Brak dokumentu'), O, P: d ? d.K : '', _noStart: mk.noStart, _skip: mk.skip, _late: mk.late, _gap: gapAfter };
  });
}

/**
 * Rejestr dokumentacji (i Ar. dok): K status „x / ilość”, L klucz, M postęp, N start, O godziny, P koniec – z operacji i archiwum operacji RAZEM:
 * x = różne numery operacji zakończone w rejestrze lub w archiwum (dowolne numery – nie trzeba oper. 10); „Ar :” – zakończone są już tylko w archiwum.
 * N – start oper. 10, a gdy jej nie zeskanowano – najwcześniejszy start dowolnej operacji. P – koniec oper. ilość×10, a gdy jej nie ma,
 * a wszystkie operacje są zakończone (x ≥ ilość) – ostatni koniec.
 * (Formuła arkusza liczyła postęp dopiero po zakończeniu oper. 10 i brała albo rejestr, albo archiwum – przewodnik bez zeskanowanej
 * oper. 10 pokazywał „0 / n” mimo zakończonych operacji.)
 */
export function computeDocs(rows, ops, opsArch) {
  const index = (list) => {
    const done = new Set(), start = new Map(), startAny = new Map(), end = new Map(), last = new Map();
    for (const { v } of list) {
      const k = key2(v.C, v.D), e = num(v.E), st = eq(v.I), t = stamp(v.A, v.B);
      if (st === 'koniec') {
        done.add(k);
        const ek = k + '\u0001' + e; if (!end.has(ek)) end.set(ek, t);
        if (t != null && (!last.has(k) || t > last.get(k))) last.set(k, t);
      }
      if (st === 'start') {
        if (e === 10 && !start.has(k)) start.set(k, t);
        if (t != null && (!startAny.has(k) || t < startAny.get(k))) startAny.set(k, t);
      }
    }
    return { done, start, startAny, end, last };
  };
  const nums = opNumbers([ops, opsArch]);
  const a = index(ops || []), b = index(opsArch || []), both = doneCount([ops, opsArch]);
  const pick = (m, k) => (a[m].has(k) ? a[m].get(k) : b[m].has(k) ? b[m].get(k) : '');
  const minOf = (m, k) => { const x = [a, b].filter((q) => q[m].has(k)).map((q) => q[m].get(k)); return x.length ? Math.min(...x) : ''; };
  const maxOf = (m, k) => { const x = [a, b].filter((q) => q[m].has(k)).map((q) => q[m].get(k)); return x.length ? Math.max(...x) : ''; };
  return rows.map(({ v }) => {
    const k = key2(v.C, v.D), L = s(v.C) + s(v.D), ok = !empty(v.C) && !empty(v.D) && !empty(v.I), n = num(v.I);
    let K = '', M = '';
    if (ok) {
      if (a.done.has(k) || b.done.has(k)) {
        const x = both.get(k) || 0;
        K = `${a.done.has(k) ? '' : 'Ar :'}${x} / ${s(v.I)}`; M = Number.isFinite(n) && n ? x / n : 0;
      } else { K = `0 / ${s(v.I)}`; M = 0; }
    }
    const N = pick('start', k) !== '' ? pick('start', k) : minOf('startAny', k);
    const ek = k + '\u0001' + (Number.isFinite(n) ? n * 10 : NaN);
    let P = pick('end', ek);
    if (P === '' && ok && Number.isFinite(n) && n > 0 && (both.get(k) || 0) >= n) P = maxOf('last', k);
    const O = P === '' || P === null || N === '' || N === null ? '' : (P - N) / 3600000;
    // braki: numery 10…ilość×10 bez żadnego wpisu (_missing) i z wpisem, ale bez „Koniec” (_open) – podpowiedź w kolumnie Status, pytania przy archiwizacji
    const g = ok ? opGaps(n, nums.get(k)) : { missing: [], open: [] };
    return { ...v, K, L, M, N, O, P, _missing: g.missing, _open: g.open };
  });
}

/** Numery operacji przewodnika (komis + Ktk) z list: klucz → { seen: numery z wpisem (bez „Usunięta”), done: numery z „Koniec” }. */
function opNumbers(lists) {
  const out = new Map();
  for (const list of lists) for (const { v } of list || []) {
    const st = eq(v.I), e = num(v.E);
    if (st === 'usunięta' || empty(v.C) || !Number.isFinite(e)) continue;
    const k = key2(v.C, v.D); let x = out.get(k);
    if (!x) { x = { seen: new Set(), done: new Set() }; out.set(k, x); }
    x.seen.add(e); if (st === 'koniec') x.done.add(e);
  }
  return out;
}
/** Braki operacji dokumentu o [n] operacjach (numery 10, 20, … n×10): missing – bez wpisu, open – rozpoczęte, niezakończone. */
function opGaps(n, x) {
  const missing = [], open = [];
  if (!Number.isFinite(n) || n <= 0 || n > 1000) return { missing, open };
  for (let e = 10; e <= n * 10; e += 10) {
    if (x && x.done.has(e)) continue;
    if (x && x.seen.has(e)) open.push(e); else missing.push(e);
  }
  return { missing, open };
}
/** Numery operacji jako zakresy: [20, 40, 50, 60, 70, 80, 100, 110] → „20, 40, 50-80, 100, 110” (co najmniej trzy kolejne numery co 10 – zakres). */
export function opRanges(list = []) {
  const a = [...new Set(list)].sort((x, y) => x - y), out = [];
  for (let i = 0; i < a.length;) {
    let j = i; while (j + 1 < a.length && a[j + 1] === a[j] + 10) j++;
    if (j - i >= 2) out.push(`${a[i]}-${a[j]}`); else for (let q = i; q <= j; q++) out.push(String(a[q]));
    i = j + 1;
  }
  return out.join(', ');
}
/** Opis braków dokumentu (wynik computeDocs): „Brak operacji: 20, 40, 50-80” i „Niezakończone: 30” (pusty – komplet). */
export const docGapsText = (d) => [d && d._missing && d._missing.length ? 'Brak operacji: ' + opRanges(d._missing) : '',
  d && d._open && d._open.length ? 'Niezakończone: ' + opRanges(d._open) : ''].filter(Boolean).join('; ');
/** Luka w środku: brakuje numeru niższego od najwyższego zeskanowanego (pominięta operacja) – znak ⚠ w kolumnie Status. */
export function docHasHole(d) {
  const n = num(d && d.I), miss = new Set((d && d._missing) || []);
  if (!miss.size || !Number.isFinite(n)) return false;
  let top = 0; for (let e = 10; e <= n * 10; e += 10) if (!miss.has(e)) top = e;
  return [...miss].some((e) => e < top);
}

/**
 * Archiwizacja dokumentów (toArchive) albo przywrócenie z archiwum: wybrane wiersze dokumentów ([rowNums] – numery wierszy w Rejestrze dokumentacji
 * albo w Ar. dok) oraz wszystkie wpisy operacji ich przewodników (komis + nr dok = komis + Ktk) z Rejestru operacji (albo z Archiwum operacji).
 * Wynik: [{ from, to, rows: [{ row, v, doc }] }] – do planMove.
 */
export function docMoves(data, rowNums, toArchive = true) {
  const [df, dt, of, ot] = toArchive ? ['docs', 'docsArch', 'ops', 'opsArch'] : ['docsArch', 'docs', 'opsArch', 'ops'];
  const want = new Set(rowNums), docs = (data[df] || []).filter((r) => want.has(r.row));
  const keys = new Set(docs.filter((r) => !empty(r.v.C)).map((r) => key2(r.v.C, r.v.D)));
  const ops = (data[of] || []).filter((r) => keys.has(key2(r.v.C, r.v.D)));
  return [{ from: df, to: dt, rows: docs }, { from: of, to: ot, rows: ops }];
}

/**
 * Plan przeniesienia wierszy między zakładkami w bazie (mp_rows): wiersze dopisywane na końcu zakładki docelowej (kolejne numery, w kolejności źródła),
 * do ostatniej paczki z wolnym miejscem albo do nowej; w źródle usuwane. [meta] – mp_meta/main (liczniki rows, n).
 * Wynik: { chunks: Map id → { k, set: { wiersz: v }, del: [wiersze] }, counts: { klucz: { rows, n } }, moved: [{ from, to, row, newRow }] }.
 */
export function planMove(data, meta, moves, chunk = 300) {
  const chunks = new Map(), counts = {}, moved = [];
  const ch = (id, k) => { let x = chunks.get(id); if (!x) { x = { k, set: {}, del: [], expect: {} }; chunks.set(id, x); } return x; };
  const len = {}; const lenOf = (k) => (len[k] ?? (len[k] = (data[k] || []).length));
  const tail = {};
  const tailOf = (k) => {
    if (tail[k]) return tail[k];
    const per = new Map(); let maxIdx = -1, maxRow = 0;
    for (const r of data[k] || []) {
      const idx = Number(String(r.doc || '').split('_').pop());
      if (Number.isFinite(idx)) { per.set(idx, (per.get(idx) || 0) + 1); if (idx > maxIdx) maxIdx = idx; }
      if (r.row > maxRow) maxRow = r.row;
    }
    const m = (meta && meta.sheets && meta.sheets[k]) || {};
    maxIdx = Math.max(maxIdx, (Number(m.n) || 0) - 1, 0);
    return (tail[k] = { idx: maxIdx, count: per.get(maxIdx) || 0, row: Math.max(maxRow + 1, (sheetByKey(k) || {}).first || 3), n: maxIdx + 1 });
  };
  for (const mv of moves) {
    const rows = [...(mv.rows || [])].sort((a, b) => a.row - b.row);
    if (!rows.length) continue;
    const t = tailOf(mv.to);
    for (const r of rows) {
      if (t.count >= chunk) { t.idx++; t.count = 0; }
      const id = `${mv.to}_${String(t.idx).padStart(3, '0')}`, newRow = t.row++;
      ch(id, mv.to).set[newRow] = r.v; t.count++; t.n = Math.max(t.n, t.idx + 1);
      const src = ch(r.doc, mv.from); src.del.push(r.row); src.expect[r.row] = r.v;   // expect – zapis sprawdza, że wiersz w źródle się nie zmienił
      moved.push({ from: mv.from, to: mv.to, row: r.row, newRow });
    }
    len[mv.to] = lenOf(mv.to) + rows.length; len[mv.from] = lenOf(mv.from) - rows.length;
  }
  for (const k of Object.keys(len)) counts[k] = tail[k] ? { rows: len[k], n: tail[k].n } : { rows: len[k] };
  return { chunks, counts, moved };
}

/** Podpis wiersza do wykrywania duplikatów: dokument – komis + nr dok; operacja – wszystkie kolumny wpisywane (data, godz., komis, Ktk, oper, …, status, uwagi). */
export function dupSig(sheetKey, v) {
  const sh = sheetByKey(sheetKey) || {};
  if (sheetKey === 'docs' || sheetKey === 'docsArch') return empty(v.C) ? '' : key2(v.C, v.D);
  const cols = (sh.input || 'ABCDEFGHIJ').split('');
  return cols.every((c) => empty(v[c])) ? '' : cols.map((c) => (c === 'E' ? looseKey(v[c]) : eq(v[c]))).join('\u0001');
}
/**
 * Duplikaty, które powstałyby w zakładkach docelowych po przeniesieniu [moves] (docMoves): wiersz przenoszony, którego podpis jest już
 * w zakładce docelowej albo powtarza się wśród przenoszonych. Wynik: [{ to, v, existing: liczba takich wierszy już w zakładce }].
 */
export function moveDups(data, moves) {
  const out = [];
  for (const mv of moves) {
    const have = new Map();
    for (const { v } of data[mv.to] || []) { const k = dupSig(mv.to, v); if (k) have.set(k, (have.get(k) || 0) + 1); }
    const mine = new Map();
    for (const { v } of mv.rows || []) {
      const k = dupSig(mv.to, v); if (!k) continue;
      const ex = have.get(k) || 0, seen = mine.get(k) || 0;
      if (ex || seen) out.push({ to: mv.to, v, existing: ex });
      mine.set(k, seen + 1);
    }
  }
  return out;
}
/** Wiersze zakładki z powtórzonym podpisem (duplikaty) – indeksy wierszy; do informacji w archiwach. */
export function dupIndexes(sheetKey, rows = []) {
  const by = new Map();
  rows.forEach(({ v }, i) => { const k = dupSig(sheetKey, v); if (k) { if (!by.has(k)) by.set(k, []); by.get(k).push(i); } });
  return new Set([...by.values()].filter((a) => a.length > 1).flat());
}

/** Rejestr detali: bez kolumn liczonych (sztuki zlicza program i zapisuje w Liście detali w kolumnie P „szt zrobione”). */
export function computeDetailReg(rows) {
  return rows.map(({ v }) => ({ ...v }));
}

/** Tekst kodu QR detalu (jak w formule kolumny H Listy detali): *komis*$rys$⍵poz⍵^kpl^@szt@. */
export const detailQr = (v) => ('BCDEFG'.split('').every((c) => !empty(v[c])) ? `*${s(v.B)}*$${s(v.D)}$⍵${s(v.E)}⍵^${s(v.F)}^@${s(v.G)}@` : '');

/**
 * Lista detali (i archiwum): H – kod QR, P – szt zrobione (zapisane w bazie przez program przy rejestracji detalu skanerem; gdy komórka jest pusta
 * – suma „szt” z Rejestru detali dla tego detalu), L – postęp = P / szt x kpl (G).
 */
export function computeDetailList(rows, reg) {
  const done = new Map();
  for (const { v } of reg || []) { const k = dkey(v.C, v.D, v.E, v.F), g = num(v.G); if (Number.isFinite(g)) done.set(k, (done.get(k) || 0) + g); }
  return rows.map(({ v }) => {
    const g = num(v.G), stored = num(v.P);
    const sum = Number.isFinite(stored) && !empty(v.P) ? stored : done.get(dkey(v.B, v.D, v.E, v.F)) || 0;
    const L = !empty(v.C) && Number.isFinite(g) && g ? sum / g : 0;
    return { ...v, H: detailQr(v), P: sum, L };
  });
}

/**
 * Po usunięciu wpisów z Rejestru detali ([removed]): nowe „szt zrobione” (P) pozycji Listy detali, których te wpisy dotyczyły – suma „szt” (G)
 * z pozostałych wpisów rejestru [regLeft] (jak mp_recountDetails na serwerze: przy zdublowanej pozycji sztuki liczy tylko pierwsza).
 * Zwraca tylko zmienione wiersze listy [{ row, doc, v }] z nową wartością P.
 */
export function recountAfterRegDelete(list, regLeft, removed) {
  const keys = new Set((removed || []).map(({ v }) => dkey(v.C, v.D, v.E, v.F)));
  if (!keys.size) return [];
  const done = new Map();
  for (const { v } of regLeft || []) { const k = dkey(v.C, v.D, v.E, v.F), g = num(v.G); if (keys.has(k) && Number.isFinite(g)) done.set(k, (done.get(k) || 0) + g); }
  const seen = new Set(), out = [];
  for (const r of list || []) {
    const v = r.v;
    if (empty(v.B) && empty(v.D) && empty(v.E)) continue;
    const k = dkey(v.B, v.D, v.E, v.F);
    if (!keys.has(k)) continue;
    const total = seen.has(k) ? 0 : done.get(k) || 0; seen.add(k);
    if (!empty(v.P) && num(v.P) === total) continue;
    out.push({ ...r, v: { ...v, P: total } });
  }
  return out;
}

/** Z.kom: A – wpisane (np. „zak.”) albo „wstrzymany”, gdy status (I) zaczyna się od „wstrz”. */
export const computeZkom = (rows) => rows.map(({ v }) => ({ ...v, A: !empty(v.A) ? v.A : eq(v.I).slice(0, 5) === 'wstrz' ? 'wstrzymany' : '' }));

/** Wszystkie zakładki naraz: { key: [wiersz z kolumnami liczonymi] } (kolejność zależności jak w arkuszu). */
export function computeAll(data) {
  const r = (k) => data[k] || [];
  const docs = computeDocs(r('docs'), r('ops'), r('opsArch')), docsArch = computeDocs(r('docsArch'), r('ops'), r('opsArch'));
  return {
    docs, docsArch,
    // rejestr operacji widzi dokument także w Ar. dok, a stan i liczbę zakończonych liczy z rejestru i archiwum operacji
    ops: computeOps(r('ops'), [...docs, ...docsArch], false, r('opsArch')), opsArch: computeOps(r('opsArch'), [], true, r('ops')),
    dreg: computeDetailReg(r('dreg'), r('dlist')),
    dlist: computeDetailList(r('dlist'), r('dreg')), dlistArch: computeDetailList(r('dlistArch'), r('dreg')),
    zkom: computeZkom(r('zkom')),
  };
}

/** Kolumny w procentach / jako data-godzina (do wyświetlenia). */
export const PCT_COLS = { ops: ['M'], docs: ['M'], docsArch: ['M'], dlist: ['L'], dlistArch: ['L'] };
export const STAMP_COLS = { docs: ['N', 'P'], docsArch: ['N', 'P'] };

/** Tekst komórki do pokazania (procenty, data-godzina, godziny). */
export function cellText(sheetKey, col, value) {
  if ((PCT_COLS[sheetKey] || []).includes(col)) return typeof value === 'number' ? pct(value) : display(value);
  if ((STAMP_COLS[sheetKey] || []).includes(col)) return typeof value === 'number' ? fmtStamp(value) : '';
  if ((sheetKey === 'docs' || sheetKey === 'docsArch') && col === 'O') return typeof value === 'number' ? (Math.round(value * 10) / 10).toString().replace('.', ',') : '';
  return display(value);
}

// ---------- import ----------
/** Z.kom kolumna A: „wstrzymany” to wynik formuły – nie zapisujemy go do bazy (liczy program). */
const dropCalcInput = (sheetKey, col, v) => (sheetKey === 'zkom' && col === 'A' && eq(v) === 'wstrzymany' ? '' : v);

/**
 * Wiersze zakładki z siatki wartości ([[A, B, …], …] od wiersza 1) → [{row, v}] tylko z kolumnami wpisywanymi; puste wiersze pomijane.
 * Wartości już znormalizowane (daty rrrr-mm-dd, godziny gg:mm).
 */
export function rowsFromGrid(sh, grid) {
  const out = [];
  for (let r = sh.first - 1; r < grid.length; r++) {
    const line = grid[r] || [], v = {};
    let any = false;
    for (const L of sh.input) {
      let x = dropCalcInput(sh.key, L, line[colNum(L) - 1]);
      if (typeof x === 'string') x = x.replace(/\s+$/, '');
      if (x === null || x === undefined || x === '') continue;
      v[L] = x; any = true;
    }
    if (any) out.push({ row: r + 1, v });
  }
  return out;
}

/** Komórka z pliku .xlsx ({v, date}) → wartość do bazy: data rrrr-mm-dd, godzina gg:mm, data z godziną „rrrr-mm-dd gg:mm”. */
export function xlsxValue(c) {
  if (!c || c.v === null || c.v === undefined) return '';
  if (!c.date || typeof c.v !== 'number') return c.v;
  const n = c.v, days = Math.floor(n + 1e-9), secs = Math.min(86399, Math.round((n - days) * 86400));
  const p = (x) => String(x).padStart(2, '0');
  const hm = `${p(Math.floor(secs / 3600))}:${p(Math.floor(secs / 60) % 60)}${secs % 60 ? ':' + p(secs % 60) : ''}`;
  if (days === 0) return hm;
  const iso = new Date(Math.round((days - 25569) * 86400000)).toISOString().slice(0, 10);
  return secs ? `${iso} ${hm}` : iso;
}

/** Arkusze z readXlsx → { key: [{row, v}] } dla zakładek modułu (brakujące zakładki pomijane). */
export function dataFromXlsx(sheets) {
  const out = {};
  for (const sh of SHEETS) {
    const ws = sheets.find((x) => x.name === sh.name);
    if (!ws) continue;
    const grid = [];
    for (const [ref, c] of ws.cells) {
      const m = /^([A-Z]+)(\d+)$/.exec(ref); if (!m) continue;
      const r = Number(m[2]) - 1, col = colNum(m[1]) - 1;
      if (!sh.input.includes(m[1])) continue;
      (grid[r] = grid[r] || [])[col] = xlsxValue(c);
    }
    for (let i = 0; i < grid.length; i++) grid[i] = grid[i] || [];
    out[sh.key] = rowsFromGrid(sh, grid);
  }
  return out;
}

// ---------- kolory (formatowanie warunkowe arkusza) ----------
const C = { start: ['#980000', '#ffffff'], toku: ['#f1c232', ''], koniec: ['#6aa84f', ''], ar: ['#666666', '#ffffff'], full: ['#38761d', '#ffffff'],
  g75: ['#93c47d', '#000000'], y50: ['#ffff00', ''], o25: ['#ff9900', ''], red: ['#ff0000', '#ffffff'], mint: ['#b7e1cd', ''], magenta: ['#ff00ff', ''], amber: ['#f1c232', ''] };

/**
 * Kolor komórki jak w formatowaniu warunkowym arkusza: [tło, czcionka] albo null.
 * [r] – wiersz z kolumnami liczonymi, [next] – następny wiersz w kolejności arkusza (luka w numerach operacji), [col] – litera kolumny.
 */
export function cellColor(sheetKey, r, col, next = null) {
  const n = colNum(col), up = (L) => n <= colNum(L);
  // _gap z computeOps (jak posortowany arkusz); bez niego (stare wywołania) – porównanie z następnym wierszem
  const gap = r._gap !== undefined ? r._gap : next && Number.isFinite(num(r.E)) && Number.isFinite(num(next.E)) && num(r.E) + 10 < num(next.E) && eq(r.D) === eq(next.D);
  if (sheetKey === 'ops') {
    if (col === 'E' && gap) return C.magenta;
    if (col === 'L' && r.L !== '' && r.L !== undefined) return C.mint;
    if (up('K')) return eq(r.K) === 'start' ? C.start : eq(r.K) === 'w toku' ? C.toku : eq(r.K) === 'koniec' ? C.koniec : null;
    return null;
  }
  if (sheetKey === 'opsArch') return col === 'E' && gap ? C.red : null;
  if (sheetKey === 'docs' || sheetKey === 'docsArch') {
    if (!up('M') || r.M === '' || r.M === undefined) return null;
    if (s(r.K).slice(0, 2) === 'Ar') return C.ar;
    return r.M === 1 ? C.full : r.M > 0.75 ? C.g75 : r.M > 0.5 ? C.y50 : r.M >= 0.25 ? C.o25 : r.M >= 0 && !empty(r.C) ? C.red : null;
  }
  if (sheetKey === 'dreg') {
    if (!up('K') || r.J === '' || r.J === undefined || !r.J) return null;
    const x = r.K / r.J;
    return x === 1 ? C.g75 : x > 0.75 ? C.amber : x > 0 ? C.red : null;
  }
  if (sheetKey === 'dlist' || sheetKey === 'dlistArch') {
    if (col === 'E' && !empty(r.B) && !empty(r.C) && !empty(r.D) && empty(r.E)) return C.red;
    if (!up('L')) return null;
    return r.L === 1 ? C.g75 : r.L > 0 && !empty(r.B) ? C.red : null;
  }
  return null;
}
