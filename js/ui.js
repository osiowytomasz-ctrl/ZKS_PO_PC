// Pomocnicze funkcje interfejsu: tworzenie elementów, dialogi, komunikaty, wywołania API.
import { rangeFilter } from './logic/tableFilter.js';
import { parseDate } from './logic/common.js';
import { dateTree, isDateColumn, nodeState } from './logic/dateTree.js';
import { calendarButton } from './views/datePicker.js';

/** Tworzy element: h('div', {class:'x', onclick: fn}, 'tekst', dziecko…). */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = !!v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

export class ApiError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

/** Wywołuje funkcję backendu; przy błędzie rzuca ApiError z polskim komunikatem. */
export async function api(fn, args = [], opts = {}) {
  const r = await window.zks.call(fn, args, opts);
  if (!r.ok) throw new ApiError(r.code, r.error);
  return r.data;
}

/**
 * Odczyt z pamięcią podręczną (stale-while-revalidate): jeśli są zapisane dane z poprzedniego razu, `onData(dane, {cached:true, age})`
 * wywoływane jest od razu, a potem `onData(świeże, {cached:false})`, gdy dojdą z serwera. Zwraca obietnicę rozwiązywaną przy
 * pierwszych danych (z pamięci albo z serwera). Błąd serwera przy istniejących danych z pamięci to tylko komunikat.
 */
const inflight = new Map();
/** To samo wywołanie (funkcja + argumenty) w toku jest wspólne: wejście w moduł w trakcie pobierania w tle nie zaczyna drugiego zapytania. */
function apiShared(fn, args, opts) {
  const { callArgs, ...apiOpts } = opts;
  const sent = callArgs || args || [];
  const k = fn + '|' + JSON.stringify(sent);
  if (inflight.has(k)) return inflight.get(k);
  // Wynik zapisuje się w pamięci pod kluczem `args` (zwykłe wywołanie), nawet gdy serwerowi wysyłamy `callArgs` (np. z dopiskiem 'fresh').
  const p = api(fn, sent, { ...apiOpts, cache: true, cacheArgs: args || [] }).finally(() => inflight.delete(k));
  inflight.set(k, p);
  return p;
}

/**
 * Odczyt z pamięcią podręczną (stale-while-revalidate): jeśli są zapisane dane z poprzedniego razu, `onData(dane, {cached:true, age})`
 * wywoływane jest od razu, a potem `onData(świeże, {cached:false})`, gdy dojdą z serwera. Zwraca obietnicę rozwiązywaną przy
 * pierwszych danych (z pamięci albo z serwera). Błąd serwera przy istniejących danych z pamięci to tylko komunikat (chyba że `silent`).
 * Opcje: `maxAge` (ms): dane z pamięci nie starsze niż tyle traktujemy jako świeże i nie pytamy serwera;
 * `force`: pomija pamięć i pyta serwer; `silent`: bez komunikatu o błędzie (odświeżanie w tle);
 * `callArgs`: argumenty wysyłane do serwera zamiast `args` (np. z dopiskiem 'fresh', który pomija pamięć podręczną w skrypcie).
 */
export async function apiCached(fn, args, onData, opts = {}) {
  const { maxAge = 0, silent = false, force = false, callArgs, ...apiOpts } = opts;
  const cached = force ? null : await window.zks.cacheGet(fn, args || []);
  let resolveFirst, rejectFirst, settled = false;
  const first = new Promise((res, rej) => { resolveFirst = res; rejectFirst = rej; });
  if (cached && cached.data !== undefined) {
    const age = Date.now() - cached.t;
    if (maxAge && age <= maxAge) { onData(cached.data, { cached: false, age, recent: true }); return cached.data; }
    onData(cached.data, { cached: true, age });
    settled = true; resolveFirst(cached.data);
  }
  apiShared(fn, args, { ...apiOpts, callArgs }).then((data) => {
    onData(data, { cached: false, age: 0 });
    if (!settled) { settled = true; resolveFirst(data); }
  }).catch((e) => {
    if (settled) { if (!silent) toast('Nie udało się odświeżyć danych: ' + e.message + ' (widać dane z pamięci)', true); }
    else rejectFirst(e);
  });
  return first;
}

let toastTimer;
export function toast(message, isError = false) {
  document.querySelectorAll('.toast').forEach((n) => n.remove());
  const t = h('div', { class: 'toast' + (isError ? ' error' : '') }, message);
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), isError ? 6000 : 3000);
}

