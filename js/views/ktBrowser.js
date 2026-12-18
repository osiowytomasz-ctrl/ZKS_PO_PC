// Mistrz → „🔎 KT”: wyszukiwarka kart technologicznych (pliki Excel w katalogach zleceń, folder „06. KT”) – działa jak przeglądarka szczegółospisów:
// katalog (File System Access, tylko odczyt, zapamiętany w przeglądarce) > [lata] > zlecenia > „06. KT” > pliki; wybór komisów; tabela istotnych pól:
// zlecenie (z nazwy katalogu, inaczej z karty), nr karty, Zamawiający, opracowano przez (Technolog / Spawalnik, Konstruktor, Zatwierdził), 5. PALENIE I PRZYGOTOWANIE DETALI › Obróbka mechaniczna,
// 12. OBRÓBKA MECHANICZNA KOŃCOWA › Zakres obróbki, Operacje przed i po obróbce (jedna kolumna z podtytułami); opcjonalnie zlecenia bez karty KT.
// Odczytane karty trzymane w pamięci przeglądarki (IndexedDB) – plik czytany ponownie tylko po zmianie (rozmiar / data). SheetJS: vendor/xlsx.full.min.js.
// Tabela pokazuje TYLKO plik bazy „Baza_KT.json” z wybranego katalogu (logic/scanBase.js); czytanie kart z folderów zleceń – okno „🔄 Odśwież bazę…” (orderScan.refreshDialog).
import { h, modal, toast } from '../ui.js';
import { cacheGet, cachePut } from '../cacheDb.js';
import { exportXlsx } from './kierIO.js';
import { komisCmp } from '../logic/specMap.js';
import { parseKt, isKtFile, isKtDir, latestOnly, komisFromDir } from '../logic/ktParse.js';
import { canPickDir, NO_FS, ensureRead, subdirs, savedBazy, pickBazy, isBazyDir, BAZY_PATH, BAZY_NAME } from './dirPick.js';
import { readBase, openBaseFile, refreshDialog, listOrders } from './orderScan.js';
import { sheetTable } from './sheetTable.js';
import { baseInfo, BASE_FILE } from '../logic/scanBase.js';

const TYPE = 'zks-kt-base', BASE = BASE_FILE[TYPE], KEY = 'kt', CACHE = 'kt.cache2', LS_LATEST = 'zks.kt.latest', LS_MISS = 'zks.kt.miss';
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* bez pamięci */ } };
const pause = () => new Promise((r) => setTimeout(r, 0));

let libLoading = null;
function loadXlsx() {
  if (window.XLSX) return Promise.resolve();
  if (!libLoading) libLoading = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'vendor/xlsx.full.min.js'; s.onload = () => res(); s.onerror = () => { libLoading = null; rej(new Error('Nie wczytano biblioteki Excela.')); };
    document.head.append(s);
  });
  return libLoading;
}
function readBook(buf) {
  const X = window.XLSX, wb = X.read(buf, { type: 'array', cellDates: true, cellFormula: false, cellHTML: false, cellStyles: false, bookVBA: false });
  return wb.SheetNames.slice(0, 4).map((n) => { const ws = wb.Sheets[n]; return { name: n, aoa: ws['!ref'] ? X.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: true }) : [] }; });
}
async function pool(items, k, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(k, items.length) }, async () => { while (i < items.length) await fn(items[i++]); })); }

const PEOPLE = [['tech', 'Technolog / Spawalnik'], ['designer', 'Konstruktor'], ['approved', 'Zatwierdził']];
const fieldTitle = (f) => [f.doc && 'Dokument / instrukcja: ' + f.doc, f.status && 'Status: ' + f.status, f.resp && 'Odpowiedzialny: ' + f.resp, f.notes && 'Uwagi: ' + f.notes].filter(Boolean).join('\n');

