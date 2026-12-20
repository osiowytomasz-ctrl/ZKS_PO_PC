// Rejestry zużycia (ZP, ZwG) w bazie Firebase (Etap 1 przejścia z arkusza): reg_zp/{cnnn} i reg_zwg/{cnnn} = { r: { "<n>": "<JSON wpisu>" } } po CHUNK wpisów w dokumencie
// (n = numer wiersza arkusza, kolejne wpisy dostają kolejne numery), reg_meta/{klucz} = { next } – następny numer. Odczyt: każdy zalogowany; dopisywanie: każdy zalogowany
// (Skaner → pobranie części, formularz ZwG); import (zastąpienie danych) i usuwanie – MASTER / GOD (reguły Firestore).
import { firebase } from './fb.js';
import { chunkOf, CHUNK } from './logic/regDb.js';
import { needFull, chunksForNext, entriesOf, SKEW_MS } from './logic/regDelta.js';
import { cacheGet, cachePut } from './cacheDb.js';

// Rejestry czytane „tylko zmiany” (kopia paczek na komputerze): Produkty. Każdy zapis paczki ustawia `at`, wpis produktu – `t` (kolumna kontrolna).
const DELTA = new Set(['pswt']);
const stampOf = (key, rest) => (key === 'pswt' ? { ...rest, t: Date.now() } : rest);
// `at` paczki tylko w rejestrach czytanych „tylko zmiany” – reguły reg_zp / reg_zwg / reg_n do 1.270 pozwalały zmieniać w paczce wyłącznie `r` (zapis z `at` był odrzucany)
const atOf = (key) => (DELTA.has(key) ? { at: Date.now() } : {});
/** Zdarzenie zks:reg – zapis w rejestrze na tym komputerze (otwarte widoki, np. Produkty, przeliczają stany). */
const changed = (key) => { try { window.dispatchEvent(new CustomEvent('zks:reg', { detail: { key } })); } catch { /* poza przeglądarką */ } };

const col = (key) => `reg_${key}`;
const cid = (n) => `c${String(chunkOf(n)).padStart(3, '0')}`;

/** Wszystkie wpisy rejestru [key] ('zp' | 'zwg') z bazy, wg numeru n. */
export async function loadReg(key, opts = {}) {
  if (DELTA.has(key)) return loadRegDelta(key, opts);
  const { sdk, db } = await firebase();
  const snap = await sdk.getDocs(sdk.collection(db, col(key)));
  const out = [];
  snap.forEach((d) => { for (const [n, json] of Object.entries((d.data() || {}).r || {})) { try { out.push({ n: Number(n), ...JSON.parse(json) }); } catch { /* uszkodzony wpis pomijamy */ } } });
  return out.sort((a, b) => a.n - b.n);
}

/**
 * Rejestr z kopią na komputerze: z bazy tylko paczki z `at` nowszym niż w kopii (i paczki nowych numerów wg licznika), całość raz na dobę,
 * po imporcie albo z [opts.force]. Wynik jak loadReg; [opts.info] dostaje { full, chunks } – ile paczek przeczytano.
 */
async function loadRegDelta(key, opts = {}) {
  const { sdk, db } = await firebase();
  const ck = 'reg_' + key, now = Date.now(), colRef = sdk.collection(db, col(key));
  const [metaSnap, cache] = await Promise.all([sdk.getDoc(sdk.doc(db, 'reg_meta', key)), cacheGet(ck).catch(() => null)]);
  const meta = metaSnap.exists() ? metaSnap.data() : {};
  const put = (c, d) => { const x = d.data() || {}; c.chunks[d.id] = { at: Number(x.at) || 0, r: x.r || {} }; c.maxAt = Math.max(c.maxAt || 0, Number(x.at) || 0); };
  let c = cache, read = 0, full = false;
  if (needFull(cache, meta, now, opts.force)) {
    full = true;
    c = { full: now, maxAt: 0, imp: Number(meta.importedAt) || 0, next: Number(meta.next) || 0, chunks: {} };
    const snap = await sdk.getDocs(colRef); snap.forEach((d) => { put(c, d); read++; });
  } else {
    const got = new Set();
    const snap = await sdk.getDocs(sdk.query(colRef, sdk.where('at', '>', (c.maxAt || 0) - SKEW_MS)));
    snap.forEach((d) => { put(c, d); got.add(d.id); read++; });
    for (const id of chunksForNext(c.next, meta.next, got)) {
      const d = await sdk.getDoc(sdk.doc(db, col(key), id)); read++;
      if (d.exists()) put(c, d);
    }
    c.next = Math.max(Number(c.next) || 0, Number(meta.next) || 0);
  }
  await cachePut(ck, c).catch(() => {});   // bez kopii – następnym razem całość
  if (opts.info) opts.info({ full, chunks: read });
  return entriesOf(c.chunks);
}

