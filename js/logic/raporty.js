// Raporty (moduł w Mistrzu) – odpowiednik skoroszytu R_mm_rrrr.xlsx: obstawa tygodnia (Obst_T), karty pracy dni, zestawienie (ZT / ZT-baza)
// i zezwolenia na pracę w godzinach nadliczbowych (Zez / Druk Zez). Czyste funkcje – testy: test/raporty.test.js.
//
// Dane w Firestore:
//   rap_obst/{poniedziałek rrrr-mm-dd} = { week, cells: { "I_0_2": "Nazwisko Imię" } }   – obstawa: zmiana_slot_dzień (0 = poniedziałek)
//   rap_days/{rrrr-mm-dd}              = { date, rows: { "I_0": { ops: [{t,c,h}], g, ng, n } } } – karta pracy: zmiana_slot
//   rap_cfg/main                       = { lastR, lastU, unit, place }  – ostatnie numery zezwoleń (fizyczni „R”, umysłowi „U”)

export const DAY_NAMES = ['poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota', 'niedziela'];
export const DAY_SHORT = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'];
export const SHIFTS = ['I', 'II', 'III'];
export const SLOTS = 20;                         // miejsc na zmianę (jak wiersze w arkuszu Obst)
export const MAX_OPS = 4;                        // komisy obciążone na jednego pracownika (Komis 1–4)
export const SHIFT_START = { I: 6, II: 14, III: 22 };   // godzina rozpoczęcia zmiany
/** Pracownicy umysłowi – zezwolenia „U”; pozostali są fizyczni „R”. Pierwsza zmiana, ostatnie miejsca (jak w arkuszu: wiersze 19–21). */
export const UMYSLOWI_DEFAULT = ['Osiowy Tomasz', 'Kumala Łukasz', 'Skupnik Adam'];
export const TAIL_SLOTS = [17, 18, 19];

// ---------- daty (rrrr-mm-dd, czas UTC – bez stref) ----------
const toDate = (iso) => new Date(iso + 'T00:00:00Z');
export const isoOf = (d) => d.toISOString().slice(0, 10);
export const addDays = (iso, n) => { const d = toDate(iso); d.setUTCDate(d.getUTCDate() + n); return isoOf(d); };
/** Dzień tygodnia 0 = poniedziałek … 6 = niedziela. */
export const dayIndex = (iso) => (toDate(iso).getUTCDay() + 6) % 7;
export const weekStart = (iso) => addDays(iso, -dayIndex(iso));
export const weekDays = (monday) => Array.from({ length: 7 }, (_, i) => addDays(monday, i));
export const plDate = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
export const parsePlDate = (t) => { const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(String(t || '').trim()); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null; };

// ---------- obstawa ----------
// ---------- numeracja operacji w tygodniu (kolumna „lp” ZT-baza): PO_{dzień tygodnia 1–7}.{zmiana 1–3}{operacja 1–4}{wiersz arkusza dnia 004–023 / 028–047 / 052–071} ----------
const ROW_BASE = { I: 4, II: 28, III: 52 };
const SHIFT_NO = { I: 1, II: 2, III: 3 };
/** Numer operacji pracownika w tygodniu, np. „PO_5.11004” (piątek, zmiana I, operacja 1, wiersz 4). [op] – 1–4. */
export const ztKey = (day, shift, slot, op, unit = 'PO') => `${unit}_${day + 1}.${SHIFT_NO[shift]}${op}${String(ROW_BASE[shift] + slot).padStart(3, '0')}`;
/** Odwrotnie: „PO_5.11004” → { day (0–6), shift, slot, op (1–4) } albo null. */
export function parseZtKey(lp) {
  const m = /^[A-Za-z]+_(\d)\.([1-3])([1-4])(\d{3})$/.exec(String(lp || '').trim());
  if (!m) return null;
  const shift = ['I', 'II', 'III'][Number(m[2]) - 1], slot = Number(m[4]) - ROW_BASE[shift];
  if (Number(m[1]) < 1 || Number(m[1]) > 7 || slot < 0 || slot >= SLOTS) return null;
  return { day: Number(m[1]) - 1, shift, slot, op: Number(m[3]) };
}
export const cellKey = (shift, slot, day) => `${shift}_${slot}_${day}`;
export const rowKey = (shift, slot) => `${shift}_${slot}`;
const norm = (s) => String(s || '').trim().toLowerCase();

