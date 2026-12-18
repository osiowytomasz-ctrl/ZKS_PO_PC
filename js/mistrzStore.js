// Mistrz PO w Firestore – tylko dane WPISYWANE zakładek arkusza Mistrz_po (kolumny liczone liczy program: logic/mistrz.js).
//  - mp_meta/main: { sheets: { key: { rows, name } }, chunk, importedAt, importedBy, source: 'arkusz' | 'plik' }
//  - mp_rows/{key}_{nnn}: { k: key, r: { "<wiersz arkusza>": "<JSON {A: …, B: …}>" } } – po [MP_CHUNK] wierszy w dokumencie.
// Zapis tylko w bazie: Skaner (Apps Script, konto usługi) dopisuje wiersze do mp_rows; arkusz Google jest używany wyłącznie na polecenie –
// import arkusz → baza (GOD, jedna zakładka) i eksport baza → arkusz (MASTER, GOD).
import { firebase } from './fb.js';
import { api } from './ui.js';
import * as M from './logic/mistrz.js';

export const MP_CHUNK = 300;

/** Dane z bazy: { meta, data: { key: [{row, v}] } } (wiersze w kolejności arkusza). */
export async function loadMistrz() {
  const { sdk, db } = await firebase();
  const [metaSnap, rowsSnap] = await Promise.all([sdk.getDoc(sdk.doc(db, 'mp_meta', 'main')), sdk.getDocs(sdk.collection(db, 'mp_rows'))]);
  const meta = metaSnap.exists() ? metaSnap.data() : null;
  const data = {};
  rowsSnap.forEach((d) => {
    const x = d.data() || {}, k = x.k || d.id.replace(/_\d+$/, '');
    for (const [row, json] of Object.entries(x.r || {})) { let v = {}; try { v = JSON.parse(json); } catch { v = {}; } (data[k] = data[k] || []).push({ row: Number(row), v, doc: d.id }); }
  });
  for (const k of Object.keys(data)) data[k].sort((a, b) => a.row - b.row);
  return { meta, data };
}

/**
 * Usunięcie wierszy z bazy Mistrza (tylko GOD – sprawdza program; porządki po testach): items = [{ doc (identyfikator paczki z loadMistrz), row }]. Bez śladu zmiany; arkusz Google się nie zmienia.
 * Zwraca liczbę usuniętych wierszy.
 */
export async function deleteMistrzRows(items) {
  const { sdk, db } = await firebase();
  const by = new Map();
  for (const it of items || []) { if (!it.doc) continue; if (!by.has(it.doc)) by.set(it.doc, []); by.get(it.doc).push(it.row); }
  let n = 0;
  for (const [doc, rows] of by) {
    const r = {}; for (const row of rows) r[row] = sdk.deleteField();
    await sdk.setDoc(sdk.doc(db, 'mp_rows', doc), { r }, { merge: true });
    n += rows.length;
  }
  return n;
}

/** Zapis całych wierszy [{ doc, row, v }] w ich paczkach (np. Lista detali po przeliczeniu sztuk). Zwraca liczbę zapisanych. */
export async function updateMistrzRows(items) {
  const { sdk, db } = await firebase();
  const by = new Map();
  for (const it of items || []) { if (!it.doc) continue; if (!by.has(it.doc)) by.set(it.doc, {}); by.get(it.doc)[it.row] = JSON.stringify(it.v); }
  let n = 0;
  for (const [doc, r] of by) { await sdk.setDoc(sdk.doc(db, 'mp_rows', doc), { r }, { merge: true }); n += Object.keys(r).length; }
  return n;
}

/**
 * Przeniesienie wierszy między zakładkami (archiwizacja dokumentów i przywracanie z archiwum) – plan z M.planMove, zapis w TRANSAKCJI:
 * albo wszystko (dopisanie w zakładce docelowej, usunięcie w źródle, liczniki w mp_meta), albo nic. Transakcja czyta paczki na nowo i przerywa
 * (błąd z code 'changed'), gdy docelowy numer wiersza jest już zajęty (nic w archiwum nie zostanie zastąpione – np. ktoś archiwizował
 * w tej samej chwili) albo wiersz źródłowy zmienił się / zniknął (np. skaner zmienił status operacji).
 */