/** Dokument reg_meta/{key} (next, importedAt, importedBy, count, + pola dodatkowe z importu, np. nagłówki PSWT) albo {}. */
export async function loadRegMeta(key) {
  const { sdk, db } = await firebase();
  const d = await sdk.getDoc(sdk.doc(db, 'reg_meta', key));
  return d.exists() ? d.data() : {};
}

/**
 * Dopisuje wpis do rejestru [key]; [n] – numer wiersza arkusza, gdy wpis jest jednocześnie zapisywany w arkuszu (tryb równoległy), inaczej następny wolny.
 * Transakcja: dwie osoby naraz nie dostaną tego samego numeru. Zwraca wpis z numerem n.
 */
export async function appendReg(key, entry, n = null) {
  const { sdk, db } = await firebase();
  const metaRef = sdk.doc(db, 'reg_meta', key);
  let used = 0;
  await sdk.runTransaction(db, async (tx) => {
    const m = await tx.get(metaRef);
    const next = m.exists() ? Number(m.data().next) || 1 : 1;
    used = n != null ? n : next;
    const { n: _drop, ...rest } = entry;
    tx.set(sdk.doc(db, col(key), cid(used)), { r: { [used]: JSON.stringify(stampOf(key, rest)) }, ...atOf(key) }, { merge: true });
    tx.set(metaRef, { next: Math.max(next, used + 1) }, { merge: true });   // merge – zostają nagłówki PSWT, układ karty i dane importu (bez tego „Nowy produkt” kasował nagłówki)
  });
  changed(key);
  return { n: used, ...entry };
}

/** Import: zastępuje wszystkie wpisy rejestru [key] wpisami [entries] (z entriesFromSheet) i ustawia licznik. MASTER / GOD. */
export async function importReg(key, entries, user = '', extraMeta = {}) {
  const { sdk, db } = await firebase();
  const old = await sdk.getDocs(sdk.collection(db, col(key)));
  const ops = [];
  old.forEach((d) => ops.push((b) => b.delete(d.ref)));
  const chunks = new Map();
  for (const { n, ...rest } of entries) { const id = cid(n); if (!chunks.has(id)) chunks.set(id, {}); chunks.get(id)[n] = JSON.stringify(rest); }
  const at = Date.now();
  for (const [id, r] of chunks) ops.push((b) => b.set(sdk.doc(db, col(key), id), { r, at }));
  ops.push((b) => b.set(sdk.doc(db, 'reg_meta', key), { next: Math.max(0, ...entries.map((e) => e.n)) + 1, importedAt: Date.now(), importedBy: String(user || ''), count: entries.length, chunk: CHUNK, ...extraMeta }));
  for (let i = 0; i < ops.length; i += 400) { const b = sdk.writeBatch(db); ops.slice(i, i + 400).forEach((o) => o(b)); await b.commit(); }
  changed(key);
  return { entries: entries.length, chunks: chunks.size };
}

/**
 * Zmiana istniejącego wpisu [n] rejestru [key] w jednej transakcji: [fn](wpis) → { entry } (zapis), { conflict } albo { error } (bez zapisu). Wynik: to, co zwróciło [fn], albo { error: 'badrow' }.
 * Używane przez Zakupy (edycja komórek, realizacja zakupu).
 */
export async function updateReg(key, n, fn) {
  const { sdk, db } = await firebase();
  const ref = sdk.doc(db, col(key), cid(n));
  const out = await sdk.runTransaction(db, async (tx) => {
    const snap = await tx.get(ref), json = snap.exists() ? ((snap.data() || {}).r || {})[n] : null;
    if (!json) return { error: 'badrow' };
    const res = fn({ n, ...JSON.parse(json) });
    if (res && res.entry) { const { n: _drop, ...rest } = res.entry; tx.set(ref, { r: { [n]: JSON.stringify(stampOf(key, rest)) }, ...atOf(key) }, { merge: true }); }
    return res;
  });
  if (out && out.entry) changed(key);
  return out;
}

/** Jeden wpis [n] rejestru [key] wprost z serwera (jeden dokument) albo null. */
export async function readReg(key, n) {
  const { sdk, db } = await firebase();
  const snap = await sdk.getDoc(sdk.doc(db, col(key), cid(n))), json = snap.exists() ? ((snap.data() || {}).r || {})[n] : null;
  if (!json) return null;
  try { return { n: Number(n), ...JSON.parse(json) }; } catch { return null; }
}

/** Usuwa wpis [n] z rejestru [key] (np. przeniesienie zakupu do archiwum). Reguły: zapis w danym rejestrze. */
export async function deleteReg(key, n) {
  const { sdk, db } = await firebase();
  await sdk.setDoc(sdk.doc(db, col(key), cid(n)), { r: { [n]: sdk.deleteField() }, ...atOf(key) }, { merge: true });
  changed(key);
}
