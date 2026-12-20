// Katalog wskazany przez użytkownika (File System Access, tylko odczyt) zapamiętany w pamięci przeglądarki (IndexedDB) – PC i przeglądarka (Chrome/Edge).
// Po ponownym uruchomieniu przeglądarka może wymagać potwierdzenia dostępu – ensureRead(h, true) tylko z kliknięcia (gest użytkownika).
import { cacheGet, cachePut } from '../cacheDb.js';

export const canPickDir = () => typeof window !== 'undefined' && !!window.showDirectoryPicker;
export const NO_FS = 'Ta przeglądarka nie pozwala czytać folderów z dysku (np. Safari / iPhone). Użyj programu PC albo Chrome / Edge na komputerze.';

const mem = new Map();   // ostatnie wybory w tej sesji (gdy zapis w IndexedDB się nie uda)
/** Zapamiętany katalog [key] (uchwyt) albo null. */
export async function savedDir(key) { try { const h = await cacheGet('dirh.' + key); if (h && h.kind === 'directory') return h; } catch { /* */ } return mem.get(key) || null; }
/** Okno wyboru katalogu; zapamiętuje wybór. null – anulowano. */
export async function pickDir(key) {
  try { const h = await window.showDirectoryPicker({ id: 'zks-' + key, mode: 'read' }); mem.set(key, h); try { await cachePut('dirh.' + key, h); } catch { /* bez pamięci */ } return h; }
  catch (e) { if (e && e.name === 'AbortError') return null; throw e; }
}
/** Czy wolno czytać katalog; [ask] – zapytaj (tylko po kliknięciu). */
export async function ensureRead(h, ask = false) {
  try { if (await h.queryPermission({ mode: 'read' }) === 'granted') return true; return ask ? (await h.requestPermission({ mode: 'read' })) === 'granted' : false; } catch { return false; }
}
/** Podkatalogi [dir] posortowane jak w Eksploratorze: [[nazwa, uchwyt]]. */
export async function subdirs(dir) {
  const a = []; for await (const [n, x] of dir.entries()) if (x.kind === 'directory') a.push([n, x]);
  return a.sort((x, y) => x[0].localeCompare(y[0], 'pl', { numeric: true }));
}

// ---------- katalog baz: jedyne miejsce, w którym program zapisuje pliki baz wyszukiwarek (KT, KTK, MPP) ----------
export const BAZY_NAME = '###BAZY###';
export const BAZY_PATH = 'Z:\\PO_Obróbka mechaniczna\\###BAZY###';
/** Czy katalog to katalog baz (przeglądarka nie podaje pełnej ścieżki – sprawdzana nazwa ostatniego członu). */
export const isBazyDir = (d) => !!d && String(d.name || '').trim().toUpperCase() === BAZY_NAME;
export const BAZY_ONLY = `Zapis plików baz jest dozwolony tylko w katalogu ${BAZY_PATH}.`;
/**
 * Program PC: katalog baz podłączony automatycznie (main: bazyDir.cjs) – uchwyt jak katalog File System Access (getFileHandle, getFile, createWritable,
 * queryPermission), bez wskazywania katalogu i pytań o dostęp; null – nie program PC albo katalog niedostępny (np. dysk Z: niepodłączony).
 */
export async function nativeBazy() {
  const z = typeof window !== 'undefined' && window.zks;
  if (!z || !z.bazyStat) return null;
  let st; try { st = await z.bazyStat(); } catch { return null; }
  if (!st || !st.ok) return null;
  const notFound = () => Object.assign(new Error('brak pliku'), { name: 'NotFoundError' });
  const fileH = (name, create) => ({
    kind: 'file', name,
    async getFile() {
      const r = await z.bazyRead(name);
      if (!r || !r.ok) { if (!r || r.code === 'ENOENT') throw notFound(); throw new Error(r.error || 'nie odczytano pliku'); }
      return new File([r.data], name, { type: 'application/json', lastModified: Math.round(r.mtime) || Date.now() });
    },
    async createWritable() {
      const parts = [];
      return { write: async (x) => { parts.push(typeof x === 'string' ? x : new TextDecoder().decode(x)); }, close: async () => { const r = await z.bazyWrite(name, parts.join('')); if (!r || !r.ok) throw new Error((r && r.error) || 'nie zapisano pliku'); } };
    },
    _create: create,
  });
  return {
    kind: 'directory', name: BAZY_NAME, path: st.path || BAZY_PATH, native: true,
    async getFileHandle(name, opts = {}) {
      if (opts.create) return fileH(name, true);
      const r = await z.bazyRead(name);   // sprawdzenie, czy plik jest (jak w File System Access)
      if (!r || !r.ok) { if (!r || r.code === 'ENOENT') throw notFound(); throw new Error(r.error || 'nie odczytano pliku'); }
      return fileH(name, false);
    },
    async queryPermission() { return 'granted'; },
    async requestPermission() { return 'granted'; },
    isSameEntry: async (o) => !!(o && o.native),
  };
}
/** Katalog baz (wspólny dla KT, KTK i MPP): program PC – automatycznie Z:\PO_Obróbka mechaniczna\###BAZY###; inaczej zapamiętany wybór albo null. */
export const savedBazy = async () => (await nativeBazy()) || savedDir('bazy');
/** Wybór katalogu baz; null – anulowano. */
export const pickBazy = () => pickDir('bazy');
