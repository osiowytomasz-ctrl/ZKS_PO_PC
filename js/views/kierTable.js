// Tabela danych dla modułu Kierownik: przewijana z „wirtualizacją” wierszy (rysuje tylko widoczne – działa płynnie na dziesiątkach tysięcy wierszy),
// sortowanie po nagłówku, filtry kolumn jak w arkuszu (okno z ui.js), wyszukiwarka, wiersz sum, paski danych, kopiowanie i zapis CSV.
import { h, clear, toast, modal, columnFilterDialog } from '../ui.js';
import { helmetImg } from './foremanUi.js';
import { toTsv, toCsv } from '../logic/kierownik.js';
import { dmyValue } from '../logic/common.js';
import { myViewsButton } from './myViews.js';

let EXPORT_OK = true;
let STATION_STYLER = null;
let PERSON_MARK = null;
/** Brygadzista: funkcja (nazwisko) → bool; kolumny z `person: true` dostają ikonę kasku przy nazwisku brygadzisty. */
export const setPersonMark = (f) => { PERSON_MARK = f; };
/** Kolory stanowisk z Harmonogramu / Grafiku w tabelach Kierownika: kolumna z `station: true` (tekst = nazwa maszyny / stanowiska) dostaje {background, color}. */
export const setStationStyler = (f) => { STATION_STYLER = f; };
/** Kopiowanie i CSV w tabelach (prawo „Kopiowanie tabel i eksport” z tabeli uprawnień). */
export const allowExport = (b) => { EXPORT_OK = !!b; };
export const exportAllowed = () => EXPORT_OK;
const collator0 = new Intl.Collator('pl', { numeric: true, sensitivity: 'base' });
// daty DD.MM.RRRR [GG:MM] – chronologicznie (rok > miesiąc > dzień > godzina > minuta), reszta – naturalnie
const collator = { compare: (a, b) => { const da = dmyValue(a), db = dmyValue(b); return da !== null && db !== null ? Math.sign(da - db) : collator0.compare(a, b); } };
export function downloadText(name, text, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
export async function copyText(text, msg = 'Skopiowano do schowka.') { try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast('Nie udało się skopiować.', true); } }

/**
 * cols: [{ key, label, num?:bool, get?(row), fmt?(v,row)→tekst, render?(row)→Node, w?, align?, sum?:bool|fn(rows), bar?:bool, title?, filter?:bool (domyślnie true dla tekstu), cls?(row) }]
 * opts: { rows, rowH, height, onRow(row), search, sort:{key,dir}, name, footer, emptyText, toolbar:[Node], selected(row)→bool, rowClass(row), myViews – przycisk „👁 Widoki” (własne filtry, sortowanie, szukanie, kolumny) }
 * Zwraca { el, setRows(rows), view() – aktualnie widoczna lista po filtrach i sortowaniu, refresh() }.
 */