export async function applyMove(plan) {
  const { sdk, db } = await firebase();
  const same = (stored, v) => { try { return JSON.stringify(JSON.parse(stored)) === JSON.stringify(v); } catch { return false; } };
  const fail = (msg) => Object.assign(new Error(msg), { code: 'changed' });
  await sdk.runTransaction(db, async (tx) => {
    const refs = [...plan.chunks.keys()].map((id) => sdk.doc(db, 'mp_rows', id));
    const snaps = await Promise.all(refs.map((ref) => tx.get(ref)));
    [...plan.chunks.values()].forEach((x, i) => {
      const r = (snaps[i].exists() && snaps[i].data().r) || {};
      for (const row of Object.keys(x.set)) if (r[row] !== undefined) throw fail(`Wiersz ${row} w zakładce „${M.sheetByKey(x.k).name}” jest już zajęty – nic nie zapisano (archiwum nie zostanie nadpisane).`);
      for (const row of x.del) if (r[row] === undefined || !same(r[row], x.expect[row])) throw fail(`Wiersz ${row} w zakładce „${M.sheetByKey(x.k).name}” zmienił się w międzyczasie – nic nie zapisano.`);
    });
    [...plan.chunks.values()].forEach((x, i) => {
      const r = {};
      for (const row of x.del) r[row] = sdk.deleteField();
      for (const [row, v] of Object.entries(x.set)) r[row] = JSON.stringify(v);
      tx.set(refs[i], { k: x.k, r }, { merge: true });
    });
    const sheets = {};
    for (const [k, c] of Object.entries(plan.counts)) sheets[k] = { ...c, name: M.sheetByKey(k).name, at: Date.now() };
    tx.set(sdk.doc(db, 'mp_meta', 'main'), { sheets }, { merge: true });
  });
  return plan.moved.length;
}

/** Klucz detalu do zatwierdzeń (komis, nr rysunku, nr poz., kpl) – ten sam w Liście detali i jej archiwum; odporny na import. */
export const detailKey = (v) => [v.B, v.D, v.E, v.F].map(M.eq).join('|');
const markId = (key) => encodeURIComponent(key).replace(/\./g, '%2E').slice(0, 1400);

/**
 * Zatwierdzenia wypuszczenia dokumentu (dane programu, nie arkusza – import ich nie usuwa):
 * mp_marks/{klucz} = { k: 'dlist', key, by, at }. Wynik: Map klucz → {by, at}.
 * Oszczędnie (Zużycie Firebase): kopia na tym komputerze + dociąganie tylko zmian (at > ostatnie − 10 min); całość od nowa raz na dobę
 * albo gdy ktoś cofnął zatwierdzenie (mp_meta/marks.delAt – usunięcia nie widać w zapytaniu o zmiany).
 */
const MARKS_CACHE = 'zks.cache.mpMarks', DAY_MS = 24 * 3600 * 1000, SKEW_MS = 10 * 60 * 1000;
export async function loadMarks() {
  const { sdk, db } = await firebase();
  const col = sdk.collection(db, 'mp_marks'), now = Date.now();
  let c = null; try { c = JSON.parse(localStorage.getItem(MARKS_CACHE) || 'null'); } catch { c = null; }
  const meta = await sdk.getDoc(sdk.doc(db, 'mp_meta', 'marks')).catch(() => null);
  const delAt = meta && meta.exists() ? Number(meta.data().delAt) || 0 : 0;
  const put = (m, d) => { const x = d.data() || {}; if (x.key) m[x.key] = { by: x.by || '', at: x.at || 0 }; return Number(x.at) || 0; };
  if (!c || !c.m || now - (c.full || 0) > DAY_MS || delAt > (c.full || 0)) {
    const m = {}; let maxAt = 0;
    (await sdk.getDocs(col)).forEach((d) => { maxAt = Math.max(maxAt, put(m, d)); });
    c = { full: now, maxAt, m };
  } else {
    (await sdk.getDocs(sdk.query(col, sdk.where('at', '>', (c.maxAt || 0) - SKEW_MS)))).forEach((d) => { c.maxAt = Math.max(c.maxAt || 0, put(c.m, d)); });
  }
  try { localStorage.setItem(MARKS_CACHE, JSON.stringify(c)); } catch { /* pełna pamięć – następnym razem całość */ }
  return new Map(Object.entries(c.m));
}
/** Zatwierdzenie ([on] = true) albo cofnięcie zatwierdzenia wypuszczenia detalu. Cofnięcie zapisuje też mp_meta/marks.delAt (inni wczytają całość). */
export async function setMark(key, on, user = '') {
  const { sdk, db } = await firebase();
  const ref = sdk.doc(db, 'mp_marks', markId(key));
  if (on) await sdk.setDoc(ref, { k: 'dlist', key, by: user, at: Date.now() });
  else {
    await sdk.deleteDoc(ref);
    await sdk.setDoc(sdk.doc(db, 'mp_meta', 'marks'), { delAt: Date.now() }, { merge: true }).catch(() => {});
    try { const c = JSON.parse(localStorage.getItem(MARKS_CACHE) || 'null'); if (c && c.m) { delete c.m[key]; localStorage.setItem(MARKS_CACHE, JSON.stringify(c)); } } catch { /* bez kopii */ }
  }
}

