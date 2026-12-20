// Tabela danych z arkusza (Produkty, Pomiarowe): filtr i sortowanie kolumn jak autofiltr w arkuszu (okno filtra z ui.js), wyszukiwanie, wybór widocznych kolumn
// (zapamiętany na tym komputerze), wiersze dociągane partiami. Dane: kolumny [{ key, title, isDate? }] i wiersze (dowolne obiekty) + getValue(wiersz, kolumna) → tekst.
import { h, clear, filterHeader, columnFilterDialog, modal, toast } from '../ui.js';
import { visibleRows, filterOptions, sortRows } from '../logic/tableFilter.js';
import { updateSorts, sortLabels } from '../logic/common.js';
import { viewMemory } from '../logic/viewMemory.js';
import { openColumnPicker } from './columnPicker.js';
import { createCellGrid } from './cellGrid.js';
import { myViewsButton } from './myViews.js';

const PAGE = 500;

/**
 * Tworzy tabelę: { el, setData(columns, rows, getValue, opts), info } – [storageKey] – klucz zapamiętania widocznych kolumn,
 * [onEdit](wiersz, kolumna, nowyTekst, staryTekst) – opcjonalnie: edycja komórek dwuklikiem (Enter zatwierdza, Esc anuluje); funkcja zapisuje i zmienia wiersz (zwraca obietnicę; błąd = komunikat i brak zmiany),
 * Z [onEdit] tabela działa „jak arkusz Google” (views/cellGrid.js): zaznaczanie komórek, strzałki / Tab / Enter, F2 lub dwuklik, wpisanie znaku, Delete, Ctrl+C / X / V, Ctrl+Z / Y, zielona poświata wiersza z zaznaczeniem; [editable](wiersz, kolumna) – czy komórkę wolno zmieniać.
 * [userKey] – użytkownik (własne grupy kolumn w oknie „Widoczne kolumny”).
 * [sections] – sekcje kolumn do wyboru jednym kliknięciem: [{ id, label, test(kolumna) → bool, sub?: [{ id, label, test }] }] (okno „Kolumny…”), [defaultVisible] – ile pierwszych kolumn widać domyślnie, [rowStyle](wiersz) → styl wiersza (np. kolor statusu), [cellStyle](wiersz, kolumna) → styl komórki.
 */