/** Zmiany z kodu grafiku: a = I, b = II, c = III (a8b4 → I i II). Kody nieobecności (UT, L4, NŻ…) i puste → []. */
export function shiftsOfCode(code) {
  const t = String(code || '').toLowerCase().replace(/\s+/g, '');
  if (!t) return [];
  const out = [];
  for (const m of t.matchAll(/([abc])(\d{1,2})/g)) { const s = { a: 'I', b: 'II', c: 'III' }[m[1]]; if (!out.includes(s)) out.push(s); }
  return out;
}
/** Godziny z kodu grafiku na każdej zmianie: { I: 8, II: 4 }. */
export function hoursByShift(code) {
  const t = String(code || '').toLowerCase().replace(/\s+/g, ''), out = {};
  for (const m of t.matchAll(/([abc])(\d{1,2})/g)) { const s = { a: 'I', b: 'II', c: 'III' }[m[1]]; out[s] = (out[s] || 0) + Number(m[2]); }
  return out;
}

/**
 * Podpowiedź obstawy z grafiku: [people] – [{id, name, place}], [codes] – { id: { rrrr-mm-dd: kod } }, [order](person) – klucz sortowania
 * (np. stanowisko). Zwraca { cells } dla tygodnia od [monday]; pracownicy umysłowi trafiają na ostatnie miejsca zmiany I.
 */
export function suggestObst(people, codes, monday, { umyslowi = UMYSLOWI_DEFAULT, order = (p) => p.place || '' } = {}) {
  const um = new Set(umyslowi.map(norm)), cells = {};
  const sorted = [...(people || [])].sort((a, b) => String(order(a)).localeCompare(String(order(b)), 'pl') || a.name.localeCompare(b.name, 'pl'));
  weekDays(monday).forEach((iso, d) => {
    const next = { I: 0, II: 0, III: 0 }, tail = [...TAIL_SLOTS];
    for (const p of sorted) {
      const shifts = shiftsOfCode(((codes || {})[p.id] || {})[iso]);
      for (const s of shifts) {
        if (um.has(norm(p.name)) && s === 'I') { const slot = tail.shift(); if (slot !== undefined) cells[cellKey('I', slot, d)] = p.name; continue; }
        const limit = s === 'I' ? TAIL_SLOTS[0] : SLOTS;   // na zmianie I końcówka zarezerwowana dla umysłowych
        if (next[s] < limit) cells[cellKey(s, next[s]++, d)] = p.name;
      }
    }
  });
  return cells;
}

/** Kto stoi w obstawie danego dnia (indeks 0–6) na danej zmianie: [{slot, name}]. */
export function obstOfDay(cells, day, shift) {
  const out = [];
  for (let s = 0; s < SLOTS; s++) { const n = (cells || {})[cellKey(shift, s, day)]; if (n && String(n).trim()) out.push({ slot: s, name: String(n).trim() }); }
  return out;
}
/** Pracownicy z obstawy, których nie ma w grafiku tego dnia na tej zmianie (do ostrzeżenia). */
export function obstConflicts(cells, people, codes, monday) {
  const byName = new Map((people || []).map((p) => [norm(p.name), p])), out = [];
  weekDays(monday).forEach((iso, d) => {
    for (const sh of SHIFTS) for (const { slot, name } of obstOfDay(cells, d, sh)) {
      const p = byName.get(norm(name));
      if (!p) { out.push({ day: d, shift: sh, slot, name, why: 'brak w Grafiku' }); continue; }
      const sf = shiftsOfCode(((codes || {})[p.id] || {})[iso]);
      if (!sf.includes(sh)) out.push({ day: d, shift: sh, slot, name, why: sf.length ? `w Grafiku zmiana ${sf.join('+')}` : `w Grafiku: ${((codes || {})[p.id] || {})[iso] || 'brak wpisu'}` });
    }
  });
  return out;
}

// ---------- karta pracy dnia ----------
export const emptyOp = () => ({ t: '', c: '', h: '' });   // opcjonalnie: s – stanowisko (kod ##), m – masa (kod @@)
export const emptyRow = () => ({ ops: [], g: '', ng: '', mb: '', n: '' });

/**
 * Pracownik wiersza karty pracy: obstawa ma pierwszeństwo (karta idzie za obstawą), chyba że nazwisko wpisano w karcie ręcznie (`nm: true`).
 * Bez obstawy – nazwisko zapisane w karcie (historia).
 */
export const rowName = (row, obstName) => (row && row.nm ? String(row.n || '') : (obstName || (row && row.n) || ''));
const rowHasData = (row) => !!row && ((row.ops || []).some((o) => o && (String(o.t || '').trim() || String(o.c || '').trim() || String(o.h ?? '').trim())) || String(row.g ?? '').trim() !== '' || String(row.ng ?? '').trim() !== '');