/** Przeszukanie zleceń [list] (okno „Odśwież bazę”): pliki kart z folderów „06. KT” (i ich podfolderów, 1 poziom) → { items, miss, summary }. */
async function scanKt(root, list, { live, say, errs }) {
  await loadXlsx();
  const files = [], miss = []; let k = 0;
  await pool(list, 6, async (o) => {
    if (!live()) return;
    let kt = o.kt ? [[o.h.name, o.kt]] : null;
    try { if (!kt) kt = (await subdirs(o.h)).filter(([n]) => isKtDir(n)); } catch { kt = []; }
    if (!kt.length) miss.push({ missing: 'brak folderu „06. KT”', order: komisFromDir(o.name) || o.name, dir: o.name, path: o.path });
    let mine = 0;   // pliki kart tego zlecenia (licznik własny – inne zlecenia czytane równolegle)
    for (const [kn, kh] of kt) {
      const take = async (dir, path, depth) => {
        for await (const [n, x] of dir.entries()) {
          if (x.kind === 'file' && isKtFile(n) && ++mine) files.push({ order: o.name, name: n, h: x, path: path + '/' + n });
          else if (x.kind === 'directory' && depth < 1) await take(x, path + '/' + n, depth + 1);
        }
      };
      try { await take(kh, o.path + (o.kt === o.h ? '' : '/' + kn), 0); } catch { errs.push(o.path + ': brak dostępu do folderu KT'); }
    }
    if (kt.length && !mine) miss.push({ missing: 'folder „' + kt.map(([n]) => n).join('”, „') + '” bez plików Excel', order: komisFromDir(o.name) || o.name, dir: o.name, path: o.path + '/' + kt[0][0] });
    say(`Szukam kart: zlecenie ${++k} z ${list.length}${o.name ? ': ' + o.name : ''}`);
  });
  if (!live()) return { items: [], miss: [], summary: '' };
  let cache = {}; try { cache = (await cacheGet(CACHE)) || {}; } catch { /* */ }
  let done = 0, fresh = 0; const items = [];
  await pool(files, 3, async (f) => {
    if (!live()) return;
    try {
      const file = await f.h.getFile(), ck = (root.name + '/' + f.path), c = cache[ck];
      let data;
      if (c && c.size === file.size && c.mod === file.lastModified) data = c.data;
      else { data = parseKt(readBook(await file.arrayBuffer()), f.order); cache[ck] = { size: file.size, mod: file.lastModified, data }; fresh++; }
      items.push({ ...data, order: data.order || f.order, dir: f.order, name: f.name, file: f.name, path: f.path, mod: file.lastModified });
    } catch (e) { errs.push(f.path + ': ' + (e && e.name === 'NotReadableError' ? 'plik zablokowany lub niedostępny' : 'nie udało się odczytać')); }
    if (++done % 5 === 0) { say(`Czytam karty: ${done} z ${files.length} (nowe / zmienione: ${fresh})`); await pause(); }
  });
  if (fresh) { try { await cachePut(CACHE, cache); } catch { /* bez pamięci */ } }
  return { items, miss, summary: `${root.name}: przeszukano ${list.length} ${list.length === 1 ? 'zlecenie' : 'zleceń'} – kart ${files.length} (odczytane na nowo: ${fresh}), bez karty KT: ${miss.length} · ${new Date().toLocaleTimeString('pl-PL')}` };
}

