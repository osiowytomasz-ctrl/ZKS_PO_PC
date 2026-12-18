// Przycisk „👁 Widoki ▾” nad tabelą: własne widoki = zapisane filtry kolumn, sortowanie, szukanie i własny zestaw kolumn; klik w nazwę przełącza tabelę na ten widok.
// Wspólny dla modułów (Produkty, Pomiarowe, Zużycie, Narzędziownia, MPP, Wypłaty i premie…). Logika i zapis: logic/myViews.js (na tym komputerze, osobno dla każdej tabeli).
import { h, modal, toast, confirmBox, columnFilterDialog } from '../ui.js';
import { colTiles, sortInfo } from './colTiles.js';
import { unpackFilters } from '../logic/viewMemory.js';
import { updateSorts } from '../logic/common.js';
import { makeView, updateView, applyView, viewMatches, describeView, moveItem, loadViews, storeViews } from '../logic/myViews.js';

/**
 * o: { key – nazwa tabeli (pamięć widoków; tekst albo funkcja – np. osobno dla każdej zakładki tabeli), columns() → [{ key, title }] – wszystkie kolumny tabeli,
 *      get() → { filters, sorts, q, cols (lista / Set widocznych kolumn albo null – tabela nie wybiera kolumn), x? (dodatki modułu) },
 *      set(stan) – tabela przyjmuje stan (filtry, sortowanie, szukanie, kolumny) i rysuje się na nowo,
 *      reset() – opcjonalnie: widok standardowy (bez filtrów, domyślne kolumny),
 *      noCols – tabela bez wyboru kolumn (widok zapisuje tylko filtry),
 *      options(kolumna, filtry) → [{ value, count }] – wartości do okna filtra kolumny w edytorze widoku (jak w nagłówku tabeli, przy filtrach widoku),
 *      oneSort – tabela sortuje tylko po jednej kolumnie, noSort – bez sortowania }
 * Zwraca { el – przycisk, refresh() – odśwież napis (wołać po każdym rysowaniu tabeli) }.
 */
