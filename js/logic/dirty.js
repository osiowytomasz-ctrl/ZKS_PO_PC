// Rejestr „niezapisanych zmian” programu: moduły zgłaszają, co zostało zmienione i gdzie powinno zostać zapisane. Korzystają z niego:
//  – znacznik ⚠ przy przycisku modułu w górnym pasku (np. Harmonogram), gdy są zmiany niezapisane,
//  – okno przy zamykaniu programu (lista miejsc ze zmianami i co należy zapisać).
// Źródło: funkcja zwracająca listę pozycji { module, severity: 'unsaved' | 'info', title, lines: [], hint, goto } (pusta = brak zmian).
// 'unsaved' – dane, które można stracić (szkic Harmonogramu, niezapisana karta pracy, pliki MPP poza wspólnym katalogiem); 'info' – do wiadomości
// (np. zmiany zapisane w bazie, a jeszcze niewysłane do arkusza – nie giną). Bez DOM i bez bazy – test: test/dirty.test.js.
const sources = new Map(), subs = new Set();
let queued = false;
/** Zgłasza zmianę stanu (grupuje wiele zgłoszeń w jedno wywołanie nasłuchujących). */
export function notifyDirty() { if (queued) return; queued = true; Promise.resolve().then(() => { queued = false; for (const f of [...subs]) { try { f(); } catch { /* nasłuch nie może psuć programu */ } } }); }
/** Rejestruje źródło; zwraca funkcję wyrejestrowania. */
export function registerDirty(id, fn) { sources.set(id, fn); notifyDirty(); return () => { if (sources.get(id) === fn) { sources.delete(id); notifyDirty(); } }; }
export function onDirty(cb) { subs.add(cb); return () => subs.delete(cb); }
/** Wszystkie pozycje ze wszystkich źródeł (błąd źródła jest pomijany). */
export function collectDirty() {
  const out = [];
  for (const [id, fn] of sources) { try { for (const it of fn() || []) out.push({ source: id, severity: 'unsaved', lines: [], ...it }); } catch { /* źródło niedostępne */ } }
  return out;
}
/** Pozycje „unsaved” modułu [module] (do znacznika przy przycisku; moduły zagnieżdżone mają własne mapowanie – patrz BADGE_OF). */
export const unsavedFor = (items, module) => items.filter((x) => x.severity === 'unsaved' && x.module === module);
/** Zbiór, który zgłasza każdą zmianę zawartości (np. zbiór niezapisanych dni w Raportach). */
export class NotifySet extends Set {
  add(v) { const had = this.has(v); super.add(v); if (!had) notifyDirty(); return this; }
  delete(v) { const r = super.delete(v); if (r) notifyDirty(); return r; }
  clear() { const n = this.size; super.clear(); if (n) notifyDirty(); }
}
/** Przycisk którego modułu w górnym pasku ma pokazać ostrzeżenie dla pozycji danego modułu (Raporty są w Mistrzu). */
export const BADGE_OF = { raporty: 'mistrz', kompetencje: 'mistrz' };
export const badgeModule = (m) => BADGE_OF[m] || m;
/** Tekst dla okna zamykania / podpowiedzi: pozycje pogrupowane na „do zapisania” i „do wiadomości”. */
export function splitDirty(items) { return { unsaved: items.filter((x) => x.severity === 'unsaved'), info: items.filter((x) => x.severity !== 'unsaved') }; }
