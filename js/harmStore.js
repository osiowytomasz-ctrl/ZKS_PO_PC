// Dane Harmonogramu i Grafiku w Firestore: nasłuch na żywo, import z plików, zmiana pojedynczych pól.
import { firebase as fbRaw } from './fb.js';
import { cacheGet, cachePut } from './cacheDb.js';
import { planSync, deltaSince, applyDelta, fromFull, applyWrite } from './logic/harmSync.js';   // pobieranie tylko zmian (harm_meta)
import { chunkId } from './logic/harmModel.js';
import { encodeKey as K, decodeOps } from './logic/harmId.js';   // klucze w bazie: „25-803_2ba” (bez „.” i „/”), w programie: „25/803.2ba”
import { toast } from './ui.js';
import { resolveToday, withTodayFlag } from './logic/harmToday.js';   // „=dziś()” w Start ręcznie

const BATCH = 400;
// Dokument Firestore mieści najwyżej 1 MB; paczka (50 numerów operacji z suboperacjami) ma zwykle 10–20 KB. Ostrzeżenie, gdyby urosła.
const CHUNK_WARN = 700 * 1024;
/** Po zapisie: czy paczki z operacjami [lps] nie zbliżają się do limitu dokumentu (np. bardzo długie opisy albo setki suboperacji). */
export function chunkSizeWarning(lps, ops = opsSource() || {}) {
  const ids = new Set(lps.map(chunkId)), size = new Map();
  for (const [lp, op] of Object.entries(ops)) { const c = chunkId(lp); if (ids.has(c)) size.set(c, (size.get(c) || 0) + JSON.stringify(op).length + lp.length + 4); }
  const big = [...size].filter(([, v]) => v > CHUNK_WARN);
  return big.length ? `Uwaga: paczka danych ${big.map(([c, v]) => `${c} (${Math.round(v / 1024)} KB)`).join(', ')} zbliża się do limitu 1 MB dokumentu bazy – skróć opisy albo rozdziel operacje na inne numery.` : null;
}
const checkChunks = (lps) => { try { const w = chunkSizeWarning(lps); if (w) toast(w); } catch { /* tylko ostrzeżenie */ } };

// ---------------------------------------------------------------------------------------------------------------------
// Pobieranie tylko zmian: dokument kontrolny harm_meta/main { rev, at, by, del } zmienia się przy każdym zapisie operacji (w tej samej paczce
// zapisu), a paczka harm_ops dostaje „at” (czas serwera). Program trzyma kopię na komputerze (IndexedDB) i przy wejściu czyta tylko dokument
// kontrolny: ten sam rev – nic nie pobiera; inny – tylko paczki zmienione od ostatniego razu. Pełne pobranie: brak kopii, raz na dobę, ⟳ Odśwież,
// brak dokumentu kontrolnego. Gdy reguły bazy jeszcze nie pozwalają na „at” / harm_meta – zapis po staremu (bez kontroli), czytelnicy pobierają wszystko.
// ---------------------------------------------------------------------------------------------------------------------
const SYNC_KEY = 'harm_sync_v1';
let metaWrites = true;   // false po odmowie reguł bazy (stare reguły) – do końca sesji zapis bez „at” i harm_meta
let harmUser = '';      // kto zapisuje (do harm_meta.by) – ustawia moduł Harmonogram
export const setHarmUser = (name) => { harmUser = String(name || ''); };
let live = null;         // nasłuch otwartego modułu: { local, apply(writes) } – własny zapis od razu na kopii
const newRev = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
const msOf = (t) => (t == null ? null : typeof t.toMillis === 'function' ? t.toMillis() : t instanceof Date ? t.getTime() : typeof t === 'number' ? t : null);
const wrapped = new WeakMap();
/** {sdk, db} jak z fb.js, ale zapisy do harm_ops idą z „at” i podbiciem harm_meta/main (ta sama paczka zapisu) i od razu trafiają na kopię. */
async function firebase(opts) {
  const base = await fbRaw(opts);
  if (!wrapped.has(base.sdk)) wrapped.set(base.sdk, wrapSdk(base.sdk, base.db));
  return { ...base, sdk: wrapped.get(base.sdk) };
}
function wrapSdk(sdk, db) {
  const w = Object.create(sdk);
  const isHarm = (ref) => String(ref && ref.path || '').startsWith('harm_ops/');
  async function commitAll(list) {
    const harm = list.filter((o) => isHarm(o.ref));
    const build = (aug) => {
      const b = sdk.writeBatch(db);
      for (const o of list) {
        const data = aug && o.kind !== 'delete' && isHarm(o.ref) ? { ...o.data, at: sdk.serverTimestamp() } : o.data;
        if (o.kind === 'set') { if (o.opts) b.set(o.ref, data, o.opts); else b.set(o.ref, data); } else if (o.kind === 'update') b.update(o.ref, data); else b.delete(o.ref);
      }
      if (aug) {
        const dels = harm.filter((o) => o.kind === 'delete').map((o) => o.ref.id);
        b.set(sdk.doc(db, 'harm_meta', 'main'), { rev: newRev(), at: sdk.serverTimestamp(), by: harmUser, ...(dels.length ? { del: Object.fromEntries(dels.map((id) => [id, sdk.serverTimestamp()])) } : {}) }, { merge: true });
      }
      return b;
    };
    if (harm.length && metaWrites) {
      try { await build(true).commit(); } catch (e) {
        if (!(e && e.code === 'permission-denied')) throw e;
        await build(false).commit();   // stare reguły bazy: zapis bez kontroli (opublikuj nowe reguły – harm_meta i pole „at”)
        metaWrites = false; console.warn('Harmonogram: reguły bazy nie pozwalają na harm_meta / „at” – zapis bez pobierania tylko zmian');
      }
    } else await build(false).commit();
    if (harm.length && live) live.apply(harm);
  }
  w.writeBatch = () => {
    const list = [];
    const api = {
      set: (ref, data, opts) => { list.push({ kind: 'set', ref, data, opts }); return api; },
      update: (ref, data) => { list.push({ kind: 'update', ref, data }); return api; },
      delete: (ref) => { list.push({ kind: 'delete', ref }); return api; },
      commit: () => commitAll(list),
    };
    return api;
  };
  w.setDoc = (ref, data, opts) => commitAll([{ kind: 'set', ref, data, opts }]);
  w.updateDoc = (ref, data) => commitAll([{ kind: 'update', ref, data }]);
  w.deleteDoc = (ref) => commitAll([{ kind: 'delete', ref }]);
  return w;
}

