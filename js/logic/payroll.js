// Kierownik – wypłaty i premie (czysta logika, bez DOM i bazy). Testy: test/payroll.test.js. Widok: views/kierPay.js, baza: kierownikStore.js (kier_pay).
// Zasady (ustalone, dalsze – „kiedy indziej”, dlatego wszystko jest parametrem):
//  • premia podstawowa 300 zł, wartość liczona co 50 zł (50, 100, 150…),
//  • za nieobecność (domyślnie L4) premia maleje proporcjonalnie do dni roboczych miesiąca (połowa miesiąca na L4 = połowa premii),
//  • wypłata brutto = godziny × stawka godzinowa pracownika + premia,
//  • nadgodziny płatne 100% ekstra: godziny płatne = godziny + nadgodziny (np. 184 h, w tym 24 nadg. → (184 + 24) × stawka),
//  • wyrównanie stawki (np. Bartek Turek): jeśli pracownik ma „stawkę docelową” – dodatek (docelowa − stawka) × godziny płatne, np. (184 + 24) × (42 − 36),
//  • brygadzista (znacznik w Kompetencjach) dostaje stawkę brygadzistowską (domyślnie 900 zł) – osobna kolumna, wchodzi do kwoty razem,
//  • premia podstawowa (z pomniejszeniem za L4) + premia uznaniowa (ręczna kwota dodawana do premii) + ewentualna korekta ±.

import { foremanDays } from './foreman.js';

// nhPct – dopłata do nadgodzin w % (100 = nadgodziny liczone podwójnie). Klucz zmieniony z nhExtraPct, żeby stare zapisane 0 nie nadpisywało zasady 100%.
export const DEFAULT_RULES = { base: 300, step: 50, rounding: 'round', absCodes: ['L4'], nhPct: 100, foremanRate: 900, foremanProrate: true, hoursSource: 'reports' };
export const ROUNDING = [['round', 'do najbliższej wielokrotności'], ['down', 'w dół'], ['up', 'w górę']];
export const HOURS_SOURCES = [['reports', 'Raporty (historia Kierownika)'], ['grafik', 'Grafik (kody zmian)']];

const num = (v, d = 0) => { const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.').trim()); return Number.isFinite(n) ? n : d; };
const numOrNull = (v) => { const t = String(v ?? '').replace(',', '.').trim(); if (t === '') return null; const n = Number(t); return Number.isFinite(n) ? n : null; };
export const round2 = (x) => Math.round(x * 100) / 100;
const pad2 = (n) => String(n).padStart(2, '0');

export function cleanRules(r) {
  const o = { ...DEFAULT_RULES, ...(r || {}) };
  o.base = Math.max(0, num(o.base, 300)); o.step = Math.max(1, num(o.step, 50)); o.nhPct = Math.max(0, num(o.nhPct, 0)); o.foremanRate = Math.max(0, num(o.foremanRate, 900)); o.foremanProrate = o.foremanProrate !== false && o.foremanProrate !== 'false';
  if (!['round', 'down', 'up'].includes(o.rounding)) o.rounding = 'round';
  if (!['reports', 'grafik'].includes(o.hoursSource)) o.hoursSource = 'reports';
  o.absCodes = (Array.isArray(o.absCodes) ? o.absCodes : String(o.absCodes || '').split(/[,;\s]+/)).map((s) => String(s).trim()).filter(Boolean);
  if (!o.absCodes.length) o.absCodes = ['L4'];
  return o;
}

/** Zaokrąglenie kwoty do wielokrotności [step] (round – najbliższa, down – w dół, up – w górę). */
export function roundStep(x, step = 50, mode = 'round') {
  const k = x / step, e = 1e-9;
  return (mode === 'down' ? Math.floor(k + e) : mode === 'up' ? Math.ceil(k - e) : Math.round(k + e)) * step;
}

/** Dni robocze miesiąca „RRRR-MM” (pon–pt bez świąt): lista dat ISO. */
export function workdaysOf(ym, holidays = new Set()) {
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)), out = [], n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  for (let d = 1; d <= n; d++) { const iso = `${ym}-${pad2(d)}`, dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); if (dow !== 0 && dow !== 6 && !holidays.has(iso)) out.push(iso); }
  return out;
}
/** Wszystkie dni kalendarzowe miesiąca „RRRR-MM” (ISO). */
export function calDays(ym) { const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)), n = new Date(Date.UTC(y, m, 0)).getUTCDate(); return Array.from({ length: n }, (_, i) => `${ym}-${pad2(i + 1)}`); }
/** Liczba dni roboczych z kodem nieobecności (np. L4) w kodach dni pracownika { iso: kod }. */
export function absenceDays(codes, workdays, absCodes = ['L4']) {
  const want = new Set(absCodes.map((c) => c.toLowerCase())); let n = 0;
  for (const iso of workdays) { const c = String((codes || {})[iso] ?? '').trim().toLowerCase(); if (c && want.has(c)) n++; }
  return n;
}
/** Współczynnik premii: 1 − dni nieobecności / dni robocze (0–1). */
export const bonusFactor = (workdays, absDays) => (workdays > 0 ? Math.max(0, Math.min(1, 1 - absDays / workdays)) : 1);

