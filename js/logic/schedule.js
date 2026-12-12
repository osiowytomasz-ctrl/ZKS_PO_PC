// Silnik harmonogramu: godziny na stanowisku z grafiku, start operacji z poprzedników i koniec z dostępnych godzin.
// Odwzorowuje formuły z arkusza harmonogramu (graf_norm, kolumny I, M i klucz „Stat.”). Czas „lokalny” jest liczony jak UTC (bez stref).

export const DAY_MS = 86400000;
export const DAY_START_HOUR = 6;   // doba pracy stanowiska zaczyna się o 6:00
const MACHINE_SHIFT_CAP = 8;       // maszyny: najwyżej 8 h na zmianę

// ---------------------------------------------------------------------------
// Godziny z kodów grafiku
// ---------------------------------------------------------------------------

/** Godziny zmian a, b, c z kodu (np. „a5b3” → {a:5,b:3,c:0}): cyfra BEZPOŚREDNIO po małej literze, pierwsze wystąpienie (jak ZNAJDŹ + FRAGMENT.TEKSTU). */
export function shiftHours(code) {
  const text = String(code ?? '');
  const out = { a: 0, b: 0, c: 0 };
  for (const letter of ['a', 'b', 'c']) {
    const i = text.indexOf(letter);                 // ZNAJDŹ rozróżnia wielkość liter
    if (i >= 0 && /\d/.test(text[i + 1] || '')) out[letter] = Number(text[i + 1]);
  }
  return out;
}

/** Stanowiska liczone jako suma wszystkich miejsc pracy: „Śl” (znaki 2–3 nazwy), „Do”, „Narz”. */
export function isSumStation(station) {
  const s = String(station ?? '').toLocaleLowerCase('pl');
  return s.slice(1, 3) === 'śl' || s === 'do' || s === 'narz';
}

/**
 * Godziny na dobę na stanowisku. `slotCodes` to kody miejsc pracy 1..9 (indeks 0 = miejsce 1); brak = pusty tekst.
 * Suma: wszystkie litery a/b/c ze wszystkich 9 miejsc. Maszyna: osobno dla a, b i c suma z miejsc 1–3, każda ograniczona do 8 h.
 */
export function stationHours(station, slotCodes, forceSum) {
  const hours = (slotCodes || []).slice(0, 9).map(shiftHours);
  if (forceSum ?? isSumStation(station)) return hours.reduce((s, h) => s + h.a + h.b + h.c, 0);
  const first3 = hours.slice(0, 3);
  return ['a', 'b', 'c'].reduce((s, l) => s + Math.min(MACHINE_SHIFT_CAP, first3.reduce((x, h) => x + h[l], 0)), 0);
}

/**
 * Miejsce pracy stanowiska z nagłówka kolumny: nagłówek to nazwa stanowiska + cyfra 1–9 (np. „1Si2” → miejsce 2).
 * Nagłówek bez cyfry (np. samo „Narz”) nie pasuje do żadnego miejsca, więc takie stanowisko ma 0 godzin (tak liczy dziś arkusz).
 */
export function slotNumber(header, station) {
  const h = String(header ?? '').trim(), st = String(station ?? '').trim();
  if (!st || h.toLocaleLowerCase('pl').indexOf(st.toLocaleLowerCase('pl')) !== 0) return null;
  const rest = h.slice(st.length);
  return /^[1-9]$/.test(rest) ? Number(rest) : null;
}

// ---------------------------------------------------------------------------
// Pojemność stanowiska: godziny na dobę i sumy narastające
// ---------------------------------------------------------------------------

/** Pojemność z listy dni: `days` = [{date: ms północy, hours}] rosnąco po dacie. */
export function buildCapacity(days) {
  const dates = days.map((d) => d.date);
  const prefix = [];
  let sum = 0;
  for (const d of days) { sum += Number(d.hours) || 0; prefix.push(sum); }
  return { dates, prefix };
}

const startOfDay = (ms) => Math.floor(ms / DAY_MS) * DAY_MS;