/**
 * Nasłuch operacji i konfiguracji: onChange({opsByLp, cfg, fromCache}). Zwraca funkcję kończącą nasłuch.
 * [force] – pełne pobranie (⟳ Odśwież). Operacje: kopia z komputera + tylko zmiany (dokument kontrolny harm_meta/main).
 */
export async function watchHarm(onChange, onError, { force = false } = {}) {
  const { sdk, db } = await fbRaw();
  const st = { cfg: null, cfgReady: false, local: null, ready: false, fromCache: true, stopped: false, queue: Promise.resolve(), force, dec: new Map(), saveT: null };
  const emit = () => {
    if (!(st.ready && st.cfgReady) || st.stopped) return;
    const opsByLp = {};
    for (const [id, raw] of Object.entries(st.local.chunks)) {
      let d = st.dec.get(id);
      if (!d || d.raw !== raw) { d = { raw, ops: decodeOps(raw) }; st.dec.set(id, d); }
      Object.assign(opsByLp, d.ops);
    }
    onChange({ opsByLp: resolveToday(opsByLp), cfg: st.cfg, fromCache: st.fromCache });
  };
  const save = () => { clearTimeout(st.saveT); st.saveT = setTimeout(() => { if (st.local) cachePut(SYNC_KEY, st.local).catch(() => {}); }, 400); };
  try { const c = await cacheGet(SYNC_KEY); if (c && c.chunks) { st.local = c; st.ready = true; } } catch { /* brak IndexedDB – pobranie z bazy */ }
  const docsOf = (snap) => { const out = []; snap.forEach((d) => { const x = d.data() || {}; out.push({ id: d.id, ops: x.ops || {}, at: msOf(x.at) }); }); return out; };
  async function sync(meta) {
    const plan = planSync(st.local, meta, Date.now(), { force: st.force });
    if (plan === 'full') {
      const r = fromFull(docsOf(await sdk.getDocs(sdk.collection(db, 'harm_ops'))));
      st.local = { rev: meta ? meta.rev : null, lastAt: r.lastAt, fullAt: Date.now(), chunks: r.chunks };
      st.force = false;
    } else if (plan === 'delta') {
      const since = deltaSince(st.local);
      const docs = docsOf(await sdk.getDocs(sdk.query(sdk.collection(db, 'harm_ops'), sdk.where('at', '>', new Date(since)))));
      const del = Object.fromEntries(Object.entries(meta.del || {}).map(([id, t]) => [id, msOf(t)]));
      const r = applyDelta(st.local.chunks, docs, del, since, st.local.lastAt);
      st.local = { ...st.local, rev: meta.rev, lastAt: r.lastAt, chunks: r.chunks };
    }
    st.ready = true; st.fromCache = false;
    if (plan !== 'none') save();
    emit();
  }
  const enqueue = (meta) => { st.queue = st.queue.then(() => (st.stopped ? null : sync(meta))).catch((e) => { if (!st.stopped) onError(e); }); };
  live = {
    st,
    apply: (writes) => {   // własny zapis: od razu na kopii (serwer potwierdzi przy następnej zmianie dokumentu kontrolnego)
      if (!st.local) return;
      const DEL = sdk.deleteField(), isDel = (v) => !!(v && typeof v.isEqual === 'function' && v.isEqual(DEL));
      const chunks = { ...st.local.chunks };
      for (const o of writes) { const d = applyWrite(chunks[o.ref.id] ? { ops: chunks[o.ref.id] } : null, { kind: o.kind, data: o.data, merge: !!(o.opts && o.opts.merge) }, isDel); if (d) chunks[o.ref.id] = d.ops; else delete chunks[o.ref.id]; }
      st.local = { ...st.local, chunks }; save(); emit();
    },
  };
  const myLive = live;
  if (st.ready) emit();   // od razu z kopii na komputerze (konfiguracja – gdy przyjdzie)
  const un = [
    sdk.onSnapshot(sdk.doc(db, 'harm_meta', 'main'), (snap) => {
      if (snap.metadata.hasPendingWrites) return;                        // własny zapis jeszcze w drodze
      if (snap.metadata.fromCache && st.local && !st.force) return;      // z pamięci Firestore – czekamy na serwer (kopia już na ekranie)
      enqueue(snap.exists() ? snap.data() : null);
    }, (e) => {
      if (!(e && e.code === 'permission-denied')) { onError(e); return; }
      // stare reguły (harm_meta niedostępne): nasłuch całej kolekcji jak dawniej
      un.push(sdk.onSnapshot(sdk.collection(db, 'harm_ops'), (snap) => {
        const r = fromFull(docsOf(snap));
        st.local = { rev: null, lastAt: r.lastAt, fullAt: Date.now(), chunks: r.chunks }; st.ready = true; st.fromCache = snap.metadata.fromCache; save(); emit();
      }, onError));
    }),
    sdk.onSnapshot(sdk.doc(db, 'config', 'main'), (snap) => { st.cfg = snap.exists() ? snap.data() : null; st.cfgReady = true; emit(); }, onError),
  ];
  return () => { st.stopped = true; if (live === myLive) live = null; clearTimeout(st.saveT); if (st.local) cachePut(SYNC_KEY, st.local).catch(() => {}); un.forEach((f) => f()); };
}