export function myViewsButton(o) {
  const keyOf = () => (typeof o.key === 'function' ? o.key() : o.key);
  let curKey = keyOf(), views = loadViews(curKey);
  const sync = () => { const k = keyOf(); if (k !== curKey) { curKey = k; views = loadViews(k); } };   // inna zakładka tabeli – jej widoki
  const save = () => storeViews(curKey, views);
  const title = (k) => (o.columns().find((c) => c.key === k) || {}).title || k;
  const curState = () => { const s = o.get() || {}; return { ...s, cols: o.noCols ? null : s.cols ?? o.columns().map((c) => c.key) }; };
  const active = () => { sync(); const s = curState(); return views.find((v) => viewMatches(v, s)) || null; };
  const btn = h('button', { class: 'btn mv-btn', title: 'Moje widoki: zapisane własne filtry, sortowanie i kolumny tabeli – klik w nazwę przełącza tabelę na ten widok', onclick: () => menu() });
  function refresh() { const a = active(); btn.textContent = '👁 ' + (a ? a.name : 'Widoki') + ' ▾'; btn.classList.toggle('primary', !!a); }

  function use(v) { o.set(applyView(v, curState(), o.columns().map((c) => c.key))); refresh(); }

  function menu() {
    document.querySelectorAll('.mv-menu').forEach((m) => m.remove());
    const a = active(), r = btn.getBoundingClientRect();
    const item = (label, fn, opt = {}) => h('div', { class: 'mv-item' + (opt.on ? ' on' : ''), title: opt.title || '', onmousedown: (e) => { e.preventDefault(); close(); fn(); } }, label);
    const rows = views.map((v) => h('div', { class: 'mv-row' + (a && a.id === v.id ? ' on' : '') },
      h('span', { class: 'mv-name', title: describeView(v, title), onmousedown: (e) => { e.preventDefault(); close(); use(v); } }, (a && a.id === v.id ? '✔ ' : '') + v.name),
      h('span', { class: 'mv-edit', title: 'Zmień widok (nazwa, filtry, kolumny), kolejność, usuń', onmousedown: (e) => { e.preventDefault(); close(); editor(v); } }, '✎')));
    const m = h('div', { class: 'mv-menu', style: { left: Math.max(4, Math.min(r.left, window.innerWidth - 300)) + 'px', top: r.bottom + 2 + 'px' } },
      h('div', { class: 'mv-head' }, 'Moje widoki'),
      ...(rows.length ? rows : [h('div', { class: 'mv-empty muted' }, 'Brak zapisanych widoków. Ustaw filtry, sortowanie i kolumny, potem „＋ Nowy widok”.')]),
      h('div', { class: 'mv-sep' }),
      item('＋ Nowy widok z bieżących ustawień…', () => editor(null)),
      a ? item(`⟳ Zapisz bieżące ustawienia w „${a.name}”`, () => { views = views.map((x) => (x.id === a.id ? updateView(x, curState()) : x)); save(); refresh(); toast('Zapisano widok „' + a.name + '”'); }) : null,
      o.reset ? item('↺ Widok standardowy (bez filtrów, domyślne kolumny)', () => { o.reset(); refresh(); }) : null);
    document.body.append(m);
    const off = (e) => { if (!m.contains(e.target) && e.target !== btn) close(); };
    function close() { m.remove(); document.removeEventListener('mousedown', off, true); }
    setTimeout(() => document.addEventListener('mousedown', off, true), 0);
  }

  /**
   * Okno widoku: nazwa, szukany tekst i kafelki kolumn „Kolumny: widok, filtr, sort” (views/colTiles.js):
   * klik lewy – kolumna widoczna / ukryta, klik prawy – filtr i sortowanie (to samo okno co w nagłówku tabeli). [v0] = null – nowy z bieżących ustawień.
   */
  function editor(v0) {
    const isNew = !v0, cur = curState(), all = () => o.columns();
    const v = v0 ? JSON.parse(JSON.stringify(v0)) : makeView('', cur, { withCols: !o.noCols });
    // widok bez zapisanych filtrów / kolumn – w oknie startuje od tego, co jest teraz w tabeli (po zapisie widok ustawia już wszystko)
    let filters = v.f != null ? unpackFilters(v.f) : { ...(cur.filters || {}) };
    let sorts = v.f != null ? [...(v.sorts || [])] : [...(cur.sorts || [])];
    const x = v.f != null ? v.x : cur.x;
    // kolejność kafelków z filtrem / sortowaniem: najpierw sortowane (w kolejności sortowania), potem same filtry
    let ord = [...new Set([...sorts.map((y) => y.key), ...Object.keys(filters)])];
    const syncOrd = () => { const has = (k) => !!filters[k] || sorts.some((y) => y.key === k); ord = ord.filter(has); for (const k of [...sorts.map((y) => y.key), ...Object.keys(filters)]) if (!ord.includes(k)) ord.push(k); };
    const reorder = () => { sorts = ord.map((k) => sorts.find((y) => y.key === k)).filter(Boolean); filters = Object.fromEntries(ord.filter((k) => filters[k]).map((k) => [k, filters[k]])); };
    const on = new Set(o.noCols ? [] : v.cols || cur.cols || all().map((c) => c.key));
    const name = h('input', { type: 'text', value: v.name === 'Widok' && isNew ? '' : v.name, placeholder: 'Nazwa widoku, np. „Moje komisy”', style: { width: '100%', padding: '5px 8px' } });
    const qIn = h('input', { type: 'search', value: v.f != null ? v.q || '' : cur.q || '', placeholder: 'Szukany tekst (puste – bez szukania)', style: { width: '100%', padding: '4px 8px' } });
    const tiles = colTiles({
      columns: all,
      visible: (k) => (o.noCols ? null : on.has(k)),
      toggle: (k) => { if (on.has(k)) { if (on.size <= 1) return toast('Widok musi pokazywać co najmniej jedną kolumnę', true); on.delete(k); } else on.add(k); },
      filtered: (k) => !!filters[k],
      sort: (k) => sortInfo(sorts, k),
      onFilter: (c) => {
        if (!o.options) return toast('Ta tabela nie ma filtrów kolumn', true);
        const s = sorts.find((y) => y.key === c.key);
        columnFilterDialog({ title: `${c.title} – w widoku „${name.value.trim() || 'Widok'}”`, options: o.options(c, filters), activeFilter: filters[c.key], activeSort: s ? s.ascending : null,
          dateRange: c.isDate != null ? !!c.isDate : null, noSort: !!o.noSort,
          onApply: (f, srt) => {
            filters = { ...filters }; if (f) filters[c.key] = f; else delete filters[c.key];
            if (srt !== undefined) sorts = o.oneSort ? (srt === null ? sorts.filter((y) => y.key !== c.key) : [{ key: c.key, ascending: srt }]) : updateSorts(sorts, c.key, srt);
            syncOrd(); reorder(); tiles.render();
          } });
      },
      order: { keys: () => ord, move: (a, b) => { ord = moveItem(ord, a, b); reorder(); } },
    });
    const collect = () => {
      const n = makeView(name.value.trim(), { filters, sorts, q: qIn.value.trim(), cols: o.noCols ? null : all().filter((c) => on.has(c.key)).map((c) => c.key), x }, { withCols: !o.noCols });
      return { ...n, id: v.id, x: x !== undefined ? n.x : v.x ?? null };
    };
    const idx = views.findIndex((y) => v0 && y.id === v0.id);
    const move = (d) => { if (idx < 0) return; views = moveItem(views, idx, idx + d); save(); m.close(); refresh(); };
    const store = (show) => {
      const nm = name.value.trim(); if (!nm) { toast('Wpisz nazwę widoku', true); name.focus(); return; }
      const out = collect();
      views = isNew ? [...views, out] : views.map((y) => (y.id === out.id ? out : y)); save(); m.close();
      if (show) use(out); else refresh();
      toast('Zapisano widok „' + nm + '”');
    };
    const m = modal(isNew ? 'Nowy widok' : 'Widok „' + v0.name + '”', h('div', { class: 'mv-editor' },
      h('label', { class: 'mv-lbl' }, 'Nazwa'), name,
      h('label', { class: 'mv-lbl', style: { marginTop: '8px' } }, 'Szukaj'), qIn,
      h('h3', { style: { margin: '10px 0 4px' } }, o.noCols ? 'Kolumny: filtr, sort' : 'Kolumny: widok, filtr, sort'),
      tiles.el,
      isNew ? null : h('div', { class: 'row', style: { gap: '6px', margin: '6px 0' } },
        h('button', { class: 'btn small', title: 'Wyżej na liście widoków', disabled: idx <= 0, onclick: () => move(-1) }, '▲ Wyżej'),
        h('button', { class: 'btn small', title: 'Niżej na liście widoków', disabled: idx < 0 || idx >= views.length - 1, onclick: () => move(1) }, '▼ Niżej')),
      h('div', { class: 'actions' },
        isNew ? null : h('button', { class: 'btn', onclick: async () => { if (!(await confirmBox('Usuń widok', `Usunąć widok „${v0.name}”?`, 'Usuń'))) return; views = views.filter((y) => y.id !== v0.id); save(); m.close(); refresh(); } }, 'Usuń'),
        isNew ? null : h('button', { class: 'btn', title: 'Zapisz jako nowy widok (kopia)', onclick: () => { const c = { ...collect(), id: makeView('x').id, name: (name.value.trim() || v0.name) + ' (kopia)' }; views = [...views, c]; save(); m.close(); refresh(); } }, 'Kopiuj'),
        h('span', { class: 'grow' }),
        h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'),
        h('button', { class: 'btn', onclick: () => store(false) }, 'Zapisz'),
        h('button', { class: 'btn primary', onclick: () => store(true) }, 'Zapisz i pokaż'))), { wide: true });
    setTimeout(() => name.focus(), 0);
  }

  refresh();
  return { el: btn, refresh };
}
