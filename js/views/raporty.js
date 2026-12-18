// Raporty (moduł w Mistrzu, tylko PC i Android): obstawa tygodnia, karty pracy dni (kilka dni pod sobą do porównania i korekty),
// zestawienie (ZT / ZT-baza) i zezwolenia na pracę w godzinach nadliczbowych. Odpowiednik skoroszytu R_mm_rrrr.xlsx. Logika: logic/raporty.js.
import { drawMistrzNav } from './mistrzNav.js';
import { fine } from '../logic/accessOverlay.js';
import { h, clear, toast, confirmBox, modal, columnFilterDialog } from '../ui.js';
import * as R from '../logic/raporty.js';
import { loadObst, saveObst, loadDay, saveDay, loadDays, loadCfg, saveCfg, loadKomisMap, loadPermits, savePermit, savePermits, deletePermit } from '../raportyStore.js';
import { watchGrafik } from '../grafikStore.js';
import * as F from '../logic/grafikFb.js';
import { stationList } from '../logic/harmModel.js';
import { buildXlsx, toBase64 } from '../logic/xlsx.js';
import { parseTsv } from './cellGrid.js';
import { readXlsx } from '../logic/xlsxRead.js';
import { parseWorkbook } from '../logic/raportyImport.js';
import { visibleRows, filterOptions, sortRows } from '../logic/tableFilter.js';
import { registerDirty, NotifySet } from '../logic/dirty.js';
import { attachKomis } from './komisDictUi.js';

const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* bez pamięci */ } };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const TABS = [['obst', '👥 Obstawa'], ['karty', '📋 Karty pracy'], ['zest', '📊 Zestawienie'], ['zez', '🖨 Zezwolenia']];
export const RAPORTY_COLOR = '#ffd0a6';

/**
 * ctx.cardView – Plan → „Karta pracy”: ta sama karta pracy co w zakładce „Karty pracy” (wygląd i zawartość 1:1), tylko do odczytu, dla wszystkich zalogowanych:
 * bez pozostałych zakładek, zapisu, kopiowania, cofania, importu i paska Mistrza; zakładka w pamięci Raportów („rap.tab”) zostaje nieruszona.
 */