const clean = (o) => { const r = {}; for (const [k, v] of Object.entries(o)) if (v !== undefined) r[k] = v; return r; };

// ---------------------------------------------------------------------------------------------------------------------
// Symulacja (piaskownica): kopia operacji z bazy w pamięci tego komputera. Te same funkcje zapisu (edycja komórek, przesuwanie,
// edytor gałęzi, usuwanie, cofanie) zmieniają wtedy tylko kopię – nic nie trafia do bazy. Ustawienia, import, kopia, archiwum – zablokowane.
// ---------------------------------------------------------------------------------------------------------------------
let sandbox = null;
/** Start symulacji na kopii [ops]; [emit](opsByLp) – po każdej zmianie kopii. */
export function startSandbox(ops, emit) { sandbox = { ops: JSON.parse(JSON.stringify(ops || {})), emit }; undoStack.length = 0; notifyUndo(); return sandbox.ops; }
export function stopSandbox() { sandbox = null; undoStack.length = 0; notifyUndo(); }
export const inSandbox = () => !!sandbox;
const sbEmit = () => { sandbox.ops = { ...sandbox.ops }; sandbox.emit(sandbox.ops); };
const sbPatch = (lp, patch) => { const o = { ...(sandbox.ops[lp] || {}) }; for (const [k, v] of Object.entries(patch)) { if (v === null) delete o[k]; else o[k] = v; } sandbox.ops[lp] = o; };
const sbMerge = (lp, op) => { sandbox.ops[lp] = { ...(sandbox.ops[lp] || {}), ...clean(JSON.parse(JSON.stringify(op))) }; };
// opsRelated=false: operacja nie rusza operacji harmonogramu (np. ustawienia) – szkic jej nie blokuje
const sbBlocked = (what, opsRelated = true) => {
  if (!sandbox) return;
  if (!sandbox.draft) throw new Error(`Symulacja: ${what} jest niedostępne (zakończ symulację)`);
  if (opsRelated && draftCount() > 0) throw new Error(`Najpierw zapisz albo odrzuć niezapisane zmiany harmonogramu (${what})`);
};

