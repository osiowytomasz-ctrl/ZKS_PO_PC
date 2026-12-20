// Przejście ze starego numeru operacji (liczba + litery, komis w osobnej kolumnie) na nowy RR/KKK.NLaa (logic/harmId.js).
// Stary numer 3000a z komisem 25/803 → 25/803.3000a. Suboperacje dostają komis operacji głównej (numer potomka musi mieć ten sam komis co rodzic).
// Operacje bez komisu (albo z komisem spoza formy RR/KKK) dostają komis zastępczy 00/000 – numer można potem poprawić w programie.
// Stare numery techniczne „s<wiersz>” (operacje bez numeru w arkuszu) dostają kolejne wolne numery w obrębie komisu.
import { subParent } from './schedule.js';
import { NO_KOMIS, normalizeKomis, makeId, isNewId, komisOfId, restOfId } from './harmId.js';

export const OLD_ID_RE = /^\d{1,15}\p{L}{0,2}$/u;
const isSynthetic = (id) => /^s\d+$/.test(String(id));
const cmpOld = (a, b) => { const x = /^(\d+)(\p{L}*)$/u.exec(a), y = /^(\d+)(\p{L}*)$/u.exec(b); return x && y ? (Number(x[1]) - Number(y[1]) || x[2].localeCompare(y[2], 'pl')) : String(a).localeCompare(String(b), 'pl', { numeric: true }); };

/** Czy w danych są numery w starym formacie (do migracji). */
export const hasLegacyIds = (opsByLp) => Object.keys(opsByLp || {}).some((k) => !isNewId(k));

/**
 * Konwersja mapy operacji ze starego formatu. Zwraca { ops (nowe numery, bez pola komis, zależności przepisane), idMap (stary → nowy),
 * report: { noKomis: [stare numery], badKomis: [{ id, komis }], mismatch: [{ id, komis, parent }], unknownPreds: [{ id, pred }], numbered: [{ old, id }] } }.
 */
export function convertLegacyOps(opsByLp) {
  const src = opsByLp || {};
  const report = { noKomis: [], badKomis: [], mismatch: [], unknownPreds: [], numbered: [], unknown: [] };
  const komisOf = new Map();
  const top = (id) => { let x = id; for (let p = subParent(x); p != null && src[p]; p = subParent(x)) x = p; return x; };
  for (const id of Object.keys(src)) {
    if (isNewId(id)) { komisOf.set(id, komisOfId(id)); continue; }
    if (!isSynthetic(id) && !OLD_ID_RE.test(id)) continue;
    const t = top(id), raw = String(src[t].komis ?? '').trim();
    let k = normalizeKomis(raw);
    if (!k) { if (t === id) { if (raw) report.badKomis.push({ id: t, komis: raw }); else report.noKomis.push(t); } k = NO_KOMIS; }
    komisOf.set(id, k);
    if (t !== id) { const own = String(src[id].komis ?? '').trim(); if (own && normalizeKomis(own) !== k) report.mismatch.push({ id, komis: own, parent: k }); }
  }
  const idMap = new Map(), usedNums = new Map();   // komis → najwyższy numer
  const note = (komis, rest) => { const m = /^(\d+)/.exec(rest); if (m) usedNums.set(komis, Math.max(usedNums.get(komis) || 0, Number(m[1]))); };
  for (const id of Object.keys(src)) {   // numery już w nowym formacie (dane mieszane) i niezrozumiałe zostają bez zmian – nic nie ginie
    if (isNewId(id)) { idMap.set(id, id); const p = komisOfId(id); note(p, restOfId(id)); }
    else if (!isSynthetic(id) && !OLD_ID_RE.test(id)) { idMap.set(id, id); report.unknown.push(id); }
  }
  for (const id of Object.keys(src).filter((x) => !isSynthetic(x))) {
    if (!OLD_ID_RE.test(id)) continue;
    const k = komisOf.get(id); idMap.set(id, makeId(k, id)); note(k, id);
  }
  for (const id of Object.keys(src).filter(isSynthetic).sort(cmpOld)) {
    const k = komisOf.get(id), n = (usedNums.get(k) || 0) + 1;
    usedNums.set(k, n); idMap.set(id, makeId(k, String(n))); report.numbered.push({ old: id, id: idMap.get(id) });
  }
  const ops = {};
  for (const [old, op] of Object.entries(src)) {
    const to = idMap.get(old); if (!to) continue;
    const { komis, ...rest } = op;   // eslint-disable-line no-unused-vars
    const preds = (op.preds || []).map((p) => { const t = String(p ?? '').trim(); if (!t) return ''; const n = idMap.get(t); if (!n) { if (!isNewId(t)) report.unknownPreds.push({ id: to, pred: t }); return t; } return n; }).filter(Boolean);
    ops[to] = { ...rest, preds };
  }
  return { ops, idMap, report };
}

/** Konwersja listy operacji z importu ([{lp, preds, komis, …}]) na nowe numery; zwraca listę w tej samej kolejności (bez pola komis). */
export function convertLegacyList(list) {
  const byLp = {}; for (const o of list) if (!(o.lp in byLp)) byLp[o.lp] = o;
  const { ops, idMap } = convertLegacyOps(byLp);
  const out = [];
  const seen = new Set();
  for (const o of list) {
    const to = idMap.get(o.lp); if (!to) continue;
    if (seen.has(o.lp)) { out.push({ ...o, lp: to, preds: ops[to].preds }); continue; }   // duplikat numeru: zostaje na liście (ostrzeżenie robi import)
    seen.add(o.lp); out.push({ ...ops[to], lp: to });
  }
  return out;
}

/** Krótkie podsumowanie raportu do okna migracji. */
export function reportLines(r) {
  const L = [];
  if (r.noKomis.length) L.push(`Bez komisu (dostają ${NO_KOMIS}): ${r.noKomis.length} – np. ${r.noKomis.slice(0, 8).join(', ')}`);
  if (r.badKomis.length) L.push(`Komis w innej formie niż RR/KKK (dostają ${NO_KOMIS}): ${r.badKomis.length} – ${r.badKomis.slice(0, 6).map((x) => `${x.id} „${x.komis}”`).join(', ')}`);
  if (r.mismatch.length) L.push(`Suboperacje z innym komisem niż operacja główna (dostają komis operacji głównej): ${r.mismatch.length} – np. ${r.mismatch.slice(0, 6).map((x) => `${x.id} (${x.komis} → ${x.parent})`).join(', ')}`);
  if (r.numbered.length) L.push(`Operacje bez numeru dostały kolejne numery: ${r.numbered.length} – np. ${r.numbered.slice(0, 6).map((x) => `${x.old} → ${x.id}`).join(', ')}`);
  if (r.unknownPreds.length) L.push(`Zależności wskazujące nieistniejące operacje (zostawione bez zmian): ${r.unknownPreds.length} – np. ${r.unknownPreds.slice(0, 6).map((x) => `${x.id} → ${x.pred}`).join(', ')}`);
  if (r.unknown && r.unknown.length) L.push(`Numery w nieznanej formie (zostawione bez zmian): ${r.unknown.length} – ${r.unknown.slice(0, 6).join(', ')}`);
  return L;
}
