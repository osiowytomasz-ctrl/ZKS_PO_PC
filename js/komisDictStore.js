// Słownik komisów z modułu Kierownik (kier_inf/main) dla innych modułów (Raporty, Harmonogram): wczytywany raz na sesję, w tle.
// Bez prawa odczytu (reguły Firestore) – pusty słownik, bez komunikatu. Po wczytaniu woła zarejestrowane odświeżenia.
import { buildDict } from './logic/komisDict.js';

let dict = new Map(), list = [], loading = null, loaded = false;
const subs = new Set();

/** Wczytanie słownika (raz; [force] – ponownie). Zwraca Map klucz → wpis. */
export function loadKomisDict(force = false) {
  if (loading && !force) return loading;
  loading = (async () => {
    try { const { loadInf } = await import('./kierownikStore.js'); list = await loadInf(); } catch { list = []; }
    dict = buildDict(list); loaded = true;
    for (const fn of subs) { try { fn(dict); } catch { /* odświeżenie widoku */ } }
    return dict;
  })();
  return loading;
}
/** Bieżący słownik (pusty, dopóki się nie wczyta). */
export const komisDict = () => dict;
/** Lista wpisów słownika. */
export const komisList = () => list;
export const komisDictLoaded = () => loaded;
/** Odświeżenie po wczytaniu słownika; zwraca funkcję wypisującą. */
export function onKomisDict(fn) { subs.add(fn); return () => subs.delete(fn); }
/** Podmiana słownika po zapisie w Kierowniku (bez ponownego odczytu z bazy). */
export function setKomisDict(l) {
  list = l || []; dict = buildDict(list); loaded = true; loading = Promise.resolve(dict);
  for (const fn of subs) { try { fn(dict); } catch { /* odświeżenie widoku */ } }
}
