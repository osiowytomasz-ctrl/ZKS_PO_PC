// Harmonogram – „Moje widoki”: zapisane zestawy filtrów kolumn (kilka filtrów razem), sortowania (kolejność kafelków = pierwszeństwo)
// i podglądu kolumn (które kolumny widać). Zapisywane na tym komputerze. Czyste funkcje – testy: test/harm-views.test.js.
//
// Widok: { id, name, items: [{ key, values?: [..] | range?: {from, to}, sort?: 'asc'|'desc' }], cols: [klucze ukrytych kolumn] | null, hideNoStart, hideDone }
//   hideNoStart / hideDone – stare pola, dziś bez znaczenia (ukrywanie operacji jest na pasku narzędzi, widok go nie zmienia).
//   items – kafelki w kolejności użytkownika; filtr (values / range) i sortowanie kolumny w jednym kafelku; kolejność kafelków z sortowaniem = kolejność sortowania.
//   cols  – null: kolumny bez zmian; tablica: ukryte kolumny (podgląd), widok włącza tryb „ukryte dane” z tymi kolumnami.

const uid = () => 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** Bieżący stan → kafelki: najpierw kolumny z sortowaniem (w kolejności sortowania), potem pozostałe filtry. [isRange](v), [rangeOf](v) → {from, to}. */
export function itemsFromState(filters, sorts, isRange = (v) => !!(v && v.range)) {
  const out = [], seen = new Set();
  const item = (key) => {
    const v = filters[key], it = { key };
    if (v != null) { if (isRange(v)) it.range = { from: v.from ?? null, to: v.to ?? null }; else it.values = [...v].map(String); }
    return it;
  };
  for (const s of sorts || []) { if (seen.has(s.key)) continue; seen.add(s.key); out.push({ ...item(s.key), sort: s.ascending === false ? 'desc' : 'asc' }); }
  for (const key of Object.keys(filters || {})) { if (seen.has(key)) continue; seen.add(key); out.push(item(key)); }
  return out;
}

/** Kafelki → { filters: { key: {values:[..]} | {range} }, sorts: [{key, ascending}] } (sortowanie w kolejności kafelków). */
export function stateFromItems(items) {
  const filters = {}, sorts = [];
  for (const it of items || []) {
    if (!it || !it.key) continue;
    if (it.range) filters[it.key] = { range: true, from: it.range.from ?? null, to: it.range.to ?? null };
    else if (Array.isArray(it.values)) filters[it.key] = { values: it.values.map(String) };
    if (it.sort) sorts.push({ key: it.key, ascending: it.sort !== 'desc' });
  }
  return { filters, sorts };
}

/** Nowy widok z bieżącego stanu. [hidden] – Set ukrytych kolumn albo null (bez podglądu kolumn). */
export function makeView(name, { filters = {}, sorts = [], hidden = null, hideNoStart = false, hideDone = false } = {}, isRange) {
  return { id: uid(), name: String(name || '').trim() || 'Widok', items: itemsFromState(filters, sorts, isRange), cols: hidden ? [...hidden] : null, hideNoStart: !!hideNoStart, hideDone: !!hideDone };
}

/** Przesunięcie elementu listy z [from] na [to] (nowa lista). */
export function moveItem(list, from, to) {
  const a = [...(list || [])];
  if (from < 0 || from >= a.length || to < 0 || to >= a.length || from === to) return a;
  const [x] = a.splice(from, 1); a.splice(to, 0, x); return a;
}

/** Wczytane z pamięci: tylko poprawne widoki, kafelki tylko znanych kolumn [keys]. */
export function cleanViews(raw, keys) {
  const ok = keys ? new Set(keys) : null;
  return (Array.isArray(raw) ? raw : []).filter((v) => v && v.id && typeof v.name === 'string').map((v) => ({
    id: v.id, name: v.name, hideNoStart: !!v.hideNoStart, hideDone: !!v.hideDone,
    cols: Array.isArray(v.cols) ? v.cols.filter((k) => !ok || ok.has(k)) : null,
    items: (Array.isArray(v.items) ? v.items : []).filter((it) => it && it.key && (!ok || ok.has(it.key))).map((it) => ({
      key: it.key, ...(it.range ? { range: { from: it.range.from ?? null, to: it.range.to ?? null } } : Array.isArray(it.values) ? { values: it.values.map(String) } : {}), ...(it.sort ? { sort: it.sort === 'desc' ? 'desc' : 'asc' } : {}),
    })),
  }));
}

/** Opis kafelka: „Stanowisko: 2Un, 1Si ↑” (najwyżej [max] wartości). [title](key) – nazwa kolumny. */
export function itemLabel(it, title = (k) => k, max = 3) {
  const t = title(it.key);
  let f = '';
  if (it.range) f = `${it.range.from || '…'} – ${it.range.to || '…'}`;
  else if (Array.isArray(it.values)) f = it.values.length ? it.values.slice(0, max).map((x) => (x === '' ? '(puste)' : x)).join(', ') + (it.values.length > max ? ` +${it.values.length - max}` : '') : '(nic)';
  return `${t}${f ? ': ' + f : ''}${it.sort ? (it.sort === 'desc' ? ' ↓' : ' ↑') : ''}`;
}

/** Czy bieżący stan odpowiada widokowi (podświetlenie aktywnego kafelka). Porównanie bez kolejności wartości filtra. */
export function viewMatches(view, { filters = {}, sorts = [], hidden = null, compact = false }, isRange = (v) => !!(v && v.range)) {
  const norm = (items) => JSON.stringify(items.map((it) => ({ ...it, ...(it.values ? { values: [...it.values].sort() } : {}) })).sort((a, b) => a.key.localeCompare(b.key)));
  const cur = itemsFromState(filters, sorts, isRange);
  if (norm(cur.map(({ sort, ...x }) => x)) !== norm(view.items.map(({ sort, ...x }) => x))) return false;
  const s1 = JSON.stringify(sorts.map((s) => [s.key, s.ascending !== false])), s2 = JSON.stringify(view.items.filter((it) => it.sort).map((it) => [it.key, it.sort !== 'desc']));
  if (s1 !== s2) return false;
  if (view.cols) { if (!compact || !hidden) return false; const a = [...hidden].sort(), b = [...view.cols].sort(); if (JSON.stringify(a) !== JSON.stringify(b)) return false; }
  return true;
}
