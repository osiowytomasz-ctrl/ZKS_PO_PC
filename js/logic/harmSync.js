// Harmonogram – pobieranie tylko zmian (oszczędność odczytów bazy). Czyste funkcje – testy: test/harm-sync.test.js.
//
// Baza:
//   harm_meta/main = { rev: licznik (+1 przy każdym zapisie), at: czas serwera, by: kto, del: { idPaczki: czas usunięcia } }
//   harm_ops/{id}  = { ops: {…}, at: czas serwera ostatniej zmiany paczki }
// Komputer (IndexedDB): { rev, lastAt (ms – najpóźniejsze „at” z pobranych paczek), fullAt (ms – ostatnie pełne pobranie), chunks: { id: ops } }.
//
// Scenariusze: brak kopii → pobierz wszystko; ten sam rev → nic nie pobieraj; inny rev → tylko paczki z at > lastAt (z zapasem) i usunięte z del;
// zabezpieczenie: pełne pobranie raz na dobę, po ⟳ Odśwież i gdy brak dokumentu kontrolnego (zapisy starszych wersji programu go nie podbijają).

export const FULL_EVERY_MS = 24 * 3600 * 1000;
export const OVERLAP_MS = 5 * 60 * 1000;   // zapas przy zapytaniu o zmiany (różnice czasu zatwierdzenia zapisów)

/** Co zrobić: 'full' | 'delta' | 'none'. [local] – kopia z komputera albo null, [meta] – dane harm_meta/main albo null, [nowMs]. */
export function planSync(local, meta, nowMs, { force = false } = {}) {
  if (force || !local || !local.chunks || !meta || meta.rev == null) return 'full';
  if (local.fullAt == null || nowMs - local.fullAt > FULL_EVERY_MS) return 'full';
  if (local.lastAt == null) return 'full';
  return meta.rev === local.rev ? 'none' : 'delta';
}

/** Od kiedy pytać o zmiany (ms). */
export const deltaSince = (local) => Math.max(0, (local.lastAt || 0) - OVERLAP_MS);

/**
 * Nałożenie pobranych zmian: [docs] – [{ id, ops, at (ms|null) }] (paczki zmienione od [since]), [del] – { id: ms } z harm_meta.
 * Usunięta paczka znika, chyba że pobrana wersja jest nowsza od usunięcia. Zwraca nowe { chunks, lastAt }.
 */
export function applyDelta(chunks, docs, del, since, lastAt) {
  const out = { ...(chunks || {}) }, got = new Map();
  let last = lastAt || 0;
  for (const d of docs || []) { out[d.id] = d.ops || {}; got.set(d.id, d.at || 0); if (d.at && d.at > last) last = d.at; }
  for (const [id, t] of Object.entries(del || {})) {
    if (t == null || t < since) continue;
    if (got.has(id) && got.get(id) >= t) continue;
    delete out[id];
  }
  return { chunks: out, lastAt: last };
}

/** Pełne pobranie: [docs] – [{ id, ops, at }] → { chunks, lastAt }. */
export function fromFull(docs) {
  const chunks = {}; let last = 0;
  for (const d of docs || []) { chunks[d.id] = d.ops || {}; if (d.at && d.at > last) last = d.at; }
  return { chunks, lastAt: last };
}

// ---------- natychmiastowe nałożenie własnego zapisu na kopię (bez czekania na serwer) ----------
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const deepMerge = (a, b, isDel) => {
  const out = isObj(a) ? { ...a } : {};
  for (const [k, v] of Object.entries(b || {})) {
    if (isDel(v)) delete out[k];
    else if (isObj(v) && !isDel(v)) out[k] = deepMerge(out[k], v, isDel);
    else out[k] = v;
  }
  return out;
};
/**
 * Zapis paczki jak w Firestore na kopii [doc] ({ ops }): kind 'set' (merge – głębokie scalenie, bez merge – zamiana), 'update' (ścieżki z kropkami,
 * np. „ops.25-803_2.preds”), 'delete' (null). [isDel](v) – czy wartość to deleteField(). Pola spoza „ops” są pomijane. Zwraca nowy dokument albo null.
 */
export function applyWrite(doc, { kind, data, merge = false }, isDel = () => false) {
  if (kind === 'delete') return null;
  const cur = { ops: { ...((doc && doc.ops) || {}) } };
  if (kind === 'set') {
    const ops = (data && data.ops) || {};
    return merge ? { ops: deepMerge(cur.ops, ops, isDel) } : { ops: deepMerge({}, ops, isDel) };
  }
  // update: ścieżki z kropkami
  for (const [path, v] of Object.entries(data || {})) {
    const parts = path.split('.');
    if (parts[0] !== 'ops') continue;
    if (parts.length === 1) { cur.ops = isDel(v) ? {} : deepMerge({}, v, isDel); continue; }
    let o = cur.ops; const keys = parts.slice(1);
    for (let i = 0; i < keys.length - 1; i++) { o[keys[i]] = isObj(o[keys[i]]) ? { ...o[keys[i]] } : {}; o = o[keys[i]]; }
    const last = keys[keys.length - 1];
    if (isDel(v)) delete o[last]; else o[last] = isObj(v) ? deepMerge({}, v, isDel) : v;
  }
  return cur;
}
