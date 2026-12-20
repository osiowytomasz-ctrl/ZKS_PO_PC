// Narzędziownia → Produkty: baza produktów z karty PSWT arkusza. Dane czytane z arkusza raz i zapisane w bazie Firebase (snap_meta / snap_rows, klucz „pswt”),
// potem odświeżane na życzenie przyciskiem „Odśwież z arkusza PSWT” (zapis w bazie: MASTER / GOD). Wszystkie kolumny karty, nagłówki z wiersza 1.
import { h, clear, api, toast, confirmBox, modal } from '../ui.js';
import { getSnapshot, putSnapshot } from '../snapStore.js';
import { grafikAccess, grafikLevelOf } from '../logic/grafikAccess.js';
import { toolroomAccess, toolroomLevelOf } from '../logic/toolroomAccess.js';
import { colName } from '../logic/planGrid.js';
import { sheetTable } from './sheetTable.js';
import { getMode, MODES } from '../migrationStore.js';
import { invalidateCatalog } from '../catalog.js';
import { importPlKonturDb } from '../plStore.js';
import { openMigrationDialog } from './migrationDialog.js';
import { moduleLevelOf } from '../logic/moduleLevels.js';
import { loadPswtDb, importPswtDb, importZakupyArDb, updatePswtCellDb, compareAllDb, addPswtDb, loadPswtLists, savePswtLists, saveEntryFieldsDb } from '../pswtStore.js';
import { millingInserts, packOf, isRetired, orderQty } from '../logic/pswtOrder.js';
import { changedNumbers } from '../logic/regDelta.js';
import { tableRows, colLetter, DATA_COLS, nextLp, groupLp, groupLpSummary, kindHints, kindOptions, KIND_PARAM_COLS, rankedValues, codeHint, LIST_COLS, listOptions, editList } from '../logic/pswtDb.js';
import { CUT_LETTERS, ACC_LETTERS } from '../logic/pswtLayout.js';
import { toLogicalValues, displayOrder, physIndex, COLUMN_SECTIONS, EXTRA_HEADERS } from '../logic/pswtLayout.js';
import { COMPUTED } from '../logic/pswtEngine.js';
import { fine } from '../logic/accessOverlay.js';