/** Zastępuje dane w bazie danymi z importu ({ key: [{row, v}] }); zakładki spoza importu zostają bez zmian. */
export async function saveMistrz(data, { user = '', source = '' } = {}) {
  const { sdk, db } = await firebase();
  const keys = Object.keys(data).filter((k) => M.sheetByKey(k));
  const old = await sdk.getDocs(sdk.collection(db, 'mp_rows'));
  const metaSnap = await sdk.getDoc(sdk.doc(db, 'mp_meta', 'main'));
  const writes = [];
  old.forEach((d) => { const k = (d.data() || {}).k || d.id.replace(/_\d+$/, ''); if (keys.includes(k)) writes.push((b) => b.delete(d.ref)); });
  const sheets = { ...((metaSnap.exists() && metaSnap.data().sheets) || {}) };
  for (const k of keys) {
    const rows = data[k] || [];
    for (let i = 0; i < rows.length; i += MP_CHUNK) {
      const r = {}; for (const x of rows.slice(i, i + MP_CHUNK)) r[x.row] = JSON.stringify(x.v);
      const id = `${k}_${String(i / MP_CHUNK).padStart(3, '0')}`;
      writes.push((b) => b.set(sdk.doc(db, 'mp_rows', id), { k, r }));
    }
    sheets[k] = { rows: rows.length, name: M.sheetByKey(k).name, at: Date.now() };
  }
  writes.push((b) => b.set(sdk.doc(db, 'mp_meta', 'main'), { sheets, chunk: MP_CHUNK, importedAt: Date.now(), importedBy: user, source }));
  // najpierw usunięcia, potem zapisy (ten sam identyfikator paczki – set po delete w jednym zapisie wsadowym działa)
  for (let i = 0; i < writes.length; i += 400) { const b = sdk.writeBatch(db); writes.slice(i, i + 400).forEach((w) => w(b)); await b.commit(); }
  return Object.fromEntries(keys.map((k) => [k, (data[k] || []).length]));
}

/**
 * Import z arkusza Google Mistrz_po (API mp_export, tylko GOD): [key] – klucz jednej zakładki (rejestru albo listy), której dane w bazie
 * zostają zastąpione danymi z arkusza; bez klucza – wszystkie zakładki modułu.
 */
export async function importFromSheet(user = '', key = null) {
  const sheet = key ? M.sheetByKey(key) : null;
  const x = await api('mp_export', sheet ? [sheet.name] : [], { timeoutMs: 240000 });
  const data = {};
  for (const sh of M.SHEETS) if ((!sheet || sh.key === sheet.key) && x && x.sheets && x.sheets[sh.name]) data[sh.key] = M.rowsFromGrid(sh, x.sheets[sh.name]);
  if (!Object.keys(data).length) throw new Error('Arkusz nie zwrócił żadnej zakładki modułu (sprawdź wdrożenie Apps Script: mp_export).');
  return { counts: await saveMistrz(data, { user, source: 'arkusz' }), data };
}

/** Eksport baza → arkusz Google dla jednej zakładki [key] (API mp_exportToSheet, MASTER lub GOD): zapis w arkuszu tylko na to polecenie. */
export async function exportToSheet(key) {
  const sheet = M.sheetByKey(key);
  if (!sheet) throw new Error('Nieznana zakładka.');
  return api('mp_exportToSheet', [sheet.name], { timeoutMs: 240000 });
}

/** Import z pliku .xlsx (pobrany arkusz Mistrz_PO): te same zakładki i kolumny. */
export async function importFromXlsx(buf, user = '') {
  const { readXlsx } = await import('./logic/xlsxRead.js');
  const data = M.dataFromXlsx(await readXlsx(buf));
  if (!Object.keys(data).length) throw new Error('W pliku nie ma zakładek modułu (Rejestr operacji, Rejestr dokumentacji, Lista detali…).');
  return { counts: await saveMistrz(data, { user, source: 'plik' }), data };
}

/** Szczegółospisy (Dodaj detale): ustawienia wspólne ustawione przez GOD – mp_meta/spec { cfg, at, by }; brak – null. */
export async function loadSpecCfg() {
  const { sdk, db } = await firebase();
  const d = await sdk.getDoc(sdk.doc(db, 'mp_meta', 'spec'));
  return d.exists() ? d.data() : null;
}
/** Zapis ustawień wspólnych Szczegółospisów (GOD); zwraca znacznik czasu zapisu. */
export async function saveSpecCfg(cfg, user = '') {
  const { sdk, db } = await firebase();
  const at = Date.now();
  await sdk.setDoc(sdk.doc(db, 'mp_meta', 'spec'), { cfg, at, by: user });
  return at;
}

/** Szczegółospisy: zapisane dopasowania detal z Listy detali → wiersz szczegółospisu – mp_meta/speclinks { l: { klucz detalu: link } }. */
export async function loadSpecLinks() {
  const { sdk, db } = await firebase();
  const d = await sdk.getDoc(sdk.doc(db, 'mp_meta', 'speclinks'));
  return new Map(Object.entries((d.exists() && d.data().l) || {}));
}
/** Zapis dopasowań [add] (Map klucz detalu → link) i usunięcie [remove] (klucze detali). */
export async function saveSpecLinks(add = new Map(), remove = [], user = '') {
  const { sdk, db } = await firebase();
  const l = Object.fromEntries(add);
  for (const k of remove) l[k] = sdk.deleteField();
  await sdk.setDoc(sdk.doc(db, 'mp_meta', 'speclinks'), { l, at: Date.now(), by: user }, { merge: true });
}