// ---------------------------------------------------------------------------------------------------------------------
// Szkic (zapis zbiorczy po potwierdzeniu): zmiany edytora, przesuwania, dodawania i usuwania trafiają do kopii w pamięci (jak w symulacji),
// a do bazy idą dopiero jednym zapisem po potwierdzeniu użytkownika – bez zapytań do bazy przy każdej zmianie.
// Zmiany innych osób z bazy są dokładane do szkicu w locie (Twoje niezapisane zmiany mają pierwszeństwo).
// ---------------------------------------------------------------------------------------------------------------------
const clone = (o) => JSON.parse(JSON.stringify(o || {}));
const same = (a, b) => {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => same(a[k], b[k]));
};
/** Różnica pól operacji: { set: {pole: wartość}, del: [pola] } (a = przed, c = po). */
export function diffOp(a, c) {
  const set = {}, del = [];
  for (const k of new Set([...Object.keys(a || {}), ...Object.keys(c || {})])) {
    const v = c ? c[k] : undefined;
    if (v === undefined) { if (a && a[k] !== undefined) del.push(k); } else if (!a || !same(a[k], v)) set[k] = v;
  }
  return { set, del };
}
/** Zmiany szkicu względem bazy: { added:[lp], changed:[{lp, set, del}], removed:[lp] }. */
export function draftDiff(base, ops) {
  const added = [], changed = [], removed = [];
  for (const lp of new Set([...Object.keys(base || {}), ...Object.keys(ops || {})])) {
    const a = base[lp], c = ops[lp];
    if (a && !c) removed.push(lp); else if (!a && c) added.push(lp);
    else if (a && c && !same(a, c)) { const d = diffOp(a, c); if (d.del.length || Object.keys(d.set).length) changed.push({ lp, ...d }); }
  }
  return { added, changed, removed };
}
/** Rozpoczyna szkic na kopii [ops] z bazy (istniejący szkic zostaje i dostaje nowe dane z bazy); zwraca operacje do wyświetlania. */
export function startDraft(ops, emit) {
  if (sandbox && sandbox.draft) { sandbox.emit = emit; return draftRebase(ops); }
  sandbox = { ops: clone(ops), base: clone(ops), emit, draft: true };
  return sandbox.ops;
}
export const draftActive = () => !!(sandbox && sandbox.draft);
export function draftCount() {
  if (!(sandbox && sandbox.draft)) return 0;
  const d = draftDiff(sandbox.base, sandbox.ops);
  return d.added.length + d.changed.length + d.removed.length;
}
export const draftChanges = () => (sandbox && sandbox.draft ? draftDiff(sandbox.base, sandbox.ops) : { added: [], changed: [], removed: [] });
/** Nowe dane z bazy [live]: szkic = baza + niezapisane zmiany lokalne. Zwraca operacje do wyświetlania. */
export function draftRebase(live) {
  const d = draftDiff(sandbox.base, sandbox.ops);
  const next = clone(live);
  for (const lp of d.removed) delete next[lp];
  for (const lp of d.added) next[lp] = clone(sandbox.ops[lp]);
  for (const c of d.changed) { const o = { ...(next[c.lp] || {}) }; for (const k of c.del) delete o[k]; Object.assign(o, clone(c.set)); next[c.lp] = o; }
  sandbox.base = clone(live); sandbox.ops = next;
  return next;
}
/** Odrzuca niezapisane zmiany: szkic wraca do stanu bazy. */
export function draftDiscard(live) {
  if (!(sandbox && sandbox.draft)) return null;
  sandbox.base = clone(live); sandbox.ops = clone(live); undoStack.length = 0; notifyUndo();
  return sandbox.ops;
}
/** Zapisuje szkic do bazy jednym zapisem wsadowym (po jednej zmianie na dokument-paczkę). Zwraca liczbę zmienionych operacji. */
export async function commitDraft() {
  if (!(sandbox && sandbox.draft)) return 0;
  const d = draftDiff(sandbox.base, sandbox.ops);
  const n = d.added.length + d.changed.length + d.removed.length;
  if (!n) return 0;
  const { sdk, db } = await firebase();
  const chunks = new Map();   // id paczki → { exists, data (pola do update), sets (nowe operacje) }
  const ch = (lp) => { const id = chunkId(lp); if (!chunks.has(id)) chunks.set(id, { exists: false, data: {}, sets: {} }); return chunks.get(id); };
  for (const lp of d.removed) { const c = ch(lp); c.exists = true; c.data[`ops.${K(lp)}`] = sdk.deleteField(); }
  for (const x of d.changed) {
    const c = ch(x.lp); c.exists = true;
    for (const k of x.del) c.data[`ops.${K(x.lp)}.${k}`] = sdk.deleteField();
    for (const [k, v] of Object.entries(x.set)) c.data[`ops.${K(x.lp)}.${k}`] = v;
  }
  for (const lp of d.added) { const c = ch(lp); c.sets[K(lp)] = clean(sandbox.ops[lp]); }
  const writes = [];
  for (const [id, c] of chunks) {
    const ref = sdk.doc(db, 'harm_ops', id);
    if (c.exists) { const data = { ...c.data }; for (const [k, v] of Object.entries(c.sets)) data[`ops.${k}`] = v; writes.push((b) => b.update(ref, data)); }
    else writes.push((b) => b.set(ref, { ops: c.sets }, { merge: true }));
  }
  await commit(sdk, db, writes);
  sandbox.base = clone(sandbox.ops);
  checkChunks([...d.added]);
  return n;
}

