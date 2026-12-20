// Narzędziownia → Kartoteka pracownika: narzędzia przypisane na stałe do pracownika (elektronarzędzia, ręczne, pomocnicze, pomiarowe; bez narzędzi skrawających obróbczych).
// Po lewej pracownicy (z Grafiku i z kartotek), po prawej kartoteka wybranego: na stanie, przypisywanie, zwrot, historia zwróconych, wydruk z miejscem na podpisy.
// Szukanie narzędzia u wszystkich („kto ma wiertarkę E-7”). Zmiany – narzędziowiec (MASTER / GOD, tabela uprawnień: Kartoteka).
import { h, clear, toast, modal, confirmBox, filterHeader, columnFilterDialog } from '../ui.js';
import { visibleRows, filterOptions, sortRows } from '../logic/tableFilter.js';
import { updateSorts, sortLabels } from '../logic/common.js';
import { viewMemory } from '../logic/viewMemory.js';
import { myViewsButton } from './myViews.js';
import * as K from '../logic/kartoteka.js';
import { watchKartoteka, grafikPeople, saveItem, deleteItem } from '../kartotekaStore.js';
import { toolroomAccess } from '../logic/toolroomAccess.js';
import { moduleLevelOf } from '../logic/moduleLevels.js';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = (q) => String(q ?? '').replace('.', ',');

