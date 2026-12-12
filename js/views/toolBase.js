// ToolBuilder → widok „Baza” (tylko GOD): tabela narzędzi z bazy PSWT z typem narzędzia (monolityczne / składane / oprawka…) do zmiany wprost w wierszu –
// bez wchodzenia w każde narzędzie z osobna (Kontury → „Części i typ…”). Zapis jak w edytorze części: jeden wpis PSWT w bazie (savePartsDb) + kontrola odczytem.
import { h, clear, toast, confirmBox, filterHeader, columnFilterDialog } from '../ui.js';
import { visibleRows, filterOptions, sortRows } from '../logic/tableFilter.js';
import { updateSorts, sortLabels } from '../logic/common.js';
import { openColumnPicker } from './columnPicker.js';
import { myViewsButton } from './myViews.js';
import { getMode } from '../migrationStore.js';
import { loadPartsData, savePartsDb, readPswtEntry } from '../pswtStore.js';
import { invalidateCatalog } from '../catalog.js';
import * as P from '../logic/toolParts.js';

const low = (t) => String(t ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** o: { tools (lista narzędzi z bieżących filtrów), index (toolIndex), onChanged() } → element do wstawienia w listę. */
export function toolBaseView(o) {
  const box = h('div', { class: 'tool-base' }, h('div', { class: 'muted', style: { padding: '8px' } }, 'Wczytywanie wpisów PSWT z bazy…'));
  (async () => {
    try {
      if ((await getMode('pswt', true)) === 'sheet') { clear(box).append(h('p', {}, 'Widok „Baza” działa, gdy PSWT jest w trybie „równolegle” albo „tylko baza” (GOD: ⇄ Migracja w Produktach).')); return; }
      const data = await loadPartsData();
      draw(box, o, new Map(data.entries.map((e) => [low((e.v || {}).B), e])));
    } catch (e) { clear(box).append(h('p', { class: 'err' }, 'Nie wczytano PSWT z bazy: ' + (e.message || e))); }
  })();
  return box;
}

const LS_HID = 'zks.toolbase.hidden', LS_FIL = 'zks.toolbase.view';
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* bez pamięci */ } };