/** Okno modalne. Zwraca {close, root}. */
export function modal(title, content, { wide = false, onClose, sticky = false } = {}) {
  const overlay = h('div', { class: 'overlay' });
  const box = h('div', { class: 'dialog' + (wide ? ' wide' : '') }, title ? h('h3', {}, title) : null, content);
  overlay.append(box);
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); if (onClose) onClose(); };
  // sticky: okno z edycją nie zamyka się klawiszem Esc ani kliknięciem obok (żeby nie stracić zmian)
  const onKey = (e) => { if (e.key === 'Escape' && !sticky) close(); };
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay && !sticky) close(); });
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
  return { close, root: box };
}

export function alertBox(title, message) {
  return new Promise((resolve) => {
    const m = modal(title, h('div', {}, h('p', { style: { whiteSpace: 'pre-wrap' } }, message),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => { m.close(); resolve(); } }, 'OK'))), { onClose: resolve });
  });
}

export function confirmBox(title, message, okLabel = 'OK') {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const m = modal(title, h('div', {},
      h('p', { style: { whiteSpace: 'pre-wrap' } }, message),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: () => { finish(false); m.close(); } }, 'Anuluj'),
        h('button', { class: 'btn primary', onclick: () => { finish(true); m.close(); } }, okLabel))), { onClose: () => finish(false) });
  });
}

/** Okno z kilkoma przyciskami: options = [[etykieta, wartość], …]; ostatni jest główny. Zamknięcie okna zwraca null. */
export function choiceBox(title, message, options) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const m = modal(title, h('div', {}, h('p', { style: { whiteSpace: 'pre-wrap' } }, message),
      h('div', { class: 'actions', style: { flexWrap: 'wrap' } }, ...options.map(([label, value], i) =>
        h('button', { class: 'btn' + (i === options.length - 1 ? ' primary' : ''), onclick: () => { finish(value); m.close(); } }, label)))), { onClose: () => finish(null) });
  });
}

/** Pole formularza z etykietą. */
export function field(label, input) {
  return h('label', { class: 'f' }, h('span', {}, label), input);
}

/**
 * Okno kolumny: sortowanie (A→Z / Z→A / brak) i wybór wartości (jak autofiltr w arkuszu).
 * options: [{value,count}]; activeFilter: Set|undefined; activeSort: true|false|null.
 * onApply(filter: Set|rangeFilter|null, sort: true|false|null). [dateRange] – kolumna z datami: dodatkowo zakres od – do.
 */
