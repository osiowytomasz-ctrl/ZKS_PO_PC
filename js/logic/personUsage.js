// Karta pracownika (Grafik → podsumowanie pracownika): zużycie płytek i części z rejestru ZP (kto pobrał) oraz narzędzia zniszczone z karty ZN („Kto gdzie”).
// Firma i opis płytki – z PSWT po symbolu (pswtLookup z logic/znDb.js). Czyste funkcje – testy: test/person-usage.test.js. Ta sama logika: Android kompetencje/PersonUsage.kt.

const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Czy wpis „kto” dotyczy pracownika [name] („Nazwisko Imię”). Wpis może mieć kilka osób (nowe linie, „/”, „;”, „,”), dopisek statusu ZP po „ – ”
 * i nawias („(wpisał: …)”). Pasuje: pełne nazwisko i imię (w dowolnej kolejności, też z dopiskiem po nich, np. „Kowalski Jan Union”) albo samo nazwisko.
 */
export function whoMatches(who, name) {
  const n = norm(name); if (!n) return false;
  const tok = n.split(' '), rev = [...tok].reverse().join(' '), sur = tok[0];
  for (const seg of String(who ?? '').split(/\r?\n|\/|;|,/)) {
    const s = norm(seg.split(/\s[–-]\s/)[0].replace(/\([^)]*\)/g, ''));
    if (!s) continue;
    if (s === n || s === rev || s.startsWith(n + ' ') || s.startsWith(rev + ' ') || s === sur) return true;
  }
  return false;
}

const isoDay = (at) => String(at || '').slice(0, 10);

/**
 * Zużycie płytek i części pracownika z wpisów ZP ({ code, qty, at, who }): grupy po symbolu → [{ code, firma, opis, qty (suma), n (pobrań), first, last (rrrr-mm-dd) }],
 * od największej ilości. [lookup](symbol) → { opis, firma } | null. [year] – tylko ten rok (tekst „2026”), pusty – wszystkie lata.
 */
export function platesOf(entries, name, lookup = () => null, year = '') {
  const map = new Map();
  for (const e of entries || []) {
    if (!e || !String(e.code || '').trim() || !whoMatches(e.who, name)) continue;
    const d = isoDay(e.at); if (year && !d.startsWith(String(year))) continue;
    const k = norm(e.code);
    let g = map.get(k);
    if (!g) { const p = lookup(e.code) || {}; g = { code: String(e.code).trim(), firma: p.firma || '', opis: p.opis || '', qty: 0, n: 0, first: '', last: '' }; map.set(k, g); }
    g.qty += Number(e.qty) || 0; g.n++;
    if (d && (!g.first || d < g.first)) g.first = d;
    if (d && (!g.last || d > g.last)) g.last = d;
  }
  return [...map.values()].sort((a, b) => b.qty - a.qty || a.code.localeCompare(b.code, 'pl', { numeric: true }));
}

/** Lata, w których pracownik pobierał płytki (do wyboru), od najnowszego. */
export function plateYears(entries, name) {
  const s = new Set();
  for (const e of entries || []) if (e && whoMatches(e.who, name)) { const y = isoDay(e.at).slice(0, 4); if (/^\d{4}$/.test(y)) s.add(y); }
  return [...s].sort().reverse();
}

/**
 * Narzędzia zniszczone przez pracownika: wpisy karty ZN (parseZn: { code, pct, opis, firma, who, date, ts, loss, damage, cause }) z pracownikiem w „Kto gdzie”,
 * od najnowszego. Wynik: te same wpisy.
 */
export function destroyedOf(znRows, name) {
  return (znRows || []).filter((r) => r && whoMatches(r.who, name)).sort((a, b) => (b.ts ?? -1) - (a.ts ?? -1));
}

/** Sumy do nagłówka: { plates: suma sztuk, kinds: liczba symboli, destroyed: wpisów ZN, loss: suma strat }. */
export function usageTotals(plates, destroyed) {
  return { plates: plates.reduce((a, g) => a + g.qty, 0), kinds: plates.length, destroyed: destroyed.length, loss: destroyed.reduce((a, r) => a + (Number(r.loss) || 0), 0) };
}
