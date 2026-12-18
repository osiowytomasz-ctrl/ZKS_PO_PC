// Kierownik w Firestore: kier_hist/{RRRR-MM[~n]} (wiersze historii jako teksty rozdzielone tabulatorem – jeden dokument na miesiąc),
// kier_inf/main (słownik zleceń), kier_cfg/main (nazwy maszyn, aliasy nazwisk, stawka, rev = znacznik zmiany danych).
// Historia (kier_hist) – tylko z kopii w IndexedDB tego komputera; z bazy pobiera ją wyłącznie użytkownik GOD/MASTER na żądanie (downloadHistory).
// Kopia starsza niż tydzień albo starsza niż zmiana w bazie (rev w kier_cfg) – komunikat o aktualizacji, bez samodzielnego pobierania. Logika danych: logic/kierownik.js.
import { firebase } from './fb.js';
import * as K from './logic/kierownik.js';
import * as P from './logic/payroll.js';
import * as E from './logic/kierEdit.js';
import { unpackMonths } from './logic/grafikFb.js';
import { stationList } from './logic/harmModel.js';

const clean = (o) => JSON.parse(JSON.stringify(o ?? {}));
const IDB = { name: 'zks-kierownik', store: 'kv' };
function idb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('brak IndexedDB'));
    const rq = indexedDB.open(IDB.name, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(IDB.store);
    rq.onsuccess = () => resolve(rq.result); rq.onerror = () => reject(rq.error);
  });
}
async function cacheGet(key) { try { const db = await idb(); return await new Promise((res) => { const r = db.transaction(IDB.store).objectStore(IDB.store).get(key); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }); } catch { return null; } }
async function cacheSet(key, val) { try { const db = await idb(); await new Promise((res) => { const t = db.transaction(IDB.store, 'readwrite'); t.objectStore(IDB.store).put(val, key); t.oncomplete = () => res(); t.onerror = () => res(); }); } catch { /* bez pamięci podręcznej */ } }
async function cacheDel(key) { try { const db = await idb(); await new Promise((res) => { const t = db.transaction(IDB.store, 'readwrite'); t.objectStore(IDB.store).delete(key); t.oncomplete = () => res(); t.onerror = () => res(); }); } catch { /* */ } }

async function readDoc(coll, id) { const { sdk, db } = await firebase(); const s = await sdk.getDoc(sdk.doc(db, coll, id)); return s.exists() ? s.data() : null; }
async function writeDoc(coll, id, data) { const { sdk, db } = await firebase(); await sdk.setDoc(sdk.doc(db, coll, id), clean(data)); }

export const loadCfg = async () => (await readDoc('kier_cfg', 'main')) || {};
/** Zapis ustawień (scala z istniejącymi); [bumpRev] – oznacza zmianę danych dla pamięci podręcznych innych komputerów. */
export async function saveCfg(patch, { bumpRev = false } = {}) {
  const cur = await loadCfg(); const next = { ...cur, ...patch }; if (bumpRev) next.rev = Date.now(); await writeDoc('kier_cfg', 'main', next); return next;
}
export const cfgFromDoc = (c) => ({
  mpk: Object.fromEntries((c.mpk || []).map((s) => String(s).split('\t')).filter((a) => a[0])), aliases: Object.fromEntries((c.aliases || []).map((s) => String(s).split('\t')).filter((a) => a[0] && a[1])),
  rate: Number(c.rate) || 0, capacity: Number(c.capacity) || 8, rev: c.rev || 0,
});
export const cfgToDoc = (cfg) => ({ mpk: Object.entries(cfg.mpk || {}).map(([k, v]) => `${k}\t${v}`), aliases: Object.entries(cfg.aliases || {}).map(([k, v]) => `${k}\t${v}`), rate: Number(cfg.rate) || 0, capacity: Number(cfg.capacity) || 8 });

export async function loadInf() { const d = await readDoc('kier_inf', 'main'); return d ? (d.list || []).map(K.decodeInf) : []; }
export async function saveInf(list) { await writeDoc('kier_inf', 'main', { list: list.map(K.encodeInf), n: list.length, at: Date.now() }); await saveCfg({}, { bumpRev: true }); }

