// Dane konturów narzędzi w bazie Firebase (zamiast pobierania z arkusza przy każdym otwarciu narzędziowni):
//   nd_meta/main   – { chunks, count, updatedAt, updatedBy }
//   nd_meta/mounts – { m: { kod mocowania: [lewa, prawa] } }            (zakładka „kontury” A:C)
//   nd_rows/{0..7} – { r: { kod narzędzia: [C, D … N, BH, BC, BE, V] } } (PSWT B:N, BH, BC, BE + ND_CACHE V)
// Źródłem jest BAZA. Arkusz Google łączy się z konturami wyłącznie na polecenie (Ustawienia → Narzędziownia): „Pobierz kontury z arkusza” (ndImport) i „Wyślij kontury do arkusza”
// (ndExportToSheet). Zatwierdzenie konturu zapisuje tylko bazę (ndPatch); nic nie jest czytane ani zapisywane w arkuszu samoczynnie.
// Kontury bez zatwierdzenia program liczy sam (wewnętrzny generator) albo bierze z kolumny T katalogu.
import { api } from './ui.js';
import { firebase } from './fb.js';

const KEYS = ['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'BH', 'BC', 'BE'];
const EXTRA = ['T', 'U'];   // kolumny T i U arkusza PSWT – w wierszu bazy po konturze V (dotychczasowe wiersze bez zmian)
const NCHUNK = 8;
const DAY = 24 * 3600 * 1000;
const norm = (c) => String(c ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
/** Stała paczka dla kodu (ten sam kod zawsze w tej samej paczce – poprawka jednego wiersza bez czytania pozostałych). */
export function chunkOf(code) {
  let h = 5381;
  for (const ch of norm(code)) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0;
  return String(h % NCHUNK);
}
const toRow = (p, v) => [...KEYS.map((k) => String((p && p[k]) ?? '')), String(v ?? ''), ...EXTRA.map((k) => String((p && p[k]) ?? ''))];
const fromRow = (a) => ({ ...Object.fromEntries(KEYS.map((k, i) => [k, String(a[i] ?? '')])), ...Object.fromEntries(EXTRA.map((k, i) => [k, String(a[KEYS.length + 1 + i] ?? '')])) });

let memo = null;
/** Pamięć w programie do następnego zapisu / przesłania. */
export function ndInvalidate() { memo = null; }

/**
 * Dane konturów: { params: {kod: {C … N, BH, BC, BE}}, mounts, v: {kod: SVG}, source: 'baza', updatedAt, empty }.
 * Tylko baza – gdy jest pusta albo niedostępna, zwraca puste dane (arkusz jest czytany wyłącznie przyciskiem „Pobierz kontury z arkusza”).
 */
export function ndLoad({ force = false } = {}) {
  if (memo && !force) return memo;
  memo = (async () => {
    try {
      const { sdk, db } = await firebase();
      const meta = await sdk.getDoc(sdk.doc(db, 'nd_meta', 'main'));
      if (meta.exists() && (meta.data().count || 0) > 0) {
        const [rows, mounts] = await Promise.all([sdk.getDocs(sdk.collection(db, 'nd_rows')), sdk.getDoc(sdk.doc(db, 'nd_meta', 'mounts'))]);
        const params = {}, v = {};
        rows.forEach((d) => { for (const [k, a] of Object.entries(d.data().r || {})) { params[k] = fromRow(a); if (a[KEYS.length]) v[k] = a[KEYS.length]; } });
        const m = (mounts.exists() && mounts.data().m) || {};
        return { params, v, mounts: Object.fromEntries(Object.entries(m).map(([k, a]) => [k, { left: a[0] || '', right: a[1] || '' }])), source: 'baza', updatedAt: meta.data().updatedAt || 0 };
      }
    } catch { /* baza niedostępna – puste dane */ }
    return { params: {}, v: {}, mounts: {}, source: 'baza', updatedAt: 0, empty: true };
  })();
  memo.catch(() => { memo = null; });
  return memo;
}

async function fromSheet() {
  const [cd, v] = await Promise.all([api('ndContourData', [], { timeoutMs: 180000 }), api('ndContoursV', [], { timeoutMs: 180000 }).catch(() => ({}))]);
  const vv = {};
  for (const [k, s] of Object.entries(v || {})) vv[norm(k)] = s;
  return { params: (cd && cd.params) || {}, mounts: (cd && cd.mounts) || {}, v: vv, source: 'arkusz', updatedAt: Date.now() };
}

/** Pobranie danych z arkusza do bazy – tylko na polecenie (MASTER / GOD). Wynik: liczba narzędzi. */
export async function ndImport({ user = '' } = {}) {
  const data = await fromSheet();
  await ndWrite(data, user);
  memo = Promise.resolve({ ...data, source: 'baza' });
  return Object.keys(data.params).length;
}

async function ndWrite(data, user) {
  const { sdk, db } = await firebase();
  const chunks = Array.from({ length: NCHUNK }, () => ({}));
  const codes = new Set([...Object.keys(data.params), ...Object.keys(data.v)]);
  for (const k of codes) chunks[Number(chunkOf(k))][norm(k)] = toRow(data.params[k], data.v[k]);
  const b = sdk.writeBatch(db);
  chunks.forEach((r, i) => b.set(sdk.doc(db, 'nd_rows', String(i)), { r }));
  b.set(sdk.doc(db, 'nd_meta', 'mounts'), { m: Object.fromEntries(Object.entries(data.mounts || {}).map(([k, o]) => [k, [String(o.left || ''), String(o.right || '')]])) });
  b.set(sdk.doc(db, 'nd_meta', 'main'), { chunks: NCHUNK, count: codes.size, updatedAt: Date.now(), updatedBy: user });
  await b.commit();
}

/** Poprawka jednego narzędzia w bazie po zapisie w arkuszu (potwierdzenie konturu, kolumna V). [p] – pełne parametry, [v] – kontur roboczy. */
export async function ndPatch(code, p, v) {
  try {
    const { sdk, db } = await firebase();
    await sdk.setDoc(sdk.doc(db, 'nd_rows', chunkOf(code)), { r: { [norm(code)]: toRow(p, v) } }, { merge: true });
    if (memo) memo.then((d) => { const k = norm(code); d.params[k] = { ...(p || {}) }; if (v) d.v[k] = v; else delete d.v[k]; }).catch(() => {});
  } catch { /* baza niedostępna – arkusz jest zapisany, baza poprawi się przy następnym przesłaniu */ }
}

/**
 * Zapis konturu narzędzia (ndConfirmContour, ndSaveContourV, ndSaveContoursV): arkusz jest pomijany – zapisuje tylko baza (wywołujący robi ndPatch).
 * Do arkusza kontury trafiają wyłącznie przyciskiem „Wyślij kontury do arkusza” (ndExportToSheet).
 */
export async function ndApi(fn, args) {
  return { row: '—', saved: Array.isArray(args) && args[0] && typeof args[0] === 'object' && !Array.isArray(args[0]) ? Object.keys(args[0]).length : 0, db: true };
}

/**
 * Wysłanie konturów z bazy do arkusza – tylko na polecenie (MASTER / GOD): kontury robocze (ND_CACHE V) paczkami oraz zatwierdzone (BH, BC, BE) po jednym narzędziu.
 * [onProgress](done, total, tekst). Wynik: { v, confirmed, errors }.
 */
export async function ndExportToSheet({ onProgress = () => {} } = {}) {
  const d = await ndLoad({ force: true });
  const vItems = Object.entries(d.v || {}), conf = Object.entries(d.params || {}).filter(([, p]) => p && String(p.BH || '').trim());
  const total = Math.ceil(vItems.length / 200) + conf.length; let done = 0, errors = 0;
  for (let i = 0; i < vItems.length; i += 200) {
    try { await api('ndSaveContoursV', [Object.fromEntries(vItems.slice(i, i + 200))], { timeoutMs: 240000 }); } catch { errors++; }
    onProgress(++done, total, 'kontury robocze');
  }
  for (const [code, p] of conf) {
    try { await api('ndConfirmContour', [code, p.BH, p.BC || null, p.BE || null], { timeoutMs: 120000 }); } catch { errors++; }
    onProgress(++done, total, 'zatwierdzone kontury');
  }
  return { v: vItems.length, confirmed: conf.length, errors };
}