export function dataTable({ cols: allCols, rows = [], rowH = 26, height = 520, onRow = null, search = true, sort = null, name = 'kierownik', footer = true, emptyText = 'Brak danych dla wybranych filtrów.', toolbar = [], rowClass = null, pad = 8, copyPicker = false, myViews = false } = {}) {
  const st = { rows, sort: sort ? { ...sort } : null, filters: {}, q: '', list: [], top: 0 };
  // ukrywanie kolumn (zapamiętane na tym komputerze osobno dla każdej tabeli); filtry ukrytych kolumn nadal działają
  const hideKey = 'kr.hide.' + name; let hidden = new Set(); try { hidden = new Set(JSON.parse(localStorage.getItem(hideKey) || '[]')); } catch { /* bez pamięci */ }
  let cols = allCols.filter((c) => !hidden.has(c.key)); if (!cols.length) cols = allCols.slice();
  const saveHidden = () => { try { localStorage.setItem(hideKey, JSON.stringify([...hidden])); } catch { /* bez pamięci */ } cols = allCols.filter((c) => !hidden.has(c.key)); if (!cols.length) { hidden.clear(); cols = allCols.slice(); } lastRange = ''; recompute(); };
  const getV = (r, c) => (c.get ? c.get(r) : r[c.key]);
  const txt = (r, c) => { const v = getV(r, c); return c.fmt ? String(c.fmt(v, r) ?? '') : v === null || v === undefined ? '' : String(v); };
  const colMax = {};
  const scroller = h('div', { class: 'kr-tscroll', style: { height: typeof height === 'number' ? height + 'px' : height } });
  const info = h('span', { class: 'muted', style: { fontSize: '12px' } });
  const qIn = h('input', { type: 'search', placeholder: 'Szukaj w tabeli…', class: 'kr-q', oninput: () => { st.q = qIn.value; recompute(true); } });
  const clearBtn = h('button', { class: 'btn small', title: 'Usuń filtry kolumn i wyszukiwanie', onclick: () => { st.filters = {}; st.q = ''; qIn.value = ''; recompute(true); } }, '✕ Filtry');
  // 👁 Moje widoki (views/myViews.js): sortowanie tabeli Kierownika to jedna kolumna – w widoku pierwsza z listy
  const views = myViews ? myViewsButton({ key: 'kr.' + name, columns: () => allCols.map((c) => ({ key: c.key, title: c.label })), oneSort: true,
    options: (c, f) => optionsFor(allCols.find((x) => x.key === c.key) || c, f),
    get: () => ({ filters: st.filters, sorts: st.sort ? [{ key: st.sort.key, ascending: st.sort.dir === 1 }] : [], q: st.q, cols: cols.map((c) => c.key) }),
    set: (x) => { st.filters = x.filters; st.sort = x.sorts[0] ? { key: x.sorts[0].key, dir: x.sorts[0].ascending ? 1 : -1 } : sort ? { ...sort } : null; st.q = x.q || ''; qIn.value = st.q; if (x.cols) { const on = new Set(x.cols); hidden = new Set(allCols.filter((c) => !on.has(c.key)).map((c) => c.key)); saveHidden(); } else recompute(true); },
    reset: () => { st.filters = {}; st.sort = sort ? { ...sort } : null; st.q = ''; qIn.value = ''; hidden = new Set(); saveHidden(); } }) : null;
  const bar = h('div', { class: 'kr-ttools' }, search ? qIn : null, views ? views.el : null, clearBtn, info, h('span', { style: { flex: 1 } }),
    ...toolbar,
    h('button', { class: 'btn small', title: 'Pokaż / ukryj kolumny tej tabeli', onclick: (e) => colsMenu(e.currentTarget) }, '▦ Kolumny'),
    ...(!EXPORT_OK ? [] : [h('button', { class: 'btn small', title: 'Kopiuj widoczne wiersze (do Excela / maila)', onclick: () => (copyPicker ? pickCopyCols() : copyText(toTsv(matrix()), 'Skopiowano tabelę (wklej do Excela).')) }, '⧉ Kopiuj'),
    h('button', { class: 'btn small', title: 'Zapisz widoczne wiersze jako CSV', onclick: () => downloadText(name + '.csv', toCsv(matrix())) }, '⬇ CSV')]));
  const root = h('div', { class: 'kr-table', style: { position: 'relative' } }, bar, scroller);
  const matrix = () => [cols.map((c) => c.label), ...st.list.map((r) => cols.map((c) => (c.num ? getV(r, c) : txt(r, c))))];

  function recompute(resetScroll = false) {
    let list = st.rows;
    for (const c of allCols) { const f = st.filters[c.key]; if (f) list = list.filter((r) => f.has(txt(r, c))); }
    const q = st.q.trim().toLowerCase();
    if (q) list = list.filter((r) => cols.some((c) => txt(r, c).toLowerCase().includes(q)));
    if (st.sort) {
      const c = cols.find((x) => x.key === st.sort.key), dir = st.sort.dir;
      if (c) { const dec = list.map((r) => [getV(r, c), r]); dec.sort((a, b) => { const x = a[0], y = b[0]; const d = c.num ? (x ?? -Infinity) - (y ?? -Infinity) : collator.compare(String(x ?? ''), String(y ?? '')); return dir * (Number.isNaN(d) ? 0 : d); }); list = dec.map((p) => p[1]); }
    }
    st.list = list; st.ver = (st.ver || 0) + 1;
    for (const c of cols) if (c.bar) { let m = 0; for (const r of list) { const v = Number(getV(r, c)); if (v > m) m = v; } colMax[c.key] = m; }
    const filt = Object.keys(st.filters).length > 0 || q;
    info.textContent = `${list.length.toLocaleString('pl-PL')}${filt ? ' z ' + st.rows.length.toLocaleString('pl-PL') : ''} wierszy`;
    clearBtn.style.display = filt ? '' : 'none';
    if (views) views.refresh();
    if (resetScroll) scroller.scrollTop = 0;
    paint();
  }

  const head = () => h('thead', {}, h('tr', {}, ...cols.map((c) => {
    const on = st.sort && st.sort.key === c.key, fl = !!st.filters[c.key];
    return h('th', { class: 'click' + (fl ? ' filtered' : ''), style: { textAlign: c.num ? 'right' : (c.align || 'left'), minWidth: c.w ? c.w + 'px' : '', width: c.w ? c.w + 'px' : '', top: 0 }, title: c.title || c.label, onclick: (e) => {
      if (e.target.closest('.kr-fbtn')) return;
      st.sort = on && st.sort.dir === 1 ? { key: c.key, dir: -1 } : { key: c.key, dir: on ? 1 : (c.num ? -1 : 1) }; recompute();
    } }, c.label, on ? (st.sort.dir === 1 ? ' ▲' : ' ▼') : '', c.filter === false ? null : h('span', { class: 'kr-fbtn' + (fl ? ' on' : ''), title: 'Filtr kolumny', onclick: (e) => { e.stopPropagation(); openFilter(c); } }, '▾'));
  })));
  // wartości kolumny [c] przy filtrach [filters] (bez filtra tej kolumny) – okno filtra w nagłówku i w oknie widoku
  function optionsFor(c, filters) {
    const others = st.rows.filter((r) => allCols.every((x) => x.key === c.key || !filters[x.key] || filters[x.key].has(txt(r, x))));
    const cnt = new Map(); for (const r of others) { const v = txt(r, c); cnt.set(v, (cnt.get(v) || 0) + 1); }
    for (const r of st.rows) { const v = txt(r, c); if (!cnt.has(v)) cnt.set(v, 0); }
    return [...cnt].map(([value, count]) => ({ value, count })).sort((a, b) => collator.compare(a.value, b.value));
  }
  function openFilter(c) {
    const options = optionsFor(c, st.filters);
    columnFilterDialog({ title: c.label, options, activeFilter: st.filters[c.key], activeSort: st.sort && st.sort.key === c.key ? st.sort.dir === 1 : null, onApply: (f, s) => { if (f) st.filters[c.key] = f; else delete st.filters[c.key]; if (s !== null && s !== undefined) st.sort = { key: c.key, dir: s ? 1 : -1 }; recompute(true); } });
  }

  /** „Kopiuj” z wyborem kolumn do udostępnienia (zapamiętany osobno dla tabeli). */
  function pickCopyCols() {
    const key = 'kr.copycols.' + name; let saved = null; try { saved = JSON.parse(localStorage.getItem(key) || 'null'); } catch { /* bez pamięci */ }
    const sel = new Set(saved ? allCols.filter((c) => saved.includes(c.key)).map((c) => c.key) : cols.map((c) => c.key)); if (!sel.size) cols.forEach((c) => sel.add(c.key));
    const boxes = allCols.map((c) => { const cb = h('input', { type: 'checkbox', checked: sel.has(c.key), onchange: () => { if (cb.checked) sel.add(c.key); else sel.delete(c.key); } }); return h('label', { style: { display: 'block', margin: '2px 0' } }, cb, ' ' + c.label); });
    const m = modal('Kopiuj – wybierz kolumny do udostępnienia', h('div', {}, h('div', { class: 'muted', style: { fontSize: '12px', marginBottom: '6px' } }, `Skopiowane zostaną widoczne wiersze (${st.list.length}) w wybranych kolumnach – wklej je w Excelu albo mailu.`),
      h('div', { style: { maxHeight: '50vh', overflow: 'auto' } }, ...boxes),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => { boxes.forEach((l) => { l.firstChild.checked = true; }); allCols.forEach((c) => sel.add(c.key)); } }, 'Zaznacz wszystkie'), h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'),
        h('button', { class: 'btn primary', onclick: () => {
          const use = allCols.filter((c) => sel.has(c.key)); if (!use.length) return toast('Zaznacz co najmniej jedną kolumnę.', true);
          try { localStorage.setItem(key, JSON.stringify(use.map((c) => c.key))); } catch { /* bez pamięci */ }
          copyText(toTsv([use.map((c) => c.label), ...st.list.map((r) => use.map((c) => (c.num ? getV(r, c) : txt(r, c))))]), 'Skopiowano tabelę (wklej do Excela).'); m.close();
        } }, 'Kopiuj'))));
  }
  let menu = null;
  function colsMenu(btn) {
    if (menu) { menu.remove(); menu = null; return; }
    const away = (e) => { if (menu && !menu.contains(e.target) && !btn.contains(e.target)) { menu.remove(); menu = null; document.removeEventListener('mousedown', away, true); } };
    menu = h('div', { class: 'kr-colmenu', style: { position: 'absolute', zIndex: 30, background: '#fff', color: '#000', border: '1px solid #666', boxShadow: '0 6px 18px rgba(0,0,0,.3)', padding: '8px', maxHeight: '60vh', overflow: 'auto', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '3px' } },
      ...allCols.map((c) => h('label', { style: { whiteSpace: 'nowrap' } }, h('input', { type: 'checkbox', checked: !hidden.has(c.key), onchange: (e) => { if (e.target.checked) hidden.delete(c.key); else hidden.add(c.key); saveHidden(); } }), ' ' + c.label)),
      h('button', { class: 'btn small', onclick: () => { hidden.clear(); saveHidden(); menu.querySelectorAll('input').forEach((i) => { i.checked = true; }); } }, 'Pokaż wszystkie'));
    root.append(menu); const rr = root.getBoundingClientRect(), br = btn.getBoundingClientRect();
    menu.style.top = br.bottom - rr.top + 2 + 'px'; menu.style.left = Math.max(0, Math.min(br.left - rr.left, rr.width - menu.offsetWidth - 4)) + 'px';
    document.addEventListener('mousedown', away, true);
  }

  let lastRange = '';
  function paint() {
    const n = st.list.length, vh = scroller.clientHeight || (typeof height === 'number' ? height : 500), total = n * rowH;
    const first = Math.max(0, Math.floor(scroller.scrollTop / rowH) - pad), last = Math.min(n, Math.ceil((scroller.scrollTop + vh) / rowH) + pad);
    const key = `${first}-${last}-${n}-${st.ver}`;
    if (key === lastRange) return; lastRange = key;
    const tbody = h('tbody', {});
    if (first > 0) tbody.append(h('tr', { style: { height: first * rowH + 'px' } }, h('td', { colspan: cols.length, style: { padding: 0, border: 0 } })));
    for (let i = first; i < last; i++) {
      const r = st.list[i];
      tbody.append(h('tr', { class: (onRow ? 'click ' : '') + (rowClass ? rowClass(r) || '' : ''), style: { height: rowH + 'px' }, onclick: onRow ? () => onRow(r) : null }, ...cols.map((c) => {
        const v = getV(r, c); let content;
        if (c.render) content = c.render(r); else content = txt(r, c);
        const td = h('td', { class: c.cls ? c.cls(r) : '', style: { textAlign: c.num ? 'right' : (c.align || 'left'), whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: (c.w ? c.w : 260) + 'px', height: rowH + 'px', padding: '0 6px' }, title: c.render ? '' : txt(r, c) }, content);
        if (c.person && PERSON_MARK && PERSON_MARK(txt(r, c))) td.prepend(helmetImg());
        if (c.style) Object.assign(td.style, c.style(r) || {});
        else if (c.station && STATION_STYLER) Object.assign(td.style, STATION_STYLER(txt(r, c)) || {});
        if (c.bar && colMax[c.key] > 0 && Number(v) > 0) td.style.background = `linear-gradient(90deg, rgba(78,121,167,.28) ${Math.min(100, Number(v) / colMax[c.key] * 100)}%, transparent 0)`;
        return td;
      })));
    }
    if (last < n) tbody.append(h('tr', { style: { height: (n - last) * rowH + 'px' } }, h('td', { colspan: cols.length, style: { padding: 0, border: 0 } })));
    const tfoot = footer && cols.some((c) => c.sum) && n ? h('tfoot', {}, h('tr', {}, ...cols.map((c, ci) => {
      let v = ''; if (c.sum) { const s = typeof c.sum === 'function' ? c.sum(st.list) : st.list.reduce((a, r) => a + (Number(getV(r, c)) || 0), 0); v = c.fmt ? c.fmt(s, null) : s; } else if (ci === 0) v = 'Razem';
      return h('td', { style: { textAlign: c.num ? 'right' : 'left', fontWeight: 700, padding: '0 6px' } }, v);
    }))) : null;
    const tbl = h('table', { class: 't kr-t' }, head(), tbody, tfoot);
    if (!n) { clear(scroller); scroller.append(h('table', { class: 't kr-t' }, head()), h('div', { class: 'muted', style: { padding: '14px' } }, emptyText)); return; }
    const sy = scroller.scrollTop; clear(scroller); scroller.append(tbl); scroller.scrollTop = sy;
    void total;
  }
  scroller.addEventListener('scroll', () => { const first = Math.floor(scroller.scrollTop / rowH); if (Math.abs(first - (st.top || 0)) >= 3) { st.top = first; paint(); } }, { passive: true });
  recompute();
  return { el: root, setRows(r) { st.rows = r; lastRange = ''; recompute(); }, view: () => st.list, refresh() { lastRange = ''; paint(); } };
}