// ---------------------------------------------------------------------------------------------------------------------
// Cofanie zmian (na tym komputerze, w tej sesji): przed każdym zapisem zapamiętujemy poprzedni stan dotkniętych operacji;
// „Cofnij” zapisuje ten stan z powrotem (operacje dodane – usuwa, zmienione i usunięte – przywraca). Najwyżej 50 kroków.
// ---------------------------------------------------------------------------------------------------------------------
let opsSource = () => ({});
const undoStack = [];
const undoListeners = new Set();
const notifyUndo = () => undoListeners.forEach((f) => { try { f(undoStack.length, undoStack.length ? undoStack[undoStack.length - 1].label : ''); } catch { /* ignorujemy */ } });
/** Źródło bieżących operacji (opsByLp z nasłuchu bazy) – do zapamiętania stanu sprzed zmiany. */
export const setOpsSource = (fn) => { opsSource = fn; };
/** Nasłuch liczby kroków do cofnięcia (np. do włączenia ikony ↶); zwraca funkcję wyłączającą. */
export const onUndoChange = (fn) => { undoListeners.add(fn); fn(undoStack.length, undoStack.length ? undoStack[undoStack.length - 1].label : ''); return () => undoListeners.delete(fn); };
export const undoCount = () => undoStack.length;
const snapshot = (lps) => { const ops = opsSource() || {}, before = {}; for (const lp of new Set(lps)) before[lp] = ops[lp] ? JSON.parse(JSON.stringify(ops[lp])) : null; return before; };
const pushUndo = (label, before) => { undoStack.push({ label, before }); if (undoStack.length > 50) undoStack.shift(); notifyUndo(); };
/** Cofa ostatnią zmianę; zwraca jej opis albo null, gdy nie ma czego cofać. */
export async function undoLast() {
  const e = undoStack[undoStack.length - 1];
  if (!e) return null;
  const cur = opsSource() || {};
  const remove = Object.keys(e.before).filter((lp) => cur[lp]);
  const sets = Object.entries(e.before).filter(([, op]) => op).map(([lp, op]) => [lp, op]);
  if (sandbox) { for (const lp of remove) delete sandbox.ops[lp]; for (const [lp, op] of sets) sandbox.ops[lp] = JSON.parse(JSON.stringify(op)); undoStack.pop(); notifyUndo(); sbEmit(); return e.label; }
  await writeTree({ remove, sets });
  undoStack.pop(); notifyUndo();
  return e.label;
}

/** Import operacji z arkusza (wynik opsFromSheetRows): zastępuje całą zawartość harm_ops. Tylko suche dane; ustawienia stanowisk (config/main) zostają. */
export async function importOps(operations) {
  sbBlocked('import');
  const { sdk, db } = await firebase();
  const chunks = new Map();
  for (const o of operations) {
    const { lp, ...rest } = o;
    const id = chunkId(lp);
    if (!chunks.has(id)) chunks.set(id, {});
    if (!(K(lp) in chunks.get(id))) chunks.get(id)[K(lp)] = clean(rest);
  }
  const old = await sdk.getDocs(sdk.collection(db, 'harm_ops'));
  const writes = [];
  old.forEach((d) => { if (!chunks.has(d.id)) writes.push((b) => b.delete(d.ref)); });
  for (const [id, ops] of chunks) writes.push((b) => b.set(sdk.doc(db, 'harm_ops', id), { ops }));
  await commit(sdk, db, writes);
  return { chunks: chunks.size, operations: operations.length };
}

/** Zmiana pól jednej operacji (np. {startManual: ms|null}); null kasuje wartość w bazie. */
export async function updateOp(lp, patch, label = `Zmiana operacji ${lp}`) {
  patch = withTodayFlag(patch);
  const before = snapshot([lp]);
  if (sandbox) { sbPatch(lp, patch); pushUndo(label, before); sbEmit(); return; }
  const { sdk, db } = await firebase();
  const data = {};
  for (const [k, v] of Object.entries(patch)) data[`ops.${K(lp)}.${k}`] = v === null ? sdk.deleteField() : v;
  await sdk.updateDoc(sdk.doc(db, 'harm_ops', chunkId(lp)), data);
  pushUndo(label, before);
}

