// Karta ZN w bazie Firebase (Etap 1 przejścia z arkusza): zn_entries/{zn_nnnnn} = { lp, code, pct, who, date, damage, cause, createdAt, createdBy }, zn_meta/main = { next } (następny lp).
// Odczyt: każdy zalogowany; dodawanie wpisu: każdy zalogowany (jak dotąd narzędziowiec po oględzinach); zmiana, usuwanie i import – MASTER / GOD (reguły Firestore).
import { firebase } from './fb.js';
import { znId } from './logic/znDb.js';

/**
 * Wszystkie wpisy z bazy (wg lp). Oszczędnie (Zużycie Firebase): kopia na tym komputerze; z bazy licznik zn_meta/main (1 odczyt)
 * i tylko nowe wpisy (lp > ostatni w kopii). Całość od nowa po imporcie (zmiana importedAt) i raz na dobę.
 */
const ZN_CACHE = 'zks.cache.zn', DAY_MS = 24 * 3600 * 1000;
export async function loadZnEntries() {
  const { sdk, db } = await firebase();
  const col = sdk.collection(db, 'zn_entries'), now = Date.now();
  const meta = await sdk.getDoc(sdk.doc(db, 'zn_meta', 'main'));
  const md = meta.exists() ? meta.data() : {}, imp = Number(md.importedAt) || 0, next = Number(md.next) || 0;
  let c = null; try { c = JSON.parse(localStorage.getItem(ZN_CACHE) || 'null'); } catch { c = null; }
  if (!c || !Array.isArray(c.e) || c.imp !== imp || now - (c.full || 0) > DAY_MS) {
    const e = []; (await sdk.getDocs(col)).forEach((d) => e.push(d.data()));
    c = { full: now, imp, e };
  } else {
    const max = c.e.reduce((m, x) => Math.max(m, Number(x.lp) || 0), 0);
    if (!next || next - 1 > max) {
      const seen = new Set(c.e.map((x) => x.lp));
      (await sdk.getDocs(sdk.query(col, sdk.where('lp', '>', max)))).forEach((d) => { const x = d.data(); if (!seen.has(x.lp)) c.e.push(x); });
    }
  }
  try { localStorage.setItem(ZN_CACHE, JSON.stringify(c)); } catch { /* pełna pamięć – następnym razem całość */ }
  return c.e.slice().sort((a, b) => a.lp - b.lp);
}

/** Dodaje wpis { code, pct, who, date, damage, cause } z kolejnym numerem lp (transakcja – dwie osoby naraz dostaną różne numery). Zwraca wpis z lp. */
export async function addZnEntry(entry, user = '') {
  const { sdk, db } = await firebase();
  const metaRef = sdk.doc(db, 'zn_meta', 'main');
  let lp = 0;
  await sdk.runTransaction(db, async (tx) => {
    const m = await tx.get(metaRef);
    lp = m.exists() ? Number(m.data().next) || 1 : 1;
    tx.set(metaRef, { next: lp + 1 }, { merge: true });   // merge – zostaje importedAt (kopie wpisów w programach)
    tx.set(sdk.doc(db, 'zn_entries', znId(lp)), { lp, ...entry, createdAt: Date.now(), createdBy: String(user || '') });
  });
  return { lp, ...entry };
}

/** Import: zastępuje wszystkie wpisy w bazie wpisami [entries] (z entriesFromSheet) i ustawia licznik. MASTER / GOD. */
export async function importZnEntries(entries, user = '') {
  const { sdk, db } = await firebase();
  const old = await sdk.getDocs(sdk.collection(db, 'zn_entries'));
  const ops = [];
  old.forEach((d) => ops.push((b) => b.delete(d.ref)));
  const now = Date.now();
  for (const e of entries) ops.push((b) => b.set(sdk.doc(db, 'zn_entries', znId(e.lp)), { ...e, createdAt: now, createdBy: String(user || '') }));
  ops.push((b) => b.set(sdk.doc(db, 'zn_meta', 'main'), { next: Math.max(0, ...entries.map((e) => e.lp)) + 1, importedAt: now, importedBy: String(user || '') }));
  for (let i = 0; i < ops.length; i += 400) { const b = sdk.writeBatch(db); ops.slice(i, i + 400).forEach((o) => o(b)); await b.commit(); }
  return { entries: entries.length };
}

/** Kopia wpisów na tym komputerze po zmianie w bazie: [fn](tablica wpisów) → nowa tablica (bez ponownego czytania całej kolekcji). */
function patchCache(fn) {
  try { const c = JSON.parse(localStorage.getItem(ZN_CACHE) || 'null'); if (c && Array.isArray(c.e)) { c.e = fn(c.e); localStorage.setItem(ZN_CACHE, JSON.stringify(c)); } } catch { /* następnym razem całość */ }
}
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/** Zmiana wpisów (karta ZN jak arkusz): [entries] – pełne wpisy { lp, code, pct, who, date, damage, cause, … }. MASTER / GOD (reguły: zn_entries update). */
export async function updateZnEntries(entries, user = '') {
  const { sdk, db } = await firebase();
  const now = Date.now();
  const docs = entries.map((e) => clean({ ...e, editedAt: now, editedBy: String(user || '') }));
  for (let i = 0; i < docs.length; i += 400) { const b = sdk.writeBatch(db); docs.slice(i, i + 400).forEach((d) => b.set(sdk.doc(db, 'zn_entries', znId(d.lp)), d)); await b.commit(); }
  const by = new Map(docs.map((d) => [d.lp, d]));
  patchCache((list) => list.map((x) => by.get(x.lp) || x));
  return docs;
}

/** Usunięcie wpisów o numerach [lps]. MASTER / GOD. */
export async function deleteZnEntries(lps) {
  const { sdk, db } = await firebase();
  for (let i = 0; i < lps.length; i += 400) { const b = sdk.writeBatch(db); lps.slice(i, i + 400).forEach((lp) => b.delete(sdk.doc(db, 'zn_entries', znId(lp)))); await b.commit(); }
  const gone = new Set(lps);
  patchCache((list) => list.filter((x) => !gone.has(x.lp)));
}