/**
 * Koniec operacji (odpowiednik formuły LET z arkusza). Od dnia startu sumujemy godziny dostępne na stanowisku dzień po dniu;
 * doba pracy zaczyna się o 6:00, więc godzina startu przesuwa wymaganą sumę o (godzina − 6). Wynik = dzień, w którym suma
 * osiąga wymaganą + godzina startu + (godziny − suma sprzed tego dnia). Zwraca ms albo null, gdy nie starcza dni w grafiku.
 */
export function computeEnd(startMs, hours, cap) {
  if (startMs == null || hours == null || !cap || !cap.dates.length) return null;
  const day0 = startOfDay(startMs);
  // pierwszy dzień grafiku >= dzień startu
  let lo = 0, hi = cap.dates.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (cap.dates[mid] >= day0) hi = mid; else lo = mid + 1; }
  const first = lo;
  if (first >= cap.dates.length) return null;
  const base = first === 0 ? 0 : cap.prefix[first - 1];
  const startHour = Math.floor((startMs - day0) / 3600000);
  const required = hours + startHour - DAY_START_HOUR;
  // pierwszy dzień, w którym suma narastająca (od dnia startu) >= wymagana
  lo = first; hi = cap.dates.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (cap.prefix[mid] - base >= required) hi = mid; else lo = mid + 1; }
  if (lo >= cap.dates.length) return null;
  const before = lo === first ? 0 : cap.prefix[lo - 1] - base;
  return cap.dates[lo] + (startMs - day0) + ((hours - before) * 3600000);
}

// ---------------------------------------------------------------------------
// Harmonogram: start z poprzedników, koniec, zależności
// ---------------------------------------------------------------------------

/**
 * Liczy start i koniec wszystkich operacji.
 * ops: [{ lp, preds: [lp…], startManual: ms|null, hours: liczba|null, endManual: ms|null, station }]
 *  - Start: ręczny (kolumna J), a gdy go nie ma: najpóźniejszy koniec poprzedników, o ile WSZYSTKIE wpisane poprzedniki istnieją i mają koniec; inaczej brak startu.
 *  - Koniec: ręczny (rzeczywisty, kolumna L) albo wyliczony z godzin na stanowisku; bez startu lub godzin brak końca.
 *  - Koniec poprzednika (także ręczny) jest startem następnika. Przy powtórzonym numerze lp liczy się pierwsza operacja.
 * capacity: { [stanowisko]: buildCapacity(...) }. Zwraca Map lp → { start, end, state } (state: ok | no-start | no-end | cycle).
 */
/**
 * Hierarchia numerów (do trzech poziomów): 25/803.1 = operacja, 25/803.1a = suboperacja (np. detal), 25/803.1aa = subsuboperacja (operacja na detalu w gnieździe).
 * Dziećmi węzła są numery dłuższe o jedną literę. Reguły (jednakowe na każdym poziomie):
 *  - dzieci wykonują się po kolei (a, b, …): pierwsze od startu rodzica (o ile rodzic ma datę startu albo zależności), kolejne po końcu
 *    poprzedniego, i nie wcześniej niż koniec ich własnych poprzedników; kolejność liter jest stała – także ręczny start (i przesunięcie
 *    myszą) nie może być wcześniejszy niż koniec poprzedniej w kolejności ani start rodzica; operacja bez czasu [h] przekazuje dalej swój start;
 *  - rodzic bez daty startu i bez zależności bierze start od PIERWSZEGO dziecka (z jego zależnościami); warunki z miejsca rodzica
 *    (koniec poprzedniego rodzeństwa) przechodzą na to dziecko; tak samo rodzic z zależnościami, gdy potomek z łańcucha pierwszych
 *    dzieci (dowolnego poziomu) ma własną zależność albo datę – wtedy zależności rodzica są pomijane;
 *  - rodzic zawsze kończy się z OSTATNIM dzieckiem (także gdy ma własny czas; czas = suma czasów dzieci, możliwe przerwy);
 *  - puste stanowisko dziedziczy się po rodzicu.
 */
