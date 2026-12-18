// Kierownik (moduł główny, tylko PC): historia raportów (Raport_matka) i narzędzia analizy produkcji – maszyny (K_Wew), zlecenia (Komis), klienci,
// pracownicy, operacje, tabela przestawna, kalendarz, trendy z prognozą, nadgodziny, porównania okresów, raport zarządczy, kontrola jakości danych.
// Dane: Firestore kier_hist / kier_inf / kier_cfg (kierownikStore.js), logika: logic/kierownik.js. Zakładki: kierTabs.js, kierTabs2.js, kierAdmin.js.
import { h, clear, toast, modal } from '../ui.js';
import * as K from '../logic/kierownik.js';
import { loadCfg, cfgFromDoc, loadInf, cachedHistory, downloadHistory, saveInf, loadStations, loadPeople } from '../kierownikStore.js';
import { matchPerson } from '../logic/payroll.js';
import { foremanOverlaps } from '../logic/foreman.js';
import { stationStyler } from '../logic/kierStations.js';
import { pickDialog, plDate, f0 } from './kierUi.js';
import { kierownikAccess } from '../logic/kierownikAccess.js';
import { fine } from '../logic/accessOverlay.js';
import { moduleLevelOf } from '../logic/moduleLevels.js';
import { allowExport, setStationStyler, setPersonMark } from './kierTable.js';
import { setNameColors, setPersonMarkCharts } from './kierCharts.js';
import { openDrill } from './kierDrill.js';
import * as T1 from './kierTabs.js';
import * as T2 from './kierTabs2.js';
import * as TA from './kierAdmin.js';
import { tabWizualizacje } from './kierViz.js';
import { tabWyplaty } from './kierPay.js';

export const KIEROWNIK_COLOR = '#e6c7a0';
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* bez pamięci */ } };
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const TABS = [
  ['wyplaty', '💰 Wypłaty i premie', tabWyplaty],
  ['przeglad', '📊 Przegląd', T1.tabPrzeglad], ['maszyny', '🏭 Maszyny', T1.tabMaszyny], ['zlecenia', '📦 Zlecenia', T1.tabZlecenia], ['klienci', '🏢 Klienci', T1.tabKlienci],
  ['pracownicy', '👷 Pracownicy', T1.tabPracownicy], ['operacje', '🔧 Operacje', T1.tabOperacje],
  ['pivot', '🧮 Pivot', T1.tabPivot], ['kalendarz', '📅 Kalendarz', T2.tabKalendarz], ['wizual', '🌊 Rok do roku 3D', tabWizualizacje],
  ['trendy', '📈 Trendy', T2.tabTrendy], ['nadgodziny', '⏱ Nadgodziny', T2.tabNadgodziny], ['porownanie', '⚖ Porównanie', T2.tabPorownanie], ['raport', '📑 Raport zarządczy', T2.tabRaport],
  ['dane', '🔎 Dane', TA.tabDane], ['jakosc', '🩺 Jakość danych', TA.tabJakosc], ['ustawienia', '⚙ Dane i import', TA.tabUstawienia],
];
/** Sekcje przycisków w drugim rzędzie nagłówka (jak w Narzędziowni): Premiowanie, potem analizy, zestawienia i dane. */
const GROUPS = [
  ['Premiowanie', ['wyplaty']],
  ['Analiza', ['przeglad', 'maszyny', 'zlecenia', 'klienci', 'pracownicy', 'operacje']],
  ['Zestawienia', ['pivot', 'kalendarz', 'wizual', 'trendy', 'nadgodziny', 'porownanie', 'raport']],
  ['Dane', ['dane', 'jakosc', 'ustawienia']],
];
/** Zakładki bez własnej flagi – osobny wiersz w tabeli uprawnień („kierownik.tab.<id>”, domyślnie DZIEDZICZ jak moduł). */
export const KIER_FINE_TABS = ['przeglad', 'maszyny', 'zlecenia', 'klienci', 'operacje', 'pivot', 'kalendarz', 'wizual', 'trendy', 'porownanie'];
const TAB_FLAG = { wyplaty: 'wyplaty', pracownicy: 'pracownicy', nadgodziny: 'pracownicy', raport: 'raport', dane: 'dane', jakosc: 'jakosc', ustawienia: 'settings' };
const FILTER_KEYS = ['shifts', 'mpk', 'names', 'komis', 'clients', 'kinds', 'fams'];
const loadFilter = () => { const o = lsGet('kier.filter', {}); const f = { from: o.from || '', to: o.to || '', q: o.q || '', onlyNh: !!o.onlyNh }; for (const k of FILTER_KEYS) f[k] = new Set(o[k] || []); return f; };
const saveFilter = (f) => { const o = { from: f.from, to: f.to, q: f.q, onlyNh: f.onlyNh }; for (const k of FILTER_KEYS) o[k] = [...f[k]]; lsSet('kier.filter', o); };