export function sheetTable({ storageKey = '', defaultVisible = 14, rowStyle = null, cellStyle = null, onRow = null, onEdit = null, sections = null, userKey = '', editable = null, readOnlyNote = 'Ta kolumna jest tylko do odczytu', onDraw = null, toolbar = [], pinLast = null, onGrow = null } = {}) {
  // [pinLast](wiersz) – wiersze zawsze na końcu, bez filtrów i sortowania (np. nowe, jeszcze puste); [onGrow](n) → n nowych wierszy (wklejanie poza koniec tabeli, Enter w ostatnim wierszu)
  const st = { cols: [], rows: [], get: (r, c) => String(r[c.key] ?? ''), filters: {}, sorts: [], q: '', vis: null, shown: PAGE, rowFilter: null };   // rowFilter – dodatkowy filtr wierszy z zewnątrz (np. oznaczenia w Produktach)
  const mem = storageKey ? viewMemory('sheet.' + storageKey, st, ['filters', 'sorts', 'q']) : null;   // filtry, sortowanie i szukanie zapamiętane na tym komputerze
  let restored = false;
  const info = h('span', { class: 'muted' });
  const body = h('div', { style: { overflow: 'auto', flex: 1, minHeight: 0, border: '1px solid #ccc', background: '#fff' } });
  const search = h('input', { type: 'search', placeholder: 'Szukaj w widocznych kolumnach…', style: { width: '260px', padding: '4px 8px' }, oninput: () => { st.q = search.value.trim().toLowerCase(); st.shown = PAGE; draw(); } });
  const colBtn = h('button', { class: 'btn', onclick: () => pickColumns() }, 'Kolumny…');
  const clearBtn = h('button', { class: 'btn', onclick: () => { st.filters = {}; st.sorts = []; st.q = ''; search.value = ''; st.shown = PAGE; draw(); } }, 'Wyczyść filtry');
  // 👁 Moje widoki: własne filtry, sortowanie, szukanie i kolumny pod jedną nazwą (views/myViews.js)
  const views = storageKey ? myViewsButton({
    key: 'sheet.' + storageKey, columns: () => st.cols, options: (c, f) => filterOptions(st.rows, st.cols, f, st.get, c),
    get: () => ({ filters: st.filters, sorts: st.sorts, q: st.q, cols: st.vis ? st.cols.filter((c) => st.vis.has(c.key)).map((c) => c.key) : null }),
    set: (x) => { st.filters = x.filters; st.sorts = x.sorts; st.q = x.q || ''; search.value = st.q; if (x.cols) { st.vis = new Set(x.cols); saveVis(); } st.shown = PAGE; draw(); },
    reset: () => { st.filters = {}; st.sorts = []; st.q = ''; search.value = ''; st.vis = new Set(st.cols.slice(0, defaultVisible).map((c) => c.key)); saveVis(); st.shown = PAGE; draw(); },
  }) : null;
  const bar = h('div', { class: 'row', style: { gap: '6px', alignItems: 'center', flexWrap: 'wrap' } }, search, views ? views.el : null, colBtn, clearBtn, ...toolbar, info);   // [toolbar] – własne przyciski; [onDraw](wiersze po filtrach, widoczne kolumny) – po każdym rysowaniu
  const el = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', flex: 1, minHeight: 0 } }, bar, body);

  const loadVis = () => { try { const v = JSON.parse(localStorage.getItem('zks.cols.' + storageKey) || 'null'); return Array.isArray(v) ? new Set(v) : null; } catch { return null; } };
  const saveVis = () => { try { localStorage.setItem('zks.cols.' + storageKey, JSON.stringify([...st.vis])); } catch { /* bez pamięci */ } };
  const visCols = () => st.cols.filter((c) => st.vis.has(c.key));

  function pickColumns() {
    openColumnPicker({ cols: st.cols, visible: st.vis, standard: sections || [], storageKey, userKey, onApply: (set) => { st.vis = set; saveVis(); draw(); } });
  }

  function rowsNow() {
    let rows = visibleRows(pinLast ? st.rows.filter((r) => !pinLast(r)) : st.rows, st.cols, st.filters, st.get);
    if (st.q) { const vc = visCols(); rows = rows.filter((r) => vc.some((c) => st.get(r, c).toLowerCase().includes(st.q))); }
    if (st.rowFilter) rows = rows.filter(st.rowFilter);
    return sortRows(rows, st.cols, st.sorts, st.get);
  }
  const pinned = () => (pinLast ? st.rows.filter((r) => pinLast(r)) : []);
  // Edycja komórek jak w arkuszu (komórki zaznacza i zmienia cellGrid; zapis wykonuje [onEdit])
  const grid = onEdit ? createCellGrid({
    body,
    text: (r, c) => st.get(r, c),
    editable: (r, c) => (editable ? !!editable(r, c) : true),
    readOnlyNote,
    grow: onGrow ? (n) => { const add = onGrow(n) || []; if (add.length) { st.rows.push(...add); draw(); } } : null,
    cellStyle: (r, c) => ({ ...(rowStyle ? rowStyle(r) : null), ...(cellStyle ? cellStyle(r, c) : null) }),
    commit: async (changes) => {
      const out = [];
      for (const ch of changes) {
        try { await onEdit(ch.row, ch.col, ch.text, ch.expect); out.push({ ok: true, text: st.get(ch.row, ch.col) }); }
        catch (e) { out.push({ ok: false, error: e.message || String(e) }); }
      }
      return out;
    },
  }) : null;
  function draw() {
    if (!st.vis) return;
    if (mem) mem.save();
    const vc = visCols(), rows = rowsNow(), labels = sortLabels(st.sorts);
    if (onDraw) onDraw(rows, vc);
    const thead = h('tr', {}, ...vc.map((c) => filterHeader(c, { filtered: !!st.filters[c.key], label: labels[c.key], onclick: () => {
      const cur = st.sorts.find((s) => s.key === c.key);
      columnFilterDialog({ title: c.title, options: filterOptions(st.rows, st.cols, st.filters, st.get, c), activeFilter: st.filters[c.key], activeSort: cur ? cur.ascending : null,
        onApply: (filter, sort) => { if (filter) st.filters[c.key] = filter; else delete st.filters[c.key]; st.sorts = updateSorts(st.sorts, c.key, sort); st.shown = PAGE; draw(); } });
    } })));
    if (grid) {   // tryb arkusza: pierwsze [shown] wierszy
      grid.render(vc.map((c) => { c.left = true; return c; }), rows.slice(0, st.shown).concat(pinned()), thead);
      const tbl = body.querySelector('table'); if (tbl) { tbl.classList.add('sheet-tbl'); tbl.style.width = 'max-content'; tbl.style.minWidth = '100%'; }
      if (rows.length > st.shown) body.append(h('div', { style: { padding: '6px', display: 'flex', gap: '6px' } }, h('button', { class: 'btn', onclick: () => { st.shown += PAGE; draw(); } }, `Pokaż kolejne (${Math.min(PAGE, rows.length - st.shown)})`), h('button', { class: 'btn', onclick: () => { st.shown = rows.length; draw(); } }, 'Pokaż wszystkie')));
      info.textContent = `Pozycji: ${rows.length}${rows.length !== st.rows.length ? ' z ' + st.rows.length : ''}`;
      clearBtn.disabled = !Object.keys(st.filters).length && !st.sorts.length && !st.q;
      if (views) views.refresh();
      return;
    }
    const tbody = h('tbody', {});
    const more = () => {
      const end = Math.min(rows.length, st.shown);
      for (let i = tbody.children.length; i < end; i++) {
        const r = rows[i], rs = rowStyle ? rowStyle(r) : null;
        tbody.append(h('tr', { class: onRow ? 'click' : '', style: rs, onclick: onRow ? () => onRow(r) : null }, ...vc.map((c) => h('td', { class: 'left', style: cellStyle ? cellStyle(r, c) : null }, st.get(r, c)))));
      }
    };
    more();
    clear(body); body.append(h('table', { class: 't sheet-tbl', style: { width: 'max-content', minWidth: '100%' } }, h('thead', {}, thead), tbody));
    if (rows.length > st.shown) body.append(h('div', { style: { padding: '6px', display: 'flex', gap: '6px' } }, h('button', { class: 'btn', onclick: () => { st.shown += PAGE; draw(); } }, `Pokaż kolejne (${Math.min(PAGE, rows.length - st.shown)})`), h('button', { class: 'btn', onclick: () => { st.shown = rows.length; draw(); } }, `Pokaż wszystkie (${rows.length - st.shown})`)));
    info.textContent = `Pozycji: ${rows.length}${rows.length !== st.rows.length ? ' z ' + st.rows.length : ''}`;
    clearBtn.disabled = !Object.keys(st.filters).length && !st.sorts.length && !st.q;
    if (views) views.refresh();
  }
  return {
    el, info,
    setData(columns, rows, getValue = null, opts = {}) {
      st.cols = columns; st.rows = rows; if (getValue) st.get = getValue; st.shown = PAGE;
      if (mem && !restored) { restored = true; mem.load(); search.value = st.q || ''; }   // pierwsze wczytanie: filtry z pamięci; kolejne odświeżenia danych ich nie zerują
      const known = new Set(columns.map((c) => c.key));
      st.filters = Object.fromEntries(Object.entries(st.filters).filter(([k]) => known.has(k))); st.sorts = st.sorts.filter((x) => known.has(x.key));
      const keep = loadVis(); st.vis = keep && columns.some((c) => keep.has(c.key)) ? new Set(columns.filter((c) => keep.has(c.key)).map((c) => c.key)) : new Set(columns.slice(0, opts.defaultVisible || defaultVisible).map((c) => c.key));
      draw();
    },
    redraw: draw,
    /** Dodatkowy filtr wierszy (funkcja wiersz → bool) albo null; rysuje od nowa. */
    setRowFilter(fn) { st.rowFilter = fn || null; st.shown = PAGE; draw(); },
    grid,   // edycja komórek (selection / undo / redo / repaint) – null bez onEdit
    destroy() { if (grid) grid.destroy(); },
  };
}