export function mountRaporty(el, ctx) {
  const cardView = !!ctx.cardView;
  const acc0 = ctx.acc ? ctx.acc('mistrz') : { raporty: false };
  const acc = cardView ? { level: acc0.level, raporty: true, raportyEdit: false } : acc0;
  if (!acc.raporty) { el.append(h('div', { class: 'panel' }, 'Raporty: brak dostępu (poziom CLERIK w Mistrzu albo uprawnienie w tabeli uprawnień).')); return () => {}; }
  const canWrite = !!acc.raportyEdit, canZez = !!acc.raportyZez, canImport = !!acc.raportyImport;
  const isGod = acc.level === 'god';   // GOD Mistrza: zmiana wpisów rejestru zezwoleń i nadpisywanie zezwolenia w rejestrze
  // drobne elementy z tabeli uprawnień (domyślnie DZIEDZICZ – jak element nadrzędny)
  const can = (id, base, kind = 'edit') => fine('mistrz.' + id, acc.level, base, kind);
  const tabOn = (k) => (cardView ? k === 'karty' : can('rapTab.' + k, acc.raporty, 'view'));
  const canSuggest = can('rapSuggest', canWrite), canCopyDay = can('rapCopyDay', canWrite), canExport = can('rapExport', acc.raporty, 'view');
  const anyTab = TABS.some(([x]) => tabOn(x));
  if (!cardView && anyTab && !tabOn(lsGet('rap.tab', 'obst'))) lsSet('rap.tab', TABS.map(([x]) => x).find(tabOn));   // zapamiętana zakładka niedozwolona – pierwsza dozwolona
  const me = () => (ctx.user && (ctx.user.name || ctx.user.email)) || '';
  const st = {
    tab: cardView ? 'karty' : lsGet('rap.tab', 'obst'), monday: R.weekStart(lsGet('rap.week', today())),
    gr: { people: [], codes: {}, stations: stationList(null) }, grReady: false, komis: {}, cfg: {},
    holidays: new Set(), view: lsGet('rap.view', 'sheet'), colors: !!lsGet('rap.colors', false), anchor: null, scope: lsGet('rap.scope', 'week'),
    obstWeeks: {}, obstDirty: new NotifySet(),                      // obstawa: kopie robocze tygodni (baza + niezapisane zmiany / import) – jedno źródło dla Obstawy i Kart pracy
    days: lsGet('rap.days', [today()]).filter(Boolean), cards: {}, dirty: new NotifySet(),
    zest: { month: today().slice(0, 7), rows: null, by: 'konto', q: '', loaded: false, filters: {}, sorts: [] }, zez: { kind: 'R', number: '', date: '', permit: null, dates: new Set(), cards: {}, numberTouched: false, dateTouched: false, list: null, open: null, edited: false, editing: false },
  };
  // obstawa wybranego tygodnia = kopia robocza z obstWeeks; niezapisane zmiany i import nie giną przy zmianie zakładki ani tygodnia
  Object.defineProperty(st, 'cells', { get() { return st.obstWeeks[st.monday] || (st.obstWeeks[st.monday] = {}); }, set(v) { st.obstWeeks[st.monday] = v; } });
  Object.defineProperty(st, 'cellsDirty', { get() { return st.obstDirty.has(st.monday); }, set(v) { if (v) st.obstDirty.add(st.monday); else st.obstDirty.delete(st.monday); } });
  let watcher = null;
  const body = h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto' } });

  // ---------- cofnij / ponów (obstawa tygodnia i karty pracy dni) ----------
  // Migawki JSON: track(klucz, obiekt) wołane PO zmianie odkłada poprzedni stan na stos cofania; seed – zapamiętuje stan wyjściowy bez wpisu w historii.
  const hist = { undo: [], redo: [], last: {} }, HMAX = 150, histBtns = [];
  const hobj = (key) => (key[0] === 'c' ? st.cards[key.slice(2)] : st.obstWeeks[key.slice(2)]) || {};
  const seed = (key) => { if (hist.last[key] === undefined) hist.last[key] = JSON.stringify(hobj(key)); };
  const track = (key) => {
    const now = JSON.stringify(hobj(key)), prev = hist.last[key];
    if (prev !== undefined && prev !== now) { hist.undo.push({ key, json: prev }); if (hist.undo.length > HMAX) hist.undo.shift(); hist.redo.length = 0; }
    hist.last[key] = now; paintHist();
  };
  const paintHist = () => { for (const [b, k] of histBtns) { const n = hist[k].length; b.disabled = !n || !canWrite; b.title = (k === 'undo' ? 'Cofnij ostatnią zmianę (Ctrl+Z poza polem tekstowym)' : 'Ponów cofniętą zmianę (Ctrl+Y)') + ` – ${n}`; } };
  function histStep(from, to) {
    const e = hist[from].pop(); if (!e) return;
    hist[to].push({ key: e.key, json: JSON.stringify(hobj(e.key)) });
    const obj = JSON.parse(e.json), id = e.key.slice(2);
    if (e.key[0] === 'c') { st.cards[id] = obj; st.dirty.add(id); } else { st.obstWeeks[id] = obj; st.obstDirty.add(id); }
    hist.last[e.key] = e.json; paintHist(); show();
    toast((from === 'undo' ? 'Cofnięto: ' : 'Ponowiono: ') + (e.key[0] === 'c' ? 'karta ' + R.plDate(id) : 'obstawa tygodnia ' + R.plDate(id).slice(0, 5)));
  }
  const histBtn = (k, label) => { const b = h('button', { class: 'btn small', onclick: () => histStep(k, k === 'undo' ? 'redo' : 'undo') }, label); histBtns.push([b, k]); return b; };
  el.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); histStep('undo', 'redo'); } else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); histStep('redo', 'undo'); }
  });

  // ---------- dane pomocnicze ----------
  const personByName = (name) => st.gr.people.find((p) => p.name.trim().toLowerCase() === String(name || '').trim().toLowerCase());
  const stationOf = (name) => { const p = personByName(name); return p ? F.placeStation(p.place, st.gr.stations) : null; };
  const nameStyle = (name) => { const s = stationOf(name); return s ? { background: s.bg, color: s.color } : {}; };
  // ---------- kolory stanowisk (przycisk 🎨): osoba – stanowisko z Grafiku; operacja – stanowisko komisu obciążającego (Komis PO) ----------
  // komis → stanowisko: stanowisko osób, które mają ten komis jako standardowy (najczęstsze); brak – stanowisko pracownika, gdy to jego standardowy komis
  let kmapSrc = null, kmap = new Map();
  const komisStation = (k, name = '') => {
    if (kmapSrc !== st.gr.people || kmapSrc?.k !== st.komis) {
      const cnt = new Map();
      for (const p of st.gr.people) { const kk = String((st.komis[p.id] || {}).komis || '').trim(), s0 = F.placeStation(p.place, st.gr.stations); if (!kk || !s0) continue; const c = cnt.get(kk) || new Map(); c.set(s0, (c.get(s0) || 0) + 1); cnt.set(kk, c); }
      kmap = new Map([...cnt].map(([kk, c]) => [kk, [...c].sort((a, b) => b[1] - a[1])[0][0]])); kmapSrc = st.gr.people; kmapSrc.k = st.komis;
    }
    const k2 = String(k || '').trim();
    return kmap.get(k2) || (name && k2 === komisOf(name) ? stationOf(name) : null);
  };
  const stStyle = (s0) => (s0 ? { background: s0.bg, color: s0.color } : null);
  const colorsBtn = (redraw) => h('button', { class: 'btn small' + (st.colors ? ' primary' : ''), title: 'Kolory stanowisk: nazwisko – stanowisko pracownika (Grafik), operacja i komis – stanowisko komisu obciążającego (Komis PO, także zmieniony kodem ##)', onclick: () => { st.colors = !st.colors; lsSet('rap.colors', st.colors); redraw(); } }, '🎨 Kolory stanowisk');
  const komisOf = (name) => { const p = personByName(name); return (p && (st.komis[p.id] || {}).komis) || ''; };
  const dl = h('datalist', { id: 'rap-people' });
  const setMonths = () => { if (watcher) watcher.setMonths(F.monthsBetween(R.addDays(st.monday, -1), R.addDays(st.monday, 14))); };
  async function startGrafik() {
    try {
      watcher = await watchGrafik(F.monthsBetween(R.addDays(st.monday, -1), R.addDays(st.monday, 14)), ({ meta, months, cfg }) => {
        if (!el.isConnected) { if (watcher) watcher.stop(); return; }
        st.gr = { people: ((meta && meta.people) || []).filter((p) => p && p.name), codes: F.unpackMonths(months).codes, stations: stationList(cfg) };
        st.holidays = new Set([...((cfg && cfg.holidays) || []).map((x) => (typeof x === 'string' ? x : x && x.date)), ...((meta && meta.holidays) || [])].filter(Boolean)); if (st.tab === 'karty') drawStrip();
        st.grReady = true; clear(dl).append(...st.gr.people.map((p) => h('option', { value: p.name })));
        if (st.tab === 'obst') drawObst();
      }, (e) => { if (!cardView) toast('Grafik: ' + (e.message || e), true); });   // podgląd w Planie: bez Grafiku nie ma tylko komisów i kolorów
    } catch (e) { if (!cardView) toast('Grafik: ' + (e.message || e), true); }
  }

  // ---------- nawigacja ----------
  const tabsBar = h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', alignItems: 'center' } });
  function drawTabs() {
    histBtns.length = 0;
    if (cardView) { clear(tabsBar).append(h('b', { style: { padding: '2px 10px', background: RAPORTY_COLOR, borderRadius: '6px' } }, '📋 Karta pracy'), h('span', { class: 'muted' }, 'z Raportów – tylko podgląd (wpisuje się w Mistrz → Raporty)')); return; }
    clear(tabsBar).append(...[h('b', { style: { padding: '2px 10px', background: RAPORTY_COLOR, borderRadius: '6px' } }, '📑 Raporty'),
      ...TABS.filter(([k]) => tabOn(k)).map(([k, l]) => h('button', { class: 'btn small' + (st.tab === k ? ' primary' : ''), onclick: () => { st.tab = k; lsSet('rap.tab', k); if (k === 'zez' && !st.zez.open) { st.zez.permit = null; st.zez.cards = {}; } drawTabs(); show(); } }, l)),
      h('span', { class: 'grow' }), histBtn('undo', '↶ Cofnij'), histBtn('redo', '↷ Ponów'), canImport ? h('button', { class: 'btn small', title: 'Import z arkusza Google pobranego jako .xlsx (R_mm_rrrr): obstawa tygodni i karty pracy dni – do testu systemu raportowania', onclick: importXlsx }, '⬆ Import z arkusza…') : null,
      h('span', { class: 'muted' }, canWrite ? '' : 'Tylko odczyt (wpisy od poziomu MASTER)')].filter(Boolean));   // natywne append wypisałoby „null”
    paintHist();
  }
  const strip = h('div', { class: 'rap-strip', style: { display: 'none', gap: '2px', overflowX: 'auto', whiteSpace: 'nowrap', borderTop: '2px solid #888', background: '#e8e8e8', padding: '0 4px', alignItems: 'flex-end', flex: 'none' } });
  const show = () => {
    if (!anyTab) { strip.style.display = 'none'; clear(body).append(h('div', { class: 'panel', style: { margin: '8px' } }, 'Raporty: żadna zakładka (Obstawa, Karty pracy, Zestawienie, Zezwolenia) nie jest dla Ciebie dostępna – ustawia to administrator w tabeli uprawnień / profilu osobistym.')); return; }
    if (!tabOn(st.tab)) st.tab = TABS.map(([x]) => x).find(tabOn);
    strip.style.display = st.tab === 'karty' ? 'flex' : 'none'; ({ obst: drawObst, karty: drawKarty, zest: drawZest, zez: drawZez })[st.tab](); };
  /** Pasek tygodnia ◀ ▶; [big] – sam tydzień, duży i wyraźny (Zezwolenia), bez kalendarza i „Bieżący”. */
  function weekBar(onChange, { big = false } = {}) {
    const pick = h('input', { type: 'date', value: st.monday, onchange: () => { if (pick.value) go(R.weekStart(pick.value)); } });
    const go = async (m) => {
      st.monday = m; lsSet('rap.week', m); onChange();
    };
    const wk = F.isoWeek(st.monday);
    if (big) return h('div', { class: 'row', style: { gap: '6px', alignItems: 'center' } },
      h('button', { class: 'btn', style: { fontSize: '16px', padding: '3px 12px' }, title: 'Poprzedni tydzień', onclick: () => go(R.addDays(st.monday, -7)) }, '◀'),
      h('span', { style: { background: '#fff', color: '#000', border: '2px solid #333', borderRadius: '4px', padding: '3px 12px', fontSize: '16px', fontWeight: 800, whiteSpace: 'nowrap' } }, `Tydzień ${wk}: ${R.plDate(st.monday)} – ${R.plDate(R.addDays(st.monday, 6))}`),
      h('button', { class: 'btn', style: { fontSize: '16px', padding: '3px 12px' }, title: 'Następny tydzień', onclick: () => go(R.addDays(st.monday, 7)) }, '▶'));
    return h('div', { class: 'row', style: { gap: '6px', alignItems: 'center' } },
      h('button', { class: 'btn small', onclick: () => go(R.addDays(st.monday, -7)) }, '◀'),
      h('b', {}, `Tydzień ${wk}: ${R.plDate(st.monday)} – ${R.plDate(R.addDays(st.monday, 6))}`),
      h('button', { class: 'btn small', onclick: () => go(R.addDays(st.monday, 7)) }, '▶'), pick,
      h('button', { class: 'btn small', onclick: () => go(R.weekStart(today())) }, 'Bieżący'));
  }

  // ============================== OBSTAWA ==============================
  async function loadWeek(force = false) {
    try { if (force || !st.obstWeeks[st.monday]) { st.obstWeeks[st.monday] = await loadObst(st.monday); st.obstDirty.delete(st.monday); } } catch (e) { toast('Nie wczytano obstawy: ' + (e.code === 'permission-denied' ? 'brak uprawnień (opublikuj reguły Firestore: rap_*)' : e.message || e), true); st.cells = {}; }
    setMonths(); drawObst();
  }
  function drawObst() {
    clear(body);
    seed('o:' + st.monday);
    const days = R.weekDays(st.monday), grafikKnown = days.some((iso) => st.gr.people.some((p) => (st.gr.codes[p.id] || {})[iso])),
      conflicts = grafikKnown ? R.obstConflicts(st.cells, st.gr.people, st.gr.codes, st.monday) : [];   // historia bez Grafiku nie jest oznaczana błędami
    const bad = new Set(conflicts.map((c) => R.cellKey(c.shift, c.slot, c.day))), why = new Map(conflicts.map((c) => [R.cellKey(c.shift, c.slot, c.day), c.why]));
    const saveBtn = h('button', { class: 'btn small primary', disabled: !canWrite, title: 'Zapisz obstawę tygodnia w bazie', onclick: async () => {
      try { await saveObst(st.monday, st.cells, me()); st.cellsDirty = false; toast('Obstawa zapisana'); drawObst(); await syncCardsFromObst(st.monday); } catch (e) { toast('Nie zapisano: ' + (e.message || e), true); } } }, st.cellsDirty ? '💾 Zapisz *' : '💾 Zapisz');
    const suggestBtn = h('button', { class: 'btn small', disabled: !canSuggest, title: 'Wypełnia tabelę na podstawie Grafiku (kody a/b/c) – pracownicy ułożeni wg stanowisk, umysłowi na końcu zmiany I', onclick: async () => {
      if (Object.keys(st.cells).length && !(await confirmBox('Podpowiedź z Grafiku', 'Obstawa tego tygodnia ma już wpisy. Zastąpić je podpowiedzią z Grafiku? (do czasu zapisu można wrócić przyciskiem „Wczytaj”)', 'Zastąp'))) return;
      st.cells = R.suggestObst(st.gr.people, st.gr.codes, st.monday, { order: (p) => { const s = F.placeStation(p.place, st.gr.stations); return s ? String(st.gr.stations.indexOf(s)).padStart(3, '0') : '999'; } });
      st.cellsDirty = true; track('o:' + st.monday); drawObst(); toast('Podpowiedź z Grafiku – popraw i zapisz'); } }, '✨ Podpowiedz z Grafiku');
    const tbody = h('tbody', {});
    for (const sh of R.SHIFTS) {
      tbody.append(h('tr', {}, h('th', { colspan: 9, style: { textAlign: 'left', background: '#e4e4e4' } }, `Zmiana ${sh}`),
        ...[]));
      const cnt = days.map((_, d) => R.obstOfDay(st.cells, d, sh).length);
      tbody.append(h('tr', { class: 'muted' }, h('td', {}, ''), h('td', {}, 'razem'), ...cnt.map((n) => h('td', { style: { textAlign: 'center' } }, n || ''))));
      for (let slot = 0; slot < R.SLOTS; slot++) {
        tbody.append(h('tr', {}, h('td', { class: 'muted', style: { textAlign: 'right', width: '24px' } }, slot + 1), h('td', {}, ''),
          ...days.map((iso, d) => {
            const key = R.cellKey(sh, slot, d), name = st.cells[key] || '';
            const inp = h('input', { type: 'text', value: name, disabled: !canWrite, title: why.get(key) || '', style: { width: '100%', boxSizing: 'border-box', padding: '2px 4px', border: bad.has(key) ? '2px solid #d32f2f' : '1px solid #ccc', ...nameStyle(name) } });
            inp.setAttribute('list', 'rap-people');
            inp.addEventListener('change', () => { const v = inp.value.trim(); if (v) st.cells[key] = v; else delete st.cells[key]; st.cellsDirty = true; track('o:' + st.monday); Object.assign(inp.style, nameStyle(v)); saveBtn.textContent = '💾 Zapisz *'; });
            inp.addEventListener('keydown', (e) => {
              const move = e.key === 'ArrowDown' || e.key === 'Enter' ? [0, 1] : e.key === 'ArrowUp' ? [0, -1] : null;
              if (!move) return; e.preventDefault();
              const inputs = [...body.querySelectorAll('table.rap-obst input')], i = inputs.indexOf(inp), cols = 7, t = inputs[i + move[1] * cols];
              if (t) t.focus();
            });
            return h('td', { style: { padding: '1px', minWidth: '120px' } }, inp);
          })));
      }
    }
    const week = h('table', { class: 'rap-obst t', style: { borderCollapse: 'collapse', fontSize: '12px' } },
      h('thead', { style: { position: 'sticky', top: 0, zIndex: 3, background: '#fff' } }, h('tr', {}, h('th', {}, ''), h('th', {}, ''), ...days.map((iso, d) => h('th', { title: R.plDate(iso) }, `${R.DAY_NAMES[d]} ${iso.slice(8, 10)}.${iso.slice(5, 7)}`)))), tbody);
    // panel Grafik tygodnia
    const gp = st.gr.people.filter((p) => days.some((iso) => (st.gr.codes[p.id] || {})[iso]))
      .sort((a, b) => String(a.place || '~').localeCompare(String(b.place || '~'), 'pl') || a.name.localeCompare(b.name, 'pl'));
    const inObst = new Set(Object.values(st.cells).map((n) => n.trim().toLowerCase()));
    const gridPanel = h('div', { class: 'panel', style: { minWidth: '330px', maxHeight: '100%', overflow: 'auto', fontSize: '11px' } },
      h('b', {}, 'Grafik tego tygodnia'), h('div', { class: 'muted' }, 'Kody z Grafiku; kursywa = nie ma w obstawie.'),
      h('table', { class: 't', style: { borderCollapse: 'collapse', marginTop: '4px' } },
        h('thead', {}, h('tr', {}, h('th', {}, 'Pracownik'), ...days.map((iso, d) => h('th', {}, R.DAY_SHORT[d])))),
        h('tbody', {}, ...gp.map((p) => h('tr', {}, h('td', { style: { ...nameStyle(p.name), fontStyle: inObst.has(p.name.toLowerCase()) ? 'normal' : 'italic', whiteSpace: 'nowrap' } }, `${p.name}${p.place ? ' · ' + p.place : ''}`),
          ...days.map((iso) => { const c = (st.gr.codes[p.id] || {})[iso] || ''; const cs = F.cellStyle ? F.cellStyle(c, iso, {}) : null; return h('td', { style: { textAlign: 'center', background: cs ? cs.bg : '', color: cs ? cs.color : '' } }, c); }))))));
    body.append(h('div', { class: 'row', style: { gap: '8px', marginBottom: '6px', flexWrap: 'wrap', alignItems: 'center' } }, weekBar(() => loadWeek()), suggestBtn, saveBtn,
      h('button', { class: 'btn small', onclick: async () => { if (st.cellsDirty && !(await confirmBox('Wczytać z bazy?', 'Niezapisane zmiany obstawy tego tygodnia zostaną odrzucone.', 'Wczytaj'))) return; loadWeek(true); }, title: 'Wczytaj zapisaną obstawę z bazy (odrzuca niezapisane zmiany tego tygodnia)' }, 'Wczytaj'),
      st.obstDirty.size ? h('span', { style: { color: '#b45309' } }, `● niezapisane tygodnie: ${[...st.obstDirty].sort().map((m) => R.plDate(m).slice(0, 5)).join(', ')}`) : null,
      !grafikKnown ? h('span', { class: 'muted' }, 'Grafik nie obejmuje tego tygodnia – obstawa pokazywana tylko z bazy.') : null,
      conflicts.length ? h('span', { style: { color: '#d32f2f' } }, `⚠ ${conflicts.length} pozycji niezgodnych z Grafikiem (czerwona ramka, podpowiedź po najechaniu)`) : h('span', { class: 'muted' }, st.grReady ? '' : 'Wczytywanie Grafiku…')),
      h('div', { style: { display: 'flex', gap: '10px', alignItems: 'flex-start' } }, h('div', { style: { flex: 1, overflow: 'auto' } }, week), gridPanel));
  }

  // ============================== KARTY PRACY ==============================
  async function ensureDay(iso) {
    if (st.cards[iso]) return;
    try { st.cards[iso] = await loadDay(iso); } catch (e) { st.cards[iso] = {}; toast('Nie wczytano karty ' + R.plDate(iso) + ': ' + (e.message || e), true); }
    const wk = R.weekStart(iso);
    if (!st.obstWeeks[wk]) { try { st.obstWeeks[wk] = await loadObst(wk); } catch { st.obstWeeks[wk] = {}; } }
  }
  const saveDays = () => lsSet('rap.days', st.days);
  /** Do bazy idą tylko wiersze z treścią (bez pustych operacji i pustych wierszy). */
  /** Obsada dnia zapisuje się razem z kartą (nazwisko w każdym wierszu), żeby historia nie zależała od obstawy ani Grafiku. */
  const withNames = (iso, card) => { R.applyObstNames(card, st.obstWeeks[R.weekStart(iso)] || {}, R.dayIndex(iso)); return card; };   // karta idzie za obstawą (poza nazwiskami wpisanymi ręcznie)
  /**
   * Po zapisie obstawy tygodnia [monday]: pracownicy w kartach pracy tego tygodnia aktualizują się sami. Karta zapisana w bazie (bez niezapisanych zmian) –
   * od razu zapis; karta z niezapisanymi zmianami – zmiana w pamięci (zapisze się z kartą). Dni bez karty biorą obsadę z obstawy przy otwarciu.
   */
  async function syncCardsFromObst(monday) {
    const cells = st.obstWeeks[monday] || {}, saved = [], pending = [], kept = [];
    for (const iso of R.weekDays(monday)) {
      try {
        const inMem = !!st.cards[iso], card = inMem ? st.cards[iso] : await loadDay(iso);
        if (!inMem && !Object.keys(card).length) continue;
        const r = R.applyObstNames(card, cells, R.dayIndex(iso));
        kept.push(...r.kept.map((n) => `${R.plDate(iso).slice(0, 5)} ${n}`));
        if (!r.changed) continue;
        if (inMem && st.dirty.has(iso)) { pending.push(iso); continue; }
        await saveDay(iso, withKeys(iso, pruneCard(card)), me());
        if (inMem) st.dirty.delete(iso);
        saved.push(iso);
      } catch (e) { toast('Nie zaktualizowano karty ' + R.plDate(iso) + ': ' + (e.message || e), true); }
    }
    const msg = [saved.length ? `Pracownicy zaktualizowani w kartach pracy: ${saved.map((x) => R.plDate(x).slice(0, 5)).join(', ')}` : '',
      pending.length ? `karty z niezapisanymi zmianami (${pending.map((x) => R.plDate(x).slice(0, 5)).join(', ')}) – zapisz je` : '',
      kept.length ? `bez zmiany (są wpisy, a w obstawie brak osoby): ${kept.slice(0, 6).join(', ')}${kept.length > 6 ? ' …' : ''}` : ''].filter(Boolean).join(' · ');
    if (msg) toast(msg);
  }
  /** Do bazy idzie numer operacji w tygodniu (lp ZT-baza) przy każdej operacji: pole `k` (np. PO_5.11004). */
  const withKeys = (iso, rows) => {
    const d = R.dayIndex(iso);
    for (const [key, row] of Object.entries(rows)) {
      const m = /^(I{1,3})_(\d+)$/.exec(key); if (!m) continue;
      (row.ops || []).forEach((o, i) => { if (o) R.packOp(o); if (o && (o.t || o.c || o.h)) o.k = R.ztKey(d, m[1], Number(m[2]), i + 1); else if (o) delete o.k; });   // ## z opisu → pole s (komis operacji); masa zostaje w opisie jako „@@…” (bez osobnego pola w bazie)
    }
    return rows;
  };
  const pruneCard = (card) => {
    const out = {};
    for (const [k, row] of Object.entries(card)) {
      const full = (o) => o && (String(o.t || '').trim() || String(o.c || '').trim() || String(o.h ?? '').trim());
      let last = (row.ops || []).length - 1; while (last >= 0 && !full(row.ops[last])) last--;
      const ops = (row.ops || []).slice(0, last + 1).map((o) => (full(o) ? { ...o } : { t: '', c: '', h: '' }));   // puste operacje w środku zostają – numer operacji (1–4) nie może się przesunąć
      const n = String(row.n || '').trim();
      if (ops.length || String(row.g ?? '').trim() || String(row.ng ?? '').trim() || n) out[k] = { ops, g: row.g ?? '', ng: row.ng ?? '', mb: row.mb ?? '', n, ...(row.nm ? { nm: true } : {}), ...(row.hm ? { hm: true } : {}) };   // nm – nazwisko wpisane ręcznie (nie idzie za obstawą)
    }
    return out;
  };
  // ---------- zakładki dni na dole (jak w arkuszu): tydzień albo miesiąc wokół dnia wybranego w kalendarzu ----------
  const anchor = () => st.anchor || (st.anchor = st.days[0] || today());
  const rangeDays = () => {
    const a = anchor();
    if (st.scope === 'month') { const ym = a.slice(0, 7), n = new Date(Date.UTC(+a.slice(0, 4), +a.slice(5, 7), 0)).getUTCDate(); return Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`); }
    return R.weekDays(R.weekStart(a));
  };
  // kolory jak nagłówki dni w Grafiku: sobota niebieska, niedziela i święta czerwone (cała zakładka), dni powszednie zostają zielone (kolor krawędzi)
  const tabLook = (iso) => {
    const hs = F.headerStyle(iso, st.holidays.has(iso));
    return hs.bg === '#ffffff' ? { edge: '#43a047', bg: null, color: '#222' } : { edge: hs.bg, bg: hs.bg, color: hs.color };
  };
  function drawStrip() {
    clear(strip);
    for (const iso of rangeDays()) {
      const on = st.days.includes(iso), dirty = st.dirty.has(iso), look = tabLook(iso);
      const b = h('button', { class: 'rap-tab', title: `${R.DAY_NAMES[R.dayIndex(iso)]} – klik: pokaż ten dzień, Ctrl / Shift + klik: dodaj / zdejmij dzień pod spodem`,
        style: { border: 'none', borderBottom: `4px solid ${look.edge}`, background: look.bg || (on ? '#fff' : '#dcdcdc'), color: look.color, padding: '5px 12px', fontSize: '12px', fontWeight: on ? 700 : 400, cursor: 'pointer', borderRadius: '0 0 4px 4px', margin: '2px 1px 0', opacity: look.bg && !on ? 0.72 : 1, outline: on && look.bg ? '2px solid #222' : 'none', outlineOffset: '-2px', boxShadow: on && !look.bg ? '0 -2px 0 #fff inset' : 'none' },
        onclick: async (e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey) {
            if (on) { if (st.days.length === 1) return; if (dirty && !(await confirmBox('Zdjąć dzień?', 'Karta ' + R.plDate(iso) + ' ma niezapisane zmiany (zostaną w pamięci).', 'Zdejmij'))) return; st.days = st.days.filter((x) => x !== iso); }
            else st.days = [...st.days, iso].sort();
          } else { st.days = [iso]; st.anchor = iso; }
          saveDays(); drawKarty();
        } }, (dirty ? '● ' : '') + R.plDate(iso));
      strip.append(b);
    }
    const act = strip.querySelector('.rap-tab[style*="font-weight: 700"]'); if (act) act.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }
  async function drawKarty() {
    clear(body); body.append(h('p', { class: 'muted' }, 'Wczytywanie…'));
    await Promise.all(st.days.map(ensureDay));
    await Promise.all([...new Set(st.days.flatMap((x) => [R.addDays(x, -1), R.addDays(x, 1)]))].map(ensureDay));   // sąsiednie dni – godziny nocne „$$N” z III zmiany przechodzą na następny dzień
    if (!Object.keys(st.komis).length) st.komis = await loadKomisMap();
    clear(body);
    const add = h('input', { type: 'date', value: anchor(), title: 'Dzień z kalendarza – pokazuje jego kartę i ustawia zakres zakładek na dole', onchange: () => { if (add.value) { st.anchor = add.value; st.days = [add.value]; saveDays(); drawKarty(); } } });
    const go = (n) => { st.anchor = R.addDays(anchor(), n); st.days = [st.anchor]; saveDays(); drawKarty(); };
    const viewBtn = (k, l) => h('button', { class: 'btn small' + (st.view === k ? ' primary' : ''), title: k === 'sheet' ? 'Jeden wiersz na pracownika: komisy i godziny w kolumnach Komis 1–4 / k1–k4 (jak arkusz dnia)' : 'Każda operacja w osobnym wierszu: opis, komis obciążony i godziny; przepracowane łączone na pracownika', onclick: () => { st.view = k; lsSet('rap.view', k); drawKarty(); } }, l);
    const scopeBtn = (k, l) => h('button', { class: 'btn small' + (st.scope === k ? ' primary' : ''), title: k === 'week' ? 'Zakładki dni tygodnia wybranego dnia' : 'Zakładki wszystkich dni miesiąca wybranego dnia', onclick: () => { st.scope = k; lsSet('rap.scope', k); drawKarty(); } }, l);
    body.append(h('div', { class: 'row m-tools rap-ctl', style: { gap: '8px', marginBottom: '6px', alignItems: 'center', flexWrap: 'wrap' } }, h('b', {}, 'Dzień:'),
      h('button', { class: 'btn small', onclick: () => go(-1) }, '◀'), add, h('button', { class: 'btn small', onclick: () => go(1) }, '▶'),
      h('b', { style: { marginLeft: '8px' } }, 'Widok:'), viewBtn('sheet', 'Arkusz (poziomy)'), viewBtn('ops', 'Operacje pod sobą'), colorsBtn(drawKarty),
      h('b', { style: { marginLeft: '8px' } }, 'Zakładki:'), scopeBtn('week', 'Tydzień'), scopeBtn('month', 'Miesiąc'),
      h('button', { class: 'btn small', title: 'Dodaje dzień z kalendarza pod już pokazanymi (do porównania)', onclick: () => { if (add.value && !st.days.includes(add.value)) { st.days.push(add.value); saveDays(); drawKarty(); } else if (add.value) toast('Ten dzień jest już na ekranie'); } }, '+ Dodaj dzień poniżej'),
      h('button', { class: 'btn small', onclick: () => { const last = st.days[st.days.length - 1] || today(); const n = R.addDays(last, 1); if (!st.days.includes(n)) { st.days.push(n); saveDays(); drawKarty(); } } }, '+ Następny dzień'),
      h('span', { class: 'muted rap-hint' }, 'Dni leżą jedna pod drugą – do porównania i korekty. Obsadę bierze się z obstawy tygodnia. Godz/Ngodz liczą się same: sobota, niedziela, święto – nadgodziny (odrabianie: „$$W” w opisie operacji); dzień roboczy – do 8 h zwykłych na osobę, reszta nadgodziny. Godziny nocne po północy na III zmianie (np. start 4:00) liczone do następnego dnia: „$$N” w opisie operacji – wliczą się do 8 h następnego dnia, nadwyżka to nadgodziny. Ręczny wpis w Godz/Ngodz wyłącza automat dla wiersza (wyczyść oba pola, żeby wrócił).')));
    drawStrip();
    for (const iso of st.days) body.append(dayBlock(iso));
  }
  function dayBlock(iso) {
    const card = st.cards[iso] = st.cards[iso] || {}, wk = R.weekStart(iso), d = R.dayIndex(iso), cells = st.obstWeeks[wk] || {};
    const dirty = st.dirty.has(iso);
    seed('c:' + iso);
    const mark = () => { st.dirty.add(iso); saveBtn.textContent = '💾 Zapisz dzień *'; track('c:' + iso); };
    const saveBtn = h('button', { class: 'btn small primary', disabled: !canWrite, onclick: async () => {
      try { await saveDay(iso, withKeys(iso, pruneCard(withNames(iso, card))), me()); st.dirty.delete(iso); toast('Zapisano kartę ' + R.plDate(iso)); saveBtn.textContent = '💾 Zapisz dzień'; } catch (e) { toast('Nie zapisano: ' + (e.message || e), true); } } }, dirty ? '💾 Zapisz dzień *' : '💾 Zapisz dzień');
    const copyBtn = h('button', { class: 'btn small', disabled: !canCopyDay, title: 'Kopiuje operacje z poprzedniego dnia (te same pozycje obstawy)', onclick: async () => {
      const prev = R.addDays(iso, -1); await ensureDay(prev);
      const src = st.cards[prev] || {}; let n = 0;
      const copied = new Set();
      for (const [k, row] of Object.entries(src)) { if (!card[k]) { card[k] = JSON.parse(JSON.stringify({ ops: row.ops || [], g: '', ng: '', mb: row.mb || '', n: row.nm ? row.n || '' : '', ...(row.nm ? { nm: true } : {}) })); copied.add(k); n++; } }
      R.autoHours(card, cells, iso, st.holidays, { force: copied, prev: prevDay(iso) });   // Godz/Ngodz na nowo – inny dzień może być wolny
      mark(); toast(`Skopiowano ${n} wierszy z ${R.plDate(prev)}`); const old = box; const nb = dayBlock(iso); old.replaceWith(nb); } }, 'Kopiuj z poprzedniego dnia');
    const closeBtn = h('button', { class: 'btn small', onclick: async () => {
      if (st.dirty.has(iso) && !(await confirmBox('Zamknąć dzień?', 'Karta ' + R.plDate(iso) + ' ma niezapisane zmiany.', 'Zamknij bez zapisu'))) return;
      st.dirty.delete(iso); delete st.cards[iso]; st.days = st.days.filter((x) => x !== iso); saveDays(); drawKarty(); } }, '✕');
    const hasNames = Object.keys(cells).some((k) => k.endsWith('_' + d));
    const box = h('div', { class: 'panel', style: { marginBottom: '10px' } },
      h('div', { class: 'row', style: { gap: '8px', alignItems: 'center' } }, h('b', { style: { fontSize: '14px' } }, `${R.DAY_NAMES[d]} ${R.plDate(iso)}`), cardView ? null : saveBtn, cardView ? null : copyBtn, h('span', { class: 'grow' }), closeBtn),
      hasNames ? null : h('p', { style: { color: '#b45309' } }, cardView ? 'Brak obstawy tego tygodnia.' : 'Brak obstawy tego tygodnia – wpisz ją w zakładce Obstawa (albo wpisz nazwiska poniżej ręcznie).'),
      ...(() => { const base = { n: 0 }; return R.SHIFTS.map((sh) => (st.view === 'ops' ? shiftTableV : shiftTable)(iso, sh, card, cells, d, mark, base)); })());
    box.classList.add('rap-card'); box.dataset.iso = iso;
    return box;
  }
  /**
   * Karta pracy zmiany – szata jak arkusz dnia: A lp. | B Nazwisko i Imię | C Komis | D Operacja (do 4 linii „1. … 2. …”) | E–H Komis 1–4 |
   * I–L k1–k4 (godziny komisowe) | M Godz | N Ngodz | O Mistrz/bryg | P Zapis madar. Jeden wiersz na pracownika; godz + nadg ≤ 8 na zmianę.
   * Edycja jak w Excelu: Enter / strzałki – w dół i w górę, Tab – w prawo, wklejanie bloku z Excela / Arkuszy, zaznaczanie całej treści po wejściu w komórkę.
   */
  const GREY = '#d9d9d9';
  const nameStyleGrey = () => ({});
  const COLW = [34, 190, 92, 380, 82, 82, 82, 82, 36, 36, 36, 36, 46, 46];
  const um = () => new Set(((st.cfg && st.cfg.umyslowi) || R.UMYSLOWI_DEFAULT).map((x) => x.trim().toLowerCase()));
  const parseD = (txt, row) => {   // linie „n. opis” → opisy operacji; linia bez numeru zajmuje kolejne wolne miejsce
    const out = []; let next = 0;
    for (const line of String(txt).split('\n')) {
      if (!line.trim()) continue;
      const m = /^\s*([1-4])\s*\.\s*(.*)$/.exec(line);
      const i = m ? Number(m[1]) - 1 : Math.min(3, next); out[i] = (m ? m[2] : line.trim()); next = i + 1;
    }
    const ops = row.ops || [];
    for (let i = 0; i < R.MAX_OPS; i++) { const o = ops[i] || (ops[i] = R.emptyOp()); o.t = (out[i] || '').trim(); delete o.s; delete o.m; R.splitCodes(o); }
    row.ops = ops;
  };
  // opis w widoku arkusza: stanowisko i masa operacji pokazane jako kody „##… @@…” (wpisane tak w opisie – po zatwierdzeniu trafiają do osobnych pól)
  const dText = (row) => (row.ops || []).map((o, i) => (o && (o.t || o.c || o.h || o.s || o.m) ? `${i + 1}. ${R.opText(o)}` : '')).filter(Boolean).join('\n');
  // Godz / Ngodz automatycznie (R.autoHours): dzień wolny → nadgodziny (chyba że „$$W” – odrabianie), dzień roboczy → do 8 h zwykłych na dzień, reszta nadgodziny.
  // Ręczny wpis w Godz/Ngodz wyłącza automat dla wiersza (hm); wyczyszczenie obu pól włącza go z powrotem. Zwraca klucze wierszy zmienionych przez automat.
  const hNum = (v) => Number(String(v ?? '').replace(',', '.')) || 0;
  const prevDay = (iso) => { const p = R.addDays(iso, -1); return st.cards[p] ? { card: st.cards[p], cells: st.obstWeeks[R.weekStart(p)] || {} } : null; };
  function autoRow(at, row, before) {
    if (!at || row.hm) return [];
    const g = String(row.g ?? '').trim(), ng = String(row.ng ?? '').trim();
    if ((g || ng) && Math.abs(hNum(g) + hNum(ng) - before) > 1e-9) { row.hm = true; return []; }   // wpisane ręcznie przed tą wersją
    const name = R.rowName(row, at.fromObst), ch = R.autoHours(at.card, at.cells, at.iso, st.holidays, { force: new Set([at.key]), only: name, prev: prevDay(at.iso) });
    if (/^III_/.test(at.key)) setTimeout(() => nightToNext(at.iso, name), 0);   // zmiana III („$$N”) – przelicz następny dzień
    return ch;
  }
  /** Godziny nocne „$$N” z III zmiany dnia [iso] wliczają się do normy następnego dnia – przelicza tam Godz/Ngodz tej osoby; dzień zmieniony, a niepokazany – dopisuje go pod spodem. */
  async function nightToNext(iso, name) {
    const next = R.addDays(iso, 1); await ensureDay(next);
    const card = st.cards[next]; if (!card || !name) return;
    seed('c:' + next);
    const ch = R.autoHours(card, st.obstWeeks[R.weekStart(next)] || {}, next, st.holidays, { only: name, prev: prevDay(next) });
    if (!ch.length) return;
    st.dirty.add(next); track('c:' + next);
    const el2 = [...body.querySelectorAll('.rap-card')].find((x) => x.dataset.iso === next);
    if (el2) el2.replaceWith(dayBlock(next));
    else if (st.tab === 'karty') { st.days.push(next); saveDays(); body.append(dayBlock(next)); }
    toast(`Godziny nocne ($$N) – przeliczono Godz/Ngodz ${name} w dniu ${R.plDate(next)}; zapisz ten dzień`);
  }
  function paintHours(cardEl, card, keys) {   // odświeża Godz/Ngodz wierszy zmienionych przez automat (także na innych zmianach tego dnia)
    if (!cardEl) return;
    for (const k of keys) for (const f of ['g', 'ng']) for (const el2 of cardEl.querySelectorAll(`[data-k="${k}"][data-hv="${f}"]`)) if (document.activeElement !== el2) el2.value = (card[k] || {})[f] ?? '';
  }
  function setCellText(row, col, text, fromObst, at = null) {   // wspólny zapis komórki (wpisanie i wklejanie); at = { iso, card, cells, key, fromObst } – automat godzin
    const t = String(text ?? '').trim(), ops = row.ops = row.ops || [];
    const op = (i) => ops[i] || (ops[i] = R.emptyOp());
    const sum = () => ops.reduce((a, o) => a + (Number(String((o && o.h) || '').replace(',', '.')) || 0), 0), before = sum();
    if (col === 1) { if (t === fromObst) { row.n = ''; delete row.nm; } else { row.n = t; row.nm = true; } }   // inne niż w obstawie – nazwisko ręczne
    else if (col === 3) parseD(text, row);
    else if (col >= 4 && col <= 7) op(col - 4).c = t;
    else if (col >= 8 && col <= 11) op(col - 8).h = t;
    else if (col === 12) row.g = t; else if (col === 13) row.ng = t; else if (col === 14) row.mb = t;
    if (col === 12 || col === 13) {
      if (String(row.g ?? '').trim() || String(row.ng ?? '').trim()) { row.hm = true; return []; }
      delete row.hm; return autoRow(at, row, 0);
    }
    if (col === 3 || (col >= 8 && col <= 11)) return autoRow(at, row, before);
    return [];
  }
  function shiftTable(iso, sh, card, cells, d, mark, base = { n: 0 }) {
    const slots = [];
    for (let s = 0; s < R.SLOTS; s++) if (cells[R.cellKey(sh, s, d)] || (card[R.rowKey(sh, s)] || {}).n || (card[R.rowKey(sh, s)] || {}).ops?.some((o) => o && (o.t || o.c || o.h))) slots.push(s);
    const lead = R.obstOfDay(cells, d, sh).map((x) => x.name).filter((n) => um().has(n.toLowerCase())).pop() || '';
    const rerender = () => { if (tbl.isConnected) tbl.replaceWith(shiftTable(iso, sh, card, cells, d, mark, { n: base.n - slots.length })); };
    const th = (t, o = {}) => h('th', { style: { border: '1px solid #8c8c8c', background: '#fff', fontWeight: 400, padding: '2px 4px', fontSize: '11px', ...(o.style || {}) }, colspan: o.colspan, rowspan: o.rowspan }, t);
    const head = [
      h('tr', {}, th('lp.'), th('Nazwisko i Imię', { style: { background: GREY } }), th('Komis', { style: { background: GREY } }), th('Operacja technologiczna- czynność', { style: { textAlign: 'left' } }),
        th('Komisy obciążone', { colspan: 4 }), th('Godz komisowe', { colspan: 4 }), th('Przepracowane', { colspan: 2 })),
      h('tr', {}, th('.'), th('Nazwa firmy', { style: { background: GREY } }), th('Obciążający', { style: { background: GREY } }), th('Opis zdarzeń remonty maszyn, wypadki, awarie', { style: { textAlign: 'left' } }),
        ...[1, 2, 3, 4].map((i) => th('Komis ' + i)), ...[1, 2, 3, 4].map((i) => th('k' + i)), th('Godz'), th('Ngodz'))];
    const cellBox = { border: '1px solid #b7b7b7', padding: 0, verticalAlign: 'bottom' };
    const inputStyle = (extra = {}) => ({ width: '100%', boxSizing: 'border-box', border: 'none', background: 'transparent', padding: '2px 4px', font: 'inherit', fontSize: '12px', outline: 'none', ...extra });
    const trs = slots.map((slot, ri) => {
      const key = R.rowKey(sh, slot), row = card[key] = card[key] || R.emptyRow(); row.ops = row.ops || [];
      const fromObst = cells[R.cellKey(sh, slot, d)] || '', name = R.rowName(row, fromObst), v = R.validateRow(row);
      const isUm = um().has(name.trim().toLowerCase());
      const ctl = { els: {}, komisTd: null, statusTd: null };
      const refreshRow = () => {   // po zmianie komórki: przelicza resztę wiersza w miejscu (bez utraty fokusu)
        const ops2 = row.ops || [], val = { 1: R.rowName(row, fromObst), 3: dText(row), 12: row.g ?? '', 13: row.ng ?? '', 14: row.mb ?? '' };
        for (let i = 0; i < 4; i++) { val[4 + i] = (ops2[i] && ops2[i].c) || ''; val[8 + i] = (ops2[i] && ops2[i].h) || ''; }
        for (const [c, el2] of Object.entries(ctl.els)) if (document.activeElement !== el2 && String(el2.value) !== String(val[c])) el2.value = val[c];
        const a3 = ctl.els[3]; if (a3) a3.rows = Math.max(1, ops2.filter((x) => x && (x.t || x.c || x.h)).length);
        const nm = R.rowName(row, fromObst), vv = R.validateRow(row), u2 = um().has(nm.trim().toLowerCase());
        ctl.komisTd.textContent = komisOf(nm); Object.assign(ctl.els[1].style, nameStyleGrey());
        const bad = !u2 && !vv.empty && !vv.ok; ctl.els[1].style.boxShadow = bad ? 'inset 4px 0 0 #d32f2f' : ''; ctl.els[1].title = bad ? vv.errs.join('\n') : '';   // wiersz do poprawy: czerwony pasek na nazwisku
      };
      const mk = (col, value, o = {}) => {
        const inp = o.area ? h('textarea', { rows: Math.max(1, (row.ops || []).filter((x) => x && (x.t || x.c || x.h)).length), value, disabled: !canWrite, style: inputStyle({ resize: 'none', overflow: 'hidden', lineHeight: '1.25', ...o.style }) })
          : h('input', { type: 'text', value, disabled: !canWrite, style: inputStyle({ textAlign: o.center ? 'center' : 'left', ...o.style }) });
        inp.dataset.c = col; inp.dataset.r = ri; inp.dataset.sh = sh; ctl.els[col] = inp;
        if (col === 12 || col === 13) { inp.dataset.k = key; inp.dataset.hv = col === 12 ? 'g' : 'ng'; }
        if (col === 1) inp.setAttribute('list', 'rap-people');
        if (col >= 4 && col <= 7) attachKomis(inp);   // komisy obciążone: podpowiedzi i opis ze słownika zleceń (Kierownik)
        inp.addEventListener('focus', () => { try { inp.select(); } catch { /* ignoruj */ } });
        inp.addEventListener('change', () => { const ch = setCellText(row, col, inp.value, fromObst, { iso, card, cells, key, fromObst }); mark(); refreshRow(); paintHours(inp.closest('.rap-card'), card, ch); });
        inp.addEventListener('keydown', (e) => {
          const area = o.area; if (e.key === 'Enter' && area && (e.shiftKey || e.altKey)) return;   // nowa linia w opisie operacji
          const dir = e.key === 'Enter' ? (e.shiftKey ? -1 : 1) : e.key === 'ArrowDown' && !area ? 1 : e.key === 'ArrowUp' && !area ? -1 : 0;
          if (!dir) return; e.preventDefault(); inp.dispatchEvent(new Event('change'));
          const all = [...body.querySelectorAll(`[data-sh="${sh}"][data-c="${col}"]`)].filter((x) => x.closest('.rap-card') === inp.closest('.rap-card'));
          const t = all[all.indexOf(inp) + dir]; if (t) t.focus();
        });
        inp.addEventListener('paste', (e) => {   // blok z Excela / Arkuszy Google: rozlewa się w prawo i w dół od aktywnej komórki
          const txt = (e.clipboardData || window.clipboardData).getData('text'); if (!/[\t\n]/.test(txt.replace(/\n$/, ''))) return;
          e.preventDefault(); const block = parseTsv(txt);
          block.forEach((cells2, dr) => { const sl = slots[ri + dr]; if (sl === undefined) return; const k2 = R.rowKey(sh, sl), r2 = card[k2] = card[k2] || R.emptyRow(); r2.ops = r2.ops || [];
            const fo = cells[R.cellKey(sh, sl, d)] || '';
            cells2.forEach((t2, dc) => { const c2 = col + dc; if (c2 <= 13 && c2 !== 2) setCellText(r2, c2, t2, fo, { iso, card, cells, key: k2, fromObst: fo }); }); });
          mark(); const cardEl = tbl.closest('.rap-card'); if (cardEl) cardEl.replaceWith(dayBlock(iso)); else rerender();   // automat godzin mógł zmienić też inne zmiany dnia
        });
        return inp;
      };
      base.n++;
      const status = isUm ? 'Nie wpisywac do madar' : v.empty ? '' : v.ok ? '' : '1';
      const ops = row.ops;
      const trEl = h('tr', {},
        h('td', { style: { ...cellBox, textAlign: 'center', fontSize: '12px' } }, String(base.n).padStart(2, '0') + '.'),
        h('td', { style: { ...cellBox, background: GREY, ...(st.colors ? nameStyle(name) : {}) } }, mk(1, name, { style: { fontWeight: 600, ...(st.colors && nameStyle(name).color ? { color: nameStyle(name).color } : {}) } })),
        (ctl.komisTd = h('td', { style: { ...cellBox, background: GREY, textAlign: 'center', fontSize: '12px', ...(st.colors ? stStyle(komisStation(komisOf(name), name)) || {} : {}) } }, komisOf(name))),
        h('td', { style: cellBox }, mk(3, dText(row), { area: true })),
        ...[0, 1, 2, 3].map((i) => { const sty = st.colors && ops[i] && (ops[i].t || ops[i].c || ops[i].h) ? stStyle(komisStation(R.opCodes(R.opText(ops[i]), komisOf(name)).stan, name)) : null;   // 🎨 – stanowisko komisu obciążającego operacji (## w opisie)
          return h('td', { style: { ...cellBox, ...(sty || {}) } }, mk(4 + i, (ops[i] && ops[i].c) || '', { center: true, style: sty ? { color: sty.color } : {} })); }),
        ...[0, 1, 2, 3].map((i) => h('td', { style: cellBox }, mk(8 + i, (ops[i] && ops[i].h) || '', { center: true }))),
        h('td', { style: cellBox }, mk(12, row.g ?? '', { center: true })), h('td', { style: cellBox }, mk(13, row.ng ?? '', { center: true })));
      ctl.statusTd = h('td', {});   // kolumny „Zapis systemu” nie ma – stan wiersza widać na nazwisku (czerwony pasek i podpowiedź)
      refreshRow();
      return trEl;
    });
    const addRow = canWrite ? h('button', { class: 'btn small', onclick: () => { let s = 0; while (s < R.SLOTS && slots.includes(s)) s++; if (s >= R.SLOTS) return; card[R.rowKey(sh, s)] = { ops: [], g: '', ng: '', mb: '', n: ' ' }; mark(); rerender(); } }, '+ pracownik') : null;
    const tbl = h('div', { style: { margin: '8px 0', overflowX: 'auto' } },
      h('div', { class: 'row', style: { gap: '18px', alignItems: 'center', fontWeight: 700, background: '#e8f0e0', padding: '3px 6px', border: '1px solid #8c8c8c', minWidth: COLW.reduce((a, b) => a + b, 0) + 'px' } },
        'KARTA PRACY', h('span', {}, 'Kierownik/Mistrz/Brygadzista: ', lead), h('span', { class: 'grow' }), `Zmiana ${sh} - ${R.plDate(iso)}`, addRow),
      slots.length ? h('table', { class: 'rap-sheet', style: { borderCollapse: 'collapse', tableLayout: 'fixed', width: COLW.reduce((a, b) => a + b, 0) + 'px' } },
        h('colgroup', {}, ...COLW.map((w) => h('col', { style: { width: w + 'px' } }))), h('thead', {}, ...head), h('tbody', {}, ...trs)) : h('p', { class: 'muted' }, 'Brak osób na tej zmianie.'));
    return tbl;
  }

  /**
   * Widok „operacje pod sobą” (jak karta z drugiego arkusza): każdy pracownik to blok wierszy – po jednym na operację (opis „n. …”, komis obciążony, godziny),
   * a lp., nazwisko, komis i przepracowane (Godz, Ngodz, Mistrz) łączone na cały blok. Te same dane co w widoku arkusza; pierwsza kolumna – numer operacji w tygodniu (lp ZT).
   */
  function shiftTableV(iso, sh, card, cells, d, mark, base = { n: 0 }) {
    const slots = [];
    for (let s0 = 0; s0 < R.SLOTS; s0++) if (cells[R.cellKey(sh, s0, d)] || (card[R.rowKey(sh, s0)] || {}).n || (card[R.rowKey(sh, s0)] || {}).ops?.some((o) => o && (o.t || o.c || o.h))) slots.push(s0);
    const lead = R.obstOfDay(cells, d, sh).map((x) => x.name).filter((n) => um().has(n.toLowerCase())).pop() || '';
    const rerender = (focusSel) => { if (!tbl.isConnected) return; const nt = shiftTableV(iso, sh, card, cells, d, mark, { n: base.n - slots.length }); tbl.replaceWith(nt); if (focusSel) { const f = nt.querySelector(focusSel); if (f) f.focus(); } };
    const th = (t, o = {}) => h('th', { style: { border: '1px solid #8c8c8c', background: '#fff', fontWeight: 400, padding: '2px 4px', fontSize: '11px', ...(o.style || {}) }, colspan: o.colspan, rowspan: o.rowspan }, t);
    const COLV = [34, 180, 96, 330, 70, 90, 40, 46, 46];
    const head = [
      h('tr', {}, th('lp.', { rowspan: 2 }), th('Nazwisko i Imię', { rowspan: 2, style: { background: GREY } }), th('Komis', { rowspan: 2, style: { background: GREY } }), th('Operacja technologiczna- czynność', { style: { textAlign: 'left' } }),
        th('Masa', { rowspan: 2 }), th('Komis obciążony', { rowspan: 2 }), th('godz.', { rowspan: 2 }), th('Przepracowane', { colspan: 2 })),
      h('tr', {}, th('Opis zdarzeń remonty maszyn, wypadki, awarie', { style: { textAlign: 'left' } }), th('Godz'), th('Ngodz'))];
    const cb = { border: '1px solid #b7b7b7', padding: 0, verticalAlign: 'middle' };
    const inS = (extra = {}) => ({ width: '100%', boxSizing: 'border-box', border: 'none', background: 'transparent', padding: '3px 4px', font: 'inherit', fontSize: '12px', outline: 'none', ...extra });
    const sum = (ops) => ops.reduce((a, x) => a + (Number(String((x && x.h) || '').replace(',', '.')) || 0), 0);
    // wierszy tyle, ile operacji – kolejny pojawia się dopiero po Alt+Enter w komórce operacji (row._show – liczba wierszy wymuszona przez Alt+Enter, nie zapisuje się w bazie)
    const rowsNeeded = (row) => { let l = row.ops.length - 1; while (l >= 0 && !(row.ops[l] && (row.ops[l].t || row.ops[l].c || row.ops[l].h))) l--; return Math.min(R.MAX_OPS, Math.max(1, l + 1, row._show || 0)); };
    const trs = [];
    slots.forEach((slot, ri) => {
      const key = R.rowKey(sh, slot), row = card[key] = card[key] || R.emptyRow(); row.ops = row.ops || [];
      const fromObst = cells[R.cellKey(sh, slot, d)] || '', name = R.rowName(row, fromObst), isUm = um().has(name.trim().toLowerCase());
      const kStd = komisOf(name);
      for (const o0 of row.ops) R.splitCodes(o0);   // stare wpisy z kodami ##/@@ w opisie – pokazane w kolumnach Komis (osobno dla każdej operacji) / Masa (do bazy przy zapisie dnia)
      const nShow = rowsNeeded(row), v = R.validateRow(row);
      base.n++;
      let nameEl = null;
      const refreshStatus = () => { const vv = R.validateRow(row), bad = !isUm && !vv.empty && !vv.ok; if (nameEl) { nameEl.style.boxShadow = bad ? 'inset 4px 0 0 #d32f2f' : ''; nameEl.title = bad ? vv.errs.join('\n') : ''; } };   // wiersz do poprawy: czerwony pasek na nazwisku
      const personInp = (col, value, extra = {}) => {
        const inp = h('input', { type: 'text', value, disabled: !canWrite, style: inS({ textAlign: 'center', ...extra }) }); inp.dataset.r = ri; inp.dataset.sh = sh; inp.dataset.v = col;
        if (col === 'g' || col === 'ng') { inp.dataset.k = key; inp.dataset.hv = col; }
        if (col === 'n') nameEl = inp;
        inp.addEventListener('focus', () => { try { inp.select(); } catch { /* ignoruj */ } });
        inp.addEventListener('change', () => {
          let ch = [];
          if (col === 'n') { const t = inp.value.trim(); if (t === fromObst) { row.n = ''; delete row.nm; } else { row.n = t; row.nm = true; } }
          else ch = setCellText(row, col === 'g' ? 12 : col === 'ng' ? 13 : 14, inp.value, fromObst, { iso, card, cells, key, fromObst });
          mark(); refreshStatus(); paintHours(inp.closest('.rap-card'), card, ch);
        });
        return inp;
      };
      for (let i = 0; i < nShow; i++) {
        const o = row.ops[i] || (row.ops[i] = R.emptyOp());
        const field = (f, extra = {}) => {
          const inp = h('input', { type: 'text', value: f === 't' ? (o.t || o.c || o.h ? `${i + 1}. ${o.t || ''}` : '') : o[f] ?? '', placeholder: f === 't' ? `${i + 1}. opis` : '', disabled: !canWrite, style: inS(extra) });
          inp.dataset.o = `${ri}-${i}-${f}`; inp.dataset.sh = sh;
          if (f === 'c') attachKomis(inp);   // komis obciążony: podpowiedzi i opis ze słownika zleceń (Kierownik)
          inp.addEventListener('focus', () => { try { inp.select(); } catch { /* ignoruj */ } });
          inp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && e.altKey) {   // Alt+Enter: nowa linia operacji = kolejny wiersz z danymi przy pracowniku
              e.preventDefault(); inp.dispatchEvent(new Event('change'));
              if (nShow < R.MAX_OPS) { row._show = nShow + 1; rerender(`[data-o="${ri}-${nShow}-t"]`); } else toast('Najwyżej 4 operacje na pracownika');
              return;
            }
            if (e.key !== 'Enter' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; e.preventDefault(); inp.dispatchEvent(new Event('change'));
            const all = [...tbl.querySelectorAll(`[data-o$="-${f}"]`)], t2 = all[all.indexOf(inp) + (e.key === 'ArrowUp' || e.shiftKey ? -1 : 1)]; if (t2) t2.focus();
          });
          inp.addEventListener('change', () => {
            const before = sum(row.ops);
            let moved = false;
            if (f === 't') { o.t = inp.value.replace(/^\s*[1-4]\s*\.\s*/, '').trim(); moved = R.splitCodes(o); } else o[f] = inp.value.trim();
            if (moved) { mark(); rerender(`[data-o="${ri}-${i}-t"]`); return; }   // kody ##/@@ wpisane w opisie przeszły do kolumn Komis / Masa
            if (f === 'h' || f === 't') paintHours(inp.closest('.rap-card'), card, autoRow({ iso, card, cells, key, fromObst }, row, before));
            mark(); refreshStatus();
            if (rowsNeeded(row) !== nShow) rerender(`[data-o="${ri}-${Math.min(i, rowsNeeded(row) - 1)}-${f}"]`);
          });
          return inp;
        };
        const komisInp = (o, i) => {   // komis per operacja: pokazuje standardowy albo nadpisany (pole s); wpis równy standardowemu czyści nadpisanie
          const shown = () => { if (!o.s) return kStd; const x = R.opCodes('##' + o.s, kStd).stan; return x.startsWith('##') ? o.s : x; };
          const inp = h('input', { type: 'text', value: shown(), disabled: !canWrite, style: inS({ textAlign: 'center', fontWeight: o.s ? 600 : 400 }) });
          inp.dataset.o = `${ri}-${i}-s`; inp.dataset.sh = sh;
          attachKomis(inp, { markUnknown: false, resolve: (t) => R.opCodes('##' + t.replace(/^##\s*/, ''), kStd).stan,
            baseTitle: `Komis (stanowisko) obciążający tę operację – standardowy pracownika: ${kStd || '—'}. Wpisz końcówkę (np. 22) albo pełny numer; puste = standardowy.` });
          inp.addEventListener('focus', () => { try { inp.select(); } catch { /* ignoruj */ } });
          inp.addEventListener('keydown', (e) => { if (e.key !== 'Enter' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; e.preventDefault(); inp.dispatchEvent(new Event('change'));
            const all = [...tbl.querySelectorAll('[data-o$="-s"]')], t2 = all[all.indexOf(inp) + (e.key === 'ArrowUp' || e.shiftKey ? -1 : 1)]; if (t2) t2.focus(); });
          inp.addEventListener('change', () => {
            const v = inp.value.trim().replace(/^##\s*/, ''); o.s = !v || v === kStd || R.opCodes('##' + v, kStd).stan === kStd ? '' : v;
            if (!o.s) delete o.s; inp.value = shown(); inp.style.fontWeight = o.s ? 600 : 400; paintOp(o, inp.parentNode, inp.closest('tr')); mark();
          });
          return inp;
        };
        // kolor komórek operacji: z 🎨 – stanowisko komisu obciążającego, bez – żółte podświetlenie komisu innego niż standardowy
        const paintOp = (o, kTd, tr) => {
          const stan = o.s ? R.opCodes('##' + o.s, kStd).stan : kStd, sty = st.colors ? stStyle(komisStation(stan, name)) : null;
          if (kTd) { kTd.style.background = sty ? sty.background : o.s ? '#fff3cd' : GREY; kTd.style.color = sty ? sty.color : ''; }
          const tTd = tr && tr.querySelector('[data-o$="-t"]')?.parentNode; if (tTd) { tTd.style.background = sty ? sty.background : ''; tTd.style.color = sty ? sty.color : ''; }
          for (const x of [kTd, tTd]) for (const inp2 of (x ? x.querySelectorAll('input') : [])) inp2.style.color = sty ? sty.color : '';
        };
        const tds = [];   // numer operacji w tygodniu (lp) jest ukryty – widać go w Zestawieniu i zapisuje w bazie
        if (i === 0) tds.push(h('td', { rowspan: nShow, style: { ...cb, textAlign: 'center', fontSize: '12px' } }, String(base.n).padStart(2, '0') + '.'),
          h('td', { rowspan: nShow, style: { ...cb, background: GREY, ...(st.colors ? nameStyle(name) : {}) } }, personInp('n', name, { textAlign: 'left', fontWeight: 600, ...(st.colors && nameStyle(name).color ? { color: nameStyle(name).color } : {}) })));
        tds.push(h('td', { style: { ...cb, background: o.s ? '#fff3cd' : GREY }, title: `Komis (stanowisko) obciążający tę operację – standardowy pracownika: ${kStd || '—'}. Wpisz końcówkę (np. 22) albo pełny numer, żeby obciążyć inne stanowisko (dawny kod ##); puste = standardowy.` }, komisInp(o, i)));
        tds.push(h('td', { style: cb }, field('t')),
          h('td', { style: cb, title: 'Masa elementu (kod @@), ślusarze: 2' }, field('m', { textAlign: 'center' })), h('td', { style: cb }, field('c', { textAlign: 'center' })), h('td', { style: cb }, field('h', { textAlign: 'center' })));
        if (i === 0) tds.push(h('td', { rowspan: nShow, style: cb }, personInp('g', row.g ?? '')), h('td', { rowspan: nShow, style: cb }, personInp('ng', row.ng ?? '')));
        const trOp = h('tr', { style: i === 0 ? { borderTop: '2px solid #666' } : {} }, ...tds); trs.push(trOp);
        paintOp(o, trOp.querySelector('[data-o$="-s"]').parentNode, trOp);
      }
      refreshStatus();
    });
    const addRow = canWrite ? h('button', { class: 'btn small', onclick: () => { let s0 = 0; while (s0 < R.SLOTS && slots.includes(s0)) s0++; if (s0 >= R.SLOTS) return; card[R.rowKey(sh, s0)] = { ops: [], g: '', ng: '', mb: '', n: ' ' }; mark(); rerender(); } }, '+ pracownik') : null;
    const W = COLV.reduce((a, b) => a + b, 0);
    const tbl = h('div', { style: { margin: '8px 0', overflowX: 'auto' } },
      h('div', { class: 'row', style: { gap: '18px', alignItems: 'center', fontWeight: 700, background: '#e8f0e0', padding: '3px 6px', border: '1px solid #8c8c8c', minWidth: W + 'px' } },
        'KARTA PRACY', h('span', {}, 'Kierownik/Mistrz/Brygadzista: ', lead), h('span', { class: 'grow' }), `Zmiana ${sh} - ${R.plDate(iso)}`, addRow),
      slots.length ? h('table', { class: 'rap-sheet rap-sheet-v', style: { borderCollapse: 'collapse', tableLayout: 'fixed', width: W + 'px' } },
        h('colgroup', {}, ...COLV.map((w) => h('col', { style: { width: w + 'px' } }))), h('thead', {}, ...head), h('tbody', {}, ...trs)) : h('p', { class: 'muted' }, 'Brak osób na tej zmianie.'));
    return tbl;
  }

  // ============================== ZESTAWIENIE ==============================
  // stare karty: kody ##/@@ wpisane w opisach operacji → osobne pola stanowisko / masa (zapis w bazie dla dni wczytanego miesiąca)
  async function loadMonth() {
    const [y, m] = st.zest.month.split('-').map(Number), n = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const isos = Array.from({ length: n }, (_, i) => `${st.zest.month}-${String(i + 1).padStart(2, '0')}`);
    toast('Wczytywanie miesiąca…'); st.zest.loaded = false; drawZest();
    try {
      st.cards = { ...st.cards }; const cards = withMemory(await loadDays(isos), isos); const weeks = [...new Set(isos.map(R.weekStart))];
      await Promise.all(weeks.map(async (w) => { if (!st.obstWeeks[w]) st.obstWeeks[w] = await loadObst(w); }));
      if (!Object.keys(st.komis).length) st.komis = await loadKomisMap();
      st.zest.cards = cards; st.zest.rows = R.flattenZt(cards, st.obstWeeks, komisOf);
      st.zest.todo = [];
      for (const [iso, c] of Object.entries(cards)) for (const sh of R.SHIFTS) for (let s = 0; s < R.SLOTS; s++) {
        const row = (c.rows || {})[R.rowKey(sh, s)]; if (!row) continue; const v = R.validateRow(row);
        const name = R.rowName(row, (st.obstWeeks[R.weekStart(iso)] || {})[R.cellKey(sh, s, R.dayIndex(iso))]);
        if (!v.ok && !v.empty) st.zest.todo.push({ iso, sh, name, errs: v.errs });
      }
      st.zest.loaded = true;
    } catch (e) { toast('Nie wczytano: ' + (e.message || e), true); st.zest.loaded = false; }
    drawZest();
  }
  // ----- kolumny ZT: filtry i sortowanie jak w Excelu (okno kolumny: A→Z, wybór wartości, zakres dat) -----
  const ZCOLS = [
    { key: 'lp', title: 'lp' }, { key: 'date', title: 'data', isDate: true }, { key: 'shift', title: 'zm.' }, { key: 'poz', title: 'poz' }, { key: 'name', title: 'Pracownik' }, { key: 'komis', title: 'Komis PO' },
    { key: 'op', title: 'operacja' }, { key: 'masa', title: 'masa' }, { key: 'konto', title: 'konto' }, { key: 'h', title: 'h' }, { key: 'nadg', title: 'nadg.' },
  ];
  const zval = (r, c) => (c.key === 'date' ? R.plDate(r.date) : c.key === 'lp' ? r.lp : c.key === 'nadg' ? (r.nadg ? String(r.nadg) : '') : String(r[c.key] ?? ''));
  const zFiltered = () => {
    const z = st.zest, q = (z.q || '').toLowerCase();
    let rows = visibleRows(z.rows || [], ZCOLS, z.filters, zval);
    if (q) rows = rows.filter((r) => [r.name, r.konto, r.op, r.komis].some((x) => String(x).toLowerCase().includes(q)));
    return z.sorts.length ? sortRows(rows, ZCOLS, z.sorts, zval) : rows;
  };
  function exportXlsx(rows) {
    const head = ['lp', 'data', 'zmiana', 'poz', 'Pracownik', 'Komis PO', 'operacja', 'masa', 'konto (komis obciążony)', 'h', 'nadgodziny'].map((v) => ({ v, style: { bold: true, bg: '#d9d9d9' } }));
    const data = rows.map((r) => { const c = R.dayColor(r.date, st.holidays); return [{ v: r.lp, style: { bg: c.bg, color: c.color } }, { v: R.plDate(r.date), style: { bg: c.bg, color: c.color } }, r.shift, r.poz, r.name, r.komis, r.op, r.masa ?? '', r.konto, r.h, r.nadg || '']; });
    const xl = buildXlsx({ name: 'ZT', rows: [head, ...data], colWidths: [13, 11, 7, 5, 22, 12, 40, 10, 20, 6, 10], freeze: { row: 1, col: 0 } });
    window.zks.saveFile(`ZT_${st.zest.month}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', toBase64(xl)).then((ok) => ok && toast('Zapisano zestawienie'));
  }
  // kolumny tabeli do maila (linie ZT): wartość jak w tabeli, right – do prawej
  const MAIL_COLS = [
    { key: 'date', title: 'data', isDate: true, val: (r) => R.plDate(r.date) }, { key: 'shift', title: 'zm.', val: (r) => r.shift }, { key: 'poz', title: 'poz', val: (r) => r.poz },
    { key: 'name', title: 'Pracownik', val: (r) => r.name }, { key: 'komis', title: 'Komis PO', val: (r) => r.komis }, { key: 'op', title: 'operacja', val: (r) => r.op },
    { key: 'masa', title: 'masa', right: true, val: (r) => r.masa ?? '' }, { key: 'konto', title: 'konto', val: (r) => r.konto },
    { key: 'h', title: 'h', right: true, val: (r) => r.h }, { key: 'nadg', title: 'nadg.', right: true, val: (r) => r.nadg || '' },
  ];
  /** Tabela do wklejenia w mailu / Excelu: HTML z obramowaniem i kolorami dat (inline) + ten sam tekst z tabulatorami. */
  function mailTable(rows, mode, by, opts = {}) {
    const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const td = (t, o = {}) => `<td style="border:1px solid #999;padding:2px 6px;font:12px Calibri,Arial,sans-serif;${o.bg ? `background:${o.bg};color:${o.color || '#000'};` : ''}${o.right ? 'text-align:right;' : ''}">${esc(t)}</td>`;
    const th = (t) => `<th style="border:1px solid #999;padding:2px 6px;font:bold 12px Calibri,Arial,sans-serif;background:#d9d9d9;text-align:left">${esc(t)}</th>`;
    let head, body2, tsv;
    if (mode === 'sums') {
      const sums = R.summarize(rows, by), label = { konto: 'komis obciążony', pracownik: 'pracownik', dzień: 'data', zmiana: 'zmiana' }[by];
      head = [label, 'godz.', 'nadg.', 'linii']; body2 = sums.map((x) => [by === 'dzień' ? R.plDate(x.key) : x.key, x.h, x.nadg || '', x.n]);
      const cell = (x, i, row) => td(x, { right: i > 0, ...(by === 'dzień' && i === 0 ? (() => { const c = R.dayColor(sums.find((s) => R.plDate(s.key) === row[0]).key, st.holidays); return { bg: c.bg, color: c.color }; })() : {}) });
      return { html: `<table style="border-collapse:collapse">${`<tr>${head.map(th).join('')}</tr>`}${body2.map((r) => `<tr>${r.map((x, i) => cell(x, i, r)).join('')}</tr>`).join('')}</table>`, tsv: [head, ...body2].map((r) => r.join('\t')).join('\n') };
    }
    // linie ZT: wybrane kolumny (bez kodu lp PO_x.nnnnn – w mailu zbędny); [opts.cf] – podgląd w oknie: ▾ filtru przy nagłówkach (nie trafia do schowka)
    const cols = MAIL_COLS.filter((c) => !opts.cols || opts.cols.includes(c.key));
    head = cols.map((c) => c.title);
    body2 = rows.map((r) => cols.map((c) => c.val(r)));
    tsv = [head, ...body2].map((r) => r.map((x) => String(x).replace(/[\t\n]/g, ' ')).join('\t')).join('\n');
    const trs = rows.map((r, i) => { const c = R.dayColor(r.date, st.holidays), b = body2[i]; return `<tr>${b.map((x, k) => td(x, { right: !!cols[k].right, ...(cols[k].key === 'date' ? { bg: c.bg, color: c.color } : {}) })).join('')}</tr>`; });
    const hth = (c) => opts.cf ? th(c.title).replace('</th>', ` <span data-mcf="${c.key}" title="Filtr kolumny" style="cursor:pointer;padding:0 3px;${opts.cf[c.key] ? 'color:#c00;font-weight:bold' : 'color:#555'}">▾</span></th>`) : th(c.title);
    return { html: `<table style="border-collapse:collapse"><tr>${cols.map(hth).join('')}</tr>${trs.join('')}</table>`, tsv };
  }
  function mailDialog() {
    const z = st.zest; let mode = 'lines';
    const mf = {};   // filtry kolumn tylko tego okna (na liniach widocznych po filtrach zestawienia)
    let chosen = null; try { chosen = JSON.parse(localStorage.getItem('zt-mail-cols') || 'null'); } catch { chosen = null; }
    if (!Array.isArray(chosen) || !chosen.length) chosen = MAIL_COLS.map((c) => c.key);
    const holder = h('div', { style: { maxHeight: '340px', overflow: 'auto', border: '1px solid #ccc', padding: '4px', background: '#fff', color: '#000' } });
    const info = h('div', { class: 'muted', style: { fontSize: '12px', margin: '4px 0' } });
    const mval = (r, c) => String(c.val(r) ?? '').trim();
    const lines = () => visibleRows(zFiltered(), MAIL_COLS, mf, mval);
    const nf = () => Object.keys(mf).length;
    const clearBtn = h('button', { class: 'btn small', onclick: () => { for (const k of Object.keys(mf)) delete mf[k]; render(); } });
    const render = () => {
      const r = lines(), t = mailTable(r, mode, z.by, { cols: chosen }), view = mode === 'lines' ? mailTable(r, mode, z.by, { cols: chosen, cf: mf }) : t;
      holder.innerHTML = view.html;
      info.textContent = `${mode === 'lines' ? r.length + ' linii' : 'sumy wg ' + z.by} – tabela ma obramowanie i kolory dat; wklej ją w mailu (Ctrl+V) albo prosto do Excela.${mode === 'lines' ? ' ▾ przy nagłówku – filtr kolumny (w skopiowanej tabeli go nie ma).' : ''}`;
      clearBtn.textContent = '✕ Filtry kolumn (' + nf() + ')'; clearBtn.style.display = nf() ? '' : 'none';
      colsBtn.style.display = mode === 'lines' ? '' : 'none';
      return t;
    };
    holder.addEventListener('click', (e) => {
      const k = e.target && e.target.dataset && e.target.dataset.mcf; if (!k) return;
      const col = MAIL_COLS.find((c) => c.key === k), base = zFiltered();
      columnFilterDialog({ title: col.title, noSort: true, dateRange: col.key === 'date', options: filterOptions(base, MAIL_COLS, mf, mval, col), activeFilter: mf[k],
        onApply: (f) => { if (f) mf[k] = f; else delete mf[k]; render(); } });
    });
    const colsBtn = h('button', { class: 'btn small', onclick: () => {
      const boxes = MAIL_COLS.map((c) => h('label', { style: { display: 'block', margin: '3px 0' } }, h('input', { type: 'checkbox', checked: chosen.includes(c.key), 'data-k': c.key }), ' ' + c.title));
      const cm = modal('Kolumny tabeli do maila', h('div', {}, ...boxes, h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: () => {
          const pick = boxes.map((b) => b.querySelector('input')).filter((i) => i.checked).map((i) => i.dataset.k);
          if (!pick.length) { toast('Zostaw co najmniej jedną kolumnę', true); return; }
          chosen = pick; try { localStorage.setItem('zt-mail-cols', JSON.stringify(chosen)); } catch { /* bez pamięci */ }
          cm.close(); render();
        } }, 'OK'), h('button', { class: 'btn', onclick: () => cm.close() }, 'Anuluj'))));
    } }, '☰ Kolumny');
    const radio = (k, l) => h('label', { style: { marginRight: '12px' } }, h('input', { type: 'radio', name: 'mt', checked: k === mode, onchange: () => { mode = k; render(); } }), ' ' + l);
    let cur = render();
    const copy = async () => {
      cur = render();
      try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([cur.html], { type: 'text/html' }), 'text/plain': new Blob([cur.tsv], { type: 'text/plain' }) })]); toast('Skopiowano tabelę – wklej ją w mailu'); return; } catch { /* zapasowo: kopia bez ▾ w ukrytym bloku */ }
      const tmp = h('div', { style: { position: 'fixed', left: '-9999px', top: '0' } }); tmp.innerHTML = cur.html; document.body.append(tmp);
      const range = document.createRange(); range.selectNodeContents(tmp); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
      const ok = document.execCommand('copy'); sel.removeAllRanges(); tmp.remove(); toast(ok ? 'Skopiowano tabelę – wklej ją w mailu' : 'Nie udało się skopiować', !ok);
    };
    const m = modal('Tabela do maila', h('div', {}, h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', flexWrap: 'wrap' } }, radio('lines', 'Linie ZT (widoczne po filtrach)'), radio('sums', 'Sumy (jak w oknie obok)'), h('span', { style: { flex: '1' } }), colsBtn, clearBtn), info, holder,
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: copy }, '📋 Kopiuj tabelę'), h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'))), { wide: true });
  }
  function zFilterDialog(col) {
    const z = st.zest;
    columnFilterDialog({ title: col.title, options: filterOptions(z.rows, ZCOLS, z.filters, zval, col), activeFilter: z.filters[col.key], activeSort: (z.sorts.find((x) => x.key === col.key) || {}).ascending, dateRange: !!col.isDate,
      onApply: (filter, sort) => { if (filter) z.filters[col.key] = filter; else delete z.filters[col.key]; z.sorts = z.sorts.filter((x) => x.key !== col.key); if (sort !== null && sort !== undefined) z.sorts.unshift({ key: col.key, ascending: sort }); drawZest(); } });
  }
  function drawZest() {
    clear(body);
    const z = st.zest, month = h('input', { type: 'month', value: z.month, onchange: () => { z.month = month.value; z.rows = null; z.loaded = false; z.filters = {}; z.sorts = []; drawZest(); } });
    body.append(h('div', { class: 'row', style: { gap: '8px', marginBottom: '6px', alignItems: 'center', flexWrap: 'wrap' } }, h('b', {}, 'Miesiąc:'), month,
      h('button', { class: 'btn small primary', onclick: loadMonth }, z.loaded ? '↻ Wczytaj ponownie' : 'Wczytaj miesiąc'),
      z.rows && canExport ? h('button', { class: 'btn small', onclick: () => exportXlsx(zFiltered()) }, '⬇ Excel (ZT)') : null,
      z.rows ? colorsBtn(drawZest) : null,
      z.rows && canExport ? h('button', { class: 'btn small', title: 'Tabela z obramowaniem i kolorami dat do skopiowania i wklejenia w mailu albo w Excelu', onclick: mailDialog }, '📧 Tabela do maila') : null,
      z.rows && (Object.keys(z.filters).length || z.sorts.length) ? h('button', { class: 'btn small', title: 'Usuń filtry i sortowanie kolumn', onclick: () => { z.filters = {}; z.sorts = []; drawZest(); } }, '🧹 Wyczyść filtry') : null,
      h('span', { class: 'muted' }, 'ZT = linie z kart pracy (jedna na operację); filtry kolumn jak w Excelu (▾ w nagłówku); „Do poprawy” = niekompletne wiersze (jak ZT-baza).')));
    if (!z.rows) { body.append(h('p', { class: 'muted' }, 'Wybierz miesiąc i kliknij „Wczytaj miesiąc”.')); return; }
    const q = h('input', { type: 'search', placeholder: 'Szukaj (pracownik, komis, operacja)…', value: z.q, style: { minWidth: '240px' }, oninput: () => { z.q = q.value; paint(); } });
    const by = h('select', { onchange: () => { z.by = by.value; paint(); } }, ...[['konto', 'wg komisu obciążonego'], ['pracownik', 'wg pracownika'], ['dzień', 'wg dnia'], ['zmiana', 'wg zmiany']].map(([k, l]) => h('option', { value: k, selected: z.by === k }, l)));
    const out = h('div', {});
    const dateTd = (iso, txt) => { const c = R.dayColor(iso, st.holidays); return h('td', { style: { background: c.bg, color: c.color, whiteSpace: 'nowrap' } }, txt); };
    const paint = () => {
      clear(out); const rows = zFiltered(), sums = R.summarize(rows, z.by), tot = sums.reduce((a, x) => [a[0] + x.h, a[1] + x.nadg], [0, 0]);
      const thf = (c) => { const f = z.filters[c.key], so = z.sorts.find((x) => x.key === c.key); return h('th', { style: { cursor: 'pointer', whiteSpace: 'nowrap', background: f ? '#ffb74d' : '' }, title: 'Filtr i sortowanie kolumny', onclick: () => zFilterDialog(c) }, c.title + (so ? (so.ascending ? ' ↑' : ' ↓') : '') + ' ▾'); };
      out.append(h('div', { style: { display: 'flex', gap: '12px', alignItems: 'flex-start', flexWrap: 'wrap' } },
        h('div', { class: 'panel' }, h('b', {}, `Zestawienie (${rows.length} linii): ${R.fmtH(tot[0]).replace(',00', '')} h, w tym nadgodziny ${R.fmtH(tot[1]).replace(',00', '')} h`), ' ', by,
          h('table', { class: 't', style: { borderCollapse: 'collapse', marginTop: '4px' } }, h('thead', {}, h('tr', {}, ...['', 'godz.', 'nadg.', 'linii'].map((x) => h('th', {}, x)))),
            h('tbody', {}, ...sums.map((x) => h('tr', {}, z.by === 'dzień' ? dateTd(x.key, R.plDate(x.key)) : h('td', { style: { ...(z.by === 'pracownik' ? nameStyle(x.key) : {}) } }, x.key), h('td', { style: { textAlign: 'right' } }, x.h), h('td', { style: { textAlign: 'right' } }, x.nadg || ''), h('td', { class: 'muted', style: { textAlign: 'right' } }, x.n)))))),
        z.todo && z.todo.length ? h('div', { class: 'panel', style: { maxWidth: '420px' } }, h('b', { style: { color: '#d32f2f' } }, `⚠ Do poprawy: ${z.todo.length}`),
          ...z.todo.slice(0, 60).map((t) => h('div', { style: { fontSize: '12px', cursor: 'pointer' }, title: 'Otwórz kartę tego dnia', onclick: () => { if (!st.days.includes(t.iso)) st.days.push(t.iso); st.tab = 'karty'; saveDays(); drawTabs(); show(); } }, `${R.plDate(t.iso)} ${t.sh} ${t.name || '?'}: ${t.errs[0]}`))) : null),
        h('div', { style: { overflow: 'auto', marginTop: '8px' } }, h('table', { class: 't', style: { borderCollapse: 'collapse', fontSize: '12px' } },
          h('thead', {}, h('tr', {}, ...ZCOLS.map(thf))),
          h('tbody', {}, ...rows.slice(0, 1500).map((r) => h('tr', {}, dateTd(r.date, r.lp), dateTd(r.date, R.plDate(r.date)), h('td', {}, r.shift), h('td', {}, r.poz), h('td', { style: nameStyle(r.name) }, r.name), h('td', { style: { ...(r.komis !== r.komisStd ? { background: '#fff3cd', fontWeight: 600 } : {}), ...(st.colors ? stStyle(komisStation(r.komis, r.name)) || {} : {}) }, title: r.komis !== r.komisStd ? `Stanowisko z karty pracy (##) – standardowo ${r.komisStd || '?'}` : '' }, r.komis), h('td', {}, r.op), h('td', { style: { textAlign: 'right' } }, r.masa === '' || r.masa == null ? '' : String(r.masa)), h('td', {}, r.konto), h('td', { style: { textAlign: 'right' } }, r.h), h('td', { style: { textAlign: 'right' } }, r.nadg || '')))))),
        rows.length > 1500 ? h('p', { class: 'muted' }, `Pokazano 1500 z ${rows.length} linii – pełna lista w pliku Excel.`) : null);
    };
    body.append(h('div', { style: { marginBottom: '6px' } }, q), out); paint();
  }

  // ============================== ZEZWOLENIA ==============================
  // dni zezwolenia wybiera się dowolnie: dni tygodnia z paska + dowolne daty z kalendarza (także z innych tygodni)
  async function ensureZez(isos) {
    const z = st.zez, need = isos.filter((i) => !z.cards[i]);
    if (need.length) { const db = await loadDays(need); for (const i of need) z.cards[i] = db[i] || { rows: {} }; }
    for (const i of isos) if (st.cards[i] && st.dirty.has(i)) { const rows = pruneCard(st.cards[i]); if (Object.keys(rows).length) z.cards[i] = { rows }; }   // niezapisane / zaimportowane karty mają pierwszeństwo
    for (const w of new Set(isos.map(R.weekStart))) if (!st.obstWeeks[w]) { try { st.obstWeeks[w] = await loadObst(w); } catch { st.obstWeeks[w] = {}; } }
  }
  /** Ostatnio użyty numer rodzaju [kind] z ustawień (rap_cfg) – liczy się w roku, w którym go zapisano (stare wpisy bez roku – bieżący rok). */
  const cfgLast = (kind, year) => { const c = st.cfg || {}, y = Number(c['last' + kind + 'Year']) || new Date().getFullYear(); return y === Number(year) ? Number(c['last' + kind]) || 0 : 0; };
  const zYear = () => Number(String(st.zez.date || st.monday).slice(0, 4)) || new Date().getFullYear();
  async function loadList(force) {
    const z = st.zez;
    if (!z.list || force) { try { z.list = await loadPermits(); } catch (e) { z.list = null; toast('Nie wczytano rejestru zezwoleń: ' + (e.message || e) + (/permission/i.test(String(e.message)) ? ' – opublikuj nowe reguły Firestore (rap_zez).' : ''), true); } }
    return z.list || [];
  }
  /** Numer, który dostanie nowe zezwolenie: kolejny po największym w rejestrze i po „ostatnio użytym” – osobno dla R i U, w każdym roku od 1. */
  const suggestNumber = () => { const z = st.zez, y = zYear(); return R.formatPermitNumber(R.nextPermitNo(z.list || [], z.kind, y, cfgLast(z.kind, y)), z.kind, st.cfg.unit || 'PO', y); };
  function recalcPermit() {
    const z = st.zez, um = (st.cfg && st.cfg.umyslowi) || R.UMYSLOWI_DEFAULT;
    z.permit = R.permitItemsDays(z.cards, st.obstWeeks, [...z.dates], z.kind, { umyslowi: um }); z.edited = false;
    if (!z.dateTouched) { const f = [...z.dates].sort()[0]; z.date = f ? R.permitDate(f) : st.monday; }
    if (!z.numberTouched) z.number = suggestNumber();
  }
  async function buildPermit(auto = true) {
    const z = st.zez, week = R.weekDays(st.monday);
    try {
      st.cfg = await loadCfg();
      await loadList();
      await ensureZez([...new Set([...week, ...z.dates])]);
      const um = st.cfg.umyslowi || R.UMYSLOWI_DEFAULT;
      if (auto || !z.dates.size) z.dates = new Set(R.daysWithOvertime(z.cards, st.obstWeeks, week, z.kind, { umyslowi: um }));   // domyślnie dni tygodnia z nadgodzinami
      recalcPermit();
      z.err = '';
    } catch (e) { z.err = String(e.message || e); toast('Nie przygotowano zezwolenia: ' + z.err, true); z.permit = null; }
    drawZez();
  }
  async function toggleDay(iso) {
    const z = st.zez; if (z.dates.has(iso)) z.dates.delete(iso); else { z.dates.add(iso); await ensureZez([iso]); }
    recalcPermit(); drawZez();
  }
  /** Podpis treści zezwolenia – porównanie z zapisanym w rejestrze (niezapisane zmiany). */
  const permitSig = () => { const z = st.zez; return JSON.stringify([String(z.number || '').trim(), z.date || '', [...z.dates].sort(), z.permit]); };
  /** Nowe zezwolenie (zamknięcie otwartego z rejestru). */
  function newPermit() { const z = st.zez; z.open = null; z.savedSig = null; z.numberTouched = false; z.dateTouched = false; z.permit = null; z.editing = false; z.dates = new Set(); buildPermit(); }

  /**
   * Zapis zezwolenia w rejestrze (rap_zez): pełna treść (dni, pozycje, numer, data) – do ponownego otwarcia, poprawy i wydruku.
   * Numer zajęty przez inne zezwolenie – pytanie o zastąpienie. Ustawienia „ostatnio użyty numer” (R / U) idą w górę razem z zapisem.
   */
  // wynik: true – zapisano, null – przerwano (zły numer, rezygnacja), false – błąd bazy
  async function saveToRegister({ quiet = false } = {}) {
    const z = st.zez, pn = R.parsePermitNumber(z.number, zYear());
    if (!pn) { toast('Numer w formacie NR 076R/PO/2026', true); return null; }
    if (pn.kind !== z.kind) { toast(`Numer ${z.number} jest dla ${pn.kind === 'R' ? 'fizycznych (R)' : 'umysłowych (U)'}, a zezwolenie – dla ${z.kind === 'R' ? 'fizycznych (R)' : 'umysłowych (U)'}. Popraw numer albo rodzaj.`, true); return null; }
    const id = R.permitId(pn.year, pn.kind, pn.n), list = await loadList(true);
    const other = list.find((p) => p.id === id);
    if (other && id !== z.open && !other.imported) {   // numer zajęty przez inne zezwolenie z treścią – nadpisać może tylko GOD
      if (!isGod) { toast(`Numer ${other.number} jest już w rejestrze (zapisał ${other.by || '—'}). Zmień numer – nadpisać zezwolenie w rejestrze może GOD.`, true); return null; }
      if (!(await confirmBox('Nadpisanie zezwolenia', `Zezwolenie ${other.number} jest już w rejestrze (data ${other.date ? R.plDate(other.date) : '—'}, zapisał ${other.by || '—'}). Nadpisać je tym zezwoleniem? Poprzednia treść zostanie zastąpiona.`, 'Nadpisz'))) return null;
    }
    const data = { year: pn.year, kind: pn.kind, n: pn.n, number: z.number.trim(), unit: pn.unit, date: z.date || st.monday, dates: [...z.dates].sort(), permit: z.permit, place: (st.cfg && st.cfg.place) || 'Katowice', edited: !!z.edited, by: me(), at: Date.now() };
    try {
      await savePermit(id, data);
      if (z.open && z.open !== id) { const old = list.find((p) => p.id === z.open); if (old && await confirmBox('Zmieniono numer', `Zezwolenie zapisano pod nowym numerem ${data.number}. Usunąć z rejestru stary wpis ${old.number}?`, 'Usuń stary')) await deletePermit(z.open); }
      z.open = id; z.numberTouched = true; z.dateTouched = true; z.savedSig = permitSig();
      if (pn.n > cfgLast(pn.kind, pn.year)) { const cfg = { ...st.cfg, ['last' + pn.kind]: pn.n, ['last' + pn.kind + 'Year']: pn.year }; await saveCfg(cfg); st.cfg = cfg; }
      await loadList(true);
      if (!quiet) toast(`Zapisano w rejestrze: ${data.number}`);
      return true;
    } catch (e) { toast('Nie zapisano w rejestrze: ' + (e.message || e) + (/permission/i.test(String(e.message)) ? ' – opublikuj nowe reguły Firestore (rap_zez).' : ''), true); return false; }
  }
  /** Otwarcie zezwolenia z rejestru: treść taka, jak przy zapisie (poprawki ręczne też); zmiana dni liczy pozycje od nowa z kart pracy. */
  async function openPermit(p) {
    const z = st.zez;
    if (!p.permit) { toast(`${p.number} – numer uzupełniony bez treści (nie ma czego otworzyć).`, true); return; }
    st.cfg = await loadCfg().catch(() => st.cfg);
    z.open = p.id; z.kind = p.kind; z.number = p.number; z.date = p.date || ''; z.dates = new Set(p.dates || []); z.permit = p.permit; z.edited = !!p.edited;
    z.numberTouched = true; z.dateTouched = true; z.editing = false; z.savedSig = permitSig();
    const first = [...z.dates].sort()[0]; if (first) { st.monday = R.weekStart(first); lsSet('rap.week', st.monday); }
    drawZez();
    ensureZez([...z.dates]).catch(() => {});   // karty dni – do ewentualnej zmiany dni
  }

  /** Wydruk na drukarkę (okno drukowania systemu) albo zapis PDF – bez zapisu w rejestrze. */
  const printPermit = (html, name, pdf) => {
    if (!window.zks || !(pdf ? window.zks.printHtml : window.zks.printReport)) { toast('Drukowanie dostępne w aplikacji na komputerze.', true); return; }
    if (pdf) window.zks.printHtml(html, name); else window.zks.printReport(html, { landscape: false, pageSize: 'A4' });
  };
  /** Treść zapisanego zezwolenia jako strona do wydruku. */
  const savedHtml = (p) => R.permitHtml({ number: p.number, date: p.date || (p.dates || [])[0] || st.monday, unit: p.unit || (st.cfg && st.cfg.unit) || 'PO', kind: p.kind, permit: p.permit, place: p.place || (st.cfg && st.cfg.place) || 'Katowice' });
  /** Osoby na zezwoleniu (skład pracowników). */
  const permitPeople = (p) => [...new Set(((p.permit && p.permit.days) || []).flatMap((d) => d.items.map((it) => String(it.name || '').trim())).filter(Boolean))];
  /** Podgląd zapisanego zezwolenia (bez otwierania do edycji): skład pracowników, wydruk, PDF. */
  function previewPermit(p, onOpen) {
    const html = savedHtml(p), fr = h('iframe', { style: { width: '100%', height: '70vh', border: '1px solid #bbb', background: '#fff' } }); fr.srcdoc = html;
    const ppl = permitPeople(p);
    const m = modal(`Zezwolenie ${p.number}`, h('div', { style: { minWidth: '820px' } },
      h('div', { class: 'muted', style: { fontSize: '12px', marginBottom: '4px' } }, `Zapisał ${p.by || '—'}${p.at ? ', ' + new Date(p.at).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : ''}${p.editedBy ? ` · zmienił ${p.editedBy}` : ''} · godzin ${R.fmtH(p.permit.total)} · osób ${ppl.length}: ${ppl.join(', ') || '—'}`),
      fr, h('div', { class: 'row', style: { justifyContent: 'flex-end', gap: '6px', marginTop: '6px' } },
        h('button', { class: 'btn', onclick: () => printPermit(html, R.permitFileName(p.number, p.date || st.monday), false) }, '🖨 Drukuj'),
        h('button', { class: 'btn', onclick: () => printPermit(html, R.permitFileName(p.number, p.date || st.monday), true) }, '📄 PDF'),
        h('button', { class: 'btn primary', onclick: () => { m.close(); onOpen(); } }, 'Otwórz do poprawy'),
        h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'))), { wide: true });
  }
  /** GOD: zmiana wpisu rejestru – numer (przenosi wpis), data, uwaga. */
  function editEntry(p, done) {
    const num = h('input', { type: 'text', value: p.number || '', style: { width: '200px' } }), dt = h('input', { type: 'date', value: p.date || '' }), note = h('input', { type: 'text', value: p.note || '', style: { width: '320px' } });
    const m = modal(`Zmiana wpisu ${p.number}`, h('div', {},
      h('div', { class: 'row', style: { gap: '6px', alignItems: 'center', margin: '4px 0' } }, h('b', {}, 'Numer'), num, h('b', {}, 'Data'), dt),
      h('div', { class: 'row', style: { gap: '6px', alignItems: 'center', margin: '4px 0' } }, h('b', {}, 'Uwaga'), note),
      h('div', { class: 'muted', style: { fontSize: '11px' } }, 'Zmiana numeru przenosi wpis pod nowy numer (stary zwalnia się). Treść zezwolenia poprawiasz przyciskiem „Otwórz” i „💾 Zapisz w rejestrze”.'),
      h('div', { class: 'row', style: { justifyContent: 'flex-end', gap: '6px', marginTop: '8px' } },
        h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'),
        h('button', { class: 'btn primary', onclick: async () => {
          const pn = R.parsePermitNumber(num.value, Number(p.year) || zYear()); if (!pn) { toast('Numer w formacie NR 076R/PO/2026', true); return; }
          const id = R.permitId(pn.year, pn.kind, pn.n), list = await loadList(true), other = list.find((x) => x.id === id);
          if (other && id !== p.id && !(await confirmBox('Numer zajęty', `Numer ${other.number} jest już w rejestrze. Nadpisać tamten wpis?`, 'Nadpisz'))) return;
          const data = { ...p, year: pn.year, kind: pn.kind, n: pn.n, unit: pn.unit, number: num.value.trim(), date: dt.value || '', note: note.value.trim(), editedBy: me(), editedAt: Date.now() };
          delete data.id;
          try {
            await savePermit(id, data); if (id !== p.id) await deletePermit(p.id);
            if (st.zez.open === p.id) { st.zez.open = id; st.zez.number = data.number; st.zez.date = data.date; st.zez.savedSig = permitSig(); }
            await loadList(true); m.close(); toast('Zmieniono wpis ' + data.number); done();
          } catch (e) { toast('Nie zapisano: ' + (e.message || e), true); }
        } }, 'Zapisz zmianę'))));
  }
  /** GOD: nadpisanie wpisu rejestru treścią zezwolenia z ekranu (numer wpisu zostaje). */
  async function overwriteEntry(p, done) {
    const z = st.zez; if (!z.permit) return;
    if (!(await confirmBox('Nadpisanie zezwolenia', `Nadpisać ${p.number} zezwoleniem z ekranu (dni: ${[...z.dates].sort().map((i) => R.plDate(i).slice(0, 5)).join(', ') || '—'}, godzin ${R.fmtH(z.permit.total)})? Numer ${p.number} zostaje.`, 'Nadpisz'))) return;
    z.number = p.number; z.kind = p.kind; z.numberTouched = true; z.open = p.id;
    if (await saveToRegister({ quiet: true })) { toast('Nadpisano ' + p.number); done(); drawZez(); }
  }

  /** Okno „Rejestr zezwoleń”: lista wg roku i rodzaju, ostatnie numery i luki, otwieranie, usuwanie, uzupełnianie wcześniejszych numerów. */
  async function registerWindow() {
    const list0 = await loadList(true);
    const years = [...new Set([new Date().getFullYear(), ...list0.map((p) => Number(p.year))])].sort((a, b) => b - a);
    const f = { year: years[0], kind: '' };
    const yearSel = h('select', { onchange: () => { f.year = Number(yearSel.value); paint(); } }, ...years.map((y) => h('option', { value: y }, y)));
    const kindSel = h('select', { onchange: () => { f.kind = kindSel.value; paint(); } }, h('option', { value: '' }, 'Fizyczni i umysłowi'), h('option', { value: 'R' }, 'Fizyczni (R)'), h('option', { value: 'U' }, 'Umysłowi (U)'));
    const sum = h('div', { style: { margin: '6px 0', fontSize: '12px' } }), tbl = h('div', { style: { maxHeight: '55vh', overflow: 'auto' } });
    // uzupełnianie: rodzaj, rok, od – do, data i uwaga (np. „papierowe – segregator 2025”)
    const fk = h('select', {}, h('option', { value: 'R' }, 'R – fizyczni'), h('option', { value: 'U' }, 'U – umysłowi'));
    const fy = h('input', { type: 'number', value: new Date().getFullYear(), style: { width: '70px' } });
    const ff = h('input', { type: 'number', min: 1, value: 1, style: { width: '64px' } }), ft = h('input', { type: 'number', min: 1, style: { width: '64px' }, placeholder: 'do' });
    const fd = h('input', { type: 'date' }), fn = h('input', { type: 'text', placeholder: 'Uwaga (np. wydane na papierze)', style: { width: '210px' } });
    const fill = h('div', { class: 'panel', style: { marginTop: '8px', padding: '6px' } },
      h('b', {}, 'Uzupełnij wcześniejsze numery'), h('div', { class: 'muted', style: { fontSize: '11px', margin: '2px 0 4px' } }, 'Numery wydane poza programem (np. z arkusza): wpisy bez treści, tylko zajmują numer. Kolejne zezwolenie tego rodzaju dostanie następny numer. Istniejące numery są pomijane.'),
      h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', alignItems: 'center' } }, fk, 'rok', fy, 'od', ff, 'do', ft, 'data', fd, fn,
        h('button', { class: 'btn small primary', disabled: !canZez, onclick: async () => {
          const y = Number(fy.value), from = Number(ff.value), to = Number(ft.value || ff.value);
          if (!(y > 2000) || !(from > 0) || !(to > 0)) { toast('Podaj rok i numery od – do', true); return; }
          const add = R.fillPermitRange(await loadList(true), fk.value, y, from, to, (st.cfg && st.cfg.unit) || 'PO').map((p) => ({ ...p, date: fd.value || '', note: fn.value.trim(), by: me(), at: Date.now() }));
          if (!add.length) { toast('Wszystkie te numery są już w rejestrze (albo zakres ponad 1000).', true); return; }
          if (!(await confirmBox('Uzupełnienie rejestru', `Dodać ${add.length} numer(ów) ${fk.value} z roku ${y}: ${add[0].number}${add.length > 1 ? ' … ' + add[add.length - 1].number : ''}?`, 'Dodaj'))) return;
          try {
            await savePermits(add);
            const mx = Math.max(...add.map((p) => p.n));
            if (mx > cfgLast(fk.value, y)) { const cfg = { ...st.cfg, ['last' + fk.value]: mx, ['last' + fk.value + 'Year']: y }; await saveCfg(cfg); st.cfg = cfg; }
            await loadList(true); toast(`Dodano do rejestru: ${add.length}`);
            if (!years.includes(y)) { years.push(y); yearSel.append(h('option', { value: y }, y)); }
            f.year = y; yearSel.value = String(y); paint();
            if (!st.zez.numberTouched && st.zez.permit) { st.zez.number = suggestNumber(); drawZez(); }
          } catch (e) { toast('Nie zapisano: ' + (e.message || e), true); }
        } }, '＋ Dodaj do rejestru')));
    function paint() {
      const list = (st.zez.list || []).filter((p) => Number(p.year) === f.year && (!f.kind || p.kind === f.kind));
      clear(sum).append(...['R', 'U'].map((k) => {
        const n = R.nextPermitNo(st.zez.list || [], k, f.year, cfgLast(k, f.year)) - 1, gaps = R.permitGaps(st.zez.list || [], k, f.year);
        return h('div', {}, h('b', {}, k === 'R' ? 'Fizyczni (R): ' : 'Umysłowi (U): '), n ? `ostatni ${R.formatPermitNumber(n, k, (st.cfg && st.cfg.unit) || 'PO', f.year)}` : 'brak numerów', ` · następny ${R.formatPermitNumber(n + 1, k, (st.cfg && st.cfg.unit) || 'PO', f.year)}`,
          gaps.length ? h('span', { style: { color: '#b45309' } }, ` · brak w rejestrze: ${gaps.length > 20 ? gaps.slice(0, 20).join(', ') + ' …' : gaps.join(', ')}`) : null);
      }));
      const th = (t) => h('th', { style: { textAlign: 'left', padding: '2px 6px', position: 'sticky', top: 0, background: '#eee' } }, t);
      clear(tbl).append(list.length ? h('table', { class: 'grid', style: { borderCollapse: 'collapse', fontSize: '12px', width: '100%' } },
        h('tr', {}, th('Numer'), th('Data'), th('Dni'), th('Godz.'), th('Osoby'), th('Zapisał'), th('Kiedy'), th('')),
        ...list.map((p) => h('tr', { style: { borderTop: '1px solid #ddd', background: p.id === st.zez.open ? '#fff3cd' : '' } },
          h('td', { style: { padding: '2px 6px', fontWeight: 700 } }, p.number || R.formatPermitNumber(p.n, p.kind, p.unit, p.year)),
          h('td', { style: { padding: '2px 6px' } }, p.date ? R.plDate(p.date) : '—'),
          h('td', { style: { padding: '2px 6px' } }, p.imported ? h('i', { class: 'muted' }, 'uzupełniony' + (p.note ? ' – ' + p.note : '')) : (p.dates || []).map((i) => R.plDate(i).slice(0, 5)).join(', ')),
          h('td', { style: { padding: '2px 6px', textAlign: 'right' } }, p.permit ? R.fmtH(p.permit.total) : ''),
          h('td', { style: { padding: '2px 6px', maxWidth: '220px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: permitPeople(p).join('\n') }, p.permit ? `${permitPeople(p).length}: ${permitPeople(p).join(', ')}` : ''),
          h('td', { style: { padding: '2px 6px' } }, (p.by || '') + (p.editedBy ? ` (zm. ${p.editedBy})` : '')),
          h('td', { style: { padding: '2px 6px' } }, p.at ? new Date(p.at).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : ''),
          h('td', { style: { padding: '2px 6px', whiteSpace: 'nowrap' } },
            p.permit ? h('button', { class: 'btn small', title: 'Podgląd zapisanego zezwolenia: skład pracowników, wydruk, PDF', onclick: () => previewPermit(p, () => { m.close(); openPermit(p); }) }, '👁 Podgląd') : null, ' ',
            p.permit ? h('button', { class: 'btn small primary', onclick: () => { m.close(); openPermit(p); } }, 'Otwórz') : null, ' ',
            isGod ? h('button', { class: 'btn small', title: 'GOD: zmiana numeru, daty i uwagi wpisu', onclick: () => editEntry(p, paint) }, '✎ Zmień') : null, ' ',
            isGod && st.zez.permit && p.id !== st.zez.open ? h('button', { class: 'btn small', title: 'GOD: zastąp treść tego wpisu zezwoleniem z ekranu (numer zostaje)', onclick: async () => { await overwriteEntry(p, paint); m.close(); } }, '⤓ Nadpisz z ekranu') : null, ' ',
            h('button', { class: 'btn small danger', disabled: !canZez, onclick: async () => {
              if (!(await confirmBox('Usuń z rejestru', `Usunąć ${p.number} z rejestru? Numer znów będzie wolny.`, 'Usuń'))) return;
              try { await deletePermit(p.id); if (st.zez.open === p.id) st.zez.open = null; await loadList(true); paint(); toast('Usunięto ' + p.number); } catch (e) { toast('Nie usunięto: ' + (e.message || e), true); }
            } }, 'Usuń'))))) : h('p', { class: 'muted' }, 'Brak zezwoleń w rejestrze dla tego wyboru.'));
    }
    const m = modal('Rejestr zezwoleń', h('div', { style: { minWidth: '900px' } }, h('div', { class: 'row', style: { gap: '6px', alignItems: 'center' } }, 'Rok:', yearSel, kindSel,
      h('span', { class: 'muted', style: { fontSize: '11px' } }, 'Numeracja osobna dla fizycznych (R) i umysłowych (U), w każdym roku od 1.')), sum, tbl, fill,
      h('div', { class: 'row', style: { justifyContent: 'flex-end', marginTop: '6px' } }, h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'))), { wide: true });
    paint();
  }

  /** Edycja pozycji zezwolenia: okno godzin, nazwisko, opis i godziny; usunięcie i dodanie pozycji w dniu. */
  function itemsEditor(onChange) {
    const z = st.zez, box = h('div', { class: 'panel', style: { padding: '6px', marginBottom: '6px' } });
    const retotal = () => { z.permit.total = z.permit.days.reduce((a, d) => a + d.items.reduce((b, it) => b + (Number(String(it.h).replace(',', '.')) || 0), 0), 0); z.edited = true; onChange(); };
    const inp = (it, k, w) => h('input', { type: 'text', value: it[k] ?? '', style: { width: w, fontSize: '12px' }, oninput: (e) => { it[k] = k === 'h' ? (Number(e.target.value.replace(',', '.')) || 0) : e.target.value; retotal(); } });
    function paint() {
      clear(box).append(h('div', { class: 'muted', style: { fontSize: '11px', marginBottom: '4px' } }, 'Poprawki pozycji trafiają na wydruk i do rejestru. Zmiana dni albo „↻ Dni z nadgodzinami” liczy pozycje od nowa z kart pracy.'));
      for (const day of z.permit.days) {
        box.append(h('div', { style: { fontWeight: 700, marginTop: '4px' } }, `${day.name} ${R.plDate(day.iso)}`));
        day.items.forEach((it, i) => box.append(h('div', { class: 'row', style: { gap: '4px', margin: '1px 0' } }, inp(it, 'window', '90px'), inp(it, 'name', '170px'), inp(it, 'text', '560px'), inp(it, 'h', '50px'),
          h('button', { class: 'btn small danger', title: 'Usuń pozycję', onclick: () => { day.items.splice(i, 1); retotal(); paint(); } }, '✕'))));
        box.append(h('button', { class: 'btn small', onclick: () => { day.items.push({ window: '', name: '', text: '', h: 0 }); retotal(); paint(); } }, '＋ pozycja'));
      }
    }
    paint(); return box;
  }

  /**
   * Zezwolenia: tydzień, rodzaj (R / U), rejestr; dni tygodnia do zaznaczenia; numer, data, wydruk, zapis i poprawa pozycji; podgląd wydruku.
   * Zezwolenie liczy się samo z kart pracy (wejście w zakładkę, zmiana tygodnia, rodzaju albo dni) – bez osobnego przycisku.
   */
  function drawZez() {
    clear(body); const z = st.zez;
    if (!z.permit) {
      if (z.err && !z.building) { body.append(h('p', { class: 'err' }, 'Nie policzono zezwolenia: ' + z.err), h('button', { class: 'btn small primary', onclick: () => { z.err = ''; drawZez(); } }, '↻ Spróbuj ponownie')); return; }
      body.append(h('p', { class: 'muted' }, 'Liczenie zezwolenia z kart pracy…'));
      if (!z.building) { z.building = true; buildPermit(false).finally(() => { z.building = false; if (z.err && st.tab === 'zez') drawZez(); }); }
      return;
    }
    const big = { fontSize: '15px', fontWeight: 700, padding: '3px 6px' };
    const kind = h('select', { style: big, onchange: () => { z.kind = kind.value; z.numberTouched = false; z.permit = null; z.open = null; z.dates = new Set(); buildPermit(); } }, h('option', { value: 'R', selected: z.kind === 'R' }, 'Pracownicy fizyczni (R)'), h('option', { value: 'U', selected: z.kind === 'U' }, 'Pracownicy umysłowi (U)'));
    const regBtn = h('button', { class: 'btn small', title: 'Zapisane zezwolenia: otwieranie, poprawa, ponowny wydruk; uzupełnianie numerów wydanych wcześniej', onclick: () => registerWindow() }, '📂 Rejestr zezwoleń');
    body.append(h('div', { class: 'row', style: { gap: '10px', marginBottom: '6px', alignItems: 'center', flexWrap: 'wrap' } },
      weekBar(() => { z.permit = null; z.open = null; z.numberTouched = false; z.dateTouched = false; z.dates = new Set(); buildPermit(); }, { big: true }), kind, regBtn));
    // dni tygodnia: zaznaczony – na zezwoleniu; przygaszony – bez nadgodzin w kartach pracy (daty spoza tygodnia – tylko z otwartego zezwolenia)
    const week = R.weekDays(st.monday), extra = [...z.dates].filter((i) => !week.includes(i)).sort();
    const have = (i) => R.permitItemsDays(z.cards, st.obstWeeks, [i], z.kind, { onlyWithItems: true }).days.length > 0;
    const chip = (iso, label) => { const on = z.dates.has(iso), c = R.dayColor(iso, st.holidays); return h('button', { class: 'btn small' + (on ? ' primary' : ''), title: (have(iso) ? 'są nadgodziny' : 'brak nadgodzin w kartach') + ' – kliknij, by dodać / zdjąć dzień', style: { fontWeight: on ? 700 : 400, borderBottom: `4px solid ${c.bg}`, opacity: have(iso) || on ? 1 : 0.6 }, onclick: () => toggleDay(iso) }, (on ? '☑ ' : '☐ ') + label); };
    const dayRow = h('div', { class: 'row', style: { gap: '4px', marginBottom: '6px', alignItems: 'center', flexWrap: 'wrap' } },
      ...week.map((iso, d) => chip(iso, `${R.DAY_SHORT[d]} ${iso.slice(8, 10)}.${iso.slice(5, 7)}`)), ...extra.map((iso) => chip(iso, R.plDate(iso))));
    const used = () => { const pn = R.parsePermitNumber(z.number, zYear()); const o = pn && (z.list || []).find((p) => p.id === R.permitId(pn.year, pn.kind, pn.n)); return o && o.id !== z.open ? o : null; };
    const warn = h('span', { style: { color: '#c62828', fontSize: '12px', fontWeight: 700 } });
    const paintWarn = () => { const o = used(); warn.textContent = o ? `⚠ ${o.number} jest już w rejestrze${o.imported ? ' (uzupełniony)' : ''}` : ''; };
    const number = h('input', { type: 'text', value: z.number, style: { ...big, width: '190px' }, oninput: () => { z.number = number.value; z.numberTouched = true; paintWarn(); paintStatus(); frame.srcdoc = html(); } });
    const date = h('input', { type: 'date', value: z.date, style: big, onchange: () => { z.date = date.value; z.dateTouched = true; if (!z.numberTouched) { z.number = suggestNumber(); number.value = z.number; } paintWarn(); paintStatus(); frame.srcdoc = html(); } });
    const html = () => R.permitHtml({ number: z.number, date: z.date || st.monday, unit: (st.cfg && st.cfg.unit) || 'PO', kind: z.kind, permit: z.permit, place: (st.cfg && st.cfg.place) || 'Katowice' });
    const frame = h('iframe', { style: { width: '100%', height: '1100px', border: '1px solid #bbb', background: '#fff' } }); frame.srcdoc = html();
    const editBtn = h('button', { class: 'btn small' + (z.editing ? ' primary' : ''), disabled: !canZez, title: 'Poprawa pozycji zezwolenia (okno godzin, nazwisko, opis, godziny)', onclick: () => { z.editing = !z.editing; drawZez(); } }, '✎ Edytuj pozycje');
    const lbl = (t) => h('b', { style: { fontSize: '14px' } }, t);
    // stan zapisu: zapisane w rejestrze / niezapisane zmiany / jeszcze nie zapisane (wydruk i PDF nie zapisują)
    const saved = () => !!z.open && z.savedSig === permitSig();
    const status = h('span', { style: { fontSize: '12px', fontWeight: 700 } });
    const paintStatus = () => {
      const p = z.open && (z.list || []).find((x) => x.id === z.open);
      if (saved()) { status.style.color = '#2e7d32'; status.textContent = '✓ W rejestrze' + (p && p.at ? ` · ${new Date(p.at).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })}${p.by ? ', ' + p.by : ''}` : ''); }
      else if (z.open) { status.style.color = '#e65100'; status.textContent = '● Niezapisane zmiany – „💾 Zapisz w rejestrze”'; }
      else { status.style.color = '#777'; status.textContent = '○ Nie zapisane w rejestrze'; }
    };
    body.append(dayRow, h('div', { class: 'row', style: { gap: '8px', marginBottom: '6px', alignItems: 'center', flexWrap: 'wrap' } }, lbl('Numer:'), number, lbl('Data:'), date, warn,
      h('button', { class: 'btn small primary', disabled: !canZez, title: 'Zapisuje treść zezwolenia (numer, data, dni, pracownicy, godziny) w bazie – do podglądu, poprawy i ponownego wydruku', onclick: async () => { if (await saveToRegister()) drawZez(); } }, '💾 Zapisz w rejestrze'),
      h('button', { class: 'btn small', title: 'Wydruk na drukarkę (okno drukowania). Nie zapisuje w rejestrze', onclick: () => { printPermit(html(), R.permitFileName(z.number, z.date || st.monday), false); if (!saved()) toast('Wydruk nie zapisuje zezwolenia – zapisz je przyciskiem „💾 Zapisz w rejestrze”.'); } }, '🖨 Drukuj'),
      h('button', { class: 'btn small', title: 'Zapis do pliku PDF. Nie zapisuje w rejestrze', onclick: () => { printPermit(html(), R.permitFileName(z.number, z.date || st.monday), true); if (!saved()) toast('PDF nie zapisuje zezwolenia – zapisz je przyciskiem „💾 Zapisz w rejestrze”.'); } }, '📄 PDF'),
      editBtn, status,
      z.open ? h('button', { class: 'btn small', title: 'Kończy pracę z tym zezwoleniem – nowe z kolejnym numerem dla tego tygodnia', onclick: newPermit }, '＋ Nowe zezwolenie') : null));
    paintWarn(); paintStatus();
    if (z.editing) body.append(itemsEditor(() => { frame.srcdoc = html(); paintStatus(); }));
    body.append(frame);
  }

  // ---------- import z arkusza Google (.xlsx) ----------
  function importXlsx() {
    const input = h('input', { type: 'file', accept: '.xlsx', style: { display: 'none' } });
    input.addEventListener('change', async () => {
      const f = input.files && input.files[0]; input.remove(); if (!f) return;
      toast('Czytanie pliku…');
      let w; try { w = parseWorkbook(await readXlsx(await f.arrayBuffer())); } catch (e) { toast('Nie przeczytano pliku: ' + (e.message || e), true); return; }
      if (!Object.keys(w.days).length && !Object.keys(w.weeks).length) { toast('W pliku nie znaleziono arkuszy dni (dd.mm.rrrr) ani obstawy (Obst_Tn).', true); return; }
      importDialog(f.name, w);
    });
    document.body.append(input); input.click();
  }
  function importDialog(fileName, w) {
    const weeks = Object.keys(w.weeks).sort(), days = Object.keys(w.days).sort();
    const wk = new Set(weeks), dy = new Set(days);
    const box = (set, key) => h('input', { type: 'checkbox', checked: true, onchange: (e) => { if (e.target.checked) set.add(key); else set.delete(key); } });
    const hours = (rows) => Object.values(rows).reduce((a, r) => a + (Number(r.g) || 0) + (Number(r.ng) || 0), 0);
    const list = h('div', { style: { maxHeight: '300px', overflow: 'auto', display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '2px 8px', fontSize: '12px' } },
      ...weeks.flatMap((m) => [box(wk, m), h('span', {}, `Obstawa tygodnia od ${R.plDate(m)} – ${new Set(Object.values(w.weeks[m])).size} osób`)]),
      ...days.flatMap((i) => [box(dy, i), h('span', {}, `Karta ${R.DAY_NAMES[R.dayIndex(i)]} ${R.plDate(i)} – ${Object.keys(w.days[i]).length} wierszy, ${hours(w.days[i])} godz.`)]));
    const apply = async (toDb) => {
      const selW = weeks.filter((x) => wk.has(x)), selD = days.filter((x) => dy.has(x));
      if (toDb && !(await confirmBox('Zapisać w bazie?', `Obstawa: ${selW.length} tyg., karty pracy: ${selD.length} dni. Istniejące dane tych tygodni i dni zostaną nadpisane.`, 'Zapisz do bazy'))) return;
      m.close();
      for (const mo of selW) { st.obstWeeks[mo] = { ...w.weeks[mo] }; if (toDb) st.obstDirty.delete(mo); else st.obstDirty.add(mo); }
      for (const i of selD) { st.cards[i] = JSON.parse(JSON.stringify(w.days[i])); if (!toDb) st.dirty.add(i); }
      if (toDb) {
        try { for (const mo of selW) await saveObst(mo, w.weeks[mo], me() + ' (import)'); for (const i of selD) await saveDay(i, withKeys(i, pruneCard(withNames(i, st.cards[i]))), me() + ' (import)'); toast(`Zaimportowano do bazy: ${selW.length} tyg. obstawy, ${selD.length} dni`); }
        catch (e) { toast('Nie zapisano: ' + (e.code === 'permission-denied' ? 'brak uprawnień (reguły rap_*)' : e.message || e), true); return; }
      } else toast(`Wczytano do podglądu (bez zapisu): ${selW.length} tyg. obstawy, ${selD.length} dni – „Zapisz” utrwali w bazie`);
      if (selD.length) { st.days = selD.slice(0, 5); st.anchor = selD[0]; saveDays(); }
      if (selW.length) { st.monday = selW.includes(st.monday) ? st.monday : selW[0]; lsSet('rap.week', st.monday); }
      st.tab = selD.length ? 'karty' : 'obst'; lsSet('rap.tab', st.tab); drawTabs(); show();
    };
    const m = modal('Import z arkusza Google', h('div', {},
      h('p', { class: 'muted' }, `Plik „${fileName}”${w.report.zt && (w.report.zt.days || w.report.zt.weeks) ? ` (z arkusza ZT-baza odtworzono: ${w.report.zt.days} dni i ${w.report.zt.weeks} tyg. obstawy, których nie ma w arkuszach dni)` : ''}. Wybierz, co wczytać. „Do podglądu” tylko pokazuje dane w programie (zestawienie i zezwolenia też z nich korzystają), nic nie zmieniając w bazie.`),
      list, h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'),
        h('button', { class: 'btn', onclick: () => apply(false) }, 'Wczytaj do podglądu (bez zapisu)'), h('button', { class: 'btn primary', onclick: () => apply(true) }, 'Zapisz do bazy'))), { wide: true });
  }
  /** Karty dni z pamięci (import / niezapisane zmiany) mają pierwszeństwo przed bazą. */
  const withMemory = (dbCards, isos) => { const out = { ...dbCards }; for (const i of isos) if (st.cards[i] && (st.dirty.has(i) || !out[i])) { const rows = pruneCard(st.cards[i]); if (Object.keys(rows).length) out[i] = { rows }; } return out; };

  // ---------- start ----------
  el.style.display = 'flex'; el.style.flexDirection = 'column'; el.style.gap = '6px';
  if (!cardView) drawMistrzNav(ctx, 'raporty', () => ctx.go('mistrz'));
  el.append(h('div', { class: 'panel m-tools' }, tabsBar), body, strip, dl);   // m-tools – na telefonie pasek chowa się pod przyciskiem „Narzędzia”
  drawTabs(); loadCfg().then((c) => { st.cfg = c; }).catch(() => {});
  startGrafik(); if (st.tab === 'obst') loadWeek(); else show();
  const unregDirty = cardView ? () => {} : registerDirty('raporty', () => {
    const out = [], days = [...st.dirty].sort(), weeks = [...st.obstDirty].sort();
    if (days.length || weeks.length) out.push({ module: 'raporty', severity: 'unsaved', title: 'Mistrz → Raporty: niezapisane zmiany', lines: [days.length ? `Karty pracy (dni): ${days.map((d) => R.plDate(d)).join(', ')}` : '', weeks.length ? `Obstawa (tygodnie od poniedziałku): ${weeks.map((d) => R.plDate(d)).join(', ')}` : ''].filter(Boolean), hint: 'Otwórz Mistrz → Raporty i kliknij „💾 Zapisz dzień” (karty pracy) albo „Zapisz” w obstawie.' });
    return out;
  });
  // moduł trzymany w tle: po powrocie nagłówek jest budowany od nowa – przyciski Mistrza (Dane Pracowników, Rejestry, Archiwa) rysujemy ponownie
  return Object.assign(() => { unregDirty(); if (watcher) watcher.stop(); }, { onShow: () => { if (!cardView) drawMistrzNav(ctx, 'raporty', () => ctx.go('mistrz')); } });
}
