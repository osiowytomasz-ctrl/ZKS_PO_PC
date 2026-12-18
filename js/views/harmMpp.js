// Przeglądarka plików MS Project (.mpp) w Harmonogramie. Wygląda i działa jak główny Harmonogram: z lewej tabela (lp., Z1–Z4, opis, start, czas, koniec…), z prawej oś czasu
// z paskami w tych samych wierszach (kolory stanowisk programu, święta, dziś), ten sam wybór interwału osi, skala, filtry kolumn, zwijanie poziomów i okno właściwości (prawy przycisk).
// Zależności z pliku są pokazane w języku programu: kolumny Z1–Z4 (numer poprzednika, a przy relacji RR/ZZ/RZ lub opóźnieniu dopisek „2.3 RR+2d”), kolumna Następniki,
// łączniki prostokątne ze strzałkami (niebieskie – poprzednicy zaznaczonego, zielone – następnicy, czerwone – ścieżka krytyczna) i pasek zależności zaznaczonego zadania.
// Tylko do odczytu – plik nie jest zapisywany w bazie. Czytnik: logic/mppReader.js, model: logic/mppModel.js.
import { h, clear, modal, toast, columnFilterDialog } from '../ui.js';
import { myViewsButton } from './myViews.js';
import { parseMpp } from '../logic/mppReader.js';
import { parseMspdi, isMspdi } from '../logic/mspdiReader.js';
import { buildSchedule, visibleTasks, linksFor, linkPoints, pathOf, chain, REL, REL_LONG, durText, lagText, inkOn } from '../logic/mppModel.js';
import { INTERVALS, intervalOf, buildCells, holidayMap, sampleLabel } from '../logic/harmAxis.js';
import { stationList } from '../logic/harmModel.js';
import { mergeSchedules, scheduleFromStore, detectKomis, storeFromResult } from '../logic/mppPortfolio.js';
import { DEFAULT_RULES, cleanRules, applyRules, compileRules, fileColor } from '../logic/mppRules.js';
import { saveDialog, loadDbDialog, rulesDialog, sha8 } from './mppFiles.js';
import { openMppFind } from './mppFind.js';   // 🔎 Szukaj w lokalizacji: pliki .mpp w katalogu (drzewo katalogów), wczytanie pojedynczo / katalogami
import { openMppSummary } from './mppSummaryView.js';   // podsumowanie operacji: jeden pasek na operację, nałożenie / mapa ciepła
import { loadMppSession, persistMppSession } from './mppSession.js';
import { visibleRows, filterOptions, sortRows } from '../logic/tableFilter.js';
import { localNow } from '../logic/harm.js';
import { mspdiXml, xlsxBytes, reportHtml as shareHtml, plDt } from '../logic/mppExport.js';
import { toBase64 } from '../logic/xlsx.js';

const LS = { sum: 'zks.mpp.sum', interval: 'zks.mpp.interval', scale: 'zks.mpp.scale', deps: 'zks.mpp.deps', resmap: 'zks.mpp.resmap', hide: 'zks.mpp.hide', base: 'zks.mpp.base', levels: 'zks.mpp.levels', rules: 'zks.mpp.rules', cmode: 'zks.mpp.cmode', colw: 'zks.mpp.colw', hideset: 'zks.mpp.hideset', anc: 'zks.mpp.anc', rowh: 'zks.mpp.rowh' };
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* brak pamięci */ } };
const CELL_W = 18, HOLIDAY_BG = '#800000', DONE_BAR = '#93c47d', HOUR = 3600000, DAY = 24 * HOUR;
const p2 = (n) => String(n).padStart(2, '0');
const fD = (ms) => (ms == null ? '' : `${p2(new Date(ms).getUTCDate())}.${p2(new Date(ms).getUTCMonth() + 1)}.${new Date(ms).getUTCFullYear()}`);
const fDH = (ms) => (ms == null ? '' : `${fD(ms)} ${p2(new Date(ms).getUTCHours())}`);
const fDT = (ms) => (ms == null ? '' : `${fD(ms)} ${p2(new Date(ms).getUTCHours())}:${p2(new Date(ms).getUTCMinutes())}`);
const num = (v, d = 1) => (v == null ? '' : String(Math.round(v * 10 ** d) / 10 ** d).replace('.', ','));
const DEPS = [['sel', 'Zaznaczonego'], ['chain', 'Cały łańcuch zaznaczonego'], ['all', 'Wszystkie'], ['none', 'Ukryte']];
const FLT = [['all', 'Wszystkie zadania'], ['crit', 'Krytyczne'], ['ms', 'Kamienie milowe'], ['late', 'Opóźnione'], ['prog', 'W toku'], ['todo', 'Nierozpoczęte'], ['done', 'Ukończone'], ['linked', 'Mające zależności']];
/** Kolumny jak w Harmonogramie programu (A.. = lp., Z1–Z4, opis, start, czas, koniec…) + dane z MS Project. */
export const MPP_COLS = [
  { key: 'lp', title: 'lp.', w: 92, text: true }, { key: 'z1', title: 'Z1', w: 76, group: 'z', pred: 0 }, { key: 'z2', title: 'Z2', w: 76, group: 'z', pred: 1 },
  { key: 'z3', title: 'Z3', w: 76, group: 'z', pred: 2 }, { key: 'z4', title: 'Z4', w: 76, group: 'z', pred: 3 },
  { key: 'file', title: 'Plik', w: 140, text: true }, { key: 'name', title: 'Opis operacji / nazwa zadania', w: 250, text: true }, { key: 'start', title: 'Start', w: 104, isDate: true }, { key: 'hours', title: 'Czas [h]', w: 40, vertical: true },
  { key: 'end', title: 'Koniec', w: 104, isDate: true }, { key: 'pct', title: '% wyk.', w: 36, vertical: true }, { key: 'station', title: 'Stan.', w: 62, text: true },
  { key: 'succ', title: 'Następniki', w: 150, text: true }, { key: 'slack', title: 'Zapas [d]', w: 38, vertical: true }, { key: 'id', title: 'ID MS Project', w: 52, vertical: true },
];
const DEFAULT_KEEP = new Set(['lp', 'z1', 'z2', 'z3', 'z4', 'file', 'start', 'end', 'station']);   // po „Ukryj dane” zostają zależności Z1–Z4, terminy i stanowisko
const relTint = { SS: '#e3eeff', FF: '#fff1c9', SF: '#fbe1f1' };

