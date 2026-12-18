// „Moje widoki” tabel (wspólne dla wielu modułów): zapisany zestaw filtrów kolumn, sortowania, szukania i widocznych kolumn pod jedną nazwą.
// Przełączanie widoków przyciskiem „👁 Widoki” nad tabelą (views/myViews.js). Zapis na tym komputerze (localStorage), osobno dla każdej tabeli.
// Czyste funkcje – testy: test/my-views.test.js.
//
// Widok: { id, name, f: { klucz: filtr spakowany } | null, sorts: [{ key, ascending }] | null, q: tekst | null, cols: [widoczne klucze] | null, x: dodatki modułu | null }
//   f / sorts / q = null – widok nie zmienia filtrów (zostają bieżące); cols = null – widok nie zmienia kolumn.
import { packFilters, unpackFilters } from './viewMemory.js';

const PREFIX = 'zks.myviews.';
const uid = () => 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const cleanSorts = (s) => (Array.isArray(s) ? s : []).filter((x) => x && typeof x.key === 'string').map((x) => ({ key: x.key, ascending: x.ascending !== false }));
const toList = (c) => (c == null ? null : [...c].map(String));

/**
 * Nowy widok z bieżącego stanu tabeli. [state] = { filters (filtry kolumn jak w tableFilter.js), sorts, q, cols (Set / lista widocznych kolumn albo null), x }.
 * [withFilters] – zapisz filtry, sortowanie i szukanie; [withCols] – zapisz widoczne kolumny.
 */
export function makeView(name, state = {}, { withFilters = true, withCols = true } = {}) {
  return {
    id: uid(), name: String(name || '').trim() || 'Widok',
    f: withFilters ? packFilters(state.filters || {}) : null,
    sorts: withFilters ? cleanSorts(state.sorts) : null,
    q: withFilters ? String(state.q || '') : null,
    cols: withCols && state.cols != null ? toList(state.cols) : null,
    x: state.x !== undefined && withFilters ? JSON.parse(JSON.stringify(state.x)) : null,
  };
}

/** Ten sam widok z bieżącymi ustawieniami (to, co widok zapisuje: filtry i/lub kolumny). */
export function updateView(view, state) {
  const n = makeView(view.name, state, { withFilters: view.f != null, withCols: view.cols != null });
  return { ...n, id: view.id };
}

/**
 * Stan tabeli po przełączeniu na widok. [cur] – bieżący stan (to, czego widok nie zapisuje, zostaje), [keys] – znane kolumny (nieznane pomijane).
 * Widok z kolumnami, które dziś nie istnieją, pokazuje tylko istniejące; gdy żadna nie istnieje – kolumny bez zmian.
 */
export function applyView(view, cur = {}, keys = null) {
  const ok = keys ? new Set(keys) : null, known = (k) => !ok || ok.has(k);
  const out = { filters: cur.filters || {}, sorts: cur.sorts || [], q: cur.q || '', cols: cur.cols ?? null, x: cur.x };
  if (view.f != null) {
    out.filters = Object.fromEntries(Object.entries(unpackFilters(view.f)).filter(([k]) => known(k)));
    out.sorts = cleanSorts(view.sorts).filter((s) => known(s.key));
    out.q = String(view.q || '');
    if (view.x != null) out.x = JSON.parse(JSON.stringify(view.x));
  }
  if (view.cols != null) { const c = view.cols.filter(known); if (c.length) out.cols = c; }
  return out;
}

const sortedJson = (o) => JSON.stringify(Object.keys(o || {}).sort().map((k) => [k, Array.isArray(o[k]) ? [...o[k]].map(String).sort() : o[k]]));

/** Czy bieżący stan odpowiada widokowi (✔ przy nazwie). Porównuje tylko to, co widok zapisuje. */
export function viewMatches(view, state = {}) {
  if (view.f != null) {
    if (sortedJson(view.f) !== sortedJson(packFilters(state.filters || {}))) return false;
    if (JSON.stringify(cleanSorts(view.sorts)) !== JSON.stringify(cleanSorts(state.sorts))) return false;
    if (String(view.q || '') !== String(state.q || '')) return false;
    if (view.x != null && JSON.stringify(view.x) !== JSON.stringify(state.x ?? null)) return false;
  }
  if (view.cols != null) {
    if (state.cols == null) return false;
    const a = [...state.cols].map(String).sort(), b = [...view.cols].sort();
    if (JSON.stringify(a) !== JSON.stringify(b)) return false;
  }
  return view.f != null || view.cols != null;
}

/** Wczytane z pamięci: tylko poprawne widoki. */
export function cleanViews(raw) {
  return (Array.isArray(raw) ? raw : []).filter((v) => v && typeof v.id === 'string' && typeof v.name === 'string').map((v) => ({
    id: v.id, name: v.name,
    f: v.f && typeof v.f === 'object' ? v.f : null,
    sorts: v.f && typeof v.f === 'object' ? cleanSorts(v.sorts) : null,
    q: v.f && typeof v.f === 'object' ? String(v.q || '') : null,
    cols: Array.isArray(v.cols) ? v.cols.map(String) : null,
    x: v.x ?? null,
  }));
}

/** Opis widoku do podpowiedzi: „Filtry: Stanowisko (2), Data · Sortowanie: Data ↑ · Szukaj: „abc” · Kolumny: 8”. [title](key) – nazwa kolumny. */
export function describeView(view, title = (k) => k) {
  const out = [];
  if (view.f != null) {
    const fk = Object.keys(view.f);
    out.push(fk.length ? 'Filtry: ' + fk.map((k) => { const v = view.f[k]; return title(k) + (Array.isArray(v) ? ` (${v.length})` : ''); }).join(', ') : 'Bez filtrów');
    if (view.sorts && view.sorts.length) out.push('Sortowanie: ' + view.sorts.map((s) => `${title(s.key)} ${s.ascending ? '↑' : '↓'}`).join(', '));
    if (view.q) out.push(`Szukaj: „${view.q}”`);
  }
  if (view.cols != null) out.push(`Kolumny: ${view.cols.length}`);
  return out.join(' · ');
}

/** Przesunięcie elementu listy z [from] na [to] (nowa lista). */
export function moveItem(list, from, to) {
  const a = [...(list || [])];
  if (from < 0 || from >= a.length || to < 0 || to >= a.length || from === to) return a;
  const [x] = a.splice(from, 1); a.splice(to, 0, x); return a;
}

export function loadViews(key) { try { return cleanViews(JSON.parse(localStorage.getItem(PREFIX + key) || '[]')); } catch { return []; } }
export function storeViews(key, list) { try { localStorage.setItem(PREFIX + key, JSON.stringify(list)); } catch { /* bez pamięci */ } }