// Kolumny tabeli (views/sheetTable.js – filtr / sortowanie w nagłówku jak w Produktach i Harmonogramie, „👁 Moje widoki”, wybór kolumn).
const fld = (k, x) => (r) => (r[k] && r[k][x]) || '';
const person = (k) => (r) => { const p = r[k] || {}; return [p.name, p.date].filter(Boolean).join(' · '); };
const TCOLS = [
  { key: 'order', title: 'Zlecenie', get: (r) => r.order || '' },
  { key: 'ktNo', title: 'Nr karty (KT)', get: (r) => (r.missing ? '⚠ Brak karty KT – ' + r.missing : r.ktNo || '') },
  { key: 'client', title: 'Zamawiający', get: (r) => r.client || '' },
  { key: 'tech', title: 'Technolog / Spawalnik', get: person('tech') },
  { key: 'designer', title: 'Konstruktor', get: person('designer') },
  { key: 'approved', title: 'Zatwierdził', get: person('approved') },
  { key: 'cut', title: '5. Palenie i przyg. detali › Obróbka mechaniczna', get: fld('cut', 'text'), wide: true },
  { key: 'scope', title: '12. Obr. mech. końcowa › Zakres obróbki', get: fld('scope', 'text'), wide: true },
  { key: 'ops', title: '12. Obr. mech. końcowa › Operacje przed i po obróbce', get: fld('ops', 'text'), wide: true },
  { key: 'rev', title: 'Rev.', get: (r) => r.rev || '' },
  { key: 'file', title: 'Plik', get: (r) => r.file || '' },
  { key: 'cutDoc', title: 'Dokument (5)', get: fld('cut', 'doc') },
  { key: 'cutSt', title: 'Status (5)', get: fld('cut', 'status') },
  { key: 'scopeDoc', title: 'Dokument (12 zakres)', get: fld('scope', 'doc') },
  { key: 'scopeSt', title: 'Status (12 zakres)', get: fld('scope', 'status') },
  { key: 'opsDoc', title: 'Dokument (12 operacje)', get: fld('ops', 'doc') },
  { key: 'opsSt', title: 'Status (12 operacje)', get: fld('ops', 'status') },
  { key: 'orderSheet', title: 'Zlecenie na karcie', get: (r) => r.orderSheet || '' },
  { key: 'path', title: 'Ścieżka', get: (r) => r.path || '' },
];
const TSECTIONS = [
  { id: 'main', label: 'Podstawowe', test: (c) => ['order', 'ktNo', 'client', 'file'].includes(c.key) },
  { id: 'people', label: 'Opracowano przez', test: (c) => ['tech', 'designer', 'approved'].includes(c.key) },
  { id: 'sec', label: 'Sekcje 5 i 12', test: (c) => /^(cut|scope|ops)/.test(c.key) },
];

/** Wyszukiwarka w [host] (moduł „🔎 Wyszukiwarka”, views/searchModule.js); zwraca funkcję sprzątającą. Tabela pokazuje TYLKO plik bazy (Baza_KT.json) z katalogu;
 * czytanie kart z folderów – w oknie „🔄 Odśwież bazę…” ([canRefresh]). */