/** Zmiana pól wielu operacji jednym zapisem wsadowym (np. przesunięcie na wykresie – przepięte zależności); null kasuje wartość. */
export async function updateOps(patches, label = `Zmiana operacji: ${patches.length}`) {
  if (!patches.length) return;
  patches = patches.map(([lp, p]) => [lp, withTodayFlag(p)]);
  const before = snapshot(patches.map(([lp]) => lp));
  if (sandbox) { for (const [lp, p] of patches) sbPatch(lp, p); pushUndo(label, before); sbEmit(); return; }
  const { sdk, db } = await firebase();
  const byChunk = new Map();
  for (const [lp, patch] of patches) {
    const id = chunkId(lp);
    if (!byChunk.has(id)) byChunk.set(id, {});
    for (const [k, v] of Object.entries(patch)) byChunk.get(id)[`ops.${K(lp)}.${k}`] = v === null ? sdk.deleteField() : v;
  }
  const b = sdk.writeBatch(db);
  for (const [id, data] of byChunk) b.update(sdk.doc(db, 'harm_ops', id), data);
  await b.commit();
  pushUndo(label, before);
}

/** Nowa operacja albo pełna podmiana istniejącej. */
export async function saveOp(lp, op) {
  const before = snapshot([lp]);
  if (sandbox) { sbMerge(lp, op); pushUndo(`Zapis operacji ${lp}`, before); sbEmit(); return; }
  const { sdk, db } = await firebase();
  await sdk.setDoc(sdk.doc(db, 'harm_ops', chunkId(lp)), { ops: { [K(lp)]: clean(op) } }, { merge: true });
  pushUndo(`Zapis operacji ${lp}`, before);
  checkChunks([lp]);
}

/** Wiele nowych operacji naraz (jeden zapis wsadowy; operacje z jednego dokumentu scalane). */
export async function saveOps(entries) {
  const before = snapshot(entries.map(([lp]) => lp));
  if (sandbox) { for (const [lp, op] of entries) sbMerge(lp, op); pushUndo(`Dodanie operacji: ${entries.length}`, before); sbEmit(); return; }
  const { sdk, db } = await firebase();
  const chunks = new Map();
  for (const [lp, op] of entries) { const id = chunkId(lp); if (!chunks.has(id)) chunks.set(id, {}); chunks.get(id)[K(lp)] = clean(op); }
  const b = sdk.writeBatch(db);
  for (const [id, ops] of chunks) b.set(sdk.doc(db, 'harm_ops', id), { ops }, { merge: true });
  await b.commit();
  pushUndo(`Dodanie operacji: ${entries.length}`, before);
  try { const w = chunkSizeWarning(entries.map(([lp]) => lp), { ...(opsSource() || {}), ...Object.fromEntries(entries) }); if (w) toast(w); } catch { /* tylko ostrzeżenie */ }
}

/** Zmiana numeru operacji (plan z renamePlan): nowe klucze, usunięcie starych (także suboperacji) i poprawa poprzedników – jednym zapisem wsadowym. */
export async function renameOp(plan) {
  const before = snapshot([...plan.moves.flatMap((m) => [m.oldId, m.newId]), ...plan.referrers.map(([lp]) => lp)]);
  if (sandbox) {
    for (const m of plan.moves) delete sandbox.ops[m.oldId];
    for (const m of plan.moves) sbMerge(m.newId, m.op);
    for (const [lp, preds] of plan.referrers) sbPatch(lp, { preds });
    pushUndo(plan.moves.length ? `Zmiana numeru ${plan.moves[0].oldId} → ${plan.moves[0].newId}` : 'Zmiana numerów', before); sbEmit(); return;
  }
  const { sdk, db } = await firebase();
  const ref = (lp) => sdk.doc(db, 'harm_ops', chunkId(lp));
  const b = sdk.writeBatch(db);
  // najpierw usuwamy wszystkie stare klucze, potem zapisujemy nowe – dzięki temu działa też zamiana miejscami (a ↔ b)
  for (const m of plan.moves) b.update(ref(m.oldId), { [`ops.${K(m.oldId)}`]: sdk.deleteField() });
  for (const m of plan.moves) b.set(ref(m.newId), { ops: { [K(m.newId)]: clean(m.op) } }, { merge: true });
  for (const [lp, preds] of plan.referrers) b.update(ref(lp), { [`ops.${K(lp)}.preds`]: preds });
  await b.commit();
  pushUndo(plan.moves.length ? `Zmiana numeru ${plan.moves[0].oldId} → ${plan.moves[0].newId}` : 'Zmiana numerów', before);
}

