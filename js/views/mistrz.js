// Mistrz PO – zakładki arkusza Mistrz_po w programie: te same kolumny i kolory co w pliku, ale dane z bazy Firebase,
// a kolumny liczone (formuły arkusza) liczy program (logic/mistrz.js). W bazie są tylko dane wpisywane.
// Okres przejściowy: wpisy dalej trafiają do arkusza (Skaner, ręcznie); „Import z arkusza” albo „Import z pliku” aktualizuje bazę.
// Dostęp: przeglądanie od CLERIK, import od MASTER (kolumna „Grafik dostęp”).
import { h, clear, toast, modal, columnFilterDialog, confirmBox, api } from '../ui.js';
import { mountSzczegolospis } from './szczegolospis.js';
import * as M from '../logic/mistrz.js';
import { drawMistrzNav, mistrzTabOn, groupBtnStyle } from './mistrzNav.js';
import { fine } from '../logic/accessOverlay.js';
import { createCellGrid } from './cellGrid.js';
import { resizableColumns } from './colResize.js';
import { arrangeWithList, detailStatus, retransferPatch } from '../logic/specList.js';
import * as DD from '../logic/detailDraft.js';
import { visibleRows, filterOptions, sortRows } from '../logic/tableFilter.js';
import { loadMistrz, deleteMistrzRows, updateMistrzRows, applyMove, importFromSheet, importFromXlsx, exportToSheet, loadMarks, setMark, detailKey, loadSpecCfg, saveSpecCfg, loadSpecLinks, saveSpecLinks } from '../mistrzStore.js';
import { qrSvg } from '../logic/qr.js';
import { detailsPrintHtml } from '../logic/mistrzPrint.js';
import { viewMemory } from '../logic/viewMemory.js';
import { warnIcon, skipBar, clockWarnIcon } from './marks.js';
import { openEventDialog } from './boardEvent.js';
import { searchAccess } from './searchModule.js';

const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* bez pamięci przeglądarki */ } };
const PAGE = 400;
/** Szerokości kolumn jak w pliku (znaki → piksele). */
const WIDTHS = {
  ops: { A: 10, B: 6, C: 11, D: 6, E: 6, F: 11, G: 20, H: 22, I: 8, J: 34, K: 8, L: 6, M: 8, O: 14, P: 10 },
  docs: { A: 10, B: 6, C: 11, D: 8, E: 7, F: 25, G: 22, H: 22, I: 7, J: 12, K: 12, L: 14, M: 7, N: 15, O: 7, P: 15 },
  dreg: { A: 10, B: 6, C: 9, D: 20, E: 10, F: 10, G: 6, H: 22, I: 8, J: 10, K: 9 },
  dlist: { A: 5, B: 10, C: 22, D: 16, E: 9, F: 10, G: 6, H: 7, _appr: 17, J: 18, K: 5, L: 8, M: 12, N: 15, O: 30 },
  zkom: { A: 10, B: 9, C: 30, D: 14, E: 22, F: 24, G: 24, H: 11, I: 14 },
};
WIDTHS.opsArch = WIDTHS.ops; WIDTHS.docsArch = WIDTHS.docs; WIDTHS.dlistArch = WIDTHS.dlist;

/** Znak ostrzegawczy (brak operacji startowej) i fioletowy pasek na całą wysokość komórki (pominięta operacja) przy numerze operacji. */
function opMarkEls(noStart, skip, late = null) {
  const out = [];
  if (late) out.push(clockWarnIcon(13, M.lateText(late)));
  if (skip && skip.length) out.push(skipBar('Pominięto operację: ' + skip.slice().reverse().join(', '), true));
  if (noStart) out.push(warnIcon(13, 'Brak operacji startowej (10) w tym przewodniku'));
  return out;
}