/**
 * Pracownicy karty dnia [card] z obstawy tygodnia [cells] (dzień tygodnia [d]): nazwiska nie wpisane ręcznie przyjmują stan obstawy.
 * Pozycja wyczyszczona w obstawie: wiersz bez wpisów traci nazwisko; z wpisami zostaje (lista `kept` – do sprawdzenia przez mistrza).
 * Zmienia [card] w miejscu; zwraca { changed, kept }.
 */
export function applyObstNames(card, cells, d) {
  let changed = 0; const kept = [];
  for (const sh of SHIFTS) for (let slot = 0; slot < SLOTS; slot++) {
    const name = String((cells || {})[cellKey(sh, slot, d)] || '').trim(), key = rowKey(sh, slot), row = card[key];
    if (row && row.nm) continue;
    if (name) {
      if (!row) { card[key] = { ...emptyRow(), n: name }; changed++; } else if (row.n !== name) { row.n = name; changed++; }
    } else if (row && String(row.n || '').trim()) {
      if (rowHasData(row)) kept.push(row.n); else { row.n = ''; changed++; }
    }
  }
  return { changed, kept };
}
/** Najwięcej godzin (godz + nadg + mistrz/bryg) na jedną zmianę. */
export const MAX_SHIFT_HOURS = 8;
const num = (v) => { const x = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(x) ? x : 0; };

/** Sprawdzenie wiersza karty (kolumna „ok” w arkuszu): każda operacja ma opis, komis i godziny; suma godzin komisowych = godziny + nadgodziny. */
export function validateRow(row) {
  const r = row || emptyRow(), errs = [], ops = (r.ops || []).filter((o) => o && (String(o.t || '').trim() || String(o.c || '').trim() || String(o.h ?? '').trim()));
  ops.forEach((o, i) => {
    if (!String(o.t || '').trim()) errs.push(`operacja ${i + 1}: brak opisu`);
    if (!String(o.c || '').trim()) errs.push(`operacja ${i + 1}: brak komisu`);
    if (!(num(o.h) > 0)) errs.push(`operacja ${i + 1}: brak godzin`);
  });
  const total = ops.reduce((a, o) => a + num(o.h), 0), work = num(r.g) + num(r.ng) + num(r.mb);
  if (work > MAX_SHIFT_HOURS + 1e-9) errs.push(`godziny + nadgodziny ${work} > ${MAX_SHIFT_HOURS} na zmianę`);
  if (ops.length && work && Math.abs(total - work) > 1e-9) errs.push(`suma godzin komisowych ${total} ≠ godziny ${work}`);
  if (!ops.length && work) errs.push('godziny bez operacji');
  return { ok: !errs.length, errs, total, work, empty: !ops.length && !work };
}

// ---------- automatyczne Godz / Ngodz ----------
/** Norma dzienna: najwyżej tyle godzin zwykłych („czarnych”) na pracownika w ciągu dnia – reszta to nadgodziny. */
export const NORM_DAY = 8;
/** Znacznik w opisie operacji: pracownik odrabia godziny – w dzień wolny godziny liczą się jako zwykłe, nie nadgodziny. */
export const WORKOFF_TAG = '$$W';
/** Znacznik w opisie operacji na zmianie III: godziny nocne (po północy, np. 4:00–6:00) liczą się do czasu pracy NASTĘPNEGO dnia –
 *  wliczają się do normy 8 h tego dnia (pracownik zostaje na zmianę I, II), nadwyżka to nadgodziny. */
export const NIGHT_TAG = '$$N';
export const isNightNext = (row) => ((row && row.ops) || []).some((o) => o && String(o.t || '').toUpperCase().includes(NIGHT_TAG));
export const isWorkoff = (row) => ((row && row.ops) || []).some((o) => o && String(o.t || '').toUpperCase().includes(WORKOFF_TAG));
/** Dzień wolny: sobota, niedziela albo święto z [holidays]. */
export const isFreeDay = (iso, holidays = new Set()) => dayIndex(iso) >= 5 || holidays.has(iso);
const hStr = (x) => (x > 1e-9 ? String(Math.round(x * 100) / 100) : '');
const opsSum = (row) => ((row && row.ops) || []).reduce((a, o) => a + (o ? num(o.h) : 0), 0);

