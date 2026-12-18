// Ranking polowania na Mikołaje i renifery (świąteczny klimat – vendor/swieta.js, zdarzenie „swieta:traf”): dokument swieta_rank/{uid} na użytkownika
// { name, season, santa, renifer, lot, choinka, elf, elfUkryty, elfBieg, ciastek, ciastekUkryty, balwan, balwanUkryty, rakieta, minigun, pts, at } – liczby trafień w bieżącym sezonie (1.12–6.01) i punkty. Czyste funkcje – testy: test/swieta-rank.test.js.

/** Punkty: Mikołaj 10, renifer 5, renifer (albo zaprzęg) w locie 15, choinka 1, elf 2 (schowany za przyciskiem 10, w biegu 20),
 *  ciastek – piernik 2 (schowany 8), bałwan 2 (schowany 8); rakieta przeciwlotnicza −5 za każdy wystrzał, minigun −10 za serię (1 s), shotgun −3 za strzał; szef (popiersie wychylające się zza krawędzi) zestrzelony przed czasem 150. */
export const HIT_PTS = { santa: 10, renifer: 5, lot: 15, choinka: 1, elf: 2, elfUkryty: 10, elfBieg: 20, ciastek: 2, ciastekUkryty: 8, balwan: 2, balwanUkryty: 8, rakieta: -5, minigun: -10, shotgun: -3, szef: 150 };
// nowe klucze zapisywane dopiero, gdy > 0 – dokument bez nich przechodzi też przez starsze reguły Firestore
const LATE_KEYS = ['shotgun', 'szef'];
export const HIT_KINDS = Object.keys(HIT_PTS);
export const RANK_COLL = 'swieta_rank';

/** Sezon świąteczny (1 grudnia – 6 stycznia). */
export function inSeason(d = new Date()) { const m = d.getMonth() + 1; return m === 12 || (m === 1 && d.getDate() <= 6); }
/** Klucz sezonu: rok grudnia („2026” dla 1.12.2026 – 6.01.2027). */
export function seasonKey(d = new Date()) { return String(d.getMonth() === 0 ? d.getFullYear() - 1 : d.getFullYear()); }

const n = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);
export const ptsOf = (x) => HIT_KINDS.reduce((a, k) => a + n(x[k]) * HIT_PTS[k], 0);

/** Bufor trafień → nowy dokument: dolicza do poprzedniego (z innego sezonu – od zera). */
export function addHits(prev, buf, name, season, at = Date.now()) {
  const p = prev && String(prev.season) === String(season) ? prev : {};
  const doc = { name: String(name || p.name || ''), season: String(season) };
  for (const k of HIT_KINDS) { const v = n(p[k]) + n(buf[k]); if (v || !LATE_KEYS.includes(k)) doc[k] = v; }
  doc.pts = ptsOf(doc); doc.at = at;
  return doc;
}

/** Wiersze rankingu sezonu: [{ rank, name, pts, santa, renifer, lot, choinka, … }] – od najwięcej punktów (remis – to samo miejsce). */
export function rankRows(docs, season) {
  const rows = (docs || []).filter((d) => d && String(d.season) === String(season) && HIT_KINDS.some((k) => n(d[k]) > 0))
    .map((d) => { const r = { name: String(d.name || '?'), pts: ptsOf(d) }; for (const k of HIT_KINDS) r[k] = n(d[k]); return r; })
    .sort((a, b) => b.pts - a.pts || a.name.localeCompare(b.name, 'pl'));
  rows.forEach((r, i) => { r.rank = i && rows[i - 1].pts === r.pts ? rows[i - 1].rank : i + 1; });
  return rows;
}