/** Dopasowanie nazwiska z raportów („Kowalski J.” / „Jan Kowalski”) do osoby z Grafiku; tylko gdy dokładnie jedna pasuje. */
const tokens = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').split(/[^a-z]+/).filter(Boolean);
const tokMatch = (a, b) => a === b || (a.length === 1 && b.startsWith(a)) || (b.length === 1 && a.startsWith(b));
export function matchPerson(name, people) {
  const t = tokens(name); if (!t.length) return null;
  const hits = (people || []).filter((p) => { if (p.sep || !p.name) return false; const u = tokens(p.name); return u.length && t.every((x) => u.some((y) => tokMatch(x, y))) && (u.length === t.length || t.length >= 2 || u.some((y) => y === t[0])); });
  return hits.length === 1 ? hits[0] : null;
}

/** Godziny i nadgodziny wg pracownika w miesiącu „RRRR-MM”: Map nazwisko → { h, nh }. */
export function monthHours(recs, ym) {
  const m = new Map();
  for (const r of recs || []) { if (!r.date || r.date.slice(0, 7) !== ym) continue; const e = m.get(r.name) || { h: 0, nh: 0 }; e.h += r.h || 0; e.nh += r.nh || 0; m.set(r.name, e); }
  return m;
}

/**
 * Jeden wiersz wypłaty. emp: { rate, bonusBase?, targetRate? }, adj: { bonusOverride?, uzn? (premia uznaniowa), add?, note? }.
 * Zwraca { gross, factor, bonusCalc, bonus, equal, add, total, … } – kwoty w zł, zaokrąglone do groszy.
 */
export function computeRow({ emp = {}, adj = {}, hours = 0, nh = 0, workdays = 0, absDays = 0, foreman = 0, rules = DEFAULT_RULES }) {   // foreman: udział miesiąca w okresach brygadzisty (0–1; true = 1)
  const R = cleanRules(rules), rate = num(emp.rate), hh = num(hours), nn = Math.min(num(nh), hh);
  const paid = hh + nn * R.nhPct / 100, gross = round2(rate * paid);   // godziny płatne: nadgodziny liczone razem z dopłatą (100% = podwójnie)
  const factor = bonusFactor(workdays, absDays), base = emp.bonusBase != null && emp.bonusBase !== '' ? num(emp.bonusBase) : R.base;
  const bonusCalc = roundStep(base * factor, R.step, R.rounding), manual = adj.bonusOverride != null && adj.bonusOverride !== '';
  const bonus = manual ? num(adj.bonusOverride) : bonusCalc;
  const target = numOrNull(emp.targetRate), equal = target != null && target > rate ? round2((target - rate) * paid) : 0;
  const add = num(adj.add), uzn = num(adj.uzn), foremanPay = round2(R.foremanRate * (foreman === true ? 1 : Math.max(0, Math.min(1, num(foreman)))));   // stawka brygadzistowska (domyślnie 900 zł) – osobna kolumna, wchodzi do kwoty razem
  const granted = round2(bonus + uzn + equal);   // premia przyznana = regulaminowa (wyliczona) + uznaniowa + wyrównanie stawki
  return { rate, hours: hh, nh: nn, paid, gross, base, factor, bonusCalc, bonus, manual, equal, uzn, granted, foremanPay, add, total: round2(gross + granted + foremanPay + add), note: adj.note || '' };
}