/** Historia tylko z pamięci podręcznej tego komputera: { rows, docs, at, rev } albo null (Harmonogram i Kierownik nie czytają kier_hist same). */
export async function cachedHistory() {
  const c = await cacheGet('hist');
  return c && Array.isArray(c.rows) ? c : null;
}
/**
 * Pobranie całej historii z bazy do pamięci podręcznej – tylko na żądanie użytkownika GOD albo MASTER (moduł Kierownik; reguły Firestore: krManage).
 * [rev] – znacznik danych z kier_cfg zapisany przy kopii. Zwraca { rows, docs, at, rev }. [onProgress](done, total, text).
 */
export async function downloadHistory(rev, onProgress = () => {}) {
  const { sdk, db } = await firebase();
  onProgress(0, 1, 'czytam dokumenty z bazy…');
  const snap = await sdk.getDocs(sdk.collection(db, 'kier_hist'));
  const rows = []; let n = 0; const total = snap.size;
  snap.forEach((d) => { const x = d.data(); const ym = K.ymOfDocId(d.id); for (const s of x.rows || []) rows.push(K.decodeRow(s, ym)); n++; });
  onProgress(total, total, `${total} dok.`);
  const val = { rev: rev || 0, rows, docs: n, at: Date.now() };
  await cacheSet('hist', val);
  return val;
}
export const dropCache = () => cacheDel('hist');

/** Zapis miesięcy: [packed] = { 'RRRR-MM': [teksty] } (całe miesiące – zastępują poprzednie dokumenty miesiąca). [onProgress](done,total). */
export async function saveMonths(packed, onProgress = () => {}, by = '', { keepParts = false } = {}) {   // [keepParts] – nadmiarowe części opróżnia zamiast usuwać (edycja od MASTER: reguły bez usuwania)
  const { sdk, db } = await firebase();
  const yms = Object.keys(packed).sort(), writes = [], parts = {};
  for (const ym of yms) { const docs = K.splitMonthDocs(ym, packed[ym]); parts[ym] = docs.length; for (const doc of docs) writes.push({ id: doc.id, data: { ym, part: doc.part, n: doc.rows.length, rows: doc.rows, by, at: Date.now() } }); }
  const total = writes.length; let done = 0, deleted = 0;
  for (let i = 0; i < writes.length; i += 10) {
    const b = sdk.writeBatch(db);
    for (const w of writes.slice(i, i + 10)) b.set(sdk.doc(db, 'kier_hist', w.id), clean(w.data));
    await b.commit(); done += Math.min(10, writes.length - i); onProgress(done, total);
  }
  // nadmiarowe części miesiąca z poprzedniego zapisu (np. ‘RRRR-MM~3’, gdy teraz są tylko 2 części)
  for (const ym of yms) for (let p = parts[ym] + 1; p < parts[ym] + 20; p++) {
    const id = `${ym}~${p}`; const s = await sdk.getDoc(sdk.doc(db, 'kier_hist', id)); if (!s.exists()) break; if (keepParts) { if ((s.data().rows || []).length) await sdk.setDoc(sdk.doc(db, 'kier_hist', id), { ym, part: p, n: 0, rows: [], by, at: Date.now() }); } else await sdk.deleteDoc(sdk.doc(db, 'kier_hist', id)); deleted++;
  }
  await saveCfg({ histAt: Date.now() }, { bumpRev: true });   // kopia w pamięci zostaje – „w bazie są nowsze dane”, pobranie na żądanie
  return { docs: writes.length, deleted };
}
/** Usunięcie miesięcy z bazy (tylko GOD w programie). */
export async function deleteMonths(yms) {
  const { sdk, db } = await firebase(); const snap = await sdk.getDocs(sdk.collection(db, 'kier_hist')); const ids = [];
  snap.forEach((d) => { if (yms.includes(K.ymOfDocId(d.id))) ids.push(d.id); });
  for (const id of ids) await sdk.deleteDoc(sdk.doc(db, 'kier_hist', id));
  await saveCfg({}, { bumpRev: true }); return ids.length;
}

