// Kopie danych z bazy na tym komputerze (IndexedDB – duże dane, np. paczki Produktów; localStorage ma za mało miejsca).
const DB = 'zks-cache', STORE = 'kv';
let opening = null;
/** Prośba o trwałe miejsce (przeglądarka / iPhone): bez niej przy braku miejsca albo po dłuższej przerwie kopia (np. Harmonogramu) może zostać usunięta
 *  i program pobrałby wszystko od nowa. Bez okienka dla użytkownika; odmowa – kopia działa jak dotąd. */
function askPersist() {
  try { if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) navigator.storage.persisted().then((p) => (p ? true : navigator.storage.persist())).catch(() => {}); } catch { /* brak API */ }
}
function idb() {
  if (!opening) opening = new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') return rej(new Error('brak IndexedDB'));
    const rq = indexedDB.open(DB, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
    rq.onsuccess = () => { askPersist(); res(rq.result); };
    rq.onerror = () => { opening = null; rej(rq.error); };
  });
  return opening;
}
const req = (mode, fn) => idb().then((d) => new Promise((res, rej) => { const q = fn(d.transaction(STORE, mode).objectStore(STORE)); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }));
/** Odczyt kopii [key] albo null. */
export const cacheGet = (key) => req('readonly', (s) => s.get(key)).then((v) => v ?? null);
/** Zapis kopii [key]. */
export const cachePut = (key, value) => req('readwrite', (s) => s.put(value, key));