/**
 * Lista płac miesiąca. in: { ym, recs, emps: Map nazwisko→emp, adj: Map nazwisko→adj, rules, people, codes: { pid: { iso: kod } }, holidays: Set }.
 * Wiersze: wszyscy z godzinami w miesiącu + pracownicy z listy stawek (aktywni).
 */
export function buildPayroll({ ym, recs = [], emps = new Map(), adj = new Map(), rules = DEFAULT_RULES, people = [], codes = {}, holidays = new Set() }) {
  const R = cleanRules(rules), wd = workdaysOf(ym, holidays), hours = monthHours(recs, ym), byId = new Map((people || []).map((p) => [p.id, p]));
  const names = new Set([...hours.keys(), ...[...emps.entries()].filter(([, e]) => e.active !== false).map(([n]) => n)]);
  const rows = [];
  for (const name of [...names].sort((a, b) => a.localeCompare(b, 'pl'))) {
    const emp = emps.get(name) || {}, person = (emp.grafik && byId.get(emp.grafik)) || matchPerson(name, people), pc = person ? codes[person.id] || {} : {};
    let h = hours.get(name) || { h: 0, nh: 0 };
    if (R.hoursSource === 'grafik') { let s = 0; for (const [iso, c] of Object.entries(pc)) if (iso.slice(0, 7) === ym) s += workHoursOf(c); h = { h: s, nh: 0 }; }
    const absDays = person ? absenceDays(pc, wd, R.absCodes) : 0;
    const fdays = person ? foremanDays(person.foreman, wd) : [], fcal = person ? foremanDays(person.foreman, calDays(ym)) : [], ff = !fcal.length ? 0 : !R.foremanProrate ? 1 : wd.length ? fdays.length / wd.length : 1, isF = ff > 0, r = computeRow({ emp, adj: adj.get(name) || {}, hours: h.h, nh: h.nh, workdays: wd.length, absDays, foreman: ff, rules: R });
    rows.push({ name, ...r, place: person ? person.place || '' : '', isForeman: isF, foremanFactor: ff, workdays: wd.length, absDays, person: person ? person.name : '', pid: person ? person.id || '' : '', linked: !!person, hasRate: num(emp.rate) > 0, equalizing: numOrNull(emp.targetRate) != null });
  }
  return rows;
}
/** Godziny z kodu zmiany Grafiku (a8b2 → 10; sam numer = tyle godzin; nieobecności 0) – jak grafikFb.workHours. */
export function workHoursOf(code) {
  const t = String(code ?? '').trim().toLowerCase(); if (!t) return 0;
  let sum = 0, any = false; for (const m of t.matchAll(/[abc](\d{1,2})/g)) { sum += Number(m[1]); any = true; }
  return any ? sum : /^\d{1,2}$/.test(t) ? Number(t) : 0;
}

// ---- zapis w bazie (teksty rozdzielone tabulatorem; Firestore nie zna tablic w tablicach) ----
const clean = (s) => String(s ?? '').replace(/[\t\r\n]+/g, ' ').trim();
export const encodeEmp = (name, e) => [name, e.rate ?? '', e.bonusBase ?? '', e.targetRate ?? '', e.grafik ?? '', e.active === false ? '0' : '1', e.note ?? '', e.foreman ?? ''].map(clean).join('\t');
export function decodeEmp(s) {
  const a = String(s).split('\t'); if (!a[0]) return null;
  return [a[0], { rate: num(a[1]), bonusBase: numOrNull(a[2]), targetRate: numOrNull(a[3]), grafik: a[4] || '', active: a[5] !== '0', note: a[6] || '', foreman: a[7] || '' }];
}
export const encodeAdj = (name, a) => [name, a.bonusOverride ?? '', a.add ?? '', a.note ?? '', a.uzn ?? ''].map(clean).join('\t');
export function decodeAdj(s) {
  const a = String(s).split('\t'); if (!a[0]) return null;
  return [a[0], { bonusOverride: numOrNull(a[1]), add: numOrNull(a[2]) ?? 0, note: a[3] || '', uzn: numOrNull(a[4]) ?? 0 }];
}
