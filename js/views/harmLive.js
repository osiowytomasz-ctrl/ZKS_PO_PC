// Harmonogram (baza Firebase): widok klasyczny jak w arkuszu. Jedna tabela: z lewej dane (kolumny jak w pliku), z prawej oś czasu z paskami w tych samych wierszach.
// Dane twarde edytujesz w komórkach; Start, Koniec i klucz liczy program. Przycisk „Ukryj dane” chowa kolumny z listy ukrywanych (domyślnie „czerwone”).
import { h, clear, modal, toast, columnFilterDialog, confirmBox } from '../ui.js';
import { datePickerDialog, calendarButton } from './datePicker.js';
import * as H from '../logic/harm.js';
import { visibleRows, filterOptions, sortRows, rangeFilter, isRangeFilter } from '../logic/tableFilter.js';
import { buildHarmData, stationList, DEFAULT_STATIONS, fmtDt, arrangeRows, subParent, subOps, reorderIds, reorderPlan, withKomisRows, isKomisId, KOMIS_PREFIX, lpCompare } from '../logic/harmModel.js';
import { watchHarm, saveSettings, setOpsSource, undoLast, onUndoChange, restoreBackup, applyTree, archiveOps, loadArchive, restoreFromArchive, updateOps, startSandbox, stopSandbox, startDraft, draftCount, draftChanges, draftDiscard, commitDraft, draftActive, migrateToNewIds, setHarmUser } from '../harmStore.js';
import { planDrag, canDrag, isLocked, cycles as dragCycles, stationQueue, queueAnchor } from '../logic/harmDrag.js';
import { archiveCandidates } from '../logic/harmArchive.js';
import { backupData, backupLegacyData, backupText, parseBackup, backupDiff, backupFileName } from '../logic/harmBackup.js';
import { hasLegacyIds, convertLegacyOps, reportLines } from '../logic/harmMigrate.js';
import { COLS, FILTER_COLS, LP_VIRTUAL, saveCell, removeOp, addDialog, predPicker, predSuggest } from './harmEdit.js';
import { komisOfId, restOfId, LP_MODES } from '../logic/harmId.js';
import { treeEditor } from './harmTreeEditor.js';
import { iconSvg } from './harmIcons.js';
import { parseSheetColor } from '../logic/common.js';
import { INTERVALS, DEFAULT_INTERVAL, intervalOf, axisStartMs, buildCells, holidayMap, sampleLabel, MAX_SHIFT_DAYS, rangeEndMs, inRange, findHits } from '../logic/harmAxis.js';
import { parseDateTime } from '../logic/harmImport.js';
import { dayOf, daySlots, firebaseDayPeople, matchOperators, shiftWindows, operatorSegments, uncoveredSegments, dayTasks } from '../logic/harmDay.js';
import { shareDialog } from './harmShare.js';
import { openMppViewer } from './harmMpp.js';
import { fine } from '../logic/accessOverlay.js';
import { registerDirty, notifyDirty } from '../logic/dirty.js';
import { firebase, harmLevel, onHarmLevel } from '../fb.js';
import { watchGrafik } from '../grafikStore.js';
import * as F from '../logic/grafikFb.js';
import { harmAccess, legacyLevel } from '../logic/harmAccess.js';
import { findIssues, issuesByOp, conflictPath } from '../logic/harmIssues.js';
import { colTiles, sortInfo } from './colTiles.js';   // kafelki kolumn w oknie widoku
import { harmHelpButton } from './harmHelp.js';   // instrukcja – „i” w niebieskim kółku
import { startSources } from '../logic/schedule.js';
import { makeView, stateFromItems, itemsFromState, moveItem, cleanViews, itemLabel, viewMatches } from '../logic/harmViews.js';   // Moje widoki
import { reportIntervals, actualSegments, reportHorizon, daysToLoad, segHours, historyIntervals, historySpan, dayEndMs, assignIntervals, actualSummary, stationDayWindows, grafikPieces } from '../logic/harmActual.js';   // faktyczne godziny z raportów (opcja paska)
import { stationFor } from '../logic/kierStations.js';
import { MPK_DEFAULT, canDownloadHistory, histCacheState, histCacheText } from '../logic/kierownik.js';
import { moduleLevelOf } from '../logic/moduleLevels.js';
import { komisEntry, describe as komisDescribe, loadKomisDict, onKomisDict } from './komisDictUi.js';   // słownik zleceń z Kierownika: klient i opis komisu
import { openHarmSummary } from './harmSummary.js';   // zestawienie operacji III, II, I w tabelach z filtrami   // okno „Operacja”: skąd ten start

const BASE = { hour: 0.75, row: 26, font: 12 };
const DEFAULT_LAYOUT = { rowH: 26, dateW: 104 };   // dateW dopasowana do „dd.mm.rrrr hh”
const DEFAULT_KEEP = new Set(['lp', 'start', 'koniec', 'station']);   // kolumny, które zostają po „Ukryj dane”
const LS = { chart: 'zks.harm.chartOpt', confirm: 'zks.harm.confirmChanges', filters: 'zks.harm.filters', komis: 'zks.harm.komisSummary', hide: 'zks.harm.hideSet', mode: 'zks.harm.hideMode', layout: 'zks.harm.layout', interval: 'zks.harm.interval', levels: 'zks.harm.hiddenLevels', shift: 'zks.harm.shift', scale: 'zks.harm.scale', endOn: 'zks.harm.rangeEndOn', end: 'zks.harm.rangeEnd', actual: 'zks.harm.actualHours', actualGraf: 'zks.harm.actualGrafik', hideNoStart: 'zks.harm.hideNoStart', hideDone: 'zks.harm.hideDone', views: 'zks.harm.views' };
const CELL_W = 18;            // szerokość kolumny osi przy skali 100% (px) dla pełnego interwału
const HOLIDAY_BG = '#800000';  // święta: bordowe tło, biała pogrubiona czcionka
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* brak pamięci przeglądarki */ } };
const ZAK_BAR = '#93c47d';

// Filtry i sortowanie kolumn zapamiętane na tym komputerze (wartości filtra jako listy; tylko znane kolumny)
function loadFilters() {
  const saved = lsGet(LS.filters, {}) || {};
  const keys = new Set(FILTER_COLS.map((c) => c.key));
  const filters = {};
  for (const [k, v] of Object.entries(saved.filters || {})) {
    if (!keys.has(k)) continue;
    if (Array.isArray(v)) filters[k] = new Set(v.map(String));
    else if (v && v.range) filters[k] = rangeFilter(v.from, v.to);   // zakres dat
  }
  const sorts = (Array.isArray(saved.sorts) ? saved.sorts : []).filter((x) => x && keys.has(x.key)).map((x) => ({ key: x.key, ascending: x.ascending !== false }));
  return { filters, sorts };
}

// znacznik stanowiska na pasku (10 px koloru maszyny na początku paska): czarny X zamknięty z lewej i z prawej
const STATION_X = `url("data:image/svg+xml,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10' preserveAspectRatio='none'><path d='M0 0L10 10M10 0L0 10M0.5 0V10M9.5 0V10' stroke='black' stroke-width='1.2' fill='none' vector-effect='non-scaling-stroke'/></svg>")}")`;

