// Plan w Firestore (źródło danych); karta PLAN arkusza dostaje kopię każdego zapisu (savePlanData – formuły i wersja webowa).
//  - plan_meta/main: { nRows, chunk, firstVisibleCol, workers[], userColors{email: kolor}, importedAt/By, updatedAt }
//  - plan_rows/{nnn}: { r: { "<wiersz>": "<JSON {v, b, f, k, runs}>" } } – po [chunk] wierszy w dokumencie; wiersz jako tekst JSON,
//    bo Firestore nie przechowuje tablic w tablicach (komórki × fragmenty tekstu z kolorami).
// Odczyt na żywo całego planu (kilkadziesiąt KB); zapis zmienia tylko dotknięte wiersze.
import { queueInBatch, planQueueItems } from './syncStore.js';
import { firebase, resetFirestoreCache } from './fb.js';
import { api } from './ui.js';
import * as P from './logic/plan.js';

export const PLAN_CHUNK = 50;
const chunkId = (r) => String(Math.floor(r / PLAN_CHUNK)).padStart(3, '0');

/** Wiersze siatki (jak z api_getPlanGrid) → zapis wiersza do bazy. */
export function rowToJson(g, r) {
  return JSON.stringify({ v: g.values[r] || [], b: (g.backgrounds || [])[r] || [], f: (g.fontColors || [])[r] || [], k: (g.kinds || [])[r] || [], runs: (g.runs || [])[r] || [] });
}

/** Siatka planu z dokumentów bazy (kształt jak odpowiedź api_getPlanGrid; bloki i daty dolicza normalizeGrid). */
export function gridFromDocs(meta, rowDocs, email = '') {
  const n = Number(meta && meta.nRows) || 0;
  const g = { firstVisibleCol: (meta && meta.firstVisibleCol) || 1, values: [], backgrounds: [], fontColors: [], kinds: [], runs: [], dateCells: [], workers: (meta && meta.workers) || [],
    userColor: ((meta && meta.userColors) || {})[String(email).toLowerCase()] || '#000000', sheetDiverged: (meta && meta.sheetDiverged) || null };
  const rows = {};
  for (const d of rowDocs) for (const [k, v] of Object.entries((d && d.r) || {})) rows[k] = v;
  for (let r = 0; r < n; r++) {
    let x = null; try { x = rows[r] ? JSON.parse(rows[r]) : null; } catch { x = null; }
    g.values.push((x && x.v) || []); g.backgrounds.push((x && x.b) || []); g.fontColors.push((x && x.f) || []); g.kinds.push((x && x.k) || []); g.runs.push((x && x.runs) || []);
    (x && x.k || []).forEach((kind, c) => {
      if (kind !== 'date') return;
      const t = String(x.v[c] ?? '').trim(), m = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(t);
      g.dateCells.push({ row: r, col: c, value: m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : '' });
    });
  }
  return g;
}

/** Zmiany z ekranu ([{row, col, entry}] – entry jak w views/plan.js: tekst z liniami albo wartość) wprowadzone do kopii wierszy siatki. */
export function applyToRows(g, changes) {
  const touched = new Map();
  const row = (r) => { if (!touched.has(r)) touched.set(r, { v: [...(g.values[r] || [])], b: [...(g.backgrounds[r] || [])], f: [...(g.fontColors[r] || [])], k: [...(g.kinds[r] || [])], runs: [...(g.runs[r] || [])] }); return touched.get(r); };
  for (const { row: r, col: c, entry } of changes) {
    const x = row(r);
    if (entry.type === 'text') {
      x.v[c] = P.plainText(entry.lines);
      x.runs[c] = entry.lines.flatMap((line, i) => (i ? [{ text: '\n', color: '#000000' }] : []).concat(line));
    } else {
      x.v[c] = entry.display ?? entry.value ?? '';
    }
  }
  return touched;
}

/** Pusty wiersz na wzór [r] (rodzaje komórek, tła i kolory czcionki zostają, wartości puste) – JSON jak rowToJson. */
export function blankRowJson(g, r) {
  const k = [...((g.kinds || [])[r] || [])];
  return JSON.stringify({ v: k.map(() => ''), b: [...((g.backgrounds || [])[r] || [])], f: [...((g.fontColors || [])[r] || [])], k, runs: k.map(() => null) });
}
/** Czy wiersz (JSON z bazy) jest pusty – bez wartości (do usuwania wierszy). */
export function rowIsEmpty(json) {
  let x = null; try { x = json ? JSON.parse(json) : null; } catch { return false; }
  return !x || !(x.v || []).some((v) => String(v ?? '').trim());
}
/**
 * Przesunięcie wierszy: [rows] – { "<wiersz>": JSON } (co najmniej od [from]), [n] – liczba wierszy; [delta] > 0 – wstawienie [delta] wierszy [tpl] przed [at],
 * [delta] < 0 – usunięcie wierszy od [at]. Wynik: nowa mapa wierszy od [from] do końca i nowa liczba wierszy.
 */
