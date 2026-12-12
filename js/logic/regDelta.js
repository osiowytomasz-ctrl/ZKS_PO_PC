// Odczyt rejestru „tylko zmiany” (Produkty – reg_pswt): kopia paczek na tym komputerze, z bazy tylko paczki zmienione od ostatniego odczytu.
// Kolumna kontrolna: każda paczka ma `at` (czas ostatniego zapisu), każdy produkt `t` (czas ostatniej zmiany wpisu) – po nich widać, gdzie była zmiana.
import { chunkOf } from './regDb.js';

export const DAY_MS = 24 * 3600 * 1000;
export const SKEW_MS = 10 * 60 * 1000;   // różnica zegarów komputerów
export const chunkId = (n) => `c${String(chunkOf(n)).padStart(3, '0')}`;

/** Całość od nowa: brak kopii, wymuszone, starsza niż doba albo był import (importedAt się zmienił). */
export function needFull(cache, meta, now, force = false) {
  return !!(force || !cache || !cache.chunks || now - (cache.full || 0) > DAY_MS || (Number(meta && meta.importedAt) || 0) !== (cache.imp || 0));
}

/** Paczki z nowymi numerami wpisów (licznik next wzrósł – także zapisy starszych wersji programu, bez `at`), bez już pobranych. */
export function chunksForNext(oldNext, newNext, have = new Set()) {
  const out = new Set();
  const a = Math.max(1, Number(oldNext) || 1), b = Number(newNext) || 0;
  for (let n = a; n < b && out.size < 50; n++) { const id = chunkId(n); if (!have.has(id)) out.add(id); }
  return [...out];
}

/** Wpisy z paczek { id: { at, r: { n: JSON } } } wg numeru. */
export function entriesOf(chunks) {
  const out = [];
  for (const c of Object.values(chunks || {})) for (const [n, json] of Object.entries((c && c.r) || {})) { try { out.push({ n: Number(n), ...JSON.parse(json) }); } catch { /* uszkodzony wpis pomijamy */ } }
  return out.sort((a, b) => a.n - b.n);
}

/** Wpisy zmienione albo dodane między dwoma odczytami (po `t` i treści). */
export function changedNumbers(before = [], after = []) {
  const old = new Map(before.map((e) => [e.n, JSON.stringify(e)]));
  return new Set(after.filter((e) => old.get(e.n) !== JSON.stringify(e)).map((e) => e.n));
}