export function mountHarmLive(el, appCtx) {
  const st = {
    m: null, days: null, data: null, endOn: !!lsGet(LS.endOn, false), endShift: Math.max(-MAX_SHIFT_DAYS, Math.min(MAX_SHIFT_DAYS, Math.round(Number(lsGet(LS.end, 30))) || 0)), find: { q: '', hits: [], cur: -1 }, ...loadFilters(), shift: Math.max(-MAX_SHIFT_DAYS, Math.min(MAX_SHIFT_DAYS, Math.round(Number(lsGet(LS.shift, -3))) || 0)), interval: intervalOf(lsGet(LS.interval, DEFAULT_INTERVAL)).id, scale: Math.max(0.5, Math.min(2.5, Number(lsGet(LS.scale, 1)) || 1)), editing: false, pending: false,
    hideSet: new Set(lsGet(LS.hide, COLS.filter((c) => !DEFAULT_KEEP.has(c.key)).map((c) => c.key))), compact: !!lsGet(LS.mode, false),
    // podsumowanie komisów: show – paski widoczne, inline – przy pierwszym wystąpieniu komisu (zamiast na górze), filter – filtry i sortowanie także dla pasków
    komisOpt: { show: true, inline: false, filter: false, ...lsGet(LS.komis, {}) },
    confirmChanges: false,   // zmiana komórki bez okna potwierdzenia (opcja usunięta)
    // wykres: pola napisu na pasku (w tej kolejności), wielkość czcionki napisów [px przy 100%; 0 = jak w tabeli], kolor komisu na pasku
    chartOpt: { fields: ['komis', 'element', 'hours'], font: 0, ...lsGet(LS.chart, {}), komisColor: true },   // kolor komisu na pasku – zawsze   // okno potwierdzenia przed zapisem zmiany komórki
    // faktyczne godziny z raportów: on – pasek operacji pocięty na odcinki pracy i przerwy; cards / obst / days – wczytane karty pracy (pamięć modułu)
    views: cleanViews(lsGet(LS.views, []), [...FILTER_COLS.map((c) => c.key), ...COLS.map((c) => c.key)]),   // Moje widoki (kafelki pod paskiem narzędzi)
    hideSnap: null,   // ukrywanie operacji: lista ustalona przy włączeniu (zmiana dat nie chowa ani nie pokazuje) – { noStart: Set, done: Set }
    hideNoStart: !!lsGet(LS.hideNoStart, false), hideDone: !!lsGet(LS.hideDone, false),   // Ustawienia: ukryj operacje bez „Start zlec.” / zakończone
    actual: { on: !!lsGet(LS.actual, false), graf: !!lsGet(LS.actualGraf, false), cards: {}, obst: {}, days: new Set(), komisMap: null, mpk: null, loading: false, memo: null, hist: null, histLoading: false, waiters: [] },   // hist – linie z archiwum Kierownika (na żądanie)
    issues: [], issueMap: new Map(), cursor: null, path: null,   // path – pokazywana ścieżka konfliktu (linie na wykresie)
      // konflikty i błędy (liczone na bieżąco), aktywna komórka (nawigacja jak w Excelu)
    collapsed: new Set(), hiddenLevels: new Set((lsGet(LS.levels, []) || []).filter((x) => [1, 2, 3].includes(x))), selected: null, rows: [], chart: null, geom: null, layout: { ...DEFAULT_LAYOUT, ...lsGet(LS.layout, {}) },
  };
  const saveFilters = () => lsSet(LS.filters, { filters: Object.fromEntries(Object.entries(st.filters).map(([k, v]) => [k, isRangeFilter(v) ? { range: true, from: v.from, to: v.to } : [...v]])), sorts: st.sorts });
  let syncTools = () => {};
  // poziom dostępu (GOD / MASTER / CLERIK / TOURIST / ---) z tokenu Firebase; bez niego (stary serwer) – jak dotychczas wg uprawnień Planu/Grafiku
  const baseAcc = () => harmAccess(harmLevel() ?? legacyLevel(appCtx && appCtx.user && appCtx.user.permissions));
  // w symulacji (od CLERIK) wolno zmieniać wszystko na kopii danych – zapis do bazy jest wtedy wyłączony (harmStore: piaskownica)
  const acc = () => { const a = baseAcc(); return st.sim && a.sim ? { ...a, add: true, edit: true, del: true } : a; };
  // drobne elementy z tabeli uprawnień (domyślnie DZIEDZICZ – jak element nadrzędny): [base] – prawo nadrzędnego w kodzie
  const can = (id, base, kind = 'edit') => fine('harmonogram.' + id, baseAcc().level, base, kind);
  const offLevel = onHarmLevel(() => { if (!el.isConnected) { offLevel(); return; } syncTools(); recompute(); });
  const offDict = onKomisDict(() => { if (!el.isConnected) { offDict(); return; } paintWindow(); });   // słownik zleceń wczytany – odśwież podpowiedzi i klienta
  loadKomisDict();
  setOpsSource(() => (st.m ? st.m.opsByLp : {}));   // stan sprzed zmiany – do cofania
  // Zmiana komórki: informacja o zmianie i potwierdzenie (można wyłączyć w Ustawieniach), potem zapis; po zapisie można cofnąć (↶, Ctrl+Z)
  const saveWithConfirm = async (id, col, oldText, newText) => {
    if (String(oldText ?? '').trim() === String(newText ?? '').trim()) return false;
    if (!acc().edit) { toast(`Poziom ${acc().label}: edycja jest zablokowana`); return false; }
    const lp = id;
    if (st.confirmChanges && !(await confirmBox('Potwierdź zmianę', `Operacja ${lp}\n${col.title}:  „${String(oldText || '').trim() || '—'}”  →  „${String(newText || '').trim() || '—'}”\n\nZapisać zmianę?`, 'Zapisz'))) return false;
    const ok = await saveCell(st.m.opsByLp, id, col, String(newText ?? '').trim());
    if (ok) toast(draftActive() ? `Zmieniono: ${col.title} operacji ${lp} (niezapisane – „Zapisz zmiany” na górze). Cofnij: ↶ albo Ctrl+Z` : `Zapisano: ${col.title} operacji ${lp}. Cofnij: ↶ albo Ctrl+Z`);
    return ok;
  };
  const doUndo = async () => {
    if (!acc().edit) return;
    try { const label = await undoLast(); toast(label ? `Cofnięto: ${label}` : 'Nie ma zmian do cofnięcia'); }
    catch (e) { toast('Nie cofnięto: ' + (e.code === 'permission-denied' ? 'brak uprawnień do edycji' : e.message || e)); }
  };   // stan ikon paska (ustawiany niżej)
  const body = h('div', { class: 'table-wrap', style: { flex: 1, minHeight: 0, minWidth: 0, position: 'relative', overflow: 'auto' } });
  const noMin = (t) => String(t ?? '').replace(/^(\d{2}\.\d{2}\.\d{4} \d{2}):\d{2}$/, '$1');   // wyświetlanie „dd.mm.rrrr hh” (bez minut)
  const val = (row, col) => (col.virtual === 'komis' ? (row.komisRow ? String(row.komis ?? '') : komisOfId(row.id) || String(row.komis ?? '')) : col.virtual === 'rest' ? (row.komisRow ? '' : restOfId(row.lp || row.id)) : col.isDate ? noMin(row[col.key]) : col.key === 'hours' ? String(row.hoursShown ?? '') : String(row[col.key] ?? ''));
  let measureCtx = null;
  const textW = (text, font, bold) => { try { measureCtx = measureCtx || document.createElement('canvas').getContext('2d'); measureCtx.font = `${bold ? 'bold ' : ''}${font}px ${getComputedStyle(document.body).fontFamily}`; return measureCtx.measureText(text).width; } catch { return text.length * font * 0.6; } };
  // paski podsumowania komisów do pokazania: bez filtrów i sortowania, chyba że w ustawieniach zaznaczono „filtrowanie i sortowanie”
  const komisSummaryList = () => {
    if (!st.komisOpt.show || !st.data || !st.data.komisRows) return [];
    let list = [...st.data.komisRows.values()];
    if (st.komisOpt.filter) { list = visibleRows(list, FILTER_COLS, st.filters, val); if (st.sorts.length) list = sortRows(list, FILTER_COLS, st.sorts, val); }
    return list;
  };
  // napis na pasku wykresu z pól wybranych w Ustawieniach (kolejność jak na liście)
  const CHART_FIELDS = [['lp', 'lp.'], ['komis', 'Komis'], ['client', 'Klient'], ['element', 'Opis'], ['hours', 'Czas [h]'], ['station', 'Stanowisko'], ['start', 'Start'], ['koniec', 'Koniec'], ['wysylka', 'Wysyłka']];
  const chartLabel = (r) => st.chartOpt.fields.map((k) => (k === 'hours' ? r.godziny : k === 'station' ? r.stanowisko : ['start', 'koniec', 'wysylka'].includes(k) ? noMin(r[k]) : r[k]))
    .map((v) => String(v ?? '').trim()).filter(Boolean).join(' - ');
  // tło paska: kolor maszyny; z opcją „kolor komisu” – 10 px koloru maszyny na początku paska (przekreślone X), koniec paska zamknięty ramką, reszta w kolorze komisu z Ustawień
  const barBackground = (r, stationColor) => {
    const kc = st.chartOpt.komisColor ? komisColor(r.komis) : null;
    return kc ? `${STATION_X} left top / 10px 100% no-repeat, `
      + `linear-gradient(to right, ${stationColor} 0 10px, ${parseSheetColor(kc.bg, stationColor)} 10px)` : stationColor;
  };
  const shownCols = () => COLS.filter((c) => !(st.compact && st.hideSet.has(c.key)));

  // ---------- dane: baza + grafik z arkusza ----------
  let stop = null, grJson = '';
  const recompute = () => {
    if (!st.m) return;
    if (st.drag && st.drag.kb) { dragStop(); toast('Dane harmonogramu zmieniły się – podgląd przesunięcia przerwany, przesuń jeszcze raz'); }
    if (!acc().view) { st.data = null; clear(body); body.append(h('div', { class: 'err', style: { padding: '12px' } }, 'Brak dostępu do Harmonogramu (poziom ---). Poziom ustawia administrator w zakładce Uzytkownicy, kolumna „Harmonogram”.')); return; }
    st.data = buildHarmData(st.m.opsByLp, st.days || {}, st.m.cfg, H.localNow().getTime());
    scheduleIssues();
    if (st.editing) { st.pending = true; return; }
    draw();
  };
  // seria zmian z bazy (np. kilka paczek naraz) liczona i rysowana raz
  let recomputeTimer = null;
  const recomputeSoon = () => { if (recomputeTimer) return; recomputeTimer = setTimeout(() => { recomputeTimer = null; recompute(); }, 30); };
  // Grafik z bazy Firebase (gr_meta, gr_days) – na żywo, bez odpytywania arkusza: miejsca pracy z kodami na każdy dzień (jak karta graf_norm)
  // od 3 miesięcy wstecz do 12 miesięcy naprzód; st.gr – ostatni stan Grafiku (operatorzy w oknie dnia)
  let grWatch = null, grFirst = true;
  async function loadGrafik() {
    if (grWatch) { grWatch.stop(); grWatch = null; }
    const t = new Date(), y = t.getFullYear(), m = t.getMonth();
    const iso = (yy, mm) => new Date(Date.UTC(yy, mm, 1)).toISOString().slice(0, 10);
    const months = F.monthsBetween(iso(y, m - 3), iso(y, m + 12));
    try {
      grWatch = await watchGrafik(months, ({ meta, months: docs }) => {
        if (!el.isConnected) { if (grWatch) grWatch.stop(); return; }
        const codes = F.unpackMonths(docs).codes;
        const lastDay = (mk) => new Date(Date.UTC(Number(mk.slice(0, 4)), Number(mk.slice(5, 7)), 0)).toISOString().slice(0, 10);
        const isos = months.flatMap((mk) => F.daysBetween(mk + '-01', lastDay(mk)));
        st.gr = { people: (meta && meta.people) || [], codes };
        // jak karta graf_norm z arkusza: tylko miejsca z wpisem i dni z co najmniej jednym wpisem
        const days = {};
        for (const [iso, slots] of Object.entries(F.grafNormDays(st.gr.people, codes, isos))) {
          const f = Object.fromEntries(Object.entries(slots).filter(([, v]) => String(v).trim()));
          if (Object.keys(f).length) days[iso] = f;
        }
        const j = JSON.stringify(days);
        if (j === grJson) return;
        grJson = j; st.days = days; st.hideSnap = null; recompute();   // nowe godziny z Grafiku – lista ukrywanych liczona od nowa
        if (!grFirst) toast('Grafik zaktualizowany'); grFirst = false;
      }, (e) => toast('Grafik z bazy: ' + (e.code === 'permission-denied' ? 'brak uprawnień' : e.message || e)));
    } catch (e) { toast('Grafik z bazy: ' + (e.message || e)); }
  }
  // Zapis zbiorczy po potwierdzeniu: kto może edytować, pracuje na szkicu (kopia w pamięci) – do bazy idzie jeden zapis po kliknięciu „Zapisz zmiany”.
  const draftWanted = () => !st.sim && (baseAcc().edit || baseAcc().add || baseAcc().del);
  function applyLive(m) {
    if (!draftWanted()) { st.m = m; recomputeSoon(); return; }
    const ops = startDraft(m.opsByLp, (o) => { st.m = { ...st.m, opsByLp: o }; syncDraft(); recomputeSoon(); });
    st.m = { ...m, opsByLp: ops }; syncDraft(); recomputeSoon();
  }
  let forceNext = false;   // ⟳ Odśwież: pełne pobranie harmonogramu z bazy (zamiast tylko zmian)
  async function load() {
    clear(body); body.append(h('div', { style: { padding: '12px' } }, 'Łączenie z bazą…'));
    try {
      if (stop) stop();
      // przed wejściem: nowy token z aktualnym poziomem z karty Uzytkownicy (kolumna „Harmonogram”)
      await firebase({ fresh: true });
      if (harmLevel() == null) toast('Serwer nie podaje poziomu dostępu (wdróż nowy Firebase.gs) – tylko przeglądanie');
      syncTools();
      loadGrafik();
      setHarmUser((appCtx && appCtx.user && (appCtx.user.name || appCtx.user.email)) || '');
      stop = await watchHarm((m) => { st.live = m; if (st.sim) { st.simStale = true; syncSim(); return; } applyLive(m); },
        (e) => { clear(body); body.append(h('div', { class: 'err', style: { padding: '12px' } }, 'Błąd bazy: ' + (e.code || '') + ' ' + (e.message || e))); }, { force: forceNext });
      forceNext = false;
    } catch (e) { clear(body); body.append(h('div', { class: 'err', style: { padding: '12px' } }, e.message, ' ', h('button', { class: 'btn small', onclick: load }, 'Ponów'))); }
  }
  // ---------- konflikty i błędy (na bieżąco, po każdej zmianie w bazie) ----------
  let issuesTimer = null;
  function scheduleIssues() {
    clearTimeout(issuesTimer);
    issuesTimer = setTimeout(() => {
      if (!el.isConnected) { if (worker0) worker0.terminate(); worker0 = null; return; }
      if (!st.m || !st.data) return;
      const res = st.data.result || new Map(), ends = new Map(), noStart = new Set();
      for (const [id, v] of res) if (v && v.end != null) ends.set(id, v.end);
      for (const r of st.data.rows) if (r.state === 'no-start') noStart.add(r.id);
      const stations = stationList(st.m.cfg).map((x) => x.name);
      const apply = (issues) => {
        st.issues = issues; st.issueMap = issuesByOp(st.issues);
        syncIssues();
        // pokazywana ścieżka po zmianie danych: przeliczona albo – gdy pętla zniknęła – schowana
        if (st.path) {
          const still = st.issues.some((x) => x.lp === st.path.lp && x.pred === st.path.pred);
          const p = st.path; st.path = null;
          if (still || (!p.loop && (st.m.opsByLp[p.lp]?.preds || []).includes(p.pred))) showPath(p.lp, p.pred);
          else { renderPathBar(); if (p.loop) toast(`Pętla przez ${p.lp} ← ${p.pred} rozwiązana`); }
        }
        if (!st.editing) paintWindow();
      };
      // w osobnym wątku (Web Worker), gdy dostępny; inaczej tutaj (liczenie jest liniowe – 10 000 pozycji ok. 60 ms)
      const worker = issuesWorker();
      if (worker) { const id = ++issuesReq; worker.onmessage = ({ data: r }) => { if (r.id === issuesReq) apply(r.issues); }; worker.postMessage({ id, ops: st.m.opsByLp, ends: [...ends], noStart: [...noStart], stations }); }
      else apply(findIssues(st.m.opsByLp, { ends, noStart, stations: new Set(stations) }));
    }, 250);
  }
  let issuesReq = 0, worker0 = undefined;
  function issuesWorker() {
    if (worker0 !== undefined) return worker0;
    try { worker0 = new Worker(new URL('../issuesWorker.js', import.meta.url), { type: 'module' }); worker0.onerror = () => { worker0 = null; scheduleIssues(); }; }
    catch { worker0 = null; }
    return worker0;
  }
  const issuesBtn = h('button', { class: 'btn small', style: { height: '30px', padding: '0 8px', fontWeight: 700 }, onclick: () => issuesDialog() });
  function syncIssues() {
    const err = st.issues.filter((x) => x.level === 'error').length, warn = st.issues.length - err;
    issuesBtn.textContent = err || warn ? `⚠ ${err}${warn ? ' / ' + warn : ''}` : '✓';
    issuesBtn.style.background = err ? '#c00000' : warn ? '#ffd966' : '#d9ead3';
    issuesBtn.style.color = err ? '#fff' : '#000'; issuesBtn.style.borderColor = err ? '#c00000' : '';
    issuesBtn.title = err || warn ? `Konflikty i błędy: ${err} błędów, ${warn} uwag. Kliknij: lista` : 'Brak konfliktów i błędów';
  }
  // przejście do komórki z problemem: rozwija i pokazuje operację, ustawia kursor
  function goTo(lp, colKey) {
    let i = st.rows.findIndex((r) => r.id === lp);
    if (i < 0) {
      let p = subParent(lp), changed = false;
      while (p) { if (st.collapsed.delete(p)) changed = true; p = subParent(p); }
      if (changed) draw();
      i = st.rows.findIndex((r) => r.id === lp);
    }
    if (i < 0) { toast(`Operacja ${lp} jest ukryta (filtr albo poziom) – wyczyść filtry, aby ją zobaczyć`); return; }
    const cols = st.geom.cols, key = cols.some((c) => c.key === colKey) ? colKey : 'lp';
    setCursor(lp, key);
  }
  function issuesDialog() {
    let level = 'all';
    const list = h('div', { style: { maxHeight: '60vh', overflow: 'auto', fontSize: '13px' } });
    const render = () => {
      clear(list);
      const items = st.issues.filter((x) => level === 'all' || x.level === level);
      if (!items.length) list.append(h('div', { class: 'muted', style: { padding: '8px' } }, 'Brak konfliktów i błędów.'));
      for (const x of items) list.append(h('div', { title: 'Kliknij, aby przejść do komórki' + (x.pred ? ' i pokazać ścieżkę konfliktu' : ''), onclick: () => { m.close(); goTo(x.lp, x.col); if (x.pred) showPath(x.lp, x.pred); else clearPath(); },
        style: { padding: '3px 6px', cursor: 'pointer', borderBottom: '1px solid #eee', color: x.level === 'error' ? '#c00000' : '#7a5a00', fontWeight: x.fix ? 700 : 400, background: x.fix ? '#fff2cc' : '' } },
        (x.level === 'error' ? '⛔ ' : '⚠ ') + x.text));
    };
    const tab = (v, t) => h('button', { class: 'btn small' + (level === v ? ' primary' : ''), onclick: (e) => { level = v; [...e.target.parentNode.children].forEach((b) => b.classList.remove('primary')); e.target.classList.add('primary'); render(); } }, t);
    const err = st.issues.filter((x) => x.level === 'error').length;
    // zbędne zależności (z kolejności suboperacji) – usuwane jednym zapisem, z możliwością cofnięcia
    const red = st.issues.filter((x) => x.kind === 'redundant');
    const cleanBtn = red.length && acc().edit && can('cleanDeps', acc().edit) ? h('button', { class: 'btn small primary', title: 'Usuwa z Z1–Z4 zależności od wcześniejszych suboperacji tej samej operacji (i tak wykonują się po kolei). Można cofnąć ↶.', onclick: async () => {
      if (!(await confirmBox('Usuń zbędne zależności', `Zależności do usunięcia: ${red.length} (w ${new Set(red.map((x) => x.lp)).size} operacjach).\n${red.slice(0, 12).map((x) => x.lp + ' ← ' + x.pred).join(', ')}${red.length > 12 ? ' …' : ''}\n\nHarmonogram się nie zmieni – suboperacje i tak wykonują się po kolei.`, 'Usuń'))) return;
      const byOp = new Map(); for (const x of red) { if (!byOp.has(x.lp)) byOp.set(x.lp, new Set()); byOp.get(x.lp).add(x.pred); }
      const sets = [...byOp].map(([lp, ps]) => { const op = st.m.opsByLp[lp]; return [lp, { ...op, preds: (op.preds || []).filter((p) => !ps.has(p)) }]; });
      try { await applyTree({ remove: sets.map(([lp]) => lp), sets }, `Usunięcie zbędnych zależności: ${red.length}`); m.close(); toast(`Usunięto zbędnych zależności: ${red.length}. Cofnij: ↶`); }
      catch (e) { toast('Nie zapisano: ' + (e.code === 'permission-denied' ? 'brak uprawnień do edycji' : e.message || e)); }
    } }, `Usuń zbędne zależności (${red.length})`) : null;
    const m = modal('Konflikty i błędy harmonogramu', h('div', {}, cleanBtn ? h('div', { class: 'row', style: { marginBottom: '6px' } }, cleanBtn) : null,
      h('p', { class: 'muted', style: { margin: '0 0 6px' } }, 'Sprawdzane na bieżąco po każdej zmianie. Błędy: pętle zależności, brakujący poprzednicy, suboperacja bez operacji nadrzędnej, koniec ręczny przed startem. Uwagi: brak startu, brak czasu, nieznane stanowisko, koniec po wysyłce, zbędna zależność od wcześniejszej suboperacji. Pogrubione na żółto – powiązanie, którego usunięcie rozwiązuje wszystkie pętle. Kliknij pozycję, aby przejść do komórki.'),
      h('div', { class: 'row', style: { gap: '4px', marginBottom: '6px' } }, tab('all', `Wszystkie (${st.issues.length})`), tab('error', `Błędy (${err})`), tab('warn', `Uwagi (${st.issues.length - err})`)),
      list, h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'))), { wide: true });
    render();
  }

  // ---------- ścieżka konfliktu: linie na wykresie od operacji, na którą się czeka, do operacji czekającej ----------
  // Klik w konflikt na liście albo w operację z konfliktem pokazuje łańcuch pętli; pasek nad tabelą wypisuje ogniwa (klik – przejście).
  const pathBar = h('div', { class: 'row panel', style: { display: 'none', flexWrap: 'wrap', gap: '4px', alignItems: 'center', fontSize: '13px', background: '#fff0f0', borderColor: '#e00000' } });
  function showPath(lp, pred) {
    if (!st.m) return;
    let steps = conflictPath(st.m.opsByLp, lp, pred), loop = steps.length > 0;
    if (!loop && st.m.opsByLp[pred]) steps = [{ waiter: lp, on: pred, kind: 'pred', why: `${lp} czeka na koniec ${pred} (poprzednik)`, from: 's', to: 'e', closing: true }];
    if (!steps.length) { clearPath(); return; }
    st.path = { lp, pred, loop, steps, ops: new Set(steps.flatMap((x) => [x.waiter, x.on])) };
    renderPathBar(); paintWindow();
  }
  function clearPath() { if (!st.path) return; st.path = null; renderPathBar(); paintWindow(); }
  // operacja kliknięta w tabeli albo na wykresie: jej pierwsza pętla (jeśli ma); klik poza ścieżką chowa ścieżkę
  function autoPath(id) {
    const own = st.issues.find((x) => x.lp === id && x.kind === 'cycle');
    if (own) { if (!(st.path && st.path.ops.has(id))) showPath(own.lp, own.pred); return; }
    if (st.path && !st.path.ops.has(id)) clearPath();
  }
  function renderPathBar() {
    clear(pathBar);
    if (!st.path) { pathBar.style.display = 'none'; return; }
    pathBar.style.display = 'flex';
    const p = st.path, hiddenN = [...p.ops].filter((id) => !st.rows.some((r) => r.id === id)).length;
    const chip = (id, i) => h('button', { class: 'btn small', title: 'Przejdź do operacji', style: { padding: '0 6px', fontWeight: 700, borderColor: i === 0 ? '#c000c0' : '#e00000' }, onclick: () => goTo(id, 'lp') }, id);
    pathBar.append(h('b', { style: { color: '#c00000' } }, p.loop ? `Pętla zależności (${p.steps.length} ogniw):` : 'Powiązanie:'));
    const order = [p.steps[0].waiter, ...p.steps.map((x) => x.on)];
    order.forEach((id, i) => { if (i) pathBar.append(h('span', { title: p.steps[i - 1].why }, '→')); pathBar.append(chip(id, i)); });
    if (hiddenN) pathBar.append(h('span', { class: 'muted' }, `(${hiddenN} poza widokiem – filtr, poziom albo zwinięte)`));
    pathBar.append(h('span', { class: 'muted', title: p.steps.map((x) => x.why).join('\n') }, 'ⓘ'), h('span', { class: 'grow' }),
      h('button', { class: 'btn small', title: 'Ukryj ścieżkę (Esc)', onclick: clearPath }, '✕'));
  }
  // linie ścieżki na wykresie (w warstwie z paskami); brak terminu operacji (np. w pętli) – linia przy lewej krawędzi widoku wykresu
  function drawPath(g, chart) {
    if (!st.path || !st.data) return;
    const idx = new Map(st.rows.map((r, i) => [r.id, i])), res = st.data.result || new Map();
    const x0 = chart.axisStart.getTime(), X = (ms) => Math.max(0, (ms - x0) / 3600000) * g.HOUR;
    const gutter = Math.max(14, body.scrollLeft - (st.compact ? 0 : g.LEFT) + 24);
    const pos = (id, which) => { const v = res.get(id); const ms = v ? (which === 's' ? v.start : v.end) : null; return ms == null ? gutter : X(ms); };
    const H2 = g.ROW / 2, parts = [];
    for (const id of st.path.ops) { const i = idx.get(id); if (i != null) g.dyn.append(h('div', { style: { position: 'absolute', zIndex: 0, pointerEvents: 'none', left: 0, top: i * g.ROW + 'px', width: g.chartW + 'px', height: g.ROW + 'px', background: 'rgba(224,0,0,.10)' } })); }
    st.path.steps.forEach((s, k) => {
      const ia = idx.get(s.waiter), ib = idx.get(s.on); if (ia == null || ib == null) return;
      const xa = pos(s.waiter, s.from), ya = ia * g.ROW + H2, xb = pos(s.on, s.to), yb = ib * g.ROW + H2;
      const c = s.closing && st.path.loop ? '#c000c0' : '#e00000', bend = Math.max(30, Math.abs(ya - yb) / 4);
      parts.push(`<path d="M${xb},${yb} C${xb + bend},${yb} ${xa - bend},${ya} ${xa},${ya}" fill="none" stroke="${c}" stroke-width="2.5"${s.closing ? ' stroke-dasharray="7 4"' : ''} marker-end="url(#harmArrow${s.closing ? 'C' : ''})"><title>${s.why.replace(/</g, '&lt;')}</title></path>`);
      parts.push(`<circle cx="${xb}" cy="${yb}" r="4" fill="${c}"/>`);
      parts.push(`<text x="${xa + 4}" y="${ya - 4}" font-size="11" font-weight="700" fill="${c}">${k + 1}</text>`);
    });
    const svg = h('div', { style: { position: 'absolute', zIndex: 4, pointerEvents: 'none', left: 0, top: 0, width: g.chartW + 'px', height: st.rows.length * g.ROW + 'px' } });
    svg.innerHTML = `<svg width="${g.chartW}" height="${st.rows.length * g.ROW}" style="overflow:visible"><defs>`
      + '<marker id="harmArrow" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#e00000"/></marker>'
      + '<marker id="harmArrowC" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#c000c0"/></marker></defs>'
      + parts.join('') + '</svg>';
    svg.querySelectorAll('path[stroke]').forEach((p) => { p.style.pointerEvents = 'stroke'; });
    g.dyn.append(svg);
    // łuki przy kolumnie lp. w tabeli – widać je także wtedy, gdy wykres jest poza ekranem
    const lpCol = g.cols.find((c) => c.key === 'lp');
    if (lpCol) {
      const lx = g.colW(lpCol) - 6, arcs = [];
      st.path.steps.forEach((s, k) => {
        const ia = idx.get(s.waiter), ib = idx.get(s.on); if (ia == null || ib == null) return;
        const ya = ia * g.ROW + H2, yb = ib * g.ROW + H2, w = 16 + (k % 5) * 7, c = s.closing && st.path.loop ? '#c000c0' : '#e00000';
        arcs.push(`<path d="M${lx},${yb} C${lx + w},${yb} ${lx + w},${ya} ${lx},${ya}" fill="none" stroke="${c}" stroke-width="2"${s.closing ? ' stroke-dasharray="6 3"' : ''} marker-end="url(#harmArrowL${s.closing && st.path.loop ? 'C' : ''})" opacity=".9"/>`);
      });
      const ov = h('div', { style: { position: 'absolute', zIndex: 4, pointerEvents: 'none', left: 0, top: 0, width: g.LEFT + 'px', height: st.rows.length * g.ROW + 'px' } });
      ov.innerHTML = `<svg width="${g.LEFT}" height="${st.rows.length * g.ROW}" style="overflow:visible"><defs>`
        + '<marker id="harmArrowL" markerUnits="userSpaceOnUse" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 z" fill="#e00000"/></marker>'
        + '<marker id="harmArrowLC" markerUnits="userSpaceOnUse" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 z" fill="#c000c0"/></marker></defs>' + arcs.join('') + '</svg>';
      g.leftRows.append(ov);
    }
  }

  // ---------- przesuwanie operacji na wykresie (przeciągnij i upuść) ----------
  // W pionie: upuszczenie na wierszu innej operacji wstawia przed nią (górna połowa wiersza) albo za nią (dolna), w kolejce jej stanowiska
  // (inne stanowisko = zmiana stanowiska). Pasek przesuwa się w poziomie; puszczenie wstawia operację w kolejkę jej stanowiska za operację, która startuje najpóźniej przed tym
  // miejscem (logic/harmDrag.js). Zależności Z1–Z4 przepinają się same, a start i koniec – także pozostałych operacji – liczy silnik.
  // Podczas przesuwania: podgląd całego harmonogramu na żywo (kolejność wierszy bez zmian), przepięte Z1–Z4 na niebiesko, znak zakazu
  // przy operacjach z ręcznym startem i końcem (stoją w miejscu), czerwona ramka i powód, gdy w tym miejscu nie można upuścić. Esc – anuluj.
  function beginDrag(e, r) {
    if (st.drag && st.drag.kb) dragStop();
    if (st.drag || !st.data || !st.m) return;
    const res = st.data.result.get(r.id);
    if (!res || res.start == null) return;
    e.preventDefault();
    st.drag = { lp: r.id, x0: e.clientX, y0: e.clientY, startMs: res.start, durMs: Math.max(3600000, (res.end ?? res.start) - res.start), moved: false, plan: null, T: res.start,
      ops: st.m.opsByLp, result: st.data.result, cyc: null, can: canDrag(st.m.opsByLp, r.id), frame: 0, tip: null, anchor: null,
      baseRows: st.rows, baseChart: st.chart, own: st.rows.findIndex((x) => x.id === r.id) };
    document.addEventListener('mousemove', dragMove, true);
    document.addEventListener('mouseup', dragEnd, true);
    document.addEventListener('keydown', dragKey, true);
  }
  function dragMove(e) {
    const d = st.drag; if (!d) return;
    const dx = e.clientX - d.x0;
    if (!d.moved) {
      if (Math.abs(dx) < 5 && Math.abs(e.clientY - d.y0) < 5) return;
      if (!d.can.ok) { toast(`Nie można przesunąć ${d.lp}: ${d.can.reason}`); dragStop(); return; }
      d.moved = true; document.body.style.cursor = 'grabbing';
      d.cyc = dragCycles(d.ops);
      d.tip = h('div', { style: { position: 'fixed', zIndex: 9999, pointerEvents: 'none', padding: '3px 7px', borderRadius: '0', font: '12px sans-serif', whiteSpace: 'pre', boxShadow: '0 1px 4px rgba(0,0,0,.35)' } });
      document.body.append(d.tip);
    }
    d.T = d.startMs + dx / st.geom.HOUR * 3600000;
    // w pionie: kursor na wierszu innej operacji – górna połowa = przed nią, dolna = za nią (w kolejce jej stanowiska)
    const b = body.getBoundingClientRect(), y = e.clientY - b.top + body.scrollTop - st.geom.HEAD, ri = Math.floor(y / st.geom.ROW);
    const tr = ri >= 0 && ri < d.baseRows.length ? d.baseRows[ri] : null;
    const anchor = tr && ri !== d.own && !tr.komisRow ? { lp: tr.id, side: y - ri * st.geom.ROW < st.geom.ROW / 2 ? 'before' : 'after', row: ri } : null;
    d.anchor = anchor;
    Object.assign(d.tip.style, { left: e.clientX + 14 + 'px', top: e.clientY + 16 + 'px' });
    if (!d.frame) d.frame = requestAnimationFrame(dragPreview);
  }
  function dragPreview() {
    const d = st.drag; if (!d) return;
    d.frame = 0;
    d.plan = planDrag(d.ops, d.result, d.lp, d.T, { before: d.cyc || undefined, anchor: d.anchor });
    const p = d.plan;
    let data = null;
    if (p.ok) data = p.patches.length ? buildHarmData(p.ops, st.days || {}, st.m.cfg, H.localNow().getTime()) : st.data;
    // podgląd: te same wiersze w tej samej kolejności, nowe daty i zależności
    const byId = data ? new Map(data.rows.map((r) => [r.id, r])) : null;
    const rows = d.baseRows.map((r) => (r.komisRow || !byId ? r : byId.get(r.id) || r));
    st.rows = rows;
    st.chart = H.buildChart({ rows, holidays: [], rapData: {} }, { komis: new Set(), station: new Set() }, H.emptySorts(), 0, H.localNow(), { keepAll: true, axisStartMs: d.baseChart.axisStart.getTime() });
    const nr = data && data.result.get(d.lp);
    d.tip.style.background = p.ok ? '#e8f0fe' : '#ffe0e0';
    d.tip.style.color = p.ok ? '#0b3d91' : '#a00000';
    d.tip.textContent = p.ok
      ? `${d.lp} ${p.before ? 'przed ' + p.before : p.after ? 'za ' + p.after : 'na początek kolejki'} (${p.station})` + (p.station !== p.stationFrom ? `\nczeka na koniec poprzednika (stanowisko bez zmian)` : '')
        + (nr && nr.start != null ? `\nstart ${fmtDt(nr.start)} → koniec ${fmtDt(nr.end)}` : '')
        + (p.patches.length ? `\nzmiana zależności: ${p.changed.join(', ')}` : '\nbez zmian')
      : `Nie można tutaj: ${p.reason}`;
    paintWindow();
    paintMini();
  }
  // ---------- miniatura całego wykresu podczas przesuwania (prawy górny róg wykresu) ----------
  // Wszystkie paski w skali (kolor stanowiska), przesuwana operacja na niebiesko (czerwono, gdy nie można), przepięte – obwódka,
  // duch / miejsce wstawienia, ramka – widoczny fragment wykresu.
  let mini = null;
  function paintMini() {
    const d = st.drag, g = st.geom, chart = st.chart;
    if (!d || !d.moved || !g || !chart || !el.isConnected) { if (mini) { mini.remove(); mini = null; } return; }
    const n = chart.items.length; if (!n) return;
    // zakres w poziomie: od najwcześniejszego do najpóźniejszego paska (z duchem), z marginesem
    let lo = Infinity, hi = -Infinity;
    for (const it of chart.items) if (!it.noBar) { lo = Math.min(lo, it.startHours); hi = Math.max(hi, it.startHours + it.durationHours); }
    const tH = (d.T - chart.axisStart.getTime()) / 3600000;
    if (Number.isFinite(tH)) { lo = Math.min(lo, tH); hi = Math.max(hi, tH + d.durMs / 3600000); }
    if (!Number.isFinite(lo)) { lo = 0; hi = Math.max(1, g.chartW / g.HOUR); }
    const pad = Math.max(2, (hi - lo) * 0.03); lo -= pad; hi += pad;
    const W = 300, Hh = Math.max(70, Math.min(200, n * 4)), rh = Hh / n, sx = W / Math.max(1, hi - lo), X = (hours) => (hours - lo) * sx;
    if (!mini) {
      mini = h('div', { style: { position: 'fixed', zIndex: 8000, pointerEvents: 'none', background: 'rgba(255,255,255,.96)', border: '1px solid #555', boxShadow: '0 2px 10px rgba(0,0,0,.35)', padding: '4px', font: '11px sans-serif', color: '#333' } },
        h('div', { class: 'mini-t', style: { marginBottom: '2px', fontWeight: 700 } }), h('canvas'));
      el.append(mini);
    }
    const b = body.getBoundingClientRect();
    Object.assign(mini.style, { top: b.top + g.HEAD + 6 + 'px', right: Math.max(6, window.innerWidth - b.right + 22) + 'px' });
    const ok = !d.plan || d.plan.ok;
    mini.querySelector('.mini-t').textContent = `Podgląd całości · ${d.lp}` + (d.plan ? (ok ? ` · ${d.plan.before ? 'przed ' + d.plan.before : d.plan.after ? 'za ' + d.plan.after : 'na początek'}` : ' · tu nie można') : '');
    const cv = mini.querySelector('canvas'), dpr = window.devicePixelRatio || 1;
    if (cv.width !== W * dpr || cv.height !== Math.round(Hh * dpr)) { cv.width = W * dpr; cv.height = Math.round(Hh * dpr); cv.style.width = W + 'px'; cv.style.height = Hh + 'px'; }
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, Hh);
    const nowX = X((H.localNow().getTime() - chart.axisStart.getTime()) / 3600000);
    c.fillStyle = 'rgba(0,176,80,.35)'; c.fillRect(nowX, 0, 1, Hh);   // dziś
    const changed = new Set(ok && d.plan ? d.plan.changed : []);
    let mine = -1;
    chart.items.forEach((it, i) => {
      const r = it.row, y = i * rh, bh = Math.max(1, rh - (rh > 3 ? 1 : 0));
      if (r.komisRow) { c.fillStyle = 'rgba(0,0,0,.08)'; c.fillRect(0, y, W, bh); }
      if (it.noBar) return;
      const x = X(it.startHours), w = Math.max(1.5, it.durationHours * sx);
      if (r.id === d.lp) { mine = i; return; }
      c.fillStyle = r.komisRow ? '#555' : String(r.status).trim().toLowerCase() === 'zak.' ? '#93c47d' : parseSheetColor(r.stanowiskoBg, '#999999');
      c.fillRect(x, y, w, bh);
      if (changed.has(r.id)) { c.strokeStyle = '#1a73e8'; c.lineWidth = 1; c.strokeRect(x - 1, y - 0.5, w + 2, bh + 1); }
    });
    if (mine >= 0) {   // przesuwana operacja: pas przez cały wiersz i jaskrawy pasek
      const it = chart.items[mine], y = mine * rh, bh = Math.max(2, rh);
      c.fillStyle = ok ? 'rgba(26,115,232,.15)' : 'rgba(208,0,0,.15)'; c.fillRect(0, y - 1, W, bh + 2);
      if (!it.noBar) { c.fillStyle = ok ? '#1a73e8' : '#d00000'; c.fillRect(X(it.startHours), y - 1, Math.max(3, it.durationHours * sx), bh + 2); }
    }
    if (d.anchor && d.anchor.row >= 0) {   // miejsce wstawienia (przed / za operacją w innym wierszu)
      const y = (d.anchor.side === 'after' ? d.anchor.row + 1 : d.anchor.row) * rh;
      c.fillStyle = ok ? '#1a73e8' : '#d00000'; c.fillRect(0, y - 1, W, 2);
    } else if (mine >= 0) {   // duch w poziomie
      const x = X(tH);
      c.setLineDash([3, 2]); c.strokeStyle = ok ? '#1a73e8' : '#d00000'; c.strokeRect(x, mine * rh - 1, Math.max(3, d.durMs / 3600000 * sx), Math.max(2, rh) + 2); c.setLineDash([]);
    }
    // widoczny fragment wykresu
    const vx0 = X(Math.max(0, body.scrollLeft - g.LEFT) / g.HOUR), vx1 = X((body.scrollLeft + body.clientWidth - g.LEFT) / g.HOUR);
    const vy0 = body.scrollTop / g.ROW * rh, vy1 = (body.scrollTop + body.clientHeight - g.HEAD) / g.ROW * rh;
    c.strokeStyle = '#000'; c.lineWidth = 1; if (vx1 > 0 && vx0 < W) c.strokeRect(Math.max(0.5, vx0), Math.max(0.5, vy0), Math.max(4, Math.min(W, vx1) - Math.max(0, vx0)) - 1, Math.max(4, Math.min(Hh, vy1) - Math.max(0, vy0)) - 1);
  }
  // znak zakazu wjazdu przy zablokowanych operacjach (ręczny start i koniec) i „duch” paska pod kursorem
  function paintDrag(g, chart, from, to) {
    const d = st.drag, { ROW, HOUR } = g, x0 = chart.axisStart.getTime(), sz = Math.max(12, Math.min(20, ROW - 6));
    for (let i = from; i < to; i++) {
      const it = chart.items[i], r = it.row;
      if (r.komisRow || it.noBar || !isLocked(st.m.opsByLp[r.id])) continue;
      const left = Math.max(0, it.startHours * HOUR - sz - 3);
      g.dyn.append(h('div', { title: 'Ręczny start i ręczny koniec – operacja stoi w miejscu', style: { position: 'absolute', zIndex: 6, pointerEvents: 'none', left: left + 'px', top: i * ROW + (ROW - sz) / 2 + 'px', width: sz + 'px', height: sz + 'px', borderRadius: '50%', background: '#d00000', boxShadow: '0 0 0 1.5px #fff, 0 0 3px rgba(0,0,0,.6)' } },
        h('div', { style: { position: 'absolute', left: '17%', right: '17%', top: '40%', height: '20%', background: '#fff', borderRadius: '0' } })));
    }
    const ok = d.plan && d.plan.ok, col = ok ? '#1a73e8' : '#d00000';
    if (d.anchor) {   // w pionie: linia wstawienia nad (przed) albo pod (za) wierszem wskazanej operacji i duch paska w tym miejscu
      const a = d.anchor.row, it = chart.items[a];
      if (a >= from && a < to && it) {
        const w = Math.max(2, d.durMs / 3600000 * HOUR);
        const x = it.noBar ? Math.max(0, (d.T - x0) / 3600000 * HOUR) : d.anchor.side === 'after' ? it.endHours * HOUR : Math.max(0, it.startHours * HOUR - w);
        const y = d.anchor.side === 'after' ? (a + 1) * ROW - 2 : a * ROW - 1;
        g.dyn.append(h('div', { style: { position: 'absolute', zIndex: 7, pointerEvents: 'none', left: 0, top: y + 'px', width: g.chartW + 'px', height: '3px', background: col } }));
        g.dyn.append(h('div', { style: { position: 'absolute', zIndex: 6, pointerEvents: 'none', left: x + 'px', top: a * ROW + 1 + 'px', width: w + 'px', height: ROW - 2 + 'px', border: `2px dashed ${col}`, background: ok ? 'rgba(26,115,232,.12)' : 'rgba(208,0,0,.12)', boxSizing: 'border-box' } }));
      }
      return;
    }
    const i = chart.items.findIndex((it) => it.row.id === d.lp);
    if (i >= from && i < to) {
      const left = Math.max(0, (d.T - x0) / 3600000 * HOUR), w = Math.max(2, d.durMs / 3600000 * HOUR);
      g.dyn.append(h('div', { style: { position: 'absolute', zIndex: 6, pointerEvents: 'none', left: left + 'px', top: i * ROW + 1 + 'px', width: w + 'px', height: ROW - 2 + 'px', border: `2px dashed ${ok ? '#1a73e8' : '#d00000'}`, background: ok ? 'rgba(26,115,232,.12)' : 'rgba(208,0,0,.12)', boxSizing: 'border-box' } }));
    }
  }
  function dragStop() {
    const d = st.drag; if (!d) return null;
    if (d.frame) cancelAnimationFrame(d.frame);
    if (d.tip) d.tip.remove();
    document.body.style.cursor = '';
    document.removeEventListener('mousemove', dragMove, true);
    document.removeEventListener('mouseup', dragEnd, true);
    document.removeEventListener('keydown', dragKey, true);
    st.drag = null;
    paintMini();
    if (d.moved) draw();          // widok wraca do danych z bazy (po zapisie przyjdą już nowe)
    return d;
  }
  function dragKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dragStop(); } }
  async function dragEnd(e) {
    const d = st.drag; if (!d) return;
    if (d.moved) { e.preventDefault(); e.stopPropagation(); }
    if (d.moved && d.frame) { cancelAnimationFrame(d.frame); d.frame = 0; dragPreview(); }
    const p = d.moved ? d.plan : null;
    dragStop();
    await savePlan(d, p);
  }
  async function savePlan(d, p) {
    if (!p) return;
    if (!p.ok) { toast(`Nie przesunięto ${d.lp}: ${p.reason}`); return; }
    if (!p.patches.length) return;
    try {
      const where = p.before ? 'przed ' + p.before : p.after ? 'za ' + p.after : 'na początek';
      await updateOps(p.patches, `Przesunięcie ${d.lp} ${where}`);
      toast(`${d.lp} ${where} (${p.station})${p.station !== p.stationFrom ? `, stanowisko ${p.stationFrom} → ${p.station}` : ''}; zmienione: ${p.changed.join(', ')}${p.bridged ? '. Operacje zależne od przesuniętej przepięte na jej poprzedników (zostawienie zależności dałoby pętlę)' : ''} (Cofnij – ↶)`);
    } catch (err) { toast('Nie zapisano przesunięcia: ' + (err.code === 'permission-denied' ? 'brak uprawnień' : err.message || err)); }
  }

  // ---------- przesuwanie klawiaturą i strzałkami na ekranie ----------
  // Klik w pasek zaznacza operację (zielona poświata) i pokazuje panel ze strzałkami. ← → (A D) – co operację w kolejce stanowiska (przed poprzednią / za następną),
  // ↑ ↓ (W S) – przed operację w wierszu wyżej / za operację w wierszu niżej (jak upuszczenie na jej wierszu). Harmonogram przelicza się na żywo
  // (podgląd jak przy przeciąganiu), Enter / ✓ – zapis, Esc – cofnięcie podglądu (drugi Esc – koniec zaznaczenia).
  let nudgePad = null;
  function nudgeSelect(lp) {
    if (!acc().edit || !st.m || (st.drag && !st.drag.kb)) return;
    if (st.nudge && st.nudge.lp === lp) return;
    const can = canDrag(st.m.opsByLp, lp);
    if (!can.ok) { if (st.nudge) nudgeOff(); return; }
    if (st.drag && st.drag.kb) dragStop();
    st.nudge = { lp };
    showNudgePad(); paintWindow();
  }
  function nudgeOff() {
    if (st.drag && st.drag.kb) dragStop();
    st.nudge = null;
    if (nudgePad) { nudgePad.remove(); nudgePad = null; }
    if (st.data) paintWindow();
  }
  function nudgeBegin() {
    const lp = st.nudge.lp, res = st.data && st.data.result.get(lp);
    if (!res || res.start == null) { toast(`${lp} nie ma startu – nie ma czego przesuwać`); return null; }
    const own = st.rows.findIndex((x) => x.id === lp);
    if (own < 0) { toast(`${lp} nie jest widoczna w tabeli`); return null; }
    st.drag = { kb: true, lp, startMs: res.start, durMs: Math.max(3600000, (res.end ?? res.start) - res.start), moved: true, plan: null, T: res.start,
      ops: st.m.opsByLp, result: st.data.result, cyc: dragCycles(st.m.opsByLp), can: canDrag(st.m.opsByLp, lp), frame: 0, anchor: null, off: 0,
      tip: h('div', { style: { padding: '3px 6px', font: '12px sans-serif', whiteSpace: 'pre', marginTop: '4px' } }),
      baseRows: st.rows, baseChart: st.chart, own };
    if (nudgePad) nudgePad.querySelector('.nudge-info').replaceChildren(st.drag.tip);
    return st.drag;
  }
  function nudgeMove(dx, dy) {
    if (!st.nudge || !st.data) return;
    const d = st.drag && st.drag.kb ? st.drag : nudgeBegin(); if (!d) return;
    if (dx) {   // co operację w kolejce stanowiska: przed poprzednią / za następną (miejsca, w które nie można wstawić, są pomijane)
      d.off = 0;
      if (!d.q) d.q = stationQueue(d.ops, d.result, d.lp);
      let p = d.qp ?? d.q.pos, why = '';
      for (;;) {
        p += dx;
        if (p < 0 || p > d.q.queue.length) { toast(why ? `Dalej nie można: ${why}` : dx < 0 ? `${d.lp} jest już pierwsza w kolejce stanowiska ${d.q.station}` : `${d.lp} jest już ostatnia w kolejce stanowiska ${d.q.station}`); return; }
        if (p === d.q.pos) { d.anchor = null; d.T = d.startMs; break; }
        const a = queueAnchor(d.q.queue, p);
        const plan = planDrag(d.ops, d.result, d.lp, d.T, { before: d.cyc || undefined, anchor: a });
        if (plan.ok) { d.anchor = { ...a, row: d.baseRows.findIndex((r) => r.id === a.lp) }; break; }
        why = plan.reason;
      }
      d.qp = p;
    }
    if (dy) {
      d.qp = undefined;
      let off = d.off;
      do { off += dy; } while (d.baseRows[d.own + off] && d.baseRows[d.own + off].komisRow);
      if (!d.baseRows[d.own + off]) return;
      d.off = off;
      d.anchor = off === 0 ? null : { lp: d.baseRows[d.own + off].id, side: off < 0 ? 'before' : 'after', row: d.own + off };
      if (off === 0) d.T = d.startMs;
    }
    dragPreview();
    nudgeScroll(d);
    paintMini();
  }
  // pasek (albo miejsce wstawienia) zostaje w widoku
  function nudgeScroll(d) {
    const g = st.geom; if (!g || !d.baseChart) return;
    const row = d.anchor && d.anchor.row >= 0 ? d.anchor.row : d.own, y = g.HEAD + row * g.ROW;
    if (y < body.scrollTop + g.HEAD) body.scrollTop = y - g.HEAD;
    else if (y + g.ROW > body.scrollTop + body.clientHeight) body.scrollTop = y + g.ROW - body.clientHeight;
    const x = g.LEFT + (d.T - d.baseChart.axisStart.getTime()) / 3600000 * g.HOUR;
    if (x < body.scrollLeft + g.LEFT) body.scrollLeft = Math.max(0, x - g.LEFT - 40);
    else if (x > body.scrollLeft + body.clientWidth - 60) body.scrollLeft = x - body.clientWidth + 120;
  }
  async function nudgeSave() {
    const d = st.drag; if (!d || !d.kb) return;
    if (d.frame) { cancelAnimationFrame(d.frame); d.frame = 0; }
    dragPreview();
    const p = d.plan;
    dragStop();
    if (p && p.ok && !p.patches.length) { toast('Bez zmian'); return; }
    await savePlan(d, p);
  }
  function nudgeKey(e) {
    if (!st.nudge || e.ctrlKey || e.metaKey || e.altKey || st.editing || document.querySelector('.overlay')) return false;
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return false;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const map = { ArrowLeft: [-1, 0], a: [-1, 0], ArrowRight: [1, 0], d: [1, 0], ArrowUp: [0, -1], w: [0, -1], ArrowDown: [0, 1], s: [0, 1] };
    if (map[k]) { e.preventDefault(); nudgeMove(map[k][0], map[k][1]); return true; }
    if (k === 'Enter') { e.preventDefault(); nudgeSave(); return true; }
    if (k === 'Escape') { e.preventDefault(); if (st.drag && st.drag.kb) dragStop(); else nudgeOff(); return true; }
    return false;
  }
  function showNudgePad() {
    if (nudgePad) { nudgePad.querySelector('.nudge-title').textContent = `Przesuwanie: ${st.nudge.lp}`; return; }
    const btn = (txt, title, fn, extra = {}) => h('button', { class: 'btn', title, onmousedown: (e) => e.preventDefault(), onclick: fn, style: { width: '44px', height: '40px', fontSize: '20px', padding: 0, ...extra } }, txt);
    nudgePad = h('div', { style: { position: 'fixed', right: '16px', bottom: '16px', zIndex: 9000, background: '#fff', border: '1px solid #8c8c8c', boxShadow: '0 2px 10px rgba(0,0,0,.3)', padding: '8px', font: '13px sans-serif', userSelect: 'none', maxWidth: '320px' } },
      h('div', { class: 'row', style: { alignItems: 'center', gap: '6px', marginBottom: '6px' } },
        h('b', { class: 'nudge-title', style: { flex: 1 } }, `Przesuwanie: ${st.nudge.lp}`),
        h('button', { class: 'btn small', title: 'Zakończ zaznaczenie (Esc)', onclick: () => nudgeOff() }, '✕')),
      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(3, 44px)', gap: '3px', justifyContent: 'center' } },
        h('span'), btn('▲', 'Przed operację w wierszu wyżej (↑ / W)', () => nudgeMove(0, -1)), h('span'),
        btn('◀', 'Przed poprzednią operację na stanowisku (← / A)', () => nudgeMove(-1, 0)), btn('▼', 'Za operację w wierszu niżej (↓ / S)', () => nudgeMove(0, 1)), btn('▶', 'Za następną operację na stanowisku (→ / D)', () => nudgeMove(1, 0))),
      h('div', { class: 'nudge-info muted', style: { marginTop: '6px' } }, '← → – co operację w kolejce stanowiska, ↑ ↓ – przed / za operację w wierszu wyżej / niżej (też W A S D). Podgląd liczy się na żywo.'),
      h('div', { class: 'row', style: { gap: '6px', marginTop: '6px', justifyContent: 'flex-end' } },
        h('button', { class: 'btn', title: 'Cofnij podgląd (Esc)', onclick: () => { if (st.drag && st.drag.kb) dragStop(); } }, 'Cofnij'),
        h('button', { class: 'btn primary', title: 'Zapisz przesunięcie (Enter)', onclick: () => nudgeSave() }, '✓ Zapisz')));
    el.append(nudgePad);
  }

  // ---------- nawigacja po tabeli jak w Excelu ----------
  // Klik zaznacza komórkę; strzałki, Enter (w dół), Tab (w prawo), Shift+Enter/Shift+Tab (wstecz), Home/End, PageUp/PageDown, Ctrl+Home/End.
  // Pisanie albo F2 zaczyna edycję w komórce (daty i poprzedników też z klawiatury), dwuklik / Alt+↓ – kalendarz albo lista poprzedników,
  // Delete – czyści komórkę, Ctrl+C / Ctrl+V – kopiuje / wkleja wartość komórki.
  const cellValueForEdit = (r, col) => {
    const op = (st.m && st.m.opsByLp[r.id]) || {};
    if (col.key === 'lp') return r.lp;
    if (col.key === 'startManual' && op.startToday) return '=dziś()';
    if (col.date) return fmtDt(op[col.key]);
    if (col.key === 'hours') return op.hours == null ? '' : String(op.hours).replace('.', ',');
    if (col.pred !== undefined) return (op.preds || [])[col.pred] || '';
    return String(op[col.key] ?? '');
  };
  function setCursor(id, key, { scroll = true } = {}) {
    if (st.nudge) nudgeOff();
    st.cursor = { id, key };
    st.selected = id; autoPath(id);
    if (scroll) ensureVisible();
    paintWindow();
  }
  function ensureVisible() {
    const g = st.geom; if (!g || !st.cursor) return;
    const i = st.rows.findIndex((r) => r.id === st.cursor.id); if (i < 0) return;
    const { ROW, HEAD, cols, colW } = g;
    const top = i * ROW, vh = body.clientHeight - HEAD;
    if (top < body.scrollTop) body.scrollTop = top;
    else if (top + ROW > body.scrollTop + vh) body.scrollTop = top + ROW - vh;
    let x = 0; for (const c of cols) { if (c.key === st.cursor.key) break; x += colW(c); }
    const w = colW(cols.find((c) => c.key === st.cursor.key) || cols[0]);
    if (!st.compact) { if (x < body.scrollLeft) body.scrollLeft = x; else if (x + w > body.scrollLeft + body.clientWidth) body.scrollLeft = x + w - body.clientWidth; }
  }
  function moveCursor(dr, dc, { abs } = {}) {
    const g = st.geom; if (!g || !st.rows.length) return;
    const cols = g.cols;
    let i = st.cursor ? st.rows.findIndex((r) => r.id === st.cursor.id) : 0, j = st.cursor ? cols.findIndex((c) => c.key === st.cursor.key) : 0;
    if (i < 0) i = 0; if (j < 0) j = 0;
    if (abs) { if (abs.row != null) i = abs.row < 0 ? st.rows.length - 1 : abs.row; if (abs.col != null) j = abs.col < 0 ? cols.length - 1 : abs.col; }
    i = Math.max(0, Math.min(st.rows.length - 1, i + dr)); j = Math.max(0, Math.min(cols.length - 1, j + dc));
    setCursor(st.rows[i].id, cols[j].key);
  }
  const cursorRow = () => (st.cursor ? st.rows.find((r) => r.id === st.cursor.id) : null);
  const cursorCol = () => (st.cursor && st.geom ? st.geom.cols.find((c) => c.key === st.cursor.key) : null);
  const editableCell = (r, col, quiet) => {
    if (!r || !col) return false;
    if (r.komisRow || col.ro) { if (!quiet) toast('Ta komórka jest liczona przez program'); return false; }
    if (!acc().edit) { if (!quiet) toast(`Poziom ${acc().label}: edycja jest zablokowana`); return false; }
    return true;
  };
  const cellEl = () => (st.geom && st.geom.leftRows ? st.geom.leftRows.querySelector(`[data-cid="${CSS.escape(st.cursor.id)}"][data-ckey="${st.cursor.key}"]`) : null);
  function beginEdit(initial, typed) {
    const r = cursorRow(), col = cursorCol();
    if (!editableCell(r, col)) return;
    ensureVisible(); paintWindow();
    const el = cellEl(); if (!el) return;
    startEdit(el, r.id, col, typed ? initial : cellValueForEdit(r, col), { typed: !!typed, old: cellValueForEdit(r, col) });
  }
  function openPicker() {
    const r = cursorRow(), col = cursorCol();
    if (!editableCell(r, col)) return;
    const op = st.m.opsByLp[r.id] || {};
    if (col.pred !== undefined) { predPicker(st.m.opsByLp, r.id, col.pred, (lp) => saveWithConfirm(r.id, col, cellValueForEdit(r, col), lp)); return; }
    if (col.date) { datePickerDialog({ title: `${col.title} · operacja ${r.lp || r.id}`, value: op[col.key] ?? null, holidays: holidayMap(st.m.cfg && st.m.cfg.holidays), onPick: (ms) => saveWithConfirm(r.id, col, cellValueForEdit(r, col), ms == null ? '' : fmtDt(ms)),
      extra: col.key === 'startManual' ? [{ label: '=dziś()', title: 'Start zawsze na dziś – data przelicza się sama każdego dnia (jak =DZIŚ() w Excelu)', pick: () => saveWithConfirm(r.id, col, cellValueForEdit(r, col), '=dziś()') }] : [] }); return; }
    beginEdit();
  }
  async function pasteCell() {
    const r = cursorRow(), col = cursorCol();
    if (!editableCell(r, col)) return;
    let t = '';
    try { t = await navigator.clipboard.readText(); } catch { toast('Brak dostępu do schowka'); return; }
    t = String(t || '').split(/\r?\n/)[0].split('\t')[0].trim();
    if (!t) return;
    await saveWithConfirm(r.id, col, cellValueForEdit(r, col), t);
  }
  async function copyCell() {
    const r = cursorRow(), col = cursorCol(); if (!r || !col) return;
    const t = r.komisRow ? val(r, col) : col.ro ? val(r, col) : cellValueForEdit(r, col);
    try { await navigator.clipboard.writeText(t); toast('Skopiowano: ' + (t || '(puste)')); } catch { toast('Brak dostępu do schowka'); }
  }
  const onNavKey = (e) => {
    if (!el.isConnected) { document.removeEventListener('keydown', onNavKey); return; }
    if (nudgeKey(e)) return;
    if (e.key === 'Escape' && st.path && !document.querySelector('.overlay') && !st.editing) { clearPath(); }
    if (!st.cursor || st.editing || document.querySelector('.overlay')) return;
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey;
    const nav = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (k === 'ArrowDown' && e.altKey) { e.preventDefault(); openPicker(); return; }
    if (nav[k] && !ctrl) { e.preventDefault(); moveCursor(...nav[k]); return; }
    if (nav[k] && ctrl) { e.preventDefault(); const [dr, dc] = nav[k]; moveCursor(0, 0, { abs: { row: dr ? (dr < 0 ? 0 : -1) : null, col: dc ? (dc < 0 ? 0 : -1) : null } }); return; }
    if (k === 'Enter') { e.preventDefault(); moveCursor(e.shiftKey ? -1 : 1, 0); return; }
    if (k === 'Tab') { e.preventDefault(); moveCursor(0, e.shiftKey ? -1 : 1); return; }
    if (k === 'Home') { e.preventDefault(); moveCursor(0, 0, { abs: ctrl ? { row: 0, col: 0 } : { col: 0 } }); return; }
    if (k === 'End') { e.preventDefault(); moveCursor(0, 0, { abs: ctrl ? { row: -1, col: -1 } : { col: -1 } }); return; }
    if (k === 'PageDown' || k === 'PageUp') { e.preventDefault(); const n = Math.max(1, Math.floor((body.clientHeight - (st.geom ? st.geom.HEAD : 0)) / (st.geom ? st.geom.ROW : 20)) - 1); moveCursor(k === 'PageDown' ? n : -n, 0); return; }
    if (k === 'F2') { e.preventDefault(); beginEdit(); return; }
    if (k === 'Escape') { st.cursor = null; paintWindow(); return; }
    if (ctrl && k.toLowerCase() === 'c') { e.preventDefault(); copyCell(); return; }
    if (ctrl && k.toLowerCase() === 'v') { e.preventDefault(); pasteCell(); return; }
    if (k === 'Delete' || k === 'Backspace') {
      e.preventDefault();
      const r = cursorRow(), col = cursorCol();
      if (col && col.key === 'lp') { toast('Numer operacji nie może być pusty'); return; }
      if (editableCell(r, col)) saveWithConfirm(r.id, col, cellValueForEdit(r, col), '');
      return;
    }
    if (k.length === 1 && !ctrl && !e.altKey) { e.preventDefault(); beginEdit(k, true); }
  };
  document.addEventListener('keydown', onNavKey);

  // ---------- filtry / kolumny ----------
  const sortLabel = (key) => { const i = st.sorts.findIndex((s) => s.key === key); return i < 0 ? '' : (st.sorts[i].ascending ? '↑' : '↓') + (st.sorts.length > 1 ? i + 1 : ''); };
  const isLpKey = (k) => k === 'lp' || k === 'lp:komis' || k === 'lp:rest';
  /** Nagłówek kolumny lp.: zaznaczony, gdy działa filtr w którymkolwiek z trzech sposobów. */
  const colFiltered = (key) => (key === 'lp' ? ['lp', 'lp:komis', 'lp:rest'].some((k) => st.filters[k]) : !!st.filters[key]);
  function openFilter(c) {
    const cur = st.sorts.find((s) => s.key === c.key);
    // kolumna lp.: trzy sposoby filtrowania i sortowania (jak w komórkach / po komisach / po numerach po kropce); filtry i poziomy sortowania sumują się
    const lpModes = isLpKey(c.key) ? h('div', { style: { border: '1px solid #ccc', background: '#f6f8fc', padding: '6px', marginBottom: '6px' } },
      h('div', { style: { fontWeight: 700, fontSize: '12px', marginBottom: '4px' } }, 'Sposób filtrowania i sortowania lp. (filtry się sumują):'),
      h('div', { class: 'row', style: { gap: '4px' } }, ...LP_MODES.map(([mode, label]) => {
        const key = mode === 'cell' ? 'lp' : 'lp:' + mode, on = key === c.key, active = !!st.filters[key] || st.sorts.some((x) => x.key === key);
        return h('button', { class: 'btn small' + (on ? ' primary' : ''), title: mode === 'cell' ? 'Pełny numer, np. 25/803.2ba' : mode === 'komis' ? 'Tylko komis, np. 25/803' : 'Tylko część po kropce, np. 2ba', onclick: () => { if (on) return; if (dlg) dlg.close(); openFilter(FILTER_COLS.find((x) => x.key === key)); } }, label + (active ? ' ▼' : ''));
      }))) : null;
    // ukryte kolumny („Ukryj dane”): na górze okna wybór kolumny do filtrowania – także schowanej (jak filtr w tabeli przestawnej Excela)
    const hidden = st.compact ? COLS.filter((x) => st.hideSet.has(x.key)) : [];
    let dlg = null;
    const picker = lpModes || (hidden.length ? h('div', { style: { border: '1px solid #ccc', background: '#f6f8fc', padding: '6px', marginBottom: '6px' } },
      h('div', { style: { fontWeight: 700, fontSize: '12px', marginBottom: '4px' } }, 'Kolumna do filtrowania (także ukryte):'),
      (() => {
        const opt = (x) => h('option', { value: x.key }, `${x.title}${st.filters[x.key] ? ' ▼' : ''}${st.sorts.some((s) => s.key === x.key) ? ' ' + sortLabel(x.key) : ''}`);
        const sel = h('select', { style: { width: '100%', padding: '4px' }, onchange: () => { const n = COLS.find((x) => x.key === sel.value); if (n && n.key !== c.key) { if (dlg) dlg.close(); openFilter(n); } } },
          h('optgroup', { label: 'Widoczne' }, ...COLS.filter((x) => !st.hideSet.has(x.key)).map(opt)),
          h('optgroup', { label: 'Ukryte' }, ...hidden.map(opt)));
        sel.value = c.key; return sel;
      })(),
      hidden.some((x) => st.filters[x.key]) ? h('div', { class: 'muted', style: { fontSize: '11px', marginTop: '3px' } }, 'Filtry na ukrytych kolumnach: ' + hidden.filter((x) => st.filters[x.key]).map((x) => x.title).join(', ')) : null) : null);
    dlg = columnFilterDialog({
      top: picker,
      title: c.title + (hidden.some((x) => x.key === c.key) ? ' (kolumna ukryta)' : ''), options: filterOptions(st.komisOpt.show && st.komisOpt.filter ? [...st.data.rows, ...st.data.komisRows.values()] : st.data.rows, FILTER_COLS, st.filters, val, c), activeFilter: st.filters[c.key], activeSort: cur ? cur.ascending : null, dateRange: !!c.isDate,
      onApply: (filter, sort) => {
        if (filter) st.filters[c.key] = filter; else delete st.filters[c.key];
        st.sorts = st.sorts.filter((s) => s.key !== c.key); if (sort !== null) st.sorts.unshift({ key: c.key, ascending: sort });
        saveFilters();
        draw();
      },
    });
  }
  function hideDialog() {
    const boxes = new Map();
    const list = h('div', {}, ...COLS.map((c) => {   // Z1–Z4 osobno – można zostawić jedną kolumnę zależności
      const keys = [c.key];
      const cb = h('input', { type: 'checkbox', checked: !keys.every((k) => st.hideSet.has(k)) });   // zaznaczone = pokazywane przy przekreślonym oku
      boxes.set(keys, cb);
      return h('label', { style: { display: 'block', margin: '3px 0' } }, cb, ' ', c.group === 'z' ? `Zależność ${c.title} (${c.letter})` : `${c.title} (${c.letter})`);
    }));
    const apply = () => { st.hideSet = new Set(); for (const [keys, cb] of boxes) if (!cb.checked) keys.forEach((k) => st.hideSet.add(k)); lsSet(LS.hide, [...st.hideSet]); m.close(); if (st.data) draw(); };
    const m = modal('Co pokazywać przy ukrytych danych', h('div', {}, h('p', { class: 'muted' }, 'Zaznaczone kolumny zostają na ekranie, gdy oko jest przekreślone (dane ukryte). Odznaczone wtedy znikają. Przy zwykłym oku widać wszystkie kolumny. Okno otwiera prawy przycisk myszy na ikonie oka.'), list,
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => { boxes.forEach((cb) => { cb.checked = true; }); } }, 'Zaznacz wszystkie'), h('button', { class: 'btn', onclick: () => { boxes.forEach((cb) => { cb.checked = false; }); } }, 'Odznacz wszystkie'),
        h('button', { class: 'btn primary', onclick: apply }, 'OK'))));
  }

  // ---------- Moje widoki: zapisane filtry kolumn (kilka razem), sortowanie i podgląd kolumn – kafelki przesuwane myszą ----------
  const colTitle = (k) => { const c = FILTER_COLS.find((x) => x.key === k); return c ? c.title : k; };
  const saveViews = () => lsSet(LS.views, st.views);
  const curState = () => ({ filters: st.filters, sorts: st.sorts, hidden: st.hideSet, compact: st.compact, hideNoStart: st.hideNoStart, hideDone: st.hideDone });
  function applyView(v) {
    const { filters, sorts } = stateFromItems(v.items);
    st.filters = Object.fromEntries(Object.entries(filters).map(([k, f]) => [k, f.range ? rangeFilter(f.from, f.to) : new Set(f.values)]));
    st.sorts = sorts; saveFilters();
    if (v.cols) { st.hideSet = new Set(v.cols); lsSet(LS.hide, [...st.hideSet]); st.compact = true; lsSet(LS.mode, true); }
    if (st.data) draw(); else renderViews();
  }
  const viewsBar = h('div', { class: 'row panel', style: { flexWrap: 'wrap', gap: '4px', alignItems: 'center', fontSize: '12px', padding: '3px 6px' } });
  let dragView = -1;
  // przycisk „👁 Widoki ▾” (jak w innych tabelach – views/myViews.js): lista widoków do przełączenia, nowy widok, edycja; kafelki pod paskiem zostają
  const viewsBtn = h('button', { class: 'btn small mv-btn', title: 'Moje widoki: zapisane własne filtry, sortowanie i kolumny – klik w nazwę przełącza tabelę na ten widok', onclick: () => viewsMenu() });
  function viewsMenu() {
    document.querySelectorAll('.mv-menu').forEach((x) => x.remove());
    const r = viewsBtn.getBoundingClientRect(), cur = curState();
    const close = () => { m.remove(); document.removeEventListener('mousedown', off, true); };
    const off = (e) => { if (!m.contains(e.target) && e.target !== viewsBtn) close(); };
    const act = (fn) => (e) => { e.preventDefault(); close(); fn(); };
    const m = h('div', { class: 'mv-menu', style: { left: Math.max(4, Math.min(r.left, window.innerWidth - 300)) + 'px', top: r.bottom + 2 + 'px' } },
      h('div', { class: 'mv-head' }, 'Moje widoki'),
      ...(st.views.length ? st.views.map((v) => { const on = viewMatches(v, cur); return h('div', { class: 'mv-row' + (on ? ' on' : '') },
        h('span', { class: 'mv-name', title: v.items.map((it) => '• ' + itemLabel(it, colTitle, 8)).join('\n') || 'bez filtrów', onmousedown: act(() => applyView(v)) }, (on ? '✔ ' : '') + v.name),
        h('span', { class: 'mv-edit', title: 'Zmień widok', onmousedown: act(() => viewEditor(v)) }, '✎')); })
        : [h('div', { class: 'mv-empty muted' }, 'Brak zapisanych widoków. Ustaw filtry, sortowanie i kolumny, potem „＋ Nowy widok”.')]),
      h('div', { class: 'mv-sep' }),
      h('div', { class: 'mv-item', onmousedown: act(() => viewEditor(null)) }, '＋ Nowy widok z bieżących ustawień…'));
    document.body.append(m); setTimeout(() => document.addEventListener('mousedown', off, true), 0);
  }
  function renderViews() {
    { const a = st.views.find((v) => viewMatches(v, curState())); viewsBtn.textContent = '👁 ' + (a ? a.name : 'Widoki') + ' ▾'; viewsBtn.classList.toggle('primary', !!a); }
    clear(viewsBar);
    viewsBar.append(h('span', { class: 'muted', title: 'Moje widoki: zapisane filtry kolumn, sortowanie i kolumny. Klik – zastosuj, przeciągnij – zmień kolejność, prawy przycisk – edycja' }, 'Widoki:'));
    st.views.forEach((v, i) => {
      const active = viewMatches(v, curState());
      const tile = h('span', { draggable: 'true', title: `${v.name}\n` + (v.items.length ? v.items.map((it) => '• ' + itemLabel(it, colTitle, 8)).join('\n') : 'bez filtrów') + (v.cols ? `\nKolumny: ukryte ${v.cols.length}` : '') + '\n\nKlik – zastosuj · przeciągnij – kolejność · prawy przycisk – edycja',
        style: { cursor: 'pointer', padding: '2px 8px', border: '1px solid ' + (active ? '#1a73e8' : '#999'), background: active ? '#1a73e8' : '#fff', color: active ? '#fff' : '#000', fontWeight: active ? 700 : 400, userSelect: 'none', borderRadius: '3px' },
        onclick: () => applyView(v), oncontextmenu: (e) => { e.preventDefault(); viewEditor(v); },
        ondragstart: (e) => { dragView = i; e.dataTransfer.effectAllowed = 'move'; }, ondragover: (e) => { e.preventDefault(); tile.style.borderLeft = '3px solid #ef6c00'; },
        ondragleave: () => { tile.style.borderLeft = ''; }, ondrop: (e) => { e.preventDefault(); if (dragView >= 0) { st.views = moveItem(st.views, dragView, i); saveViews(); } dragView = -1; renderViews(); } }, v.name);
      viewsBar.append(tile);
    });
    viewsBar.append(h('button', { class: 'btn small', title: 'Zapisz bieżące filtry, sortowanie i kolumny jako nowy widok', onclick: () => viewEditor(null) }, '＋ widok'));
  }
  // edytor widoku: nazwa i kafelki kolumn (views/colTiles.js) – klik lewy: kolumna widoczna / ukryta, klik prawy: filtr i sortowanie zapisywane w widoku.
  // Ukrywanie operacji (bez startu / zakończone) jest na pasku narzędzi – widok go nie zmienia.
  function viewEditor(v0) {
    const isNew = !v0;
    const v = isNew ? makeView('', { ...curState(), hidden: null }) : JSON.parse(JSON.stringify(v0));
    const nameI = h('input', { type: 'text', value: v.name === 'Widok' && isNew ? '' : v.name, placeholder: 'np. Union – w toku', style: { width: '260px', padding: '3px' } });
    // ukryte kolumny widoku: z widoku, a gdy widok ich nie zapisuje – jak teraz w tabeli (przy zwykłym oku widać wszystkie)
    const hid = new Set(v.cols ? v.cols : st.compact ? [...st.hideSet] : []);
    let colsTouched = !!v.cols || isNew;
    const viewFilters = () => Object.fromEntries(Object.entries(stateFromItems(v.items).filters).map(([k, f]) => [k, f.range ? rangeFilter(f.from, f.to) : new Set(f.values)]));
    const sortList = () => v.items.filter((it) => it.sort).map((it) => ({ key: it.key, ascending: it.sort !== 'desc' }));
    const tiles = colTiles({
      columns: () => FILTER_COLS,
      visible: (k) => (COLS.some((c) => c.key === k) ? !hid.has(k) : null),
      toggle: (k) => { colsTouched = true; if (hid.has(k)) hid.delete(k); else hid.add(k); },   // Z1–Z4 osobno
      filtered: (k) => v.items.some((x) => x.key === k && (x.values || x.range)),
      sort: (k) => sortInfo(sortList(), k),
      onFilter: (c) => openViewFilter(c),
      order: { keys: () => v.items.map((x) => x.key), move: (a, b) => { v.items = moveItem(v.items, a, b); } },
    });
    function openViewFilter(c) {
      const vf = viewFilters(), it = v.items.find((x) => x.key === c.key);
      columnFilterDialog({
        title: `${c.title} – filtr w widoku „${nameI.value.trim() || 'Widok'}”`,
        options: st.data ? filterOptions(st.data.rows, FILTER_COLS, vf, val, c) : [],
        activeFilter: vf[c.key], activeSort: it && it.sort ? it.sort !== 'desc' : null, dateRange: !!c.isDate,
        onApply: (filter, sort) => {
          const nu = itemsFromState(filter ? { [c.key]: filter } : {}, sort !== null && sort !== undefined ? [{ key: c.key, ascending: sort }] : [], isRangeFilter)[0];
          const i = v.items.findIndex((x) => x.key === c.key);
          if (!nu) { if (i >= 0) v.items.splice(i, 1); } else if (i >= 0) v.items[i] = nu; else v.items.push(nu);
          tiles.render();
        },
      });
    }
    const collect = () => {
      v.name = nameI.value.trim() || 'Widok';
      v.cols = colsTouched ? [...hid] : null;
      return v;
    };
    const store = (apply) => {
      collect();
      const i = st.views.findIndex((x) => x.id === v.id);
      st.views = i >= 0 ? st.views.map((x) => (x.id === v.id ? v : x)) : [...st.views, v];
      saveViews(); m.close();
      if (apply) applyView(v); else renderViews();
      toast(`Zapisano widok „${v.name}”`);
    };
    const m = modal(isNew ? 'Nowy widok' : 'Widok: ' + v0.name, h('div', {},
      h('div', { class: 'row', style: { alignItems: 'center', gap: '6px' } }, 'Nazwa', nameI),
      h('h3', { style: { margin: '10px 0 4px' } }, 'Kolumny: widok, filtr, sort'),
      tiles.el,
      h('div', { class: 'actions' },
        isNew ? null : h('button', { class: 'btn', onclick: async () => { if (!(await confirmBox('Usuń widok', `Usunąć widok „${v0.name}”?`, 'Usuń'))) return; st.views = st.views.filter((x) => x.id !== v0.id); saveViews(); m.close(); renderViews(); } }, 'Usuń'),
        isNew ? null : h('button', { class: 'btn', title: 'Zapisz jako nowy widok (kopia)', onclick: () => { collect(); const c = { ...JSON.parse(JSON.stringify(v)), id: makeView('x').id, name: v.name + ' (kopia)' }; st.views = [...st.views, c]; saveViews(); m.close(); renderViews(); } }, 'Kopiuj'),
        h('span', { class: 'grow' }),
        h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'),
        h('button', { class: 'btn', onclick: () => store(false) }, 'Zapisz'),
        h('button', { class: 'btn primary', onclick: () => store(true) }, 'Zapisz i zastosuj'))), { wide: true });
    setTimeout(() => nameI.focus(), 0);
  }

  const komisColor = (komis) => { const k = String(komis ?? '').trim(); const f = k && st.m && st.m.cfg && (st.m.cfg.komisColors || []).find((x) => x.komis === k); return f || null; };

  // Zaznaczenie wiersza: kliknięcie w dowolne miejsce linii (tabela albo wykres) podświetla ją ramką z poświatą.
  // Kliknięta linia: zielona poświata; jej suboperacje (dzieci): pomarańczowa; subsuboperacje (wnuki): żółta.
  const GLOW = { self: '0, 176, 80', child: '255, 140, 0', grand: '255, 215, 0' };
  // Zaznaczony pasek komisu (poziom IV): wszystkie operacje komisu świecą na pomarańczowo.
  const relationTo = (id, sel, komis) => (sel == null ? null : id === sel ? 'self' : isKomisId(sel) ? (String(komis || '').trim() === sel.slice(KOMIS_PREFIX.length) ? 'child' : null)
    : isKomisId(id) ? null : subParent(id) === sel ? 'child' : subParent(subParent(id) || '') === sel ? 'grand' : null);
  const applySelection = () => {
    const g = st.geom; if (!g || !g.rowEls) return;
    for (const [id, els] of g.rowEls) {
      const rel = relationTo(id, st.selected, els.komis), c = rel && GLOW[rel];
      const shadow = c ? `inset 0 0 0 2px rgb(${c}), 0 0 8px 2px rgba(${c}, .8)` : '';
      els.line.style.boxShadow = shadow;
      els.line.style.zIndex = c ? '3' : '';
      els.chart.style.boxShadow = shadow;
      els.chart.style.background = c ? `rgba(${c}, .14)` : '';
    }
  };
  const deliveryLineW = () => { const n = Math.round(Number(st.chartOpt.lineW)); return Number.isFinite(n) && n >= 1 ? Math.min(10, n) : 3; };   // 1–10 px, domyślnie 3
  const selectRow = (id) => { st.selected = id; autoPath(id); applySelection(); };

  // Zmiana kolejności dzieci (przeciągnij i upuść): operacja główna – suboperacje i subsuboperacje, suboperacja – jej subsuboperacje.
  // Przeciągać można tylko w obrębie jednego rodzica; litery się zamieniają, a powiązania (także z innych operacji) poprawiają się same.
  // Edytor gałęzi (dwuklik na operacji albo „Edycja gałęzi…” we właściwościach): numery, opisy, stanowiska, czasy, zależności, kolejność,
  // dodawanie i usuwanie suboperacji, notatnik i plik .txt – views/harmTreeEditor.js
  const editTree = (rootId) => { if (st.m && acc().add) treeEditor({ getOps: () => st.m.opsByLp, rootId, stations: stationList(st.m.cfg), access: acc() }); };


  // Udostępnianie: dane dla okna (wiersze, kolumny, style i paski jak na ekranie)
  function openShare() {
    if (!st.data || !st.m) { toast('Poczekaj na wczytanie danych'); return; }
    const ops = st.m.opsByLp, res = st.data.result;
    const dateMs = (r, key) => (r.komisRow ? r.ms[key] ?? null : key === 'start' ? res.get(r.id)?.start : key === 'koniec' ? res.get(r.id)?.end : (ops[r.id] || {})[key]) ?? null;
    const stationBg = (r) => parseSheetColor(r.stanowiskoBg, '#cccccc');
    const all = st.data.rows;
    const maxEnd = st.endOn ? rangeEndMs(H.localNow().getTime(), st.endShift) : Math.max(Date.now(), ...all.map((r) => res.get(r.id)?.end || 0));
    shareDialog({
      user: appCtx && appCtx.user ? (appCtx.user.name || appCtx.user.email || '') : '',
      version: appCtx && appCtx.version ? appCtx.version : '',
      // dane do interaktywnego HTML: cały harmonogram (symulacja liczy obsadę maszyn), dni grafiku, ustawienia i wykres jak na ekranie
      canAdvanced: baseAcc().style,   // HTML interaktywny – tylko GOD
      sim: !!st.sim,                 // symulacja: dopisek w tytule
      interactive: () => ({ ops: st.m.opsByLp, days: st.days || {}, cfg: { stations: (st.m.cfg && st.m.cfg.stations) || [], komisColors: (st.m.cfg && st.m.cfg.komisColors) || [], holidays: (st.m.cfg && st.m.cfg.holidays) || [] }, chartFields: st.chartOpt.fields, chartFont: st.chartOpt.font, komisColor: st.chartOpt.komisColor, komisInline: st.komisOpt.inline }),
      cols: COLS, shownKeys: shownCols().map((c) => c.key), rowsScreen: st.rows, rowsAll: withKomisRows(arrangeRows(all, new Set(), new Set()), komisSummaryList(), new Set(), { inline: st.komisOpt.inline }), komisShown: st.komisOpt.show, selectedId: st.selected,
      levelsHidden: st.hiddenLevels, interval: st.interval, holidays: holidayMap(st.m.cfg && st.m.cfg.holidays),
      axisStart: axisStartMs(H.localNow().getTime(), st.shift), maxEnd, nowMs: H.localNow().getTime(),
      cellOf: (r, c) => {
        const text = c.key === 'lp' ? (r.komisRow ? '' : '\u00a0\u00a0'.repeat(r.depth || 0) + (r.lp || '')) : val(r, c);
        if (r.komisRow && c.key === 'koniec' && r.late) return { text, date: r.ms.koniec, bg: '#ff0000', color: '#ffffff', bold: true };
        if (r.komisRow && c.key === 'hours') return r.sumHours > 0 ? { text, value: r.sumHours, bold: true } : { text, bold: true };
        if (c.key === 'station' && r.station) return { text, bg: stationBg(r), color: parseSheetColor(r.stanowiskoColor, '#000000'), bold: true, italic: true };
        if (c.isDate) { const ms = dateMs(r, c.key); return { text, date: ms == null ? null : ms }; }
        if (c.key === 'hours') { const v = (ops[r.id] || {}).hours; return v > 0 ? { text, value: v } : { text }; }
        return { text };
      },
      rowStyle: (r) => {
        if (r.komisRow) { const kc0 = komisColor(r.komis); return { bg: kc0 ? parseSheetColor(kc0.bg, '#fff2cc') : '#fff2cc', color: kc0 ? parseSheetColor(kc0.color, '#000000') : '#000000', bold: true }; }
        const kc = komisColor(r.komis), done = String(r.status).trim().toLowerCase() === 'zak.';
        return kc ? { bg: parseSheetColor(kc.bg, '#ffffff'), color: parseSheetColor(kc.color, '#000000'), bold: !!kc.bold, italic: !!kc.italic, underline: !!kc.underline } : { bg: done ? '#e6f2e0' : '#ffffff' };
      },
      barsOf: (r) => {
        const done = String(r.status).trim().toLowerCase() === 'zak.';
        if (r.komisRow) return { label: [r.komisName, r.hoursShown, r.status].filter(Boolean).join(' · '), frame: r.segs.length ? { start: r.ms.start, end: r.ms.koniec } : null, bars: r.segs.map(([s0, e0, c]) => ({ start: s0, end: e0, color: c })) };
        const label = chartLabel(r);
        // kolor operacji (komisu) jak na ekranie: z lewej pasek koloru maszyny, reszta w kolorze komisu (opcja „Kolor komisu na pasku”)
        const kcb = !done && st.chartOpt.komisColor ? komisColor(r.komis) : null;
        const fill = kcb ? parseSheetColor(kcb.bg, null) : null;
        const bar = (start, end, color) => (fill ? { start, end, color, fill } : { start, end, color });
        if (r.segs && r.segs.length) return { label, frame: { start: Math.min(...r.segs.map((x) => x[0])), end: Math.max(...r.segs.map((x) => x[1])) }, bars: r.segs.map(([s0, e0, c]) => bar(s0, e0, done ? ZAK_BAR : c)) };
        const rr = res.get(r.id);
        return { label, frame: null, bars: rr && rr.start != null && rr.end != null ? [bar(rr.start, rr.end, done ? ZAK_BAR : stationBg(r))] : [] };
      },
    });
  }

  // Szczegóły operacji: tylko prawy przycisk myszy (lewy zaznacza linię i edytuje komórki)
  function detail(r) {
    if (r.komisRow) { komisDetail(r); return; }
    const subs = st.data ? st.data.rows.filter((x) => x.parent === r.id) : [];
    const line = (k, v) => (String(v ?? '').trim() ? h('div', { class: 'row', style: { margin: '2px 0' } }, h('b', { style: { width: '150px' } }, k), h('span', {}, v)) : null);
    const body = [
      line('Komis', r.komis), line('Klient', r.client), line('Element', r.element), line('Stanowisko', r.stanowisko),
      line('Start', r.start), line('Koniec', r.koniec), line('Godziny', r.hoursShown || r.godziny), line('Dostawa', r.dostawa), line('Wysyłka', r.wysylka),
      line('Start ręczny', r.startManual), line('Koniec ręczny', r.endManual), line('Status', r.status),
      line('Lp / poprzedzające', [r.lp, r.z1, r.z2, r.z3, r.z4].filter(Boolean).join(' / ')),
      r.sub ? line(r.depth === 2 ? 'Suboperacja (detal)' : 'Operacja główna', r.parent) : null,
      subs.length ? h('div', { style: { marginTop: '6px' } }, h('b', {}, `${r.depth === 1 ? 'Subsuboperacje' : 'Suboperacje'} (${subs.length}):`), ...subs.map((x) => h('div', { style: { margin: '2px 0 2px 12px' } }, `${x.lp}  ·  ${x.start || '—'} → ${x.koniec || '—'}  ·  ${x.hours ? x.hours + ' h' : ''}${x.element ? '  ·  ' + x.element : ''}`))) : null,
      startBox(r.id),
      actualBox(r),
    ].filter(Boolean);
    const m = modal('Operacja', h('div', {}, ...body, h('div', { class: 'actions' },
      acc().add && can('tree', acc().add) ? h('button', { class: 'btn', title: acc().edit ? 'Edycja operacji z suboperacjami jako drzewo: numery, opisy, kolejność, nowe suboperacje, notatnik, plik .txt' : 'Dodawanie suboperacji do tej operacji (poziom ' + acc().label + ': bez zmian istniejących)', onclick: () => { m.close(); editTree(r.id); } }, acc().edit ? 'Edycja gałęzi…' : 'Dodaj suboperacje…') : null,
      h('button', { class: 'btn', title: 'Tabela tej operacji i wszystkich jej suboperacji: start, koniec, czas założony, czas trwania, czas zrealizowany przez pracowników (z podziałem na zmiany)', onclick: () => { m.close(); openSummary(r.id); } }, 'Σ Zestawienie gałęzi'),
      h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'))), { wide: true });
  }

  // „Skąd ten start”: warunki startu operacji (start ręczny, start rodzica, koniec poprzedniego rodzeństwa, końce zależności Z1–Z4) z datami;
  // decydujący pogrubiony, ostrzeżenie, gdy zależność przykrywa późniejszy start rodzica albo rodzeństwa (logic/schedule.js startSources)
  function startBox(id) {
    if (!st.m || !st.data || !st.data.result) return null;
    const src = startSources(Object.entries(st.m.opsByLp).map(([lp, o]) => ({ lp, ...o })), st.data.result, id);
    if (!src || !src.items.length) return null;
    const d = (v) => (v == null ? 'brak terminu' : fmtDt(v));
    const label = (x) => ({
      manual: 'Start ręczny',
      firstChild: `Dziedziczony po pierwszym dziecku ${x.lp} (start)`,
      parent: `Start operacji nadrzędnej ${x.lp}`,
      sibling: `Koniec poprzedniej w kolejności ${x.lp}`,
      pred: `Koniec zależności ${x.lp}` + (x.missing ? ' – taka operacja nie istnieje' : ''),
    }[x.kind]);
    return h('div', { style: { marginTop: '8px', padding: '4px 8px', background: '#f6fafd', border: '1px solid #d6e8f3' } },
      h('b', {}, 'Skąd ten start'),
      h('div', { class: 'muted', style: { fontSize: '11px' } }, 'Start = najpóźniejszy z warunków (każdy musi mieć termin). Dzieci nie zaczynają się przed startem rodzica.'),
      ...src.items.map((x, i) => h('div', { style: { margin: '1px 0', fontWeight: i === src.decisive ? 700 : 400, color: x.v == null ? '#c00000' : '' } },
        (i === src.decisive ? '✔ ' : '• ') + label(x) + ': ' + d(x.v))),
      src.skipped ? h('div', { style: { fontSize: '12px', marginTop: '3px', color: '#7a5a00' } },
        `Zależności tej operacji (${src.skipped.preds.join(', ')}) są pominięte: start bierze od potomka ${src.skipped.by}, który ma własną zależność albo datę.`) : null,
      src.decisive == null ? h('div', { class: 'err', style: { fontSize: '12px' } }, 'Start się nie liczy – któryś warunek nie ma terminu (czerwony).') : null,
      src.masked ? h('div', { class: 'err', style: { fontSize: '12px', marginTop: '3px' } },
        `Zależności tej operacji kończą się wcześniej, ale start wyznacza ${src.items[src.decisive].kind === 'parent' ? 'operacja nadrzędna' : 'poprzednia operacja w kolejności'} ${src.items[src.decisive].lp} (${d(src.items[src.decisive].v)}). ` +
        'Żeby start wynikał z zależności, usuń datę startu albo zależności (Z1–Z4) operacji nadrzędnej albo zmień kolejność dzieci.') : null);
  }

  // Podsumowanie komisu (poziom IV): terminy, godziny, postęp, godziny na stanowiskach i lista operacji
  function komisDetail(r) {
    const ops = st.data.rows.filter((x) => String(x.komis || '').trim() === r.komisName);
    const line = (k, v) => (String(v ?? '').trim() ? h('div', { class: 'row', style: { margin: '2px 0' } }, h('b', { style: { width: '170px' } }, k), h('span', {}, v)) : null);
    const perStation = new Map();
    for (const x of ops) if (!x.subCount && x.stanowisko) perStation.set(x.stanowisko, (perStation.get(x.stanowisko) || 0) + (Number(x.hours) || 0));
    const m = modal(`Komis ${r.komisName}`, h('div', {},
      h('div', { class: 'muted', style: { marginBottom: '6px' } }, 'Pasek podsumowania: liczony z operacji komisu, nie zapisuje się w bazie i nie wpływa na harmonogram.'),
      line('Klient', r.client), ...(() => { const d = komisEntry(r.komisName); return d ? [line('Słownik zleceń', [d.client, d.desc].filter(Boolean).join(' · ')), line('Status zlecenia', d.status)] : []; })(),
      line('Start pierwszej operacji', r.start), line('Koniec ostatniej operacji', r.koniec),
      line('Najbliższa wysyłka', r.wysylka), r.late ? h('div', { class: 'err' }, 'Koniec ostatniej operacji jest po wysyłce.') : null, line('Ostatnia dostawa', r.dostawa),
      line('Godziny (suma)', r.hoursShown), line('Operacji', `${r.opCount} (wykonywanych na stanowiskach: ${r.leafCount}, zakończonych: ${r.zakCount})`),
      perStation.size ? line('Godziny na stanowiskach', [...perStation].map(([k, v]) => `${k}: ${Math.round(v * 100) / 100}`).join(', ')) : null,
      h('div', { style: { marginTop: '6px', maxHeight: '300px', overflow: 'auto' } }, ...ops.map((x) => h('div', { style: { margin: '2px 0 2px ' + (6 + 14 * (x.depth || 0)) + 'px' } }, [x.lp || '—', x.stanowisko, `${x.start || '—'} → ${x.koniec || '—'}`, x.hoursShown ? x.hoursShown + ' h' : '', x.element, x.status].filter(Boolean).join('  ·  ')))),
      h('div', { class: 'actions' }, h('button', { class: 'btn', title: 'Tabela komisu (poziom IV) i wszystkich jego operacji III, II, I: terminy, czas założony, czas trwania, czas zrealizowany przez pracowników na zmianach', onclick: () => { m.close(); openSummary(null, r.komisName); } }, 'Σ Zestawienie komisu'), h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'))), { wide: true });
  }

  // ---------- informacje o dniu (prawy przycisk na dniu osi) ----------
  // Obsada maszyn z grafiku (graf_norm), pracownicy z Grafiku (karta G, kolory jak w Grafiku) i zadania z harmonogramu w dobie 6:00–6:00.
  function dayDialog(ms) {
    if (!st.data || !st.m) return;
    const day = dayOf(ms), stations = stationList(st.m.cfg);
    const look = Object.fromEntries(stations.map((x) => [x.name, x]));
    const holiday = holidayMap(st.m.cfg && st.m.cfg.holidays).get(day.iso);
    const slots = daySlots(st.days || {}, day.iso, stations);
    const order = Object.entries((st.days || {})[day.iso] || {}).map(([slot, code]) => ({ slot, code }));   // miejsca w kolejności kolumn graf_norm
    const work = slots.reduce((t, x) => t + x.hours, 0);
    const tasks = dayTasks(st.data.rows, st.data.result, day.start, day.end);
    const chip = (text, bg, color, extra = {}) => h('span', { style: { display: 'inline-block', padding: '1px 6px', margin: '1px 3px 1px 0', borderRadius: '0', border: '1px solid rgba(0,0,0,.25)', background: bg || '#fff', color: color || '#000', fontSize: '12px', whiteSpace: 'nowrap', ...extra } }, text);
    const td = (content, style = {}, attrs = {}) => h('td', { ...attrs, style: { border: '1px solid #bbb', padding: '2px 5px', verticalAlign: 'middle', fontSize: '12px', ...style } }, content);
    const th = (t) => h('th', { style: { border: '1px solid #999', padding: '3px 5px', background: '#e4e4e4', fontSize: '12px', textAlign: 'left' } }, t);
    const hhmm = (v) => { const d = new Date(v); return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:00`; };
    const personChip = (p, same) => chip(p.name, parseSheetColor(p.bg, '#ffffff'), parseSheetColor(p.color, '#000000'),
      { fontWeight: 700, title: `${p.fullName}: ${p.text}${p.value ? ' · ' + p.value : ''}${same === false ? '\nKod w Grafiku różni się od graf_norm' : ''}`, ...(same === false ? { outline: '2px dashed #c00000' } : {}) });
    // pozioma linia operatora: doba 6:00–6:00, jego zmiana podświetlona, na niej zadania stanowiska w czasie jego zmiany
    const STRIP = 360, x = (v) => ((v - day.start) / (day.end - day.start)) * STRIP;
    const line = (station, code, uncovered) => {
      const wins = code == null ? [] : shiftWindows(code, day.start);
      const segs = uncovered || operatorSegments(tasks.byStation.get(station) || [], wins, day.start, day.end);
      const sl = look[station] || { bg: '#cccccc', color: '#000000' };
      const box = h('div', { style: { position: 'relative', width: STRIP + 'px', height: '20px', background: '#f2f2f2', border: '1px solid #ccc' } });
      for (const w of wins) box.append(h('div', { style: { position: 'absolute', left: x(w.from) + 'px', width: x(w.to) - x(w.from) + 'px', top: 0, bottom: 0, background: '#d9ead3' } }));
      for (const hh of [8, 16]) box.append(h('div', { style: { position: 'absolute', left: (hh / 24) * STRIP + 'px', top: 0, bottom: 0, borderLeft: '1px dotted #888' } }));
      for (const sg of segs) {
        const r = sg.task.row, done = String(r.status).trim().toLowerCase() === 'zak.', kc = komisColor(r.komis);
        box.append(h('div', { title: `${r.lp} · ${r.komis} · ${r.element}\n${hhmm(sg.task.start)} → ${hhmm(sg.task.end)} · ${r.hoursShown || ''} h${r.status ? ' · ' + r.status : ''}`,
          style: { position: 'absolute', left: x(sg.from) + 'px', width: Math.max(2, x(sg.to) - x(sg.from)) + 'px', top: '2px', bottom: '2px', background: done ? ZAK_BAR : sl.bg, color: sl.color, border: '1px solid #000', boxSizing: 'border-box', overflow: 'hidden', whiteSpace: 'nowrap', fontSize: '11px', fontWeight: 700, lineHeight: '14px', padding: '0 2px' } },
          h('span', { style: kc ? { background: parseSheetColor(kc.bg, '#fff'), color: parseSheetColor(kc.color, '#000'), padding: '0 2px' } : {} }, `${r.lp} ${r.komis}`)));
      }
      if (code != null && !wins.length) box.append(h('div', { style: { position: 'absolute', inset: 0, background: 'repeating-linear-gradient(45deg,#eee,#eee 4px,#ddd 4px,#ddd 8px)' } }));
      return box;
    };
    const tbody = h('tbody', {}), restBox = h('div', {}), status = h('div', { class: 'muted', style: { margin: '4px 0' } }, 'Wczytywanie operatorów z Grafiku…');
    let operators = new Map();
    const render = () => {
      clear(tbody);
      const names = new Set(slots.map((s) => s.station));
      const list = [...slots, ...[...tasks.byStation.keys()].filter((k) => !names.has(k)).map((k) => ({ station: k, bg: (look[k] || {}).bg || '#cccccc', color: (look[k] || {}).color || '#000', slots: [], hours: 0 }))];
      for (const s of list) {
        const rowsOf = s.slots.length ? s.slots : [null];
        // zadania stanowiska poza zmianami operatorów z grafiku
        const unc = s.slots.length ? uncoveredSegments(tasks.byStation.get(s.station) || [], s.slots.flatMap((x) => shiftWindows(x.code, day.start))) : [];
        const span = rowsOf.length + (unc.length ? 1 : 0);
        rowsOf.forEach((x, k) => {
          const op = x && operators.get(x.slot);
          tbody.append(h('tr', {},
            k === 0 ? td(h('b', {}, s.station), { background: s.bg, color: s.color, fontStyle: 'italic', whiteSpace: 'nowrap', verticalAlign: 'top' }, { rowSpan: span }) : null,
            k === 0 ? td(`${s.hours} h`, { textAlign: 'right', fontWeight: 700, verticalAlign: 'top' }, { rowSpan: span }) : null,
            td(x ? h('span', {}, chip(x.slot, s.bg, s.color, { fontWeight: 700 }), chip(x.text || '—', x.work ? '#d9ead3' : x.text ? '#f4cccc' : '#fff', '#000', { title: x.shifts })) : h('span', { class: 'muted' }, 'brak w grafiku'), { whiteSpace: 'nowrap' }),
            td(op ? personChip(op.person, op.same) : h('span', { class: 'muted' }, x ? '—' : ''), { whiteSpace: 'nowrap' }),
            td(line(s.station, x ? x.code : null))));
        });
        if (unc.length) {
          tbody.append(h('tr', {}, td(h('span', { style: { color: '#c00000', fontWeight: 700 } }, 'bez obsady'), {}, { colSpan: 2, title: 'Zadania w godzinach, w których na stanowisku nie ma nikogo według grafiku' }), td(line(s.station, null, unc))));
        }
      }
      if (!list.length) tbody.append(h('tr', {}, td('Brak danych grafiku (graf_norm) i zadań dla tego dnia.', {}, { colSpan: 5 })));
    };
    render();
    const komisChips = tasks.komis.map((k) => { const kc = komisColor(k.komis); return chip(`${k.komis}${k.client ? ' · ' + k.client : ''} · zadań ${k.tasks} · ${k.stations.join(', ')}`, kc ? parseSheetColor(kc.bg, '#ffe599') : '#fff2cc', kc ? parseSheetColor(kc.color, '#000') : '#000', { fontWeight: 700 }); });
    const m = modal(`Dzień ${day.label} (${day.weekday})`, h('div', {},
      holiday != null ? h('div', { style: { background: HOLIDAY_BG, color: '#fff', fontWeight: 700, padding: '3px 8px', marginBottom: '6px', display: 'inline-block' } }, 'Święto' + (holiday ? ': ' + holiday : '')) : null,
      h('div', { class: 'muted', style: { marginBottom: '4px' } }, `Doba produkcyjna 06:00 – 06:00. Godzin pracy maszyn i stanowisk: ${work} h · zadań: ${tasks.tasks.length} · zleceń: ${tasks.komis.length}`),
      komisChips.length ? h('div', { style: { marginBottom: '6px' } }, h('b', { style: { fontSize: '12px', marginRight: '6px' } }, 'Zlecenia:'), ...komisChips) : null,
      h('div', { style: { overflowX: 'auto' } }, h('table', { style: { borderCollapse: 'collapse' } },
        h('thead', {}, h('tr', {}, th('Stanowisko'), th('Godziny'), th('Miejsce pracy (grafik)'), th('Operator'), th(h('div', { style: { position: 'relative', width: STRIP + 'px', height: '14px' } },
          ...[[0, '06'], [8, '14'], [16, '22'], [24, '06']].map(([hh, t]) => h('span', { style: { position: 'absolute', left: Math.min(STRIP - 14, (hh / 24) * STRIP) + 'px', fontSize: '11px' } }, t)))))),
        tbody)),
      status, restBox,
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'))), { wide: true });
    m.root.style.width = 'min(1000px, 96vw)'; m.root.style.maxWidth = '96vw';

    // operatorzy z karty G (Grafik): po kolei na wypełnione miejsca pracy; brak uprawnienia albo dnia w grafiku nie blokuje okna
    // operatorzy z Grafiku w bazie Firebase (po kolei na wypełnione miejsca pracy)
    Promise.resolve(st.gr).then((gr) => {
      if (!gr) throw new Error('Grafik z bazy jeszcze się wczytuje');
      const people = firebaseDayPeople(gr.people, gr.codes, day.iso, stationList(st.m && st.m.cfg), F.cellStyle, F.placeStation);
      const res = matchOperators(people, order);
      operators = res.bySlot; render();
      const diff = [...res.bySlot.values()].filter((v) => !v.same).length;
      status.textContent = people.length ? `Operatorzy z Grafiku: ${res.bySlot.size} z ${people.length}. Kolory jak w Grafiku.` + (diff ? ` Kod zmiany różny od graf_norm: ${diff} (czerwona przerywana ramka).` : '') : 'W Grafiku nie ma wpisów na ten dzień.';
      clear(restBox);
      if (res.rest.length) restBox.append(h('div', {}, h('b', { style: { fontSize: '12px', marginRight: '6px' } }, 'Bez miejsca pracy:'), ...res.rest.map((p) => chip(`${p.name}: ${p.text}`, parseSheetColor(p.bg, '#fff'), parseSheetColor(p.color, '#000')))));
    }).catch((e) => { status.textContent = 'Nie wczytano Grafiku: ' + (e.message || e); });
  }

  // Zwijanie strzałką ▾/▸ w kolumnie lp. (chowa potomków jednego węzła); całe poziomy chowają przyciski III, II, I.
  const toggleCollapse = (id) => { if (st.collapsed.has(id)) st.collapsed.delete(id); else st.collapsed.add(id); draw(); };

  // ---------- ustawienia harmonogramu (kolory stanowisk, nowe stanowiska, kolory komisów) ----------
  function stationsDialog() {
    const god = acc().style;   // kolory i czcionki operacji, stanowiska, komisy i święta – tylko GOD
    const cur = stationList(st.m && st.m.cfg);
    const rows = cur.map((x) => ({ name: x.name, bg: x.bg, color: x.color, sum: !!x.sum, builtin: x.builtin }));
    const box = h('div', {});
    const render = () => {
      clear(box);
      for (const r of rows) {
        const def = DEFAULT_STATIONS.find((d) => d.name === r.name);
        const bgI = h('input', { type: 'color', value: parseSheetColor(r.bg, '#cccccc'), oninput: () => { r.bg = bgI.value; sample.style.background = r.bg; } });
        const fgI = h('input', { type: 'color', value: parseSheetColor(r.color, '#000000'), oninput: () => { r.color = fgI.value; sample.style.color = r.color; } });
        const sample = h('span', { style: { display: 'inline-block', width: '64px', textAlign: 'center', fontStyle: 'italic', fontWeight: 700, padding: '2px 6px', background: r.bg, color: r.color } }, r.name);
        box.append(h('div', { class: 'row', style: { margin: '4px 0', alignItems: 'center' } }, sample, h('span', { class: 'muted' }, 'tło'), bgI, h('span', { class: 'muted' }, 'tekst'), fgI,
          def ? h('button', { class: 'btn small', title: 'Przywraca kolory ze zrzutu arkusza', onclick: () => { r.bg = def.bg; r.color = def.color; render(); } }, 'Domyślne')
              : h('label', { class: 'muted', title: 'Zaznacz, gdy godziny wszystkich miejsc pracy mają się sumować (jak Śl, Do, Narz). Bez zaznaczenia stanowisko liczy się jak maszyna: jeden operator, do 8 h na zmianę' }, h('input', { type: 'checkbox', checked: r.sum, onchange: (e) => { r.sum = e.target.checked; } }), ' sumuj godziny'),
          def ? null : h('button', { class: 'btn small', title: 'Usuwa dodane stanowisko z listy (operacje zostają)', onclick: () => { rows.splice(rows.indexOf(r), 1); render(); } }, 'Usuń')));
      }
    };
    render();
    // kolory komisów: wiersz = komis + kolor tła + kolor tekstu
    const kRows = ((st.m && st.m.cfg && st.m.cfg.komisColors) || []).map((x) => ({ komis: x.komis, bg: x.bg || '#ffe599', color: x.color || '#000000', bold: !!x.bold, italic: !!x.italic, underline: !!x.underline }));
    const kBox = h('div', {});
    const kRender = () => {
      clear(kBox);
      if (!kRows.length) kBox.append(h('div', { class: 'muted' }, 'Brak pozycji. Wpisz komis (np. 25/803) i wybierz kolor.'));
      for (const r of kRows) {
        const bgI = h('input', { type: 'color', value: parseSheetColor(r.bg, '#ffe599'), oninput: () => { r.bg = bgI.value; sample.style.background = r.bg; } });
        const fgI = h('input', { type: 'color', value: parseSheetColor(r.color, '#000000'), oninput: () => { r.color = fgI.value; sample.style.color = r.color; } });
        const styleOf = () => ({ fontWeight: r.bold ? 700 : 400, fontStyle: r.italic ? 'italic' : 'normal', textDecoration: r.underline ? 'underline' : 'none' });
        // nazwę komisu można poprawić w miejscu (pole pokazuje od razu wybrany kolor i styl)
        const sample = h('input', { type: 'text', value: r.komis, spellcheck: 'false', title: 'Komis (można edytować)', list: 'harm-komis-list', oninput: () => { r.komis = sample.value; },
          style: { width: '110px', textAlign: 'center', padding: '2px 6px', border: '1px solid #999', background: r.bg, color: r.color, ...styleOf() } });
        const flag = (key, label, title) => h('label', { class: 'muted', title }, h('input', { type: 'checkbox', checked: r[key], onchange: (e) => { r[key] = e.target.checked; Object.assign(sample.style, styleOf()); } }), ' ' + label);
        kBox.append(h('div', { class: 'row', style: { margin: '4px 0', alignItems: 'center', flexWrap: 'wrap' } }, sample, h('span', { class: 'muted' }, 'tło'), bgI, h('span', { class: 'muted' }, 'tekst'), fgI,
          flag('bold', 'B', 'Pogrubienie'), flag('italic', 'I', 'Kursywa'), flag('underline', 'U', 'Podkreślenie'),
          h('button', { class: 'btn small', onclick: () => { kRows.splice(kRows.indexOf(r), 1); kRender(); } }, 'Usuń')));
      }
    };
    kRender();
    const komisI = h('input', { type: 'text', placeholder: 'Komis, np. 25/803', style: { padding: '4px', width: '220px' }, spellcheck: 'false', list: 'harm-komis-list' });
    const komisHints = h('datalist', { id: 'harm-komis-list' }, ...[...new Set(((st.data && st.data.rows) || []).map((r) => r.komis).filter(Boolean))].sort().map((k) => h('option', { value: k })));
    const kAdd = h('button', { class: 'btn small', onclick: () => {
      const k = komisI.value.trim();
      if (!k) { toast('Wpisz komis'); return; }
      if (kRows.some((r) => r.komis === k)) { toast('Ten komis ma już kolor'); return; }
      kRows.push({ komis: k, bg: '#ffe599', color: '#000000', bold: false, italic: false, underline: false }); komisI.value = ''; kRender();
    } }, 'Dodaj komis');
    // wygląd tabeli (zapamiętywany na tym komputerze)
    const num = (value, min, max) => h('input', { type: 'number', value: String(value), min: String(min), max: String(max), style: { width: '80px', padding: '4px' } });
    const rowHI = num(st.layout.rowH, 16, 80), dateWI = num(st.layout.dateW, 60, 220);
    const kOpt = { ...st.komisOpt };
    const cOpt = { ...st.chartOpt, fields: [...st.chartOpt.fields], lineW: deliveryLineW() };   // wykres: pola napisu, czcionka, kolor komisu
    const kCheck = (key, label, tip) => h('label', { style: { display: 'block', margin: '3px 0' }, title: tip || '' }, h('input', { type: 'checkbox', checked: !!kOpt[key], onchange: (e) => { kOpt[key] = e.target.checked; } }), ' ' + label);
    const nameI = h('input', { type: 'text', placeholder: 'Nazwa nowego stanowiska, np. 4Fr', style: { padding: '4px', width: '220px' }, spellcheck: 'false' });
    const addBtn = h('button', { class: 'btn small', onclick: () => {
      const name = nameI.value.trim();
      if (!name) { toast('Wpisz nazwę stanowiska'); return; }
      if (rows.some((r) => r.name.toLowerCase() === name.toLowerCase())) { toast('Takie stanowisko już jest'); return; }
      rows.push({ name, bg: '#cccccc', color: '#000000', sum: false, builtin: false }); nameI.value = ''; render();
    } }, 'Dodaj stanowisko');
    const save = async () => {
      // zapisujemy tylko zmiany: stanowiska dodane i te, których kolory różnią się od domyślnych
      const list = rows.filter((r) => { const d = DEFAULT_STATIONS.find((x) => x.name === r.name); return !d || d.bg !== r.bg || d.color !== r.color || r.sum; });
      // komisy: bez pustych i powtórzonych nazw; święta: poprawne daty bez powtórzeń
      const komisList = kRows.map((r) => ({ ...r, komis: r.komis.trim() })).filter((r) => r.komis);
      if (new Set(komisList.map((r) => r.komis)).size !== komisList.length) { toast('Ten sam komis jest na liście kolorów dwa razy'); return; }
      try {
        const clamp = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
        st.layout = { rowH: clamp(rowHI.value, 16, 80, DEFAULT_LAYOUT.rowH), dateW: clamp(dateWI.value, 60, 220, DEFAULT_LAYOUT.dateW) }; lsSet(LS.layout, st.layout);
        st.komisOpt = kOpt; lsSet(LS.komis, kOpt);
        if (god) st.chartOpt = { ...cOpt, fields: CHART_FIELDS.map(([k]) => k).filter((k) => cOpt.fields.includes(k)) };
        else st.chartOpt = { ...st.chartOpt, lineW: cOpt.lineW };   // grubość linii wysyłki / dostawy – każdy u siebie
        lsSet(LS.chart, st.chartOpt);
        if (god) await saveSettings(null, komisList);   // stanowiska i święta – w Ustawieniach programu
        m.close(); toast('Zapisano ustawienia'); if (st.data) draw();
      } catch (e) { toast('Nie zapisano: ' + (e.code === 'permission-denied' ? 'brak uprawnień do edycji' : e.message || e)); }
    };
    // ukrywanie operacji (od razu, bez „Zapisz”; na tym komputerze) – zamiast filtrowania kolumn za każdym razem
    const rowsAll = st.data ? st.data.rows : [];
    const nNoStart = rowsAll.filter((r) => !String(r.start ?? '').trim()).length, nDone = rowsAll.filter((r) => String(r.status).trim().toLowerCase() === 'zak.').length;
    const hideToggle = (key, lsKey, text, n) => h('label', { style: { display: 'flex', alignItems: 'center', gap: '6px', margin: '3px 0' } },
      h('input', { type: 'checkbox', checked: st[key], onchange: (e) => { st[key] = e.target.checked; lsSet(lsKey, st[key]); st.hideSnap = null; if (st.data) draw(); } }), `${text} (${n})`);
    const m = modal('Ustawienia harmonogramu', h('div', {},
      h('h3', { style: { margin: '4px 0' } }, 'Ukrywanie operacji'),
      hideToggle('hideNoStart', LS.hideNoStart, 'Ukryj operacje z pustą kolumną „Start zlec.”', nNoStart),
      hideToggle('hideDone', LS.hideDone, 'Ukryj operacje zakończone (status „zak.”)', nDone),
      h('p', { class: 'muted' }, 'Niezależnie od filtrów kolumn. Lista ukrytych operacji ustala się w chwili zaznaczenia (oraz przy ⟳ Odśwież i otwarciu modułu) – zmiana dat czy statusu w trakcie pracy nie chowa ani nie pokazuje operacji. Zapisywane na tym komputerze. W nawiasie – ile operacji to dotyczy teraz.'),
      h('h3', { style: { margin: '14px 0 4px' } }, 'Wygląd tabeli'),
      h('div', { class: 'row', style: { alignItems: 'center' } }, 'Wysokość wiersza operacji [px]', rowHI, ' Szerokość kolumn dat [px]', dateWI, h('button', { class: 'btn small', onclick: () => { rowHI.value = String(DEFAULT_LAYOUT.rowH); dateWI.value = String(DEFAULT_LAYOUT.dateW); } }, 'Domyślne')),
      h('p', { class: 'muted' }, 'Zapisywane na tym komputerze. Domyślnie szerokość pasuje do daty „dd.mm.rrrr hh”.'),
      ...(god ? [h('h3', { style: { margin: '14px 0 4px' } }, 'Wykres'),
      h('p', { class: 'muted' }, 'Napis na pasku operacji (zaznaczone pola, w tej kolejności) i wielkość jego czcionki. Zapisywane na tym komputerze.'),
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '2px 14px' } }, ...CHART_FIELDS.map(([k, label]) => h('label', {}, h('input', { type: 'checkbox', checked: cOpt.fields.includes(k),
        onchange: (e) => { cOpt.fields = e.target.checked ? [...cOpt.fields, k] : cOpt.fields.filter((x) => x !== k); } }), ' ' + label))),
      h('div', { class: 'row', style: { alignItems: 'center', marginTop: '6px' } }, 'Czcionka napisów na wykresie: ',
        (() => { const sel = h('select', { onchange: () => { cOpt.font = Number(sel.value); } }, h('option', { value: 0 }, 'jak w tabeli'), ...[8, 9, 10, 11, 12, 13, 14, 16, 18].map((n) => h('option', { value: n }, n + ' px'))); sel.value = String(cOpt.font || 0); return sel; })()),
      ] : []),
      h('div', { class: 'row', style: { alignItems: 'center', marginTop: '8px' }, title: 'Linie pod paskiem operacji: żółta – od dostawy do wysyłki, zielona – zapas od końca operacji do dostawy (albo do wysyłki, gdy brak dostawy), czerwona – koniec po wysyłce' }, 'Grubość linii wysyłki i dostawy na wykresie: ',
        (() => { const sel = h('select', { onchange: () => { cOpt.lineW = Number(sel.value); } }, ...Array.from({ length: 10 }, (_, k) => h('option', { value: k + 1 }, k + 1 + ' px'))); sel.value = String(cOpt.lineW); return sel; })()),
      h('h3', { style: { margin: '14px 0 4px' } }, 'Podsumowanie komisów'),
      h('p', { class: 'muted' }, 'Pasek komisu zbiera wszystkie operacje komisu (terminy, godziny, postęp, wysyłka). Tylko informacja – nie wpływa na harmonogram. Zapisywane na tym komputerze.'),
      kCheck('show', 'Pokazuj paski podsumowania komisów'),
      kCheck('inline', 'Przypasuj pasek do pierwszego wystąpienia komisu (zamiast wszystkich na górze tabeli)'),
      kCheck('filter', 'Filtruj i sortuj także paski podsumowania (wg filtrów i sortowania kolumn)', 'Bez zaznaczenia paski są zawsze widoczne i ułożone wg pierwszego wystąpienia komisu'),
      ...(god ? [h('p', { class: 'muted', style: { margin: '10px 0 0' } }, 'Kolory stanowisk i dni świąteczne ustawia się w Ustawieniach programu (przycisk „Ustawienia” w górnym pasku) – wspólne dla całego programu.'),
      h('h3', { style: { margin: '14px 0 4px' } }, 'Kolory komisów'), h('p', { class: 'muted' }, 'Wiersze operacji danego komisu są podświetlone wybranym kolorem w tabeli. Nazwę komisu można poprawić w polu.'),
      kBox, h('div', { class: 'row', style: { marginTop: '8px' } }, komisI, komisHints, kAdd),
      h('h3', { style: { margin: '14px 0 4px' } }, 'Kopia całego harmonogramu'),
      h('p', { class: 'muted' }, 'Eksport zapisuje wszystkie operacje i ustawienia (stanowiska, kolory komisów, święta) do pliku .json. Import zastępuje cały harmonogram zawartością pliku – przed zapisem pokazuje zmiany i może najpierw zapisać kopię obecnego stanu. Tylko poziom GOD.'),
      h('div', { class: 'row', style: { gap: '6px' } },
        can('backupExport', god, 'view') ? h('button', { class: 'btn small', onclick: () => exportBackup() }, 'Eksport do pliku…') : null,
        can('backupImport', god) ? h('button', { class: 'btn small', onclick: () => { m.close(); importBackup(); } }, 'Import z pliku…') : null),
      h('h3', { style: { margin: '14px 0 4px' } }, 'Archiwum zakończonych'),
      h('p', { class: 'muted' }, 'Stare, zakończone zlecenia przenosi do archiwum (kolekcja harm_archive) – bieżący harmonogram zostaje mały i szybki niezależnie od historii. Przenoszone są całe operacje z suboperacjami, gdy wszystkie są „zak.”, skończyły się przed wybraną datą i nic, co zostaje, od nich nie zależy. Archiwum można przeglądać i przywracać.'),
      (() => {
        const sel = h('select', {}, ...[[1, '1 miesiąc'], [3, '3 miesiące'], [6, '6 miesięcy'], [12, '12 miesięcy']].map(([v, t]) => h('option', { value: v }, 'starsze niż ' + t)));
        sel.value = '3';
        const info = h('span', { class: 'muted' });
        const cands = () => { const ends = new Map(); if (st.data) for (const [k, v] of st.data.result) if (v && v.end != null) ends.set(k, v.end); return archiveCandidates(st.m.opsByLp, ends, H.localNow().getTime() - Number(sel.value) * 30.44 * 86400000); };
        const upd = () => { const c = cands(); info.textContent = `do przeniesienia: ${c.length} zleceń, ${c.reduce((a, x) => a + x.lps.length, 0)} operacji`; };
        sel.addEventListener('change', upd); upd();
        return h('div', { class: 'row', style: { gap: '6px', alignItems: 'center', flexWrap: 'wrap' } }, ...(can('archiveMove', god) ? [sel, info] : []),
          !can('archiveMove', god) ? null : h('button', { class: 'btn small', onclick: async () => {
            const c = cands(), lps = c.flatMap((x) => x.lps);
            if (!lps.length) { toast('Nie ma czego archiwizować'); return; }
            if (!(await confirmBox('Archiwum zakończonych', `Przenieść do archiwum ${c.length} zleceń (${lps.length} operacji)?\nNajstarsze: ${c.slice(0, 8).map((x) => x.root + (x.komis ? ' ' + x.komis : '')).join(', ')}${c.length > 8 ? ' …' : ''}\n\nMożna je potem przywrócić z „Przeglądaj archiwum…”. Lista cofania (↶) zostanie wyczyszczona.`, 'Przenieś'))) return;
            try { await archiveOps(lps, (appCtx && appCtx.user && (appCtx.user.name || appCtx.user.email)) || ''); toast(`Przeniesiono do archiwum operacji: ${lps.length}`); upd(); }
            catch (e) { toast('Nie przeniesiono: ' + (e.code === 'permission-denied' ? 'brak uprawnień (tylko GOD; opublikuj reguły z harm_archive)' : e.message || e)); }
          } }, 'Przenieś do archiwum…'),
          can('archiveView', god, 'view') ? h('button', { class: 'btn small', onclick: () => { m.close(); archiveDialog(); } }, 'Przeglądaj archiwum…') : null);
      })()] : [h('p', { class: 'muted', style: { marginTop: '14px' } }, `Kolory i czcionki wykresu, stanowiska, kolory komisów i święta zmienia tylko poziom GOD (Twój: ${acc().label}).`)]),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'), h('button', { class: 'btn primary', onclick: save }, 'Zapisz'))));
  }

  // ---------- archiwum zakończonych: przeglądanie i przywracanie (przywracanie – GOD) ----------
  async function archiveDialog() {
    let arch;
    try { arch = await loadArchive(); } catch (e) { toast('Archiwum: ' + (e.code === 'permission-denied' ? 'brak uprawnień (opublikuj reguły z harm_archive)' : e.message || e)); return; }
    const all = Object.entries(arch).sort((a, b) => lpCompare(a[0], b[0]));
    const q = h('input', { type: 'search', placeholder: 'Szukaj: numer, komis, klient, opis…', style: { width: '320px', padding: '4px' } });
    const list = h('div', { style: { maxHeight: '55vh', overflow: 'auto', border: '1px solid #ddd' } });
    const picked = new Set();
    const render = () => {
      clear(list);
      const t = q.value.trim().toLowerCase();
      const rows = all.filter(([lp, o]) => !t || [lp, komisOfId(lp), o.client, o.element, o.station].some((v) => String(v || '').toLowerCase().includes(t))).slice(0, 1000);
      const tb = h('tbody', {}, ...rows.map(([lp, o]) => h('tr', {},
        h('td', {}, acc().style ? h('input', { type: 'checkbox', checked: picked.has(lp), onchange: (e) => { if (e.target.checked) picked.add(lp); else picked.delete(lp); } }) : null),
        h('td', {}, lp), h('td', {}, komisOfId(lp) || o.komis || ''), h('td', {}, o.client || ''), h('td', {}, o.element || ''), h('td', {}, o.station || ''), h('td', {}, o.hours ?? ''),
        h('td', {}, fmtDt(o.startManual)), h('td', {}, fmtDt(o.endManual)), h('td', { class: 'muted' }, o.archivedAt ? new Date(o.archivedAt).toLocaleDateString('pl-PL') : ''))));
      list.append(h('table', { class: 't', style: { width: '100%' } }, h('thead', {}, h('tr', {}, ...['', 'lp.', 'Komis', 'Klient', 'Opis', 'Stan.', 'Czas', 'Start ręcznie', 'Koniec ręcznie', 'Zarchiwizowano'].map((x) => h('th', {}, x)))), tb));
      if (!rows.length) list.append(h('div', { class: 'muted', style: { padding: '8px' } }, all.length ? 'Brak wyników.' : 'Archiwum jest puste.'));
    };
    q.addEventListener('input', render); render();
    const m = modal(`Archiwum zakończonych (${all.length} operacji)`, h('div', {}, h('div', { class: 'row', style: { gap: '6px', marginBottom: '6px' } }, q),
      list,
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'),
        acc().style ? h('button', { class: 'btn primary', onclick: async () => {
          // z całymi drzewami: zaznaczona operacja przywracana razem z operacją główną i suboperacjami z archiwum
          const roots = new Set([...picked].map((lp) => { let r = lp; for (let p = subParent(r); p; p = subParent(r)) r = p; return r; }));
          const lps = all.map(([lp]) => lp).filter((lp) => { let r = lp; for (let p = subParent(r); p; p = subParent(r)) r = p; return roots.has(r); });
          if (!lps.length) { toast('Zaznacz operacje do przywrócenia'); return; }
          try { await restoreFromArchive(arch, lps); m.close(); toast(`Przywrócono operacji: ${lps.length}`); }
          catch (e) { toast('Nie przywrócono: ' + (e.code === 'permission-denied' ? 'brak uprawnień (tylko GOD)' : e.message || e)); }
        } }, 'Przywróć zaznaczone') : null)), { wide: true });
  }

  // ---------- kopia całego harmonogramu (tylko GOD) ----------
  const b64utf8 = (text) => { const bytes = new TextEncoder().encode(text); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
  async function exportBackup() {
    if (!st.m) { toast('Poczekaj na wczytanie danych'); return false; }
    if (!acc().style) { toast(`Poziom ${acc().label}: eksport tylko dla GOD`); return false; }
    const data = backupData(st.m.opsByLp, st.m.cfg, { app: 'PC ' + ((appCtx && appCtx.version) || ''), user: (appCtx && appCtx.user && (appCtx.user.name || appCtx.user.email)) || '' });
    const name = backupFileName();
    const ok = await window.zks.saveFile(name, 'application/json', b64utf8(backupText(data)));
    if (ok) toast(`Zapisano kopię: ${name} (operacji: ${data.count})`);
    return !!ok;
  }
  function importBackup() {
    if (!acc().style) { toast(`Poziom ${acc().label}: import tylko dla GOD`); return; }
    const fileIn = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' } });
    fileIn.addEventListener('change', async () => {
      const f = fileIn.files && fileIn.files[0]; fileIn.remove();
      if (!f || !st.m) return;
      const p = parseBackup(await f.text());
      const d = backupDiff(st.m.opsByLp, p.ops);
      const list = (title, items, color) => (items.length ? h('div', { style: { margin: '3px 0', color } }, h('b', {}, `${title}: ${items.length}`), ' ', items.slice(0, 30).join(', ') + (items.length > 30 ? ' …' : '')) : null);
      const withCfg = h('input', { type: 'checkbox', checked: !!p.config, disabled: !p.config });
      const backupFirst = h('input', { type: 'checkbox', checked: true });
      const go = h('button', { class: 'btn primary', disabled: p.errors.length > 0 || !Object.keys(p.ops).length, style: { background: '#c00000', borderColor: '#c00000' } }, 'Zastąp harmonogram');
      const dm = modal('Import całego harmonogramu', h('div', {},
        h('div', {}, h('b', {}, f.name), p.meta.exportedAt ? `  ·  wyeksportowano ${new Date(p.meta.exportedAt).toLocaleString('pl-PL')}` : '', p.meta.user ? `  ·  ${p.meta.user}` : '', p.meta.app ? `  ·  ${p.meta.app}` : ''),
        h('div', { style: { margin: '6px 0' } }, `Operacji w pliku: ${Object.keys(p.ops).length}, obecnie w bazie: ${Object.keys(st.m.opsByLp).length}.`),
        list('Nowe', d.added, '#1e7b34'), list('Zmienione', d.changed, '#b45309'), list('Usunięte (nie ma ich w pliku)', d.removed, '#c00000'),
        h('div', { class: 'muted' }, `Bez zmian: ${d.unchanged}`),
        p.errors.length ? h('div', { class: 'err', style: { whiteSpace: 'pre-wrap', marginTop: '6px' } }, 'Błędy (import zablokowany):\n' + p.errors.join('\n')) : null,
        p.warnings.length ? h('div', { class: 'muted', style: { whiteSpace: 'pre-wrap', marginTop: '6px', maxHeight: '90px', overflow: 'auto' } }, 'Uwagi:\n' + p.warnings.join('\n')) : null,
        h('label', { style: { display: 'block', marginTop: '8px' } }, withCfg, ' Importuj też ustawienia: stanowiska, kolory komisów, święta' + (p.config ? '' : ' (brak w pliku)')),
        h('label', { style: { display: 'block' } }, backupFirst, ' Najpierw zapisz kopię obecnego harmonogramu do pliku'),
        h('p', { style: { color: '#c00000', fontWeight: 700 } }, 'Import zastępuje CAŁY harmonogram (wszyscy użytkownicy zobaczą zmianę od razu). Nie da się go cofnąć ikoną ↶.'),
        h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => dm.close() }, 'Anuluj'), go)), { wide: true });
      go.addEventListener('click', async () => {
        if (backupFirst.checked && !(await exportBackup())) { toast('Import przerwany: nie zapisano kopii obecnego harmonogramu'); return; }
        go.disabled = true;
        try { const r = await restoreBackup(p.ops, withCfg.checked ? p.config : null); dm.close(); toast(`Zaimportowano operacji: ${r.operations}` + (withCfg.checked ? ' i ustawienia' : '')); }
        catch (e) { go.disabled = false; toast('Nie zaimportowano: ' + (e.code === 'permission-denied' ? 'brak uprawnień (tylko GOD)' : e.message || e)); }
      });
    });
    document.body.append(fileIn); fileIn.click();
  }

  // ---------- dane w starym formacie numerów: jednorazowa migracja na RR/KKK.N (tylko GOD, z kopią do pliku) ----------
  function legacyNotice() {
    const god = !!acc().style;
    const box = h('div', { style: { padding: '16px', maxWidth: '760px' } },
      h('h3', { style: { margin: '0 0 8px' } }, 'Harmonogram przechodzi na nowe numery operacji: RR/KKK.N'),
      h('p', {}, 'Komis jest teraz częścią numeru: ', h('b', {}, '25/803.1'), ' (operacja), ', h('b', {}, '25/803.2a'), ' (suboperacja), ', h('b', {}, '25/803.2ba'), ' (subsuboperacja). Znika kolumna „Komis”, a w zależnościach (Z1–Z4) wpisuje się pełne numery, np. 25/803.1 albo 26/903.1. Paski komisów powstają automatycznie z numerów.'),
      h('p', {}, 'W bazie są jeszcze numery w starym formacie (bez komisu). Każdy numer zostanie zamieniony: komis + kropka + dotychczasowy numer (np. 100a w komisie 25/803 → 25/803.100a); operacje bez komisu dostaną 00/000.'));
    if (!god) { box.append(h('p', { class: 'err' }, 'Edycja i podgląd są wstrzymane do czasu migracji. Poproś administratora (GOD) o jej wykonanie – po niej harmonogram odświeży się sam.')); return box; }
    const go = h('button', { class: 'btn primary' }, 'Przejdź na nowe numery…');
    go.addEventListener('click', () => {
      const conv = convertLegacyOps(st.m.opsByLp), lines = reportLines(conv.report);
      const run = h('button', { class: 'btn primary', style: { background: '#c00000', borderColor: '#c00000' } }, 'Zapisz kopię i migruj');
      const dm = modal('Migracja numerów', h('div', {},
        h('div', {}, `Operacji do przepisania: ${Object.keys(st.m.opsByLp).length} (po migracji: ${Object.keys(conv.ops).length}).`),
        lines.length ? h('div', { class: 'muted', style: { whiteSpace: 'pre-wrap', margin: '6px 0', maxHeight: '160px', overflow: 'auto' } }, 'Uwagi:\n' + lines.join('\n')) : null,
        h('p', { style: { color: '#c00000', fontWeight: 700 } }, 'Najpierw zostanie zapisana kopia obecnych danych do pliku (stary format – program potrafi go wczytać i przepisać). Aplikacje w starszych wersjach przestaną poprawnie czytać harmonogram – wszyscy powinni zaktualizować program (PC 1.147.0, Android 1.71.0).'),
        h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => dm.close() }, 'Anuluj'), run)), { wide: true });
      run.addEventListener('click', async () => {
        run.disabled = true;
        const data = backupLegacyData(st.m.opsByLp, st.m.cfg, { app: 'PC ' + ((appCtx && appCtx.version) || '') + ' (przed migracją numerów)', user: (appCtx && appCtx.user && (appCtx.user.name || appCtx.user.email)) || '' });
        const ok = await window.zks.saveFile(backupFileName().replace('kopia', 'kopia_przed_migracja'), 'application/json', b64utf8(backupText(data)));
        if (!ok) { run.disabled = false; toast('Migracja przerwana: nie zapisano kopii'); return; }
        try { const r = await migrateToNewIds(); dm.close(); toast(r.already ? 'Numery były już w nowym formacie' : `Przepisano operacji: ${r.converted}` + (r.archived ? `, w archiwum: ${r.archived}` : '')); }
        catch (e) { run.disabled = false; toast('Nie przepisano: ' + (e.code === 'permission-denied' ? 'brak uprawnień (tylko GOD)' : e.message || e)); }
      });
    });
    box.append(go);
    return box;
  }

  // ---------- rysowanie ----------
  function draw() {
    try { paintHideBar(); } catch { /* pasek jeszcze nie zbudowany */ }   // przełączniki ukrywania na pasku: stan i liczniki
    const sc = st.scale, iv = intervalOf(st.interval), ROW = Math.round(st.layout.rowH * sc), FONT = BASE.font * sc;
    const HOUR = CELL_W * sc / iv.hours;        // px na godzinę: kolumna osi ma stałą szerokość, więc interwał działa jak powiększenie osi czasu
    const HEAD = Math.ceil(Math.max(textW(sampleLabel(st.interval), FONT, true), ...COLS.filter((c) => c.vertical).map((c) => textW(c.title, FONT, true)))) + 14;   // wysokość nagłówka = najdłuższy opis w pionie
    const cols = shownCols();
    const colW = (c) => Math.round((c.isDate ? st.layout.dateW : c.w) * sc);
    const LEFT = cols.reduce((a, c) => a + colW(c), 0) + Math.round(34 * sc);
    const now = H.localNow();
    syncTools();
    if (st.m && hasLegacyIds(st.m.opsByLp)) { clear(body); body.append(legacyNotice()); st.rows = []; return; }   // dane ze starymi numerami: najpierw migracja
    if (!st.data || !st.data.rows.length) { clear(body); body.append(h('div', { class: 'muted', style: { padding: '12px' } }, st.data ? 'Baza jest pusta. Użyj „Dodaj operację”.' : 'Wczytywanie…')); st.rows = []; return; }
    const all = st.data.rows;
    // przedział od – do (włączony checkboxem): bez operacji spoza przedziału i bez kolumn osi po końcu
    const startMs = axisStartMs(now.getTime(), st.shift), endMs = st.endOn ? Math.max(startMs + 3600000, rangeEndMs(now.getTime(), st.endShift)) : null;
    const res0 = st.data.result;
    const isDone = (r) => String(r.status).trim().toLowerCase() === 'zak.';
    // lista do ukrycia liczona raz (włączenie opcji, widok, ⟳, otwarcie modułu) – nie po każdej zmianie dat, żeby edytowane operacje nie znikały
    if ((st.hideNoStart || st.hideDone) && !st.hideSnap) st.hideSnap = { noStart: new Set(all.filter((r) => !r.komisRow && !String(r.start ?? '').trim()).map((r) => r.id)), done: new Set(all.filter((r) => !r.komisRow && isDone(r)).map((r) => r.id)) };
    const pool = all.filter((r) => {
      if (st.hideNoStart && st.hideSnap.noStart.has(r.id)) return false;   // Ustawienia: bez „Start zlec.” (stan z chwili włączenia)
      if (st.hideDone && st.hideSnap.done.has(r.id)) return false;         // Ustawienia: zakończone (stan z chwili włączenia)
      if (endMs == null) return true;
      const x = res0 && res0.get(r.id); return !x || inRange(x.start, x.end, startMs, endMs);
    });
    renderViews();   // podświetlenie aktywnego widoku
    try { gearBtn.style.outline = st.hideNoStart || st.hideDone ? '2px solid #ef6c00' : ''; gearBtn.title = GEAR_TIP + (st.hideNoStart || st.hideDone ? `\nUkryte w Ustawieniach: ${[st.hideNoStart ? 'bez „Start zlec.”' : '', st.hideDone ? 'zakończone' : ''].filter(Boolean).join(', ')}` : ''); } catch { /* przycisk jeszcze nie istnieje */ }
    // suboperacje pod operacją główną; zwinięte pomijane; paski podsumowania komisów na górze (albo przy pierwszym wystąpieniu komisu)
    const rows = withKomisRows(arrangeRows(sortRows(visibleRows(pool, FILTER_COLS, st.filters, val), FILTER_COLS, st.sorts, val), st.collapsed, st.hiddenLevels), komisSummaryList(), st.collapsed, { inline: st.komisOpt.inline });
    const chart = H.buildChart({ rows, holidays: [], rapData: {} }, { komis: new Set(), station: new Set() }, H.emptySorts(), 0, now, { keepAll: true, axisStartMs: startMs });
    const maxEnd = Math.max(startMs, ...chart.items.filter((it) => it.end).map((it) => it.end.getTime()));
    let cells = buildCells(startMs, endMs ?? maxEnd, st.interval, holidayMap(st.m && st.m.cfg && st.m.cfg.holidays));
    if (endMs != null) { const cut = cells.filter((c) => c.start < endMs); if (cut.length) cells = cut; }
    const n = chart.items.length, chartW = Math.ceil(cells.reduce((a, c) => a + c.hours, 0) * HOUR);
    st.rows = rows; st.chart = chart; st.geom = { HOUR, ROW, FONT, HEAD, cols, colW, LEFT, chartW, now };
    const nOps = rows.filter((r) => !r.komisRow).length;
    if (document.activeElement !== shiftInput) shiftInput.value = String(st.shift);
    syncTools();
    for (const [lvl, b] of levelBtns) { const on = !st.hiddenLevels.has(lvl); b.classList.toggle('primary', on); b.style.textDecoration = on ? 'none' : 'line-through'; }

    // nagłówek
    const left = h('div', { style: { position: st.compact ? 'sticky' : 'relative', left: 0, zIndex: 6, width: LEFT + 'px', flex: 'none', background: '#fff', borderRight: '2px solid #888' } });
    const leftHead = h('div', { style: { position: 'sticky', top: 0, zIndex: 8, display: 'flex', height: HEAD + 'px', width: LEFT + 'px', background: '#eee', borderBottom: '1px solid #888', boxSizing: 'border-box' } });
    for (const c of cols) {
      const filtered = colFiltered(c.key);
      const hideable = st.hideSet.has(c.key);
      leftHead.append(h('div', { title: `Kolumna ${c.letter}${c.ro ? ' (liczona przez program)' : ''}. Kliknij: filtr i sortowanie`, onclick: () => openFilter(c),
        style: { width: colW(c) + 'px', flex: 'none', boxSizing: 'border-box', borderRight: '1px solid #999', padding: '3px', fontSize: FONT + 'px', fontWeight: 700, cursor: 'pointer', userSelect: 'none', overflow: 'hidden', display: 'flex', alignItems: 'flex-end',
          background: filtered ? '#cfe3ff' : hideable ? '#ff0000' : '#e4e4e4', color: hideable && !filtered ? '#fff' : '#000' } },
        h('span', { style: c.vertical ? { writingMode: 'vertical-rl', transform: 'rotate(180deg)', whiteSpace: 'nowrap', lineHeight: '1.15', margin: '0 auto' } : { lineHeight: '1.15', wordBreak: 'break-word', whiteSpace: c.w <= 40 ? 'nowrap' : 'normal' } }, c.title + (filtered ? ' ▼' : '') + (sortLabel(c.key) ? ' ' + sortLabel(c.key) : ''))));
    }
    leftHead.append(h('div', { style: { flex: 1 } }));
    left.append(leftHead);
    const leftRows = h('div', { style: { position: 'relative', height: n * ROW + 'px', width: LEFT + 'px' } });
    left.append(leftRows);

    const chartEl = h('div', { style: { position: 'relative', width: chartW + 'px', flex: 'none' } });
    const head = h('div', { style: { position: 'sticky', top: 0, zIndex: 5, height: HEAD + 'px', width: chartW + 'px', overflow: 'hidden' } });
    const rowsEl = h('div', { style: { position: 'relative', height: n * ROW + 'px', width: chartW + 'px', background: '#f2f2f2', ...(endMs != null ? { overflowX: 'clip' } : {}) } });   // przedział: paski ucięte na końcu
    // kolumny osi: dzień roboczy zielony, sobota niebieska, niedziela czerwona, święto bordowe (biała pogrubiona czcionka); tygodnie i miesiące zielone.
    // Rysowane tylko w widocznym (poziomo) fragmencie osi – paintAxis() przy przewijaniu; przy interwale 1–2 h to tysiące kolumn.
    const axisCells = []; let ax = 0;
    for (const c of cells) { const w = c.hours * HOUR; axisCells.push({ x: ax, w, c, isNow: now.getTime() >= c.start && now.getTime() < c.end, off: c.kind === 'sat' || c.kind === 'sun' || c.kind === 'holiday' }); ax += w; }
    const axisBg = h('div', { style: { position: 'absolute', left: 0, top: 0, width: chartW + 'px', height: n * ROW + 'px', pointerEvents: 'none' } });
    rowsEl.append(axisBg);
    const nowX = (now.getTime() - chart.axisStart.getTime()) / 3600000 * HOUR;
    if (nowX > 0) rowsEl.append(h('div', { style: { position: 'absolute', zIndex: 3, pointerEvents: 'none', left: nowX + 'px', top: 0, width: 0, height: n * ROW + 'px', borderLeft: '2px dashed #ff6600' } }));
    const dyn = h('div', { style: { position: 'absolute', left: 0, top: 0, width: chartW + 'px', height: n * ROW + 'px' } });   // paski i zależności tylko dla widocznych wierszy
    rowsEl.append(dyn);
    chartEl.append(head, rowsEl);
    st.geom.leftRows = leftRows; st.geom.dyn = dyn; st.geom.axis = { cells: axisCells, head, bg: axisBg, key: '' };

    const sy = body.scrollTop, sx = body.scrollLeft;
    clear(body);
    body.append(h('div', { style: { display: 'flex', width: (LEFT + chartW) + 'px', minHeight: '100%' } }, left, chartEl));
    body.scrollTop = sy; body.scrollLeft = sx;
    paintWindow();
    if (st.actual.on) loadActual();   // faktyczne godziny: doczytanie brakujących dni raportów
  }

  // oś czasu tylko w widocznym fragmencie (z zapasem): nagłówek dni i białe tło weekendów i świąt
  function paintAxis() {
    const g = st.geom; if (!g || !g.axis) return;
    const A = g.axis, n = st.chart ? st.chart.items.length : 0, vw = body.clientWidth || 1500;
    const x0 = Math.max(0, body.scrollLeft - g.LEFT - 1200), x1 = body.scrollLeft - g.LEFT + vw + 1200;
    const key = Math.floor(x0 / 600) + ':' + Math.floor(x1 / 600) + ':' + n;
    if (A.key === key) return;
    A.key = key; clear(A.head); clear(A.bg);
    const { HEAD, FONT, ROW } = g;
    for (const { x, w, c, isNow, off } of A.cells) {
      if (x + w < x0 || x > x1) continue;
      const bg = c.kind === 'holiday' ? HOLIDAY_BG : c.kind === 'sun' ? '#ff0000' : c.kind === 'sat' ? '#00b0f0' : '#00b050';
      const cellMs = (e) => { const b = e.currentTarget.getBoundingClientRect(); return c.start + Math.max(0, Math.min(1, (e.clientX - b.left) / Math.max(1, b.width))) * (c.end - c.start); };
      A.head.append(h('div', { title: (c.kind === 'holiday' ? 'Święto' + (c.holidayName ? ': ' + c.holidayName : '') + '\n' : '') + 'Prawy przycisk: informacje o dniu (obsada, pracownicy, zadania)',
        oncontextmenu: (e) => { e.preventDefault(); dayDialog(cellMs(e)); }, style: { position: 'absolute', left: x + 'px', top: 0, width: w + 'px', height: HEAD + 'px', background: bg, borderRight: '1px solid #999', borderBottom: '1px solid #999', boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' } },
        h('span', { style: { writingMode: 'vertical-rl', transform: 'rotate(180deg)', whiteSpace: 'nowrap', fontSize: FONT + 'px', fontWeight: isNow || c.kind === 'holiday' ? 700 : 400, color: c.kind === 'sat' ? '#000' : '#fff' } }, c.label)));
      if (off) A.bg.append(h('div', { style: { position: 'absolute', zIndex: 0, left: x + 'px', top: 0, width: w + 'px', height: n * ROW + 'px', background: '#ffffff' } }));   // weekend i święta: białe tło
      if (isNow) A.bg.append(h('div', { style: { position: 'absolute', zIndex: 2, left: x + 'px', top: 0, width: w + 'px', height: n * ROW + 'px', background: 'rgba(0,176,80,.18)' } }));
    }
  }
  // ---------- faktyczne godziny z raportów ----------
  // Karty pracy (rap_days), obstawa (rap_obst), K_Wew pracowników (kp) i nazwy maszyn (kier_cfg) – czytane po włączeniu opcji, tylko brakujące dni.
  async function loadActual(force = false) {
    const A = st.actual;
    if (A.loading || !st.data) return;
    const nowMs = H.localNow().getTime();
    let first = null;
    for (const t of st.data.result.values()) if (t && t.start != null && t.start < nowMs && (first == null || t.start < first)) first = t.start;
    const isos = daysToLoad(first, nowMs), need = isos.filter((d) => force || !A.days.has(d));
    if (!need.length && A.komisMap) { for (const f of A.waiters.splice(0)) f(); return; }
    A.loading = true; actBox.style.opacity = '.55';
    try {
      const store = await import('../raportyStore.js');
      if (!A.komisMap || force) A.komisMap = await store.loadKomisMap().catch(() => ({}));
      if (!A.mpk || force) { try { const ks = await import('../kierownikStore.js'); A.mpk = { ...MPK_DEFAULT, ...ks.cfgFromDoc(await ks.loadCfg()).mpk }; } catch { A.mpk = { ...MPK_DEFAULT }; } }
      for (let i = 0; i < need.length; i += 14) {
        const part = need.slice(i, i + 14), got = await store.loadDays(part);
        for (const d of part) { A.days.add(d); if (got[d]) A.cards[d] = got[d]; else delete A.cards[d]; }
      }
      const mondays = [...new Set(need.map((d) => R_weekStart(d)))];
      await Promise.all(mondays.map(async (m) => { A.obst[m] = await store.loadObst(m); }));
      A.memo = null;
    } catch (e) {
      toast('Faktyczne godziny: nie udało się wczytać raportów' + (/permission/i.test(String(e && (e.code || e.message))) ? ' – brak dostępu do kart pracy (uprawnienia modułu Raporty w Mistrzu)' : ' – ' + (e && e.message ? e.message : e)), 'error');
    } finally { A.loading = false; actBox.style.opacity = '1'; }
    if (st.actual.on) paintWindow();
    for (const f of A.waiters.splice(0)) f();
  }
  async function loadHistArchive(turnOn = true) {   // [turnOn] – z paska narzędzi włącza też opcję paska; z okna operacji – nie
    const A = st.actual;
    if (A.histLoading) return;
    if (turnOn && !A.on) setActual(true);
    A.histLoading = true; archBtn.disabled = true; const label = archBtn.textContent;
    try {
      // archiwum tylko z pamięci podręcznej komputera; z bazy – na żądanie użytkownika GOD/MASTER modułu Kierownik (pytanie), bez samodzielnej aktualizacji
      const ks = await import('../kierownikStore.js');
      const cfg = await ks.loadCfg().catch(() => ({}));
      const canDl = canDownloadHistory(moduleLevelOf(appCtx && appCtx.user, 'kierownik'));
      let res = await ks.cachedHistory(), fresh = false;
      const s0 = histCacheState(res, cfg.rev);
      if (!res) {
        if (!canDl) { toast('Archiwum operacji: brak danych w pamięci podręcznej. Pobrać je może użytkownik GOD albo MASTER (moduł Kierownik).', 'error'); return; }
        if (!(await confirmBox('Archiwum operacji', 'Na tym komputerze nie ma kopii archiwum Kierownika. Pobrać ją teraz z bazy (cała historia – dużo danych)?', 'Pobierz'))) return;
        res = await ks.downloadHistory(cfg.rev, (d, t, text) => { archBtn.textContent = '📦 ' + (text || `${d}/${t}`); }); fresh = true;
      } else if (s0.stale || s0.newer) {
        toast('Archiwum operacji: ' + histCacheText(s0) + (canDl ? ' – pobierz w module Kierownik (⬇ Pobierz dane z bazy).' : ' – poproś użytkownika GOD/MASTER o pobranie.'));
      }
      A.hist = res.rows || []; A.memo = null; A.histState = fresh ? histCacheState(res, cfg.rev) : s0;
      if (!A.mpk) A.mpk = { ...MPK_DEFAULT, ...ks.cfgFromDoc(cfg).mpk };   // nazwy maszyn (gdy raporty jeszcze nie czytane)
      const sp = historySpan(A.hist);
      if (fresh || !(s0.stale || s0.newer)) toast(`Archiwum operacji: ${A.hist.length} linii` + (sp ? ` (${sp.first} – ${sp.last})` : '') + (fresh ? `, ${res.docs} dok. pobranych z bazy` : ', z pamięci podręcznej – ' + histCacheText(s0)));
      paintWindow();
    } catch (e) {
      toast('Archiwum operacji: nie udało się wczytać' + (/permission/i.test(String(e && (e.code || e.message))) ? ' – brak dostępu (moduł Kierownik)' : ' – ' + (e && e.message ? e.message : e)), 'error');
    } finally { A.histLoading = false; archBtn.disabled = false; archBtn.textContent = label; for (const f of A.waiters.splice(0)) f(); }
  }
  /** Plan wg Grafiku (Map id → kawałki) w dobach spoza [reported]; operatorzy z Grafiku po kolei na miejsca pracy (jak w oknie dnia). */
  function grafikPlan(reported) {
    const stations = stationList(st.m && st.m.cfg), slotMemo = new Map(), opMemo = new Map();
    const nameOf = (iso, slot) => {
      if (!st.gr) return '';
      if (!opMemo.has(iso)) {
        const order = Object.entries((st.days || {})[iso] || {}).map(([sl, code]) => ({ slot: sl, code }));
        const people = firebaseDayPeople(st.gr.people, st.gr.codes, iso, stations, F.cellStyle, F.placeStation);
        opMemo.set(iso, matchOperators(people, order).bySlot);
      }
      const v = opMemo.get(iso).get(slot); return v && v.person ? v.person.name : '';
    };
    const windowsOf = (station, iso) => {
      if (!slotMemo.has(iso)) slotMemo.set(iso, new Map(daySlots(st.days || {}, iso, stations).map((x) => [x.station, x.slots])));
      return stationDayWindows(slotMemo.get(iso).get(station) || [], iso, shiftWindows, nameOf);
    };
    return grafikPieces(st.data.rows, st.data.result, windowsOf, reported);
  }
  const mergeSegsView = (ps) => { const out = []; for (const p of [...ps].sort((a, b) => a.from - b.from)) { const l = out[out.length - 1]; if (l && p.from <= l[1]) l[1] = Math.max(l[1], p.to); else out.push([p.from, p.to]); } return out; };
  // przyciski danych rzeczywistych (raporty, archiwum, wg grafiku) – okno operacji i zestawienie; [fill] – odświeżenie okna po wczytaniu
  function actualButtons(fill) {
    const A = st.actual;
    return h('span', { style: { display: 'inline-flex', gap: '4px', marginLeft: '8px', alignItems: 'center' } },
        h('button', { class: 'btn small', disabled: A.loading, title: 'Karty pracy z Raportów (najwyżej 92 dni wstecz)', onclick: () => { A.waiters.push(fill); loadActual(!!A.days.size); fill(); } }, A.days.size ? '⟳ Raporty' : '⏱ Wczytaj z raportów'),
        h('button', { class: 'btn small', disabled: A.histLoading, title: archBtn.title, onclick: () => { A.waiters.push(fill); loadHistArchive(false); fill(); } }, A.hist ? '📦 archiwum ✓' : '📦 archiwum'),
        h('label', { title: 'Dni bez wpisów w raportach i archiwum: okna zmian operatorów stanowiska z Grafiku (co będzie robione). To samo co „wg grafiku” na pasku narzędzi', style: { display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '12px' } },
          h('input', { type: 'checkbox', checked: A.graf, onchange: (e) => { A.graf = e.target.checked; lsSet(LS.actualGraf, A.graf); grafChk.checked = A.graf; A.memo = null; paintWindow(); fill(); } }), 'wg grafiku'));
  }
  // Zestawienie (tabele z filtrem i sortowaniem): wszystkie operacje albo gałąź [rootId]; czas zrealizowany przez pracowników z kart pracy
  function openSummary(rootId = null, komis = null) {   // [komis] – tylko ten komis (okno podsumowania komisu)
    if (!st.data) return;
    const r = rootId ? st.data.rows.find((x) => x.id === rootId) : null;
    openHarmSummary({
      getRows: () => (st.data ? st.data.rows : []), getResult: () => (st.data ? st.data.result : new Map()), getActual: () => actualData(),
      getKomisInfo: () => (st.data && st.data.komisRows) || null,
      actualControls: (fill) => actualButtons(fill), rootId, komis,
      title: r ? `Zestawienie operacji ${r.lp || r.id}${r.element ? ' – ' + r.element : ''}` : komis != null ? `Zestawienie komisu ${komis}` : 'Zestawienie komisów i operacji (IV, III, II, I)',
      onOpen: (id) => {
        if (!st.data) return;
        if (String(id).startsWith('komis:')) { const k = st.data.komisRows && st.data.komisRows.get(String(id).slice(6)); if (k) komisDetail(k); return; }
        const x = st.data.rows.find((y) => y.id === id); if (x) detail(x);
      },
    });
  }
  // okno „Operacja”: godziny rzeczywiste wg raportów (operacja i jej potomkowie) – stanowiska, pracownicy, dni i wszystkie wpisy kart
  function actualBox(r) {
    const wrap = h('div', { style: { marginTop: '8px', padding: '4px 8px', background: '#f7fbf4', border: '1px solid #cfe5c2' } });
    const fill = () => {
      clear(wrap);
      const A = st.actual, act = actualData();
      wrap.append(h('b', {}, A.graf ? 'Godziny rzeczywiste wg raportów i plan wg Grafiku' : 'Godziny rzeczywiste wg raportów'));
      const btns = actualButtons(fill);
      wrap.append(btns);
      if (A.loading || A.histLoading) { wrap.append(h('div', { class: 'muted' }, 'Wczytuję…')); return; }
      if (!act) { wrap.append(h('div', { class: 'muted', style: { fontSize: '12px' } }, 'Dane z kart pracy nie są wczytane (albo zaznacz „wg grafiku”).')); return; }
      // operacja i potomkowie (liście)
      const kids = new Map(); for (const x of st.data.rows) if (x.parent) { if (!kids.has(x.parent)) kids.set(x.parent, []); kids.get(x.parent).push(x.id); }
      const ids = [], stack = [r.id]; while (stack.length) { const id = stack.pop(); ids.push(id); stack.push(...(kids.get(id) || [])); }
      const pieces = []; for (const id of ids) for (const p of act.pieces.get(id) || []) pieces.push({ ...p, lp: id });
      const S = actualSummary(pieces, (p) => p.lp);
      const n2 = (x) => String(Math.round(x * 100) / 100).replace('.', ','), hm = (ms) => fmtDt(ms).slice(11), dd = (ms) => fmtDt(ms).slice(0, 10);
      const plan = Number(String(r.godziny ?? '').replace(',', '.')) || 0;
      const src = [A.days.size ? `Raporty ${dd(Date.parse([...A.days].sort()[0] + 'T00:00:00Z'))} – ${dd(Date.parse([...A.days].sort().pop() + 'T00:00:00Z'))}` : '', A.hist ? 'archiwum Kierownika' : ''].filter(Boolean).join(' + ');
      wrap.append(h('div', { class: 'muted', style: { fontSize: '11px' } }, `Źródło: ${src}. Wpis karty leży od początku zmiany (I 6:00, II 14:00, III 22:00), operacje pracownika kolejno; komis z karty = komis operacji, maszyna (K_Wew albo ##) = stanowisko.` + (A.graf ? ' Dni bez wpisów w raportach i archiwum – plan wg Grafiku: okna zmian miejsc pracy stanowiska, operatorzy z Grafiku (wiersze kursywą).' : '') + (ids.length > 1 ? ' Razem z suboperacjami.' : '')));
      if (!S.entries.length) { wrap.append(h('div', { style: { marginTop: '4px' } }, A.graf ? 'Brak wpisów w kartach pracy i brak obsady stanowiska w Grafiku w terminie operacji.' : 'Brak wpisów w kartach pracy dla tej operacji.')); return; }
      wrap.append(h('div', { style: { margin: '4px 0', fontWeight: 600 } },
        (S.plan ? `Wykonane ${n2(S.total - S.plan)} h + plan wg Grafiku ${n2(S.plan)} h = ${n2(S.total)} h` : `Razem ${n2(S.total)} h`) + (plan ? ` z planowanych ${n2(plan)} h (${Math.round(S.total / plan * 100)}%)` : '') + ` · ${S.plan ? 'osób' : 'pracowników'} ${S.workers} · dni ${S.days} · od ${fmtDt(S.first)} do ${fmtDt(S.last)}`));
      const hp = (g) => (g.plan ? `${n2(g.h - g.plan)} + ${n2(g.plan)} plan` : n2(g.h));   // godziny: wykonane + plan wg Grafiku
      const look = new Map(stationList(st.m && st.m.cfg).map((x) => [x.name, x]));
      const stCell = (name) => { const x = look.get(name); return h('td', { style: x ? { background: parseSheetColor(x.bg, '#ccc'), color: parseSheetColor(x.color, '#000'), fontWeight: 700, fontStyle: 'italic' } : {} }, name || '?'); };
      const TS = { borderCollapse: 'collapse', fontSize: '12px', margin: '3px 0', width: '100%' };
      const table = (head, rows) => h('table', { class: 'kr-tbl', style: TS }, h('thead', {}, h('tr', {}, ...head.map((x) => h('th', { style: { textAlign: 'left', borderBottom: '1px solid #999', padding: '1px 4px' } }, x)))), h('tbody', {}, ...rows));
      const td = (v, right, wrapText) => h('td', { style: { padding: '1px 4px', borderBottom: '1px solid #eee', whiteSpace: wrapText ? 'normal' : 'nowrap', ...(right ? { textAlign: 'right' } : {}) } }, v);
      wrap.append(h('div', { style: { fontWeight: 700, marginTop: '4px' } }, 'Na stanowiskach'), table(['Stanowisko', 'Godziny', 'Operacje', 'Pracownicy', 'Dni', 'Pierwsza praca', 'Ostatnia praca'],
        S.byStation.map((g) => h('tr', {}, stCell(g.station), td(hp(g), true), td(g.ops.join(', '), false, true), td(g.workers.join(', '), false, true), td(g.days, true), td(fmtDt(g.first)), td(fmtDt(g.last))))));
      wrap.append(h('div', { style: { fontWeight: 700, marginTop: '4px' } }, 'Pracownicy'), table(['Pracownik', 'Godziny', 'Stanowiska', 'Dni', 'Zmiany'],
        S.byWorker.map((g) => h('tr', {}, td(g.name, false, true), td(hp(g), true), td(g.stations.join(', '), false, true), td(g.days, true), td(g.shifts.join(', '))))));
      wrap.append(h('div', { style: { fontWeight: 700, marginTop: '4px' } }, 'Dni'), h('div', { style: { maxHeight: '160px', overflow: 'auto' } }, table(['Dzień', 'Godziny', 'Pracownicy'],
        S.byDay.map((g) => h('tr', { style: g.plan === g.h ? { fontStyle: 'italic', color: '#555' } : {} }, td(g.iso.split('-').reverse().join('.')), td(hp(g), true), td(g.workers.join(', '), false, true))))));
      const tsv = [['Data', 'Zmiana', 'Od', 'Do', 'Pracownik', 'Stanowisko', 'K_Wew', 'Operacja', 'Opis z karty', 'Godziny', 'Godziny wpisu', 'Źródło'].join('\t'),
        ...S.entries.map((e) => [dd(e.from), e.shift, fmtDt(e.from), fmtDt(e.to), e.name, e.station, e.kwew, e.lp, e.t, n2(e.h), n2(e.full), e.src === 'arch' ? 'archiwum' : e.src === 'graf' ? 'Grafik (plan)' : 'Raporty'].join('\t'))].join('\n');
      wrap.append(h('div', { style: { fontWeight: 700, marginTop: '4px' } }, (S.plan ? `Wpisy kart pracy i plan wg Grafiku (${S.entries.length}) ` : `Wpisy kart pracy (${S.entries.length}) `),
        h('button', { class: 'btn small', title: 'Kopiuj wszystkie wpisy jako tabelę (wklejenie do Excela)', onclick: async () => { try { await navigator.clipboard.writeText(tsv); toast('Skopiowano wpisy (' + S.entries.length + ').'); } catch { toast('Nie udało się skopiować.', 'error'); } } }, '📋 Kopiuj')),
        h('div', { style: { maxHeight: '260px', overflow: 'auto' } }, table(['Data', 'Zm.', 'Od – do', 'Pracownik', 'Stanowisko', A.graf ? 'K_Wew / miejsce' : 'K_Wew', 'Operacja', 'Opis z karty', 'h', 'Źródło'],
          S.entries.map((e) => h('tr', { style: e.src === 'graf' ? { fontStyle: 'italic', color: '#555' } : {} }, td(dd(e.from)), td(e.shift), td(`${hm(e.from)} – ${dd(e.to) !== dd(e.from) ? dd(e.to) + ' ' : ''}${hm(e.to)}`), td(e.name), stCell(e.station), td(e.kwew), td(e.lp), td(e.t, false, true),
            h('td', { title: Math.abs(e.h - e.full) > 1e-6 ? `Wpis ${n2(e.full)} h – do tej operacji ${n2(e.h)} h (reszta poza jej planem albo w innej operacji)` : '', style: { padding: '1px 4px', borderBottom: '1px solid #eee', textAlign: 'right', whiteSpace: 'nowrap' } }, Math.abs(e.h - e.full) > 1e-6 ? `${n2(e.h)} z ${n2(e.full)}` : n2(e.h)),
            td(e.src === 'arch' ? 'archiwum' : e.src === 'graf' ? 'Grafik (plan)' : 'Raporty'))))));
    };
    fill();
    return wrap;
  }
  const R_weekStart = (iso) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
  /** { segs: Map(id → [[from, to]]), from, horizon } dla bieżących danych (pamięć do zmiany danych harmonogramu albo raportów) albo null. */
  const actualMap = () => (st.actual.on ? actualData() : null);
  /** Jak actualMap, niezależnie od opcji paska (okno operacji); pieces – kawałki wpisów przypisane operacjom. */
  function actualData() {
    const A = st.actual;
    if (!st.data || (!A.days.size && !A.hist && !A.graf)) return null;
    if (A.memo && A.memo.data === st.data && A.memo.graf === A.graf && A.memo.days === st.days) return A.memo;
    const stations = stationList(st.m && st.m.cfg), byName = new Map(Object.values(A.komisMap || {}).filter((p) => p && p.name).map((p) => [String(p.name).trim().toLowerCase(), p.komis || '']));
    const smemo = new Map(), stationOf = (k) => { if (!smemo.has(k)) { const s = stationFor((A.mpk || {})[k] || k, stations) || stationFor(k, stations); smemo.set(k, s ? s.name : ''); } return smemo.get(k); };
    const iv = reportIntervals(A.cards, A.obst, { komisOf: (n) => byName.get(String(n).trim().toLowerCase()) || '', stationOf });
    const days = [...A.days].sort(), nowMs = H.localNow().getTime();
    let from = days.length ? Date.parse(days[0] + 'T00:00:00Z') : Infinity, horizon = reportHorizon(A.cards, nowMs);
    const sp = A.hist && historySpan(A.hist);
    if (sp) {   // archiwum: dni bez karty w Raportach; okno danych rozszerzone o zakres archiwum
      iv.push(...historyIntervals(A.hist, { stationOf, skipDays: new Set(Object.keys(A.cards)) }));
      from = Math.min(from, Date.parse(sp.first + 'T00:00:00Z'));
      horizon = Math.max(horizon == null ? -Infinity : horizon, Math.min(nowMs, dayEndMs(sp.last)));
    }
    const pieces = assignIntervals(st.data.rows, st.data.result, iv), gpieces = A.graf ? grafikPlan(new Set([...Object.keys(A.cards), ...(A.hist ? A.hist.map((x) => x.date) : [])])) : new Map();
    for (const [id, ps] of gpieces) pieces.set(id, [...(pieces.get(id) || []), ...ps].sort((p, q) => p.from - q.from));
    A.memo = { data: st.data, graf: A.graf, days: st.days, pieces, segs: new Map([...pieces].map(([id, ps]) => [id, mergeSegsView(ps.filter((p) => p.iv.src !== 'graf'))])), gsegs: new Map([...gpieces].map(([id, ps]) => [id, mergeSegsView(ps)])), from: Number.isFinite(from) ? from : nowMs, horizon: Number.isFinite(horizon) ? horizon : null };
    return A.memo;
  }
  // pasek operacji pocięty wg raportów: w oknie danych z raportów kolor tylko w odcinkach pracy (także poza planem), przed i po oknie – jak w planie
  function paintActual(box, r, left, bg, workBg, act, hoursAt, HOUR, stripe) {   // [stripe] – kolor stanowiska (10 px z lewej, jak na zwykłym pasku)
    const t = st.data.result.get(r.id), segs = act.segs.get(r.id) || [], gsegs = (act.gsegs && act.gsegs.get(r.id)) || [];
    if (!t || t.start == null || t.end == null) return '';
    // z planem wg Grafiku cały pasek jest pocięty (dni z raportami – praca, pozostałe – okna zmian z Grafiku); bez niego tylko okno danych raportów
    const a = act.graf ? t.start : Math.max(t.start, act.from), z = act.graf ? t.end : act.horizon == null ? a : Math.min(t.end, act.horizon);
    if (z <= a && !segs.length) return '';
    const px = (ms) => Math.max(0, hoursAt(ms)) * HOUR - left - 1;
    const piece = (p, q, extra = {}, color = bg) => { if (q > p) box.append(h('div', { style: { position: 'absolute', left: px(p) + 'px', top: 0, bottom: 0, width: Math.max(1, px(q) - px(p)) + 'px', background: color, pointerEvents: 'none', ...extra } })); };
    if (z > a) {
      box.style.background = 'transparent';
      piece(t.start, a); piece(z, t.end);   // poza oknem raportów – jak w planie
    }
    for (const [p, q] of gsegs) piece(p, q, {}, workBg);   // plan wg Grafiku – pełny kolor jak praca
    for (const [p, q] of segs) piece(p, q, p < t.start || q > t.end ? { top: '-1px', bottom: '-1px', outline: '1px solid #000' } : {}, workBg);   // praca poza planem: z ramką
    if (stripe && z > a) box.append(h('div', { style: { position: 'absolute', left: Math.max(-1, px(t.start)) + 'px', top: 0, bottom: 0, width: '10px', background: `${STATION_X} center / 100% 100% no-repeat, ${stripe}`, pointerEvents: 'none' } }));   // kolor stanowiska na początku paska (z X) – zawsze
    return `\nWg raportów: ${Math.round(segHours(segs) * 100) / 100} h pracy` + (segs.length ? ` (${segs.length} odc.)` : ' – brak wpisów w kartach pracy') +
      (act.graf ? `\nPlan wg Grafiku (dni bez raportów): ${Math.round(segHours(gsegs) * 100) / 100} h` : '');
  }

  // ---------- cień pierwotnego harmonogramu ----------
  // Niezapisane zmiany (szkic) i symulacja: pod paskami szary, przerywany „cień” terminów z bazy (sprzed zmian) – tylko tam, gdzie termin się zmienił.
  // Po zapisie (albo odrzuceniu / końcu symulacji) baza = bieżący stan, więc cień znika.
  let shadowMemo = null;
  function shadowData() {
    const base = st.live && st.live.opsByLp;
    if (!base || !st.data || !st.m || st.m.opsByLp === base || !(st.sim || (draftActive() && draftCount() > 0))) return null;
    if (!shadowMemo || shadowMemo.ops !== base || shadowMemo.days !== st.days || shadowMemo.cfg !== st.m.cfg) {
      let result = null;
      try { result = buildHarmData(base, st.days || {}, st.m.cfg, H.localNow().getTime()).result; } catch { result = null; }
      shadowMemo = { ops: base, days: st.days, cfg: st.m.cfg, result };
    }
    return shadowMemo.result ? { base: shadowMemo.result, cur: st.data.result } : null;
  }
  function shadowOf(sh, id) {
    const b = sh.base.get(id); if (!b || b.start == null || b.end == null) return null;
    const c = sh.cur.get(id);
    return c && c.start === b.start && c.end === b.end ? null : b;
  }
  function paintWindow() {
    const g = st.geom; if (!g || !g.leftRows || st.editing) return;
    paintAxis();
    const { ROW, FONT, HEAD, HOUR, cols, colW, LEFT } = g, chart = st.chart, n = chart.items.length;
    const top = Math.max(0, body.scrollTop - HEAD - ROW * 3), vh = body.clientHeight || 700;
    const from = Math.max(0, Math.floor(top / ROW)), to = Math.min(n, Math.ceil((top + vh + 6 * ROW) / ROW));
    clear(g.leftRows); clear(g.dyn); g.rowEls = new Map();
    const act = actualMap();   // faktyczne godziny z raportów (opcja) albo null
    const findQ = st.find.q.trim().toLowerCase();   // Ctrl+F: podświetlenie pasujących komórek
    // pasek podsumowania komisu: tylko informacja – bez edycji i usuwania; strzałka zwija operacje komisu, prawy przycisk pokazuje podsumowanie
    const paintKomis = (i, r) => {
      const kc = komisColor(r.komis);
      const bgRow = kc ? parseSheetColor(kc.bg, '#fff2cc') : '#fff2cc';
      const dictE = komisEntry(r.komisName);   // wpis słownika zleceń (Kierownik)
      const line = h('div', { title: 'Podsumowanie komisu – nie wpływa na harmonogram. Prawy przycisk: szczegóły',
        style: { position: 'absolute', top: i * ROW + 'px', left: 0, display: 'flex', height: ROW + 'px', width: LEFT + 'px', background: bgRow, color: kc ? parseSheetColor(kc.color, '#000000') : '#000', fontWeight: 700, borderTop: '2px solid #000', borderBottom: '1px solid #8c8c8c', boxSizing: 'border-box' } });
      for (const col of cols) {
        let text = col.key === 'lp' ? (st.collapsed.has(r.id) ? '▸' : '▾') : col.key === 'station' ? '' : val(r, col);   // kolumna lp. pusta (tylko strzałka zwijania), komis w kolumnie Komis
        const late = col.key === 'koniec' && r.late;
        const fromDict = col.key === 'client' && !text && dictE && dictE.client;   // klient ze słownika zleceń, gdy brak w harmonogramie
        if (fromDict) text = dictE.client;
        const cell = h('div', { title: late ? 'Koniec ostatniej operacji jest po najbliższej wysyłce komisu' : col.key === 'lp' ? 'Kliknij strzałkę, aby zwinąć lub rozwinąć operacje komisu' : dictE ? 'Słownik zleceń: ' + komisDescribe(dictE) : '',
          style: { ...(fromDict ? { color: '#777', fontStyle: 'italic', fontWeight: 400 } : {}), width: colW(col) + 'px', flex: 'none', height: ROW - 2 + 'px', lineHeight: ROW - 3 + 'px', padding: '0 3px', boxSizing: 'border-box', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', fontSize: FONT + 'px', borderRight: '1px solid #8c8c8c', cursor: col.key === 'lp' ? 'pointer' : 'default', ...(late ? { background: '#ff0000', color: '#fff' } : {}) } }, text);
        if (col.key === 'lp') cell.addEventListener('click', () => toggleCollapse(r.id));
        else cell.addEventListener('click', () => setCursor(r.id, col.key, { scroll: false }));
        cell.dataset.cid = r.id; cell.dataset.ckey = col.key;
        if (st.cursor && st.cursor.id === r.id && st.cursor.key === col.key) Object.assign(cell.style, { outline: '2px solid #1a73e8', outlineOffset: '-2px' });
        line.append(cell);
      }
      line.addEventListener('mousedown', () => selectRow(r.id));
      line.addEventListener('contextmenu', (e) => { e.preventDefault(); selectRow(r.id); detail(r); });
      g.leftRows.append(line);
      const chartRow = h('div', { onclick: () => { selectRow(r.id); if (st.nudge) nudgeOff(); }, oncontextmenu: (e) => { e.preventDefault(); selectRow(r.id); detail(r); }, style: { position: 'absolute', left: 0, top: i * ROW + 'px', width: g.chartW + 'px', height: ROW + 'px', cursor: 'pointer', boxSizing: 'border-box', borderTop: '2px solid rgba(0,0,0,.35)' } });
      g.dyn.append(chartRow); g.rowEls.set(r.id, { line, chart: chartRow, komis: r.komis });
      const x0 = chart.axisStart.getTime(), at = (ms) => Math.max(0, (ms - x0) / 3600000) * HOUR;
      if (r.segs.length && r.ms.koniec > x0) {
        const L = at(r.ms.start), W = Math.max(2, at(r.ms.koniec) - L);
        const tip = `Komis ${r.komisName}` + (dictE ? `\n${komisDescribe(dictE)}` : '') + `\n${r.start} → ${r.koniec}\nGodziny: ${r.hoursShown || '—'}, zakończone ${r.zakCount}/${r.leafCount}` + (r.wysylka ? `\nWysyłka: ${r.wysylka}` : '');
        const box = h('div', { title: tip, onclick: () => selectRow(r.id), oncontextmenu: (e) => { e.preventDefault(); selectRow(r.id); detail(r); }, style: { cursor: 'pointer', position: 'absolute', zIndex: 1, left: L + 'px', top: i * ROW + 2 + 'px', width: W + 'px', height: ROW - 4 + 'px', border: '2px solid #000', boxSizing: 'border-box', background: '#fff', fontSize: FONT + 'px', fontWeight: 700, whiteSpace: 'nowrap', color: '#000' } });
        for (const [s0, e0, color] of r.segs) { if (e0 <= x0) continue; const l = at(s0) - L, w = Math.max(1, at(e0) - at(s0)); box.append(h('div', { style: { position: 'absolute', left: l - 2 + 'px', top: 0, bottom: 0, width: w + 'px', background: color, borderRight: '1px solid #fff', boxSizing: 'border-box', pointerEvents: 'none' } })); }
        box.append(h('span', { style: { position: 'absolute', left: '3px', top: Math.max(0, (ROW - 6 - FONT * 1.25) / 2) + 'px', lineHeight: '1.25', background: 'rgba(255,255,255,.75)', padding: '0 2px' } }, [r.komisName, r.hoursShown, r.status].filter(Boolean).join(' · ')));
        g.dyn.append(box);
      }
      if (r.ms.wysylka != null && r.ms.wysylka > x0) g.dyn.append(h('div', { title: 'Wysyłka komisu: ' + r.wysylka, style: { position: 'absolute', zIndex: 2, left: at(r.ms.wysylka) - 1 + 'px', top: i * ROW + 'px', width: '3px', height: ROW + 'px', background: '#c00000' } }));
    };
    const lineW = Math.min(ROW, deliveryLineW());   // grubość linii wysyłki / dostawy (Ustawienia, 1–10 px)
    const shadow = shadowData();
    for (let i = from; i < to; i++) {
      const it = chart.items[i], r = it.row;
      if (r.komisRow) { paintKomis(i, r); continue; }
      const done = String(r.status).trim().toLowerCase() === 'zak.';
      const kc = komisColor(r.komis);
      const line = h('div', { style: { position: 'absolute', top: i * ROW + 'px', left: 0, display: 'flex', height: ROW + 'px', width: LEFT + 'px', background: kc ? parseSheetColor(kc.bg, '#ffffff') : done ? '#e6f2e0' : i % 2 ? '#fafafa' : '#fff', color: kc ? parseSheetColor(kc.color, '#000000') : '#000', fontWeight: kc && kc.bold ? 700 : 400, fontStyle: (kc && kc.italic) || (r.sub && !kc) ? 'italic' : 'normal', textDecoration: kc && kc.underline ? 'underline' : 'none', borderBottom: '1px solid #8c8c8c', boxSizing: 'border-box' } });
      const dictE = komisEntry(komisOfId(r.id) || r.komis);   // wpis słownika zleceń (Kierownik)
      for (const col of cols) {
        let text = val(r, col);
        const fromDict = col.key === 'client' && !text && dictE && dictE.client;   // klient ze słownika zleceń, gdy brak w harmonogramie
        if (fromDict) text = dictE.client;
        if (col.key === 'startManual' && r.startToday && text) text = 'ƒ ' + text;   // formuła =dziś()
        if (col.key === 'lp') text = '\u00a0\u00a0\u00a0\u00a0'.repeat(r.depth || 0) + (r.subCount ? (st.collapsed.has(r.id) ? '▸ ' : '▾ ') : r.sub ? '↳ ' : '\u00a0\u00a0\u00a0') + text;   // wcięcie wg poziomu: operacja › suboperacja › subsuboperacja
        const predMissing = col.pred !== undefined && text && !(st.m && st.m.opsByLp[text]);
        const iss = st.issueMap.get(r.id), issLevel = iss && (iss.cols.get(col.key) || (col.key === 'lp' ? iss.level : null));
        const inhFrom = text && ((col.key === 'wysylka' && r.wysylkaFrom) || (col.key === 'dostawa' && r.dostawaFrom));   // data dziedziczona po przodku
        const cell = h('div', { title: issLevel ? iss.texts.join('\n') : predMissing ? 'Brak operacji o tym numerze' : col.key === 'start' && !text && r.state === 'no-start' ? 'Brak startu: ustaw start ręcznie albo uzupełnij poprzedników' : col.key === 'key' ? text : col.key === 'startManual' && r.startToday ? '=dziś() – start przelicza się na dzisiejszą datę' : inhFrom ? `Dziedziczone z ${inhFrom}. Wpisz datę, aby zmienić ją dla tej operacji i jej potomków` : fromDict ? `Klient ze słownika zleceń: ${komisDescribe(dictE)}. Wpisz klienta, aby go nadpisać` : dictE && (col.key === 'lp' || col.virtual || col.key === 'client') ? 'Słownik zleceń: ' + komisDescribe(dictE) : '',
          style: { width: colW(col) + 'px', flex: 'none', height: ROW + 'px', lineHeight: ROW - 2 + 'px', padding: '0 3px', boxSizing: 'border-box', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', fontSize: FONT + 'px', borderRight: '1px solid #8c8c8c',
            background: col.ro ? 'rgba(0,0,0,.04)' : predMissing ? '#ffd6d6' : 'transparent', cursor: 'cell',
            ...(inhFrom || fromDict ? { color: '#777', fontStyle: 'italic' } : {}),
            ...(col.key === 'station' && text ? { background: parseSheetColor(r.stanowiskoBg, '#cccccc'), color: parseSheetColor(r.stanowiskoColor, '#000000'), fontStyle: 'italic', fontWeight: 700 } : {}),
            ...(issLevel && col.key !== 'lp' ? { background: issLevel === 'error' ? '#ff9b9b' : '#ffe699' } : {}),
            ...(issLevel && col.key === 'lp' ? { boxShadow: `inset 4px 0 0 ${issLevel === 'error' ? '#c00000' : '#e0a800'}` } : {}),
            ...(findQ && String(text).toLowerCase().includes(findQ) ? { background: st.find.hits[st.find.cur] && st.find.hits[st.find.cur].id === r.id ? '#ff9800' : '#fff176' } : {}),
            ...(st.cursor && st.cursor.id === r.id && st.cursor.key === col.key ? { outline: '2px solid #1a73e8', outlineOffset: '-2px' } : {}) } }, text);
        cell.dataset.cid = r.id; cell.dataset.ckey = col.key;
        if (col.pred !== undefined && st.drag && st.drag.moved && st.drag.plan && st.drag.plan.ok && st.drag.plan.changed.includes(r.id)) Object.assign(cell.style, { background: '#cfe3ff', fontWeight: 700 });   // zależność przepięta przy przesuwaniu
        if (col.key === 'lp' && st.path && st.path.ops.has(r.id)) Object.assign(cell.style, { background: '#ffc7c7', fontWeight: 700 });
        if (col.key === 'lp' && r.subCount && !issLevel) cell.title = 'Kliknij strzałkę, aby zwinąć lub rozwinąć suboperacje';
        // jak w Excelu: klik zaznacza komórkę, dwuklik edytuje (daty – kalendarz, Z1–Z4 – lista podpowiedzi pod komórką), pisanie zaczyna edycję
        cell.addEventListener('click', (ev) => {
          if (col.key === 'lp' && r.subCount && ev.offsetX < (20 + 26 * (r.depth || 0)) * st.scale) { toggleCollapse(r.id); return; }
          setCursor(r.id, col.key, { scroll: false });
        });
        if (!col.ro) cell.addEventListener('dblclick', (ev) => {
          if (col.key === 'lp' && r.subCount && ev.offsetX < (20 + 26 * (r.depth || 0)) * st.scale) return;
          st.cursor = { id: r.id, key: col.key };
          if (col.date) openPicker(); else beginEdit();   // Z1–Z4: edycja w komórce z listą podpowiedzi (okno wyboru – Alt+↓)
        });
        line.append(cell);
      }
      line.append(h('div', { style: { flex: 1, textAlign: 'center' } }, acc().del ? h('button', { class: 'btn small', style: { padding: '0 4px', lineHeight: ROW - 6 + 'px' }, title: 'Usuń operację', onclick: () => removeOp(st.m.opsByLp, r.id) }, '✕') : null));
      line.addEventListener('mousedown', () => selectRow(r.id));
      line.addEventListener('contextmenu', (e) => { e.preventDefault(); selectRow(r.id); detail(r); });   // właściwości operacji: prawy przycisk myszy
      g.leftRows.append(line);
      const chartRow = h('div', { onclick: () => { selectRow(r.id); if (st.nudge) nudgeOff(); }, ondblclick: () => editTree(r.id), oncontextmenu: (e) => { e.preventDefault(); selectRow(r.id); detail(r); }, style: { position: 'absolute', left: 0, top: i * ROW + 'px', width: g.chartW + 'px', height: ROW + 'px', cursor: 'pointer', boxSizing: 'border-box' } });   // klik w wiersz wykresu
      g.dyn.append(chartRow); g.rowEls.set(r.id, { line, chart: chartRow, komis: r.komis });
      const sh = shadow && shadowOf(shadow, r.id);
      if (sh) {   // cień harmonogramu sprzed niezapisanych zmian / z bazy (symulacja)
        const sl = (sh.start - chart.axisStart.getTime()) / 3600000 * HOUR, sw = Math.max(2, (sh.end - sh.start) / 3600000 * HOUR);
        if (sl + sw > 0) g.dyn.append(h('div', { title: `Przed zmianą: ${fmtDt(sh.start)} → ${fmtDt(sh.end)}`, style: { position: 'absolute', zIndex: 0, pointerEvents: 'none', left: Math.max(0, sl) + 'px', top: i * ROW + 3 + 'px', width: sw + Math.min(0, sl) + 'px', height: ROW - 6 + 'px', background: 'rgba(90,90,90,.22)', border: '1px dashed rgba(60,60,60,.75)', boxSizing: 'border-box' } }));
      }
      const bg = done ? ZAK_BAR : barBackground(r, parseSheetColor(r.stanowiskoBg, '#cccccc'));
      const LF = st.chartOpt.font ? st.chartOpt.font * st.scale : FONT;   // czcionka napisów na wykresie
      const tip = [r.komis, r.element, r.stanowisko].filter(Boolean).join(' - ') + `\n${r.start} → ${r.koniec}`;
      const label = chartLabel(r);
      const hoursAt = (ms) => (ms - chart.axisStart.getTime()) / 3600000;
      // każdy pasek wypełniony kolorem stanowiska z czarną ramką; węzeł złożony z dzieci (operacja albo detal) ma jedną czarną ramkę od pierwszego
      // do ostatniego odcinka, a w środku odcinki wszystkich subsuboperacji w kolorach ich stanowisk, oddzielone białymi przerwami (plan i kolejność stanowisk)
      const bar = (left, width, withLabel) => {
        const dragOk = acc().edit && !st.drag && canDrag(st.m.opsByLp, r.id).ok;
        const dragging = st.drag && st.drag.moved && st.drag.lp === r.id;
        const nudged = st.nudge && st.nudge.lp === r.id;
        const box = h('div', { title: tip + (dragOk ? '\nPrzeciągnij: w poziomie – nowe miejsce w czasie; na wiersz innej operacji – przed nią (górna połowa) albo za nią (dolna)\nKlik – zaznaczenie i przesuwanie strzałkami / W A S D' : ''), onclick: () => { selectRow(r.id); nudgeSelect(r.id); }, oncontextmenu: (e) => { e.preventDefault(); selectRow(r.id); detail(r); }, ondblclick: () => editTree(r.id),
          onmousedown: (e) => { if (e.button === 0 && acc().edit) beginDrag(e, r); },
          style: { cursor: dragOk ? 'grab' : 'pointer', position: 'absolute', zIndex: dragging ? 5 : 1, left: left + 'px', top: i * ROW + 2 + 'px', width: width + 'px', height: ROW - 4 + 'px', border: '1px solid #000', boxSizing: 'border-box', fontSize: LF + 'px', fontWeight: 700, whiteSpace: 'nowrap', color: '#000', background: bg,
            ...(dragging ? { outline: `3px solid ${st.drag.plan && st.drag.plan.ok ? '#1a73e8' : '#d00000'}`, outlineOffset: '1px' } : {}),
            ...(nudged ? { zIndex: 5, boxShadow: '0 0 0 3px #00c853, 0 0 14px 6px rgba(0,230,118,.9)' } : {}),
            ...(st.drag && st.drag.moved && st.drag.plan && st.drag.plan.ok && st.drag.plan.changed.includes(r.id) && !dragging ? { outline: '2px dashed #1a73e8', outlineOffset: '1px' } : {}) } });
        if (act && !dragging) { const sc = parseSheetColor(r.stanowiskoBg, '#cccccc'), more = paintActual(box, r, left, bg, done ? ZAK_BAR : kc ? parseSheetColor(kc.bg, sc) : sc, act, hoursAt, HOUR, !done && kc && st.chartOpt.komisColor ? sc : null); if (more) box.title += more; }
        if (withLabel && label) box.append(h('span', { style: { position: 'absolute', left: '3px', top: Math.max(0, (ROW - 4 - LF * 1.25) / 2) + 'px', lineHeight: '1.25', ...(st.chartOpt.komisColor ? { paddingLeft: '10px' } : {}) } }, label));
        g.dyn.append(box);
      };
      if (r.segs && r.segs.length) {
        const lefts = r.segs.map(([s0]) => Math.max(0, hoursAt(s0)) * HOUR), rights = r.segs.map(([, e0]) => Math.max(0, hoursAt(e0)) * HOUR);
        const L = Math.min(...lefts), W = Math.max(2, Math.max(...rights) - L);
        if (Math.max(...rights) > 0) {
          const box = h('div', { title: tip, onclick: () => selectRow(r.id), oncontextmenu: (e) => { e.preventDefault(); selectRow(r.id); detail(r); }, ondblclick: () => editTree(r.id), style: { cursor: 'pointer', position: 'absolute', zIndex: 1, left: L + 'px', top: i * ROW + 2 + 'px', width: W + 'px', height: ROW - 4 + 'px', border: '1px solid #000', boxSizing: 'border-box', background: '#fff', fontSize: FONT + 'px', fontWeight: 700, whiteSpace: 'nowrap', color: '#000' } });
          r.segs.forEach(([, , color], k) => { const l = lefts[k] - L, w = Math.max(1, rights[k] - lefts[k]); box.append(h('div', { style: { position: 'absolute', left: l - 1 + 'px', top: 0, bottom: 0, width: w + 'px', background: done ? ZAK_BAR : barBackground(r, color), borderRight: '1px solid #fff', boxSizing: 'border-box', pointerEvents: 'none' } })); });
          if (label) box.append(h('span', { style: { position: 'absolute', left: '3px', top: Math.max(0, (ROW - 4 - LF * 1.25) / 2) + 'px', lineHeight: '1.25', fontSize: LF + 'px' } }, label));
          g.dyn.append(box);
        }
      } else if (!it.noBar) {
        bar(it.startHours * HOUR, Math.max(2, it.durationHours * HOUR), true);
      }
      if (it.noBar) continue;
      for (const sg of it.delivery) g.dyn.append(h('div', { style: { position: 'absolute', zIndex: 1, pointerEvents: 'none', left: sg.left * HOUR + 'px', top: i * ROW + ROW - lineW + 'px', width: Math.max(2, sg.width * HOUR) + 'px', height: lineW + 'px', background: sg.kind === 'green' ? '#00b050' : sg.kind === 'yellow' ? '#ffc000' : '#f00' } }));
    }
    if (st.drag && st.drag.moved) paintDrag(g, chart, from, to);
    for (const d of chart.deps) {
      const a = Math.min(d.from, d.to), b = Math.max(d.from, d.to);
      if (a === b || b < from || a >= to) continue;
      g.dyn.append(h('div', { style: { position: 'absolute', zIndex: 3, pointerEvents: 'none', left: d.x * HOUR + 'px', top: a * ROW + ROW / 2 + 'px', width: 0, height: (b - a) * ROW + 'px', borderLeft: '1px dashed #555' } }));
    }
    drawPath(g, chart);
    applySelection();
  }
  body.addEventListener('scroll', () => requestAnimationFrame(paintWindow));

  // ---------- edycja w komórce ----------
  // [typed] – edycja zaczęta pisaniem (strzałki ↑ ↓ zatwierdzają i przechodzą jak w Excelu); [old] – wartość w bazie (do porównania)
  function startEdit(cell, id, col, text, { typed = false, old = text } = {}) {
    if (st.editing) return;
    st.editing = true;
    const { ROW, FONT } = st.geom;
    const input = h('input', { type: 'text', value: text, spellcheck: 'false', placeholder: col.key === 'startManual' ? 'dd.mm.rrrr gg:mm lub =dziś()' : col.date ? 'dd.mm.rrrr gg:mm' : '', style: { width: '100%', height: ROW - 2 + 'px', boxSizing: 'border-box', border: '2px solid #1a73e8', padding: '0 3px', fontSize: FONT + 'px' } });
    clear(cell); cell.style.padding = '0'; cell.append(input); input.focus();
    if (typed) input.setSelectionRange(input.value.length, input.value.length); else input.select();
    let done = false;
    // Z1–Z4: lista rozwijana pod komórką z dopuszczalnymi poprzednikami (bez cyklu i powtórzeń)
    const sug = col.pred !== undefined && st.m ? predSuggest(input, st.m.opsByLp, id, col.pred, (lp) => { input.value = lp; finish(true, [1, 0]); },
      { filter: typed, onMore: () => { done = true; st.editing = false; paintWindow(); predPicker(st.m.opsByLp, id, col.pred, (lp) => saveWithConfirm(id, col, old, lp)); } }) : null;
    const finish = async (commit, move) => {
      if (done) return; done = true;
      if (sug) sug.destroy();
      if (commit && input.value.trim() !== String(old).trim()) await saveWithConfirm(id, col, old, input.value.trim());
      st.editing = false;
      if (st.pending) { st.pending = false; recompute(); } else paintWindow();
      if (move) moveCursor(...move);
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (sug && sug.key(e)) return;
      if (e.key === 'Enter') { e.preventDefault(); finish(true, [e.shiftKey ? -1 : 1, 0]); }
      else if (e.key === 'Tab') { e.preventDefault(); finish(true, [0, e.shiftKey ? -1 : 1]); }
      else if (typed && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); finish(true, [e.key === 'ArrowDown' ? 1 : -1, 0]); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
  }

  // ---------- pasek narzędzi ----------
  const setScale = (v) => { st.scale = Math.max(0.5, Math.min(2.5, Math.round(v * 100) / 100)); lsSet(LS.scale, st.scale); if (st.data) draw(); };
  body.addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); setScale(st.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); } }, { passive: false });
  // przesunięcie początku osi względem dziś w dniach (ujemne = przeszłość, dodatnie = przyszłość)
  const setShift = (v) => { const n = Math.round(Number(v)); if (!Number.isFinite(n)) return; st.shift = Math.max(-MAX_SHIFT_DAYS, Math.min(MAX_SHIFT_DAYS, n)); lsSet(LS.shift, st.shift); if (st.data) draw(); };
  const shiftInput = h('input', { type: 'number', value: String(st.shift), step: '1', title: 'Początek osi względem dziś [dni]: ujemne = cofnięte (przeszłość), dodatnie = przyszłość. Kliknij: suwak, dni albo data',
    style: { width: '64px', padding: '3px', textAlign: 'center' },
    onchange: () => setShift(shiftInput.value), onkeydown: (e) => { if (e.key === 'Enter') { setShift(shiftInput.value); shiftInput.blur(); } },
    onclick: () => openShiftPopup() });
  // koniec przedziału wyświetlania (dni od dziś) i checkbox – włączony: ukryte operacje i kolumny osi poza przedziałem od (początek osi) – do
  const setEnd = (v) => { const n = Math.round(Number(v)); if (!Number.isFinite(n)) return; st.endShift = Math.max(-MAX_SHIFT_DAYS, Math.min(MAX_SHIFT_DAYS, n)); lsSet(LS.end, st.endShift); if (st.data && st.endOn) draw(); };
  const setEndOn = (on) => { st.endOn = !!on; lsSet(LS.endOn, st.endOn); endChk.checked = st.endOn; endInput.disabled = false; endInput.style.opacity = st.endOn ? '1' : '.55'; if (st.data) draw(); };
  const endChk = h('input', { type: 'checkbox', checked: st.endOn, title: 'Przedział od – do: włączony ukrywa operacje i kolumny osi poza przedziałem (od = początek osi, do = koniec)', onchange: () => setEndOn(endChk.checked) });
  const endInput = h('input', { type: 'number', value: String(st.endShift), step: '1', title: 'Koniec przedziału względem dziś [dni] (działa, gdy zaznaczony checkbox obok). Kliknij: dni albo data',
    style: { width: '52px', height: '30px', boxSizing: 'border-box', padding: '3px', textAlign: 'center', opacity: st.endOn ? '1' : '.55' },
    onchange: () => setEnd(endInput.value), onkeydown: (e) => { if (e.key === 'Enter') { setEnd(endInput.value); endInput.blur(); } }, onclick: () => openShiftPopup(endInput) });
  // faktyczne godziny z raportów (Raporty – karty pracy): checkbox; wyłączony – wygląd paska bez zmian
  const actChk = h('input', { type: 'checkbox', checked: st.actual.on, onchange: () => setActual(actChk.checked) });
  const actBox = h('label', { title: 'Faktyczne godziny pracy wg raportów (karty pracy): pasek operacji w kolorze tam, gdzie pracownicy na maszynie pracowali nad tym komisem, a bez koloru w przerwach.\nDane do ostatniego dnia z kartą pracy (najwyżej 92 dni wstecz); dalej pasek jak w planie.',
    style: { display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '12px', padding: '0 2px' } }, actChk, 'faktyczne h');
  // archiwum operacji (Kierownik – linie raportów przeniesione z Raportów): dużo danych, więc czytane tylko na żądanie; potem z pamięci podręcznej
  const archBtn = h('button', { class: 'btn small', title: 'Faktyczne godziny także z archiwum operacji (Kierownik: miesiące przeniesione z Raportów, starsza historia).\nCzytane tylko z pamięci podręcznej tego komputera; pobranie z bazy – na żądanie użytkownika GOD albo MASTER (moduł Kierownik). Kopia starsza niż tydzień – komunikat o aktualizacji.',
    onclick: () => loadHistArchive() }, '📦 archiwum');
  // ukrywanie operacji na pasku narzędzi (to samo co w ⚙ Ustawienia → Ukrywanie operacji; na tym komputerze), w nawiasie – ile operacji dotyczy
  const hideBar = {};
  const hideChip = (key, lsKey, text, tip) => {
    const cb = h('input', { type: 'checkbox', checked: !!st[key], onchange: () => { st[key] = cb.checked; lsSet(lsKey, st[key]); st.hideSnap = null; if (st.data) draw(); } });
    const n = h('span', { class: 'muted' });
    hideBar[key] = { cb, n };
    return h('label', { title: tip, style: { display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '12px', padding: '0 2px' } }, cb, text, n);
  };
  const hideBox = h('span', { style: { display: 'inline-flex', gap: '2px', alignItems: 'center', border: '1px solid #c8d3c0', borderRadius: '3px', padding: '1px 4px' } },
    hideChip('hideNoStart', LS.hideNoStart, 'ukryj bez startu', 'Ukryj operacje z pustą kolumną „Start zlec.” (jak w ⚙ Ustawienia → Ukrywanie operacji)'),
    hideChip('hideDone', LS.hideDone, 'ukryj zak.', 'Ukryj operacje zakończone (status „zak.”) (jak w ⚙ Ustawienia → Ukrywanie operacji)'));
  function paintHideBar() {
    const rs = st.data ? st.data.rows : [];
    const cnt = { hideNoStart: rs.filter((r) => !String(r.start ?? '').trim()).length, hideDone: rs.filter((r) => String(r.status).trim().toLowerCase() === 'zak.').length };
    for (const [k, x] of Object.entries(hideBar)) { x.cb.checked = !!st[k]; x.n.textContent = st.data ? `(${cnt[k]})` : ''; }
  }
  // plan wg Grafiku: dni bez wpisów w raportach i archiwum – odcinki z obsady stanowiska w Grafiku (kolor jak praca)
  const grafChk = h('input', { type: 'checkbox', checked: st.actual.graf, onchange: () => setGraf(grafChk.checked) });
  const grafBox = h('label', { title: 'Co będzie robione: w dniach bez wpisów w raportach i archiwum pasek operacji pokazuje okna zmian operatorów stanowiska z Grafiku (w kolorze zlecenia).\nWłącza też „faktyczne h”.',
    style: { display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '12px', padding: '0 2px' } }, grafChk, 'wg grafiku');
  function setGraf(on) { st.actual.graf = !!on; lsSet(LS.actualGraf, st.actual.graf); grafChk.checked = st.actual.graf; st.actual.memo = null; if (on && !st.actual.on) setActual(true); else paintWindow(); }
  function setActual(on) { st.actual.on = !!on; lsSet(LS.actual, st.actual.on); actChk.checked = st.actual.on; if (st.actual.on) loadActual(true); else paintWindow(); }
  const rangeBox = h('label', { title: endChk.title, style: { display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '12px', padding: '0 2px' } }, endChk, 'do');
  // Okienko przesunięcia: suwak (±365 dni), liczba dni albo data początku osi (z kalendarzem); w polu zostaje liczba dni od dziś
  let shiftPopup = null;
  function openShiftPopup(anchor = shiftInput) {
    if (shiftPopup) return;
    const DAY = 86400000, now = H.localNow(), today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const fmtD = (ms) => fmtDt(ms).slice(0, 10);
    const range = h('input', { type: 'range', min: -365, max: 365, step: 1, value: st.shift, style: { width: '260px' } });
    const days = h('input', { type: 'number', value: st.shift, step: 1, style: { width: '70px', padding: '3px' } });
    const date = h('input', { type: 'text', value: fmtD(today + st.shift * DAY), placeholder: 'dd.mm.rrrr', style: { width: '100px', padding: '3px' } });
    const label = h('div', { class: 'muted', style: { fontSize: '12px' } });
    let timer = null;
    const apply = (n, from) => {
      n = Math.max(-MAX_SHIFT_DAYS, Math.min(MAX_SHIFT_DAYS, Math.round(n)));
      if (from !== 'range') range.value = String(Math.max(-365, Math.min(365, n)));
      if (from !== 'days') days.value = String(n);
      if (from !== 'date') date.value = fmtD(today + n * DAY);
      label.textContent = n < 0 ? `Cofnięte o ${-n} dni (początek osi: ${fmtD(today + n * DAY)})` : n > 0 ? `Do przodu o ${n} dni (początek osi: ${fmtD(today + n * DAY)})` : 'Początek osi: dziś';
      shiftInput.value = String(n);
      clearTimeout(timer); timer = setTimeout(() => setShift(n), 120);   // rysowanie z opóźnieniem – płynny suwak
    };
    range.addEventListener('input', () => apply(+range.value, 'range'));
    days.addEventListener('input', () => { if (days.value.trim() !== '' && Number.isFinite(+days.value)) apply(+days.value, 'days'); });
    const fromDate = () => { const d = parseDateTime(date.value.trim()); if (d != null) apply((Math.floor(d / DAY) * DAY - today) / DAY, 'date'); };
    date.addEventListener('change', fromDate); date.addEventListener('keydown', (e) => { if (e.key === 'Enter') fromDate(); });
    // koniec przedziału (do): checkbox, dni od dziś albo data
    const eDays = h('input', { type: 'number', value: st.endShift, step: 1, style: { width: '70px', padding: '3px' } });
    const eDate = h('input', { type: 'text', value: fmtD(today + st.endShift * DAY), placeholder: 'dd.mm.rrrr', style: { width: '100px', padding: '3px' } });
    const eChk = h('input', { type: 'checkbox', checked: st.endOn });
    const eLabel = h('div', { class: 'muted', style: { fontSize: '12px' } });
    let eTimer = null;
    const applyEnd = (n, from) => {
      n = Math.max(-MAX_SHIFT_DAYS, Math.min(MAX_SHIFT_DAYS, Math.round(n)));
      if (from !== 'days') eDays.value = String(n);
      if (from !== 'date') eDate.value = fmtD(today + n * DAY);
      const bad = n < +days.value;
      eLabel.textContent = (st.endOn ? 'Widoczne: ' : 'Wyłączone (zaznacz, aby ukryć resztę): ') + `od ${date.value} do ${fmtD(today + n * DAY)} włącznie` + (bad ? ' – koniec przed początkiem!' : '');
      eLabel.style.color = bad ? '#c00000' : '';
      endInput.value = String(n);
      clearTimeout(eTimer); eTimer = setTimeout(() => setEnd(n), 120);
    };
    eDays.addEventListener('input', () => { if (eDays.value.trim() !== '' && Number.isFinite(+eDays.value)) applyEnd(+eDays.value, 'days'); });
    const fromEDate = () => { const d = parseDateTime(eDate.value.trim()); if (d != null) applyEnd((Math.floor(d / DAY) * DAY - today) / DAY, 'date'); };
    eDate.addEventListener('change', fromEDate); eDate.addEventListener('keydown', (e) => { if (e.key === 'Enter') fromEDate(); });
    eChk.addEventListener('change', () => { setEndOn(eChk.checked); applyEnd(+eDays.value); });
    const close = () => { if (!shiftPopup) return; shiftPopup.remove(); shiftPopup = null; document.removeEventListener('mousedown', outside, true); };
    const outside = (e) => { if (shiftPopup && !shiftPopup.contains(e.target) && e.target !== shiftInput && e.target !== endInput && !e.target.closest('.overlay')) close(); };
    const r = anchor.getBoundingClientRect();
    shiftPopup = h('div', { style: { position: 'fixed', left: Math.max(8, r.left) + 'px', top: r.bottom + 4 + 'px', zIndex: 60, background: '#fff', border: '1px solid #999', boxShadow: '0 4px 14px rgba(0,0,0,.25)', padding: '10px', borderRadius: '0', display: 'flex', flexDirection: 'column', gap: '6px' } },
      h('b', {}, 'Przesunięcie harmonogramu'),
      h('div', { class: 'row', style: { alignItems: 'center', gap: '6px' } }, h('span', { style: { fontSize: '12px' } }, '−365'), range, h('span', { style: { fontSize: '12px' } }, '+365')),
      h('div', { class: 'row', style: { alignItems: 'center', gap: '6px' } }, 'Dni: ', days, h('span', { style: { marginLeft: '10px' } }, 'albo data: '), date, calendarButton(date, { title: 'Początek osi – kalendarz', holidays: holidayMap(st.m && st.m.cfg && st.m.cfg.holidays) })),
      label,
      h('div', { class: 'row', style: { gap: '6px' } }, ...[[-7, '−7'], [-3, '−3'], [0, 'Dziś'], [7, '+7']].map(([v, t]) => h('button', { class: 'btn small', onclick: () => apply(v) }, t))),
      h('div', { style: { borderTop: '1px solid #ccc', margin: '4px 0 0', paddingTop: '6px' } }, h('label', { style: { fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' } }, eChk, 'Koniec przedziału (do) – ukryj operacje i kolumny poza przedziałem')),
      h('div', { class: 'row', style: { alignItems: 'center', gap: '6px' } }, 'Dni: ', eDays, h('span', { style: { marginLeft: '10px' } }, 'albo data: '), eDate, calendarButton(eDate, { title: 'Koniec przedziału – kalendarz', holidays: holidayMap(st.m && st.m.cfg && st.m.cfg.holidays) })),
      eLabel,
      h('div', { class: 'row', style: { gap: '6px' } }, ...[[7, '+7'], [14, '+14'], [30, '+30'], [90, '+90']].map(([v, t]) => h('button', { class: 'btn small', title: `Koniec = początek + ${v} dni`, onclick: () => applyEnd(+days.value + v) }, t)), h('span', { class: 'grow' }), h('button', { class: 'btn small primary', onclick: close }, 'Zamknij')));
    document.body.append(shiftPopup);
    document.addEventListener('mousedown', outside, true);
    apply(st.shift); applyEnd(st.endShift);
  }
  const intervalSel = h('select', { title: 'Interwał osi czasu: długość jednej kolumny', onchange: () => { st.interval = intervalOf(intervalSel.value).id; lsSet(LS.interval, st.interval); if (st.data) draw(); } },
    ...INTERVALS.map((i) => h('option', { value: i.id }, i.label)));
  intervalSel.value = st.interval;
  // poziomy III, II, I: przycisk wciśnięty = poziom widoczny; kliknięcie chowa albo pokazuje wszystkie wiersze tego poziomu
  const LEVEL_TIPS = { 3: 'III – najwyższy poziom: operacje zbierające wszystkie poziomy niższe', 2: 'II – poziom pośredni: zbiera informacje z poziomu I', 1: 'I – najniższy, najważniejszy poziom: operacje wykonywane na stanowiskach' };
  const levelBtns = new Map([3, 2, 1].map((lvl) => [lvl, h('button', { class: 'btn small primary', style: { minWidth: '36px', fontWeight: 700 }, title: LEVEL_TIPS[lvl] + ' (kliknij, aby ukryć albo pokazać)',
    onclick: () => { if (st.hiddenLevels.has(lvl)) st.hiddenLevels.delete(lvl); else st.hiddenLevels.add(lvl); lsSet(LS.levels, [...st.hiddenLevels]); if (st.data) draw(); } }, ['', 'I', 'II', 'III'][lvl])]));
  // Przyciski z ikonami (te same co na Androidzie): kwadrat z ramką, wypełniony = włączone
  const ICON_BTN = { width: '30px', height: '30px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none' };
  // niezapisane zmiany szkicu → znacznik ⚠ przy przycisku Harmonogramu i lista w oknie zamykania programu (logic/dirty.js)
  registerDirty('harm', () => {
    const out = [], n = draftActive() ? draftCount() : 0;
    if (n) { const d = draftChanges(), cut = (a) => (a.length > 8 ? a.slice(0, 8).join(', ') + ` … (+${a.length - 8})` : a.join(', ')); out.push({ module: 'harmonogram-fb', severity: 'unsaved', title: `Harmonogram: niezapisane zmiany w operacjach (${n})`, lines: [d.added.length ? `Nowe operacje (${d.added.length}): ${cut(d.added)}` : '', d.changed.length ? `Zmienione (${d.changed.length}): ${cut(d.changed.map((c) => c.lp))}` : '', d.removed.length ? `Usunięte (${d.removed.length}): ${cut(d.removed)}` : ''].filter(Boolean), hint: 'Otwórz Harmonogram i kliknij „💾 Zapisz zmiany…” (albo „Odrzuć”). Do czasu zapisu baza jest nietknięta, a zmiany widzisz tylko Ty.' }); }
    if (st.sim) out.push({ module: 'harmonogram-fb', severity: 'info', title: 'Harmonogram: trwa symulacja', lines: ['Zmiany symulacji nie są zapisywane w bazie (tak ma być).'], hint: '' });
    return out;
  });
  const iconBtn = (icon, title, onclick) => { const b = h('button', { class: 'btn small', title, 'aria-label': title, style: ICON_BTN, onclick }); b.append(iconSvg(icon)); return b; };
  const setIcon = (b, icon) => { b.replaceChildren(iconSvg(icon)); };
  const sumBtn = h('button', { class: 'btn small', style: { height: '30px' }, title: 'Zestawienie: komisy (poziom IV) i wszystkie operacje (III, II, I) w jednej tabeli oraz pracownicy na zmianach w tabelach z filtrem i sortowaniem każdej kolumny; czas zrealizowany przez pracowników z kart pracy', onclick: () => openSummary() }, '▦ Zestawienie');
  const komisBtn = iconBtn('sigma', 'Podsumowanie komisów – paski komisów (tylko informacja, nie wpływają na harmonogram). Położenie i filtrowanie: Ustawienia', () => { st.komisOpt.show = !st.komisOpt.show; lsSet(LS.komis, st.komisOpt); if (st.data) draw(); });
  const hideBtn = iconBtn('eye', 'Ukryj dane. Prawy przycisk myszy: co pokazywać', () => { st.compact = !st.compact; lsSet(LS.mode, st.compact); if (st.data) draw(); });
  hideBtn.addEventListener('contextmenu', (e) => { e.preventDefault(); hideDialog(); });   // prawy przycisk na oku: wybór kolumn widocznych przy ukrytych danych
  const broomBtn = iconBtn('broom', 'Wyczyść filtry i sortowanie', () => { st.filters = {}; st.sorts = []; saveFilters(); if (st.data) draw(); });
  const addBtn = iconBtn('plus', 'Dodaj operację', () => st.m && acc().add && addDialog(st.m.opsByLp, stationList(st.m.cfg), null, (lp) => treeEditor({ getOps: () => st.m.opsByLp, newLp: lp, stations: stationList(st.m.cfg), access: acc() })));
  const shareBtn = iconBtn('share', 'Udostępnij – JPG, obraz do schowka, Excel, PDF albo wydruk', openShare);
  const mppBtn = h('button', { class: 'btn small', style: { height: '30px', fontWeight: 700 }, title: 'Przeglądarka plików MS Project (.mpp): wykres jak w Harmonogramie, zależności w kolumnach Z1–Z4 i łączniki. Tylko podgląd – nic nie jest zapisywane', onclick: () => openMppViewer(appCtx, { cfg: st.m && st.m.cfg }) }, '📂 MPP');
  const GEAR_TIP = 'Ustawienia – ukrywanie operacji, wygląd tabeli, potwierdzanie zmian, wykres, podsumowanie komisów, stanowiska, komisy, święta';
  const gearBtn = iconBtn('gear', GEAR_TIP, stationsDialog);
  const refreshBtn = iconBtn('refresh', 'Odśwież', () => { st.actual.days.clear(); st.actual.memo = null; st.hideSnap = null; if (st.sim) return simReset(); forceNext = true; return load(); });   // także raporty (faktyczne godziny) przy następnym rysowaniu
  // ---------- symulacja: przesuwanie i przeliczanie na kopii danych z bazy, bez zapisu ----------
  const simBtn = h('button', { class: 'btn small', style: { height: '30px', fontWeight: 700 }, title: 'Symulacja: przesuwaj i zmieniaj operacje na kopii danych z bazy – terminy przeliczają się, nic nie zapisuje się w bazie; wynik można udostępnić', onclick: () => (st.sim ? simStop() : simStart()) }, 'Symulacja');
  const simBar = h('div', { style: { display: 'none', background: '#fff3cd', border: '2px solid #e6a700', borderRadius: '0', padding: '4px 8px', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } });
  function syncSim() {
    simBtn.style.display = baseAcc().sim ? 'inline-flex' : 'none';
    mppBtn.style.display = baseAcc().mpp ? '' : 'none';
    shareBtn.style.display = can('share', baseAcc().view, 'view') ? 'inline-flex' : 'none';
    issuesBtn.style.display = can('issues', baseAcc().view, 'view') ? '' : 'none';
    komisBtn.style.display = can('komisSummary', baseAcc().view, 'view') ? 'inline-flex' : 'none';
    gearBtn.style.display = can('settingsWin', baseAcc().view, 'view') ? 'inline-flex' : 'none';
    hideBtn.style.display = can('columns', baseAcc().view, 'view') ? 'inline-flex' : 'none';   // przeglądarka .mpp (tabela uprawnień / profil osobisty)
    simBtn.classList.toggle('primary', !!st.sim); simBtn.textContent = st.sim ? 'Zakończ symulację' : 'Symulacja';
    clear(simBar); simBar.style.display = st.sim ? 'flex' : 'none';
    if (!st.sim) return;
    simBar.append(h('b', { style: { color: '#8a5a00' } }, '⚠ SYMULACJA'),
      h('span', {}, 'Zmiany (przesuwanie, edycja, dodawanie, usuwanie) są tylko na tym komputerze i nie trafiają do bazy. Terminy liczą się jak zwykle; wynik można udostępnić (przycisk Udostępnij).'),
      ...(st.simStale ? [h('span', { style: { color: '#a00000', fontWeight: 700 } }, 'W bazie są nowsze zmiany.')] : []),
      h('button', { class: 'btn small', onclick: simReset, title: 'Porzuć zmiany symulacji i weź aktualne dane z bazy' }, 'Wczytaj od nowa z bazy'),
      h('button', { class: 'btn small', onclick: simStop }, 'Zakończ symulację'));
  }
  // ---------- pasek niezapisanych zmian (szkic) ----------
  const draftBar = h('div', { style: { display: 'none', background: '#e3f2fd', border: '2px solid #1976d2', padding: '4px 8px', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } });
  function syncDraft() {
    const n = draftActive() ? draftCount() : 0; notifyDirty();
    clear(draftBar); draftBar.style.display = n ? 'flex' : 'none';
    if (!n) return;
    const d = draftChanges();
    draftBar.append(h('b', { style: { color: '#0d47a1' } }, `✎ Niezapisane zmiany: ${n}`),
      h('span', { class: 'muted' }, `(nowe ${d.added.length}, zmienione ${d.changed.length}, usunięte ${d.removed.length}) – baza jest nietknięta, dopóki ich nie zapiszesz.`),
      h('button', { class: 'btn small primary', onclick: saveDraft, title: 'Pokaże listę zmian i zapisze je w bazie jednym zapisem' }, '💾 Zapisz zmiany…'),
      h('button', { class: 'btn small', onclick: discardDraft, title: 'Porzuć niezapisane zmiany i wróć do danych z bazy' }, 'Odrzuć'));
  }
  const draftSummary = () => {
    const d = draftChanges(), cut = (a) => (a.length > 12 ? a.slice(0, 12).join(', ') + ` … (+${a.length - 12})` : a.join(', '));
    const COL = Object.fromEntries(COLS.map((c) => [c.key, c.title]));
    const name = (k) => COL[k] || k;
    return [d.added.length ? `Nowe operacje (${d.added.length}): ${cut(d.added)}` : '',
      d.changed.length ? `Zmienione (${d.changed.length}):\n` + d.changed.slice(0, 15).map((c) => `  ${c.lp}: ${[...Object.keys(c.set), ...c.del].map(name).join(', ')}`).join('\n') + (d.changed.length > 15 ? `\n  … (+${d.changed.length - 15})` : '') : '',
      d.removed.length ? `Usunięte (${d.removed.length}): ${cut(d.removed)}` : ''].filter(Boolean).join('\n');
  };
  async function saveDraft() {
    if (!draftCount()) return;
    if (!(await confirmBox('Zapisać zmiany w bazie?', draftSummary() + '\n\nZmiany zostaną zapisane jednym zapisem i będą widoczne dla wszystkich.', 'Zapisz do bazy'))) return;
    try { const n = await commitDraft(); toast(`Zapisano w bazie: ${n} operacji`); }
    catch (e) { toast('Nie zapisano: ' + (e.code === 'permission-denied' ? 'brak uprawnień do edycji' : e.message || e)); }
    syncDraft();
  }
  async function discardDraft() {
    if (!draftCount()) return;
    if (!(await confirmBox('Odrzucić zmiany?', draftSummary() + '\n\nNiezapisane zmiany znikną; baza się nie zmieni.', 'Odrzuć'))) return;
    const ops = draftDiscard(st.live ? st.live.opsByLp : {});
    if (ops && st.live) st.m = { ...st.live, opsByLp: ops };
    syncDraft(); recomputeSoon(); toast('Niezapisane zmiany odrzucone');
  }
  function simStart() {
    if (!st.m || !baseAcc().sim) return;
    if (draftCount() > 0) { toast('Najpierw zapisz albo odrzuć niezapisane zmiany (pasek u góry) – symulacja startuje z danych z bazy'); return; }
    st.sim = true; st.simStale = false; st.live = st.live || st.m;
    const ops = startSandbox(st.live.opsByLp, (o) => { st.m = { ...st.m, opsByLp: o }; recomputeSoon(); });
    st.m = { ...st.live, opsByLp: ops };
    syncSim(); syncTools(); recomputeSoon();
    toast('Symulacja: zmiany nie zapisują się w bazie');
  }
  async function simStop() {
    if (!st.sim) return;
    if (!(await confirmBox('Zakończyć symulację?', 'Zmiany z symulacji znikną (w bazie nic się nie zmieniło). Jeśli chcesz zachować wynik, najpierw użyj „Udostępnij”.', 'Zakończ'))) return;
    stopSandbox(); st.sim = false; st.simStale = false;
    if (st.live) applyLive(st.live);
    syncSim(); syncTools(); recomputeSoon();
  }
  function simReset() {
    if (!st.sim || !st.live) return;
    st.simStale = false;
    const ops = startSandbox(st.live.opsByLp, (o) => { st.m = { ...st.m, opsByLp: o }; recomputeSoon(); });
    st.m = { ...st.live, opsByLp: ops };
    syncSim(); recomputeSoon(); toast('Symulacja: dane wczytane od nowa z bazy');
  }
  const undoBtn = iconBtn('undo', 'Cofnij ostatnią zmianę (Ctrl+Z)', doUndo);
  onUndoChange((n, label) => { undoBtn.disabled = !n; undoBtn.title = n ? `Cofnij: ${label} (Ctrl+Z)` : 'Nie ma zmian do cofnięcia'; });
  // Ctrl+F: wyszukiwanie tekstu w harmonogramie (wszystkie kolumny tabeli; pasujące komórki na żółto, bieżąca na pomarańczowo)
  const findInput = h('input', { type: 'text', placeholder: 'Szukaj w harmonogramie…', style: { width: '220px', padding: '3px' } });
  const findInfo = h('span', { class: 'muted', style: { fontSize: '12px', minWidth: '90px' } });
  const findBar = h('div', { style: { display: 'none', position: 'fixed', zIndex: 61, background: '#fff', border: '1px solid #999', boxShadow: '0 4px 14px rgba(0,0,0,.25)', padding: '6px', gap: '4px', alignItems: 'center' } });
  const findGo = (dir) => {
    const f = st.find; if (!f.hits.length) return;
    f.cur = (f.cur + dir + f.hits.length) % f.hits.length;
    const x = f.hits[f.cur]; goTo(x.id, x.key); findPaint();
  };
  const findPaint = () => {
    const f = st.find, hidden = f.all - f.hits.length;
    findInfo.textContent = !f.q.trim() ? '' : f.hits.length ? `${f.cur + 1} / ${f.hits.length}` + (hidden > 0 ? ` (ukryte: ${hidden})` : '') : hidden > 0 ? `0 – ukryte: ${hidden}` : 'brak';
    findInfo.title = hidden > 0 ? 'Pasujące operacje ukryte filtrem, poziomem albo przedziałem od – do' : '';
    findInput.style.background = f.q.trim() && !f.hits.length ? '#ffd6d6' : '';
  };
  const findRun = () => {
    const f = st.find; f.q = findInput.value;
    f.hits = st.rows ? findHits(st.rows, f.q, COLS, val) : [];
    f.all = st.data ? findHits(st.data.rows, f.q, COLS, val).length : 0;
    f.cur = -1; if (f.hits.length) findGo(1); else { findPaint(); paintWindow(); }
  };
  const findClose = () => { findBar.style.display = 'none'; st.find = { q: '', hits: [], cur: -1, all: 0 }; paintWindow(); };
  findInput.addEventListener('input', findRun);
  findInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); findGo(e.shiftKey ? -1 : 1); } else if (e.key === 'Escape') { e.preventDefault(); findClose(); } });
  findBar.append(h('b', { style: { fontSize: '12px' } }, '🔍'), findInput, findInfo,
    h('button', { class: 'btn small', title: 'Poprzedni (Shift+Enter)', onclick: () => findGo(-1) }, '▲'), h('button', { class: 'btn small', title: 'Następny (Enter)', onclick: () => findGo(1) }, '▼'),
    h('button', { class: 'btn small', title: 'Zamknij (Esc)', onclick: findClose }, '✕'));
  document.body.append(findBar);
  const findOpen = () => {
    const b = body.getBoundingClientRect();
    Object.assign(findBar.style, { display: 'flex', top: b.top + 4 + 'px' });
    findBar.style.left = Math.max(8, Math.min(b.right, window.innerWidth) - findBar.offsetWidth - 24) + 'px';
    findInput.focus(); findInput.select(); if (findInput.value) findRun();
  };
  const onKey = (e) => {
    if (!el.isConnected) { document.removeEventListener('keydown', onKey); findBar.remove(); return; }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'f' && el.offsetParent !== null && !document.querySelector('.overlay')) { e.preventDefault(); findOpen(); return; }
    if (acc().edit && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName) && !document.querySelector('.overlay')) { e.preventDefault(); doUndo(); }
  };
  document.addEventListener('keydown', onKey);
  for (const b of levelBtns.values()) Object.assign(b.style, ICON_BTN);
  shiftInput.style.width = '52px'; shiftInput.style.height = '30px'; shiftInput.style.boxSizing = 'border-box';
  intervalSel.style.height = '30px';
  // stan przycisków (oko / oko przekreślone, Σ / Σ przekreślona, miotełka nieaktywna bez filtrów) – odświeżany w draw()
  syncTools = () => {
    setIcon(hideBtn, st.compact ? 'eyeOff' : 'eye'); hideBtn.classList.toggle('primary', st.compact); hideBtn.title = (st.compact ? 'Pokaż dane – wszystkie kolumny' : 'Ukryj dane – zostają tylko kolumny wybrane do pokazywania') + '. Prawy przycisk myszy: co pokazywać';
    setIcon(komisBtn, st.komisOpt.show ? 'sigma' : 'sigmaOff'); komisBtn.classList.toggle('primary', st.komisOpt.show);
    broomBtn.disabled = !(Object.keys(st.filters).length || st.sorts.length);
    const a = acc();
    addBtn.style.display = a.add ? 'inline-flex' : 'none'; undoBtn.style.display = a.edit ? 'inline-flex' : 'none';
    if (typeof syncSim === 'function' && simBtn) simBtn.style.display = baseAcc().sim ? 'inline-flex' : 'none';
    levelTag.textContent = a.label; levelTag.title = `Twój poziom dostępu do Harmonogramu: ${a.label} – ${LEVEL_INFO[a.level]}. Ustawia go administrator w zakładce Uzytkownicy (kolumna „Harmonogram”).`;
  };
  const LEVEL_INFO = { god: 'przeglądanie, dodawanie, edycja, usuwanie, kolory i czcionki, stanowiska, komisy, święta', master: 'przeglądanie, dodawanie, edycja, symulacja', clerik: 'przeglądanie, dodawanie, symulacja (przesuwanie i przeliczanie bez zapisu, udostępnianie)', tourist: 'przeglądanie', none: 'brak dostępu' };
  const levelTag = h('span', { class: 'muted', style: { fontSize: '11px', fontWeight: 700, padding: '0 4px', border: '1px solid #bbb', borderRadius: '0', lineHeight: '18px' } });
  el.style.display = 'flex'; el.style.flexDirection = 'column'; el.style.gap = '4px';
  el.append(h('div', { class: 'row panel', style: { flexWrap: 'wrap', gap: '4px', alignItems: 'center' } },
    ...levelBtns.values(), komisBtn, sumBtn, shiftInput, rangeBox, endInput, intervalSel, actBox, grafBox, archBtn, hideBox,
    h('span', { class: 'grow' }),
    h('span', { style: { display: 'inline-flex', gap: '3px', alignItems: 'center' } }, issuesBtn, levelTag, simBtn, undoBtn, viewsBtn, hideBtn, broomBtn, addBtn, shareBtn, mppBtn, gearBtn, refreshBtn, harmHelpButton())), viewsBar, simBar, draftBar, pathBar, body);
  syncTools(); syncIssues(); syncSim(); renderViews();
  load();
  // po wyjściu z modułu: zamknięcie nasłuchu Harmonogramu i Grafiku (bazy Firebase)
  const life = setInterval(() => { if (el.isConnected) return; clearInterval(life); if (stop) stop(); if (grWatch) { grWatch.stop(); grWatch = null; } }, 3000);
  // po ponownym pokazaniu modułu (trzymanego w tle) – ponowne narysowanie widocznego okna wierszy
  return Object.assign(() => {}, { onShow: () => { try { if (st.data) paintWindow(); } catch { /* ignorujemy */ } } });
}
