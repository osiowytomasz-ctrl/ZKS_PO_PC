// Narzędziownia → Zużycie: rejestry zużycia ZP (płytki skrawające – zapisuje je też Skaner przy pobraniu części) i ZwG (wiertła, gwintowniki, trepany).
// Źródło danych zależy od trybu przejścia z arkusza do bazy (migrationStore: sheet / dual / db): „arkusz” – odczyt karty z arkusza, „równolegle” i „tylko baza” – baza Firebase,
// bez kolumn liczonych arkusza (stan, rodzaj, koszt – niepotrzebne). Przejście: tylko GOD, okno „⇄ Migracja” (import, porównanie, tryb).
import { parseTsv } from './cellGrid.js';
import { h, clear, api, toast, modal, confirmBox } from '../ui.js';
import { pswtSnapshot } from '../pswtSnap.js';
import { getMode, MODES } from '../migrationStore.js';
import { loadReg, appendReg, importReg, deleteReg, updateReg } from '../regStore.js';
import { firebase } from '../fb.js';
import { REGISTERS, entriesFromSheet, displayRows, compareRegister, makeRegEntry, makeManualEntry, ZP_STATUSES, applyZpStatus } from '../logic/regDb.js';
import { sheetTable } from './sheetTable.js';
import { openMigrationDialog } from './migrationDialog.js';
import { moduleLevelOf } from '../logic/moduleLevels.js';
import { toolroomAccess } from '../logic/toolroomAccess.js';

