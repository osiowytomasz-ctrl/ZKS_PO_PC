// Pamięć Przeglądarki MPP: wczytane pliki (dane zadań, zależności, zasoby) są zapamiętywane na tym komputerze (IndexedDB), więc przypadkowe zamknięcie okna,
// odświeżenie albo ponowne uruchomienie programu nie kasuje pracy. Lista (nazwy, rozmiary, czy zapisano w katalogu bazy) jest też w localStorage – dzięki temu program
// od startu wie, że są pliki niezapisane w katalogu bazy, i ostrzega o nich (logic/dirty.js). Nie używa Firebase ani arkusza.
import { registerDirty, notifyDirty } from '../logic/dirty.js';

const META_KEY = 'zks.mpp.session', DB = 'zks-mpp', STORE = 'kv';
const metaGet = () => { try { const v = JSON.parse(localStorage.getItem(META_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const metaSet = (v) => { try { localStorage.setItem(META_KEY, JSON.stringify(v)); } catch { /* brak pamięci */ } };
function idb() { return new Promise((res, rej) => { if (typeof indexedDB === 'undefined') return rej(new Error('brak IndexedDB')); const rq = indexedDB.open(DB, 1); rq.onupgradeneeded = () => rq.result.createObjectStore(STORE); rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); }); }
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function putMany(entries, removeKeys) {
  const db = await idb(), tx = db.transaction(STORE, 'readwrite'), os = tx.objectStore(STORE);
  for (const k of removeKeys) os.delete('store:' + k);
  for (const e of entries) if (e.store) os.put(e.store, 'store:' + e.key);
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
}
export const entryKey = (e) => String(e.hash || (e.store && e.store.hash) || e.name) + '__' + String(e.komis || '');
let live = null, timer = 0;   // live – lista plików aktualnie w widoku (null – widok jeszcze nie otwarty w tej sesji)

/** Wczytuje zapamiętane pliki: [{ key, name, size, komis, hash, saved, fromDb, at, store }]. */
export async function loadMppSession() {
  const meta = metaGet(), out = [];
  if (!meta.length) return out;
  try { const db = await idb(), os = db.transaction(STORE).objectStore(STORE); for (const m of meta) { const store = await req(os.get('store:' + m.key)); if (store) out.push({ ...m, store }); } } catch { /* uszkodzona pamięć – zaczynamy od zera */ }
  return out;
}
/** Zapamiętuje bieżącą listę plików (z opóźnieniem – wiele zmian naraz = jeden zapis). */
export function persistMppSession(entries) {
  live = entries; notifyDirty();
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const prev = metaGet(), keys = new Set(entries.map((e) => entryKey(e)));
    const meta = entries.map((e) => ({ key: entryKey(e), name: e.name, size: e.size || 0, komis: e.komis || '', hash: e.hash || (e.store && e.store.hash) || '', saved: !!e.saved || !!e.fromDb, fromDb: !!e.fromDb, at: e.at || Date.now() }));
    try { await putMany(entries.map((e) => ({ ...e, key: entryKey(e) })), prev.map((p) => p.key).filter((k) => !keys.has(k))); metaSet(meta); } catch (err) { console.warn('Pamięć MPP:', err); metaSet(meta); }
    notifyDirty();
  }, 400);
}
/** Pliki, których nie ma w katalogu bazy (do ostrzeżeń). */
const unsaved = () => (live ? live.map((e) => ({ name: e.name, size: e.size || 0, saved: !!e.saved || !!e.fromDb })) : metaGet().map((m) => ({ name: m.name, size: m.size, saved: !!m.saved }))).filter((x) => !x.saved);
registerDirty('mpp', () => {
  const list = unsaved(); if (!list.length) return [];
  return [{ module: 'harmonogram-fb', severity: 'unsaved', title: 'Harmonogram → Przeglądarka MPP: pliki niezapisane w katalogu bazy', lines: list.slice(0, 12).map((x) => `${x.name}${x.size ? ` (${(x.size / 1e6).toFixed(1)} MB)` : ''}`).concat(list.length > 12 ? [`… i ${list.length - 12} kolejnych`] : []),
    hint: 'Dane są zapamiętane na tym komputerze, ale nie ma ich we wspólnym katalogu. Otwórz „📂 MPP” → „💾 Zapisz…” i zapisz w katalogu bazy (albo usuń pliki z widoku).' }];
});