/**
 * Zapis gałęzi z edytora (plan z planTree): najpierw kasowanie numerów z [plan.remove] (stare numery, usunięte i nadpisywane operacje),
 * potem zapis [plan.sets] – jednym zapisem wsadowym, więc działa też zamiana numerów miejscami.
 */
export async function applyTree(plan, label = 'Edycja gałęzi') {
  const before = snapshot([...plan.remove, ...plan.sets.map(([lp]) => lp)]);
  await writeTree(plan);
  pushUndo(label, before);
  try { const w = chunkSizeWarning(plan.sets.map(([lp]) => lp), { ...(opsSource() || {}), ...Object.fromEntries(plan.sets) }); if (w) toast(w); } catch { /* tylko ostrzeżenie */ }
}
async function writeTree(plan) {
  if (sandbox) { for (const lp of plan.remove) delete sandbox.ops[lp]; for (const [lp, op] of plan.sets) sbMerge(lp, op); sbEmit(); return; }
  const { sdk, db } = await firebase();
  const ref = (lp) => sdk.doc(db, 'harm_ops', chunkId(lp));
  const b = sdk.writeBatch(db);
  for (const lp of plan.remove) b.update(ref(lp), { [`ops.${K(lp)}`]: sdk.deleteField() });
  for (const [lp, op] of plan.sets) b.set(ref(lp), { ops: { [K(lp)]: clean(op) } }, { merge: true });
  await b.commit();
}

/** Usunięcie kilku operacji naraz (np. operacji głównej razem z suboperacjami). */
export async function deleteOps(lps) {
  const before = snapshot(lps);
  if (sandbox) { for (const lp of lps) delete sandbox.ops[lp]; pushUndo(`Usunięcie: ${lps.join(', ')}`, before); sbEmit(); return; }
  const { sdk, db } = await firebase();
  const b = sdk.writeBatch(db);
  for (const lp of lps) b.update(sdk.doc(db, 'harm_ops', chunkId(lp)), { [`ops.${K(lp)}`]: sdk.deleteField() });
  await b.commit();
  pushUndo(`Usunięcie: ${lps.join(', ')}`, before);
}

export async function deleteOp(lp) {
  if (sandbox) { delete sandbox.ops[lp]; sbEmit(); return; }
  const { sdk, db } = await firebase();
  await sdk.updateDoc(sdk.doc(db, 'harm_ops', chunkId(lp)), { [`ops.${K(lp)}`]: sdk.deleteField() });
}

async function commit(sdk, db, writes) {
  for (let i = 0; i < writes.length; i += BATCH) {
    const b = sdk.writeBatch(db);
    for (const w of writes.slice(i, i + BATCH)) w(b);
    await b.commit();
  }
}

/** Zapis ustawień harmonogramu: stanowiska [{name, bg, color, sum?}], kolory komisów [{komis, bg, color, …}] i święta [{date: 'RRRR-MM-DD', name}] (zamienia całe listy). */
/** Zapis config/main: [stations] (null – bez zmian; zmienia je panel w Ustawieniach programu), kolory komisów, [holidays] (opcjonalnie). */
export async function saveSettings(stations, komisColors, holidays) {
  sbBlocked('zapis ustawień', false);
  const { sdk, db } = await firebase();
  await sdk.setDoc(sdk.doc(db, 'config', 'main'), {
    ...(stations ? { stations: stations.map(({ name, bg, color, sum }) => (sum ? { name, bg, color, sum: true } : { name, bg, color })) } : {}),
    komisColors: komisColors.map(({ komis, bg, color, bold, italic, underline }) => ({ komis, bg, color, ...(bold ? { bold: true } : {}), ...(italic ? { italic: true } : {}), ...(underline ? { underline: true } : {}) })),
    ...(holidays ? { holidays: holidays.map(({ date, name }) => (name ? { date, name } : { date })) } : {}),
  }, { merge: true });
}

/**
 * Przywrócenie całego harmonogramu z kopii (tylko GOD): operacje zastępują całą zawartość harm_ops, [config] (gdy podany) –
 * stanowiska, kolory komisów i święta. Lista cofania jest czyszczona (dotyczyła poprzedniego stanu).
 */
export async function restoreBackup(ops, config) {
  sbBlocked('import kopii');
  const r = await importOps(Object.entries(ops).map(([lp, op]) => ({ lp, ...op })));
  if (config) await saveSettings(config.stations || [], config.komisColors || [], config.holidays || []);
  undoStack.length = 0; notifyUndo();
  return r;
}