/**
 * Godz / Ngodz wiersza karty liczone z godzin komisowych (k1–k4) – dla całego dnia, pracownik po pracowniku, zmiany w kolejności I → II → III:
 *  • dzień wolny (sobota, niedziela, święto) – wszystko w nadgodzinach; wyjątek: operacja z „$$W” (odrabianie) – liczona jak dzień roboczy;
 *  • dzień roboczy – godziny zwykłe do normy 8 h na dzień (sumowane przez wszystkie zmiany pracownika), nadwyżka to nadgodziny.
 *    Przykład: zmiana I od 10:00 = 4 h zwykłe; ta sama osoba na zmianie II 8 h → 4 h zwykłe (14–18) + 4 h nadgodzin (18–22).
 * Zmiana III z „$$N” (godziny nocne do następnego dnia, np. start 4:00): godziny liczą się do normy NASTĘPNEGO dnia – w swoim dniu nie zajmują normy,
 *  same są zwykłe do 8 h (dzień wolny następnego dnia – nadgodziny), a następnego dnia norma osoby zaczyna się od nich ([prev] – { card, cells } dnia poprzedniego).
 *    Przykład: III z „$$N” 2 h (4–6), następnego dnia I 8 h, II 2 h → III 2 Godz; I 6 Godz + 2 Ngodz; II 2 Ngodz.
 * Wiersze z ręcznie wpisanymi Godz/Ngodz (`hm: true`) nie są przeliczane, ale ich Godz wlicza się do normy dnia.
 * Przeliczane są wiersze z [force] (Set kluczy „I_0”) oraz pozostałe, których Godz + Ngodz = suma godzin komisowych (stan automatyczny).
 * [only] – tylko ten pracownik (nazwisko). Zmienia [card] w miejscu; zwraca listę kluczy zmienionych wierszy.
 */
export function autoHours(card, cells, iso, holidays = new Set(), { force = new Set(), only = '', prev = null } = {}) {
  const d = dayIndex(iso), free = isFreeDay(iso, holidays), used = new Map(), changed = [], who = norm(only);
  if (prev && prev.card) {   // godziny nocne „$$N” z III zmiany dnia poprzedniego – początek normy tego dnia
    const dp = dayIndex(addDays(iso, -1));
    for (let slot = 0; slot < SLOTS; slot++) {
      const row = prev.card[rowKey('III', slot)]; if (!row || !isNightNext(row)) continue;
      const name = norm(rowName(row, (prev.cells || {})[cellKey('III', slot, dp)])); if (name) used.set(name, (used.get(name) || 0) + num(row.g));
    }
  }
  const freeNext = isFreeDay(addDays(iso, 1), holidays);
  for (const sh of SHIFTS) for (let slot = 0; slot < SLOTS; slot++) {
    const key = rowKey(sh, slot), row = (card || {})[key]; if (!row) continue;
    const name = norm(rowName(row, (cells || {})[cellKey(sh, slot, d)])); if (!name) continue;
    const night = sh === 'III' && isNightNext(row);   // godziny do następnego dnia – nie zajmują normy tego dnia
    const u = night ? 0 : used.get(name) || 0, tot = opsSum(row);
    const auto = !row.hm && (force.has(key) || Math.abs(num(row.g) + num(row.ng) - tot) < 1e-9);
    if (!auto || (who && name !== who)) { if (!night) used.set(name, u + num(row.g)); continue; }
    const g = (night ? freeNext : free) && !isWorkoff(row) ? 0 : Math.max(0, Math.min(tot, NORM_DAY - u)), ng = tot - g;
    if (!night) used.set(name, u + g);
    const gs = hStr(g), ngs = hStr(ng);
    if (String(row.g ?? '') !== gs || String(row.ng ?? '') !== ngs) { row.g = gs; row.ng = ngs; changed.push(key); }
  }
  return changed;
}

/** Nadgodziny przypisane do operacji: rozdzielane od ostatniej operacji wstecz (jak kolumny W–Z arkusza). Zwraca tablicę nadgodzin na operację. */
export function overtimeSplit(ops, ng) {
  let left = num(ng);
  const out = (ops || []).map(() => 0);
  for (let i = (ops || []).length - 1; i >= 0 && left > 0; i--) { const take = Math.min(num(ops[i].h), left); out[i] = take; left -= take; }
  return out;
}

/**
 * Wiersze ZT (płaska lista jak arkusz ZT po filtrze ZT-baza) z kart pracy: [cards] – { iso: { rows } }, [obstByWeek] – { poniedziałek: cells },
 * [komisOf](name) – komis własny (kolumna Komis_PO). Jedna linia na operację: pracownik, zmiana, komis obciążony, Komis PO (stanowisko ## zastępuje standardowy), masa (@@), godziny, nadgodziny.
 */