export function mountKtBrowser(host, { canExport = true, canRefresh = true, userKey = '' } = {}) {
  let root = null, rows = [], missRows = [], base = null, alive = true, shown = [];   // root – katalog baz; missRows – zlecenia bez karty KT; shown – wiersze po filtrach
  const status = h('div', { class: 'muted', style: { fontSize: '12px', minHeight: '16px', whiteSpace: 'pre-line' } });
  const latest = h('input', { type: 'checkbox', checked: lsGet(LS_LATEST, true), onchange: () => { lsSet(LS_LATEST, latest.checked); fill(); } });
  const resumeBtn = h('button', { class: 'btn small primary', hidden: true, onclick: async () => { if (root && await ensureRead(root, true)) { resumeBtn.hidden = true; load(); } } }, '🔓 Wznów dostęp');
  const showMiss = h('input', { type: 'checkbox', checked: lsGet(LS_MISS, false), onchange: () => { lsSet(LS_MISS, showMiss.checked); fill(); } });
  const baseBtn = h('button', { class: 'btn', title: canRefresh ? `Baza KT: katalog baz, otwarcie / pobranie pliku „${BASE}” i odświeżenie (przeszukanie folderów „06. KT” zleceń)` : `Baza KT: katalog baz i otwarcie / pobranie pliku „${BASE}”`, onclick: () => openBaseWin() }, canRefresh ? '🔄 Odśwież bazę…' : '🗄 Baza…');
  const table = sheetTable({ storageKey: 'kt', defaultVisible: 11, sections: TSECTIONS, userKey,
    onRow: (r) => { if (!r.missing) details(r); },
    rowStyle: (r) => (r.missing ? { background: '#fff4f2', color: '#b3261e', fontStyle: 'italic' } : null),
    cellStyle: (r, c) => ({ verticalAlign: 'top', whiteSpace: 'pre-wrap', ...(c.wide ? { minWidth: '220px', maxWidth: '420px' } : { maxWidth: '260px' }), ...(c.key === 'order' ? { fontWeight: 700 } : null) }),
    onDraw: (list) => { shown = list; },
    toolbar: [
      h('label', { title: 'W każdym zleceniu tylko karta o najwyższym numerze rewizji (rev.) w nazwie pliku' }, latest, ' tylko najnowsza rev.'),
      h('label', { title: 'Pokaż też katalogi zleceń, w których nie znaleziono karty KT (brak folderu „06. KT” albo pusty folder)' }, showMiss, ' pokaż katalogi bez KT'),
      canExport ? h('button', { class: 'btn', title: 'Widoczne wiersze (po filtrach) do pliku Excel', onclick: exportRows }, '⬇ Excel') : null] });
  const box = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', height: '100%', minHeight: 0 } },
    h('div', { class: 'row', style: { gap: '6px', alignItems: 'center', flexWrap: 'wrap' } }, baseBtn, resumeBtn, status), table.el);
  host.append(box);
  const cleanup = () => { alive = false; table.destroy(); };
  /** Dane do tabeli: karty (opcjonalnie tylko najnowsza rev.) i zlecenia bez KT. */
  function fill() {
    const list = (latest.checked ? latestOnly(rows) : rows).slice().sort((a, b) => komisCmp(a.order, b.order) || String(a.file || '').localeCompare(String(b.file || ''), 'pl', { numeric: true }));
    table.setData(TCOLS, showMiss.checked ? [...list, ...missRows] : list, (r, c) => String(c.get(r) ?? ''));
  }
  fill();
  if (!canPickDir()) { status.textContent = NO_FS + `\nMożesz otworzyć plik bazy „${BASE}” zapisany w programie PC („${baseBtn.textContent}”).`; return cleanup; }

  async function chooseBazy() {
    try { const d = await pickBazy(); if (!d) return null; root = d; rows = []; missRows = []; base = null; fill(); await load(true); return d; }
    catch (e) { status.textContent = 'Nie udało się otworzyć katalogu: ' + (e.message || e); return null; }
  }
  /** Wpisy z bazy do tabeli. */
  function applyBase(b, from) {
    base = b; rows = b.items; missRows = b.miss; fill();
    status.textContent = `${baseInfo(b)}${from ? ' (' + from + ')' : root ? ' w ' + root.name : ''}: ${rows.length} ${rows.length === 1 ? 'karta' : 'kart'} w ${b.orders} zleceniach` + (missRows.length ? ` · bez karty KT: ${missRows.length}` : '');
  }
  /** Plik bazy z katalogu baz (wyszukiwarka nie przeszukuje folderów – to robi okno „Odśwież bazę”). */
  async function load(gesture = false) {
    if (!root) { status.textContent = `Wskaż katalog baz ${BAZY_PATH}: „${baseBtn.textContent}” › „📁 Katalog baz…”.`; fill(); return; }
    const warn = isBazyDir(root) ? '' : `\n⚠ Wskazany katalog baz „${root.name}” to nie ${BAZY_NAME} – pliki baz są w ${BAZY_PATH}.`;
    if (!(await ensureRead(root, gesture))) { resumeBtn.hidden = false; status.textContent = `Kliknij „Wznów dostęp”, aby przeglądarka znów pozwoliła czytać katalog ${root.name}.`; return; }
    resumeBtn.hidden = true;
    let b = null;
    try { b = await readBase(root, TYPE); } catch (e) { if (alive) { status.textContent = `Plik bazy „${BASE}” w katalogu ${root.name} jest nieczytelny: ${e.message || e}`; fill(); } return; }
    if (!alive) return;
    if (b) { applyBase(b); status.textContent += warn; return; }
    rows = []; missRows = []; base = null; fill();
    status.textContent = `W katalogu ${root.name} nie ma pliku bazy „${BASE}” – ` + (canRefresh ? 'utwórz go: „🔄 Odśwież bazę…”.' : 'utworzy go osoba z uprawnieniem „Odśwież bazę”.') + warn;
  }
  async function openFile() {
    try { const b = await openBaseFile(TYPE); if (b) applyBase(b, 'z pliku'); }
    catch (e) { toast('Nie wczytano bazy: ' + (e.message || e), true); }
  }
  function openBaseWin() {
    refreshDialog({ title: (canRefresh ? '🔄 Odśwież bazę KT' : '🗄 Baza KT'), type: TYPE, canRefresh, canExport, ordersKey: KEY, komPrefix: 'zks.kt.kom:',
      getBazy: () => root, chooseBazy, openFile, getBase: () => base,
      // Układ: [katalog z latami >] ROK > ZLECENIE > „06. KT” > pliki; wybrany katalog może też być jednym zleceniem albo samym „06. KT”.
      getOrders: async (dir, say) => (isKtDir(dir.name) ? Object.assign([{ name: '', h: dir, path: dir.name, kt: dir }], { single: true }) : listOrders(dir, isKtDir, say)),
      scan: (dir, list, ctx) => scanKt(dir, list, ctx),
      onDone: (b) => { if (alive) applyBase(b, 'odświeżona'); } });
  }

  function details(r) {
    const sec = (t, f) => h('div', { style: { margin: '8px 0' } }, h('div', { style: { fontWeight: 700 } }, t),
      h('div', { style: { whiteSpace: 'pre-wrap', margin: '2px 0 2px 8px' } }, f.text || '—'),
      h('div', { class: 'muted', style: { fontSize: '12px', marginLeft: '8px', whiteSpace: 'pre-line' } }, fieldTitle(f)));
    const dm = modal(`KT – ${r.order}`, h('div', { style: { userSelect: 'text' } },
      h('div', {}, h('b', {}, 'Zlecenie: '), r.order, r.orderSheet && r.orderSheet !== r.order ? ` (na karcie: ${r.orderSheet})` : ''),
      h('div', {}, h('b', {}, 'Nr karty: '), r.ktNo || '—'),
      h('div', {}, h('b', {}, 'Zamawiający: '), r.client || '—'),
      h('div', { style: { margin: '6px 0' } }, h('b', {}, 'Opracowano przez:'), ...PEOPLE.map(([k, t]) => { const p = r[k] || {}; return h('div', { style: { marginLeft: '8px' } }, t + ': ', p.name || '—', p.date ? ' · ' + p.date : ''); })),
      r.rev ? h('div', {}, h('b', {}, 'Rewizja: '), r.rev) : null,
      sec('5. PALENIE I PRZYGOTOWANIE DETALI › Obróbka mechaniczna', r.cut),
      sec('12. OBRÓBKA MECHANICZNA KOŃCOWA › Zakres obróbki', r.scope),
      sec('12. OBRÓBKA MECHANICZNA KOŃCOWA › Operacje przed i po obróbce', r.ops),
      h('div', { class: 'muted', style: { fontSize: '12px' } }, '📄 ', r.path, r.mod ? ' · ' + new Date(r.mod).toLocaleString('pl-PL') : ''),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => dm.close() }, 'Zamknij'))), { wide: true });
  }
  function exportRows() {
    const list = shown; if (!list.length) { toast('Brak wierszy do zapisania.', true); return; }
    const head = ['Zlecenie', 'Nr karty (KT)', 'Zamawiający', 'Technolog / Spawalnik', 'Konstruktor', 'Zatwierdził',
      '5. Palenie i przyg. detali – Obróbka mechaniczna', 'Dokument (5)', 'Status (5)',
      '12. Obr. mech. końcowa – Zakres obróbki', 'Dokument (12 zakres)', 'Status (12 zakres)', '12. Obr. mech. końcowa – Operacje przed i po obróbce', 'Dokument (12 operacje)', 'Status (12 operacje)', 'Rev.', 'Plik / uwagi'];
    const p = (r, k) => { const x = r[k] || {}; return [x.name, x.date].filter(Boolean).join(' · '); }, f = (r, k) => r[k] || {};
    exportXlsx(`KT_${new Date().toISOString().slice(0, 10)}.xlsx`, 'KT', head, list.map((r) => (r.missing ? [r.order, '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', 'BRAK KT: ' + r.missing + ' – ' + r.path]
      : [r.order, r.ktNo || '', r.client, p(r, 'tech'), p(r, 'designer'), p(r, 'approved'), f(r, 'cut').text, f(r, 'cut').doc, f(r, 'cut').status, f(r, 'scope').text, f(r, 'scope').doc, f(r, 'scope').status, f(r, 'ops').text, f(r, 'ops').doc, f(r, 'ops').status, r.rev, r.path])));
  }

  (async () => { root = await savedBazy(); if (alive) load(); })();
  return cleanup;
}