const SCHED_COLL = new Intl.Collator('pl', { numeric: true, sensitivity: 'base' });
/**
 * Reguły drzewa (bez Z1–Z4), wspólne dla silnika, konfliktów i przeciągania; [kidsOf] (dzieci w kolejności albo undefined), [parentOf],
 * [manual] (ręczny start), [preds] (ma zależności Z1–Z4) działają na dowolnych uchwytach operacji.
 *  - derived(x): rodzic bez ręcznej daty startu bierze start od pierwszego dziecka (a więc i z jego zależności), gdy nie ma zależności
 *    ALBO gdy potomek z łańcucha pierwszych dzieci (dowolnego poziomu) ma własną zależność lub datę – wtedy zależności rodzica są pomijane;
 *  - ctx(x): warunki z miejsca w drzewie: [['e', poprzednie rodzeństwo, 'order']] albo [['s', rodzic, 'parent']] (rodzic, który nie jest „derived”);
 *    pierwsze dziecko rodzica „derived” przejmuje warunki rodzica (start rodzica wynika z niego);
 *  - koniec rodzica = koniec ostatniego dziecka (zawsze, także gdy rodzic ma własny czas).
 */
export function treeCtx({ kidsOf, parentOf, manual, preds }) {
  const own = (x) => manual(x) || preds(x);
  const deepOwn = (x) => { for (let c = x; c; c = (kidsOf(c) || [])[0]) if (own(c)) return c; return null; };   // pierwszy z łańcucha pierwszych dzieci z datą/zależnością
  const dMemo = new Map();
  const derived = (x) => {
    if (dMemo.has(x)) return dMemo.get(x);
    const k = kidsOf(x), v = !!k && !manual(x) && (!preds(x) || !!deepOwn(k[0]));
    dMemo.set(x, v); return v;
  };
  const ctx = (x) => {
    for (let cur = x; ;) {
      const par = parentOf(cur);
      if (!par) return [];
      const sibs = kidsOf(par), i = sibs.indexOf(cur);
      if (i > 0) return [['e', sibs[i - 1], 'order']];
      if (!derived(par)) return [['s', par, 'parent']];
      cur = par;
    }
  };
  const lastKid = (x) => { const k = kidsOf(x); return k ? k[k.length - 1] : null; };
  /** Zależności rodzica pominięte, bo start wyznacza potomek [by] z własną zależnością/datą (null – nie dotyczy). */
  const skipped = (x) => (derived(x) && preds(x) ? deepOwn(kidsOf(x)[0]) : null);
  return { derived, ctx, lastKid, skipped };
}