export function mountMistrz(el, ctx) {
  const acc = ctx.acc ? ctx.acc('mistrz') : (ctx.grafikAcc ? ctx.grafikAcc() : { cells: false, manage: false });   // poziom w module Mistrz
  if (!acc.cells) { el.append(h('div', { class: 'panel' }, 'Mistrz: brak dostępu (wymagany poziom CLERIK, MASTER lub GOD w kolumnie „Grafik dostęp”).')); return () => {}; }
  const st = { sel: new Set(), tab: M.tabInMenu(lsGet('mp.tab', 'ops')) ? lsGet('mp.tab', 'ops') : 'ops', meta: null, data: {}, calc: {}, marks: new Map(), loaded: false, error: '', search: '', shown: PAGE, filters: {}, sorts: [] };
  const user = (ctx.user && ctx.user.email) || '';
  const body = h('div', { style: { flex: '1', minHeight: 0, overflow: 'auto', background: '#fff', border: '1px solid var(--border)' } });
  const info = h('span', { class: 'muted', style: { fontSize: '12px' } });
  const printSlot = h('span');
  const tabs = h('div', { style: { display: 'inline-flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' } });
  const refreshBtn = h('button', { class: 'btn small', title: 'Wczytaj ponownie dane z bazy', onclick: () => load() }, 'Odśwież');
  const search = h('input', { type: 'search', placeholder: 'Szukaj w zakładce…', style: { width: '220px' }, oninput: () => { st.search = search.value; st.shown = PAGE; draw(); } });
  // filtry, sortowanie i szukanie zapamiętane osobno dla każdej zakładki – na tym komputerze
  const mem = viewMemory('mistrz', st, ['filters', 'sorts', 'search']);
  const memKey = () => 'mistrz.' + st.tab;
  // drobne elementy z tabeli uprawnień (domyślnie DZIEDZICZ – jak element nadrzędny)
  const can = (id, base, kind = 'edit') => fine('mistrz.' + id, acc.level, base, kind);
  { const all = M.MENU.flatMap((g) => g.tabs || []).map(([k]) => k);   // wybrana zakładka niedostępna – pierwsza dostępna
    if (!mistrzTabOn(ctx, st.tab)) { const k = all.find((x) => mistrzTabOn(ctx, x)); if (k) st.tab = k; } }
  const switchTab = (tab) => { mem.save(memKey()); st.dupOnly = false; st.tab = tab; st.sel = new Set(); st.shown = PAGE; st.filters = {}; st.sorts = []; st.search = ''; mem.load(memKey()); search.value = st.search || ''; };
  mem.load(memKey()); search.value = st.search || '';

  async function load() {
    st.error = ''; info.textContent = 'Wczytywanie z bazy…';
    try {
      const x = await loadMistrz();
      st.meta = x.meta; st.data = x.data; st.calc = M.computeAll(st.data); st.loaded = true;
      try { st.marks = await loadMarks(); } catch { st.marks = new Map(); }   // zatwierdzenia (bez reguł mp_marks – puste)
    } catch (e) { st.error = e.code === 'permission-denied' ? 'brak uprawnień do bazy (opublikuj reguły Firestore: mp_meta, mp_rows)' : (e.message || String(e)); }
    draw();
  }

  async function runImport(kind, tabKey = st.tab) {
    const go = async (fn) => {
      const wait = modal('Import Mistrz PO', h('p', {}, 'Import danych wpisywanych do bazy… (kolumny liczone liczy program)'), { sticky: true });
      try {
        const r = await fn();
        wait.close();
        toast('Zaimportowano: ' + Object.entries(r.counts).map(([k, n]) => `${M.sheetByKey(k).name} ${n}`).join(', '));
        await load();
      } catch (e) { wait.close(); toast('Import nieudany: ' + (e.message || e), 'error'); }
    };
    if (kind === 'sheet') return go(() => importFromSheet(user, tabKey));
    const input = h('input', { type: 'file', accept: '.xlsx', style: { display: 'none' } });
    input.addEventListener('change', () => { const f = input.files && input.files[0]; input.remove(); if (f) go(async () => importFromXlsx(await f.arrayBuffer(), user)); });
    document.body.append(input); input.click();
  }

  /** Przyciski główne w nagłówku (wspólne z Kompetencjami) i podrzędne w pasku narzędzi, obok pola szukania; wybrane – zielona poświata. */
  function drawTabs() {
    const group = M.groupOfTab(st.tab);
    drawMistrzNav(ctx, group, (g, tab) => { switchTab(tab); draw(); });
    clear(tabs);
    const g = M.MENU.find((x) => x.key === group);
    for (const [key, label] of g.tabs) {
      if (!mistrzTabOn(ctx, key)) continue;
      const n = (st.data[key] || []).length;
      tabs.append(h('button', { class: 'btn small' + (st.tab === key ? ' glow' : ''), style: groupBtnStyle(g.color), title: `${label} – ${n} wierszy`,
        onclick: () => { switchTab(key); lsSet('mp.tab', key); lsSet('mp.tab.' + group, key); draw(); } }, label));
    }
    Object.assign(refreshBtn.style, groupBtnStyle(g.color));   // Odśwież – w kolorze wybranej grupy (jak jej zakładki)
  }

  /**
   * Import jednej zakładki z arkusza Google (tylko GOD): zastępuje dane tej zakładki w bazie danymi z arkusza – trzy pytania o zgodę.
   * Nowszych wpisów skanera, które nie zostały wyeksportowane do arkusza, nie da się potem odzyskać z bazy.
   */
  async function importTab(tabKey = st.tab) {
    const name = (M.sheetByKey(tabKey) || {}).name || tabKey;
    const ask = [
      ['Import z arkusza (1/3)', `Zastąpić dane zakładki „${name}” w bazie danymi z arkusza Google?\nWszystko, co w bazie jest w tej zakładce, zostanie usunięte.`],
      ['Import z arkusza (2/3)', `Czy na pewno? Wpisy dodane w bazie (np. skanerem) po ostatnim eksporcie do arkusza przepadną.\nZakładka: „${name}”.`],
      ['Import z arkusza (3/3)', `OSTATNIE POTWIERDZENIE: zastępuję zakładkę „${name}” w bazie danymi z arkusza.`],
    ];
    for (const [t, msg] of ask) if (!(await confirmBox(t, msg, 'Tak, dalej'))) return;
    await runImport('sheet', tabKey);
  }
  /** Eksport jednej zakładki do arkusza Google (MASTER i GOD): wpisuje dane z bazy w kolumny wpisywane arkusza (formuły zostają). */
  async function exportTab(tabKey = st.tab) {
    const name = (M.sheetByKey(tabKey) || {}).name || tabKey;
    if (!(await confirmBox('Eksport do arkusza', `Wpisać dane zakładki „${name}” z bazy do arkusza Google?\nDotychczasowe dane wpisywane w tej zakładce arkusza zostaną zastąpione (formuły zostają).`, 'Eksportuj'))) return;
    const wait = modal('Eksport do arkusza', h('p', {}, 'Zapis w arkuszu Google… (to może potrwać kilkadziesiąt sekund)'), { sticky: true });
    try { const r = await exportToSheet(tabKey); wait.close(); toast((r && r.message) || 'Wyeksportowano do arkusza.'); }
    catch (e) { wait.close(); toast('Eksport nieudany: ' + (e.message || e), 'error'); }
  }

  /**
   * Ustawienia Mistrza: wszystkie importy z arkusza (GOD, trzy pytania o zgodę) i eksporty do arkusza (MASTER, GOD) – osobno dla każdej zakładki –
   * oraz przeliczanie sztuk i informacja o ostatnim imporcie. Zapis w arkuszu następuje tylko na polecenie „Eksport”.
   */
  function settingsDialog() {
    const m = st.meta;
    const stamp = m ? `Baza: import ${new Date(m.importedAt).toLocaleString('pl-PL')}${m.importedBy ? ' · ' + m.importedBy : ''}${m.source ? ' · z ' + (m.source === 'plik' ? 'pliku .xlsx' : 'arkusza') : ''}` : 'Danych Mistrz PO nie ma jeszcze w bazie.';
    const btn = (label, title, fn, primary = false) => h('button', { class: 'btn small' + (primary ? ' primary' : ''), title, onclick: () => { dlg.close(); fn(); } }, label);
    const rows = M.SHEETS.map((sh) => h('tr', {},
      h('td', { class: 'left' }, sh.name),
      h('td', {}, acc.import ? btn('Import z arkusza', `Zastępuje dane zakładki „${sh.name}” w bazie danymi z arkusza Google (tylko GOD; trzy pytania o zgodę)`, () => importTab(sh.key)) : h('span', { class: 'muted' }, 'GOD')),
      h('td', {}, acc.export ? btn('Eksport do arkusza', `Wpisuje dane zakładki „${sh.name}” z bazy do arkusza Google (MASTER, GOD; formuły zostają)`, () => exportTab(sh.key)) : h('span', { class: 'muted' }, 'MASTER'))));
    const dlg = modal('Ustawienia – Mistrz', h('div', {},
      h('p', { class: 'muted', style: { fontSize: '12px' } }, stamp),
      h('p', { class: 'muted', style: { fontSize: '12px' } }, 'Skaner i program zapisują tylko w bazie; arkusz Google aktualizuje się wyłącznie przyciskiem „Eksport do arkusza”. Kolumny ƒ liczy program z danych w bazie (jak formuły arkusza).'),
      h('div', { class: 'table-wrap', style: { maxHeight: '52vh' } }, h('table', { class: 't', style: { width: '100%' } },
        h('thead', {}, h('tr', {}, ...['Zakładka', 'Import (GOD)', 'Eksport (MASTER, GOD)'].map((t) => h('th', {}, t)))), h('tbody', {}, ...rows))),
      acc.recount ? h('div', { class: 'row', style: { gap: '6px', marginTop: '8px' } }, btn('Przelicz sztuki', 'Przelicza „szt zrobione” w Liście detali z Rejestru detali i zapisuje w bazie', recount)) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => dlg.close() }, 'Zamknij'))));
  }

  // ---- Lista detali: dodawanie pozycji (tabela jak „Dodaj zakupy”) i edycja wiersza (PPM + potwierdzenie) ----
  let canList = !!acc.listEdit;   // uprawnienie do dodawania / edycji Listy detali (Setup „details” albo MASTER, GOD) – z API mp_getPermissions
  api('mp_getPermissions', []).then((p) => { canList = !!(p && (p.details || p.manage)) || !!acc.listEdit; draw(); }).catch(() => {});
  const DRAFT_KEY = 'zks_mp_detail_draft';
  const loadDraft = () => { try { return DD.parseDraft(localStorage.getItem(DRAFT_KEY) || '[]'); } catch { return DD.emptyDraft(); } };
  const saveDraft = (d) => { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch { /* bez zapisu tabela zostaje w pamięci */ } };

  function addDialog() {
    let draft = loadDraft();
    const widths = { komis: 110, rysunek: 140, pozycja: 80, komplet: 90, ilosc: 100, nazwa: 220, uwagi: 200 };
    const status = h('div', { class: 'muted', style: { minHeight: '18px' } });
    const body2 = h('div', { class: 'table-wrap', style: { maxHeight: '55vh', margin: '6px 0', position: 'relative' } });
    const cols = DD.DRAFT_FIELDS.map((f) => ({ key: f, title: DD.LABELS[f], left: f === 'nazwa' || f === 'uwagi' || f === 'rysunek' }));
    const dgrid = createCellGrid({
      body: body2,
      text: (row, col) => String(row[col.key] ?? ''),
      editable: () => true,
      commit: async (changes) => { for (const ch of changes) ch.row[ch.col.key] = ch.text; saveDraft(draft); paintStatus(); return changes.map((ch) => ({ ok: true, text: ch.text })); },
    });
    const paintStatus = () => { status.className = 'muted'; status.textContent = `Wypełnione wiersze: ${DD.filledCount(draft)}`; };
    const draw2 = () => { dgrid.render(cols, draft, h('tr', {}, ...cols.map((c) => h('th', { style: { width: widths[c.key] + 'px' } }, c.title)))); resizableColumns(body2.querySelector('table'), ['#', ...cols.map((c) => c.key)], 'zks_mp_draft_w'); paintStatus(); };
    let m;
    const send = h('button', { class: 'btn primary', onclick: async () => {
      const problem = DD.validateDraft(draft);
      if (problem) { status.className = 'err'; status.textContent = problem; return; }
      if (!(await confirmBox('Dodać detale do listy?', `Dodać ${DD.filledCount(draft)} poz. do Listy detali?`, 'Dodaj'))) return;
      send.disabled = true;
      let sent = 0, failure = null;
      for (let i = 0; i < draft.length; i++) {
        const r = draft[i];
        if (DD.isBlankRow(r)) continue;
        try { await api('mp_addDetail', [DD.toForm(r)]); sent++; draft[i] = DD.blankRow(); saveDraft(draft); }   // wysłane znikają od razu – nic nie pójdzie drugi raz
        catch (e) { failure = `Wiersz ${i + 1}: ${e.message}` + (e.code === 'NETWORK' ? ' Nie wiadomo, czy zapis się udał. Odśwież listę i sprawdź, zanim spróbujesz ponownie.' : ''); break; }
      }
      draft = DD.compactDraft(draft); saveDraft(draft); draw2(); send.disabled = false;
      if (sent > 0) load();
      if (failure) { status.className = 'err'; status.textContent = `Dodano pozycje: ${sent}. ${failure}`; } else { m.close(); toast(`Dodano pozycje do Listy detali: ${sent}.`); }
    } }, 'Dodaj do listy');
    m = modal('Dodaj detale do listy', h('div', {}, h('div', { class: 'muted' }, 'Tabela działa jak Arkusze Google (zaznaczanie, wpisywanie, Enter / Tab / strzałki, kopiuj / wklej, cofnij Ctrl+Z); wpisane dane są zapamiętywane i znikają dopiero po dodaniu albo wyczyszczeniu. Wymagane: komis, nr rysunku, nr poz., komplet i ilość zlecona (liczba całkowita ≥ 1); nazwa i uwagi są opcjonalne.'),
      body2, status, h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: async () => { if (await confirmBox('Wyczyścić tabelę?', 'Usunąć wszystkie wpisane dane z tabeli? Tego nie można cofnąć.', 'Usuń')) { draft = DD.emptyDraft(); saveDraft(draft); draw2(); } } }, 'Wyczyść'),
        h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'), send)), { wide: true, onClose: () => { dgrid.destroy(); if (specStop) specStop(); } });
    m.root.style.maxWidth = '94vw'; m.root.style.width = '1100px';
    // Szczegółospisy (views/szczegolospis.js): w tym samym oknie, na całym ekranie – po lewej tabela pozycji, po prawej szczegółospis,
    // wiersz w wiersz (tyle pozycji, ile wierszy szczegółospisu). Strzałka ← tworzy pozycję z wiersza (pola wg „Zapis do bazy”); pozycję można
    // edytować, szczegółospisu nie. Pozycje są zapamiętywane (klucz: plik, arkusz, wiersz) do „Dodaj do listy” albo „Wyczyść”.
    const tableView = [...m.root.children].filter((x) => x.tagName !== 'H3');
    const title = m.root.querySelector('h3');
    let specHost = null, specStop = null;
    const SPEC_KEY = 'zks_mp_spec_draft';
    let sdraft = {}; try { sdraft = JSON.parse(localStorage.getItem(SPEC_KEY) || '{}') || {}; } catch { sdraft = {}; }
    const saveS = () => { try { localStorage.setItem(SPEC_KEY, JSON.stringify(sdraft)); } catch { /* bez zapisu – w pamięci */ } };
    const objs = new Map();   // klucz wiersza szczegółospisu → obiekt pozycji (ten sam przy każdym rysowaniu)
    const objOf = (k) => { let o = objs.get(k); if (!o) { o = { ...DD.blankRow(), ...(sdraft[k] || {}), _k: k }; objs.set(k, o); } return o; };
    const keep = (o) => { if (DD.isBlankRow(o)) delete sdraft[o._k]; else sdraft[o._k] = Object.fromEntries(DD.DRAFT_FIELDS.map((f) => [f, String(o[f] ?? '')])); saveS(); };
    let srows = [];
    const sstatus = h('span', { class: 'muted', style: { fontSize: '12px' } });
    const paintS = () => { const n = srows.filter((r) => !r._ex && !DD.isBlankRow(r)).length, all = Object.keys(sdraft).length; sstatus.className = 'muted'; sstatus.textContent = `Pozycje: ${n}` + (all > n ? ` (razem z ukrytymi filtrem: ${all})` : ''); };
    const left = h('div', { slot: 'left', class: 'table-wrap spgrid', style: { flex: '1', minHeight: '0', overflow: 'scroll', margin: '0' } });
    // detale z Listy detali (komisy z szczegółospisu): obok przypisanego wiersza albo z pustym wierszem szczegółospisu; status, zrobione, postęp
    const EXF = { komis: 'B', rysunek: 'D', pozycja: 'E', komplet: 'F', ilosc: 'G', nazwa: 'C', uwagi: 'O' };
    const scols = [...DD.DRAFT_FIELDS.map((f) => ({ key: f, title: DD.LABELS[f], left: f === 'nazwa' || f === 'uwagi' || f === 'rysunek' })),
      { key: '_st', title: 'Status', left: true }, { key: '_done', title: 'Zrobione' }, { key: '_pct', title: 'Postęp' }];
    const sw = { komis: 70, rysunek: 110, pozycja: 56, komplet: 64, ilosc: 60, nazwa: 140, uwagi: 100, _st: 110, _done: 64, _pct: 56 };
    // dopasowania detal z listy ↔ wiersz szczegółospisu: zapisane w bazie (mp_meta/speclinks), przeciągnięte ręcznie (do zapisu), ostatni układ wierszy
    let savedLinks = new Map(), lastSlots = [];
    const manual = new Map(), rejected = new Set(), itemFields = new Map();   // ręczne przypisania, odłączone automatyczne, pola ze szczegółospisu (wg „Zapis do bazy”)
    const toSave = () => lastSlots.filter((x) => x.key && x.ex && (x.how === 'auto' || x.how === 'manual') && x.link);
    let exMemo = new WeakMap();
    const exCache = (ex) => { let o = exMemo.get(ex); if (!o) { o = exObj(ex); exMemo.set(ex, o); } return o; };
    const exObj = (ex) => { const d = detailStatus(ex, st.marks.get(detailKey(ex))); return { ...Object.fromEntries(DD.DRAFT_FIELDS.map((f) => [f, M.cellText('dlist', EXF[f], ex[EXF[f]])])), _st: d.status, _done: d.done, _pct: d.pct, _ex: ex }; };
    const sgrid = createCellGrid({
      body: left,
      text: (row, col) => String(row[col.key] ?? ''),
      editable: (row, col) => !row._ex && DD.DRAFT_FIELDS.includes(col.key),
      readOnlyNote: 'Detal z Listy detali (edycja w Liście detali – PPM) albo kolumna statusu – tylko odczyt.',
      cellStyle: (row, col) => {
        if (!row._ex) return col.key[0] === '_' ? { background: '#fafafa' } : null;
        if (col.key === '_pct' || col.key === '_st') { const c = M.cellColor('dlist', row._ex, 'L'); if (c) return { background: c[0], color: c[1] || '' }; }
        return { background: '#eef3fb', color: '#333' };
      },
      commit: async (changes) => { for (const ch of changes) { ch.row[ch.col.key] = ch.text; keep(ch.row); } paintS(); if (specStop) specStop.marks(); return changes.map((ch) => ({ ok: true, text: ch.text })); },
    });
    // ▾ w nagłówku – filtr kolumny bez sortowania (wiersze obu tabel filtrowane razem, wyrównanie zostaje)
    const cfBtn = (c) => { const on = !!(specStop && specStop.leftFiltered && specStop.leftFiltered(c.key));
      return h('button', { title: 'Filtr kolumny (bez sortowania)', style: { float: 'right', border: '0', background: on ? '#ffe082' : 'transparent', padding: '0 2px', minHeight: '0', height: '16px', lineHeight: '14px', fontSize: '10px', cursor: 'pointer', borderRadius: '2px' },
        onclick: (e) => { e.stopPropagation(); if (specStop && specStop.filterLeft) specStop.filterLeft(c.key, c.title); } }, '▾'); };
    const drawS = () => { sgrid.render(scols, srows, h('tr', {}, ...scols.map((c) => h('th', { style: { width: sw[c.key] + 'px' } }, specStop ? cfBtn(c) : null, c.title)))); resizableColumns(left.querySelector('table'), ['#', ...scols.map((c) => c.key)], 'zks_mp_spec_lw'); paintS(); };
    let syncing = false;
    left.addEventListener('scroll', () => { if (syncing) { syncing = false; return; } if (specStop) specStop.scrollTo(left.scrollTop); });
    const sSend = h('button', { class: 'btn small primary', title: 'Dodaje wypełnione pozycje z lewej tabeli do Listy detali (baza)', onclick: async () => {
      const filled = srows.filter((r) => !r._ex && !DD.isBlankRow(r));
      const problem = filled.length ? DD.validateDraft(srows.map((r) => (r._ex ? DD.blankRow() : r))) : 'Brak nowych pozycji do dodania.';
      if (problem) { sstatus.className = 'err'; sstatus.textContent = problem; return; }
      if (!(await confirmBox('Dodać detale do listy?', `Dodać ${filled.length} poz. do Listy detali?`, 'Dodaj'))) return;
      sSend.disabled = true;
      let sent = 0, failure = null;
      for (let i = 0; i < srows.length; i++) {
        const r = srows[i];
        if (r._ex || DD.isBlankRow(r)) continue;
        try { await api('mp_addDetail', [DD.toForm(r)]); sent++; Object.assign(r, DD.blankRow()); keep(r); }   // wysłane znikają od razu – nic nie pójdzie drugi raz
        catch (e) { failure = `Wiersz ${i + 1}: ${e.message}` + (e.code === 'NETWORK' ? ' Nie wiadomo, czy zapis się udał. Odśwież listę i sprawdź, zanim spróbujesz ponownie.' : ''); break; }
      }
      sSend.disabled = false; sgrid.repaint(); if (specStop) specStop.marks();
      if (sent > 0) Promise.resolve(load()).then(() => { if (specStop) specStop.refresh(); });   // dodane wracają jako detale z listy (ze statusem)
      paintS();
      if (failure) { sstatus.className = 'err'; sstatus.textContent = `Dodano pozycje: ${sent}. ${failure}`; } else toast(`Dodano pozycje do Listy detali: ${sent}.`);
    } }, 'Dodaj do listy');
    const sClear = h('button', { class: 'btn small', title: 'Usuwa wszystkie utworzone pozycje (także ukryte filtrem)', onclick: async () => {
      if (!(await confirmBox('Wyczyścić pozycje?', 'Usunąć wszystkie utworzone pozycje (także ukryte filtrem)? Tego nie można cofnąć.', 'Usuń'))) return;
      sdraft = {}; saveS(); for (const o of objs.values()) Object.assign(o, DD.blankRow()); sgrid.repaint(); paintS(); if (specStop) specStop.marks();
    } }, 'Wyczyść pozycje');
    const sLinks = h('button', { class: 'btn small', title: 'Zapisuje w bazie dopasowania detali z Listy detali do wierszy szczegółospisu (✓ jasnozielone: automatyczne i przeciągnięte). Niedopasowane nie są zapisywane.', onclick: async () => {
      const list = toSave();
      if (!list.length) { toast('Brak dopasowań do zapisania.'); return; }
      if (!(await confirmBox('Zapisać dopasowania?', `Zapisać ${list.length} dopasowań detali z Listy detali do wierszy szczegółospisu?\nNiedopasowane detale nie zostaną zapisane.`, 'Zapisz'))) return;
      sLinks.disabled = true;
      try {
        const add = new Map(list.map((x) => [detailKey(x.ex), x.link]));
        const links = new Set(add.values()), stale = [...savedLinks].filter(([k, l]) => links.has(l) && !add.has(k)).map(([k]) => k);   // wiersz przypisany ręcznie do innego detalu
        await saveSpecLinks(add, stale, user);
        for (const k of stale) savedLinks.delete(k);
        for (const [k, l] of add) savedLinks.set(k, l);
        manual.clear(); toast(`Zapisano dopasowania: ${add.size}.`);
        if (specStop) specStop.refresh();
      } catch (e) { toast('Nie zapisano dopasowań: ' + (e.code === 'permission-denied' ? 'brak uprawnień (zapis: MASTER / GOD w Mistrzu)' : e.message || e), 'error'); }
      sLinks.disabled = false;
    } }, '💾 Zapisz dopasowania');
    const paintLinks = () => { const n = toSave().length; sLinks.textContent = `💾 Zapisz dopasowania${n ? ' (' + n + ')' : ''}`; sLinks.classList.toggle('primary', n > 0); };
    // ręczne przypisanie: wiersz szczegółospisu upuszczony na detal z listy (także już dopasowany – zmiana przypisania; ma pierwszeństwo przed zapisanym)
    const onPair = (specKey, ex) => {
      const dk = detailKey(ex);
      for (const [k, v] of [...manual]) if (v === dk) manual.delete(k);
      manual.set(specKey, dk); rejected.delete(specKey);
      if (specStop) specStop.refresh();
    };
    const unpair = async (slot) => {
      if (slot.how === 'manual') { manual.delete(slot.key); rejected.add(slot.key); }
      else if (slot.how === 'auto') rejected.add(slot.key);
      else if (slot.how === 'saved') {
        if (!(await confirmBox('Usunąć dopasowanie?', 'Usunąć zapisane dopasowanie tego detalu do wiersza szczegółospisu?', 'Usuń'))) return false;
        try { const k = detailKey(slot.ex); await saveSpecLinks(new Map(), [k], user); savedLinks.delete(k); rejected.add(slot.key); }
        catch (e) { toast('Nie usunięto: ' + (e.code === 'permission-denied' ? 'brak uprawnień (MASTER / GOD w Mistrzu)' : e.message || e), 'error'); return false; }
      }
      if (specStop) specStop.refresh();
      return true;
    };
    const onUnpair = (slot) => unpair(slot);
    // ponowne przepisanie danych ze szczegółospisu do Listy detali (edycja wierszy w bazie – mp_updateDetail, z kontrolą poprzedniej wartości)
    const FIELD_LABEL = Object.fromEntries(DD.DRAFT_FIELDS.map((f) => [f, DD.LABELS[f]]));
    const rowOf = (ex) => { const i = (st.calc.dlist || []).indexOf(ex); return i >= 0 ? (st.data.dlist || [])[i] : null; };
    async function retransfer(jobs) {   // jobs: [{ slot, patch, expect, rekey }]
      const risky = jobs.filter((j) => j.rekey && ((Number(j.slot.ex.P) || 0) > 0 || st.marks.get(detailKey(j.slot.ex))));
      const msg = `Przepisać dane ze szczegółospisu do Listy detali: ${jobs.length} poz.?` +
        (risky.length ? `\n\nUwaga: ${risky.length} z nich ma zarejestrowane sztuki albo zatwierdzenie, a zmienia się komis / nr rysunku / nr poz. / komplet – zmieni się kod QR; wpisy Rejestru detali i wydrukowane etykiety ze starymi danymi przestaną pasować do tej pozycji.` : '');
      if (!(await confirmBox('Przepisać ponownie?', msg, 'Przepisz'))) return;
      let done = 0, failure = null;
      for (const j of jobs) {
        const r = rowOf(j.slot.ex);
        if (!r) { failure = 'Nie znaleziono wiersza w Liście detali – odśwież listę.'; break; }
        const oldKey = detailKey(j.slot.ex), newKey = detailKey({ ...j.slot.ex, ...j.patch });
        try {
          await api('mp_updateDetail', [{ row: r.row, patch: j.patch, expect: j.expect }]);
          done++;
          if (newKey !== oldKey) {   // klucz detalu zmienił się: przenieś zapisane dopasowanie, ręczne przypisanie i zatwierdzenie
            const link = savedLinks.get(oldKey);
            if (link) { try { await saveSpecLinks(new Map([[newKey, link]]), [oldKey], user); savedLinks.delete(oldKey); savedLinks.set(newKey, link); } catch { /* dopasowanie można zapisać ponownie */ } }
            for (const [k, v] of [...manual]) if (v === oldKey) manual.set(k, newKey);
            const mk = st.marks.get(oldKey);
            if (mk) { try { await setMark(newKey, true, user); await setMark(oldKey, false, user); } catch { /* zatwierdzenie zostaje przy starym kluczu */ } }
          }
        } catch (e) { failure = `${r.row}: ${e.message || e}`; break; }
      }
      await load();
      if (specStop) specStop.refresh();
      if (failure) toast(`Przepisano: ${done}. Błąd (wiersz ${failure})`, 'error'); else toast(`Przepisano ponownie: ${done} poz. Listy detali.`);
    }
    // okno porównania i wyboru pól; [slots] – dopasowane wiersze (jeden – po kliknięciu ✓, wiele – „⟳ Przepisz ponownie”)
    function retransferDialog(slots, single = null) {
      const want = new Set(DD.DRAFT_FIELDS.filter((f) => f !== 'komplet'));
      const pick = new Set();
      const body = h('div', {}), note = h('div', { class: 'muted', style: { margin: '4px 0' } });
      const jobsOf = () => slots.map((sl) => ({ slot: sl, ...retransferPatch(sl.ex, itemFields.get(sl.key), [...want]) })).filter((j) => j.diffs.length);
      let jobs = [];
      const fieldBoxes = h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '10px', margin: '4px 0' } }, h('b', {}, 'Przepisz pola:'),
        ...DD.DRAFT_FIELDS.map((f) => h('label', {}, h('input', { type: 'checkbox', checked: want.has(f), onchange: (e) => { if (e.target.checked) want.add(f); else want.delete(f); paint(); } }), ' ' + FIELD_LABEL[f])));
      const go = h('button', { class: 'btn primary', onclick: async () => { const sel = jobs.filter((j) => pick.has(j.slot.key)); if (!sel.length) return; m.close(); await retransfer(sel); } }, '⟳ Przepisz');
      const paint = () => {
        const before = new Set(jobs.map((j) => j.slot.key)); jobs = jobsOf();
        for (const j of jobs) if (!before.has(j.slot.key)) pick.add(j.slot.key);
        clear(body);
        if (!jobs.length) body.append(h('p', { class: 'muted' }, 'Brak różnic w wybranych polach – dane w Liście detali zgadzają się ze szczegółospisem.'));
        else body.append(h('div', { class: 'table-wrap', style: { maxHeight: '50vh' } }, h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Detal (Lista detali)'), h('th', {}, 'Zmiany: było → będzie'))),
          h('tbody', {}, ...jobs.map((j) => h('tr', {},
            h('td', {}, h('input', { type: 'checkbox', checked: pick.has(j.slot.key), onchange: (e) => { if (e.target.checked) pick.add(j.slot.key); else pick.delete(j.slot.key); count(); } })),
            h('td', {}, `${j.slot.ex.B ?? ''} · ${j.slot.ex.D ?? ''} · poz. ${j.slot.ex.E ?? ''} · kpl ${j.slot.ex.F ?? ''}` + ((Number(j.slot.ex.P) || 0) > 0 ? ` · zrobione ${j.slot.ex.P}` : '')),
            h('td', {}, ...j.diffs.map((d) => h('div', {}, h('b', {}, FIELD_LABEL[d.f] + ': '), h('span', { style: { color: '#a00', textDecoration: 'line-through' } }, d.from || '(puste)'), ' → ', h('span', { style: { color: '#060' } }, d.to))))))))));
        count();
      };
      const count = () => { const n = jobs.filter((j) => pick.has(j.slot.key)).length; go.textContent = `⟳ Przepisz (${n})`; go.disabled = !n; note.textContent = 'Wartości ze szczegółospisu wg „Zapis do bazy”; puste pola szczegółospisu niczego nie zmieniają. Zapis od razu w bazie (Lista detali).'; };
      const extra = single ? [
        h('button', { class: 'btn danger', style: { marginRight: 'auto' }, title: single.how === 'saved' ? 'Usuwa zapisane dopasowanie' : 'Odłącza – detal wraca na koniec grupy komisu, wiersz można przeciągnąć na właściwy detal', onclick: async () => { if (await unpair(single)) m.close(); } }, '✂ Odłącz dopasowanie'),
      ] : [];
      const head = single ? h('p', { class: 'muted' }, `Dopasowanie: ${{ saved: 'zapisane w bazie', manual: 'ręczne (przeciągnięte, do zapisu)', auto: 'automatyczne (do zapisu)' }[single.how] || ''}. Błędne dopasowanie: odłącz albo przeciągnij wiersz szczegółospisu na właściwy detal.`) : null;
      const m = modal(single ? 'Detal ↔ wiersz szczegółospisu' : 'Przepisz ponownie do Listy detali', h('div', {}, head, fieldBoxes, note, body,
        h('div', { class: 'actions' }, ...extra, h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'), go)), { wide: true });
      paint();
    }
    const onPairClick = (slot) => retransferDialog([slot], slot);
    const sRe = h('button', { class: 'btn small', title: 'Porównuje dopasowane detale z Listy detali z wierszami szczegółospisu i przepisuje wybrane pola ponownie (np. po błędnym przepisaniu)', onclick: () => {
      const list = lastSlots.filter((x) => x.key && x.ex);
      if (!list.length) { toast('Brak dopasowanych detali w widoku.'); return; }
      retransferDialog(list);
    } }, '⟳ Przepisz ponownie');
    const tools = h('span', { slot: 'tools', style: { display: 'inline-flex', gap: '6px', alignItems: 'center' } }, sLinks, sRe, sClear, sSend, sstatus);
    const onArrow = async ({ key, fields }) => {
      const o = objOf(key);
      const same = DD.DRAFT_FIELDS.every((f) => String(o[f] ?? '') === String(fields[f] ?? ''));
      if (same) return;
      if (!DD.isBlankRow(o) && !(await confirmBox('Utworzyć pozycję na nowo?', 'Ta pozycja jest już wypełniona. Zastąpić ją danymi ze szczegółospisu?', 'Zastąp'))) return;
      Object.assign(o, DD.blankRow(), fields); keep(o); sgrid.repaint(); paintS(); if (specStop) specStop.marks();
    };
    const specView = (on) => {
      for (const x of tableView) x.style.display = on ? 'none' : '';
      if (specHost) specHost.parentElement.style.display = on ? 'flex' : 'none';
      title.textContent = on ? 'Dodaj detale – Szczegółospisy (← tworzy pozycję; szczegółospis tylko do odczytu)' : 'Dodaj detale do listy';
      Object.assign(m.root.style, on ? { position: 'fixed', inset: '6px', width: 'auto', maxWidth: 'none', maxHeight: 'none', display: 'flex', flexDirection: 'column' }
        : { position: '', inset: '', width: '1100px', maxWidth: '94vw', maxHeight: '', display: '', flexDirection: '' });
    };
    const specBtn = h('button', { class: 'btn', style: { marginRight: 'auto' }, title: 'Szczegółospisy zleceń (pliki Excel, tylko odczyt) obok tabeli pozycji – strzałka ← tworzy pozycję z wiersza', onclick: async () => {
      if (!specHost) {
        specHost = h('div', { style: { flex: '1', minHeight: '0' } }, tools, left);
        m.root.append(h('div', { style: { display: 'flex', flexDirection: 'column', flex: '1', minHeight: '0' } }, specHost));
        drawS();
        savedLinks = await loadSpecLinks().catch(() => new Map());   // bez reguł / uprawnień – bez zapisanych dopasowań
        const addOn = !!canList && can('addDetails', canList), baseOn = can('specBase', addOn, 'view');
        const specAcc = { base: baseOn, edit: can('specBaseEdit', baseOn), folder: can('specFolder', baseOn, 'view'), publish: can('specPublish', addOn && acc.level === 'god') };
        specStop = await mountSzczegolospis(specHost, {
          onBack: () => specView(false),
          onRows: (slots) => { exMemo = new WeakMap(); srows = slots.map((x) => (x.ex ? exCache(x.ex) : objOf(x.key))); drawS(); },
          onArrow, onPair, onUnpair, onPairClick,
          // wartość kolumny lewej tabeli dla wiersza (filtr ▾): pozycja albo detal z Listy detali
          leftValue: (sl, f) => { const o = sl.ex ? exCache(sl.ex) : sl.key ? objOf(sl.key) : null; return o ? String(o[f] ?? '') : ''; },
          arrange: (items) => { for (const it of items) itemFields.set(it.key, it.fields); lastSlots = arrangeWithList(items, st.calc.dlist || [], { listKey: detailKey, saved: savedLinks, manual, reject: rejected }); paintLinks(); return lastSlots; },
          state: (k) => (sdraft[k] ? 'draft' : ''),
          onScroll: (t) => { if (Math.abs(left.scrollTop - t) > 1) { syncing = true; left.scrollTop = t; } },
          shared: { canPublish: specAcc.publish, load: loadSpecCfg, save: (cfg) => saveSpecCfg(cfg, user) },
          access: specAcc,   // okno „🗄 Baza szczegółospisów”: wejście, aktualizacja / ustawienia, wybór folderu (tabela uprawnień, sekcja Mistrz)
        });
        drawS();   // nagłówki z ▾ (filtr kolumny) – po zamontowaniu szczegółospisu
      }
      specView(true);
    } }, '🔎 Szczegółospisy');
    m.root.querySelector('.actions').prepend(specBtn);
    draw2();
  }

  /** PPM na wierszu Listy detali: pytanie o edycję, potem okno edycji tego jednego wiersza (zapis przez API mp_updateDetail z kontrolą poprzedniej wartości). */
  async function editRow(row) {
    const v = row.v;
    if (!(await confirmBox('Edycja wiersza', `Edytować wiersz ${row.row} Listy detali?\nKomis: ${v.B ?? ''}  ·  rysunek: ${v.D ?? ''}  ·  poz.: ${v.E ?? ''}  ·  komplet: ${v.F ?? ''}`, 'Edytuj'))) return;
    const fields = [['B', 'Komis'], ['C', 'Nazwa elementu'], ['D', 'Nr rysunku'], ['E', 'Nr poz.'], ['F', 'Komplet'], ['G', 'Ilość zlecona (szt x kpl)'], ['O', 'Uwagi']];
    const inputs = Object.fromEntries(fields.map(([c]) => [c, h('input', { type: 'text', value: String(v[c] ?? ''), style: { width: '100%' } })]));
    const err = h('div', { class: 'err' });
    let m;
    const save = h('button', { class: 'btn primary', onclick: async () => {
      const patch = {}, expect = {};
      for (const [c] of fields) { const now = inputs[c].value.trim(), before = String(v[c] ?? '').trim(); if (now !== before) { patch[c] = now; expect[c] = before; } }
      if (!Object.keys(patch).length) { m.close(); return; }
      save.disabled = true; err.textContent = '';
      try { const r = await api('mp_updateDetail', [{ row: row.row, patch, expect }]); m.close(); toast((r && r.message) || 'Zapisano zmiany.'); await load(); }
      catch (e) { save.disabled = false; err.textContent = 'Nie zapisano: ' + (e.message || e); }
    } }, 'Zapisz zmiany');
    m = modal(`Edycja wiersza ${row.row} – Lista detali`, h('div', {}, ...fields.map(([c, label]) => h('label', { class: 'f', style: { display: 'block', margin: '4px 0' } }, h('div', { class: 'muted' }, label), inputs[c])),
      err, h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'), save)), { wide: true });
  }
  // usuwanie wierszy z bazy – tylko GOD (porządki po testach): zaznacz wiersze (pole w kolumnie „wiersz”) i „Usuń zaznaczone”
  const isGod = !!acc.import && can('deleteRows', acc.import);
  const delBtn = h('button', { class: 'btn small danger', style: { display: 'none' }, title: 'Usuwa zaznaczone wiersze z bazy (bez śladu zmiany; arkusz Google się nie zmienia) – tylko GOD', onclick: () => deleteSelected() }, '🗑 Usuń zaznaczone');
  async function deleteSelected() {
    const sh = M.sheetByKey(st.tab) || M.SHEETS[0], src = st.data[sh.key] || [], pick = src.filter((x) => st.sel.has(x.row));
    if (!isGod || !pick.length) return;
    if (!(await confirmBox('Usuń z bazy', `Usunąć z bazy zakładki „${sh.name}” zaznaczone wiersze: ${pick.length}?\nNie zostanie żaden ślad zmiany, a arkusz Google się nie zmieni (kolejny import z arkusza je przywróci).`, 'Usuń'))) return;
    try {
      const n = await deleteMistrzRows(pick.map((x) => ({ doc: x.doc, row: x.row })));
      st.data[sh.key] = src.filter((x) => !st.sel.has(x.row));
      // usunięte wpisy Rejestru detali: „szt zrobione” (P) tych pozycji Listy detali liczy się od nowa z pozostałych wpisów
      let upd = 0, updErr = '';
      if (sh.key === 'dreg') {
        const changed = M.recountAfterRegDelete(st.data.dlist || [], st.data.dreg || [], pick);
        if (changed.length) {
          try { upd = await updateMistrzRows(changed); const by = new Map(changed.map((x) => [x.row, x])); st.data.dlist = (st.data.dlist || []).map((x) => by.get(x.row) || x); }
          catch (e) { updErr = e.message || String(e); }
        }
      }
      st.calc = M.computeAll(st.data); st.sel = new Set();
      toast(`Usunięto wierszy: ${n}` + (upd ? `. Zaktualizowano sztuki zrobione w Liście detali: ${upd}` : '') + (updErr ? `. Nie zaktualizowano sztuk w Liście detali (${updErr}) – użyj „Przelicz sztuki”.` : ''), updErr ? 'error' : undefined); draw();
    } catch (e) { toast('Nie usunięto: ' + (e.code === 'permission-denied' ? 'brak uprawnień (reguły Firestore: mp_rows)' : e.message || e), 'error'); }
  }
  // archiwizacja dokumentów (Rejestr dokumentacji → Ar. dok, ich operacje → Archiwum operacji) i przywracanie z archiwum – MASTER, GOD
  const canArch = !!acc.manage && can('archiveDocs', acc.manage);
  const archBtn = h('button', { class: 'btn small', style: { display: 'none' }, title: 'Przenosi zaznaczone dokumenty do Archiwum dokumentacji (Ar. dok), a wszystkie ich operacje – do Archiwum operacji', onclick: () => moveDocs(true) }, '📦 Archiwizuj');
  const restoreBtn = h('button', { class: 'btn small', style: { display: 'none' }, title: 'Przywraca zaznaczone dokumenty do Rejestru dokumentacji, a ich operacje z Archiwum operacji – do Rejestru operacji', onclick: () => moveDocs(false) }, '↩ Przywróć z archiwum');
  const archTab = () => canArch && (st.tab === 'docs' || st.tab === 'docsArch');
  function drawArchBtns() {
    const n = st.sel.size;
    archBtn.style.display = canArch && st.tab === 'docs' && n ? '' : 'none'; archBtn.textContent = `📦 Archiwizuj zaznaczone (${n})`;
    restoreBtn.style.display = canArch && st.tab === 'docsArch' && n ? '' : 'none'; restoreBtn.textContent = `↩ Przywróć z archiwum (${n})`;
  }
  const docLine = (d) => `• ${d.C ?? ''} · dok ${d.D ?? ''}${d.F ? ' · ' + String(d.F).slice(0, 40) : ''} · ${d.K || '0 / ' + (d.I ?? '')}`;
  const listLines = (arr, max = 15) => arr.slice(0, max).join('\n') + (arr.length > max ? `\n… i jeszcze ${arr.length - max}` : '');
  /**
   * Archiwizacja zaznaczonych dokumentów ([toArchive]) albo przywrócenie ich z archiwum: dane wczytane od nowa (skaner mógł coś dopisać), informacja
   * i pytanie o kontynuację; przy archiwizacji dokumentu z nieodbitymi operacjami – drugie ostrzeżenie z listą braków. Zapis w bazie – wszystko albo nic.
   */
  async function moveDocs(toArchive) {
    if (!canArch || !st.sel.size) return;
    const from = toArchive ? 'docs' : 'docsArch', before = new Map((st.data[from] || []).filter((x) => st.sel.has(x.row)).map((x) => [x.row, M.eq(x.v.C) + '|' + M.eq(x.v.D)]));
    let fresh;
    try { fresh = await loadMistrz(); } catch (e) { toast('Nie wczytano danych z bazy: ' + (e.message || e), 'error'); return; }
    const changed = [...before].filter(([row, k]) => { const x = (fresh.data[from] || []).find((r) => r.row === row); return !x || M.eq(x.v.C) + '|' + M.eq(x.v.D) !== k; });
    if (changed.length) { toast('Dane w bazie zmieniły się od wczytania – odświeżam. Zaznacz dokumenty ponownie.', 'error'); st.sel = new Set(); await load(); return; }
    const moves = M.docMoves(fresh.data, [...before.keys()], toArchive);
    const docRows = moves[0].rows, opRows = moves[1].rows;
    if (!docRows.length) return;
    const calc = M.computeDocs(docRows, fresh.data.ops || [], fresh.data.opsArch || []);
    if (toArchive) {
      if (!(await confirmBox('Archiwizacja dokumentacji', `Przenieść do archiwum dokumenty: ${docRows.length}?\n\n${listLines(calc.map(docLine))}\n\n`
        + `• dokumenty trafią do zakładki „Archiwum rejestru dokumentacji” (Ar. dok),\n• ich operacje (wpisów: ${opRows.length}) – z Rejestru operacji do „Archiwum rejestru operacji”.\n`
        + 'Skaner dalej widzi zarchiwizowane operacje (można je dokończyć); dokument da się przywrócić przyciskiem „Przywróć z archiwum” w Ar. dok.\n\nKontynuować?', 'Dalej'))) return;
      const lacking = calc.filter((d) => M.docGapsText(d));
      if (lacking.length && !(await confirmBox('UWAGA – nie wszystkie operacje są odbite', `Dokumenty z brakami operacji: ${lacking.length} z ${calc.length}.\n\n`
        + listLines(lacking.map((d) => `• ${d.C ?? ''} · dok ${d.D ?? ''} (${d.K || '0 / ' + (d.I ?? '')})\n   ${M.docGapsText(d)}`), 12)
        + '\n\nCzy na pewno archiwizować także te dokumenty mimo nieodbitych operacji?', 'Archiwizuj mimo braków'))) return;
    } else {
      if (!(await confirmBox('Przywrócenie z archiwum', `Przywrócić z archiwum dokumenty: ${docRows.length}?\n\n${listLines(calc.map(docLine))}\n\n`
        + `• dokumenty wrócą do Rejestru dokumentacji,\n• ich operacje (wpisów: ${opRows.length}) – z Archiwum operacji do Rejestru operacji.`
        + '\n\nKontynuować?', 'Przywróć'))) return;
    }
    // duplikaty: dokument (komis + nr dok) albo operacja (te same dane we wszystkich kolumnach) już jest w zakładce docelowej – informacja i osobne potwierdzenie
    const dups = M.moveDups(fresh.data, moves);
    if (dups.length) {
      const name = (k) => M.sheetByKey(k).name;
      const line = (d) => d.to === 'docs' || d.to === 'docsArch' ? `• ${name(d.to)}: ${d.v.C ?? ''} · dok ${d.v.D ?? ''}${d.existing ? ` (już jest: ${d.existing})` : ' (powtarza się wśród przenoszonych)'}`
        : `• ${name(d.to)}: ${d.v.C ?? ''} · Ktk ${d.v.D ?? ''} · oper. ${d.v.E ?? ''} · ${d.v.I ?? ''} · ${M.display(d.v.A)} ${M.display(d.v.B)}${d.existing ? ` (już jest: ${d.existing})` : ' (powtarza się)'}`;
      if (!(await confirmBox(toArchive ? 'UWAGA – duplikaty w archiwum' : 'UWAGA – duplikaty w rejestrze', `Po ${toArchive ? 'archiwizacji' : 'przywróceniu'} powstaną duplikaty: ${dups.length}.\n\n${listLines(dups.map(line), 12)}\n\n`
        + 'Istniejące wpisy NIE zostaną zastąpione – przenoszone wiersze zostaną dopisane obok nich (będą podwójnie). Duplikaty widać potem w zakładce („⚠ Duplikaty”).\n\nZapisać mimo duplikatów?', 'Zapisz mimo duplikatów'))) return;
    }
    const wait = modal(toArchive ? 'Archiwizacja dokumentacji' : 'Przywrócenie z archiwum', h('p', {}, 'Zapis w bazie…'), { sticky: true });
    try {
      await applyMove(M.planMove(fresh.data, fresh.meta, moves));
      wait.close(); st.sel = new Set();
      toast((toArchive ? `Zarchiwizowano dokumenty: ${docRows.length}, operacje: ${opRows.length}` : `Przywrócono dokumenty: ${docRows.length}, operacje: ${opRows.length}`) + (dups.length ? ` · duplikaty: ${dups.length}` : ''), dups.length ? 'error' : undefined);
      await load();
    } catch (e) {
      wait.close();
      toast('Nie zapisano: ' + (e.code === 'permission-denied' ? 'brak uprawnień (reguły Firestore: mp_rows – od MASTER)' : e.message || e), 'error');
      if (e.code === 'changed') { st.sel = new Set(); await load(); }
    }
  }
  const addBtn = h('button', { class: 'btn small primary', style: { display: 'none' }, title: 'Dodaj pozycje do Listy detali (tabela jak w „Dodaj zakupy”)', onclick: addDialog }, '+ Dodaj detale');

  /** Przeliczenie „szt zrobione” w Liście detali z Rejestru detali (sztuki zlicza i zapisuje w bazie program; MASTER, GOD). */
  async function recount() {
    const wait = modal('Przeliczanie sztuk', h('p', {}, 'Liczenie sztuk zrobionych z Rejestru detali…'), { sticky: true });
    try { const r = await api('mp_recountDetails', [], { timeoutMs: 240000 }); wait.close(); toast((r && r.message) || 'Przeliczono.'); await load(); }
    catch (e) { wait.close(); toast('Przeliczanie nieudane: ' + (e.message || e), 'error'); }
  }
  const recountBtn = h('button', { class: 'btn small', style: { display: 'none' }, title: 'Przelicza „szt zrobione” w Liście detali z Rejestru detali i zapisuje w bazie (sztuki zapisują się też same przy każdej rejestracji detalu skanerem)', onclick: recount }, 'Przelicz sztuki');

  const drawTabsOnly = () => { delBtn.style.display = isGod && st.sel.size ? '' : 'none'; delBtn.textContent = `🗑 Usuń zaznaczone (${st.sel.size})`; drawArchBtns(); };
  function draw() {
    mem.save(memKey());
    recountBtn.style.display = acc.recount && st.tab === 'dlist' ? '' : 'none';
    addBtn.style.display = canList && can('addDetails', canList) && st.tab === 'dlist' ? '' : 'none';
    delBtn.style.display = isGod && st.sel.size ? '' : 'none'; delBtn.textContent = `🗑 Usuń zaznaczone (${st.sel.size})`;
    drawArchBtns();
    drawTabs();
    clear(body); clear(printSlot);
    const m = st.meta;
    if (st.error) { body.append(h('div', { class: 'err', style: { padding: '12px' } }, 'Błąd bazy Mistrza: ' + st.error)); return; }
    if (!st.loaded) { body.append(h('p', { class: 'muted', style: { padding: '12px' } }, 'Wczytywanie…')); return; }
    if (!m) {
      body.append(h('div', { style: { padding: '14px' } }, h('p', {}, 'Danych Mistrz PO nie ma jeszcze w bazie.'),
        acc.import ? h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => importTab() }, 'Import z arkusza'))
          : h('p', { class: 'muted' }, 'Import z arkusza robi administrator (GOD).')));
      return;
    }
    const sh = M.sheetByKey(st.tab) || M.SHEETS[0];
    const isList = sh.key === 'dlist' || sh.key === 'dlistArch';
    // Lista detali: dodatkowa kolumna programu – zatwierdzenie wypuszczenia dokumentu przez mistrza (kolumna N arkusza = potwierdzenie wydruku)
    const cols = M.sheetColumns(sh);
    if (isList) cols.splice(cols.findIndex((c) => c.key === 'H') + 1, 0, { key: '_appr', title: 'zatwierdzenie wypuszczenia', full: 'Zatwierdzenie wypuszczenia dokumentu przez mistrza (dane programu; kolumna N arkusza to potwierdzenie wydruku)', prog: true });
    const rows = st.calc[sh.key] || [], src = st.data[sh.key] || [];
    const mark = (i) => (isList ? st.marks.get(detailKey(rows[i])) : null);
    const markText = (m) => (m ? `✔ ${new Date(m.at).toLocaleDateString('pl-PL')}${m.by ? ' · ' + m.by.split('@')[0] : ''}` : '');
    const text = (i, c) => (c.key === '_appr' ? markText(mark(i)) : M.cellText(sh.key, c.key, rows[i][c.key]));
    let ids = rows.map((_, i) => i);
    // archiwa: duplikaty (dokument – ten sam komis + nr dok; operacja – te same dane) – informacja nad tabelą, numer wiersza na czerwono, filtr „tylko duplikaty”
    const dupSet = sh.archive && sh.key !== 'dlistArch' ? M.dupIndexes(sh.key, src) : new Set();
    if (!dupSet.size) st.dupOnly = false;
    if (st.dupOnly) ids = ids.filter((i) => dupSet.has(i));
    ids = visibleRows(ids, cols, st.filters, text);
    if (st.search.trim()) { const q = st.search.trim().toLowerCase(); ids = ids.filter((i) => cols.some((c) => text(i, c).toLowerCase().includes(q))); }
    if (st.sorts.length) ids = sortRows(ids, cols, st.sorts, text);
    const W = WIDTHS[sh.key] || {};
    const table = h('table', { class: 't', style: { fontSize: '12px', tableLayout: 'fixed', width: 'max-content' } });
    const colgroup = h('colgroup', {}, h('col', { style: { width: '44px' } }), ...cols.map((c) => h('col', { style: { width: (W[c.key] || 10) * 7 + 12 + 'px' } })));
    const sortMark = (k) => { const i = st.sorts.findIndex((x) => x.key === k); return i < 0 ? '' : (st.sorts[i].ascending ? ' ↑' : ' ↓'); };
    const thL = h('tr', {}, h('th', { style: { top: 0, fontSize: '10px', color: '#666' } }, ''), ...cols.map((c) => h('th', { style: { top: 0, fontSize: '10px', color: '#666', fontWeight: 400, height: '16px', padding: '0 4px' } }, c.prog ? 'program' : c.key)));
    const showSel = isGod || isList || archTab();   // … i Rejestr dokumentacji / Ar. dok – do archiwizacji i przywracania   // pole wyboru: GOD – do usuwania wierszy, Lista detali – także do wydruku (zaznaczone dochodzą do niezatwierdzonych)
    const allOn = ids.length > 0 && ids.every((i) => st.sel.has(src[i].row));
    const thT = h('tr', {}, h('th', { title: showSel ? 'Numer wiersza w arkuszu; pole – zaznacz / odznacz wszystkie widoczne' + (isList ? ' (do wydruku)' : '') + (archTab() ? (st.tab === 'docs' ? ' (do archiwizacji)' : ' (do przywrócenia)') : '') + (isGod ? ' (GOD: do usunięcia)' : '') : 'Numer wiersza w arkuszu', style: { top: '17px' } }, showSel ? h('input', { type: 'checkbox', checked: allOn, style: { marginRight: '3px' }, onchange: (e) => { for (const i of ids) { if (e.target.checked) st.sel.add(src[i].row); else st.sel.delete(src[i].row); } draw(); } }) : null, 'wiersz'), ...cols.map((c) => h('th', {
      class: 'click' + (st.filters[c.key] ? ' filtered' : ''), title: c.full + ' – kliknij: filtr i sortowanie',
      style: { top: '17px', whiteSpace: 'normal', lineHeight: 1.15, background: c.calc ? '#dfe8f7' : c.prog ? '#fff2cc' : '', fontStyle: c.calc ? 'italic' : 'normal' },
      onclick: () => openFilter(c, cols, rows.map((_, i) => i), text) }, (c.calc ? 'ƒ ' : '') + c.title + sortMark(c.key))));
    const tbody = h('tbody', {});
    const isOps = sh.key === 'ops' || sh.key === 'opsArch', isDocs = sh.key === 'docs' || sh.key === 'docsArch';
    const openAnalysis = (r) => {
      const at = [M.cellText(sh.key, 'A', r.A), M.cellText(sh.key, 'B', r.B)].filter(Boolean).join(' ');
      if (isOps) openEventDialog({ kind: 'ops', ref: { C: r.C, D: r.D, E: r.E, I: r.I, H: r.H }, at, who: String(r.H ?? ''), what: `Operacja ${r.E} ${r.I} – ${r.C} ${r.D}` }, { guide: searchAccess(ctx.user).ktk });
      else openEventDialog({ kind: 'docs', ref: { C: r.C, D: r.D }, at, who: String(r.J ?? ''), what: `Dokument ${r.E || ''} ${r.F || ''} – ${r.C}`.replace(/\s+/g, ' ') }, { guide: searchAccess(ctx.user).ktk });
    };
    // kolor luki w numerach operacji (magenta) porównuje z wierszem WIDOCZNYM pod spodem – jak arkusz Google, w którym dane są posortowane;
    // dawniej: następny wiersz w kolejności bazy – przy sortowaniu / filtrze w programie kolor trafiał w złe miejsca
    const shownIds = ids.slice(0, st.shown);
    for (let p = 0; p < shownIds.length; p++) {
      const i = shownIds[p], r = rows[i], next = p + 1 < ids.length ? rows[ids[p + 1]] : null;
      // operacja przewodnika bez zarejestrowanej dokumentacji (postęp „Brak dokumentu”) – cały wiersz miga; tylko dla CLERIK, MASTER i GOD
      const noDoc = sh.key === 'ops' && r.M === 'Brak dokumentu' && ['clerik', 'master', 'god'].includes(acc.level);
      // Rejestr / Archiwum operacji i dokumentacji: kliknięcie wiersza – analiza (okno jak w Tablicy, views/boardEvent.js) z „🔎 Znajdź w przewodniku”
      const anal = isOps || isDocs ? (ev) => { if (ev.target.closest('input,button,a,select')) return; openAnalysis(r); } : undefined;
      tbody.append(h('tr', { class: (noDoc ? 'nodoc-blink' : '') + (anal ? ' click' : ''), onclick: anal, title: noDoc ? 'NIE ZAREJESTROWANO DOKUMENTACJI tego przewodnika' : canList && sh.key === 'dlist' ? 'PPM – edycja wiersza' : anal ? 'Kliknij – analiza ' + (isOps ? 'operacji' : 'dokumentu') + ' (historia, czasy, przewodnik)' : '', oncontextmenu: canList && sh.key === 'dlist' ? (e) => { e.preventDefault(); editRow(src[i]); } : undefined },
        h('td', { title: dupSet.has(i) ? 'Duplikat w archiwum' : '', style: { color: dupSet.has(i) ? '#b00000' : '#888', background: dupSet.has(i) ? '#ffd6d6' : '', fontSize: '10px', whiteSpace: 'nowrap' } }, showSel ? h('input', { type: 'checkbox', checked: st.sel.has(src[i].row), style: { marginRight: '3px' }, onchange: (e) => { if (e.target.checked) st.sel.add(src[i].row); else st.sel.delete(src[i].row); drawTabsOnly(); } }) : null, String(src[i].row)), ...cols.map((c) => {
        const col = M.cellColor(sh.key, r, c.key, next), t = text(i, c);
        // kod QR: przy detalach niezatwierdzonych – obraz kodu; zatwierdzone – przycisk „QR” (kliknięcie – duży kod)
        if (c.key === 'H' && isList) {
          if (!t) return h('td', {});
          if (!can('qr', true, 'view')) return h('td', {}, '');
          if (mark(i)) return h('td', {}, h('button', { class: 'btn small', style: { padding: '0 6px', fontSize: '11px' }, title: t, onclick: () => qrDialog(t) }, 'QR'));
          const box = h('div', { title: t + ' – kliknij: powiększ', style: { cursor: 'zoom-in', width: '46px', height: '46px', margin: '0 auto' }, onclick: () => qrDialog(t) });
          box.innerHTML = qrSvg(t, { px: 46, border: 1 });
          return h('td', { style: { padding: '1px', background: '#fff' } }, box);
        }
        if (c.key === '_appr') {
          const m = mark(i), key = detailKey(r);
          if (!acc.marks) return h('td', { class: 'left', style: { background: m ? '#d9ead3' : '' } }, t);
          return h('td', { class: 'left', style: { background: m ? '#d9ead3' : '', padding: '1px 4px' } }, m
            ? h('span', {}, t + ' ', h('button', { class: 'btn small', style: { padding: '0 4px', fontSize: '10px' }, title: 'Cofnij zatwierdzenie', onclick: () => toggleMark(key, false) }, '✕'))
            : h('button', { class: 'btn small', style: { padding: '0 6px', fontSize: '11px' }, title: 'Zatwierdź wypuszczenie dokumentu', onclick: () => toggleMark(key, true) }, 'Zatwierdź'));
        }
        // dokument: podpowiedź z brakami operacji (np. „Brak operacji: 20, 40-80”) w kolumnie Status; znak ostrzegawczy (pominięta operacja w środku) – w kolumnie „nazwa”
        if ((c.key === 'K' || c.key === 'F') && (sh.key === 'docs' || sh.key === 'docsArch')) {
          const gaps = M.docGapsText(r), hole = c.key === 'F' && M.docHasHole(r);
          return h('td', { class: 'left', title: c.key === 'K' ? gaps || 'Wszystkie operacje zakończone' : (hole ? 'Pominięte operacje – ' + gaps + '\n' : '') + t, style: { background: col ? col[0] : (c.calc ? '#f6f8fc' : ''), color: col && col[1] ? col[1] : '', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '1px 4px' } },
            hole ? warnIcon(13) : null, t);
        }
        // numer operacji: „!” – brak operacji startowej (10), fioletowy kwadracik – pominięte operacje przed tą (oznaczenia z rejestru i archiwum)
        if (c.key === 'E' && (sh.key === 'ops' || sh.key === 'opsArch') && (r._noStart || r._late || (r._skip && r._skip.length))) {
          return h('td', { title: M.opMarksText({ noStart: r._noStart, skip: r._skip, late: r._late }), style: { background: col ? col[0] : '', color: col && col[1] ? col[1] : '', whiteSpace: 'nowrap', padding: '1px 4px', paddingLeft: r._skip && r._skip.length ? '14px' : '4px', position: 'relative' } },
            opMarkEls(r._noStart, r._skip, r._late), t);
        }
        return h('td', { class: typeof r[c.key] === 'number' ? '' : 'left', title: t.length > 18 ? t : '', style: { background: col ? col[0] : (c.calc ? '#f6f8fc' : ''), color: col && col[1] ? col[1] : '',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '1px 4px' } }, t);
      })));
    }
    table.append(colgroup, h('thead', {}, thL, thT), tbody);
    if (dupSet.size) body.append(h('div', { style: { background: '#ffd6d6', color: '#7a0000', padding: '4px 8px', fontSize: '12px', display: 'flex', gap: '10px', alignItems: 'center' } },
      h('b', {}, `⚠ Duplikaty w zakładce „${sh.name}”: ${dupSet.size} wierszy`), h('span', {}, sh.key === 'docsArch' ? '(ten sam komis i nr dok)' : '(te same dane we wszystkich kolumnach)'),
      h('button', { class: 'btn small', onclick: () => { st.dupOnly = !st.dupOnly; st.shown = PAGE; draw(); } }, st.dupOnly ? 'Pokaż wszystkie' : 'Pokaż tylko duplikaty')));
    body.append(table);
    clear(printSlot);
    if (isList && acc.print) printSlot.append(h('button', { class: 'btn small primary', title: 'Wydruk A4 jak karta DETALE arkusza – z kodami QR czytelnymi dla telefonu', onclick: () => printDialog(sh, ids) }, 'Drukuj detale (A4)…'));
    const more = ids.length > st.shown;
    body.append(h('div', { class: 'row', style: { padding: '6px', gap: '10px' } }, h('span', { class: 'muted' }, `Wierszy: ${ids.length}${ids.length !== rows.length ? ' z ' + rows.length : ''}`),
      more ? h('button', { class: 'btn small', onclick: () => { st.shown += PAGE; draw(); } }, `Pokaż kolejne (${Math.min(PAGE, ids.length - st.shown)})`) : null,
      more ? h('button', { class: 'btn small', onclick: () => { st.shown = ids.length; draw(); } }, 'Pokaż wszystkie') : null));
  }

  function openFilter(c, cols, all, text) {
    const cur = st.sorts.find((x) => x.key === c.key);
    columnFilterDialog({ title: `${c.key}: ${c.title}`, options: filterOptions(all, cols, st.filters, text, c), activeFilter: st.filters[c.key], activeSort: cur ? cur.ascending : null,
      onApply: (filter, sort) => {
        if (filter) st.filters[c.key] = filter; else delete st.filters[c.key];
        st.sorts = st.sorts.filter((x) => x.key !== c.key); if (sort !== null) st.sorts.unshift({ key: c.key, ascending: sort });
        st.shown = PAGE; draw();
      } });
  }

  async function toggleMark(key, on) {
    try { await setMark(key, on, user); if (on) st.marks.set(key, { by: user, at: Date.now() }); else st.marks.delete(key); draw(); }
    catch (e) { toast('Nie zapisano zatwierdzenia: ' + (e.code === 'permission-denied' ? 'brak uprawnień (reguły Firestore: mp_marks)' : e.message || e), 'error'); }
  }

  /**
   * Wydruk A4 Listy detali (kody QR czytelne dla telefonu): drukowane są **niezatwierdzone** (bez zatwierdzenia wypuszczenia, wśród widocznych po filtrach) **oraz zaznaczone**
   * polem w kolumnie „wiersz” – lista jest sumą obu zbiorów (bez powtórzeń), potem drukarka albo PDF.
   */
  function printDialog(sh, ids) {
    const rows = st.calc[sh.key] || [], src = st.data[sh.key] || [];
    const unapproved = ids.filter((i) => !st.marks.get(detailKey(rows[i])));
    const picked = rows.map((_, i) => i).filter((i) => src[i] && st.sel.has(src[i].row));
    const list = [...new Set([...unapproved, ...picked])].sort((a, b) => a - b);
    const run = async (pdf) => {
      const out = list.map((i) => rows[i]).filter((r) => r.H || r.C);
      if (!out.length) { toast('Brak wierszy do wydruku'); return; }
      const html = detailsPrintHtml(out, { sheetKey: sh.key, footer: `ZKS PO · ${sh.name} · ${new Date().toLocaleString('pl-PL')} · wierszy: ${out.length}` });
      m.close();
      const ok = pdf ? await window.zks.savePdf(html, { name: 'detale.pdf', pageSize: 'A4', landscape: false }) : await window.zks.printReport(html, { pageSize: 'A4', landscape: false });
      if (ok) toast(pdf ? 'Zapisano PDF' : 'Wysłano do drukarki');
    };
    const m = modal('Wydruk detali (A4)', h('div', {}, h('p', { class: 'muted' }, 'Kod QR na wydruku: 26 mm, czytelny dla telefonu. Kolumna N arkusza (potwierdzenie wydruku) nie zmienia się.'),
      h('p', { style: { margin: '6px 0' } }, 'Drukowane są ', h('b', {}, 'niezatwierdzone'), ` (${unapproved.length}) oraz `, h('b', {}, 'zaznaczone'), ` pola w kolumnie „wiersz” (${picked.length}).`),
      h('p', { style: { margin: '6px 0', fontWeight: 700 } }, `Razem do wydruku: ${list.length}`),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => run(true) }, 'Zapisz PDF…'), h('button', { class: 'btn primary', onclick: () => run(false) }, 'Drukuj…'), h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'))), { wide: true });
  }

  function qrDialog(code) {
    const img = h('div', { style: { width: '260px', height: '260px', margin: '0 auto' } }); img.innerHTML = qrSvg(code, { px: 260 });
    const m = modal('Kod QR detalu', h('div', {}, img, h('p', { class: 'muted' }, 'Treść kodu (jak w kolumnie H arkusza):'), h('pre', { style: { userSelect: 'text', whiteSpace: 'pre-wrap', fontSize: '14px' } }, code),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => { navigator.clipboard && navigator.clipboard.writeText(code); toast('Skopiowano'); } }, 'Kopiuj'), h('button', { class: 'btn primary', onclick: () => m.close() }, 'Zamknij'))));
  }

  el.style.display = 'flex'; el.style.flexDirection = 'column'; el.style.gap = '6px';
  el.append(h('div', { class: 'panel', style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
    h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, h('b', {}, 'Mistrz'), search, tabs,
      refreshBtn,
      addBtn, archBtn, restoreBtn, delBtn, printSlot,
      h('span', { class: 'grow' }),
      acc.settings || acc.import ? h('button', { class: 'btn small', title: 'Ustawienia Mistrza: importy z arkusza, eksporty do arkusza, przeliczanie sztuk', onclick: settingsDialog }, '⚙ Ustawienia') : null)),
    body);
  draw();
  load();
  // po powrocie do modułu trzymanego w tle przyciski główne Mistrza w nagłówku (ctx.nav2 powstaje od nowa) trzeba narysować ponownie
  // po powrocie (np. z Raportów przyciskiem „Archiwa”): zakładka wybrana w nagłówku innego modułu (mp.tab)
  return Object.assign(() => {}, { onShow: () => { const t = lsGet('mp.tab', st.tab); if (t !== st.tab && M.tabInMenu(t) && mistrzTabOn(ctx, t)) { switchTab(t); draw(); } else drawTabs(); } });
}