export function shiftRows(rows, n, from, at, delta, tpl) {
  const m = n + delta, out = {};
  for (let r = from; r < m; r++) {
    const src = r < at ? r : delta > 0 ? (r < at + delta ? -1 : r - delta) : r - delta;
    out[r] = src < 0 ? tpl : rows[src] ?? rows[String(src)] ?? tpl;
  }
  return { rows: out, n: m };
}

/**
 * Wstawienie ([count] > 0, wiersze na wzór [tplJson]) albo usunięcie ([count] < 0 – tylko puste wiersze) wierszy planu w bazie, w jednej transakcji.
 * [expectN] – liczba wierszy na ekranie: gdy w bazie jest inna (ktoś zmienił plan), nic się nie zmienia. Karta PLAN arkusza nie ma tej operacji –
 * w plan_meta zostaje znacznik sheetDiverged i dalsze zmiany nie trafiają już do kolejki „Do arkusza” (adresy wierszy by się rozjechały).
 */
export async function shiftPlanRows(at, count, tplJson, expectN, user = '') {
  const { sdk, db } = await firebase();
  return sdk.runTransaction(db, async (tx) => {
    const metaRef = sdk.doc(db, 'plan_meta', 'main');
    const meta = await tx.get(metaRef);
    if (!meta.exists()) throw new Error('brak planu w bazie');
    const n = Number(meta.data().nRows) || 0;
    if (n !== expectN) throw new Error('plan w bazie zmienił się w międzyczasie – odśwież i spróbuj ponownie');
    if (at < 0 || at > n || (count < 0 && at - count > n)) throw new Error('zły numer wiersza');
    const first = Math.floor(at / PLAN_CHUNK), lastOld = Math.floor(Math.max(0, n - 1) / PLAN_CHUNK);
    const ids = []; for (let i = first; i <= lastOld; i++) ids.push(String(i).padStart(3, '0'));
    const snaps = await Promise.all(ids.map((id) => tx.get(sdk.doc(db, 'plan_rows', id))));
    const rows = {}; for (const s of snaps) if (s.exists()) Object.assign(rows, (s.data() || {}).r || {});
    if (count < 0) for (let r = at; r < at - count; r++) if (!rowIsEmpty(rows[r])) throw new Error(`wiersz ${r + 1} nie jest pusty – najpierw wyczyść jego komórki i zapisz`);
    const res = shiftRows(rows, n, first * PLAN_CHUNK, at, count, tplJson);
    const lastNew = Math.floor(Math.max(0, res.n - 1) / PLAN_CHUNK);
    const byChunk = new Map();
    for (const [r, x] of Object.entries(res.rows)) { const id = chunkId(Number(r)); if (!byChunk.has(id)) byChunk.set(id, {}); byChunk.get(id)[r] = x; }
    for (let i = first; i <= Math.max(lastOld, lastNew); i++) {
      const id = String(i).padStart(3, '0'), ref = sdk.doc(db, 'plan_rows', id);
      if (byChunk.has(id)) tx.set(ref, { r: byChunk.get(id) }); else tx.delete(ref);
    }
    const ts = Date.now();
    tx.set(metaRef, { nRows: res.n, updatedAt: ts, updatedBy: user, sheetDiverged: meta.data().sheetDiverged || { at, count, by: user, ts } }, { merge: true });
    return { n: res.n };
  });
}

/**
 * Nasłuch planu: [cb](grid | null – brak planu w bazie, info) – info: {rowDocs – ile paczek wierszy jest w bazie, server – brak potwierdzony
 * przez serwer}. „Brak” z nasłuchu sprawdzamy wprost na serwerze: gdy dokument tam jest, pamięć lokalna jest niespójna – czyścimy ją.
 */