const when = (m) => new Date(m.updatedAt).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function mountProducts(el, ctx) {
  const canStore = toolroomAccess(toolroomLevelOf(ctx.user)).storeProducts;
  let current = null;   // { data, meta, view: { headers, rows }, layout } – data: dane w układzie fizycznym karty (do migawki w bazie), view: te same dane w układzie logicznym (tabela); edycja zmienia oba
  let saveTimer = null;
  let mode = 'sheet', dbState = null, ctxDirty = false;   // tryb przejścia (sheet | dual | db); dbState = { entries, ctx, numbers, headers } – dane z bazy (tryby dual i db)
  const userName = () => (ctx.user && (ctx.user.name || ctx.user.email)) || '';
  /** Zapis zmiany komórki w arkuszu (karta PSWT; kolumny z formułami serwer odrzuca) i – po chwili – w migawce bazy Firebase. */
  async function editCell(row, col, text, old) {
    const rows = current && current.view ? current.view.rows : [];
    const i = rows.indexOf(row);
    if (i < 0) throw new Error('Nie znaleziono wiersza – odśwież dane z arkusza.');
    if (mode !== 'sheet') return editCellDb(row, i, col, text, old);
    const p = physIndex(col.idx, current.layout);   // kolumna tabeli (układ logiczny) → kolumna karty (stary / nowy układ)
    if (p < 0) throw new Error('Tej kolumny nie ma jeszcze w arkuszu (stary układ karty) – zmiana możliwa po przejściu na tryb z bazą.');
    const sheetRow = ((current.data && current.data.firstRow) || 2) + i;   // migawki z wcześniejszych wersji (bez firstRow) zaczynały się od wiersza 2
    const res = await api('updateBaseCells', ['PSWT', [{ row: sheetRow, col: p + 1, value: text, expect: old }]]);
    const r0 = res && res.results && res.results[0];
    if (!r0 || !r0.ok) throw new Error((r0 && r0.error) || 'Serwer nie zapisał zmiany.');
    row[col.idx] = text; if (current.data.rows[i]) current.data.rows[i][p] = text;
    toast(`Zapisano w arkuszu: ${colName(p)}${sheetRow}`);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try { current.meta = await putSnapshot('pswt', current.data, { user: (ctx.user && (ctx.user.name || ctx.user.email)) || '', info: `produktów: ${current.data.rows.length}, kolumn: ${current.data.headers.length}` }); }
      catch (e) { toast('Zmiana jest w arkuszu, ale nie w bazie Firebase: ' + (e.message || e), true); }
    }, 2500);
  }
  /** Edycja w trybach z bazą: kolumny liczone (ƒ) są chronione; tryb równoległy najpierw zapisuje w arkuszu (jak dotąd), potem w bazie; zmiany przeliczają stany. */
  async function editCellDb(row, i, col, text, old) {
    const n = dbState.numbers[i];
    if (col.idx === PK || col.idx === WYC) {   // pola tylko w bazie: sztuk w opakowaniu, wycofany
      const key = col.idx === PK ? 'pk' : 'wyc', t = String(text ?? '').trim();
      if (key === 'pk' && t && !(Number(t.replace(',', '.')) >= 1)) throw new Error('Sztuk w opakowaniu: liczba ≥ 1 (puste – domyślnie: płytka frezarska 10, reszta 1).');
      const saved = await saveEntryFieldsDb(n, { [key]: t });
      const e = dbState.entries.find((x) => x.n === n); if (e) { if (saved && saved[key]) e[key] = saved[key]; else delete e[key]; }
      toast(key === 'pk' ? `Zapisano opakowanie: ${t || 'domyślne'}` : t ? 'Oznaczono: nie kupujemy (ostatnie sztuki)' : 'Zdjęto oznaczenie „nie kupujemy”');
      row[col.idx] = text; showDb(); return true;
    }
    const letter = colLetter(col.idx);
    if (COMPUTED.includes(letter)) throw new Error(`Kolumna ${letter} (ƒ) jest liczona przez program – nie edytuje się jej ręcznie.`);
    if (mode === 'dual') {
      const res = await api('updateBaseCells', ['PSWT', [{ row: n, lcol: col.idx, value: text, expect: old }]]);   // serwer sam przelicza kolumnę logiczną na układ karty (stary / nowy)
      const r0 = res && res.results && res.results[0];
      if (!r0 || !r0.ok) throw new Error((r0 && r0.error) || 'Serwer nie zapisał zmiany w arkuszu.');
    }
    await updatePswtCellDb(n, letter, text);
    const e = dbState.entries.find((x) => x.n === n);
    if (e) { const v = { ...(e.v || {}) }; if (String(text).trim() === '') delete v[letter]; else v[letter] = text; e.v = v; if (letter === 'AJ') delete e.aj; }
    toast(`Zapisano ${mode === 'dual' ? 'w arkuszu i w bazie' : 'w bazie'}: ${letter}${n}`);
    row[col.idx] = text; showDb();   // przeliczone stany po zmianie
    return true;
  }
  /** Czy komórkę wolno zmieniać: w trybie arkusza – kolumna istnieje w karcie, w trybach z bazą – kolumna nie jest liczona przez program (ƒ). */
  const canEditCell = (row, col) => (col.key === 'zm' || col.key === 'zam' ? false : col.key === 'pk' || col.key === 'wyc' ? mode !== 'sheet' : mode === 'sheet' ? !!current && physIndex(col.idx, current.layout) >= 0 : !COMPUTED.includes(colLetter(col.idx)));
  // Oznaczenia przy sprawdzaniu stanu (Twoje – zapamiętane na tym komputerze, nie trafiają do bazy): g – sprawdzone (zielone), r – stan się nie zgadza (czerwone), y – do wyjaśnienia (żółte)
  const CHK_KEY = 'zks.prod.checked.' + ((ctx.user && (ctx.user.email || ctx.user.name)) || '');
  const MARK = { g: { bg: '#c8e6c9', label: 'sprawdzone' }, r: { bg: '#ff8a80', label: 'stan się nie zgadza' }, y: { bg: '#fff176', label: 'do wyjaśnienia' } };
  let marks = new Map();
  try { const x = JSON.parse(localStorage.getItem(CHK_KEY) || '[]'); marks = new Map(Array.isArray(x) ? x.map((id) => [id, 'g']) : Object.entries(x || {})); } catch { /* brak pamięci */ }   // dawny zapis: lista sprawdzonych
  const chkId = (row, col) => `${String(row[1] ?? '').trim()}|${col.key}`;
  const rowKey = (row) => String(row[1] ?? '').trim();
  let rowMarks = new Map();   // kod produktu → zbiór kolorów oznaczeń w wierszu
  const reindex = () => { rowMarks = new Map(); for (const [id, c] of marks) { const k = id.slice(0, id.lastIndexOf('|')); if (!rowMarks.has(k)) rowMarks.set(k, new Set()); rowMarks.get(k).add(c); } };
  reindex();
  const saveChk = () => { reindex(); try { localStorage.setItem(CHK_KEY, JSON.stringify(Object.fromEntries(marks))); } catch { /* brak pamięci */ } if (markFilter.value) table.setRowFilter(rowFilterFn()); };
  // wycofane (nie kupujemy) – przekreślone i szare
  const retiredStyle = (row) => (String(row[WYC] ?? '').trim() ? { textDecoration: 'line-through', color: '#8a8a8a' } : null);
  const table = sheetTable({ storageKey: 'products', rowStyle: retiredStyle, cellStyle: (row, col) => { const m = marks.get(chkId(row, col)); return m ? { background: MARK[m].bg, color: '#1b1b1b' } : col.key === 'zm' && changedN.has(rowN.get(row)) ? { background: '#fff59d', color: '#1b1b1b', fontWeight: '700' } : col.key === 'zam' && /op\.|szt\./.test(String(row[ZAM] ?? '')) ? { color: '#b00000', fontWeight: '700' } : null; }, defaultVisible: 14, onEdit: canStore ? editCell : null, editable: canEditCell, readOnlyNote: 'Ta kolumna jest liczona przez program (ƒ) albo nie ma jej jeszcze w arkuszu – tylko odczyt.', userKey: (ctx.user && (ctx.user.email || ctx.user.name)) || '',
    sections: COLUMN_SECTIONS.map((sec) => ({ id: sec.id, label: sec.label, test: (c) => sec.test(c.idx), sub: (sec.sub || []).map((x) => ({ id: x.id, label: x.label, test: (c) => x.test(c.idx) })) })) });   // przyciski sekcji kolumn: A:C, D:N, O:U, płytki i części (osobno płytki / części), AH:AU   // edycja komórek: MASTER i GOD w Narzędziowni
  const status = h('span', { class: 'muted' });
  const selCells = () => (table.grid ? table.grid.selection() : []);
  const markAs = (c0, label) => () => { const c = selCells(); if (!c.length) { toast('Zaznacz komórki do oznaczenia'); return; } c.forEach((x) => marks.set(chkId(x.row, x.col), c0)); saveChk(); table.grid.repaint(); toast(`Oznaczono (${label}): ${c.length}`); };
  const mBtn = (c0, text, title) => h('button', { class: 'btn small', style: { background: MARK[c0].bg, color: '#1b1b1b', borderColor: 'rgba(0,0,0,.35)' }, title, onclick: markAs(c0, MARK[c0].label) }, text);
  const markBtn = mBtn('g', '✓ Sprawdzone', 'Oznacz zaznaczone komórki jako sprawdzone (zielone tło) – stan się zgadza');
  const redBtn = mBtn('r', '✗ Nie zgadza się', 'Oznacz na czerwono: stan się nie zgadza – brak do uzupełnienia');
  const yelBtn = mBtn('y', '? Do wyjaśnienia', 'Oznacz na żółto: do wyjaśnienia');
  const unmarkBtn = h('button', { class: 'btn small', title: 'Zdejmuje oznaczenia z zaznaczonych komórek (np. całej kolumny po sprawdzeniu stanu)', onclick: () => { const c = selCells(); if (!c.length) { toast('Zaznacz komórki, z których zdjąć oznaczenie'); return; } c.forEach((x) => marks.delete(chkId(x.row, x.col))); saveChk(); table.grid.repaint(); } }, '☐ Odznacz');
  const unmarkAllBtn = h('button', { class: 'btn small', title: 'Usuwa wszystkie oznaczenia (zielone, czerwone, żółte)', onclick: async () => { if (!marks.size) return; if (!(await confirmBox('Usunąć oznaczenia?', `Usunąć wszystkie oznaczenia (${marks.size})?`, 'Usuń'))) return; marks = new Map(); saveChk(); table.grid.repaint(); } }, 'Wyczyść oznaczenia');
  // filtr wierszy wg oznaczeń: nieoznaczone (zostaje to, czego jeszcze nie sprawdzono), czerwone (braki), żółte (do wyjaśnienia), zielone
  const markFilter = h('select', { title: 'Pokaż wiersze wg oznaczeń', onchange: () => { try { localStorage.setItem('zks.prod.markFilter', markFilter.value); } catch { /* bez pamięci */ } table.setRowFilter(rowFilterFn()); } },
    h('option', { value: '' }, 'Wszystkie wiersze'), h('option', { value: 'none' }, 'Tylko nieoznaczone'), h('option', { value: 'r' }, '🟥 Czerwone – nie zgadza się'), h('option', { value: 'y' }, '🟨 Żółte – do wyjaśnienia'), h('option', { value: 'g' }, '🟩 Zielone – sprawdzone'), h('option', { value: 'wyc' }, 'Nie kupujemy (wycofane)'), h('option', { value: 'zam' }, 'Do zamówienia'));
  try { markFilter.value = localStorage.getItem('zks.prod.markFilter') || ''; } catch { /* bez pamięci */ }
  const rowFilterFn = () => { const f = markFilter.value; if (!f) return null;
    if (f === 'none') return (r) => !rowMarks.has(rowKey(r));
    if (f === 'wyc') return (r) => !!String(r[WYC] ?? '').trim();
    if (f === 'zam') return (r) => /op\.|szt\./.test(String(r[ZAM] ?? ''));
    return (r) => { const m = rowMarks.get(rowKey(r)); return !!m && m.has(f); }; };
  if (!fine('narzedziownia.pswtMarks', toolroomLevelOf(ctx.user), true)) for (const b of [markBtn, redBtn, yelBtn, unmarkBtn, unmarkAllBtn, markFilter]) b.style.display = 'none';
  const undoBtn = h('button', { class: 'btn small', title: 'Cofnij ostatnią zmianę komórek (Ctrl+Z)', onclick: () => table.grid && table.grid.undo() }, '↶ Cofnij');
  const redoBtn = h('button', { class: 'btn small', title: 'Ponów cofniętą zmianę (Ctrl+Y)', onclick: () => table.grid && table.grid.redo() }, '↷ Ponów');
  const refreshBtn = h('button', { class: 'btn', title: 'Połącz z kartą PSWT w arkuszu i pobierz aktualne dane' + (canStore ? ' (zapis w bazie Firebase)' : ' (zapis w bazie – MASTER / GOD)'), onclick: () => refresh() }, 'Odśwież z arkusza PSWT');
  // odczyt karty PSWT z arkusza – tylko administrator programu (pełny odczyt arkusza); pozostali: „Odśwież z bazy” (tylko zmiany)
  const OWNER = 'osiowy.tomasz@gmail.com', isOwner = String((ctx.user && ctx.user.email) || '').trim().toLowerCase() === OWNER;
  if (!isOwner || !fine('narzedziownia.pswtRefresh', toolroomLevelOf(ctx.user), true)) refreshBtn.style.display = 'none';
  const dbBtn = h('button', { class: 'btn', title: 'Pobiera z bazy produkty zmienione albo dodane od ostatniego odczytu (kolumna kontrolna „Zmiana”) i przelicza stany z aktualnych rejestrów zużycia, zakupów i lokalizacji', onclick: () => refreshDb() }, '⟳ Odśwież z bazy');
  let loading = false;

  // kolumna kontrolna „Zmiana”: czas ostatniej zmiany produktu (t, zapisywany przy każdej zmianie / dodaniu); po „Odśwież z bazy” zmienione na żółto
  const ZM = 300, PK = 301, WYC = 302, ZAM = 303, rowN = new WeakMap();   // kolumny programu: zmiana, sztuk w opakowaniu, nie kupujemy, zamów
  let changedN = new Set();
  const fmtT = (ms) => { if (!ms) return ''; const d = new Date(ms), p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  function showDb() {
    const t = tableRows(dbState.entries, dbState.ctx);
    dbState.numbers = t.numbers;
    const byN = new Map(dbState.entries.map((e) => [e.n, e]));
    const mill = millingInserts(dbState.entries);
    t.rows.forEach((r, i) => {
      const e = byN.get(t.numbers[i]), c = t.computed.get(t.numbers[i]) || {}; r[ZM] = fmtT(e && e.t); rowN.set(r, t.numbers[i]);
      const pk = packOf(e, mill); r[PK] = e && e.pk ? String(e.pk) : pk.pack > 1 ? `(${pk.pack})` : ''; r[WYC] = e && e.wyc ? String(e.wyc) : '';
      r[ZAM] = orderQty((e.v || {}).AN, typeof c.AQ === 'number' ? c.AQ : 0, pk.pack, isRetired(e)).text;
    });
    show({ sheet: 'PSWT', headers: dbState.headers, rows: t.rows }, null, `Baza Firebase (${MODES[mode]}) · produktów: ${t.rows.length} · kolumny ƒ liczy program z rejestrów zużycia i zakupów`, true);
  }
  async function loadDb() {
    status.textContent = 'Wczytywanie produktów z bazy…';
    try {
      ctxDirty = false; dbState = await loadPswtDb();
      changedN = new Set();
      if (!dbState.entries.length) { status.textContent = 'Baza PSWT jest pusta – GOD: „⇄ Migracja” → Importuj z arkusza.'; return; }
      showDb();
    } catch (e) { status.textContent = 'Błąd: ' + (e.code === 'permission-denied' ? 'brak uprawnień (opublikuj reguły Firestore: reg_pswt, reg_zakupy_ar)' : e.message || e); }
  }
  /** Pokazuje dane: [logical] = true – dane z bazy (układ logiczny), inaczej z karty arkusza (układ fizyczny – stary albo nowy – przeliczany na logiczny). */
  function show(data, meta, text = '', logical = false) {
    let view, layout;
    if (logical) { view = { headers: data.headers || [], rows: data.rows || [] }; layout = (dbState && dbState.meta && dbState.meta.layout) || 'old'; }
    else { const t = toLogicalValues([data.headers || [], ...(data.rows || [])]); view = { headers: t.values[0] || [], rows: t.values.slice(1) }; layout = t.layout; }
    current = { data, meta, view, layout };
    const headers = view.headers, BLANK = { 0: 'Nr', 1: 'Kod produktu' };   // kolumny A i B karty PSWT nie mają nagłówka
    const clean = (t) => String(t || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();   // nagłówki z zawijaniem wierszy
    let last = 46; for (let i = 99; i > 46; i--) if (clean(headers[i])) { last = i; break; }
    const showExtras = logical || layout === 'new';   // dodatkowe miejsca (płytki 8–10, części 6–10) są w arkuszu dopiero w nowym układzie karty; w bazie zawsze
    const order = displayOrder(last).filter((i) => i < 100 || showExtras);
    const cols = order.map((i) => {
      const p = physIndex(i, layout), letter = p >= 0 ? colName(p) : '+';
      return { key: String(i), idx: i, title: `${letter}${i < 100 && COMPUTED.includes(colName(i)) ? ' ƒ' : ''} · ${clean(headers[i]) || BLANK[i] || EXTRA_HEADERS[i] || 'kolumna ' + letter}` };
    });
    if (logical) cols.push({ key: 'zam', idx: ZAM, title: 'Zamów · do minimum (płytki frezarskie w pełnych opakowaniach, reszta na sztuki)' }, { key: 'pk', idx: PK, title: 'Opak. · sztuk w opakowaniu (puste: płytka frezarska 10, reszta 1)' }, { key: 'wyc', idx: WYC, title: 'Nie kupujemy · wpisz np. x – ostatnie sztuki (wiersz przekreślony)' },
      { key: 'zm', idx: ZM, title: 'Zmiana · kontrola (ostatnia zmiana produktu)' });
    table.setData(cols, view.rows, (r, c) => String(r[c.idx] ?? '').replace(/\r\n?/g, '\n'), { defaultVisible: cols.length });   // wszystkie kolumny karty widoczne od razu
    status.textContent = text ? text : meta ? `Baza Firebase: ${when(meta)}${meta.updatedBy ? ', ' + meta.updatedBy : ''} · ${meta.info || ''}` : `Dane z arkusza (tylko na tym komputerze) · produktów: ${view.rows.length}, kolumn: ${headers.length} (układ karty: ${layout === 'new' ? 'nowy, 10 + 10 miejsc' : 'dotychczasowy'})`;
  }
  async function loadStored() {
    try { const snap = await getSnapshot('pswt'); if (snap && snap.data && (snap.data.firstRow || 2) === 2) { show(snap.data, snap.meta); return true; } }   // migawka z błędnym układem (firstRow 3 – wersje 1.131.1–1.135.1) jest pomijana: dane zostaną pobrane od nowa
     catch (e) { status.textContent = 'Baza Firebase: ' + (e.code === 'permission-denied' ? 'brak dostępu (opublikuj reguły z snap_meta / snap_rows)' : e.message); }
    return false;
  }
  /** Odśwież z bazy: paczki produktów zmienione od ostatniego odczytu (kolumna kontrolna `at` / `t`) i od nowa rejestry zużycia, zakupów i lokalizacji – z nich liczony jest stan (AQ, AR). */
  async function refreshDb() {
    if (loading || !dbState) return loadDb();
    loading = true; dbBtn.disabled = true; ctxDirty = false; status.textContent = 'Sprawdzanie zmian w bazie…';
    try {
      const before = dbState.entries; let info = { chunks: 0, full: false };
      dbState = await loadPswtDb({ info: (x) => { info = x; } });
      changedN = changedNumbers(before, dbState.entries);
      showDb();
      status.textContent = `Odświeżono z bazy: ${changedN.size ? 'zmienione / dodane produkty: ' + changedN.size + ' (żółta kolumna „Zmiana”)' : 'bez zmian'} · przeczytane paczki: ${info.chunks}${info.full ? ' (całość)' : ''}`;
    } catch (e) { status.textContent = 'Błąd: ' + (e.code === 'permission-denied' ? 'brak uprawnień (reguły Firestore: reg_pswt)' : e.message || e); }
    loading = false; dbBtn.disabled = false;
  }
  async function refresh() {
    if (loading) return;
    if (mode !== 'sheet') { loading = true; refreshBtn.disabled = true; await loadDb(); loading = false; refreshBtn.disabled = false; return; } loading = true; refreshBtn.disabled = true; status.textContent = 'Czytanie karty PSWT… (to może potrwać)';
    try {
      const d = await api('baseSheet', ['PSWT'], { timeoutMs: 300000 }), v = d.values || [];
      const data = { sheet: d.sheet, headers: (v[0] || []).map(String), rows: v.slice(1), firstRow: 2 };   // wiersz 1 = nagłówki, produkty od wiersza 2
      if (canStore) {
        const meta = await putSnapshot('pswt', data, { user: (ctx.user && (ctx.user.name || ctx.user.email)) || '', info: `produktów: ${data.rows.length}, kolumn: ${data.headers.length}` });
        show(data, meta); toast('Produkty zapisane w bazie Firebase');
      } else show(data, null);
    } catch (e) { status.textContent = 'Błąd: ' + (/Nieznana funkcja|UNKNOWN_FN/i.test(e.message || '') ? 'w Apps Script brak funkcji baseSheet – dodaj Baza.gs i wpis w Api.gs, wdróż nową wersję.' : e.message); }
    loading = false; refreshBtn.disabled = false;
  }
  const modeTag = h('span', { class: 'muted', style: { fontSize: '12px' } });
  const god = toolroomAccess(toolroomLevelOf(ctx.user)).migrateProducts;
  const migBtn = h('button', { class: 'btn small', style: { display: god ? '' : 'none' }, title: 'Przejście PSWT (stany, zużycie, status liczone przez program) z arkusza do bazy: tryb, import, porównanie (tylko GOD)', onclick: () => migration() }, '⇄ Migracja');
  function migration() {
    openMigrationDialog({ title: 'Migracja PSWT (silnik stanów): arkusz → baza', domain: 'pswt', exportKey: 'PSWT', user: userName(),
      dbWarning: 'Zmiany i nowe produkty zapiszą się tylko w bazie. Katalog narzędzi (ToolTrack, ToolBuilder, Assem.Tool, BN, Części) nadal czyta arkusz – zobaczy zmiany dopiero po „Eksportuj do arkusza”.',
      intro: 'Najpierw muszą być zaimportowane do bazy ZN, ZP, ZwG i Zakupy (stany liczą się z nich). Kolejność: 1) Importuj (PSWT + archiwum Zakupy_ar), 2) Porównaj (kolumny ƒ policzone przez program mają być takie same jak w arkuszu), 3) tryb „Równolegle”: Produkty czytają z bazy, a zmiany idą do arkusza i bazy. Po przeniesieniu pozycji do archiwum zakupów zrób ponowny import.',
      importFn: async () => {
        const d = await api('baseSheet', ['PSWT'], { timeoutMs: 300000 });
        if (!(await confirmBox('Import PSWT do bazy', `Zastąpić produkty w bazie kartą PSWT z arkusza (${Math.max(0, (d.values || []).length - 1)} wierszy) oraz archiwum zakupów? Zmiany wpisane w bazie po ostatnim imporcie przepadną.`, 'Importuj'))) return 'Anulowano.';
        const imp = await importPswtDb(d, userName()), n = imp.count, ovr = Object.entries(imp.overrides).map(([l, c]) => `${l}: ${c}`).join(', ');
        const ar = await api('baseSheet', ['ZAKUPY_AR'], { timeoutMs: 300000 }), na = await importZakupyArDb(ar.values || [], userName());
        let npl = 0; try { npl = await importPlKonturDb((await api('baseSheet', ['PL_KONTUR'], { timeoutMs: 300000 })).values || [], userName()); } catch { /* bez karty PL_kontur – bez konturów płytek */ }
        invalidateCatalog();
        if (mode !== 'sheet') await loadDb();
        return `Zaimportowano produktów: ${n}, pozycji archiwum zakupów: ${na}, płytek z PL_kontur: ${npl}.` + (ovr ? ` Stałe wpisane w arkuszu zamiast formuł (kolumna: wierszy): ${ovr}.` : '') + (imp.carried ? ` Zachowano dane tylko z bazy (typ narzędzia, dodatkowe miejsca części): ${imp.carried}.` : '');
      },
      compareFn: () => compareAllDb(),   // kolumny liczone PSWT + katalog (karta ND_CACHE)
      onMode: async (v) => { mode = v; paintMode(); if (v === 'sheet') { dbState = null; await loadStored(); } else await loadDb(); } });
  }
  /** Nowy produkt (tryby z bazą): formularz ze wszystkimi kolumnami wpisywanymi karty PSWT (A–AU bez liczonych ƒ); w trybie równoległym najpierw wiersz w arkuszu, potem baza. */
  function addProduct() {
    if (!dbState) return;
    const inputs = {}, note = h('div', { class: 'muted', style: { minHeight: '18px', fontSize: '12px' } });
    let autoLp = '';   // numer (A) wpisany przez program – przy zajęciu w międzyczasie przesuwa się na następny wolny
    // listy wyboru (mocowania, firma, typ – podpowiedzi; grupa i rodzaj – listy rozwijane): wartości z produktów + dopisane, edycja wspólna (pswt_deliv/lists)
    let saved = { lists: {}, hidden: {} };
    const fillLists = () => { fillD(); fillE(); ranked(); };
    const clean = (t) => String(t || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    const later = new Set([...CUT_LETTERS, ...ACC_LETTERS]);   // ply / osp – uzupełnia Narzędziownia w ToolBuilderze
    const layout = (current && current.layout) || 'old', cols = {};   // litera → { i, shown, title }
    for (const i of DATA_COLS.slice().sort((x, y) => displayOrder(46).indexOf(x) - displayOrder(46).indexOf(y))) {
      const l = colLetter(i); if (COMPUTED.includes(l) || later.has(l)) continue;
      const p = physIndex(i, layout), shown = p >= 0 ? colName(p) : (i < 100 ? l : '+');
      const title = clean((dbState.headers || [])[i]) || EXTRA_HEADERS[i] || (i === 0 ? 'Nr' : i === 1 ? 'Kod produktu' : 'kolumna ' + shown);
      if (/lokaliz|^ply\s*\d|^osp\s*\d/i.test(title)) continue;   // lokalizacja – po ustaleniu
      cols[l] = { i, shown, title };
    }
    const REQ = new Set(['D', 'E', 'B', 'A']);
    const lab = (l, name, extra) => h('div', { class: 'muted', style: { fontSize: '11px' } }, `${cols[l] ? cols[l].shown : l} · ${name || cols[l].title}`, REQ.has(l) ? h('b', { style: { color: '#c62828' } }, ' *') : null, extra || null);
    /** Pole tekstowe; kolumny z listą (M, N, P, T) – lista rozwijana jak grupa i rodzaj. */
    function field(l, name) {
      if (!cols[l]) return null;
      if (LIST_COLS.includes(l)) { const box = select(l, name, () => { touched.add(l); onAny(); }); box.dataset.col = l; return box; }
      const inp = h('input', { type: 'text', style: { width: '100%' }, autocomplete: 'off' }); inputs[l] = inp;
      inp.addEventListener('input', onAny);
      const box = h('div', { style: { display: 'block' } }, lab(l, name), inp); box.dataset.col = l;
      return box;
    }
    /** Lista rozwijana z pozycją „＋ nowa wartość…” – wtedy pole do wpisania. fill(opts, top) – top: podpowiedzi [{ value, count }] na górze listy. */
    function select(l, name, onChange) {
      if (!cols[l]) return null;
      const sel = h('select', { style: { width: '100%' } }), txt = h('input', { type: 'text', style: { width: '100%', display: 'none', marginTop: '3px' }, placeholder: 'wpisz nową wartość' });
      const NEW = '\u0000new';
      const api = {
        get value() { return sel.value === NEW ? txt.value : sel.value; },
        set value(v) { const t = String(v ?? ''); if (!t || [...sel.options].some((o) => o.value === t)) { sel.value = t; txt.style.display = 'none'; } else { sel.value = NEW; txt.value = t; txt.style.display = ''; } },
        fill(opts, top = []) {
          const cur = api.value, tk = new Set(top.map((x) => x.value.toLowerCase()));
          const rest = opts.filter((v) => !tk.has(v.toLowerCase())).map((v) => h('option', { value: v }, v));
          sel.replaceChildren(h('option', { value: '' }, '— wybierz —'),
            ...(top.length ? [h('optgroup', { label: 'Podpowiedź dla tego narzędzia' }, ...top.map((x) => h('option', { value: x.value }, `${x.value}  (${x.count}×)`))), h('optgroup', { label: 'Pozostałe' }, ...rest)] : rest),
            h('option', { value: NEW }, '＋ nowa wartość…'));
          api.value = cur;
        },
        focus() { sel.focus(); },
        el: sel,
      };
      sel.addEventListener('change', () => { sel.style.background = ''; txt.style.display = sel.value === NEW ? '' : 'none'; if (sel.value === NEW) txt.focus(); onChange(); });
      txt.addEventListener('input', onChange);
      inputs[l] = api;
      return h('div', {}, lab(l, name), sel, txt);
    }
    // podpowiedzi list M, N (mocowania), P (firma), T (typ) wg grupy, rodzaju i średnicy; M, N, T – wybór sam, gdy podpowiedź jest wyraźna (≥ 50%) i pole nie było zmieniane
    const touched = new Set(), AUTO_PICK = new Set(['M', 'N', 'T']);
    function ranked() {
      const vals = cur();
      for (const l of LIST_COLS) {
        if (l === 'D' || l === 'E' || !inputs[l] || !inputs[l].fill) continue;
        const r = rankedValues(dbState.entries, l, vals), top = r.top.slice(0, 8);
        inputs[l].fill(listOptions(dbState.entries, saved, l), top);
        if (AUTO_PICK.has(l) && !touched.has(l)) {
          const pick = top.length && r.share >= 0.5 ? top[0].value : '';
          inputs[l].value = pick; inputs[l].el.style.background = pick ? '#fffbe6' : '';
        }
      }
    }
    const cur = () => { const o = {}; for (const [l, inp] of Object.entries(inputs)) o[l] = String(inp.value ?? '').trim(); return o; };
    // podpowiedź kodu (B) ze wzorów kodów tej grupy / rodzaju
    let autoB = '';
    const codeInfo = h('div', { class: 'muted', style: { fontSize: '11px', marginTop: '2px' } });
    const COL_NAME = (c) => (c === 'D' ? 'grupa' : c === 'E' ? 'rodzaj' : c === 'P' ? 'firma' : cols[c] ? cols[c].title : c);
    const showTpl = (t) => t.replace(/\{([A-Z]+)[^}]*\}/g, (_, c) => `[${COL_NAME(c)}]`);
    function codeSuggest() {
      if (!inputs.B) return;
      const clearAuto = () => { if (inputs.B.value === autoB) { inputs.B.value = ''; autoB = ''; inputs.B.style.background = ''; } };
      const r = codeHint(dbState.entries, cur());
      if (!r) { codeInfo.textContent = inputs.D && inputs.D.value ? 'Brak wzoru kodu w tej grupie – wpisz kod.' : 'Podpowiem kod po wybraniu grupy i rodzaju.'; clearAuto(); return; }
      if (!r.code) { codeInfo.textContent = `Wzór kodu: ${showTpl(r.template)} (${r.count} z ${r.of} kodów) – uzupełnij: ${r.missing.map(COL_NAME).join(', ')}.`; clearAuto(); return; }
      const taken = dbState.entries.some((e) => String((e.v || {}).B ?? '').trim().toLowerCase() === r.code.toLowerCase());
      codeInfo.textContent = `💡 Wzór: ${showTpl(r.template)} (${r.count} z ${r.of} kodów)` + (taken ? ` – kod ${r.code} już istnieje!` : '');
      if (!inputs.B.value.trim() || inputs.B.value === autoB) { inputs.B.value = r.code; autoB = r.code; inputs.B.style.background = '#fffbe6'; }
    }
    let anyT = null;
    function onAny() { clearTimeout(anyT); anyT = setTimeout(() => { ranked(); codeSuggest(); }, 150); }
    const fillD = () => inputs.D && inputs.D.fill(listOptions(dbState.entries, saved, 'D'));
    const fillE = () => inputs.E && inputs.E.fill(kindOptions(dbState.entries, saved, inputs.D ? inputs.D.value : ''));
    const sec = (t, ...xs) => h('div', { style: { margin: '8px 0 2px' } }, h('div', { style: { fontWeight: '600', fontSize: '12px', borderBottom: '1px solid #ddd', marginBottom: '4px' } }, t), ...xs);
    const grid2 = (...xs) => h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '4px 12px' } }, ...xs.filter(Boolean));
    // a, b – grupa i rodzaj (listy rozwijane)
    const dBox = select('D', 'Grupa narzędzi', () => { fillE(); byGroup(); hints(); onAny(); });
    const eBox = select('E', 'Rodzaj narzędzia', () => { hints(); onAny(); });
    // c – parametry F–N podpowiadane wg rodzaju
    const paramBoxes = KIND_PARAM_COLS.map((l) => field(l)).filter(Boolean), hintInfo = h('div', { class: 'muted', style: { fontSize: '11px', marginBottom: '3px' } });
    let showAll = false;
    const allBtn = h('button', { class: 'btn small', style: { fontSize: '11px', padding: '0 6px' }, onclick: (e) => { e.preventDefault(); showAll = !showAll; hints(); } }, '');
    function hints() {
      const g = inputs.D ? inputs.D.value : '', k = inputs.E ? inputs.E.value.trim() : '', r = kindHints(dbState.entries, g, k);
      let hidden = 0;
      for (const box of paramBoxes) {
        const l = box.dataset.col, c = r.cols[l], inp = inputs[l], on = !k || !r.count || c.used;
        box.style.display = on || showAll || inp.value.trim() ? '' : 'none'; if (!on && !showAll && !inp.value.trim()) hidden++;
        box.style.opacity = on ? '' : '0.55';
        if (LIST_COLS.includes(l)) continue;   // listy: podpowiedź na górze listy (ranked)
        inp.placeholder = k && r.count ? (c.used ? (c.example ? 'np. ' + c.example : '') : 'zwykle puste') : '';
        inp.style.background = k && r.count && c.used && !inp.value.trim() ? '#fffbe6' : '';
      }
      hintInfo.textContent = !k ? 'Wybierz rodzaj – podświetlę pola, które ten rodzaj narzędzia ma wypełnione.'
        : r.count ? `Wg ${r.count} produktów rodzaju „${k}”: podświetlone pola zwykle są wypełnione${hidden ? `, ukryto ${hidden} zwykle pustych` : ''}.` : `Brak produktów rodzaju „${k}” – pokazuję wszystkie pola.`;
      allBtn.textContent = showAll ? 'ukryj zwykle puste' : 'pokaż wszystkie F–N';
      allBtn.style.display = k && r.count ? '' : 'none';
    }
    paramBoxes.forEach((b) => { const inp = inputs[b.dataset.col]; if (inp.addEventListener) inp.addEventListener('input', () => { inp.style.background = ''; }); });
    // d, e – kod i opis
    const bBox = field('B', 'Kod'); if (bBox) { bBox.append(codeInfo); inputs.B.addEventListener('input', () => { if (inputs.B.value !== autoB) { autoB = ''; inputs.B.style.background = ''; } }); }
    const cBox = field('C', 'Opis narzędzia / kod producenta');
    // g, h – firma i typ; i – lp
    const pBox = field('P', 'Firma'), tBox = field('T', 'Typ'), aBox = field('A', 'Lp (uzupełnia się samo)');
    // f – parametry nieobowiązkowe: pozostałe kolumny wpisywane
    const used = new Set(['A', 'B', 'C', 'D', 'E', 'P', 'T', ...KIND_PARAM_COLS]);
    const optional = Object.keys(cols).filter((l) => !used.has(l)).map((l) => field(l));
    const save = h('button', { class: 'btn primary', onclick: async () => {
      const values = {}; for (const [l, inp] of Object.entries(inputs)) { const t = String(inp.value ?? '').trim(); if (t !== '') values[l] = t; }
      const bad = (m) => { note.textContent = m; note.style.color = '#c62828'; };
      if (inputs.D && !values.D) return bad('Wybierz grupę narzędzi.');
      if (inputs.E && !values.E) return bad('Wybierz rodzaj narzędzia.');
      if (!values.B) return bad('Podaj kod produktu.');
      if (!values.A) return bad('Brak numeru (lp) – grupa nie ma jeszcze produktów, wpisz numer ręcznie.');
      if (dbState.entries.some((e) => String((e.v || {}).A ?? '').trim() === values.A)) {
        if (autoLp && values.A === autoLp) { const nx = (values.D && groupLp(dbState.entries, values.D)) || nextLp(dbState.entries); if (nx.next != null) { values.A = String(nx.next); inputs.A.value = values.A; autoLp = values.A; } }   // numer wpisany automatycznie zajęty w międzyczasie – następny wolny
        else return bad(`Numer ${values.A} jest już zajęty – wybierz następny wolny.`);
      }
      if (dbState.entries.some((e) => String((e.v || {}).B ?? '').trim().toLowerCase() === values.B.toLowerCase())) return bad(`Produkt „${values.B}” już istnieje.`);
      save.disabled = true; note.style.color = ''; note.textContent = 'Zapisywanie…';
      try {
        const n = mode === 'dual' ? Number((await api('pswtAddProduct', [values])).row) || null : null;
        dbState.entries.push(await addPswtDb(values, n));
        showDb(); invalidateCatalog(); m.close(); toast(`Dodano produkt ${values.B} (lp ${values.A})${n ? ' – wiersz ' + n + ' w arkuszu' : ''}`);
      } catch (e) { save.disabled = false; bad(String(e.message || e)); }
    } }, 'Dodaj');
    // i – lp: po wyborze grupy następny wolny numer w zakresie grupy (max + 1)
    const lpInfo = h('div', { class: 'muted', style: { fontSize: '11px', marginTop: '2px' } });
    const setA = (v) => { inputs.A.value = String(v); autoLp = inputs.A.value; };
    function byGroup() {
      if (!inputs.A) return;
      const g = inputs.D ? inputs.D.value.trim() : '';
      if (!g) { lpInfo.textContent = 'Uzupełni się po wybraniu grupy.'; lpInfo.style.color = ''; if (inputs.A.value === autoLp) setA(''); return; }
      const r = groupLp(dbState.entries, g);
      if (!r) { lpInfo.textContent = `Grupa „${g}” nie ma jeszcze produktów z numerem – wpisz numer ręcznie.`; lpInfo.style.color = '#b26a00'; if (inputs.A.value === autoLp) setA(''); return; }
      lpInfo.style.color = '';
      lpInfo.textContent = `Zakres grupy ${r.from}–${r.to >= 999999 ? '…' : r.to}, w bazie ${r.min}–${r.max} (${r.count} szt.)` + (r.next != null ? ` → ${r.next}` : ' – zakres pełny, wpisz numer ręcznie');
      if (!inputs.A.value.trim() || inputs.A.value === autoLp) setA(r.next != null ? r.next : '');   // numer wpisany ręcznie zostaje
    }
    const rangesBtn = h('button', { class: 'btn small', style: { fontSize: '11px', padding: '0 6px', marginLeft: '6px' }, title: 'Zakresy numerów poszczególnych grup wyliczone z produktów w bazie', onclick: (e) => { e.preventDefault(); showGroupRanges(); } }, '📊 Zakresy grup');
    const moreBox = h('details', {}, h('summary', { style: { cursor: 'pointer', fontSize: '12px', fontWeight: '600' } }, `f. Parametry – nieobowiązkowe (${optional.length})`), grid2(...optional));
    const body = h('div', { style: { maxHeight: '62vh', overflow: 'auto', padding: '2px' } },
      sec('a–b. Grupa i rodzaj narzędzia', grid2(dBox, eBox)),
      sec('c. Wymiary i mocowania (F–N) – wg rodzaju narzędzia', h('div', { class: 'row', style: { alignItems: 'center', gap: '6px' } }, hintInfo, allBtn), grid2(...paramBoxes)),
      sec('d–e. Kod i opis', grid2(bBox, cBox)),
      h('div', { style: { margin: '8px 0 2px' } }, moreBox),
      sec('g–h. Firma i typ', grid2(pBox, tBox)),
      sec('i. Lp', aBox, lpInfo, rangesBtn));
    const m = modal('Nowy produkt', h('div', {}, h('p', { class: 'muted', style: { fontSize: '12px', margin: '0 0 4px' } }, 'Pola z * są wymagane. Płytki (ply) i części (osp) uzupełnia Narzędziownia w ToolBuilderze, lokalizację – po ustaleniu; kolumny liczone (ƒ) wypełnią się same.'),
      body, note, h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'), save)), { wide: true, sticky: true });
    function showGroupRanges() {
      const rows = groupLpSummary(dbState.entries), td = (t, st) => h('td', { style: { padding: '2px 8px', ...(st || {}) } }, String(t ?? ''));
      const gm = modal('Zakresy numerów wg grup (z produktów w bazie)', h('div', {}, h('p', { class: 'muted', style: { fontSize: '12px' } }, 'Dla każdej grupy (kolumna D): blok numeracji, w którym jest najwięcej jej produktów, najmniejszy i największy numer oraz następny wolny. „Poza” – produkty tej grupy z numerem w innym bloku. Klik w wiersz wybiera grupę.'),
        h('div', { style: { maxHeight: '60vh', overflow: 'auto' } }, h('table', {}, h('thead', {}, h('tr', {}, ...['Grupa (D)', 'Blok', 'Numery w bazie', 'Szt.', 'Poza', 'Następny'].map((t) => h('th', { style: { padding: '2px 8px', textAlign: 'left' } }, t)))),
          h('tbody', {}, ...rows.map((r) => h('tr', { style: { cursor: 'pointer' }, title: 'Wybierz tę grupę', onclick: () => { if (inputs.D) { inputs.D.value = r.group; fillE(); byGroup(); hints(); gm.close(); } } },
            td(r.group, { fontWeight: '600' }), td(r.from != null ? `${r.from}–${r.to >= 999999 ? '…' : r.to}` : '–'), td(r.min != null ? `${r.min}–${r.max}` : 'brak numerów'), td(r.count), td(r.total - r.count || ''), td(r.next ?? '–'))))))), { wide: true });
    }
    fillLists(); byGroup(); hints(); codeSuggest();
    loadPswtLists().then((d) => { saved = d; fillLists(); }).catch(() => {});
    if (inputs.A) inputs.A.addEventListener('input', () => { if (inputs.A.value !== autoLp) autoLp = ''; });
    (inputs.D || inputs.B).focus();
  }
  const addBtn = h('button', { class: 'btn small', style: { display: 'none' }, title: 'Dodaje nowy produkt do karty PSWT (baza' + ' i arkusz w trybie równoległym)', onclick: () => addProduct() }, '＋ Dodaj produkt');
  const paintMode = () => { modeTag.textContent = mode === 'sheet' ? '' : `Źródło: baza Firebase (${MODES[mode]})`; addBtn.style.display = canStore && mode !== 'sheet' && fine('narzedziownia.pswtAdd', toolroomLevelOf(ctx.user), canStore) ? '' : 'none'; dbBtn.style.display = mode !== 'sheet' ? '' : 'none'; };
  el.style.display = 'flex'; el.style.flexDirection = 'column'; el.style.gap = '6px'; el.style.height = '100%';
  el.append(h('div', { class: 'row panel' }, h('b', {}, 'Produkty – karta PSWT'), canStore ? h('span', { class: 'muted', title: 'Jak w arkuszu Google: zaznacz komórkę (klik, przeciąganie, Shift), strzałki / Tab / Enter, F2 lub dwuklik – edycja, wpisanie znaku zaczyna edycję, Delete czyści, Ctrl+C / X / V, Ctrl+Z / Y. Kolumny liczone (ƒ) są chronione.' }, '✎ edycja jak w arkuszu: zaznacz komórkę i wpisuj (F2, Ctrl+C/V, Ctrl+Z)') : null, h('span', { class: 'grow' }), modeTag, status, canStore ? undoBtn : null, canStore ? redoBtn : null, markBtn, redBtn, yelBtn, unmarkBtn, unmarkAllBtn, markFilter, addBtn, migBtn, dbBtn, refreshBtn), table.el);
  if (markFilter.value) table.setRowFilter(rowFilterFn());
  const start = async () => { mode = await getMode('pswt'); paintMode(); if (mode !== 'sheet') return loadDb(); return loadStored().then((ok) => { if (!ok && canStore && isOwner) refresh(); else if (!ok) status.textContent = 'Brak danych w bazie – poproś MASTER / GOD o pobranie z arkusza albo użyj przycisku (dane tylko lokalnie).'; }); };
  start();
  // zapis zużycia / zakupów / lokalizacji na tym komputerze (Skaner, Zużycie, Zakupy…) zmienia stany – przeliczenie, gdy widok jest na ekranie
  const CTX_KEYS = new Set(['zp', 'zwg', 'zakupy', 'zakupy_ar', 'n']);
  let ctxTimer = null;
  const shown = () => el.isConnected && el.offsetParent !== null && document.visibilityState === 'visible';
  const kick = () => { if (!ctxDirty || mode === 'sheet' || !dbState || !shown()) return; clearTimeout(ctxTimer); ctxTimer = setTimeout(() => { if (ctxDirty && shown() && !loading) refreshDb(); else if (ctxDirty) kick(); }, 800); };
  const onReg = (ev) => { if (CTX_KEYS.has(ev.detail && ev.detail.key)) { ctxDirty = true; kick(); } };
  window.addEventListener('zks:reg', onReg);
  document.addEventListener('visibilitychange', kick);
  const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((xs) => { if (xs.some((x) => x.isIntersecting)) kick(); }) : null;
  if (io) io.observe(el);
  return () => { window.removeEventListener('zks:reg', onReg); document.removeEventListener('visibilitychange', kick); if (io) io.disconnect(); clearTimeout(ctxTimer); table.destroy(); };
}