// drzewo operacji wspólne dla liczenia terminów i wyjaśnienia startu (startSources): numery, dzieci w kolejności, własne źródło startu
function schedTree(ops) {
  const byLp = new Map();
  for (const op of ops) if (!byLp.has(String(op.lp))) byLp.set(String(op.lp), op);
  const isSub = (lp) => { const p = subParent(lp); return p != null && byLp.has(p); };
  const children = new Map();
  for (const op of byLp.values()) if (isSub(op.lp)) { const p = subParent(op.lp); if (!children.has(p)) children.set(p, []); children.get(p).push(op); }
  for (const list of children.values()) list.sort((x, y) => SCHED_COLL.compare(String(x.lp), String(y.lp)));
  const kidsOf = (op) => children.get(String(op.lp));
  const predsOf = (op) => (op.preds || []).map((x) => String(x ?? '').trim()).filter(Boolean);
  const ctx = treeCtx({ kidsOf: (op) => kidsOf(op), parentOf: (op) => (isSub(op.lp) ? byLp.get(subParent(op.lp)) : null), manual: (op) => op.startManual != null, preds: (op) => predsOf(op).length > 0 });
  return { byLp, isSub, kidsOf, predsOf, ...ctx };
}
export function computeSchedule(ops, capacity) {
  const { byLp, isSub, kidsOf, predsOf, derived, ctx, lastKid } = schedTree(ops);
  const stationOf = (op) => op.station || (isSub(op.lp) ? stationOf(byLp.get(subParent(op.lp))) : '');

  // Start (S) i koniec (E) liczone osobno: dzieci czekają na start rodzica, a koniec rodzica zależy od dzieci.
  const sMemo = new Map(), eMemo = new Map(), visiting = new Set();
  const CYC = { v: null, cyc: true };
  const memo = (map, key, fn) => {
    if (map.has(key)) return map.get(key);
    if (visiting.has(key)) return CYC;
    visiting.add(key);
    const r = fn();
    visiting.delete(key);
    map.set(key, r);
    return r;
  };
  // zależność od własnego potomka to zawsze pętla (także gdy rodzic bierze start od potomka i jego zależności są pomijane)
  const ownDesc = (op) => predsOf(op).some((p) => { for (let x = subParent(p); x != null; x = subParent(x)) if (x === String(op.lp)) return true; return false; });
  // koniec do łańcucha (rodzeństwo, Z1–Z4): operacja bez czasu [h] (i bez ręcznego końca) przekazuje dalej swój start – kolejność się nie urywa
  const EC = (op) => {
    const e = E(op);
    if (e.cyc || e.v != null || op.endManual != null) return e;
    if (kidsOf(op)) return EC(lastKid(op));
    return op.hours == null ? S(op) : e;
  };
  const S = (op) => memo(sMemo, 's:' + op.lp, () => {
    if (op.startManual != null) {
      // ręczny start: nie wcześniej niż koniec poprzedniej w kolejności (a, b, …) i start rodzica – chronologia liter jest stała
      let v = op.startManual;
      for (const [k, x] of ctx(op)) { const r = k === 'e' ? EC(x) : S(x); if (r.cyc) return CYC; if (r.v != null && r.v > v) v = r.v; }
      return { v, cyc: false };
    }
    if (ownDesc(op)) return CYC;
    if (derived(op)) return S(kidsOf(op)[0]);          // rodzic bez daty i zależności: start pierwszego dziecka (z jego zależnościami)
    const ends = []; let all = true, cyc = false;
    const take = (r) => { if (r.cyc) cyc = true; if (r.v == null) all = false; else ends.push(r.v); };
    for (const [k, x] of ctx(op)) take(k === 'e' ? EC(x) : S(x));
    for (const p of predsOf(op)) {
      const po = byLp.get(p);
      if (!po) { all = false; continue; }
      take(EC(po));
    }
    if (cyc) return CYC;
    return { v: all && ends.length ? Math.max(...ends) : null, cyc: false };
  });
  const E = (op) => memo(eMemo, 'e:' + op.lp, () => {
    if (op.endManual != null) return { v: op.endManual, cyc: false };
    const s = S(op);
    if (s.cyc) return CYC;
    if (kidsOf(op)) return E(lastKid(op));            // rodzic zawsze kończy się z ostatnim dzieckiem
    if (s.v == null || op.hours == null) return { v: null, cyc: false };
    return { v: computeEnd(s.v, op.hours, capacity && capacity[stationOf(op)]), cyc: false };
  });

  const result = new Map();
  for (const op of byLp.values()) {
    const s = S(op), e = E(op);
    if (s.cyc || e.cyc) { result.set(String(op.lp), { start: null, end: null, state: 'cycle' }); continue; }
    result.set(String(op.lp), { start: s.v, end: e.v, state: s.v == null ? 'no-start' : e.v == null ? 'no-end' : 'ok' });
  }
  return result;
}

/**
 * Skąd start operacji [lp] (okno „Operacja” – „Skąd ten start”): warunki startu tak, jak liczy computeSchedule, z datami z [result].
 * items: [{ kind: 'manual' | 'firstChild' | 'parent' | 'sibling' | 'pred', lp, v (ms albo null), missing }] – start = najpóźniejszy z nich (wszystkie muszą mieć termin).
 * decisive – indeks warunku, który wyznaczył start (null, gdy start się nie liczy). masked – operacja ma własne zależności, ale start wyznacza
 * rodzic albo poprzednie rodzeństwo (później niż koniec wszystkich zależności) – zależność „nie działa”, bo dzieci nie zaczynają się przed startem rodzica.
 */