function draw(box, o, entries) {
  const checked = new Set(), baseTools = o.tools;
  const typeOf = (t) => { const e = entries.get(low(t.productCode)); return e ? String(e.tt || '') : String(t.toolType || ''); };
  const typeLabel = (t) => { const id = P.toolTypeOf(t, typeOf(t)); return ((P.TOOL_TYPES.find((x) => x.id === id) || {}).label || '') + (typeOf(t) ? '' : ' (domyślny)'); };
  const stateOf = (t) => P.assignState(t, o.index && o.index.details(t.productCode), typeOf(t));
  const nPlates = (t) => { const d = o.index && o.index.details(t.productCode); return d ? String((d.partsCutting || []).length) : ''; };
  const nParts = (t) => { const d = o.index && o.index.details(t.productCode); return d ? String((d.partsAccessories || []).length) : ''; };
  // kolumny: filtr, sortowanie i ukrywanie jak w pozostałych tabelach (okno filtra jak autofiltr)
  const COLS = [
    { key: 'code', title: 'Kod', get: (t) => String(t.productCode ?? '') }, { key: 'group', title: 'Grupa', get: (t) => String(t.columnD ?? '') }, { key: 'type', title: 'Rodzaj', get: (t) => String(t.columnE ?? '') },
    { key: 'company', title: 'Firma', get: (t) => String(t.columnP ?? '') }, { key: 'diameter', title: 'Φ', get: (t) => String(t.columnF ?? ''), num: true }, { key: 'length', title: 'L', get: (t) => String(t.columnJ ?? ''), num: true },
    { key: 'tt', title: 'Typ narzędzia', get: typeLabel }, { key: 'plates', title: 'Płytek', get: nPlates, num: true }, { key: 'parts', title: 'Części', get: nParts, num: true },
    { key: 'state', title: 'Stan', get: (t) => (stateOf(t).ok ? '✓ przypisane' : '⚠ ' + stateOf(t).text) }, { key: 'loc', title: 'Lokalizacja', get: (t) => String(t.location ?? '') },
  ];
  const val = (t, c) => c.get(t);
  const view = lsGet(LS_FIL, {}) || {};
  const st = { filters: {}, sorts: Array.isArray(view.sorts) ? view.sorts : [], hidden: new Set(lsGet(LS_HID, ['loc'])) };
  for (const [k, v] of Object.entries(view.filters || {})) if (Array.isArray(v) && COLS.some((c) => c.key === k)) st.filters[k] = new Set(v);
  const save = () => lsSet(LS_FIL, { filters: Object.fromEntries(Object.entries(st.filters).filter(([, v]) => v instanceof Set).map(([k, v]) => [k, [...v]])), sorts: st.sorts });
  const visibleTools = () => sortRows(visibleRows(baseTools, COLS, st.filters, val), COLS, st.sorts, val);

  async function setType(t, tt) {
    const e = entries.get(low(t.productCode));
    if (!e) throw new Error(`„${t.productCode}” nie ma w PSWT w bazie`);
    if (String(e.tt || '') === tt) return false;
    await savePartsDb(e.n, {}, tt);
    const back = await readPswtEntry(e.n);
    if (!back || String(back.tt || '') !== tt) throw new Error(`baza nie zachowała typu narzędzia ${t.productCode}`);
    entries.set(low(t.productCode), { ...e, tt: back.tt });
    const d = P.slotsOf(e.v);
    if (o.index) o.index.setParts(t.productCode, d.cut, d.acc, tt);
    t.toolType = tt;
    return true;
  }
  const bulkSel = h('select', { style: { padding: '4px' } }, h('option', { value: '__' }, '— ustaw typ zaznaczonym —'), h('option', { value: '' }, 'domyślny (z grupy)'),
    ...P.TOOL_TYPES.map((x) => h('option', { value: x.id }, x.label)));
  const count = h('span', { class: 'muted' });
  const bulk = h('button', { class: 'btn small primary', onclick: async () => {
    if (bulkSel.value === '__') return toast('Wybierz typ narzędzia', true);
    const list = baseTools.filter((t) => checked.has(t.productCode));
    if (!list.length) return toast('Zaznacz narzędzia (kratki w pierwszej kolumnie)', true);
    const label = bulkSel.value ? (P.TOOL_TYPES.find((x) => x.id === bulkSel.value) || {}).label : 'domyślny';
    if (!(await confirmBox('Zmiana typu narzędzi', `Ustawić typ „${label}” dla ${list.length} narzędzi?`, 'Ustaw'))) return;
    let n = 0, bad = 0;
    for (const t of list) { try { if (await setType(t, bulkSel.value)) n++; } catch { bad++; } }
    invalidateCatalog(); toast(`Zmieniono typ: ${n}${bad ? `, błędy: ${bad}` : ''}`, !!bad); checked.clear(); paint(); if (o.onChanged) o.onChanged();
  } }, 'Zastosuj do zaznaczonych');
  const all = h('input', { type: 'checkbox', title: 'Zaznacz / odznacz wszystkie widoczne (po filtrach)', onchange: () => { const vt = visibleTools(); if (all.checked) vt.forEach((t) => checked.add(t.productCode)); else vt.forEach((t) => checked.delete(t.productCode)); paint(); } });
  const thead = h('thead', {}), tbody = h('tbody', {});
  const cell = (x, left = true, extra = {}) => h('td', { class: left ? 'left' : '', style: extra }, x);

  function openFilter(c) {
    const cur = st.sorts.find((x) => x.key === c.key);
    columnFilterDialog({ title: c.title, options: filterOptions(baseTools, COLS, st.filters, val, c), activeFilter: st.filters[c.key], activeSort: cur ? cur.ascending : null,
      onApply: (f, s) => { if (f) st.filters[c.key] = f; else delete st.filters[c.key]; st.sorts = updateSorts(st.sorts, c.key, s); save(); paint(); } });
  }
  function paintHead() {
    const cols = COLS.filter((c) => !st.hidden.has(c.key)), labels = sortLabels(st.sorts);
    clear(thead).append(h('tr', {}, h('th', {}, all), ...cols.map((c) => filterHeader(c, { filtered: !!st.filters[c.key], label: labels[c.key], onclick: () => openFilter(c) })), h('th', { title: 'Wymaga części – przełącza składane / oprawkę między wersją z częściami i bez' }, 'Wymaga części'), h('th', {}, 'Zmień typ')));
  }
  function paint() {
    const cols = COLS.filter((c) => !st.hidden.has(c.key)), vt = visibleTools();
    paintHead(); clear(tbody);
    all.checked = vt.length > 0 && vt.every((t) => checked.has(t.productCode));
    count.textContent = `Narzędzi: ${vt.length} z ${baseTools.length} · zaznaczone: ${checked.size} · monolityczne: ${vt.filter((t) => P.toolTypeOf(t, typeOf(t)) === 'mono').length}`;
    clearBtn.disabled = !Object.keys(st.filters).length && !st.sorts.length; views.refresh();
    for (const t of vt) {
      const e = entries.get(low(t.productCode)), tt = typeOf(t), ok = stateOf(t).ok;
      const sel = h('select', { disabled: !e, title: e ? 'Typ narzędzia zapisywany od razu w bazie PSWT' : 'Brak wpisu w PSWT (import w ⇄ Migracja)', style: { padding: '2px', maxWidth: '260px' }, onchange: async () => {
        sel.disabled = true;
        try { if (await setType(t, sel.value)) { invalidateCatalog(); toast(`${t.productCode}: ${sel.value ? (P.TOOL_TYPES.find((x) => x.id === sel.value) || {}).label : 'typ domyślny'}`); } paint(); if (o.onChanged) o.onChanged(); }
        catch (err) { toast('Nie zapisano: ' + (err.message || err), true); sel.value = String(e.tt || ''); sel.disabled = false; }
      } }, h('option', { value: '', selected: !tt }, `domyślny (${(P.TOOL_TYPES.find((x) => x.id === P.toolTypeOf(t, '')) || {}).label})`),
        ...P.TOOL_TYPES.map((x) => h('option', { value: x.id, selected: x.id === tt }, x.label)));
      // checkbox „Wymaga części” (składane i oprawki): zapis typu z częściami albo bez od razu w bazie; monolityczne – nieaktywny
      const curT = P.toolTypeOf(t, tt), pair = !!P.PARTS_PAIRS[curT];
      const partsCb = h('input', { type: 'checkbox', checked: P.needsParts(curT), disabled: !e || !pair, title: !e ? 'Brak wpisu w PSWT' : pair ? 'Zaznaczone – narzędzie wymaga części' : 'Narzędzie monolityczne nie wymaga części', onchange: async () => {
        partsCb.disabled = true; const nt = P.withParts(curT, partsCb.checked);
        try { if (await setType(t, nt)) { invalidateCatalog(); toast(`${t.productCode}: ${(P.TOOL_TYPES.find((x) => x.id === nt) || {}).label}`); } paint(); if (o.onChanged) o.onChanged(); }
        catch (err) { toast('Nie zapisano: ' + (err.message || err), true); partsCb.checked = !partsCb.checked; partsCb.disabled = false; }
      } });
      tbody.append(h('tr', {}, cell(h('input', { type: 'checkbox', checked: checked.has(t.productCode), onchange: (ev) => { if (ev.target.checked) checked.add(t.productCode); else checked.delete(t.productCode); count.textContent = count.textContent.replace(/zaznaczone: \d+/, 'zaznaczone: ' + checked.size); } }), false),
        ...cols.map((c) => { const v = c.get(t); return cell(c.key === 'state' ? h('span', { style: { color: ok ? '#2e7d32' : '#b45309' } }, v) : v, !c.num, c.key === 'code' ? { fontWeight: 600 } : {}); }), cell(partsCb, false, { textAlign: 'center' }), cell(sel)));
    }
  }
  const clearBtn = h('button', { class: 'btn small', onclick: () => { st.filters = {}; st.sorts = []; save(); paint(); } }, 'Wyczyść filtry kolumn');
  const colBtn = h('button', { class: 'btn small', onclick: () => openColumnPicker({ cols: COLS.map(({ key, title }) => ({ key, title })), visible: new Set(COLS.filter((c) => !st.hidden.has(c.key)).map((c) => c.key)), standard: [], storageKey: 'toolbase', userKey: '',
    onApply: (set) => { st.hidden = new Set(COLS.filter((c) => !set.has(c.key)).map((c) => c.key)); lsSet(LS_HID, [...st.hidden]); paint(); } }) }, 'Kolumny…');
  // 👁 Moje widoki: własne filtry, sortowanie i kolumny (views/myViews.js)
  const views = myViewsButton({ key: 'toolbase', columns: () => COLS, options: (c, f) => filterOptions(baseTools, COLS, f, val, c),
    get: () => ({ filters: st.filters, sorts: st.sorts, cols: COLS.filter((c) => !st.hidden.has(c.key)).map((c) => c.key) }),
    set: (x) => { st.filters = x.filters; st.sorts = x.sorts; if (x.cols) { const on = new Set(x.cols); st.hidden = new Set(COLS.filter((c) => !on.has(c.key)).map((c) => c.key)); lsSet(LS_HID, [...st.hidden]); } save(); paint(); },
    reset: () => { st.filters = {}; st.sorts = []; st.hidden = new Set(['loc']); lsSet(LS_HID, [...st.hidden]); save(); paint(); } });
  clear(box).append(h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '6px' } }, h('b', {}, 'Baza narzędzi (GOD)'), bulkSel, bulk, views.el, colBtn, clearBtn, count,
      h('span', { class: 'muted', style: { fontSize: '12px' } }, 'Kliknij nagłówek kolumny: filtr i sortowanie (Enter zatwierdza). Zmiana typu zapisuje się od razu.')),
    h('div', { style: { overflow: 'auto', maxHeight: '70vh' } }, h('table', { class: 't', style: { width: '100%' } }, thead, tbody)));
  paint();
}
