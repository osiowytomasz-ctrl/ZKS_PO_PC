// Raporty w Firestore: rap_obst/{poniedziałek} (obstawa tygodnia), rap_days/{dzień} (karta pracy), rap_cfg/main (numery zezwoleń). Odczyt na żądanie,
// zapis całego dokumentu po kliknięciu „Zapisz” – bez nasłuchu (mniej zapytań do bazy). Układ danych: logic/raporty.js.
import { firebase } from './fb.js';
import { syncKomisMirror, loadKomisMirror } from './komisMirror.js';

const clean = (o) => JSON.parse(JSON.stringify(o ?? {}));
async function readDoc(coll, id) {
  const { sdk, db } = await firebase();
  const s = await sdk.getDoc(sdk.doc(db, coll, id));
  return s.exists() ? s.data() : null;
}
async function writeDoc(coll, id, data) {
  const { sdk, db } = await firebase();
  await sdk.setDoc(sdk.doc(db, coll, id), clean(data));
}

export const loadObst = async (monday) => ((await readDoc('rap_obst', monday)) || {}).cells || {};
export const saveObst = (monday, cells, by = '') => writeDoc('rap_obst', monday, { week: monday, cells, by, at: Date.now() });
export const loadDay = async (iso) => ((await readDoc('rap_days', iso)) || {}).rows || {};
export const saveDay = (iso, rows, by = '') => writeDoc('rap_days', iso, { date: iso, rows, by, at: Date.now() });
/** Karty dni [isos] równolegle: { iso: { rows } } (dni bez karty pomijane). */
export async function loadDays(isos) {
  const list = await Promise.all(isos.map(async (iso) => [iso, await loadDay(iso)]));
  return Object.fromEntries(list.filter(([, rows]) => Object.keys(rows).length).map(([iso, rows]) => [iso, { rows }]));
}
export const loadCfg = async () => (await readDoc('rap_cfg', 'main')) || {};
export const saveCfg = (cfg) => writeDoc('rap_cfg', 'main', cfg);
/**
 * Komis własny (obciążający) pracowników: { id: {name, komis, …} } albo {}. Pełne Kompetencje (kp/main) czyta MASTER / GOD w Kompetencjach – wtedy
 * odświeża też kopię samych komisów (kp_komis/main); pozostali (np. mistrz z poziomem CLERIK w Kompetencjach) czytają tę kopię.
 */
export async function loadKomisMap() {
  try { const d = await readDoc('kp', 'main'); if (d && d.people) { syncKomisMirror(d.people); return d.people; } } catch { /* brak prawa do pełnych Kompetencji – kopia komisów */ }
  try { return await loadKomisMirror(); } catch { return {}; }
}

// ---------- rejestr zezwoleń: rap_zez/{rok_R|U_nnnn} = { year, kind, n, number, unit, date, dates[], permit{days,total}, place, by, at, imported? } ----------
/** Wszystkie zezwolenia z rejestru (od najnowszego numeru); [year] – tylko ten rok. */
export async function loadPermits(year) {
  const { sdk, db } = await firebase();
  const snap = await sdk.getDocs(sdk.collection(db, 'rap_zez'));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((p) => !year || Number(p.year) === Number(year))
    .sort((a, b) => b.year - a.year || a.kind.localeCompare(b.kind) || b.n - a.n);
}
export const loadPermit = (id) => readDoc('rap_zez', id);
export const savePermit = (id, data) => writeDoc('rap_zez', id, data);
/** Kilka wpisów naraz (uzupełnianie numerów) – paczkami po 400. */
export async function savePermits(list) {
  const { sdk, db } = await firebase();
  for (let i = 0; i < list.length; i += 400) {
    const b = sdk.writeBatch(db);
    for (const p of list.slice(i, i + 400)) { const { id, ...data } = p; b.set(sdk.doc(db, 'rap_zez', id), clean(data)); }
    await b.commit();
  }
}
export async function deletePermit(id) { const { sdk, db } = await firebase(); await sdk.deleteDoc(sdk.doc(db, 'rap_zez', id)); }