export function mountKartoteka(el, ctx) {
  const tra = () => toolroomAccess(moduleLevelOf(ctx.user, 'narzedziownia'));
  const canEdit = () => tra().editKartoteka;
  const isGod = () => tra().level === 'god';
  const me = () => (ctx.user && (ctx.user.name || ctx.user.email)) || '';
  const st = { docs: new Map(), people: [], sel: localStorage.getItem('zks.kart.sel') || '', q: '', onlyWith: localStorage.getItem('zks.kart.onlyWith') === '1', showRet: false, err: '', loaded: false };
  let off = null;

  const status = h('span', { class: 'muted' });
  const qInput = h('input', { type: 'search', placeholder: 'Szukaj pracownika…', style: { width: '100%', boxSizing: 'border-box' }, oninput: () => { st.q = qInput.value; paintList(); } });
  const onlyBox = h('input', { type: 'checkbox', checked: st.onlyWith, onchange: () => { st.onlyWith = onlyBox.checked; localStorage.setItem('zks.kart.onlyWith', st.onlyWith ? '1' : '0'); paintList(); } });
  const findInput = h('input', { type: 'search', placeholder: 'Kto ma narzędzie? (nazwa, nr ewid.)', style: { width: '260px' }, oninput: () => paintFind() });
  const findBox = h('div', {});
  const list = h('div', { class: 'kart-list', style: { overflowY: 'auto', flex: 1, minHeight: 0, border: '1px solid #ccc', background: '#fff' } });
  const card = h('div', { style: { flex: 1, minWidth: 0, overflow: 'auto' } });

  const workers = () => K.workerList(st.people, st.docs);
  const selWorker = () => workers().find((w) => w.key === st.sel) || null;

  function paintList() {
    const q = st.q.trim().toLowerCase();
    const ws = workers().filter((w) => (!q || w.name.toLowerCase().includes(q)) && (!st.onlyWith || w.count > 0));
    clear(list);
    if (!ws.length) list.append(h('div', { class: 'muted', style: { padding: '6px' } }, st.loaded ? 'Brak pracowników.' : 'Wczytywanie…'));
    for (const w of ws) list.append(h('div', { class: 'kart-worker' + (w.key === st.sel ? ' on' : ''), title: w.inGrafik ? '' : 'Nie ma go w Grafiku (np. były pracownik) – kartoteka zostaje',
      onclick: () => { st.sel = w.key; localStorage.setItem('zks.kart.sel', w.key); st.showRet = false; paintList(); paintCard(); } },
      h('span', { style: { flex: 1, fontStyle: w.inGrafik ? '' : 'italic' } }, w.name), w.count ? h('span', { class: 'kart-badge' }, String(w.count)) : null));
  }

  function paintFind() {
    const r = K.findTool(st.docs, findInput.value);
    clear(findBox);
    if (!findInput.value.trim()) return;
    findBox.append(h('div', { class: 'panel', style: { margin: '4px 0', fontSize: '12px' } },
      r.length ? h('div', {}, h('b', {}, `Znaleziono: ${r.length}`), ...r.slice(0, 50).map((x) => h('div', { style: { cursor: 'pointer', padding: '1px 0' }, onclick: () => { st.sel = x.key; paintList(); paintCard(); } },
        h('b', {}, x.worker), ` – ${K.catLabel(x.item.cat)}: ${x.item.name}`, x.item.inv ? ` (${x.item.inv})` : '', ` · ${num(x.item.qty)} szt · od ${K.plDate(x.item.at)}`)))
        : h('span', { class: 'muted' }, 'Nikt nie ma takiego narzędzia na stanie.')));
  }

  /** Okno pozycji: nowa ([item] null) albo edycja. */
  function itemDialog(w, item = null) {
    const cat = h('select', {}, ...K.CATEGORIES.map((c) => h('option', { value: c.id, selected: item ? item.cat === c.id : false }, c.label)));
    if (!item) cat.value = localStorage.getItem('zks.kart.cat') || 'reczne';
    const names = [...new Set([...st.docs.values()].flatMap((d) => Object.values((d && d.items) || {}).map((x) => x && x.name)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pl'));
    const dl = h('datalist', { id: 'kart-names' }, ...names.slice(0, 2000).map((n) => h('option', { value: n })));
    const name = h('input', { type: 'text', list: 'kart-names', maxLength: K.MAX_TEXT, value: item ? item.name : '', placeholder: 'np. Wkrętarka Makita DDF485', style: { width: '100%', boxSizing: 'border-box' }, autocomplete: 'off' });
    const inv = h('input', { type: 'text', maxLength: 80, value: item ? item.inv || '' : '', placeholder: 'nr ewidencyjny / seryjny (opcjonalnie)', style: { width: '100%', boxSizing: 'border-box' } });
    const qty = h('input', { type: 'number', min: 1, step: 'any', value: item ? item.qty : 1, style: { width: '90px' } });
    const at = h('input', { type: 'date', value: item ? item.at : today() });
    const note = h('input', { type: 'text', maxLength: K.MAX_TEXT, value: item ? item.note || '' : '', style: { width: '100%', boxSizing: 'border-box' } });
    const msg = h('div', { style: { color: '#c62828', fontSize: '12px', minHeight: '16px' } });
    const row = (label, x) => h('div', { style: { margin: '5px 0' } }, h('div', { class: 'muted', style: { fontSize: '12px' } }, label), x);
    const save = h('button', { class: 'btn primary', onclick: async () => {
      const r = K.makeItem({ cat: cat.value, name: name.value, inv: inv.value, qty: qty.value, at: at.value, note: note.value }, item ? item.by : me(), today());
      if (r.error) { msg.textContent = r.error; return; }
      save.disabled = true; localStorage.setItem('zks.kart.cat', cat.value);
      try {
        const fields = item ? { ...r.item, ret: item.ret || '', retBy: item.retBy || '', updBy: me() } : r.item;
        await saveItem(w.key, w.name, item ? item.id : K.newId(), fields);
        m.close(); toast(item ? 'Zapisano zmiany' : `Przypisano: ${r.item.name} → ${w.name}`);
        if (!item) setTimeout(() => itemDialog(w), 0);   // seria wpisów: od razu następne okno (Anuluj kończy)
      } catch (e) { save.disabled = false; msg.textContent = 'Nie zapisano: ' + (e.code === 'permission-denied' ? 'brak uprawnień (opublikuj reguły Firestore – tr_kart)' : e.message || e); }
    } }, item ? 'Zapisz' : 'Przypisz');
    const m = modal(item ? `Narzędzie – ${w.name}` : `Przypisz narzędzie – ${w.name}`, h('div', { style: { minWidth: '420px' } }, dl,
      row('Rodzaj', cat), row('Nazwa narzędzia', name), row('Nr ewidencyjny / seryjny', inv),
      h('div', { class: 'row', style: { gap: '16px' } }, row('Ilość (szt.)', qty), row('Data wydania', at)), row('Uwagi', note), msg,
      h('p', { class: 'muted', style: { fontSize: '11px', margin: '4px 0' } }, 'Tylko narzędzia na stałe na stanie pracownika – bez narzędzi skrawających obróbczych.'),
      h('div', { class: 'actions' }, save, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'))));
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') save.click(); });
    setTimeout(() => name.focus(), 0);
  }

  function returnDialog(w, it) {
    const d = h('input', { type: 'date', value: today() });
    const save = h('button', { class: 'btn primary', onclick: async () => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d.value)) { toast('Podaj datę zwrotu', true); return; }
      save.disabled = true;
      try { await saveItem(w.key, w.name, it.id, { ret: d.value, retBy: me(), upd: Date.now() }); m.close(); toast(`Zwrot: ${it.name}`); }
      catch (e) { save.disabled = false; toast('Nie zapisano: ' + (e.message || e), true); }
    } }, 'Zwrot');
    const m = modal('Zwrot narzędzia', h('div', {}, h('p', {}, h('b', {}, it.name), it.inv ? ` (${it.inv})` : '', ` · ${num(it.qty)} szt · ${w.name}`),
      h('div', { class: 'row', style: { gap: '8px' } }, h('span', { class: 'muted' }, 'Data zwrotu'), d),
      h('p', { class: 'muted', style: { fontSize: '11px' } }, 'Pozycja zostaje w historii kartoteki (zwrócone).'),
      h('div', { class: 'actions' }, save, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'))));
  }

  function printCard(w, doc) {
    const items = K.itemsOf(doc), s = K.summary(doc);
    const rows = items.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(K.catLabel(x.cat))}</td><td>${esc(x.name)}</td><td>${esc(x.inv || '')}</td><td style="text-align:right">${esc(num(x.qty))}</td><td>${esc(K.plDate(x.at))}</td><td>${esc(x.note || '')}</td><td></td></tr>`).join('');
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Kartoteka – ${esc(w.name)}</title><style>
      body{font-family:Arial,sans-serif;font-size:11px;margin:16px} h1{font-size:16px;margin:0 0 4px} table{border-collapse:collapse;width:100%;margin-top:8px}
      th,td{border:1px solid #444;padding:3px 5px;vertical-align:top} th{background:#eee} .sig{display:flex;justify-content:space-between;margin-top:40px} .sig div{width:40%;border-top:1px solid #000;text-align:center;padding-top:3px}
      </style></head><body><h1>Kartoteka narzędzi pracownika: ${esc(w.name)}</h1>
      <div>Stan na dzień ${esc(K.plDate(today()))} · pozycji: ${s.positions} · sztuk: ${esc(num(s.pieces))}</div>
      <table><thead><tr><th>Lp.</th><th>Rodzaj</th><th>Nazwa narzędzia</th><th>Nr ewid. / seryjny</th><th>Ilość</th><th>Wydano</th><th>Uwagi</th><th>Podpis</th></tr></thead><tbody>${rows || '<tr><td colspan="8">Brak narzędzi na stanie.</td></tr>'}</tbody></table>
      <div class="sig"><div>Podpis pracownika</div><div>Podpis narzędziowca</div></div></body></html>`;
    if (window.zks && window.zks.printReport) window.zks.printReport(html, { pageSize: 'A4', landscape: false }).catch((e) => toast('Nie wydrukowano: ' + (e.message || e), true));
    else { const wnd = window.open('', '_blank'); if (wnd) { wnd.document.write(html); wnd.document.close(); wnd.print(); } }
  }

  // tabela kartoteki: filtr i sortowanie w nagłówkach kolumn (jak autofiltr), widoczne kolumny i 👁 Moje widoki – wspólne dla „na stanie” i „zwrócone”
  const KCOLS = [
    { key: 'cat', title: 'Rodzaj', get: (it) => K.catLabel(it.cat), left: true }, { key: 'name', title: 'Nazwa narzędzia', get: (it) => it.name || '', left: true, bold: true },
    { key: 'inv', title: 'Nr ewid. / seryjny', get: (it) => it.inv || '', left: true }, { key: 'qty', title: 'Ilość', get: (it) => num(it.qty) },
    { key: 'at', title: 'Wydano', get: (it) => K.plDate(it.at), isDate: true }, { key: 'by', title: 'Wydał', get: (it) => it.by || '', left: true },
    { key: 'ret', title: 'Zwrócono', get: (it) => K.plDate(it.ret), isDate: true, ret: true }, { key: 'retBy', title: 'Przyjął', get: (it) => it.retBy || '', left: true, ret: true },
    { key: 'note', title: 'Uwagi', get: (it) => it.note || '', left: true, wrap: true },
  ];
  const kval = (it, c) => c.get(it);
  const kt = { filters: {}, sorts: [], cols: null };
  const kmem = viewMemory('kartoteka.items', kt, ['filters', 'sorts', 'cols']); kmem.load();
  const kVisible = (returned) => KCOLS.filter((c) => (returned || !c.ret) && (!Array.isArray(kt.cols) || !kt.cols.length || kt.cols.includes(c.key)));
  let kAll = [];   // pozycje bieżącej karty – wartości do filtrów w oknie widoku
  const kviews = myViewsButton({ key: 'kartoteka.items', columns: () => KCOLS, options: (c, f) => filterOptions(kAll, KCOLS, f, kval, c),
    get: () => ({ filters: kt.filters, sorts: kt.sorts, cols: Array.isArray(kt.cols) && kt.cols.length ? kt.cols : KCOLS.map((c) => c.key) }),
    set: (x) => { kt.filters = x.filters; kt.sorts = x.sorts; if (x.cols) kt.cols = x.cols; kmem.save(); paintCard(); },
    reset: () => { kt.filters = {}; kt.sorts = []; kt.cols = null; kmem.save(); paintCard(); } });

  function itemTable(w, all, returned) {
    const edit = canEdit(), cols = kVisible(returned), labels = sortLabels(kt.sorts); kAll = all;
    const items = sortRows(visibleRows(all, KCOLS, kt.filters, kval), KCOLS, kt.sorts, kval);
    const head = cols.map((c) => filterHeader(c, { filtered: !!kt.filters[c.key], label: labels[c.key], onclick: () => {
      const cur = kt.sorts.find((x) => x.key === c.key);
      columnFilterDialog({ title: c.title, options: filterOptions(all, KCOLS, kt.filters, kval, c), activeFilter: kt.filters[c.key], activeSort: cur ? cur.ascending : null, dateRange: !!c.isDate,
        onApply: (f, so) => { if (f) kt.filters[c.key] = f; else delete kt.filters[c.key]; kt.sorts = updateSorts(kt.sorts, c.key, so); kmem.save(); paintCard(); } });
    } }));
    const tbl = h('table', { class: 't', style: { width: '100%' } },
      h('thead', {}, h('tr', {}, ...head, ...(edit ? [h('th', {}, '')] : []))),
      h('tbody', {}, ...items.map((it) => h('tr', { style: returned ? { color: '#777' } : {} },
        ...cols.map((c) => h('td', { class: c.left ? 'left' : '', style: c.wrap ? { maxWidth: '260px', whiteSpace: 'normal' } : c.bold ? { fontWeight: 600 } : {} }, c.get(it))),
        ...(edit ? [h('td', { style: { whiteSpace: 'nowrap' } },
          returned ? h('button', { class: 'btn small', title: 'Cofnij zwrot – narzędzie znów na stanie', onclick: async () => { try { await saveItem(w.key, w.name, it.id, { ret: '', retBy: '', upd: Date.now() }); } catch (e) { toast('Nie zapisano: ' + (e.message || e), true); } } }, '↶ Na stan')
            : h('button', { class: 'btn small', onclick: () => returnDialog(w, it) }, 'Zwrot'),
          ' ', h('button', { class: 'btn small', title: 'Zmień dane pozycji', onclick: () => itemDialog(w, it) }, '✎'),
          isGod() ? [' ', h('button', { class: 'btn small danger', title: 'Usuń pozycję (pomyłka) – bez śladu w historii (GOD)', onclick: async () => {
            if (!(await confirmBox('Usuń pozycję', `Usunąć „${it.name}” z kartoteki ${w.name} bez śladu? Zwykle lepiej użyć „Zwrot”.`, 'Usuń'))) return;
            try { await deleteItem(w.key, it.id); } catch (e) { toast('Nie usunięto: ' + (e.message || e), true); }
          } }, '✕')] : null)] : [])))));
    return items.length < all.length ? h('div', {}, tbl, h('div', { class: 'muted', style: { fontSize: '12px', padding: '2px 4px' } }, `Pokazano ${items.length} z ${all.length} (filtry kolumn)`)) : tbl;
  }

  function paintCard() {
    clear(card);
    const w = selWorker();
    if (st.err) card.append(h('div', { class: 'err', style: { padding: '8px' } }, st.err));
    if (!w) { card.append(h('div', { class: 'muted', style: { padding: '12px' } }, 'Wybierz pracownika z listy po lewej.')); return; }
    const doc = st.docs.get(w.key) || { name: w.name, items: {} };
    const items = K.itemsOf(doc), ret = K.itemsOf(doc, { returned: true }), s = K.summary(doc);
    kviews.refresh();
    const cats = K.CATEGORIES.filter((c) => s.byCat[c.id]).map((c) => `${c.label}: ${num(s.byCat[c.id])}`).join(' · ');
    card.append(
      h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '6px' } },
        h('h2', { style: { margin: 0 } }, w.name), h('span', { class: 'muted' }, `na stanie: ${s.positions} poz. / ${num(s.pieces)} szt.` + (cats ? ` (${cats})` : '')), h('span', { class: 'grow' }),
        kviews.el, Object.keys(kt.filters).length || kt.sorts.length ? h('button', { class: 'btn small', onclick: () => { kt.filters = {}; kt.sorts = []; kmem.save(); paintCard(); } }, 'Wyczyść filtry') : null,
        canEdit() ? h('button', { class: 'btn primary', onclick: () => itemDialog(w) }, '+ Przypisz narzędzie') : null,
        h('button', { class: 'btn', title: 'Wydruk kartoteki z miejscem na podpisy', onclick: () => printCard(w, doc) }, '🖨 Drukuj')),
      items.length ? itemTable(w, items, false) : h('div', { class: 'muted', style: { padding: '8px' } }, 'Brak narzędzi na stanie.' + (canEdit() ? ' Użyj „+ Przypisz narzędzie”.' : '')),
      ret.length ? h('div', { style: { marginTop: '10px' } },
        h('button', { class: 'btn small', onclick: () => { st.showRet = !st.showRet; paintCard(); } }, (st.showRet ? '▾' : '▸') + ` Historia – zwrócone (${ret.length})`),
        st.showRet ? itemTable(w, ret, true) : null) : null);
  }

  async function start() {
    status.textContent = 'Wczytywanie…';
    st.people = await grafikPeople();
    try {
      off = await watchKartoteka((m) => { st.docs = m; st.loaded = true; st.err = ''; status.textContent = `Kartotek: ${m.size}`; paintList(); paintCard(); paintFind(); },
        (e) => { st.err = e.code === 'permission-denied' ? 'Brak dostępu do kartoteki (opublikuj reguły Firestore – tr_kart).' : 'Błąd bazy: ' + (e.message || e); st.loaded = true; paintList(); paintCard(); });
    } catch (e) { st.err = 'Błąd połączenia z bazą: ' + (e.message || e); paintCard(); }
  }

  el.style.display = 'flex'; el.style.flexDirection = 'column'; el.style.gap = '6px'; el.style.height = '100%';
  el.append(
    h('div', { class: 'row panel', style: { gap: '8px', alignItems: 'center', flexWrap: 'wrap' } }, h('b', {}, 'Kartoteka pracownika'),
      h('span', { class: 'muted', style: { fontSize: '12px' } }, 'narzędzia na stałe na stanie pracownika: elektronarzędzia, ręczne, pomocnicze, pomiarowe'), h('span', { class: 'grow' }), findInput, status),
    findBox,
    h('div', { style: { display: 'flex', gap: '8px', flex: 1, minHeight: 0 } },
      h('div', { style: { width: '260px', display: 'flex', flexDirection: 'column', gap: '4px', minHeight: 0 } }, qInput,
        h('label', { class: 'muted', style: { fontSize: '11px', display: 'inline-flex', gap: '4px', alignItems: 'center' } }, onlyBox, 'tylko z narzędziami na stanie'), list),
      card));
  paintList(); paintCard(); start();
  return () => { if (off) off(); };
}