export function mountZuzycie(el, ctx) {
  const st = { key: 'zp', modes: {}, loading: false };
  const userName = () => (ctx.user && (ctx.user.name || ctx.user.email)) || '';
  const tra = () => toolroomAccess(moduleLevelOf(ctx.user, 'narzedziownia'));
  const isGod = () => tra().correctUsage;   // korekty: wpis ręczny, usuwanie wpisów
  const canAdd = () => tra().addUsage;
  const canMigrate = () => tra().migrateUsage;
  // narzędziownia (MASTER, GOD): wpis płytek ze statusem (BRAK WPISU, WPIS ZA PRACOWNIKA, ZBROJENIE) i zmiana statusu / pracownika zaznaczonego wpisu ZP
  const canStatus = () => canAdd() && st.key === 'zp';
  const status = h('span', { class: 'muted' });
  const tables = {};
  const holder = h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } });
  const tabs = h('div', { class: 'tabs' });
  const cfg = () => REGISTERS[st.key];
  const modeOf = () => st.modes[st.key] || 'sheet';

  // zaznaczony wiersz (kliknięcie) – do usunięcia przez GOD-a; tabela nie jest edytowalna
  const sel = { key: '', n: null };
  const isSel = (r) => r && r._n != null && sel.key === st.key && sel.n === r._n;
  const tableFor = (key) => (tables[key] = tables[key] || sheetTable({ storageKey: 'zuzycie_' + key, defaultVisible: 12, userKey: (ctx.user && (ctx.user.email || ctx.user.name)) || '',
    rowStyle: (r) => (isSel(r) ? { background: '#d3e3fd' } : null),
    onRow: (r) => { if (!(isGod() || canStatus()) || modeOf() === 'sheet' || r._n == null) return; if (isSel(r)) { sel.n = null; } else { sel.key = st.key; sel.n = r._n; sel.row = r; } paintTabs(); tableFor(st.key).redraw(); } }));
  const addBtn = h('button', { class: 'btn primary', style: { display: 'none' }, onclick: () => addDialog() }, '+ Dodaj wpis ZwG');
  // tylko GOD (tryby „równolegle” i „tylko baza”): ręczny wpis jak ze Skanera (z dopiskiem „wpis ręczny” przy nazwisku) i usunięcie zaznaczonego wpisu (bez śladu zmiany)
  const plusBtn = h('button', { class: 'btn small', style: { display: 'none' }, onclick: () => manualDialog() }, '＋ Wpis ręczny');
  const minusBtn = h('button', { class: 'btn small danger', style: { display: 'none' }, onclick: () => deleteSelected() }, '− Usuń zaznaczony wpis');
  const statusBtn = h('button', { class: 'btn small', style: { display: 'none' }, onclick: () => statusDialog() }, '✎ Status / pracownik');
  // Cofanie i ponawianie (ZP i ZwG): dopisanie wpisów (ręczne, ZwG) cofa się usunięciem ich z bazy, usunięcie wpisu – dopisaniem go z tym samym numerem
  const hist = { undo: [], redo: [] };
  const stripN = (e) => { const { n: _n, ...rest } = e; return rest; };
  const record = (kind, key, items) => { if (!items.length) return; hist.undo.push({ kind, key, items }); if (hist.undo.length > 50) hist.undo.shift(); hist.redo = []; paintTabs(); };
  async function runHist(from, to, reverse) {
    const act = from.pop(); if (!act) return;
    const doAdd = reverse ? act.kind === 'del' : act.kind === 'add';   // co faktycznie robimy teraz: dopisujemy czy usuwamy
    if (modeOf() === 'sheet') { from.push(act); toast('Cofanie dostępne w trybie „równolegle” albo „tylko baza”', true); return; }
    try {
      const done = [];
      for (const it of act.items) {
        if (doAdd) { const r = await appendReg(act.key, stripN(it.entry), it.n); done.push({ n: r.n, entry: it.entry }); }
        else { await deleteReg(act.key, it.n); done.push(it); }
      }
      to.push({ kind: act.kind, key: act.key, items: done });
      toast((reverse ? 'Ponowiono' : 'Cofnięto') + `: ${doAdd ? 'dopisanie' : 'usunięcie'} wpisów ${REGISTERS[act.key].short} (${done.length})` + (modeOf() === 'dual' ? ' – w arkuszu wiersze zostają, popraw je tam osobno' : ''));
      st.key = act.key; await load();
    } catch (e) { from.push(act); toast('Nie wykonano: ' + (e.message || e), true); }
    paintTabs();
  }
  const undoBtn = h('button', { class: 'btn small', title: 'Cofnij ostatnią zmianę wpisów (dopisanie albo usunięcie)', onclick: () => runHist(hist.undo, hist.redo, false) }, '↶ Cofnij');
  const redoBtn = h('button', { class: 'btn small', title: 'Ponów cofniętą zmianę wpisów', onclick: () => runHist(hist.redo, hist.undo, true) }, '↷ Ponów');
  const reloadBtn = h('button', { class: 'btn', onclick: () => load() }, 'Odśwież');
  const migBtn = h('button', { class: 'btn small', style: { display: 'none' }, title: 'Przejście rejestru z arkusza do bazy: tryb, import, porównanie (tylko GOD)', onclick: () => migration() }, '⇄ Migracja');

  function paintTabs() {
    clear(tabs);
    for (const k of Object.keys(REGISTERS)) tabs.append(h('button', { class: st.key === k ? 'on' : '', onclick: () => { st.key = k; paintTabs(); show(); load(); } }, REGISTERS[k].name));
    addBtn.style.display = st.key === 'zwg' && modeOf() !== 'sheet' && canAdd() ? '' : 'none';
    migBtn.style.display = canMigrate() ? '' : 'none';
    plusBtn.style.display = isGod() || canStatus() ? '' : 'none'; minusBtn.style.display = isGod() ? '' : 'none'; statusBtn.style.display = canStatus() ? '' : 'none';
    for (const b of [undoBtn, redoBtn]) b.style.display = (isGod() || canAdd()) && modeOf() !== 'sheet' ? '' : 'none';
    undoBtn.disabled = !hist.undo.length; redoBtn.disabled = !hist.redo.length;
    const sheet = modeOf() === 'sheet', picked = sel.key === st.key && sel.n != null;
    plusBtn.disabled = sheet; minusBtn.disabled = sheet || !picked; statusBtn.disabled = sheet || !picked;
    statusBtn.title = sheet ? 'Dostępne w trybie „równolegle” albo „tylko baza” (Migracja)' : picked ? 'Nadaj zaznaczonemu wpisowi status (BRAK WPISU, WPIS ZA PRACOWNIKA, ZBROJENIE) albo wskaż pracownika' : 'Najpierw kliknij wiersz';
    plusBtn.title = sheet ? 'Dostępne w trybie „równolegle” albo „tylko baza” (Migracja)' : st.key === 'zp' ? 'Dopisz wpis jak ze Skanera – ręczny (GOD) albo ze statusem: BRAK WPISU, WPIS ZA PRACOWNIKA, ZBROJENIE' : 'Dopisz wpis jak ze Skanera, z dopiskiem „wpis ręczny” przy nazwisku (tylko GOD)';
    minusBtn.title = sheet ? 'Dostępne w trybie „równolegle” albo „tylko baza” (Migracja)' : picked ? 'Usuń zaznaczony wpis z bazy – bez śladu zmiany (tylko GOD)' : 'Najpierw kliknij wiersz, który ma zostać usunięty';
  }
  function show() { clear(holder).append(tableFor(st.key).el); }

  /** Kolumny tabeli: tytuły z cfg.heads, klucz = numer kolumny. */
  const colsOf = (c) => c.heads.map((t, i) => ({ key: String(i), idx: i, title: t }));

  async function load() {
    if (st.loading) return; st.loading = true; reloadBtn.disabled = true;
    const c = cfg(), t = tableFor(st.key);
    try {
      st.modes[st.key] = await getMode(c.key, true); paintTabs();
      let rows = [];
      if (modeOf() === 'sheet') {
        status.textContent = `Czytanie karty ${c.short} z arkusza…`;
        const d = await api('baseSheet', [c.short], { timeoutMs: 300000 });
        rows = (d.values || []).slice(c.dataStart - 1).filter((r) => String(r[c.cols.code] ?? '').trim()).map((r) => c.heads.map((_, i) => String(r[i] ?? '')));
        status.textContent = `Karta ${c.short} z arkusza (${MODES.sheet}) · wpisów: ${rows.length}`;
      } else {
        status.textContent = `Wczytywanie ${c.short} z bazy…`;
        const entries = await loadReg(c.key);
        rows = displayRows(c, entries, { extraWho: true });
        status.textContent = `${c.short} z bazy Firebase (${MODES[modeOf()]}) · wpisów: ${entries.length}`;
      }
      sel.n = null;
      const cols = colsOf(c); if (modeOf() !== 'sheet' && c.cols.who == null) cols.push({ key: String(cols.length), idx: cols.length, title: 'Dodał (baza)' });
      t.setData(cols, rows.reverse(), (r, col) => String(r[col.idx] ?? ''), { defaultVisible: cols.length });   // najnowsze na górze
      paintTabs();
    } catch (e) { status.textContent = 'Błąd: ' + (e.code === 'permission-denied' ? 'brak uprawnień (opublikuj reguły Firestore: reg_zp, reg_zwg)' : /Nieznana karta|UNKNOWN_FN/i.test(e.message || '') ? 'w Apps Script brak karty w Baza.gs – wgraj nowy Baza.gs i wdróż API.' : e.message || e); }
    st.loading = false; reloadBtn.disabled = false;
  }

  function migration() {
    const c = cfg();
    openMigrationDialog({ title: `Migracja rejestru ${c.short}: arkusz → baza`, domain: c.key, exportKey: c.key.toUpperCase(), user: userName(),
      dbWarning: c.key === 'zp' ? 'Pobranie części w Skanerze (PC) zapisze się tylko w bazie, a dostępną ilość program liczy z bazy (PSWT, Zakupy, ZP, ZwG, ZN).' : 'Wpisy ZwG zapisują się tylko w bazie.',
      importFn: async () => {
        const d = await api('baseSheet', [c.short], { timeoutMs: 300000 }), entries = entriesFromSheet(c, d.values || []);
        if (!(await confirmBox(`Import ${c.short} do bazy`, `Zastąpić wpisy ${c.short} w bazie wpisami z arkusza (${entries.length})? Wpisy dodane w bazie po ostatnim imporcie przepadną.`, 'Importuj'))) return 'Anulowano.';
        await importReg(c.key, entries, userName()); await load();
        return `Zaimportowano wpisów: ${entries.length}.`;
      },
      compareFn: async () => {
        const d = await api('baseSheet', [c.short], { timeoutMs: 300000 }), entries = await loadReg(c.key);
        return compareRegister(c, d.values || [], entries);
      },
      onMode: async () => { await load(); } });
  }

  /** Nowy wpis ZwG (tylko w trybach z bazą): w trybie „równolegle” najpierw karta ZwG w arkuszu (numer wiersza), potem baza. */
  function addDialog() {
    const c = REGISTERS.zwg;
    const codes = [];
    pswtSnapshot().then((snap) => { for (const r of ((snap && snap.data && snap.data.rows) || [])) { const code = String(r[1] ?? '').trim(); if (code && Number(r[0]) >= 2000 && Number(r[0]) < 4000) codes.push(code); } list.replaceChildren(...codes.slice(0, 3000).map((x) => h('option', { value: x }))); }).catch(() => {});
    const list = h('datalist', { id: 'zwg-codes' });
    const code = h('input', { type: 'text', list: 'zwg-codes', placeholder: 'np. Φ6,8 Lr30', style: { width: '100%' }, autocomplete: 'off' });
    const qty = h('input', { type: 'number', min: 1, step: 1, value: '1', style: { width: '90px' } });
    const date = h('input', { type: 'date', value: new Date().toISOString().slice(0, 10) });
    const note = h('div', { class: 'muted', style: { minHeight: '18px', fontSize: '12px' } });
    const row = (label, el2) => h('label', { style: { display: 'block', margin: '6px 0' } }, h('div', { class: 'muted', style: { fontSize: '12px' } }, label), el2);
    const save = h('button', { class: 'btn primary', onclick: async () => {
      const r = makeRegEntry({ code: code.value, qty: qty.value, date: date.value, who: userName() });
      if (r.error) { note.textContent = r.error; note.style.color = '#c62828'; return; }
      save.disabled = true; note.style.color = ''; note.textContent = 'Zapisywanie…';
      try {
        let n = null;
        if (modeOf() === 'dual') { const res = await api('zwgAddEntry', [{ code: r.entry.code, qty: r.entry.qty, date: r.entry.at }]); n = res && res.row; }
        const added = await appendReg('zwg', r.entry, n); record('add', 'zwg', [{ n: added.n, entry: r.entry }]);
        m.close(); toast('Dodano wpis ZwG' + (n ? ` (wiersz ${n})` : '')); await load();
      } catch (e) { save.disabled = false; note.style.color = '#c62828'; note.textContent = /Nieznana funkcja|UNKNOWN_FN/i.test(e.message || '') ? 'W Apps Script brak funkcji zwgAddEntry – wgraj nowe Baza.gs i Api.gs oraz wdróż API.' : 'Błąd zapisu: ' + (e.message || e); }
    } }, 'Zapisz');
    const m = modal('Dodaj wpis ZwG (zużycie wiertła / gwintownika / trepana)', h('div', {}, list, row('Wymiary / symbol z PSWT', code), row('Ilość', qty), row('Data pobrania', date), note,
      h('div', { class: 'actions' }, save, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'))), { wide: true });
    setTimeout(() => code.focus(), 0);
  }

  /**
   * Ręczny wpis zużycia (tylko GOD): taki sam jak ze Skanera (symbol, ilość, data i godzina, osoba), a przy nazwisku dopisek „wpis ręczny”.
   * Zapis tylko w bazie – w trybie „równolegle” trafia do arkusza dopiero z eksportu (okno Migracji).
   */
  function manualDialog() {
    if (!(isGod() || canStatus()) || modeOf() === 'sheet') return;
    const c = cfg(), key = st.key;
    const sf = key === 'zp' ? statusFields({ god: isGod() }) : null;
    const codes = [];
    const list = h('datalist', { id: 'man-codes' });
    pswtSnapshot().then((snap) => {
      for (const r of ((snap && snap.data && snap.data.rows) || [])) { const code = String(r[1] ?? '').trim(), a = Number(r[0]); if (code && (key === 'zp' ? a < 1000 : a >= 2000 && a < 4000)) codes.push(code); }
      list.replaceChildren(...codes.slice(0, 3000).map((x) => h('option', { value: x })));
    }).catch(() => {});
    // tabela do 10 pozycji (symbol + ilość) – zapis wszystkich niepustych wierszy jednym kliknięciem
    const MAX = 10, note = h('div', { class: 'muted', style: { minHeight: '18px', fontSize: '12px' } });
    const rows = Array.from({ length: MAX }, () => ({
      code: h('input', { type: 'text', list: 'man-codes', placeholder: key === 'zp' ? 'symbol płytki / oprzyrządowania' : 'np. Φ6,8 Lr30', style: { width: '100%', boxSizing: 'border-box' }, autocomplete: 'off' }),
      qty: h('input', { type: 'number', min: 1, step: 'any', style: { width: '80px', boxSizing: 'border-box' } }),
    }));
    // wklejanie z Excela / arkusza (kolumny: symbol, ilość – jak w Zakupach): blok rozlewa się w dół od aktywnego wiersza
    rows.forEach((r, i) => { for (const [el2, c0] of [[r.code, 0], [r.qty, 1]]) el2.addEventListener('paste', (e) => {
      const txt = (e.clipboardData || window.clipboardData).getData('text'); if (!/[\t\n]/.test(txt.replace(/\n+$/, ''))) return;
      e.preventDefault();
      const block = parseTsv(txt).filter((l) => l.some((x) => String(x).trim()));
      let used = 0;
      block.forEach((l, dr) => { const t = rows[i + dr]; if (!t) return; used++; const vals = c0 === 0 ? l : [t.code.value, ...l];
        t.code.value = String(vals[0] ?? '').trim(); const q = String(vals[1] ?? '').trim().replace(',', '.'); t.qty.value = /^[0-9.]+$/.test(q) ? q : ''; });
      if (used < block.length) { note.style.color = '#c62828'; note.textContent = `Wklejono ${used} z ${block.length} wierszy – tabela ma najwyżej ${MAX} pozycji.`; } else { note.style.color = ''; note.textContent = `Wklejono ${used} wierszy.`; }
    }); });
    // Enter w symbolu / ilości – następny wiersz (jak w arkuszu)
    rows.forEach((r, i) => { for (const el2 of [r.code, r.qty]) el2.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const t = rows[i + 1]; if (t) (el2 === r.code ? r.qty : t.code).focus(); } }); });
    const mark = (el2, bad) => { el2.style.outline = bad ? '2px solid #c62828' : ''; };
    const save = h('button', { class: 'btn primary', onclick: async () => {
      const todo = []; let err = '';
      rows.forEach((r, i) => {
        mark(r.code, false); mark(r.qty, false);
        if (!r.code.value.trim() && !r.qty.value.trim()) return;
        const q = r.qty.value.trim() === '' ? '1' : r.qty.value;   // pusta ilość = 1
        const x = makeManualEntry({ code: r.code.value, qty: q, who: userName(), ...(sf ? sf.value() : {}) });
        if (x.error) { mark(r.code, !r.code.value.trim()); mark(r.qty, !!r.code.value.trim()); err = err || `Wiersz ${i + 1}: ${x.error}`; return; }
        if (codes.length && !codes.some((c0) => c0.toLowerCase() === x.entry.code.toLowerCase())) { mark(r.code, true); err = err || `Wiersz ${i + 1}: nie ma takiego symbolu w PSWT – wybierz z listy podpowiedzi.`; return; }
        todo.push(x.entry);
      });
      if (err) { note.textContent = err; note.style.color = '#c62828'; return; }
      if (!todo.length) { note.textContent = 'Wpisz co najmniej jedną pozycję.'; note.style.color = '#c62828'; return; }
      save.disabled = true; note.style.color = '';
      let done = 0; const added = [];
      try { for (const entry of todo) { note.textContent = `Zapisywanie ${done + 1} z ${todo.length}…`; const res = await appendReg(key, entry, null); added.push({ n: res.n, entry }); done++; } record('add', key, added); m.close(); toast(`Dopisano wpisy ręczne: ${done} (${c.short})`); await load(); }
      catch (e) { record('add', key, added); save.disabled = false; note.style.color = '#c62828'; note.textContent = `Błąd zapisu po ${done} z ${todo.length}: ` + (e.message || e) + (done ? ' – zapisane wiersze są już w bazie, nie dopisuj ich ponownie.' : ''); if (done) await load(); }
    } }, 'Dodaj wpisy');
    const table = h('table', { class: 't', style: { width: '100%', borderCollapse: 'collapse' } },
      h('thead', {}, h('tr', {}, h('th', { style: { width: '28px' } }, '#'), h('th', {}, key === 'zp' ? 'Symbol płytki / oprzyrządowania (z PSWT)' : 'Wymiary / symbol z PSWT'), h('th', { style: { width: '90px' } }, 'Ilość'))),
      h('tbody', {}, ...rows.map((r, i) => h('tr', {}, h('td', { class: 'muted', style: { textAlign: 'center' } }, i + 1), h('td', {}, r.code), h('td', {}, r.qty)))));
    const m = modal(`Wpis ręczny – ${c.short}`, h('div', {}, list, sf ? sf.el : '',
      h('p', { class: 'muted', style: { fontSize: '12px', margin: '0 0 6px' } }, `Do ${MAX} pozycji naraz. Wpis jak ze Skanera: data i godzina z chwili zapisu, osoba z dopiskiem „wpis ręczny”. Pusta ilość = 1. Zapis tylko w bazie` + (modeOf() === 'dual' ? ' – w trybie „równolegle” przenieś go do arkusza eksportem z okna Migracji (inaczej kolejny import z arkusza go usunie).' : '.')),
      table, note,
      h('div', { class: 'actions' }, save, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'))), { wide: true });
    setTimeout(() => rows[0].code.focus(), 0);
  }

  /** Pracownicy z Grafiku (gr_meta/main) – podpowiedzi „za pracownika”. */
  let peopleCache = null;
  async function peopleNames() {
    if (peopleCache) return peopleCache;
    try { const { sdk, db } = await firebase(); const s = await sdk.getDoc(sdk.doc(db, 'gr_meta', 'main')); peopleCache = ((s.exists() && s.data().people) || []).filter((p) => !p.sep).map((p) => String(p.name || '').trim()).filter(Boolean).sort((a, b) => a.localeCompare(b, 'pl')); }
    catch { peopleCache = []; }
    return peopleCache;
  }
  /** Pola „Status” i „Za pracownika” (ZP). [god] – także zwykły wpis ręczny bez statusu. Wynik: { el, value() → { status, za } }. */
  function statusFields({ god = false, status = '', za = '' } = {}) {
    const pick = h('select', {}, ...(god ? [h('option', { value: '' }, '— bez statusu (wpis ręczny) —')] : []), ...ZP_STATUSES.map((x) => h('option', { value: x }, x)));
    pick.value = status || (god ? '' : 'WPIS ZA PRACOWNIKA');
    const id = 'zp-people-' + Math.random().toString(36).slice(2, 8);
    const list = h('datalist', { id });
    const who = h('input', { type: 'text', list: id, value: za, placeholder: 'nazwisko i imię z Grafiku', autocomplete: 'off', style: { width: '260px' } });
    const hint = h('span', { class: 'muted', style: { fontSize: '12px' } });
    const paint = () => { hint.textContent = pick.value === 'WPIS ZA PRACOWNIKA' ? 'wymagany' : pick.value ? 'opcjonalnie' : ''; who.disabled = !pick.value; };
    pick.addEventListener('change', paint); paint();
    peopleNames().then((n) => list.replaceChildren(...n.map((x) => h('option', { value: x }))));
    const el = h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', flexWrap: 'wrap', margin: '0 0 8px' } }, list,
      h('span', { class: 'muted', style: { fontSize: '12px' } }, 'Status'), pick, h('span', { class: 'muted', style: { fontSize: '12px' } }, 'Za pracownika'), who, hint);
    return { el, value: () => ({ status: pick.value, za: pick.value ? who.value.trim() : '' }) };
  }
  /** Status / pracownik zaznaczonego wpisu ZP (narzędziownia): zmiana jednego wpisu w bazie; pusty status przywraca pierwotną osobę. */
  async function statusDialog() {
    if (!canStatus() || modeOf() === 'sheet' || sel.key !== st.key || sel.n == null) return;
    const n = sel.n, raw = (await loadReg('zp')).find((x) => x.n === n);
    if (!raw) { toast('Nie znaleziono wpisu – odśwież tabelę', true); return; }
    const sf = statusFields({ god: true, status: raw.st || '', za: raw.za || '' });
    const note = h('div', { class: 'muted', style: { minHeight: '18px', fontSize: '12px' } });
    const save = h('button', { class: 'btn primary', onclick: async () => {
      const v = sf.value(), chk = applyZpStatus(raw, { ...v, by: userName() });
      if (chk.error) { note.style.color = '#c62828'; note.textContent = chk.error; return; }
      save.disabled = true;
      try {
        const res = await updateReg('zp', n, (e) => applyZpStatus(e, { ...v, by: userName() }));
        if (res && res.error) throw new Error(res.error === 'badrow' ? 'wpis nie istnieje' : res.error);
        m.close(); toast(v.status ? `Wpis ZP: ${v.status}` : 'Zdjęto status wpisu ZP'); await load();
      } catch (e) { save.disabled = false; note.style.color = '#c62828'; note.textContent = 'Nie zapisano: ' + (e.message || e); }
    } }, 'Zapisz');
    const m = modal('Status wpisu ZP', h('div', {},
      h('p', { style: { margin: '0 0 8px' } }, `${raw.code} – ${String(raw.qty).replace('.', ',')} szt · ${String(raw.at || '').replace('T', ' ')} · ${raw.who || '—'}`),
      sf.el,
      h('p', { class: 'muted', style: { fontSize: '12px', margin: '0 0 6px' } }, 'Osoba montująca zmieni się na wybranego pracownika ze statusem i dopiskiem, kto zmienił wpis. „— bez statusu —” przywraca pierwotną osobę.' + (modeOf() === 'dual' ? ' W trybie „równolegle” arkusz się nie zmienia.' : '')),
      note, h('div', { class: 'actions' }, save, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'))));
  }

  /** Odjęcie zużycia = usunięcie zaznaczonego wpisu z bazy (tylko GOD): bez wpisu korygującego i bez śladu zmiany. */
  async function deleteSelected() {
    if (!isGod() || modeOf() === 'sheet' || sel.key !== st.key || sel.n == null) return;
    const c = cfg(), r = sel.row, txt = r ? c.heads.map((x, i) => `${x}: ${String(r[i] ?? '') || '—'}`).join(' · ') : '#' + sel.n;
    if (!(await confirmBox(`Usuń wpis ${c.short}`, `Usunąć z bazy zaznaczony wpis?\n${txt}\nZużycie w PSWT zmniejszy się o jego ilość. Nie zostanie żaden ślad zmiany.` + (modeOf() === 'dual' ? '\nW trybie „równolegle” wiersz w arkuszu zostaje – usuń go tam osobno, inaczej kolejny import go przywróci.' : ''), 'Usuń'))) return;
    try { const raw = (await loadReg(st.key)).find((x) => x.n === sel.n); await deleteReg(st.key, sel.n); if (raw) record('del', st.key, [{ n: raw.n, entry: stripN(raw) }]); sel.n = null; toast(`Usunięto wpis ${c.short}`); await load(); }
    catch (e) { toast('Nie usunięto: ' + (e.message || e), true); }
  }

  el.style.display = 'flex'; el.style.flexDirection = 'column'; el.style.gap = '6px'; el.style.height = '100%';
  el.append(h('div', { class: 'row panel', style: { flexWrap: 'wrap', gap: '6px', alignItems: 'center' } }, tabs, migBtn, h('span', { class: 'grow' }), status, undoBtn, redoBtn, plusBtn, statusBtn, minusBtn, addBtn, reloadBtn), holder);
  paintTabs(); show(); load();
}