/** [top] – dodatkowy element na górze okna (np. wybór kolumny); zwraca okno (close). */
/** Filozofia filtrowania i sortowania (Ustawienia → Wygląd): 'excel' (domyślnie) albo 'sheets' (Arkusze Google) – zapamiętana na tym komputerze. */
export function filterStyle() { try { return localStorage.getItem('zks.filterStyle') === 'sheets' ? 'sheets' : 'excel'; } catch { return 'excel'; } }
export function setFilterStyle(v) { try { localStorage.setItem('zks.filterStyle', v === 'sheets' ? 'sheets' : 'excel'); } catch { /* bez pamięci */ } }
export function columnFilterDialog({ title, options, activeFilter, activeSort, onApply, dateRange = null, top = null, noSort = false }) {
  // dateRange: true/false wymusza; null = automatycznie (zakres dat pojawia się wszędzie tam, gdzie większość niepustych wartości kolumny to daty)
  if (dateRange == null) { const vals = options.map((o) => o.value).filter((v) => v !== '' && v != null); dateRange = vals.length >= 2 && vals.filter((v) => /^\s*\d{1,4}[.\-/]\d{1,2}[.\-/]\d{1,4}(\s|$)/.test(String(v)) && parseDate(String(v).trim())).length >= vals.length * 0.8; }
  let sort = activeSort === undefined ? null : activeSort;
  const isRange = !!(activeFilter && activeFilter.range);
  const selected = new Set(activeFilter && !isRange ? [...activeFilter] : options.map((o) => o.value));
  const before = new Set(selected);
  const list = h('div', { class: 'opts' });
  const search = h('input', { type: 'search', placeholder: 'Szukaj…', style: { width: '100%', padding: '6px', margin: '4px 0' } });
  const sortButtons = [];
  const paintSort = () => sortButtons.forEach(([val, b]) => { b.classList.toggle('primary', sort === val); });
  const mkSort = (label, val) => {
    // Excel: sortowanie wybiera się i zatwierdza OK / Enter; Arkusze Google: kliknięcie sortowania od razu stosuje filtr i sortowanie
    const b = h('button', { class: 'btn small', onclick: () => { sort = val; paintSort(); if (filterStyle() === 'sheets') apply(); } }, label);
    sortButtons.push([val, b]);
    return b;
  };
  // kolumna dat: lista jako drzewo Rok › Miesiąc › Dzień (jak w Excelu); szukanie pokazuje zwykłą listę wyników
  const tree = isDateColumn(options.map((o) => o.value)) ? dateTree(options) : null;
  const open = new Set(tree && tree.years.length === 1 ? ['y' + tree.years[0].y] : []);
  const renderTree = () => {
    const node = (key, label, count, values, depth, children) => {
      const stt = nodeState(values, selected);
      const cb = h('input', { type: 'checkbox', checked: stt === 'all', onchange: () => { if (cb.checked) values.forEach((v) => selected.add(v)); else values.forEach((v) => selected.delete(v)); render(); } });
      cb.indeterminate = stt === 'some';
      const tog = children ? h('span', { style: { width: '14px', display: 'inline-block', cursor: 'pointer', userSelect: 'none' }, onclick: (e) => { e.preventDefault(); if (open.has(key)) open.delete(key); else open.add(key); render(); } }, open.has(key) ? '▾' : '▸') : h('span', { style: { width: '14px', display: 'inline-block' } });
      list.append(h('label', { style: { paddingLeft: depth * 18 + 'px' } }, tog, cb, label, h('span', { class: 'count' }, String(count))));
      if (children && open.has(key)) children();
    };
    for (const Y of tree.years) node('y' + Y.y, String(Y.y), Y.count, Y.values, 0, () => {
      for (const M of Y.months) node(`m${Y.y}-${M.m}`, M.label, M.count, M.values, 1, () => {
        for (const D of M.days) node(`d${Y.y}-${M.m}-${D.d}`, D.label, D.count, D.values, 2, D.values.length > 1 ? () => { for (const v of D.values) node('v' + v, v, (options.find((o) => o.value === v) || {}).count || 0, [v], 3, null); } : null);
      });
    });
    for (const o of tree.other) node('o' + o.value, o.value || '(puste)', o.count, [o.value], 0, null);
  };
  const render = () => {
    clear(list);
    const q = search.value.trim().toLowerCase();
    if (tree && !q) { renderTree(); return; }
    const shown = options.filter((o) => !q || (o.value || '(puste)').toLowerCase().includes(q));
    for (const o of shown) {
      const cb = h('input', { type: 'checkbox', checked: selected.has(o.value), onchange: () => { cb.checked ? selected.add(o.value) : selected.delete(o.value); } });
      list.append(h('label', {}, cb, o.value || '(puste)', h('span', { class: 'count' }, String(o.count))));
    }
    if (!shown.length) list.append(h('div', { class: 'muted' }, 'Brak wartości.'));
  };
  // Szukanie tylko zawęża listę (zaznaczenia zostają), a wyniki można dołożyć do wybranych – tak da się wybrać kilka nazw po kolei (jak „Dodaj bieżące zaznaczenie do filtra” w Excelu)
  const matches = () => { const q = search.value.trim().toLowerCase(); return options.filter((o) => !q || (o.value || '(puste)').toLowerCase().includes(q)); };
  const addBtn = h('button', { class: 'btn small', title: 'Zaznacza wszystkie wartości z listy poniżej (dotychczasowy wybór zostaje)', onclick: () => { matches().forEach((o) => selected.add(o.value)); render(); } }, '＋ Zaznacz wyniki');
  const onlyBtn = h('button', { class: 'btn small', title: 'Zostawia zaznaczone tylko wartości z listy poniżej', onclick: () => { selected.clear(); matches().forEach((o) => selected.add(o.value)); render(); } }, 'Tylko wyniki');
  const searchRow = h('div', { class: 'row', style: { gap: '6px', display: 'none', margin: '0 0 4px' } }, addBtn, onlyBtn);
  search.addEventListener('input', () => { searchRow.style.display = search.value.trim() ? 'flex' : 'none'; render(); });
  let m;
  const apply = () => {
    const all = selected.size === options.length;
    onApply(all ? null : new Set(selected), sort);
    m.close();
  };
  // zakres dat od – do (dzień „od” od 00:00, dzień „do” do 23:59; jedno pole puste = bez ograniczenia z tej strony)
  let rangeBox = null;
  if (dateRange) {
    const fmt = (ms) => { if (ms == null) return ''; const d = new Date(ms), p = (n) => String(n).padStart(2, '0'); return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`; };
    const fromI = h('input', { type: 'text', placeholder: 'od, np. 01.11.2026', value: isRange ? fmt(activeFilter.from) : '', style: { width: '130px', padding: '4px' } });
    const toI = h('input', { type: 'text', placeholder: 'do, np. 30.11.2026', value: isRange ? fmt(activeFilter.to) : '', style: { width: '130px', padding: '4px' } });
    const err = h('span', { class: 'err', style: { fontSize: '12px' } });
    const day = (t) => { const d = parseDate(t.trim()); return d ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) : null; };
    const applyRange = () => {
      const f = fromI.value.trim() ? day(fromI.value) : null, t = toI.value.trim() ? day(toI.value) : null;
      if ((fromI.value.trim() && f == null) || (toI.value.trim() && t == null)) { err.textContent = 'Wpisz datę jako dd.mm.rrrr'; return; }
      if (f == null && t == null) { err.textContent = 'Wpisz przynajmniej jedną datę'; return; }
      if (f != null && t != null && t < f) { err.textContent = 'Data „do” jest przed „od”'; return; }
      onApply(rangeFilter(f, t), sort); m.close();
    };
    rangeBox = h('div', { style: { border: '1px solid #ccc', padding: '6px', margin: '4px 0', background: isRange ? '#eef5ff' : '' } },
      h('div', { style: { fontWeight: 700, fontSize: '12px', marginBottom: '4px' } }, 'Zakres dat' + (isRange ? ' (aktywny)' : '')),
      h('div', { class: 'row', style: { alignItems: 'center', gap: '6px' } }, fromI, calendarButton(fromI, { title: 'Od – kalendarz' }), '–', toI, calendarButton(toI, { title: 'Do – kalendarz' }), h('button', { class: 'btn small primary', onclick: applyRange }, 'Filtruj zakresem')), err);
    for (const i of [fromI, toI]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') applyRange(); });
  }
  const content = h('div', {}, top,
    noSort ? null : h('div', { class: 'row' }, 'Sortuj: ', mkSort('A→Z', true), mkSort('Z→A', false), mkSort('Brak', null)),
    rangeBox, dateRange ? h('div', { style: { fontWeight: 700, fontSize: '12px', marginTop: '4px' } }, 'albo wybrane wartości:') : null,
    search, searchRow, list,
    h('div', { class: 'row' },
      h('button', { class: 'btn small', onclick: () => { options.forEach((o) => selected.add(o.value)); render(); } }, 'Zaznacz wszystko'),
      h('button', { class: 'btn small', onclick: () => { selected.clear(); render(); } }, 'Odznacz wszystko')),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'),
      h('button', { class: 'btn primary', onclick: apply }, 'OK')));
  // Enter zatwierdza okno (jak w Excelu). Excel: Enter w polu szukania zostawia zaznaczone tylko znalezione wartości i zatwierdza;
  // Arkusze Google: Enter w polu szukania tylko zaznacza znalezione (okno zostaje), zatwierdza Enter poza polem szukania albo przycisk OK.
  content.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.defaultPrevented || e.target.tagName === 'BUTTON' || (rangeBox && rangeBox.contains(e.target))) return;
    e.preventDefault();
    if (e.target === search && search.value.trim()) {
      selected.clear(); matches().forEach((o) => selected.add(o.value)); render();
      if (filterStyle() === 'sheets') return;
    }
    apply();
  });
  m = modal(title, content);
  paintSort();
  render();
  search.focus();
  return m;
}

/** Nagłówek filtrowanej tabeli. */
export function filterHeader(column, { filtered, label, onclick, vertical = false, extra = {} }) {
  const inner = vertical ? h('span', {}, column.title) : column.title;
  return h('th', { class: 'click' + (filtered ? ' filtered' : '') + (vertical ? ' vert' : ''), onclick, ...extra },
    inner, filtered ? ' ▼' : '', label ? h('span', { class: 'badge' }, label) : null);
}