export function startSources(ops, result, lp) {
  const { byLp, kidsOf, predsOf, derived, ctx, skipped } = schedTree(ops);
  const op = byLp.get(String(lp));
  if (!op) return null;
  const R = (x) => (result && result.get(String(x))) || {};
  const items = [];
  // koniec do łańcucha jak w computeSchedule: operacja bez czasu (liść bez ręcznego końca) przekazuje swój start
  const endC = (x) => { const r = R(x.lp); if (r.end != null || x.endManual != null) return r.end ?? null; const k = kidsOf(x); if (k) return endC(k[k.length - 1]); return x.hours == null ? r.start ?? null : null; };
  if (op.startManual != null) {
    items.push({ kind: 'manual', lp: String(lp), v: op.startManual });
    for (const [k, x] of ctx(op)) { const v = k === 'e' ? endC(x) : R(x.lp).start ?? null; if (v != null) items.push(k === 'e' ? { kind: 'sibling', lp: String(x.lp), v } : { kind: 'parent', lp: String(x.lp), v }); }
  } else if (derived(op)) { const k = kidsOf(op)[0]; items.push({ kind: 'firstChild', lp: String(k.lp), v: R(k.lp).start ?? null }); }
  else {
    for (const [k, x] of ctx(op)) items.push(k === 'e' ? { kind: 'sibling', lp: String(x.lp), v: endC(x) } : { kind: 'parent', lp: String(x.lp), v: R(x.lp).start ?? null });
    for (const p of predsOf(op)) items.push({ kind: 'pred', lp: p, v: byLp.has(p) ? endC(byLp.get(p)) : null, missing: !byLp.has(p) });
  }
  let decisive = null;
  if (items.length && items.every((x) => x.v != null)) items.forEach((x, i) => { if (decisive == null || x.v > items[decisive].v) decisive = i; });
  const preds = items.filter((x) => x.kind === 'pred');
  const masked = decisive != null && preds.length > 0 && (items[decisive].kind === 'parent' || items[decisive].kind === 'sibling') && preds.every((x) => x.v != null && x.v < items[decisive].v);
  const by = skipped(op);   // zależności Z1–Z4 tej operacji pominięte – start od potomka z własną zależnością/datą
  return { items, decisive, masked, start: R(lp).start ?? null, skipped: by ? { by: String(by.lp), preds: predsOf(op) } : null };
}

/** Numer rodzica: numer bez ostatniej litery („25/803.2ba” → „25/803.2b”, „25/803.2b” → „25/803.2”); null dla operacji głównej (komis.liczba). */
export function subParent(lp) {
  const m = /^((?:\d+\/\d+\.)?\d+\p{L}*)\p{L}$/u.exec(String(lp));   // numer może mieć przedrostek komisu: „25/803.2ba” → „25/803.2b”
  return m ? m[1] : null;
}

/** Poziom numeru: 0 = operacja, 1 = suboperacja, 2 = subsuboperacja (liczba liter po numerze). */
export const depthOf = (lp) => { const m = /^(?:\d+\/\d+\.)?\d+(\p{L}*)$/u.exec(String(lp)); return m ? [...m[1]].length : 0; };

// ---------------------------------------------------------------------------
// Klucz sortowania „Stat.” (kolumna z AB i I) oraz numer seryjny daty jak w Arkuszach
// ---------------------------------------------------------------------------

const EPOCH_1899 = Date.UTC(1899, 11, 30);
/** Numer seryjny daty z godziną (dni od 30.12.1899), np. 14.11.2026 14:00 → 46340,5833… */
export const toSerial = (ms) => (ms - EPOCH_1899) / DAY_MS;

/**
 * Grupa i klucz sortowania: zakończone (`zak.`) = grupa 0, operacje bez stanowiska albo poza horyzontem (start dalej niż `horizonDays` od `todayMs`) = grupa 1,
 * pozostałe = grupa 2 sortowana po stanowisku, potem po starcie. Odpowiada tekstowemu kluczowi „stanowisko + numer seryjny startu” z arkusza.
 */
export function sortKey(op, start, horizonDays, todayMs) {
  if (String(op.zak ?? '').trim().toLowerCase() === 'zak.') return { group: 0, station: '', start: 0 };
  const inHorizon = start != null && start <= todayMs + horizonDays * DAY_MS;
  if (op.station && inHorizon) return { group: 2, station: String(op.station), start };
  return { group: 1, station: '', start: start ?? Infinity, noName: !String(op.element ?? '').trim() };
}
export function compareKeys(a, b) {
  if (a.group !== b.group) return a.group - b.group;
  if (a.station !== b.station) return a.station.localeCompare(b.station, 'pl');
  return a.start - b.start;
}