// ---------------------------------------------------------------------------------------------------------------------
// Archiwum zakończonych operacji (tylko GOD): harm_archive/{paczka} { ops: { lp: operacja + archivedAt, archivedBy } }
// ---------------------------------------------------------------------------------------------------------------------
/** Przenosi operacje [lps] do archiwum (jeden zapis wsadowy na paczkę: kopia w archiwum + usunięcie z harmonogramu). */
export async function archiveOps(lps, user = '') {
  sbBlocked('archiwizacja');
  const ops = opsSource() || {};
  const { sdk, db } = await firebase();
  const now = Date.now(), writes = [];
  for (const lp of lps) {
    const op = ops[lp]; if (!op) continue;
    writes.push((b) => b.set(sdk.doc(db, 'harm_archive', chunkId(lp)), { ops: { [K(lp)]: { ...clean(op), archivedAt: now, archivedBy: user } } }, { merge: true }));
    writes.push((b) => b.update(sdk.doc(db, 'harm_ops', chunkId(lp)), { [`ops.${K(lp)}`]: sdk.deleteField() }));
  }
  await commit(sdk, db, writes);
  undoStack.length = 0; notifyUndo();   // cofanie dotyczyło stanu sprzed archiwizacji
  return lps.length;
}
/** Wszystkie operacje z archiwum: { lp: operacja } (odczyt na żądanie – archiwum nie jest nasłuchiwane). */
export async function loadArchive() {
  const { sdk, db } = await firebase();
  const snap = await sdk.getDocs(sdk.collection(db, 'harm_archive'));
  const out = {}; snap.forEach((d) => Object.assign(out, decodeOps((d.data() || {}).ops)));
  return out;
}
/** Przywraca operacje [lps] z archiwum do harmonogramu (bez pól archiwum). */
export async function restoreFromArchive(archived, lps) {
  sbBlocked('przywracanie z archiwum');
  const { sdk, db } = await firebase();
  const writes = [];
  for (const lp of lps) {
    const a = archived[lp]; if (!a) continue;
    const { archivedAt, archivedBy, ...op } = a; void archivedAt; void archivedBy;
    writes.push((b) => b.set(sdk.doc(db, 'harm_ops', chunkId(lp)), { ops: { [K(lp)]: clean(op) } }, { merge: true }));
    writes.push((b) => b.update(sdk.doc(db, 'harm_archive', chunkId(lp)), { [`ops.${K(lp)}`]: sdk.deleteField() }));
  }
  await commit(sdk, db, writes);
  return lps.length;
}

// ---------------------------------------------------------------------------------------------------------------------
// Migracja bazy na nowy numer RR/KKK.NLaa (tylko GOD, jednorazowo): stare numery (liczba + litery, komis w polu komis) → komis.numer,
// operacje i archiwum zapisane od nowa w paczkach wg komisu, stare paczki usunięte. Przed migracją program zapisuje kopię do pliku.
// ---------------------------------------------------------------------------------------------------------------------
async function readAllDocs(sdk, db, name) {
  const snap = await sdk.getDocs(sdk.collection(db, name));
  const docs = [], ops = {};
  snap.forEach((d) => { docs.push(d.id); Object.assign(ops, decodeOps((d.data() || {}).ops)); });
  return { docs, ops };
}

/** Przepisuje harm_ops i harm_archive na nowe numery; zwraca { converted, archived, report, reportArchive }. Nic nie robi, gdy wszystkie numery są już nowe. */
export async function migrateToNewIds() {
  sbBlocked('migracja numerów');
  const { convertLegacyOps, hasLegacyIds } = await import('./logic/harmMigrate.js');
  const { sdk, db } = await firebase();
  const cur = await readAllDocs(sdk, db, 'harm_ops'), arc = await readAllDocs(sdk, db, 'harm_archive');
  if (!hasLegacyIds(cur.ops) && !hasLegacyIds(arc.ops)) return { converted: 0, archived: 0, report: null, reportArchive: null, already: true };
  const a = convertLegacyOps(cur.ops), b = convertLegacyOps(arc.ops);
  const plan = (coll, oldDocs, ops) => {
    const chunks = new Map();
    for (const [id, op] of Object.entries(ops)) { const c = chunkId(id); if (!chunks.has(c)) chunks.set(c, {}); chunks.get(c)[K(id)] = clean(op); }
    const writes = [];
    for (const d of oldDocs) if (!chunks.has(d)) writes.push((bt) => bt.delete(sdk.doc(db, coll, d)));   // najpierw kasowanie starych paczek, potem zapis nowych
    for (const [c, ob] of chunks) writes.push((bt) => bt.set(sdk.doc(db, coll, c), { ops: ob }));
    return writes;
  };
  await commit(sdk, db, [...plan('harm_ops', cur.docs, a.ops), ...plan('harm_archive', arc.docs, b.ops)]);
  undoStack.length = 0; notifyUndo();
  return { converted: Object.keys(a.ops).length, archived: Object.keys(b.ops).length, report: a.report, reportArchive: b.report, already: false };
}