/** Otwiera przeglądarkę MPP w oknie na cały ekran. opts: { cfg – ustawienia Harmonogramu (stanowiska, święta), result/fileName – gotowy wynik czytnika (bez wskazywania pliku) } */
export function openMppViewer(appCtx, { cfg = null, result = null, fileName = '', schedFactory = null, extraTools = [], title = 'Przeglądarka MPP (MS Project)', onBuilt = null } = {}) {
  const st = {
    sched: null, res: null, fileName: '', files: [], rules: cleanRules(lsGet(LS.rules, null) || DEFAULT_RULES), cmode: lsGet(LS.cmode, 'auto'), ruleCounts: new Map(), stations: stationList(cfg), holidays: holidayMap(cfg && cfg.holidays), interval: lsGet(LS.interval, ''), scale: Number(lsGet(LS.scale, 1)) || 1, deps: lsGet(LS.deps, 'sel'),
    resMap: lsGet(LS.resmap, {}) || {}, q: '', flt: 'all', collapsed: new Set(), hiddenLevels: new Set(lsGet(LS.levels, []) || []), showBase: !!lsGet(LS.base, false), showSum: lsGet(LS.sum, true) !== false,
    compact: lsGet(LS.hide, null), hideSet: new Set(lsGet(LS.hideset, MPP_COLS.filter((c) => !DEFAULT_KEEP.has(c.key)).map((c) => c.key))), keepAnc: !!lsGet(LS.anc, false), filters: {}, sorts: [], sel: null, rows: [], geom: null, colWs: lsGet(LS.colw, {}) || {}, rowH: Number(lsGet(LS.rowh, 0)) || 0,
  };
  const segCache = new Map(); let sumIdx = null;   // skład pasków sumarycznych (liczony leniwie, czyszczony przy zmianie danych / kolorów)
  const root = h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, gap: '4px', position: 'relative' } });
  const m = modal('', root, { wide: true, sticky: true });   // klik poza oknem ani Esc nie zamykają – dane i tak są zapamiętywane (mppSession.js), zamyka przycisk „✕ Zamknij”
  m.root.classList.add('fs'); m.root.style.padding = '10px';
  const fileIn = h('input', { type: 'file', multiple: true, accept: '.mpp,.mpt,.xml', style: { display: 'none' }, onchange: (e) => { const fs = [...e.target.files]; if (fs.length) loadFiles(fs); e.target.value = ''; } });
  const body = h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto', position: 'relative', border: '1px solid #888', background: '#fff' } });
  const listStyle = { gap: '3px', fontSize: '12px', display: 'none', flexDirection: 'column', alignItems: 'stretch', minWidth: '420px' };
  const fileBar = h('div', { style: { ...listStyle } }), legendBar = h('div', { style: { ...listStyle } });
  const kpiBar = h('div', { style: { ...listStyle, minWidth: '300px' } });
  const selBar = h('div', { style: { display: 'none', border: '1px solid #bbb', background: '#f6f8fc', padding: '4px 8px', fontSize: '12px', maxHeight: '86px', overflow: 'auto' } });
  const bar = h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', alignItems: 'center' } }), head = h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', borderBottom: '1px solid #bbb', paddingBottom: '4px' } }), infoBar = h('div', { class: 'row', style: { gap: '6px', alignItems: 'center', display: 'none' } });
  root.append(head, bar, infoBar, selBar, body, fileIn);
  let measureCtx = null;
  const textW = (text, font, bold) => { try { measureCtx = measureCtx || document.createElement('canvas').getContext('2d'); measureCtx.font = `${bold ? '700 ' : ''}${font}px sans-serif`; return measureCtx.measureText(String(text)).width; } catch { return String(text).length * font * 0.6; } };
  const cols = () => MPP_COLS.filter((c) => !(st.compact && st.hideSet.has(c.key)));
  const val = (r, c) => {
    switch (c.key) {
      case 'lp': return r.lp; case 'file': return r.file ? String(r.file).replace(/\.(mpp|mpt|xml)$/i, '') : ''; case 'name': return r.name; case 'start': return fDH(r.start); case 'end': return fDH(r.end); case 'hours': return r.hours == null ? '' : num(r.hours);
      case 'pct': return String(r.pct); case 'station': return r.station || r.resource || ''; case 'succ': return r.succText; case 'slack': return r.slackDays == null ? '' : num(r.slackDays); case 'id': return String(r.id);
      default: return c.pred !== undefined ? r.predCells[c.pred] || '' : '';
    }
  };

  // ---------- pasek narzędzi ----------
  const pick = () => fileIn.click();
  const btn = (label, title, onclick, cls = '') => h('button', { class: 'btn small ' + cls, title, onclick }, label);
  const sel = (opts, value, onchange, title = '') => { const s = h('select', { title, onchange: () => onchange(s.value) }, ...opts.map(([v, l]) => h('option', { value: v, selected: v === value }, l))); return s; };
  const searchIn = h('input', { type: 'search', placeholder: 'Szukaj (lp., nazwa, zasób)…', style: { width: '190px', padding: '3px 6px' }, oninput: () => { st.q = searchIn.value; redraw(); } });
  const levelBtns = [1, 2, 3, 4].map((lvl) => { const b = btn(['I', 'II', 'III', 'IV'][lvl - 1], `Poziom ${lvl} – pokaż / ukryj`, () => { if (st.hiddenLevels.has(lvl)) st.hiddenLevels.delete(lvl); else st.hiddenLevels.add(lvl); lsSet(LS.levels, [...st.hiddenLevels]); redraw(); }); return [lvl, b]; });
  const depSel = sel(DEPS, st.deps, (v) => { st.deps = v; lsSet(LS.deps, v); paintWindow(); }, 'Które łączniki zależności rysować na wykresie');
  const ivSel = sel(INTERVALS.map((i) => [i.id, i.label]), st.interval || 'd', (v) => { st.interval = v; lsSet(LS.interval, v); redraw(); }, 'Interwał kolumn osi czasu (jak w Harmonogramie)');
  const cmodeSel = sel([['auto', 'Słowa kluczowe + stanowisko'], ['keywords', 'Tylko słowa kluczowe'], ['station', 'Stanowisko'], ['file', 'Plik']], st.cmode, (v) => { st.cmode = v; lsSet(LS.cmode, v); segCache.clear(); paintWindow(); }, 'Wg czego kolorować paski zadań');
  const scaleLbl = h('span', { style: { minWidth: '38px', textAlign: 'center', fontSize: '12px' } });
  const setScale = (v) => { st.scale = Math.max(0.5, Math.min(2.5, Math.round(v * 100) / 100)); lsSet(LS.scale, st.scale); redraw(); };
  const baseChk = h('input', { type: 'checkbox', checked: st.showBase, onchange: (e) => { st.showBase = e.target.checked; lsSet(LS.base, st.showBase); paintWindow(); } });
  const sumChk = h('input', { type: 'checkbox', checked: st.showSum, onchange: (e) => setShowSum(e.target.checked) });
  // operacje nadrzędne (zadania sumaryczne zawierające podoperacje): wyłączane przyciskiem Σ na pasku albo w menu Widok
  const sumBtn = h('button', { class: 'btn small', onclick: () => setShowSum(!st.showSum) }, 'Σ');
  function setShowSum(v) { st.showSum = !!v; lsSet(LS.sum, st.showSum); sumChk.checked = st.showSum; paintSumBtn(); redraw(); }
  function paintSumBtn() { sumBtn.className = 'btn small' + (st.showSum ? ' primary' : ''); sumBtn.title = st.showSum ? 'Operacje nadrzędne (zawierające podoperacje) są pokazane – kliknij, aby je wyłączyć i zostawić same operacje' : 'Operacje nadrzędne są wyłączone – kliknij, aby je pokazać'; sumBtn.textContent = st.showSum ? 'Σ nadrzędne' : 'Σ wyłączone'; }
  paintSumBtn();
  const hideBtn = btn('👁 Ukryj dane', 'Ukryj dane – chowa kolumny pomocnicze (czerwone nagłówki). Prawy przycisk myszy: wybór, które kolumny zostają', () => { st.compact = !st.compact; lsSet(LS.hide, st.compact); redraw(); });
  hideBtn.addEventListener('contextmenu', (e) => { e.preventDefault(); hideDialog(); });
  const keepChk = h('input', { type: 'checkbox', checked: st.keepAnc, onchange: (e) => { st.keepAnc = e.target.checked; lsSet(LS.anc, st.keepAnc); redraw(); } });
  // ---------- rozwijane menu (oszczędność miejsca) ----------
  let closeMenu = null;
  /** Przycisk otwierający panel pod sobą. content: węzeł albo funkcja (close) => węzły. Klik poza panelem go zamyka. */
  function dropdown(label, title, content, cls = '') {
    let panel = null;
    const b = h('button', { class: 'btn small ' + cls, title, onclick: () => (panel ? close() : open()) }, label);
    const away = (e) => { if (panel && !panel.contains(e.target) && !b.contains(e.target)) close(); };
    function close() { if (!panel) return; panel.remove(); panel = null; document.removeEventListener('mousedown', away, true); if (closeMenu === close) closeMenu = null; }
    function open() {
      if (closeMenu) closeMenu();
      panel = h('div', { style: { position: 'absolute', zIndex: 60, background: '#fff', color: '#000', border: '1px solid #666', boxShadow: '0 6px 18px rgba(0,0,0,.35)', padding: '8px', maxWidth: 'min(920px, 94%)', maxHeight: '72%', overflow: 'auto', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '6px' } }, ...[].concat(typeof content === 'function' ? content(close) : content));
      root.append(panel);
      const rr = root.getBoundingClientRect(), br = b.getBoundingClientRect();
      panel.style.top = br.bottom - rr.top + 2 + 'px'; panel.style.left = Math.max(0, Math.min(br.left - rr.left, rr.width - panel.offsetWidth - 4)) + 'px';
      closeMenu = close; document.addEventListener('mousedown', away, true);
    }
    return b;
  }
  const rowOf = (...kids) => h('div', { class: 'row', style: { gap: '6px', alignItems: 'center', flexWrap: 'wrap' } }, ...kids);
  const item = (close, label, title, fn, cls = '') => h('button', { class: 'btn small ' + cls, title, style: { textAlign: 'left' }, onclick: () => { close(); fn(); } }, label);
  const rowLbl = h('span', { style: { minWidth: '44px', textAlign: 'center' } });
  const setRowH = (v) => { st.rowH = v ? Math.max(14, Math.min(80, Math.round(v))) : 0; lsSet(LS.rowh, st.rowH); redraw(); };
  const resetSizes = () => { st.colWs = {}; lsSet(LS.colw, {}); setRowH(0); };
  const fileMenu = dropdown('📁 Plik ▾', 'Dodawanie, zapis i eksport harmonogramów', (close) => [
    item(close, '📂 Dodaj pliki .mpp / .xml…', 'Wskaż jeden lub kilka plików MS Project (.mpp) albo XML MS Project (MSPDI); kolejne pliki są dokładane do już wczytanych', pick, 'primary'),
    item(close, '🔎 Szukaj w lokalizacji…', 'Przeszukaj wskazany katalog (z podkatalogami) i wybierz z listy harmonogramy do wczytania – pojedyncze pliki albo całe katalogi; katalog zostaje zapamiętany', () => openMppFind({ onLoad: loadFiles }), 'primary'),
    item(close, '💾 Zapisz…', 'Zapisz dane z wczytanych plików w wybranej lokalizacji (katalog bazy harmonogramów, plik JSON, CSV)', () => saveDialog({ files: st.files, rows: st.rows, user: (appCtx && appCtx.user && (appCtx.user.name || appCtx.user.email)) || '', onSaved: () => { persistMppSession(st.files); paintFiles(); } })),
    item(close, '🗄 Z bazy…', 'Wczytaj harmonogramy zapisane w katalogu bazy', () => loadDbDialog({ onLoad: (stores) => addStores(stores) })),
    item(close, '📤 Udostępnij… (MPP / Excel / PDF / HTML)', 'Zapisz widoczny harmonogram jako plik MS Project (XML), Excel, PDF albo HTML', shareDialog, 'primary'),
    item(close, '⧉ Kopiuj widoczne wiersze', 'Kopiuj widoczne wiersze (lp., Z1–Z4, nazwa, terminy…) do Excela', copyRows)]);
  const viewMenu = dropdown('👁 Widok ▾', 'Poziomy, zależności, plan bazowy, ukrywanie kolumn, wysokość wierszy', () => [
    rowOf(h('b', {}, 'Zależności:'), depSel),
    rowOf(h('label', { title: 'Cienki szary pasek planu bazowego pod paskiem zadania' }, baseChk, ' plan bazowy'), h('label', {}, sumChk, ' zadania sumaryczne')),
    rowOf(h('label', { title: 'Przy filtrze / wyszukiwaniu pokazuj tylko pasujące operacje. Zaznacz, aby dodać także nadrzędne zadania sumaryczne' }, keepChk, ' przy filtrze pokaż też nadrzędne podsumowania')),
    rowOf(h('b', {}, 'Wysokość wiersza:'), btn('−', 'Niższe wiersze', () => setRowH((st.rowH || 26) - 4)), rowLbl, btn('+', 'Wyższe wiersze', () => setRowH((st.rowH || 26) + 4)), btn('↺ Domyślne rozmiary', 'Przywróć domyślną szerokość kolumn i wysokość wierszy', resetSizes)),
    h('div', { class: 'muted' }, 'Szerokość kolumny: przeciągnij prawą krawędź nagłówka (dwuklik – domyślna). Wysokość wierszy: przeciągnij dolną krawędź wiersza w tabeli.')]);
  const colorMenu = dropdown('🎨 Kolory ▾', 'Kolorowanie pasków: tryb, słowa kluczowe, zasoby → stanowiska', (close) => [
    rowOf(h('b', {}, 'Kolor pasków:'), cmodeSel),
    item(close, '🎨 Słowa kluczowe…', 'Reguły kolorowania charakterystycznych operacji (obróbk, machining, assembly, welding…)', () => rulesDialog({ rules: st.rules, counts: st.ruleCounts, onSave: (r) => { st.rules = r; lsSet(LS.rules, r); applyAll(); } })),
    item(close, '🎨 Zasoby → stanowiska…', 'Przypisz zasoby z pliku do stanowisk programu (kolory pasków)', () => resourcesDialog())]);
  const filesMenu = dropdown('📄 Pliki', 'Wczytane pliki (✕ usuwa z widoku)', fileBar), kpiMenu = dropdown('📊 Statystyki', 'Start, koniec, liczba zadań, zależności, krytyczne, opóźnione…', kpiBar), legMenu = dropdown('🎨 Słowa kluczowe', 'Legenda kolorów słów kluczowych (klik: filtr)', legendBar);
  filesMenu.style.display = kpiMenu.style.display = legMenu.style.display = 'none';
  infoBar.append(filesMenu, kpiMenu, legMenu);
  head.append(h('b', { style: { fontSize: '15px' } }, title), h('span', { style: { flex: 1 } }), ...extraTools, fileMenu,
    h('button', { class: 'btn small', title: 'Zamknij przeglądarkę – wczytane pliki zostają zapamiętane na tym komputerze', style: { fontWeight: 700, padding: '2px 10px' }, onclick: () => m.close() }, '✕'));
  bar.append(ivSel, btn('−', 'Zmniejsz skalę osi', () => setScale(st.scale - 0.15)), scaleLbl, btn('+', 'Powiększ skalę osi', () => setScale(st.scale + 0.15)), btn('Dziś', 'Przewiń oś do dzisiaj', () => scrollToMs(localNow().getTime())),
    searchIn, sel(FLT, st.flt, (v) => { st.flt = v; redraw(); }, 'Filtr zadań'), viewMenu, colorMenu, sumBtn,
    btn('📊 Podsumowanie', 'Podsumowanie operacji: jeden pasek na rodzaj operacji (np. Montaż) – kolor tym intensywniejszy, im więcej zadań trwa naraz; opcja mapy ciepła', () => {
      if (!st.sched) { toast('Najpierw wczytaj plik .mpp / .xml'); return; }
      openMppSummary({ getRows: (visible) => (visible ? st.rows : st.sched.rows), rules: st.rules, stations: st.stations });
    }),
    btn('🧹 Filtry', 'Wyczyść filtry kolumn i sortowanie', () => { st.filters = {}; st.sorts = []; searchIn.value = ''; st.q = ''; redraw(); }));
  // 👁 Moje widoki: własne filtry kolumn, sortowanie, szukanie i kolumny (kolumny spoza widoku – jak „Ukryj dane”)
  const views = myViewsButton({ key: 'mpp', columns: () => MPP_COLS, options: (c, f) => (st.sched ? filterOptions(st.sched.rows, MPP_COLS, f, val, c) : []),
    get: () => ({ filters: st.filters, sorts: st.sorts, q: st.q, cols: cols().map((c) => c.key) }),
    set: (x) => {
      st.filters = x.filters; st.sorts = x.sorts; st.q = x.q || ''; searchIn.value = st.q;
      if (x.cols) { const on = new Set(x.cols); st.hideSet = new Set(MPP_COLS.filter((c) => !on.has(c.key)).map((c) => c.key)); st.compact = st.hideSet.size > 0; lsSet(LS.hideset, [...st.hideSet]); lsSet(LS.hide, st.compact); }
      redraw();
    },
    reset: () => { st.filters = {}; st.sorts = []; st.q = ''; searchIn.value = ''; st.compact = false; lsSet(LS.hide, false); redraw(); } });
  bar.append(views.el);
  bar.append(...levelBtns.map(([, b]) => b), btn('▾ Rozwiń', 'Rozwiń wszystkie gałęzie', () => { st.collapsed.clear(); redraw(); }), btn('▸ Zwiń', 'Zwiń wszystkie zadania sumaryczne', () => { if (st.sched) for (const r of st.sched.rows) if (r.summary) st.collapsed.add(r.uid); redraw(); }), hideBtn);

  // ---------- wczytanie plików (wiele naraz, kolejne dokładane) ----------
  const baseName = (n) => String(n || '').replace(/\.(mpp|mpt|xml)$/i, '');
  async function loadFiles(list) {
    const ok = []; const warn = [];
    toast(`Czytam ${list.length} ${list.length === 1 ? 'plik' : 'plików'}…`);
    for (const file of list) {
      await new Promise((r) => setTimeout(r, 20));
      try {
        const buf = await file.arrayBuffer(), res = /\.xml$/i.test(file.name) || isMspdi(buf) ? parseMspdi(buf) : parseMpp(buf);
        const komis = detectKomis(res.props && res.props.title, file.name), hash = await sha8(buf), user = (appCtx && appCtx.user && (appCtx.user.name || appCtx.user.email)) || '';
        const entry = { name: file.name, size: file.size, buf, store: storeFromResult(res, { komis, fileName: file.name, size: file.size, hash, importedBy: user, importedAt: Date.now() }), komis, hash, saved: false, fromDb: false, at: Date.now() };
        const i = st.files.findIndex((f) => f.name === file.name); if (i >= 0) { entry.saved = st.files[i].hash === hash && st.files[i].saved; st.files[i] = entry; } else st.files.push(entry);
        ok.push(file.name); if (res.warnings && res.warnings.length) warn.push(`${file.name}: ${res.warnings.join('; ')}`);
      } catch (e) { console.error(e); toast('Nie udało się odczytać pliku „' + file.name + '”: ' + (e.message || e), true); }
    }
    if (!ok.length) return;
    build(true);
    if (warn.length) toast('Uwaga: ' + warn.join(' | '), true); else toast(`Wczytano ${ok.length} ${ok.length === 1 ? 'plik' : 'plików'}: ${st.sched.rows.length} wierszy, ${st.sched.links.length} zależności`);
  }
  /** Dokłada harmonogramy zapisane w bazie (obiekty JSON z storeFromResult). */
  function addStores(stores) {
    for (const s of stores) { const name = s.fileName || s._file || (s.komis + '.json'), entry = { name, size: s.size || 0, buf: null, store: s, komis: s.komis || detectKomis(s.title, name), hash: s.hash || '', saved: true, fromDb: true, at: Date.now() }; const i = st.files.findIndex((f) => f.name === name && f.komis === entry.komis); if (i >= 0) st.files[i] = entry; else st.files.push(entry); }
    build(true); toast(`Wczytano z bazy: ${stores.length}`);
  }
  function removeFile(i) { st.files.splice(i, 1); persistMppSession(st.files); if (!st.files.length) { st.sched = null; st.sel = null; kpiBar.style.display = 'none'; legendBar.style.display = 'none'; infoBar.style.display = 'none'; paintFiles(); redraw(); paintSelBar(); } else build(true); }
  function fileSched(f) {
    return scheduleFromStore(f.store, { fileName: f.name, stations: st.stations, resMap: st.resMap, today: localNow().getTime() });
  }
  function paintFiles() {
    clear(fileBar); fileBar.style.display = st.files.length ? 'flex' : 'none'; filesMenu.style.display = st.files.length ? '' : 'none';
    if (!st.files.length) return;
    const unsaved = st.files.filter((f) => !f.saved && !f.fromDb).length; filesMenu.textContent = `📄 Pliki (${st.files.length})${unsaved ? ' ●' : ''} ▾`; filesMenu.style.color = unsaved ? '#d84315' : ''; filesMenu.title = unsaved ? `${unsaved} plik(ów) niezapisanych w katalogu bazy` : 'Wczytane pliki (✕ usuwa z widoku)';
    fileBar.append(h('b', {}, `Pliki (${st.files.length}) – lista wczytanych harmonogramów:`), ...st.files.map((f, i) => h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', borderLeft: `8px solid ${fileColor(i)}`, border: f.saved || f.fromDb ? '1px solid #999' : '1px solid #e65100', borderLeftWidth: '8px', borderLeftColor: fileColor(i), padding: '3px 6px', background: 'rgba(128,128,128,.12)' }, title: `${f.name}${f.komis ? ' · komis ' + f.komis : ''}${f.fromDb ? ' · z bazy' : ''}` },
      h('span', { style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, baseName(f.name), f.komis ? h('span', { class: 'muted' }, '  · komis ' + f.komis) : null),
      f.fromDb ? h('span', { class: 'muted' }, 'z bazy') : f.saved ? h('span', { class: 'muted' }, 'zapisano') : h('span', { style: { color: '#d84315', fontWeight: 700 }, title: 'Plik nie jest zapisany w katalogu bazy (dane są zapamiętane tylko na tym komputerze)' }, '● niezapisany'),
      h('button', { class: 'btn small', style: { padding: '0 6px' }, title: 'Usuń plik z widoku (nie kasuje go z dysku ani z bazy)', onclick: () => removeFile(i) }, '✕'))),
      st.files.length > 1 ? h('button', { class: 'btn small', style: { alignSelf: 'flex-start' }, onclick: () => { st.files = []; removeFile(-1); } }, 'Usuń wszystkie') : null);
  }
  /** Reguły słów kluczowych + liczności + legenda (po zmianie reguł albo przebudowie). */
  function applyAll() {
    if (!st.sched) return;
    st.ruleCounts = applyRules(st.sched.rows, st.rules); segCache.clear(); paintLegend(); paintWindow();
  }
  function paintLegend() {
    clear(legendBar); const used = st.rules.map((r, i) => [r, i]).filter(([r, i]) => r.on !== false && st.ruleCounts.get(i));
    legendBar.style.display = used.length ? 'flex' : 'none'; legMenu.style.display = used.length ? '' : 'none';
    if (!used.length) return; legMenu.textContent = `🎨 Słowa kluczowe (${used.length}) ▾`;
    legendBar.append(h('b', {}, 'Słowa kluczowe – kolory operacji (klik: filtruj):'), ...used.map(([r, i]) => h('div', { title: `${r.kw}\nKliknij: filtruj zadania po pierwszym słowie`, style: { cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', border: '1px solid #999', borderLeft: `8px solid ${r.color}`, padding: '3px 6px', background: 'rgba(128,128,128,.12)' }, onclick: () => { const w = String(r.kw).split(/[,;]/)[0].trim(); searchIn.value = w; st.q = w; redraw(); } },
      h('i', { style: { width: '14px', height: '14px', background: r.color, display: 'inline-block', border: '1px solid #000', flex: 'none' } }), h('span', { style: { flex: 1 } }, r.label || r.kw.split(',')[0]), h('span', { class: 'muted' }, String(st.ruleCounts.get(i))))));
  }
  const komisUnique = (f, used) => { let k = f.komis || baseName(f.name), n = 1; while (used.has(k)) k = `${f.komis || baseName(f.name)} (${++n})`; used.add(k); return k; };
  function build(fromFiles = false) {
    if (schedFactory) st.sched = schedFactory({ stations: st.stations, resMap: st.resMap, today: localNow().getTime() });
    else {
      if (!st.files.length) return;
      const used = new Set(), parts = st.files.map((f) => { const sc = fileSched(f); return { komis: komisUnique(f, used), title: (f.store && f.store.title) || '', file: f.name, sched: sc }; });
      st.sched = parts.length === 1 ? parts[0].sched : mergeSchedules(parts, []);
      st.sched.fileName = st.files.map((f) => f.name).join(', ');
    }
    segCache.clear(); sumIdx = null;
    st.fileName = st.sched.fileName || fileName;
    if (onBuilt) onBuilt(st.sched, api);
    st.collapsed = new Set(st.sched.rows.filter((r) => r.summary && !r.expandedDefault).map((r) => r.uid)); st.sel = null; st.filters = {}; st.sorts = [];
    if (!st.interval) { const days = (st.sched.range.end - st.sched.range.start) / DAY; st.autoInterval = days <= 14 ? '6h' : days <= 60 ? 'd' : days <= 180 ? '3d' : days <= 400 ? 'w' : 'm'; ivSel.value = st.autoInterval; }
    st.ruleCounts = applyRules(st.sched.rows, st.rules); paintFiles(); paintLegend(); paintKpis(); redraw(); scrollToMs(st.sched.range.start - 2 * DAY); void fromFiles;
    if (!schedFactory) persistMppSession(st.files);
  }
  const intervalId = () => st.interval || st.autoInterval || 'd';
  function paintKpis() {
    const s = st.sched, k = s.kpis; clear(kpiBar); kpiBar.style.display = 'flex'; infoBar.style.display = 'flex'; kpiMenu.style.display = '';
    kpiMenu.textContent = `📊 Zadań ${k.tasks} · krytyczne ${k.critical} · opóźnione ${k.late} ▾`; kpiMenu.style.color = k.late > 0 || k.critical > 0 ? '#c00000' : '';
    const line = (label, value, alarm) => h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '16px', border: '1px solid #bbb', padding: '2px 8px', background: alarm ? '#ffe0de' : '#f4f6f7', color: '#000', fontWeight: alarm ? 700 : 400 } }, h('span', {}, label), h('b', {}, value));
    kpiBar.append(h('b', { style: { fontSize: '13px' } }, `${s.title || st.fileName}`), h('span', { class: 'muted' }, st.files.length > 1 ? '' : `${st.fileName}${s.props.author ? ' · ' + s.props.author : ''}`),
      line('Start', fD(k.start)), line('Koniec', fD(k.finish)), line('Zadań', String(k.tasks)), line('Zależności', String(k.links)), line('Krytyczne', String(k.critical), k.critical > 0), line('Kamienie milowe', String(k.milestones)),
      line('Opóźnione', String(k.late), k.late > 0), line('Ukończone', `${k.done}${k.pct != null ? ` (projekt ${k.pct}%)` : ''}`));
  }

  // ---------- filtry kolumn ----------
  const sortLabel = (key) => { const i = st.sorts.findIndex((x) => x.key === key); return i < 0 ? '' : (st.sorts[i].ascending ? '↑' : '↓') + (st.sorts.length > 1 ? i + 1 : ''); };
  /** „Co pokazywać przy ukrytych danych” – jak w Harmonogramie głównym (prawy przycisk na „Ukryj dane”). */
  function hideDialog() {
    const boxes = new Map();
    const list = h('div', {}, ...MPP_COLS.filter((c) => c.group !== 'z' || c.key === 'z1').map((c) => {
      const keys = c.group === 'z' ? MPP_COLS.filter((x) => x.group === 'z').map((x) => x.key) : [c.key];
      const cb = h('input', { type: 'checkbox', checked: !keys.every((k) => st.hideSet.has(k)) }); boxes.set(keys, cb);
      return h('label', { style: { display: 'block', margin: '3px 0' } }, cb, ' ', c.group === 'z' ? 'Zależności Z1–Z4' : c.title);
    }));
    const apply = () => { st.hideSet = new Set(); for (const [keys, cb] of boxes) if (!cb.checked) keys.forEach((k) => st.hideSet.add(k)); lsSet(LS.hideset, [...st.hideSet]); md.close(); redraw(); };
    const md = modal('Co pokazywać przy ukrytych danych', h('div', {}, h('p', { class: 'muted' }, 'Zaznaczone kolumny zostają na ekranie, gdy dane są ukryte („Ukryj dane”). Odznaczone wtedy znikają (ich nagłówki są czerwone). Bez ukrywania widać wszystkie kolumny. Okno otwiera prawy przycisk myszy na „Ukryj dane”.'), list,
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => boxes.forEach((cb) => { cb.checked = true; }) }, 'Zaznacz wszystkie'), h('button', { class: 'btn', onclick: () => boxes.forEach((cb) => { cb.checked = false; }) }, 'Odznacz wszystkie'), h('button', { class: 'btn primary', onclick: apply }, 'OK'))));
  }
  function openFilter(c) {
    const cur = st.sorts.find((x) => x.key === c.key);
    // ukryte kolumny można filtrować: wybór kolumny na górze okna (jak w Harmonogramie głównym)
    const hidden = st.compact ? MPP_COLS.filter((x) => st.hideSet.has(x.key)) : []; let dlg = null;
    const picker = hidden.length ? (() => {
      const opt = (x) => h('option', { value: x.key }, `${x.title}${st.filters[x.key] ? ' ▼' : ''}${sortLabel(x.key) ? ' ' + sortLabel(x.key) : ''}`);
      const sl = h('select', { style: { width: '100%', padding: '4px' }, onchange: () => { const n = MPP_COLS.find((x) => x.key === sl.value); if (n && n.key !== c.key) { if (dlg) dlg.close(); openFilter(n); } } }, h('optgroup', { label: 'Widoczne' }, ...MPP_COLS.filter((x) => !st.hideSet.has(x.key)).map(opt)), h('optgroup', { label: 'Ukryte' }, ...hidden.map(opt)));
      sl.value = c.key; return h('div', { style: { border: '1px solid #ccc', background: '#f6f8fc', padding: '6px', marginBottom: '6px' } }, h('div', { style: { fontWeight: 700, fontSize: '12px', marginBottom: '4px' } }, 'Kolumna do filtrowania (także ukryte):'), sl);
    })() : null;
    dlg = columnFilterDialog({ top: picker, title: c.title + (hidden.some((x) => x.key === c.key) ? ' (kolumna ukryta)' : ''), options: filterOptions(st.sched.rows, MPP_COLS, st.filters, val, c), activeFilter: st.filters[c.key], activeSort: cur ? cur.ascending : null, dateRange: !!c.isDate,
      onApply: (filter, sort) => { if (filter) st.filters[c.key] = filter; else delete st.filters[c.key]; st.sorts = st.sorts.filter((x) => x.key !== c.key); if (sort !== null) st.sorts.unshift({ key: c.key, ascending: sort }); redraw(); } });
  }

  // ---------- budowa układu ----------
  function redraw() {
    views.refresh();
    scaleLbl.textContent = Math.round(st.scale * 100) + '%';
    for (const [lvl, b] of levelBtns) { const on = !st.hiddenLevels.has(lvl); b.classList.toggle('primary', on); b.style.textDecoration = on ? 'none' : 'line-through'; }
    if (!st.sched) { clear(body); body.append(dropZone()); return; }
    const sc = st.scale, iv = intervalOf(intervalId()), ROW = Math.round((st.rowH || 26) * sc), FONT = Math.max(8, Math.min(12 * sc, ROW * 0.62)), HR = CELL_W * sc / iv.hours;
    rowLbl.textContent = (st.rowH || 26) + ' px';
    const HEAD = Math.ceil(Math.max(textW(sampleLabel(iv.id), FONT, true), ...MPP_COLS.filter((c) => c.vertical).map((c) => textW(c.title, FONT, true)))) + 14;
    if (st.compact === null) st.compact = MPP_COLS.reduce((a, c) => a + colBase(c), 0) * sc > (body.clientWidth || 1400) * 0.58;   // wąskie okno: od razu „Ukryj dane”, żeby było widać wykres
    const cs = cols(), colW = (c) => Math.round(colBase(c) * sc), LEFT = cs.reduce((a, c) => a + colW(c), 0) + Math.round(24 * sc);
    const colFiltering = Object.keys(st.filters).length > 0, textFiltering = !!st.q.trim() || st.flt !== 'all';   // przy filtrze pokazujemy same pasujące operacje (bez zwijania i bez nadrzędnych podsumowań)
    let base = visibleTasks(st.sched, { q: st.q, flt: st.flt, collapsed: st.collapsed, hiddenLevels: st.hiddenLevels, showSummary: st.showSum, ancestors: st.keepAnc, ignoreCollapsed: colFiltering });
    base = visibleRows(base, MPP_COLS, st.filters, val);
    if (colFiltering && !st.keepAnc) base = base.filter((r) => !r.summary);   // filtr kolumn: tylko operacje, bez pasków podsumowania
    const flat = st.sorts.length > 0 || colFiltering || (textFiltering && !st.keepAnc);
    const rows = st.sorts.length ? sortRows(base, MPP_COLS, st.sorts, val) : base;
    const startMs = Math.floor((st.sched.range.start - 2 * DAY) / DAY) * DAY, endMs = Math.max(st.sched.range.end + 3 * DAY, startMs + 14 * DAY);
    const cells = buildCells(startMs, endMs, iv.id, st.holidays), chartW = Math.ceil(cells.reduce((a, c) => a + c.hours, 0) * HR), n = rows.length;
    const idx = new Map(rows.map((r, i) => [r.uid, i]));
    st.rows = rows; st.flat = flat; st.geom = { ROW, FONT, HR, HEAD, cs, colW, LEFT, chartW, cells, startMs, idx, n, now: localNow().getTime() };
    const left = h('div', { style: { position: 'sticky', left: 0, zIndex: 6, width: LEFT + 'px', flex: 'none', background: '#fff', borderRight: '2px solid #888' } });
    const leftHead = h('div', { style: { position: 'sticky', top: 0, zIndex: 8, display: 'flex', height: HEAD + 'px', width: LEFT + 'px', background: '#eee', borderBottom: '1px solid #888' } });
    for (const c of cs) {
      const filtered = !!st.filters[c.key], hideable = st.hideSet.has(c.key);
      leftHead.append(h('div', { title: `${c.title}. Kliknij: filtr i sortowanie`, onclick: () => openFilter(c), style: { width: colW(c) + 'px', flex: 'none', boxSizing: 'border-box', borderRight: '1px solid #999', padding: '3px', fontSize: FONT + 'px', fontWeight: 700, cursor: 'pointer', userSelect: 'none', overflow: 'hidden', position: 'relative', display: 'flex', alignItems: 'center', background: filtered ? '#cfe3ff' : c.group === 'z' ? '#ffe9a8' : hideable ? '#ff0000' : '#e4e4e4', color: hideable && !filtered && !c.group ? '#fff' : '#000' } },
        h('span', { style: c.vertical ? { writingMode: 'vertical-rl', transform: 'rotate(180deg)', whiteSpace: 'nowrap', lineHeight: '1.15', margin: '0 auto' } : { lineHeight: '1.15', wordBreak: 'break-word' } }, c.title + (st.sorts.length ? ' ' + sortLabel(c.key) : '')),
        h('div', { title: 'Przeciągnij: szerokość kolumny (dwuklik – domyślna)', onclick: (e) => e.stopPropagation(), onmousedown: (e) => startColDrag(e, c), ondblclick: (e) => { e.stopPropagation(); delete st.colWs[c.key]; lsSet(LS.colw, st.colWs); redraw(); }, style: { position: 'absolute', top: 0, right: 0, bottom: 0, width: '6px', cursor: 'col-resize', zIndex: 2 } })));
    }
    left.append(leftHead);
    const leftRows = h('div', { style: { position: 'relative', height: n * ROW + 'px', width: LEFT + 'px' } }); left.append(leftRows);
    const chartEl = h('div', { style: { position: 'relative', width: chartW + 'px', flex: 'none' } });
    const head = h('div', { style: { position: 'sticky', top: 0, zIndex: 5, height: HEAD + 'px', width: chartW + 'px', overflow: 'hidden' } });
    const rowsEl = h('div', { style: { position: 'relative', height: n * ROW + 'px', width: chartW + 'px', background: '#f2f2f2' } });
    const axisBg = h('div', { style: { position: 'absolute', left: 0, top: 0, width: chartW + 'px', height: n * ROW + 'px', pointerEvents: 'none' } });
    const dyn = h('div', { style: { position: 'absolute', left: 0, top: 0, width: chartW + 'px', height: n * ROW + 'px' } });
    let ax = 0; const axisCells = [];
    for (const c of cells) { const w = c.hours * HR; axisCells.push({ x: ax, w, c, off: c.kind === 'sat' || c.kind === 'sun' || c.kind === 'holiday' }); ax += w; }
    const nowX = (st.geom.now - startMs) / HOUR * HR;
    rowsEl.append(axisBg);
    if (nowX > 0 && nowX < chartW) rowsEl.append(h('div', { title: 'Dziś', style: { position: 'absolute', zIndex: 3, pointerEvents: 'none', left: nowX + 'px', top: 0, width: 0, height: n * ROW + 'px', borderLeft: '2px dashed #ff6600' } }));
    const sdMs = st.sched.statusDate;
    if (sdMs) { const sx = (sdMs - startMs) / HOUR * HR; if (sx > 0 && sx < chartW) rowsEl.append(h('div', { title: 'Data stanu projektu: ' + fD(sdMs), style: { position: 'absolute', zIndex: 3, pointerEvents: 'none', left: sx + 'px', top: 0, width: 0, height: n * ROW + 'px', borderLeft: '2px dashed #1a73e8' } })); }
    rowsEl.append(dyn); chartEl.append(head, rowsEl);
    Object.assign(st.geom, { leftRows, dyn, head, axisBg, axisCells, axisKey: '' });
    const sy = st.rowPrev && st.rowPrev !== ROW ? Math.round(body.scrollTop * ROW / st.rowPrev) : body.scrollTop, sx0 = body.scrollLeft; st.rowPrev = ROW; clear(body);
    if (!n) body.append(h('div', { class: 'muted', style: { padding: '12px' } }, 'Brak zadań dla wybranych filtrów.'));
    else body.append(h('div', { style: { display: 'flex', width: LEFT + chartW + 'px', minHeight: '100%' } }, left, chartEl));
    body.scrollTop = sy; body.scrollLeft = sx0; paintWindow(); paintSelBar();
  }
  const colBase = (c) => (st.colWs[c.key] != null ? st.colWs[c.key] : c.w);
  /** Przeciąganie myszą: [onMove(dx, dy)] aż do puszczenia przycisku, potem [onEnd]. */
  function dragWith(e, cursor, onMove, onEnd) {
    e.preventDefault(); e.stopPropagation();
    const x0 = e.clientX, y0 = e.clientY; let raf = 0;
    const move = (ev) => { onMove(ev.clientX - x0, ev.clientY - y0); if (!raf) raf = requestAnimationFrame(() => { raf = 0; redraw(); }); };
    const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); document.body.style.cursor = ''; onEnd(); };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up); document.body.style.cursor = cursor;
  }
  function startColDrag(e, c) { const w0 = colBase(c), sc = st.scale; dragWith(e, 'col-resize', (dx) => { st.colWs[c.key] = Math.max(c.vertical ? 22 : 30, Math.round(w0 + dx / sc)); }, () => lsSet(LS.colw, st.colWs)); }
  function startRowDrag(e) { const h0 = st.rowH || 26, sc = st.scale; dragWith(e, 'row-resize', (dx, dy) => { st.rowH = Math.max(14, Math.min(80, Math.round(h0 + dy / sc))); }, () => lsSet(LS.rowh, st.rowH)); }
  function dropZone() {
    return h('div', { style: { margin: '40px auto', maxWidth: '560px', textAlign: 'center', border: '2px dashed #888', padding: '34px 20px', background: '#fafafa' }, onclick: pick },
      h('h3', { style: { margin: '0 0 8px' } }, 'Przeciągnij tu plik MS Project (.mpp) albo kliknij'),
      h('div', { class: 'muted' }, 'Obsługiwane: Microsoft Project 2010–2024 (MPP14). Plik jest czytany lokalnie na tym komputerze i nie trafia do bazy.'),
      h('div', { class: 'muted', style: { marginTop: '8px', fontSize: '12px' } }, 'Zależności z pliku pojawią się w kolumnach Z1–Z4 i Następniki oraz jako łączniki na wykresie.'));
  }

  // ---------- oś czasu (tylko widoczny fragment) ----------
  function paintAxis() {
    const g = st.geom; if (!g || !g.head) return;
    const x0 = Math.max(0, body.scrollLeft - g.LEFT - 1200), x1 = body.scrollLeft - g.LEFT + (body.clientWidth || 1500) + 1200, key = Math.floor(x0 / 600) + ':' + Math.floor(x1 / 600) + ':' + g.n;
    if (g.axisKey === key) return; g.axisKey = key; clear(g.head); clear(g.axisBg);
    for (const { x, w, c } of g.axisCells) {
      if (x + w < x0 || x > x1) continue;
      const bg = c.kind === 'holiday' ? HOLIDAY_BG : c.kind === 'sun' ? '#ff0000' : c.kind === 'sat' ? '#00b0f0' : '#00b050', isNow = g.now >= c.start && g.now < c.end;
      g.head.append(h('div', { title: c.kind === 'holiday' ? 'Święto' + (c.holidayName ? ': ' + c.holidayName : '') : '', style: { position: 'absolute', left: x + 'px', top: 0, width: w + 'px', height: g.HEAD + 'px', background: bg, borderRight: '1px solid #999', borderBottom: '1px solid #999', boxSizing: 'border-box', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' } },
        h('span', { style: { writingMode: 'vertical-rl', transform: 'rotate(180deg)', whiteSpace: 'nowrap', fontSize: g.FONT + 'px', fontWeight: isNow || c.kind === 'holiday' ? 700 : 400, color: c.kind === 'sat' ? '#000' : '#fff' } }, c.label)));
      if (c.kind === 'sat' || c.kind === 'sun' || c.kind === 'holiday') g.axisBg.append(h('div', { style: { position: 'absolute', left: x + 'px', top: 0, width: w + 'px', height: g.n * g.ROW + 'px', background: '#ffffff' } }));
      if (isNow) g.axisBg.append(h('div', { style: { position: 'absolute', left: x + 'px', top: 0, width: w + 'px', height: g.n * g.ROW + 'px', background: 'rgba(0,176,80,.18)' } }));
    }
  }
  const fileIdx = (name) => { const i = st.files.findIndex((f) => f.name === name); return i < 0 ? 0 : i; };
  const ruleColor = (r) => (r.rule >= 0 && st.rules[r.rule] ? st.rules[r.rule].color : null);
  /** Kolor wypełnienia paska zadania wg wybranego trybu („Kolor pasków”). */
  const fillOf = (r) => {
    if (st.cmode === 'file') return fileColor(fileIdx(r.file));
    const rc = ruleColor(r);
    if (st.cmode === 'keywords') return rc || '#d0d0d0';
    if (st.cmode === 'auto' && rc) return rc;
    return r.pct >= 100 ? DONE_BAR : r.color;
  };
  /** Zakresy podrzędnych wierszy dla każdego zadania sumarycznego (wiersze są w kolejności konspektu). */
  function sumRanges() {
    if (sumIdx) return sumIdx; sumIdx = new Map(); const rows = st.sched.rows, stack = [];
    for (let i = 0; i < rows.length; i++) { while (stack.length && rows[stack[stack.length - 1]].level >= rows[i].level) { const k = stack.pop(); sumIdx.set(rows[k].uid, [k + 1, i]); } if (rows[i].summary) stack.push(i); }
    while (stack.length) { const k = stack.pop(); sumIdx.set(rows[k].uid, [k + 1, rows.length]); }
    return sumIdx;
  }
  /** Skład paska sumarycznego: odcinki w kolorach operacji podrzędnych (bez nakładania), liczba operacji, suma godzin, opis grup do dymka. */
  function sumInfo(r) {
    let info = segCache.get(r.uid); if (info) return info;
    const rg = sumRanges().get(r.uid) || [0, 0], leaves = [], rows = st.sched.rows;
    for (let i = rg[0]; i < rg[1]; i++) { const t = rows[i]; if (!t.summary && !t.isProject && !t.milestone && t.start != null && t.end != null) leaves.push(t); }
    leaves.sort((a, b) => a.start - b.start || a.end - b.end);
    const segs = [], groups = new Map(); let cur = null, hours = 0;
    for (const t of leaves) {
      hours += t.hours || 0; const col = fillOf(t), rl = t.rule >= 0 && st.rules[t.rule] ? (st.rules[t.rule].label || String(st.rules[t.rule].kw).split(/[,;]/)[0]) : (t.station || 'pozostałe'), gk = rl + '|' + col;
      const gr = groups.get(gk); if (gr) gr.n++; else groups.set(gk, { name: rl, col, n: 1 });
      let s0 = t.start; const e0 = Math.max(t.end, t.start);
      if (cur && s0 < cur.e) { if (e0 <= cur.e) continue; s0 = cur.e; }   // fragment równoległy – ten czas jest już zamalowany
      if (cur && s0 === cur.e && cur.c === col) cur.e = e0; else { cur = { s: s0, e: e0, c: col }; segs.push(cur); }
    }
    const lines = [...groups.values()].sort((a, b) => b.n - a.n).slice(0, 12).map((g) => `■ ${g.name}: ${g.n}`);
    info = { segs, n: leaves.length, hours, tip: `\nOperacje podrzędne: ${leaves.length}${hours ? ', ' + num(hours, 0) + ' h' : ''}${lines.length ? '\n' + lines.join('\n') : ''}` };
    segCache.set(r.uid, info); return info;
  }
  const lpName = (r) => (String(r.name).startsWith(r.lp) ? r.name : `${r.lp} ${r.name}`);
  const relationOf = (r) => { if (st.sel == null) return null; if (r.uid === st.sel) return 'self'; const s = st.sched.byUid.get(st.sel); if (!s) return null; if (s.preds.some((l) => l.from === r.uid)) return 'pred'; if (s.succs.some((l) => l.to === r.uid)) return 'succ'; return null; };
  const RELBG = { self: '#fff3c4', pred: '#dbe9ff', succ: '#dcf3dc' };
  function paintWindow() {
    const g = st.geom; if (!g || !g.leftRows) return;
    paintAxis();
    const { ROW, FONT, HEAD, HR, cs, colW, startMs } = g, n = g.n;
    const top = Math.max(0, body.scrollTop - HEAD - ROW * 3), vh = body.clientHeight || 700, from = Math.max(0, Math.floor(top / ROW)), to = Math.min(n, Math.ceil((top + vh + 6 * ROW) / ROW));
    clear(g.leftRows); clear(g.dyn);
    const X = (ms) => (ms - startMs) / HOUR * HR;
    for (let i = from; i < to; i++) {
      const r = st.rows[i], rel = relationOf(r), bgRow = rel ? RELBG[rel] : r.summary ? '#e9e9e9' : '#fff';
      const line = h('div', { style: { position: 'absolute', left: 0, top: i * ROW + 'px', width: g.LEFT + 'px', height: ROW + 'px', display: 'flex', background: bgRow, color: rel ? '#000' : 'inherit', borderBottom: '1px solid #bbb', boxSizing: 'border-box', cursor: 'pointer' } });
      for (const c of cs) {
        let text = val(r, c), style = {}, title = '';
        if (c.key === 'lp') text = (r.summary ? (st.collapsed.has(r.uid) ? '▸ ' : '▾ ') : '') + r.lp;
        if (c.key === 'name') { text = (r.milestone ? '◆ ' : '') + r.name; style.paddingLeft = (4 + (st.flat ? 0 : (r.level - 1) * 10)) + 'px'; if (r.summary) style.fontWeight = 700; if (r.inactive) style.fontStyle = 'italic'; if (r.critical) style.color = '#c00000'; title = r.name; }
        if (c.key === 'name') { const rc = ruleColor(r); if (rc) { style.borderLeft = `6px solid ${rc}`; title = `${r.name}\nReguła: ${st.rules[r.rule].label || st.rules[r.rule].kw}`; } }
        if (c.key === 'file') { style.borderLeft = `6px solid ${fileColor(fileIdx(r.file))}`; title = r.file || ''; }
        if (c.key === 'lp' && !st.flat) style.paddingLeft = (3 + (r.level - 1) * 4) + 'px';
        if (c.pred !== undefined) {
          const l = r.preds[c.pred]; if (l) { if (relTint[l.type]) { style.background = relTint[l.type]; style.color = '#000'; } if (l.critical) { style.color = '#c00000'; style.fontWeight = 700; } title = `${l.fromLp} ${st.sched.byUid.get(l.from) ? st.sched.byUid.get(l.from).name : ''}\n${REL_LONG[l.type]}${l.lagText ? ', opóźnienie ' + l.lagText : ''}\nKliknij: przejdź do poprzednika`; style.cursor = 'pointer'; }
          else if (c.pred === 3 && r.predMore) title = 'Pozostałe poprzedniki: prawy przycisk (właściwości)';
        }
        if (c.key === 'station') { if (r.station) { style.background = r.color; style.color = r.ink; style.fontWeight = 700; style.textAlign = 'center'; } title = r.resourceText; }
        if (c.key === 'pct' && r.pct >= 100) style.background = DONE_BAR;
        if (c.key === 'hours' || c.key === 'pct' || c.key === 'slack' || c.key === 'id') style.textAlign = 'center';
        if (c.key === 'succ') title = r.succText;
        const cell = h('div', { title, style: { width: colW(c) + 'px', flex: 'none', boxSizing: 'border-box', borderRight: '1px solid #ccc', padding: '0 3px', fontSize: FONT + 'px', lineHeight: ROW - 1 + 'px', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', ...style } }, text);
        if (c.pred !== undefined && r.preds[c.pred]) cell.addEventListener('click', (e) => { e.stopPropagation(); goTo(r.preds[c.pred].from); });
        if (c.key === 'lp' && r.summary) cell.addEventListener('click', (e) => { e.stopPropagation(); if (st.collapsed.has(r.uid)) st.collapsed.delete(r.uid); else st.collapsed.add(r.uid); redraw(); });
        line.append(cell);
      }
      line.append(h('div', { title: 'Przeciągnij: wysokość wierszy (dwuklik – domyślna)', onmousedown: startRowDrag, ondblclick: (e) => { e.stopPropagation(); setRowH(0); }, style: { position: 'absolute', left: 0, right: 0, bottom: '-2px', height: '5px', cursor: 'row-resize', zIndex: 3 } }));
      line.addEventListener('mousedown', () => selectRow(r.uid)); line.addEventListener('dblclick', () => detail(r)); line.addEventListener('contextmenu', (e) => { e.preventDefault(); selectRow(r.uid); detail(r); });
      g.leftRows.append(line);
      const chartRow = h('div', { style: { position: 'absolute', left: 0, top: i * ROW + 'px', width: g.chartW + 'px', height: ROW + 'px', background: rel ? RELBG[rel] + 'aa' : 'transparent', cursor: 'pointer' }, onclick: () => selectRow(r.uid), ondblclick: () => detail(r), oncontextmenu: (e) => { e.preventDefault(); selectRow(r.uid); detail(r); } });
      g.dyn.append(chartRow);
      if (r.start == null) continue;
      const xs = X(r.start), xe = Math.max(xs + 2, X(r.end == null ? r.start : r.end)), tip = `${r.lp}  ${r.name}${r.file ? '\nPlik: ' + r.file : ''}\n${fDT(r.start)} → ${fDT(r.end)}${r.durText ? '\nCzas: ' + r.durText : ''}\n${r.pct}% wykonania${r.resourceText ? '\nZasoby: ' + r.resourceText : ''}${r.critical ? '\nŚcieżka krytyczna' : ''}`;
      if (st.showBase && r.bStart != null && r.bEnd != null) g.dyn.append(h('div', { style: { position: 'absolute', zIndex: 0, left: X(r.bStart) + 'px', top: i * ROW + ROW - 6 + 'px', width: Math.max(2, X(r.bEnd) - X(r.bStart)) + 'px', height: '4px', background: '#9aa6b0' }, title: 'Plan bazowy: ' + fD(r.bStart) + ' → ' + fD(r.bEnd) }));
      if (r.milestone) {
        const d = ROW * 0.55; g.dyn.append(h('div', { title: tip, onclick: () => selectRow(r.uid), style: { position: 'absolute', zIndex: 2, left: xs - d / 2 + 'px', top: i * ROW + (ROW - d) / 2 + 'px', width: d + 'px', height: d + 'px', background: r.critical ? '#d00000' : '#000', transform: 'rotate(45deg)' } }),
          h('div', { style: { position: 'absolute', zIndex: 2, left: xs + d + 'px', top: i * ROW + 3 + 'px', fontSize: FONT + 'px', fontWeight: 700, whiteSpace: 'nowrap', lineHeight: ROW - 6 + 'px', pointerEvents: 'none', background: 'rgba(255,255,255,.8)', color: '#000', padding: '0 3px' } }, `${lpName(r)} · ${fD(r.start)}`));
        continue;
      }
      if (r.summary) {
        const si = sumInfo(r), bw = Math.max(2, xe - xs), bh = Math.max(8, ROW - 10), by = i * ROW + 3, ov = body.scrollLeft - g.LEFT;
        // pasek = kolorowy skład operacji podrzędnych (kolory jak na paskach zadań), przerwy w pracy szare
        const stops = []; let pos = 0;
        for (const sg of si.segs) { const x0 = Math.max(0, X(sg.s) - xs), x1 = Math.min(bw, X(sg.e) - xs); if (x1 - x0 < 0.5) continue; if (x0 > pos) stops.push(`#d9d9d9 ${pos}px ${x0}px`); stops.push(`${sg.c} ${Math.max(pos, x0)}px ${x1}px`); pos = x1; }
        if (pos < bw) stops.push(`#d9d9d9 ${pos}px ${bw}px`);
        const wrap = h('div', { title: tip + si.tip, onclick: () => selectRow(r.uid), style: { position: 'absolute', zIndex: 1, left: xs + 'px', top: by + 'px', width: bw + 'px', height: bh + 'px', border: '1px solid #000', boxSizing: 'border-box', background: `linear-gradient(90deg, ${stops.join(', ')})`, cursor: 'pointer' } });
        if (r.pct > 0) wrap.append(h('div', { style: { position: 'absolute', left: 0, bottom: 0, height: '4px', width: Math.min(100, r.pct) + '%', background: 'rgba(0,0,0,.55)' } }));
        g.dyn.append(wrap,
          h('div', { style: { position: 'absolute', zIndex: 1, left: xs + 'px', top: by + bh - 1 + 'px', width: bw + 'px', height: '3px', background: '#000', pointerEvents: 'none' } }),
          h('div', { style: { position: 'absolute', zIndex: 1, left: xs + 'px', top: by + bh - 1 + 'px', width: '3px', height: '6px', background: '#000', pointerEvents: 'none' } }),
          h('div', { style: { position: 'absolute', zIndex: 1, left: xe - 3 + 'px', top: by + bh - 1 + 'px', width: '3px', height: '6px', background: '#000', pointerEvents: 'none' } }));
        const label = `${lpName(r)} · ${si.n} oper.${si.hours ? ' · ' + num(si.hours, 0) + ' h' : ''} · ${r.pct}%`, tw = textW(label, FONT, true) + 8, chip = { position: 'absolute', zIndex: 2, top: by + 1 + 'px', fontSize: FONT + 'px', fontWeight: 700, whiteSpace: 'nowrap', lineHeight: Math.max(8, bh - 3) + 'px', padding: '0 3px', background: 'rgba(255,255,255,.85)', color: '#000', pointerEvents: 'none' };
        // opis wewnątrz paska (przesuwa się razem z widokiem), a gdy pasek jest za krótki – obok niego
        if (bw >= tw + 6) g.dyn.append(h('div', { style: { ...chip, left: Math.min(Math.max(xs + 3, ov + 4), xe - tw - 3) + 'px' } }, label));
        else g.dyn.append(h('div', { style: { ...chip, left: xe + 6 + 'px' } }, label));
        continue;
      }
      const fill = fillOf(r), ink = fill === r.color ? r.ink : inkOn(fill), box = h('div', { title: tip, onclick: () => selectRow(r.uid), style: { cursor: 'pointer', position: 'absolute', zIndex: 1, left: xs + 'px', top: i * ROW + 2 + 'px', width: Math.max(2, xe - xs) + 'px', height: ROW - 4 + 'px', border: r.critical ? '2px solid #d00000' : '1px solid #000', boxSizing: 'border-box', background: fill, color: fill === DONE_BAR ? '#000' : ink, fontSize: FONT + 'px', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', opacity: r.inactive ? 0.5 : 1 } });
      if (r.pct > 0 && fill !== DONE_BAR) box.append(h('div', { style: { position: 'absolute', left: 0, top: ROW - 4 - 6 - 2 + 'px', height: '5px', width: r.pct + '%', background: 'rgba(0,0,0,.65)' } }));
      const label = `${lpName(r)}${r.hours != null ? ' · ' + num(r.hours) + ' h' : ''}`;
      if (Math.max(2, xe - xs) >= textW(label, FONT) + 8) box.append(h('span', { style: { position: 'absolute', left: '3px', top: Math.max(0, (ROW - 4 - FONT * 1.25) / 2) + 'px', lineHeight: '1.25' } }, label));
      else g.dyn.append(h('div', { style: { position: 'absolute', zIndex: 2, left: Math.max(xe, xs + 2) + 5 + 'px', top: i * ROW + 2 + 'px', fontSize: FONT + 'px', whiteSpace: 'nowrap', lineHeight: ROW - 4 + 'px', pointerEvents: 'none', background: 'rgba(255,255,255,.8)', color: '#000', padding: '0 3px' } }, label));
      g.dyn.append(box);
    }
    drawLinks(g, from, to);
  }
  const ROLE = { pred: { c: '#1a73e8', w: 2.2, dash: '' }, succ: { c: '#1b8a2e', w: 2.2, dash: '' }, other: { c: '#555555', w: 1, dash: '4 3' } };
  function drawLinks(g, from, to) {
    const list = linksFor(st.sched, st.sel, st.deps); if (!list.length) return;
    const X = (ms) => (ms - g.startMs) / HOUR * g.HR, parts = [], used = new Set();
    for (const { link: l, role } of list) {
      const ia = g.idx.get(l.from), ib = g.idx.get(l.to); if (ia == null || ib == null) continue;
      if (Math.max(ia, ib) < from || Math.min(ia, ib) >= to) continue;
      const A = st.rows[ia], B = st.rows[ib]; if (A.start == null || B.start == null) continue;
      const a = { x0: X(A.start), x1: Math.max(X(A.start), X(A.end == null ? A.start : A.end)), y: ia * g.ROW + g.ROW / 2 }, b = { x0: X(B.start), x1: Math.max(X(B.start), X(B.end == null ? B.start : B.end)), y: ib * g.ROW + g.ROW / 2 };
      const rs = l.critical && role === 'other' ? { c: '#e00000', w: 1.6, dash: '' } : l.critical ? { c: '#e00000', w: 2.4, dash: '' } : ROLE[role];
      const pts = linkPoints(l.type, a, b, { gap: Math.max(6, 9 * st.scale), row: g.ROW }), id = rs.c.slice(1); used.add(rs.c);
      const mid = pts[Math.floor(pts.length / 2)], lbl = l.type !== 'FS' || l.lagText ? `${REL[l.type]}${l.lagText}` : '';
      parts.push(`<path d="${pathOf(pts, 4)}" fill="none" stroke="${rs.c}" stroke-width="${rs.w}"${rs.dash ? ` stroke-dasharray="${rs.dash}"` : ''} marker-end="url(#mppA${id})" style="pointer-events:stroke"><title>${esc(`${l.fromLp} → ${l.toLp}: ${REL_LONG[l.type]}${l.lagText ? ', opóźnienie ' + l.lagText : ''}`)}</title></path>`);
      if (lbl && role !== 'other') parts.push(`<text x="${mid[0] + 3}" y="${mid[1] - 3}" font-size="${Math.max(9, 10 * st.scale)}" font-weight="700" fill="${rs.c}" stroke="#fff" stroke-width="2.5" paint-order="stroke">${esc(lbl)}</text>`);
    }
    if (!parts.length) return;
    const defs = [...used].map((c) => `<marker id="mppA${c.slice(1)}" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto"><path d="M0,0 L9,4.5 L0,9 z" fill="${c}"/></marker>`).join('');
    const svg = h('div', { style: { position: 'absolute', zIndex: 4, pointerEvents: 'none', left: 0, top: 0, width: g.chartW + 'px', height: g.n * g.ROW + 'px' } });
    svg.innerHTML = `<svg width="${g.chartW}" height="${g.n * g.ROW}" style="overflow:visible"><defs>${defs}</defs>${parts.join('')}</svg>`;
    svg.querySelectorAll('path[stroke]').forEach((p) => { p.style.pointerEvents = 'stroke'; });
    g.dyn.append(svg);
  }
  const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  body.addEventListener('scroll', () => requestAnimationFrame(paintWindow));

  // ---------- zaznaczenie i pasek zależności ----------
  function selectRow(uid) { st.sel = uid; paintWindow(); paintSelBar(); }
  function goTo(uid) {
    const r = st.sched.byUid.get(uid); if (!r) return;
    let p = r.parentUid == null ? null : st.sched.byUid.get(r.parentUid); let changed = false;
    while (p) { if (st.collapsed.delete(p.uid)) changed = true; p = p.parentUid == null ? null : st.sched.byUid.get(p.parentUid); }
    if (!st.rows.some((x) => x.uid === uid)) { st.q = ''; searchIn.value = ''; st.flt = 'all'; st.filters = {}; changed = true; }
    st.sel = uid; if (changed) redraw(); else { paintWindow(); paintSelBar(); }
    const i = (st.geom.idx.get(uid) ?? 0), y = i * st.geom.ROW + st.geom.HEAD; body.scrollTop = Math.max(0, y - body.clientHeight / 2);
    if (r.start != null) { const x = (r.start - st.geom.startMs) / HOUR * st.geom.HR + st.geom.LEFT; if (x < body.scrollLeft + st.geom.LEFT || x > body.scrollLeft + body.clientWidth - 80) body.scrollLeft = Math.max(0, x - st.geom.LEFT - 80); }
  }
  function scrollToMs(ms) { const g = st.geom; if (!g) return; body.scrollLeft = Math.max(0, (ms - g.startMs) / HOUR * g.HR); }
  function paintSelBar() {
    clear(selBar); const r = st.sel != null && st.sched ? st.sched.byUid.get(st.sel) : null;
    if (!r) { selBar.style.display = 'none'; return; }
    selBar.style.display = 'block';
    const chip = (l, other) => { const o = st.sched.byUid.get(other); const x = h('button', { class: 'btn small', style: { margin: '1px 3px 1px 0', fontSize: '11px', color: '#000', background: l.critical ? '#ffe0de' : relTint[l.type] || '#fff' }, title: `${REL_LONG[l.type]}${l.lagText ? ', opóźnienie ' + l.lagText : ''}`, onclick: () => goTo(other) }, `${o ? o.lp : '?'} ${o ? o.name.slice(0, 40) : ''}${l.type !== 'FS' || l.lagText ? ` (${REL[l.type]}${l.lagText})` : ''}`); return x; };
    selBar.append(h('div', {}, h('b', {}, `${r.lp} ${r.name}`), `  ·  ${fDT(r.start)} → ${fDT(r.end)}${r.durText ? '  ·  ' + r.durText : ''}  ·  ${r.pct}%${r.resourceText ? '  ·  ' + r.resourceText : ''}${r.critical ? '  ·  ' : ''}`, r.critical ? h('b', { style: { color: '#c00000' } }, 'ścieżka krytyczna') : null,
      h('button', { class: 'btn small', style: { marginLeft: '8px' }, onclick: () => detail(r) }, 'Właściwości'), h('button', { class: 'btn small', style: { marginLeft: '4px' }, onclick: () => { st.sel = null; paintWindow(); paintSelBar(); } }, '✕')),
      h('div', {}, h('span', { style: { color: '#1a73e8', fontWeight: 700 } }, `← Poprzednicy (${r.preds.length}): `), ...(r.preds.length ? r.preds.map((l) => chip(l, l.from)) : [h('span', { class: 'muted' }, 'brak')])),
      h('div', {}, h('span', { style: { color: '#1b8a2e', fontWeight: 700 } }, `→ Następniki (${r.succs.length}): `), ...(r.succs.length ? r.succs.map((l) => chip(l, l.to)) : [h('span', { class: 'muted' }, 'brak')])));
  }
  function detail(r) {
    const kv = (rows) => h('table', { class: 't', style: { width: '100%', margin: '4px 0' } }, h('tbody', {}, ...rows.filter((x) => x[1] !== '' && x[1] != null).map(([k, v]) => h('tr', {}, h('td', { class: 'left', style: { fontWeight: 600, width: '34%' } }, k), h('td', { class: 'left' }, v)))));
    const relTable = (list, key) => (list.length ? h('table', { class: 't', style: { width: '100%' } }, h('thead', {}, h('tr', {}, ...['lp.', 'Zadanie', 'Relacja', 'Opóźn.'].map((x) => h('th', {}, x)))), h('tbody', {}, ...list.map((l) => { const o = st.sched.byUid.get(l[key]); return h('tr', { style: { cursor: 'pointer' }, onclick: () => { dlg.close(); goTo(l[key]); } }, h('td', { class: 'left' }, o ? o.lp : ''), h('td', { class: 'left' }, o ? o.name : ''), h('td', { class: 'left', title: REL_LONG[l.type] }, REL[l.type]), h('td', {}, l.lagText || '')); }))) : h('div', { class: 'muted' }, 'brak'));
    const varDays = r.bEnd != null && r.end != null ? Math.round((r.end - r.bEnd) / DAY) : null;
    const dlg = modal(`${r.lp}  ${r.name}`, h('div', { style: { maxHeight: '70vh', overflow: 'auto' } },
      kv([['Numer w MS Project', `ID ${r.id}`], ['Start', fDT(r.start)], ['Koniec', fDT(r.end)], ['Czas', r.durText], ['Czas [h]', r.hours == null ? '' : num(r.hours)], ['% wykonania', r.pct + '%'], ['Zapas całkowity', r.slackDays == null ? '' : num(r.slackDays) + ' d'],
        ['Zasoby', r.resourceText], ['Stanowisko programu', r.station || '—'], ['Typ', [r.critical ? 'ścieżka krytyczna' : '', r.milestone ? 'kamień milowy' : '', r.summary ? 'sumaryczne' : '', r.manual ? 'planowane ręcznie' : '', r.inactive ? 'nieaktywne' : '', r.late ? 'opóźnione' : ''].filter(Boolean).join(', ')],
        ['Ograniczenie', r.constraint ? `${r.constraint}${r.constraintDate ? ' ' + fD(r.constraintDate) : ''}` : ''], ['Termin graniczny', r.deadline ? fD(r.deadline) : ''], ['Plan bazowy', r.bStart != null ? `${fD(r.bStart)} → ${fD(r.bEnd)}` : ''], ['Odchylenie końca od bazowego', varDays == null ? '' : `${varDays > 0 ? '+' : ''}${varDays} d`]]),
      h('h4', { style: { margin: '8px 0 2px', color: '#1a73e8' } }, `Poprzednicy (${r.preds.length}) – w programie: kolumny Z1–Z4`), relTable(r.preds, 'from'),
      h('h4', { style: { margin: '8px 0 2px', color: '#1b8a2e' } }, `Następniki (${r.succs.length})`), relTable(r.succs, 'to'),
      r.notes ? h('div', {}, h('h4', { style: { margin: '8px 0 2px' } }, 'Notatki'), h('div', { style: { whiteSpace: 'pre-wrap', fontSize: '12px' } }, r.notes)) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => dlg.close() }, 'Zamknij'))), { wide: true });
  }
  // ---------- zasoby → stanowiska ----------
  function resourcesDialog() {
    if (!st.sched) { toast('Najpierw otwórz plik .mpp.', true); return; }
    const names = st.sched.resources.map((r) => r.name); if (!names.length) { toast('W pliku nie ma przypisanych zasobów.'); return; }
    const sels = names.map((n) => { const cur = Object.prototype.hasOwnProperty.call(st.resMap, n) ? st.resMap[n] : '(auto)'; const s = h('select', {}, h('option', { value: '(auto)' }, 'automatycznie (po nazwie)'), h('option', { value: '' }, 'bez stanowiska (kolor z palety)'), ...st.stations.map((x) => h('option', { value: x.name }, x.name))); s.value = cur; return [n, s]; });
    const dlg = modal('Zasoby z pliku → stanowiska programu', h('div', {}, h('p', { class: 'muted', style: { margin: '2px 0 6px' } }, 'Pasek zadania ma kolor stanowiska przypisanego do pierwszego zasobu. Przypisania zostają zapamiętane na tym komputerze.'),
      h('div', { style: { maxHeight: '50vh', overflow: 'auto' } }, h('table', { class: 't' }, h('thead', {}, h('tr', {}, h('th', {}, 'Zasób'), h('th', {}, 'Zadań'), h('th', {}, 'Stanowisko'))), h('tbody', {}, ...st.sched.resources.map((r, i) => h('tr', {}, h('td', { class: 'left' }, r.name), h('td', {}, String(r.n)), h('td', {}, sels[i][1])))))),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => dlg.close() }, 'Anuluj'), h('button', { class: 'btn primary', onclick: () => { const map = {}; for (const [n, s] of sels) if (s.value !== '(auto)') map[n] = s.value; st.resMap = map; lsSet(LS.resmap, map); dlg.close(); const keep = st.sel; build(true); st.sel = keep; redraw(); } }, 'Zapisz'))));
  }
  // ---------- udostępnianie: MS Project XML (otwiera się w MS Project; „Zapisz jako” → .mpp), Excel, PDF, HTML ----------
  function shareDialog() {
    if (!st.sched || !st.rows.length) return toast('Najpierw wczytaj plik harmonogramu', true);
    const opt = { fmt: lsGet('zks.mpp.share', 'xml'), all: false };
    const FM = [['xml', 'MS Project (XML .xml – otwiera się w MS Project, tam „Zapisz jako” .mpp)'], ['xlsx', 'Excel (.xlsx)'], ['pdf', 'PDF (tabela + wykres, A3 poziomo)'], ['html', 'HTML (samodzielny plik z wykresem)']];
    const radios = FM.map(([k, l]) => h('label', { style: { display: 'block', margin: '3px 0' } }, h('input', { type: 'radio', name: 'mppshare', checked: k === opt.fmt, onchange: () => { opt.fmt = k; lsSet('zks.mpp.share', k); } }), ' ' + l));
    const allCb = h('input', { type: 'checkbox', onchange: (e) => { opt.all = e.target.checked; } });
    const info = h('div', { class: 'muted', style: { margin: '6px 0' } }, `Wiersze jak na ekranie: ${st.rows.length} z ${st.sched.rows.length}. Kolumny: widoczne.`);
    const go = h('button', { class: 'btn primary', onclick: async () => {
      go.disabled = true;
      try {
        const rows = opt.all ? st.sched.rows : st.rows, cs = cols(), title = (st.sched.title || 'Harmonogram').replace(/[\\/:*?"<>|]/g, '_'), base = title + '_' + new Date().toISOString().slice(0, 10);
        const sub = `Udostępniono ${plDt(localNow().getTime())} · wierszy: ${rows.length}`;
        let ok = false;
        if (opt.fmt === 'xml') ok = await window.zks.saveFile(base + '.xml', 'application/xml', btoa(unescape(encodeURIComponent(mspdiXml(st.sched, rows, { title })))));
        else if (opt.fmt === 'xlsx') ok = await window.zks.saveFile(base + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', toBase64(xlsxBytes(rows, cs, val, { title })));
        else if (opt.fmt === 'html') ok = await window.zks.saveFile(base + '.html', 'text/html', btoa(unescape(encodeURIComponent(shareHtml(rows, cs, val, { title, subtitle: sub })))));
        else ok = await window.zks.savePdf(shareHtml(rows, cs, val, { title, subtitle: sub }), { name: base + '.pdf', pageSize: 'A3', landscape: true });
        if (ok) { toast('Zapisano ' + base + '.' + opt.fmt); md.close(); }
      } catch (e) { toast('Nie zapisano: ' + (e.message || e), true); }
      go.disabled = false;
    } }, 'Zapisz plik…');
    const md = modal('Udostępnij harmonogram', h('div', { style: { minWidth: '460px' } }, h('b', {}, 'Format:'), ...radios, h('label', { style: { display: 'block', marginTop: '6px' } }, allCb, ' wszystkie wiersze (ignoruj filtry i zwinięcia)'), info,
      h('div', { class: 'muted' }, 'Prawdziwy plik .mpp (format binarny) może zapisać tylko MS Project – dlatego dostajesz plik XML MS Project, który MS Project otwiera jak zwykły harmonogram.'),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => md.close() }, 'Anuluj'), go)));
  }
  async function copyRows() {
    if (!st.rows.length) return;
    const head = ['lp.', 'Z1', 'Z2', 'Z3', 'Z4', 'Opis operacji / nazwa', 'Start', 'Czas [h]', 'Koniec', '% wyk.', 'Stan.', 'Następniki', 'Zapas [d]', 'ID'];
    const lines = [head.join('\t'), ...st.rows.map((r) => [r.lp, ...r.predCells, '  '.repeat(Math.max(0, r.level - 1)) + r.name, fDH(r.start), r.hours == null ? '' : num(r.hours), fDH(r.end), r.pct, r.station || r.resource, r.succText, r.slackDays == null ? '' : num(r.slackDays), r.id].join('\t'))];
    try { await navigator.clipboard.writeText(lines.join('\n')); toast(`Skopiowano ${st.rows.length} wierszy (wklej w Excelu)`); } catch { toast('Schowek zablokowany', true); }
  }
  // ---------- święta, przeciąganie pliku, klawisze ----------
  m.root.addEventListener('dragover', (e) => { e.preventDefault(); });
  m.root.addEventListener('drop', (e) => { e.preventDefault(); const fs = e.dataTransfer && e.dataTransfer.files ? [...e.dataTransfer.files] : []; if (fs.length) loadFiles(fs); });
  const onKey = (e) => {
    if (!st.sched || !st.rows.length || (document.activeElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName))) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const i = st.rows.findIndex((r) => r.uid === st.sel), j = Math.max(0, Math.min(st.rows.length - 1, (i < 0 ? 0 : i) + (e.key === 'ArrowDown' ? 1 : -1))); e.preventDefault(); goTo(st.rows[j].uid); }
  };
  document.addEventListener('keydown', onKey);
  const mo = new MutationObserver(() => { if (!root.isConnected) { document.removeEventListener('keydown', onKey); mo.disconnect(); } }); mo.observe(document.body, { childList: true, subtree: true });
  const api = { m, st, body, redraw, goTo, selectRow, reload: () => { build(); }, repaint: () => paintWindow() };
  if (schedFactory) { st.fileName = fileName; build(); }
  else if (result) { const komis = detectKomis(result.props && result.props.title, fileName); st.files = [{ name: fileName || 'plik.mpp', size: 0, buf: null, store: storeFromResult(result, { komis, fileName }), komis, hash: '', saved: true, fromDb: false, at: Date.now() }]; build(true); }   // gotowy wynik czytnika (testy / podgląd bez pliku)
  else { redraw(); loadMppSession().then((list) => { if (!list.length || st.files.length) return; st.files = list.map((x) => ({ name: x.name, size: x.size, buf: null, store: x.store, komis: x.komis, hash: x.hash, saved: x.saved, fromDb: x.fromDb, at: x.at })); build(true); toast(`Przywrócono z pamięci programu: ${list.length} ${list.length === 1 ? 'plik' : 'plików'}`); }).catch(() => {}); }
  return Object.assign(m, { api });
}
