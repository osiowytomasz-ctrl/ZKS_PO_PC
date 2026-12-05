// Raporty w Firestore: rap_obst/{poniedziałek} (obstawa tygodnia), rap_days/{dzień} (karta pracy), rap_cfg/main (numery zezwoleń). Odczyt na żądanie,
// zapis całego dokumentu po kliknięciu „Zapisz” – bez nasłuchu (mniej zapytań do bazy). Układ danych: logic/raporty.js.
import { firebase } from './fb.js';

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
/** Dane kompetencji (komis własny pracownika): { id: {name, komis, …} } albo {}. */
export async function loadKomisMap() {
  try { const d = await readDoc('kp', 'main'); return (d && d.people) || {}; } catch { return {}; }
}