// ---- Wypłaty i premie: kier_pay/main (zasady + stawki pracowników), kier_pay/adj_RRRR (korekty miesięcy). Tylko GOD (reguły Firestore). ----
export async function loadPay() {
  const d = (await readDoc('kier_pay', 'main')) || {};
  return { rules: P.cleanRules(d.rules), emps: new Map((d.emps || []).map(P.decodeEmp).filter(Boolean)), by: d.by || '', at: d.at || 0, exists: !!d.at };
}
export async function savePay({ rules, emps }, by = '') { await writeDoc('kier_pay', 'main', { rules: P.cleanRules(rules), emps: [...emps].map(([n, e]) => P.encodeEmp(n, e)), by, at: Date.now() }); }
export async function loadAdj(ym) { const d = (await readDoc('kier_pay', 'adj_' + ym.slice(0, 4))) || {}; return new Map((d[ym] || []).map(P.decodeAdj).filter(Boolean)); }
export async function saveAdj(ym, map, by = '') {
  const id = 'adj_' + ym.slice(0, 4), d = (await readDoc('kier_pay', id)) || {};
  d[ym] = [...map].filter(([, a]) => a && (a.bonusOverride != null || a.add || a.uzn || a.note)).map(([n, a]) => P.encodeAdj(n, a)); d.by = by; d.at = Date.now(); await writeDoc('kier_pay', id, d);
}
/** Grafik miesiąca „RRRR-MM” (jednorazowy odczyt): pracownicy, kody dni i święta – do liczenia nieobecności (L4). */
export async function loadGrafikMonth(ym) {
  const meta = (await readDoc('gr_meta', 'main')) || {}, day = (await readDoc('gr_days', ym)) || {}, cfg = (await readDoc('config', 'main')) || {};
  const hol = new Set([...(cfg.holidays || []).map((x) => (typeof x === 'string' ? x : x && x.date)), ...(meta.holidays || [])].filter(Boolean));
  return { people: meta.people || [], codes: unpackMonths({ [ym]: day }).codes, holidays: hol, stations: stationList(cfg) };
}
/** Matryca kompetencji (kp/main: people, skills) – umiejętności i punkty pracowników; bez dostępu (MASTER / GOD) – null. */
export async function loadCompetence() { try { return await readDoc('kp', 'main'); } catch { return null; } }
/** Pracownicy z Grafiku (gr_meta/main.people): nazwisko, stanowisko, znacznik brygadzisty. Bez dostępu – pusta lista. */
export async function loadPeople() { try { return ((await readDoc('gr_meta', 'main')) || {}).people || []; } catch { return []; } }
/** Stanowiska z kolorami (te same co w Grafiku i Harmonogramie: domyślne + ustawienia z config/main). Bez dostępu – tylko domyślne. */
export async function loadStations() { try { return stationList(await readDoc('config', 'main')); } catch { return stationList(null); } }

/**
 * Edycja wierszy archiwum (Kierownik > Dane): [changes] – [{ orig, next }]. Czyta z bazy aktualne dokumenty miesięcy, podmienia wiersze (szuka ich po treści),
 * zapisuje miesiące i oznacza zmianę danych (kier_cfg.rev); kopia w pamięci podręcznej dostaje [allRows] i nowy znacznik (bez „w bazie są nowsze dane”).
 * Zwraca { missing } – wiersze, których w bazie już nie było (nic z nimi nie zrobiono).
 */
export async function editHistory(changes, allRows, by = '') {
  const { sdk, db } = await firebase();
  const yms = [...new Set(changes.flatMap((c) => [c.orig.date.slice(0, 7), c.next.date.slice(0, 7)]))].sort();
  const months = {};
  for (const ym of yms) {
    const lines = [];
    for (let p = 1; p < 40; p++) { const s = await sdk.getDoc(sdk.doc(db, 'kier_hist', p === 1 ? ym : `${ym}~${p}`)); if (!s.exists()) break; lines.push(...(s.data().rows || [])); }
    months[ym] = lines;
  }
  const { months: out, missing } = E.swapRows(months, changes);
  if (Object.keys(out).length) {
    const packed = K.packMonths(Object.values(out).flat()); for (const ym of Object.keys(out)) if (!packed[ym]) packed[ym] = [];
    await saveMonths(packed, () => {}, by, { keepParts: true });
    const cfg = await loadCfg(), c = await cacheGet('hist');
    if (c) await cacheSet('hist', { ...c, rows: allRows, rev: cfg.rev || c.rev });
  }
  return { missing };
}