export function mountKierownik(el, ctx) {
  const acc = kierownikAccess(moduleLevelOf(ctx.user, 'kierownik'));
  if (!acc.view) { el.append(h('div', { class: 'panel' }, 'Kierownik: brak dostępu (poziom MASTER w kolumnie „Poziom: Kierownik” albo uprawnienie w tabeli Poziomy dostępu).')); return () => {}; }
  allowExport(!!acc.export);
  const me = () => (ctx.user && (ctx.user.name || ctx.user.email)) || '';
  const X = {
    ctx, me, acc, canDownload: K.canDownloadHistory(moduleLevelOf(ctx.user, 'kierownik')), histState: null, canImport: !!acc.import, canDict: !!acc.dictionary, canFix: !!acc.fix,
    ds: K.buildDataset([], [], {}), rows: [], inf: [], cfg: { mpk: {}, aliases: {}, rate: 0, capacity: 8, rev: 0 }, loaded: false,
    f: loadFilter(), tab: lsGet('kier.tab', 'przeglad'), subset: null, view: {}, _recs: null,
    get rate() { return this.cfg.rate || 0; }, get cap() { return this.cfg.capacity || 8; },
    recs() { if (!this._recs) this._recs = K.applyFilter(this.ds.recs, this.f); return this._recs; },
    today: todayIso(),
  };
  const body = h('div', { class: 'kr-body' }), filterBar = h('div', { class: 'kr-filter' }), tabsBar = h('div', { class: 'kr-tabs' }), status = h('div', { class: 'kr-status muted' });
  const root = h('div', { class: 'kr-root' }, tabsBar, filterBar, body, status);
  el.append(root);
  let alive = true;

  // ---------- dane ----------
  /** Kolory stanowisk dla wykresów: maszyna (nazwa z raportów) → kolor stanowiska z Grafiku / Harmonogramu; jeden kolor tylko dla pierwszej maszyny danego stanowiska. */
  X.paintNames = () => {
    const m = new Map(), used = new Set();
    if (X.stationStyle) for (const name of [...new Set(X.ds.recs.map((r) => r.mpk))].sort()) { const st = X.stationStyle(name); if (st && !used.has(st.background)) { used.add(st.background); m.set(name, st.background); } }
    setNameColors(m);
  };
  /** Brygadzista: nazwiska z raportów dopasowane do osób z Grafiku, które mają znacznik „Brygadzista” (ikona kasku przy nazwisku w tabelach i wykresach). */
  X.paintForemen = () => {
    const set = new Set();
    const from = X.f.from || X.ds.minDate || '', to = X.f.to || X.ds.maxDate || '';   // ikona, jeśli funkcja trwała w analizowanym zakresie dat (odpowiedzialność wstecz)
    for (const name of new Set(X.ds.recs.map((r) => r.name))) { const p = matchPerson(name, X.people || []); if (p && foremanOverlaps(p.foreman, from, to)) set.add(name); }
    X.foremen = set; const f = (n) => set.has(n); setPersonMark(f); setPersonMarkCharts(f);
  };
  X.rebuild = () => { X.ds = K.buildDataset(X.rows, X.inf, X.cfg); X._recs = null; X.paintNames(); X.paintForemen(); };
  X.reload = async (force = false) => {
    clear(body); body.append(h('div', { class: 'kr-loading' }, h('div', { class: 'kr-spin' }), h('div', { id: 'kr-prog' }, 'Wczytuję dane Kierownika…')));
    const prog = (d, t, text) => { const p = body.querySelector('#kr-prog'); if (p) p.textContent = 'Wczytuję historię: ' + (text || `${d}/${t}`); };
    try {
      const doc = await loadCfg(); X.cfg = cfgFromDoc(doc); X.inf = await loadInf();
      X.people = await loadPeople(); X.stations = await loadStations(); X.stationStyle = stationStyler(X.stations); setStationStyler(X.stationStyle); X.paintNames();   // kolory stanowisk jak w Grafiku i Harmonogramie
      // historia tylko z pamięci podręcznej; z bazy – na żądanie (⬇ Pobierz dane), wyłącznie GOD/MASTER
      let hist = await cachedHistory();
      if (force) {
        if (!X.canDownload) toast('Pobierać dane z bazy mogą tylko użytkownicy GOD i MASTER modułu Kierownik.', true);
        else hist = await downloadHistory(X.cfg.rev, prog);
      }
      X.histState = K.histCacheState(hist, X.cfg.rev);
      if (!hist) { X.loaded = false; drawTabs(); clear(body); body.append(noCachePanel()); return; }
      X.rows = hist.rows; X.fromCache = !force;
      X.rebuild(); X.loaded = true;
      drawTabs();
      if (!force && (X.histState.stale || X.histState.newer)) toast('Historia Kierownika: ' + K.histCacheText(X.histState) + (X.canDownload ? ' (⬇ Pobierz dane z bazy).' : ' – poproś użytkownika GOD/MASTER o pobranie.'));
    } catch (e) { clear(body); body.append(h('div', { class: 'panel err' }, 'Nie udało się wczytać danych: ' + (e.message || e) + (/permission/i.test(String(e.message)) ? ' – opublikuj ponownie reguły Firestore (backend/firestore.rules).' : ''))); return; }
    if (!alive) return; drawFilter(); draw();
  };
  X.setFilter = (patch) => { Object.assign(X.f, patch); X._recs = null; saveFilter(X.f); X.paintForemen(); drawFilter(); draw(); };
  X.addFilter = (dim, value) => {
    const map = { maszyna: 'mpk', pracownik: 'names', zlecenie: 'komis', klient: 'clients', rodzaj: 'kinds', rodzina: 'fams', zmiana: 'shifts' };
    if (map[dim]) { const s = new Set(X.f[map[dim]]); s.add(value); X.setFilter({ [map[dim]]: s }); return; }
    if (dim === 'dzien') return X.setFilter({ from: value, to: value });
    if (dim === 'miesiac') return X.setFilter({ from: value + '-01', to: endOfMonth(value) });
    if (dim === 'rok') return X.setFilter({ from: value + '-01-01', to: value + '-12-31' });
    if (dim === 'operacja') return X.setFilter({ q: value });
    toast('Ten wymiar nie ma filtra.', true);
  };
  const endOfMonth = (ym) => { const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)); return K.addDays(m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`, -1); };
  X.drill = (dim, value, opts) => { if (dim === 'pracownik' && !acc.pracownicy) return toast('Brak uprawnień do danych pracowników.', true); openDrill(X, dim, value, opts); };
  function tabOk(id) { return TAB_FLAG[id] ? !!acc[TAB_FLAG[id]] : fine('kierownik.tab.' + id, acc.level, acc.view, 'view'); }
  X.go = (tab) => { X.tab = tab; lsSet('kier.tab', tab); drawTabs(); drawFilter(); draw(); };
  // „Pokaż wiersze” z Jakości: cała baza w Dane z filtrem kolumny Jakość (edycja dostępna); bez kodu – dawny podzbiór wierszy
  X.showRows = (title, idx, code) => { if (code) { X.subset = null; X.view.dane = { ...(X.view.dane || {}), all: true, q: code }; } else X.subset = { title, idx: new Set(idx) }; X.go('dane'); };
  X.refresh = () => draw();
  X.editOrder = (komis) => { if (!X.canDict) return toast('Edycja słownika wymaga poziomu GOD w Kierowniku.', true); editOrderDialog(komis); };

  function editOrderDialog(komis) {
    const key = K.komisKey(komis), cur = X.inf.find((o) => K.komisKey(o.komis) === key) || { komis, status: '', client: '', desc: '', budget: 0, budgetPP: 0, masa: 0 };
    const mk = (label, v, type = 'text') => { const i = h('input', { type, value: v ?? '', style: { width: '100%', padding: '4px' } }); return [h('label', { class: 'f' }, h('span', {}, label), i), i]; };
    const [l1, cl] = mk('Klient', cur.client), [l2, ds] = mk('Opis', cur.desc), [l3, bu] = mk('Budżet całość', cur.budget || '', 'number'), [l4, bp] = mk('Budżet PP+PO', cur.budgetPP || '', 'number'), [l5, ma] = mk('Masa', cur.masa || '', 'number');
    const stSel = h('select', {}, ...['', 'Zakończone'].map((s) => h('option', { value: s, selected: s === cur.status }, s || '(otwarte)')));
    const m = modal('Zlecenie ' + komis, h('div', {}, l1, l2, h('label', { class: 'f' }, h('span', {}, 'Status'), stSel), l3, l4, l5, h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'), h('button', { class: 'btn primary', onclick: async () => {
      const next = { komis: cur.komis || komis, status: stSel.value, client: cl.value.trim(), desc: ds.value.trim(), budget: Number(bu.value) || 0, budgetPP: Number(bp.value) || 0, masa: Number(ma.value) || 0 };
      const list = X.inf.some((o) => K.komisKey(o.komis) === key) ? X.inf.map((o) => (K.komisKey(o.komis) === key ? next : o)) : [...X.inf, next];
      try { await saveInf(list); X.inf = list; X.rebuild(); toast('Zapisano w słowniku zleceń.'); m.close(); draw(); } catch (e) { toast('Zapis: ' + (e.message || e), true); }
    } }, 'Zapisz'))));
  }

  // ---------- nawigacja ----------
  function drawTabs() {
    // przyciski sekcji w drugim rzędzie nagłówka programu (ctx.nav2, jak w Narzędziowni); bez nagłówka (np. test) – w ramce modułu
    const nav = ctx.nav2 || tabsBar; clear(nav);
    GROUPS.forEach(([label, ids], gi) => {
      const list = ids.map((id) => TABS.find((t) => t[0] === id)).filter((t) => t && tabOk(t[0]));
      if (!list.length) return;
      if (nav.children.length) nav.append(h('span', { class: 'nav-sep' }));
      nav.append(h('span', { class: 'nav-grp', style: { fontSize: '11px', opacity: 0.8, margin: '0 2px 0 4px', whiteSpace: 'nowrap' } }, label + ':'));
      for (const [id, text] of list) nav.append(h('button', { class: 'btn small' + (X.tab === id ? ' glow' : ''), title: text, onclick: () => X.go(id) }, text.replace(/^\S+\s/, '')));
      void gi;
    });
    clear(tabsBar);
    const hs = X.histState, warn = hs && hs.has && (hs.stale || hs.newer);
    tabsBar.append(h('span', { style: { flex: 1 } }),
      hs ? h('span', { class: warn ? 'err' : 'muted', style: { fontSize: '12px', marginRight: '6px', fontWeight: warn ? 700 : 400 }, title: 'Historia raportów czytana tylko z pamięci podręcznej tego komputera. Pobranie z bazy – na żądanie (GOD i MASTER).' },
        (warn ? '⚠ ' : '') + 'Dane w pamięci podręcznej: ' + K.histCacheText(hs)) : null,
      X.canDownload ? h('button', { class: 'btn small' + (warn || (hs && !hs.has) ? ' primary' : ''), title: 'Pobierz całą historię z bazy do pamięci podręcznej tego komputera (Harmonogram i Kierownik korzystają tylko z niej)', onclick: () => X.reload(true) }, '⬇ Pobierz dane z bazy') : null);
  }
  const opts = (f) => { const g = K.groupBy(X.ds.recs, f); return [...g.entries()].map(([value, a]) => ({ value, hint: f0(K.sum(a.map((r) => r.h))) + ' h', w: K.sum(a.map((r) => r.h)) })).sort((a, b) => b.w - a.w || a.value.localeCompare(b.value, 'pl')); };
  function pickBtn(label, key, getOptions) {
    const n = X.f[key].size;
    return h('button', { class: 'btn small' + (n ? ' filtered' : ''), title: label, onclick: () => pickDialog({ title: label, options: getOptions(), selected: X.f[key], onApply: (s) => X.setFilter({ [key]: s }) }) }, label + (n ? ` (${n})` : ''));
  }
  function drawFilter() {
    clear(filterBar); if (!X.loaded || !X.ds.recs.length || X.tab === 'wyplaty') return;   // lista płac liczy cały miesiąc – filtry analiz jej nie dotyczą
    const f = X.f, ds = X.ds, max = ds.maxDate || X.today;
    const preset = h('select', { title: 'Zakres dat', onchange: (e) => { const r = K.presetRange(e.target.value, max, X.today); X.setFilter(r); } }, ...[['', 'Okres…'], ['all', 'Cała historia'], ['m', 'Bieżący miesiąc danych'], ['m1', 'Poprzedni miesiąc'], ['q', 'Bieżący kwartał'], ['y', 'Bieżący rok'], ['y1', 'Poprzedni rok'], ['90', 'Ostatnie 90 dni'], ['365', 'Ostatnie 12 miesięcy']].map(([v, l]) => h('option', { value: v }, l)));
    const from = h('input', { type: 'date', value: f.from, min: ds.minDate, max: ds.maxDate, onchange: (e) => X.setFilter({ from: e.target.value }) }), to = h('input', { type: 'date', value: f.to, min: ds.minDate, max: ds.maxDate, onchange: (e) => X.setFilter({ to: e.target.value }) });
    const q = h('input', { type: 'search', placeholder: 'Szukaj (operacja, komis, pracownik, klient…)', value: f.q, style: { width: '250px' }, onchange: (e) => X.setFilter({ q: e.target.value }) });
    filterBar.append(
      h('b', {}, 'Filtry:'), preset, from, '–', to,
      ...K.SHIFTS.map((s) => h('button', { class: 'btn small' + (f.shifts.has(s) ? ' primary' : ''), title: 'Zmiana ' + s, onclick: () => { const x = new Set(f.shifts); x.has(s) ? x.delete(s) : x.add(s); X.setFilter({ shifts: x }); } }, s)),
      pickBtn('Maszyny', 'mpk', () => opts((r) => r.mpk)), ...(acc.pracownicy ? [pickBtn('Pracownicy', 'names', () => opts((r) => r.name))] : []), pickBtn('Zlecenia', 'komis', () => opts((r) => r.komis)),
      pickBtn('Klienci', 'clients', () => opts((r) => r.client)), pickBtn('Rodzaj', 'kinds', () => opts((r) => r.kind)), pickBtn('Rodzina op.', 'fams', () => opts((r) => r.fam)),
      q, h('label', { style: { fontSize: '12px' } }, h('input', { type: 'checkbox', checked: f.onlyNh, onchange: (e) => X.setFilter({ onlyNh: e.target.checked }) }), ' tylko nadgodziny'),
      ...(K.filterActive(f) ? [h('button', { class: 'btn small', onclick: () => X.setFilter({ from: '', to: '', q: '', onlyNh: false, ...Object.fromEntries(FILTER_KEYS.map((k) => [k, new Set()])) }) }, '✕ Wyczyść filtry')] : []));
    // wybrane elementy – krótka lista jako „plakietki”
  }
  function drawStatus() {
    const all = X.ds.recs.length, cur = X.recs().length;
    status.textContent = X.loaded ? `Dane: ${plDate(X.ds.minDate)} – ${plDate(X.ds.maxDate)} · ${all.toLocaleString('pl-PL')} wierszy w historii · po filtrach: ${cur.toLocaleString('pl-PL')}${X.fromCache ? ' · z pamięci podręcznej' : ''}${X.rate ? ` · stawka ${X.rate} zł/h` : ''}` : '';
  }
  function noCachePanel() {
    return h('div', { class: 'panel kr-empty' }, h('h3', {}, 'Brak historii raportów w pamięci podręcznej'),
      h('p', {}, 'Kierownik i Harmonogram korzystają tylko z danych pobranych na ten komputer. Pobranie z bazy uruchamia użytkownik z poziomem GOD albo MASTER (moduł Kierownik).'),
      X.canDownload ? h('button', { class: 'btn primary', onclick: () => X.reload(true) }, '⬇ Pobierz dane z bazy') : h('p', { class: 'muted' }, 'Twój poziom nie pozwala pobrać danych – poproś użytkownika GOD albo MASTER.'));
  }
  function draw() {
    if (!X.loaded) return;
    drawStatus(); clear(body);
    if (!X.ds.recs.length && X.tab !== 'ustawienia') {
      body.append(h('div', { class: 'panel kr-empty' }, h('h3', {}, 'Brak historii raportów w bazie'), h('p', {}, 'Zaimportuj pliki „PO_Raport_matka … .xlsx” (arkusze ZR i Inf): zakładka „Dane i import”.'), X.canImport && acc.settings ? h('button', { class: 'btn primary', onclick: () => X.go('ustawienia') }, '⚙ Przejdź do importu') : h('p', { class: 'muted' }, 'Import może wykonać użytkownik z poziomem GOD w module Kierownik.')));
      return;
    }
    if (!tabOk(X.tab)) X.tab = (TABS.find((t) => tabOk(t[0])) || TABS[1])[0];
    const fn = (TABS.find((t) => t[0] === X.tab) || TABS[0])[2];
    try { fn(body, X); } catch (e) { console.error(e); body.append(h('div', { class: 'panel err' }, 'Błąd widoku: ' + (e.message || e))); }
  }

  drawTabs(); X.reload();
  return Object.assign(() => { alive = false; }, { onShow: () => drawTabs() });   // po powrocie do modułu trzymanego w tle przyciski sekcji w nagłówku powstają od nowa
}