export async function watchPlan(cb, onError, email = '') {
  const { sdk, db } = await firebase();
  let meta, metaReady = false, rowsReady = false, verified = false, fromServer = false, server = false;
  const docs = new Map();
  const emit = () => { if (metaReady && rowsReady) cb(meta ? gridFromDocs(meta, [...docs.values()], email) : null, { rowDocs: docs.size, server }); };
  const metaRef = sdk.doc(db, 'plan_meta', 'main');
  const un1 = sdk.onSnapshot(metaRef, { includeMetadataChanges: true }, async (s) => {
    if (!s.exists() && s.metadata && s.metadata.fromCache) return;
    if (!s.exists() && fromServer) return;
    if (!s.exists() && !verified && sdk.getDocFromServer) {
      verified = true;
      try {
        const srv = await sdk.getDocFromServer(metaRef);
        if (srv.exists()) { if (await resetFirestoreCache('plan_meta/main jest na serwerze, a pamięć lokalna podaje brak')) return; fromServer = true; meta = srv.data(); metaReady = true; emit(); return; }
        server = true;
      } catch (e) { console.warn('getDocFromServer plan_meta', e); }
    }
    meta = s.exists() ? s.data() : null; metaReady = true; emit();
  }, onError);
  const un2 = sdk.onSnapshot(sdk.collection(db, 'plan_rows'), (snap) => {
    for (const ch of snap.docChanges()) { if (ch.type === 'removed') docs.delete(ch.doc.id); else docs.set(ch.doc.id, ch.doc.data()); }
    rowsReady = true; emit();
  }, onError);
  return () => { un1(); un2(); };
}

/**
 * Zapis zmian: wiersze w bazie (jednym zapisem wsadowym), potem ta sama zmiana w karcie PLAN (savePlanData, format jak dotąd).
 * Błąd arkusza nie cofa zapisu w bazie – zwracany jako {sheetError}.
 */
export async function savePlan(g, changes, user = '') {
  const { sdk, db } = await firebase();
  const touched = applyToRows(g, changes);
  const byChunk = new Map();
  for (const [r, x] of touched) { const id = chunkId(r); if (!byChunk.has(id)) byChunk.set(id, {}); byChunk.get(id)[`r.${r}`] = JSON.stringify(x); }
  const b = sdk.writeBatch(db);
  for (const [id, patch] of byChunk) b.update(sdk.doc(db, 'plan_rows', id), patch);
  b.set(sdk.doc(db, 'plan_meta', 'main'), { updatedAt: Date.now(), updatedBy: user }, { merge: true });
  // do arkusza (karta PLAN) – nie od razu: kolejka wysyłki „Do arkusza” (MASTER, GOD), w tym samym zapisie
  const list = changes.map(({ row, col, entry }) => ({ row, col, value: entry.type === 'text' ? P.toHtml(entry.lines) : entry.value }));
  // po wstawieniu/usunięciu wierszy w programie numery wierszy nie pasują do karty PLAN – bez kolejki (do ponownego importu z arkusza)
  if (!g.sheetDiverged) queueInBatch(sdk, db, b, 'plan', planQueueItems(list));
  await b.commit();
  return { message: 'Zapisano w bazie' };
}

/** Import całej karty PLAN do bazy (zastępuje plan w bazie). */
export async function importPlanFromSheet(user = '') {
  const x = await api('planExport', [], { timeoutMs: 180000 });
  const g = x.grid;
  const { sdk, db } = await firebase();
  const old = await sdk.getDocs(sdk.collection(db, 'plan_rows'));
  const writes = [];
  old.forEach((d) => writes.push((b) => b.delete(d.ref)));
  const chunks = new Map();
  g.values.forEach((_, r) => { const id = chunkId(r); if (!chunks.has(id)) chunks.set(id, {}); chunks.get(id)[r] = rowToJson(g, r); });
  for (const [id, rows] of chunks) writes.push((b) => b.set(sdk.doc(db, 'plan_rows', id), { r: rows }));
  writes.push((b) => b.set(sdk.doc(db, 'plan_meta', 'main'), { nRows: g.values.length, chunk: PLAN_CHUNK, firstVisibleCol: g.firstVisibleCol || 1, workers: g.workers || [],
    userColors: x.userColors || {}, importedAt: Date.now(), importedBy: user, updatedAt: Date.now() }));
  // najpierw usunięcia, potem zapisy (ten sam identyfikator paczki – set po delete w jednym zapisie wsadowym)
  for (let i = 0; i < writes.length; i += 400) { const b = sdk.writeBatch(db); writes.slice(i, i + 400).forEach((w) => w(b)); await b.commit(); }
  return { rows: g.values.length, chunks: chunks.size };
}