/**
 * Kody w opisie operacji: „##22” – stanowisko (komis) obciążające tę operację zamiast standardowego komisu pracownika (koniec numeru: przy komisie
 * 606-01-24 „##22” = 606-01-22; pełny numer z myślnikami – bez zmian), „@@43565” – masa elementu, przy którym pracował (ślusarze zawsze @@2).
 * Zwraca { op – opis bez kodów, stan – stanowisko obciążające (## albo standardowy [komis]), zmiana – czy ## zmienia stanowisko, masa – liczba z @@ albo '' }.
 */
const RE_S = /##\s*([0-9A-Za-z]+(?:-[0-9A-Za-z]+)*)/, RE_M = /@@\s*(\d+(?:[.,]\d+)?)/;
/** Rozdziela kody wpisane w opisie operacji do osobnych pól: „Obróbka poz1 ##22@@20” → t „Obróbka poz1”, s „22”, m „20” (kod w opisie zastępuje pole). Zmienia [op]; zwraca true, gdy coś przeniósł. */
export function splitCodes(op) {
  if (!op || !op.t) return false;
  const t = String(op.t), mS = RE_S.exec(t), mM = RE_M.exec(t);
  if (!mS && !mM) return false;
  if (mS) op.s = mS[1];
  if (mM) op.m = mM[1];
  op.t = t.replace(/\s*##\s*[0-9A-Za-z]+(?:-[0-9A-Za-z]+)*/g, '').replace(/\s*@@\s*\d+(?:[.,]\d+)?/g, '').replace(/[ \t]+$/gm, '').trim();
  return true;
}
/** Opis operacji z kodami do pokazania w jednej komórce (widok arkusza): „Obróbka poz1 ##22 @@20”. */
/** Do zapisu w bazie: kod ## → pole s (komis operacji), masa zostaje w opisie jako „ @@…” (bez pola m). */
export function packOp(op) { if (!op) return op; splitCodes(op); if (op.m) op.t = `${String(op.t || '')} @@${op.m}`.trim(); delete op.m; if (!op.s) delete op.s; return op; }
export const opText = (op) => (op ? `${String(op.t || '')}${op.s ? ' ##' + op.s : ''}${op.m ? ' @@' + op.m : ''}`.trim() : '');
export function opCodes(text, komis = '') {
  const t = String(text || ''), k = String(komis || '').trim();
  const mS = RE_S.exec(t), mM = RE_M.exec(t);
  let stan = k;
  if (mS) {
    const c = mS[1];
    if (c.includes('-')) stan = c;
    else { const p = /^(.*-)([0-9]+)$/.exec(k); stan = p ? p[1] + (/^\d+$/.test(c) ? c.padStart(p[2].length, '0') : c) : '##' + c; }
  }
  const op = t.replace(/\s*##\s*[0-9A-Za-z]+(?:-[0-9A-Za-z]+)*/g, '').replace(/\s*@@\s*\d+(?:[.,]\d+)?/g, '').replace(/[ \t]+$/gm, '').trim();
  return { op, stan, zmiana: !!mS && stan !== k, masa: mM ? Number(mM[1].replace(',', '.')) : '' };
}

export function flattenZt(cards, obstByWeek, komisOf = () => '') {
  const out = [];
  for (const iso of Object.keys(cards || {}).sort()) {
    const card = cards[iso] || {}, cells = (obstByWeek || {})[weekStart(iso)] || {}, d = dayIndex(iso);
    for (const shift of SHIFTS) for (let slot = 0; slot < SLOTS; slot++) {
      const row = ((card.rows || {})[rowKey(shift, slot)]) || null;
      const name = rowName(row, cells[cellKey(shift, slot, d)]);
      if (!row || !String(name).trim()) continue;
      const ops = (row.ops || []).map((o, i) => (o ? { ...o, __i: i } : o)).filter((o) => o && num(o.h) > 0 && String(o.c || '').trim());   // __i – numer operacji w wierszu (1–4) do numeru lp
      const ov = overtimeSplit(ops, row.ng);
      const kom = komisOf(String(name).trim()) || '';
      // Komis PO: standardowy komis pracownika, a gdy operacja ma stanowisko (##) – to stanowisko; masa z @@ (pole m albo kod w opisie)
      ops.forEach((o, i) => { const cd = opCodes(opText(o), kom); out.push({ lp: ztKey(d, shift, slot, o.__i + 1), date: iso, shift, poz: o.__i + 1, slot: slot + 1, name: String(name).trim(), komis: cd.stan, komisStd: kom, op: cd.op, masa: cd.masa, konto: String(o.c).trim(), h: num(o.h), nadg: ov[i] }); });
    }
  }
  return out;
}

/** Zestawienie: godziny i nadgodziny wg klucza (konto, pracownik, dzień, zmiana). Zwraca posortowaną listę { key, h, nadg, n }. */
export function summarize(rows, by = 'konto') {
  const m = new Map();
  for (const r of rows || []) {
    const k = by === 'dzień' ? r.date : by === 'pracownik' ? r.name : by === 'zmiana' ? r.shift : r.konto;
    const e = m.get(k) || { key: k, h: 0, nadg: 0, n: 0 }; e.h += r.h; e.nadg += r.nadg; e.n++; m.set(k, e);
  }
  return [...m.values()].sort((a, b) => String(a.key).localeCompare(String(b.key), 'pl', { numeric: true }));
}

// ---------- zezwolenia na pracę w godzinach nadliczbowych ----------
/**
 * Okno czasu nadgodzin: po godzinach zwykłych [g] tej zmiany, [ng] godzin („14:00-18:00”; zmiana II z 4 h zwykłymi i 4 h nadgodzin – „18:00-22:00”).
 * Najwyżej do końca zmiany.
 */
export function overtimeWindow(shift, ng, g = 0) {
  const g0 = Math.min(Math.max(num(g), 0), 8), s = (SHIFT_START[shift] ?? 6) + g0, hrs = Math.min(num(ng), 8 - g0), e = (s + hrs) % 24;
  const f = (x) => { const m = Math.round((x % 24) * 60); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  return `${f(s)}-${f(e)}`;
}
/**
 * Pozycje zezwolenia dla tygodnia: [cards], [obstByWeek]; [kind] 'R' (fizyczni) albo 'U' (umysłowi).
 * Zwraca { days: [{ iso, name, items: [{ window, name, text, h }] }], total } – dni bez nadgodzin pomijane tylko gdy [onlyWithItems].
 */
export function permitItems(cards, obstByWeek, monday, kind = 'R', opts = {}) {
  return permitItemsDays(cards, obstByWeek, weekDays(monday), kind, opts);
}
/** Zezwolenie na dowolnie wybrane dni [isos] (także z różnych tygodni; obstawa wg poniedziałku tygodnia każdego dnia). */
export function permitItemsDays(cards, obstByWeek, isos, kind = 'R', { umyslowi = UMYSLOWI_DEFAULT, onlyWithItems = false } = {}) {
  const um = new Set(umyslowi.map(norm)), days = [];
  let total = 0;
  [...isos].sort().forEach((iso) => {
    const d = dayIndex(iso), card = (cards || {})[iso] || {}, cells = (obstByWeek || {})[weekStart(iso)] || {}, items = [];
    for (const shift of SHIFTS) for (let slot = 0; slot < SLOTS; slot++) {
      const row = (card.rows || {})[rowKey(shift, slot)];
      const name = rowName(row, cells[cellKey(shift, slot, d)]);
      if (!row || !name || !(num(row.ng) > 0)) continue;
      if ((kind === 'U') !== um.has(norm(name))) continue;
      const ops = (row.ops || []).filter((o) => o && num(o.h) > 0), ov = overtimeSplit(ops, row.ng);
      const parts = ops.filter((_, i) => ov[i] > 0);
      const clean = (t) => String(t || '').replace(/\s*(##|@@).*$/, '').trim();   // znaczniki systemowe z arkusza („##22@@2”) nie trafiają na wydruk
      const text = parts.length ? parts.map((o) => `${String(o.c || '').trim()} - ${clean(o.t)}`).join('; ') : '';
      items.push({ window: overtimeWindow(shift, row.ng, row.g), name: String(name).trim(), text, h: num(row.ng) });
      total += num(row.ng);
    }
    if (items.length || !onlyWithItems) days.push({ iso, name: DAY_NAMES[d][0].toUpperCase() + DAY_NAMES[d].slice(1), items });
  });
  return { days, total };
}
/** Dni z nadgodzinami w kartach [cards] (kind R / U) – do domyślnego zaznaczenia dni zezwolenia. */
export function daysWithOvertime(cards, obstByWeek, isos, kind = 'R', opts = {}) {
  return permitItemsDays(cards, obstByWeek, isos, kind, { ...opts, onlyWithItems: true }).days.map((d) => d.iso);
}

// ---------- kolory dat (zestawienie): jak nagłówki dni w Grafiku, a dni powszednie – odcienie zieleni na przemian, żeby odróżnić dzień od dnia ----------
const GREENS = ['#e2f0d9', '#c5e0b4', '#a9d18e', '#8fce6b', '#b7e1a1'];
/** { bg, color } daty [iso]: sobota niebieska, niedziela i święto czerwone (jak w Grafiku), dzień powszedni – zieleń zależna od dnia miesiąca. */
export function dayColor(iso, holidays = new Set()) {
  const d = dayIndex(iso);
  if (d === 6 || holidays.has(iso)) return { bg: '#cc0000', color: '#ffffff' };
  if (d === 5) return { bg: '#00b0f0', color: '#ffffff' };
  return { bg: GREENS[Number(iso.slice(8, 10)) % GREENS.length], color: '#000000' };
}

/** Data zezwolenia jak w arkuszu: dzień przed pierwszym dniem (poniedziałek – ten sam dzień, niedziela – piątek). */
export function permitDate(firstIso) { const d = dayIndex(firstIso); return d === 0 ? firstIso : addDays(firstIso, d === 6 ? -2 : -1); }
/** Numer zezwolenia: „NR 076R/PO/2026” (kolejny po ostatnim użytym). */
export const permitNumber = (last, kind, unit = 'PO', year = new Date().getFullYear()) => formatPermitNumber((Number(last) || 0) + 1, kind, unit, year);
/** „NR 076R/PO/2026”: numer trzycyfrowy (z zerami), rodzaj R (fizyczni) / U (umysłowi), jednostka, rok. */
export const formatPermitNumber = (n, kind, unit = 'PO', year = new Date().getFullYear()) => `NR ${String(Number(n) || 0).padStart(3, '0')}${kind}/${unit}/${year}`;
/** Nazwa pliku zezwolenia: raport_<numer>_<data>, np. „NR 001R/PO/2026”, 2026-12-04 → raport_001R-PO-2026_04.12.2026 (bez znaków zakazanych w nazwach plików). */
export function permitFileName(number, dateIso) {
  const n = String(number || '').replace(/^\s*NR\s*/i, '').trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '').replace(/-+/g, '-') || 'bez-numeru';
  return `raport_${n}_${dateIso ? plDate(dateIso) : ''}`.replace(/_$/, '');
}
/** Numer z tekstu („NR 076R/PO/2026”, „76R”, „076 U / PO / 2025”): { n, kind, unit, year } albo null; brak roku – [year]. */
export function parsePermitNumber(text, year = new Date().getFullYear()) {
  const m = /(\d+)\s*([RU])\b(?:\s*\/\s*([^/]*?)\s*(?:\/\s*(\d{4}))?)?\s*$/i.exec(String(text || '').trim());
  if (!m || !(Number(m[1]) > 0)) return null;
  return { n: Number(m[1]), kind: m[2].toUpperCase(), unit: (m[3] || '').trim() || 'PO', year: Number(m[4]) || Number(year) };
}
/** Identyfikator zezwolenia w bazie (rap_zez/{id}): rok, rodzaj i numer – osobna numeracja R i U w każdym roku. */
export const permitId = (year, kind, n) => `${year}_${kind}_${String(n).padStart(4, '0')}`;
/** Kolejny wolny numer rodzaju [kind] w roku [year]: po największym z rejestru [list] ([{ year, kind, n }]) i z „ostatnio użytego” [last]. */
export function nextPermitNo(list, kind, year, last = 0) {
  const used = (list || []).filter((p) => p.kind === kind && Number(p.year) === Number(year)).map((p) => Number(p.n) || 0);
  return Math.max(Number(last) || 0, ...used, 0) + 1;
}
/** Uzupełnienie rejestru wcześniejszymi numerami: wpisy od [from] do [to] (bez tych, które już są w [list]); każdy bez treści (imported). */
export function fillPermitRange(list, kind, year, from, to, unit = 'PO') {
  const have = new Set((list || []).map((p) => permitId(p.year, p.kind, p.n))), out = [];
  const a = Math.max(1, Math.min(Number(from) || 0, Number(to) || 0)), b = Math.max(Number(from) || 0, Number(to) || 0);
  if (!(a > 0) || b - a > 999) return out;
  for (let n = a; n <= b; n++) if (!have.has(permitId(year, kind, n))) out.push({ id: permitId(year, kind, n), year: Number(year), kind, n, number: formatPermitNumber(n, kind, unit, year), unit, imported: true });
  return out;
}
/** Luki w numeracji rodzaju [kind] w roku [year] (numery od 1 do największego, których nie ma w rejestrze). */
export function permitGaps(list, kind, year) {
  const ns = new Set((list || []).filter((p) => p.kind === kind && Number(p.year) === Number(year)).map((p) => Number(p.n)));
  const max = Math.max(0, ...ns), out = [];
  for (let n = 1; n <= max; n++) if (!ns.has(n)) out.push(n);
  return out;
}

/** Liczba z przecinkiem i dwoma miejscami („4,00”) jak na wydruku z arkusza. */
export const fmtH = (x) => (Math.round(num(x) * 100) / 100).toFixed(2).replace('.', ',');

/**
 * HTML zezwolenia do wydruku (A4) – szata jak wydruk arkusza „Druk Zez”: czcionka szeryfowa, dni pogrubioną kursywą, godziny i nazwiska kursywą,
 * „Określenie” nad opisami, godziny po prawej („4,00”), pole pozycji o stałej wysokości zamknięte linią i napisem „Koniec”, potem podpisy.
 */
export function permitHtml({ number, place = 'Katowice', date, unit = 'PO', kind = 'R', permit, sign = {} }) {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const rows = [];
  permit.days.forEach((day, i) => {
    rows.push(`<tr class="d"><td><b><i>${esc(day.name)}</i></b></td><td><b><i>${esc(plDate(day.iso))}</i></b></td><td class="o">${i === 0 ? '<b><i>Określenie</i></b>' : ''}</td><td></td></tr>`);
    for (const it of day.items) rows.push(`<tr class="i"><td><i>${esc(it.window)}</i></td><td class="n"><i>${esc(it.name)}</i></td><td class="t">${esc(it.text)}</td><td class="h"><i>${esc(fmtH(it.h))}</i></td></tr>`);
  });
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(permitFileName(number, date))}</title><style>
@page{size:A4;margin:12mm 14mm}*{box-sizing:border-box}body{font:13px "Times New Roman",Times,serif;color:#000;margin:0}
.top{display:flex;justify-content:space-between;align-items:flex-start;margin-top:6px}.top .l{text-align:center;width:230px}.top .r{text-align:right}
h1{text-align:center;margin:20px 0 0;font-size:14px}h2{text-align:center;font-size:13px;margin:2px 0 14px}
.box{height:560px;border-bottom:1px solid #000;overflow:hidden;display:flex;flex-direction:column}.sum{margin-top:auto;text-align:right;font-size:12.5px;padding:2px 4px}
table{width:100%;border-collapse:collapse;font-size:13px}td{padding:1px 4px;vertical-align:bottom;line-height:1.25}tr.i td{vertical-align:baseline}tr.i td.h{vertical-align:bottom}
td:nth-child(1){width:100px;font-size:12.5px}td:nth-child(2){width:150px;font-size:11.5px}td:nth-child(4){width:60px;text-align:right;font-size:11.5px}
tr.d td{padding-top:3px}tr.d td:nth-child(1),tr.d td:nth-child(2){font-size:12px}td.o{font-size:14px}td.n{font-size:11px}td.t{font-size:13.5px}td.h{font-size:11px}
.end{font-size:10px;font-weight:bold;margin:2px 0 6px}
.sig{display:flex;justify-content:space-between;margin-top:42px;font-size:13px}.sig div{width:46%}.sig .dots{letter-spacing:.5px}
p{margin:4px 0;font-size:13px}</style></head><body>
<div class="top"><div class="l"><b>………${esc(unit)}………</b><br>Jednostka organizacyjna</div><div class="r">${esc(place)} &nbsp; ${esc(plDate(date))}<br><b>${esc(number)}</b></div></div>
<h1>ZEZWOLENIE</h1><h2>na pracę w godzinach nadliczbowych pracowników ${kind === 'U' ? 'umysłowych' : 'fizycznych'}</h2>
<div class="box"><table><colgroup><col><col><col><col></colgroup><tbody>${rows.join('')}</tbody></table><div class="sum">Razem godzin nadliczbowych: <b>${esc(fmtH(permit.total))}</b> w ${permit.days.length} ${permit.days.length === 1 ? 'dniu' : 'dniach'}</div></div>
<div class="end">Koniec</div>
<p>Sposób zrekompensowania pracy: &nbsp;płatne</p>
<div class="sig" style="margin-top:34px"><div>…………………………….<br>Wnioskujący${sign.applicant ? '<br>' + esc(sign.applicant) : ''}</div><div>…………………………….<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Akceptuję</div></div>
<div class="sig" style="justify-content:flex-end;margin-top:26px"><div>…………………………….<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;Członek Zarządu</div></div>
<p style="margin-top:6px">Adnotacje o wykonaniu pracy ………………………………………………………………………......................</p>
<p>Ilość godzin przepracowanych: &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<b>${esc(fmtH(permit.total))}</b> &nbsp;&nbsp;godziny</p>
<p>Udziela się wolny czas (na wniosek pracownika / w załączeniu) w ilości………………………........................</p>
<div class="sig" style="justify-content:flex-end;margin-top:22px"><div style="text-align:center;width:48%">…………………………………..<br>Dyrektor / Kierownik</div></div></body></html>`;
}
