// Kierownik – zakładki administracyjne: Dane (historia raportów, surowe wiersze), Jakość danych (kontrola + naprawy), Dane i import
// (status bazy, import z .xlsx, synchronizacja z modułem Raporty, słowniki, parametry, eksport).
import { h, toast, confirmBox, modal, clear } from '../ui.js';
import * as K from '../logic/kierownik.js';
import * as R from '../logic/raporty.js';
import { readXlsx } from '../logic/xlsxRead.js';
import { saveMonths, deleteMonths, saveCfg, cfgToDoc, saveInf, dropCache } from '../kierownikStore.js';
import { fetchReportRows, monthIsos } from './kierLive.js';
import { dataTable, downloadText, copyText } from './kierTable.js';
import { f0, f1, fh, plDate, section, row, note, labeled } from './kierUi.js';
import { kpi } from './kierCharts.js';
import { sheetTable } from './sheetTable.js';
import { applyCell } from '../logic/kierEdit.js';
import { INF_COLS, infFromAoa, mergeInf, aoaFromSheet, histFromSheets, numOf, isNumText } from '../logic/kierIO.js';
import { importSource, exportXlsx, fill } from './kierIO.js';
import { setKomisDict } from '../komisDictStore.js';   // słownik w Raportach i Harmonogramie bez ponownego odczytu

const sumH = (a) => K.sum(a.map((r) => r.h));
function askText(title, label, onOk) {
  const i = h('input', { style: { width: '100%', padding: '6px' }, placeholder: label });
  const m = modal(title, h('div', {}, h('label', { class: 'f' }, h('span', {}, label), i), h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'), h('button', { class: 'btn primary', onclick: () => { const t = i.value.trim(); if (t) { m.close(); onOk(t); } } }, 'OK'))));
  i.focus(); i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const t = i.value.trim(); if (t) { m.close(); onOk(t); } } });
}

// =====================================================================================================  DANE
// Historia raportów jak arkusz (views/sheetTable.js + cellGrid): filtr i sortowanie w każdej kolumnie, szukanie, wybór kolumn, 👁 widoki, zaznaczanie komórek,
// strzałki / Tab / Enter, Ctrl+C. Z prawem kierownik.archEdit (domyślnie MASTER i GOD) – edycja komórek (F2, dwuklik, wpisanie, Ctrl+V, Delete, Ctrl+Z):
// zmiany zapisują się same po chwili do archiwum (kier_hist; wiersz szukany w bazie po treści – logic/kierEdit.js).
const fmtNum = (v) => (v ? String(Math.round(v * 100) / 100).replace('.', ',') : '');
const DANE_COLS = [
  { key: 'date', title: 'Data', isDate: true, get: (r) => plDate(r.date) },
  { key: 'shift', title: 'Zm.', get: (r) => r.shift },
  { key: 'poz', title: 'Poz', get: (r) => String(r.poz ?? '') },
  { key: 'name', title: 'Pracownik', get: (r) => r.nameRaw },
  { key: 'mpk', title: 'Maszyna', get: (r) => r.mpk, ro: true },
  { key: 'kwew', title: 'K_Wew', get: (r) => r.kwew },
  { key: 'op', title: 'Operacja', get: (r) => r.opRaw },
  { key: 'komis', title: 'Komis', get: (r) => r.komisRaw },
  { key: 'client', title: 'Klient', get: (r) => r.client, ro: true },
  { key: 'h', title: 'h', get: (r) => fmtNum(r.h) },
  { key: 'nh', title: 'Nh', get: (r) => fmtNum(r.nhRaw) },
  { key: 'fam', title: 'Rodzina', get: (r) => r.fam, ro: true },
  { key: 'lp', title: 'lp.', get: (r) => r.lp },
  { key: 'canon', title: 'Pracownik (scalony)', get: (r) => r.name, ro: true },
  { key: 'at', title: 'Kod @@', get: (r) => (r.at === null || r.at === undefined ? '' : String(r.at)), ro: true },
  { key: 'kind', title: 'Rodzaj', get: (r) => r.kind, ro: true },
  { key: 'ym', title: 'Miesiąc', get: (r) => r.ym, ro: true },
];
// Kolumna „Jakość” – problemy z zakładki Jakość danych przypisane do wiersza (raport liczony raz na zestaw danych).
let qCache = { ds: null, rep: null, map: null };
function quality(X) {
  if (qCache.ds !== X.ds) { const rep = K.qualityReport(X.ds, { today: X.today }); qCache = { ds: X.ds, rep, map: K.rowIssues(rep) }; }
  return qCache;
}
const Q_COL = (map) => ({ key: 'q', title: 'Jakość', ro: true, get: (r) => K.issueText(map.get(r.i)) });
export function tabDane(box, X) {
  const v = X.view.dane ||= { all: false };
  let recs = v.all ? X.ds.recs : X.recs();
  if (X.subset) { recs = X.ds.recs.filter((r) => X.subset.idx.has(r.i)); }
  const Q = quality(X), cols = [Q_COL(Q.map), ...DANE_COLS];
  // szybki filtr jakości: wszystkie / z problemami / błędy / ostrzeżenia / jeden rodzaj problemu (cała baza zostaje do przeglądania)
  const qOpts = [['', 'Jakość: wszystkie wiersze'], ['any', 'tylko z problemami'], ['błąd', '⛔ tylko błędy'], ['ostrzeżenie', '⚠ tylko ostrzeżenia'], ...Q.rep.filter((it) => (it.all || []).length).map((it) => [it.code, `${it.level === 'błąd' ? '⛔' : it.level === 'ostrzeżenie' ? '⚠' : 'ℹ'} ${it.title} (${it.all.length})`])];
  const qSel = h('select', { title: 'Pokaż tylko wiersze z problemem jakości danych (zakładka Jakość)', onchange: () => { v.q = qSel.value; X.refresh(); } }, ...qOpts.map(([k, l]) => h('option', { value: k, selected: (v.q || '') === k }, l)));
  if (v.q) recs = recs.filter((r) => { const a = Q.map.get(r.i); return a && (v.q === 'any' || a.some((x) => x.code === v.q || x.level === v.q)); });
  const qRefresh = h('button', { class: 'btn small', title: 'Policz kontrolę jakości od nowa (po poprawkach w tabeli)', onclick: () => { qCache = { ds: null }; X.refresh(); } }, '↻ Jakość');
  const canEdit = !!(X.acc && X.acc.archEdit) && !X.subset;
  if (X.subset) box.append(h('div', { class: 'kr-banner' }, `Pokazuję wiersze z kontroli: „${X.subset.title}” (${recs.length.toLocaleString('pl-PL')}). `, h('button', { class: 'btn small', onclick: () => { X.subset = null; X.refresh(); } }, '✕ Pokaż wszystko')));
  else box.append(row(h('label', {}, h('input', { type: 'checkbox', checked: v.all, onchange: (e) => { v.all = e.target.checked; X.refresh(); } }), ' ignoruj filtry globalne (cała historia)'),
    note('Historia raportów jak arkusz: kliknij nagłówek kolumny – filtr i sortowanie (sumują się), strzałki / Tab / Enter – poruszanie, Ctrl+C – kopiowanie zaznaczenia.' +
      (canEdit ? ' Edycja: dwuklik, F2 albo wpisanie znaku, Ctrl+V, Delete, Ctrl+Z / Ctrl+Y. Zmiany zapisują się do archiwum same po chwili. Kolumny szare są wyliczane (słownik, nazwy maszyn).' : ' Poprawianie wierszy: prawo „kierownik.archEdit” (domyślnie MASTER i GOD).'))));
  // ---- zapis zmian (kolejka: po 0,8 s bez edycji wszystkie zmienione wiersze idą do bazy jednym zapisem miesięcy) ----
  const status = h('span', { class: 'muted', style: { fontSize: '12px', minWidth: '160px' } });
  const sums = h('span', { style: { fontSize: '12px', fontWeight: 600 } });
  const pending = new Map();   // indeks wiersza → { orig (stan w bazie), next }
  let timer = null, saving = false;
  const flush = async () => {
    timer = null;
    if (saving) { timer = setTimeout(flush, 500); return; }
    if (!pending.size) return;
    const changes = [...pending.values()].filter((c) => K.encodeRow(c.orig) !== K.encodeRow(c.next)); pending.clear();
    if (!changes.length) { status.textContent = ''; return; }
    saving = true; status.style.color = ''; status.textContent = `Zapisuję ${changes.length} wiersz(y)…`;
    try {
      const { editHistory } = await import('../kierownikStore.js');
      const { missing } = await editHistory(changes, X.rows, X.me());
      if (missing.length) { status.style.color = '#c00000'; status.textContent = `⚠ ${missing.length} wiersz(y) nie znaleziono w bazie`; toast(`Nie zapisano ${missing.length} wierszy: w bazie są już inne (ktoś je zmienił albo kopia jest stara). Pobierz dane z bazy (⬇) i popraw ponownie.`, true); }
      else { status.style.color = '#2e7d32'; status.textContent = `✓ Zapisano (${changes.length}) ${new Date().toLocaleTimeString('pl-PL').slice(0, 5)}`; }
    } catch (e) {
      status.style.color = '#c00000'; status.textContent = '⚠ Błąd zapisu';
      toast('Zapis archiwum: ' + (e.message || e) + (/permission/i.test(String(e && (e.code || e.message))) ? ' – opublikuj reguły Firestore (backend/firestore.rules) albo sprawdź prawo kierownik.archEdit.' : ''), true);
      for (const c of changes) { const k = X.rows.indexOf(c.next); if (k >= 0 && !pending.has(k)) pending.set(k, c); }   // ponowna próba przy następnej zmianie
    } finally { saving = false; }
  };
  const onEdit = async (rec, col, text) => {
    const cur = X.rows[rec.i], next = applyCell(cur, col.key, text);
    const p = pending.get(rec.i); pending.set(rec.i, { orig: p ? p.orig : cur, next });
    X.rows[rec.i] = next;
    const nr = K.buildDataset([next], X.inf, X.cfg).recs[0];
    Object.assign(rec, nr, { i: rec.i, name: X.ds.nameCanon.canon(next.name) });
    status.style.color = ''; status.textContent = 'Niezapisane zmiany…';
    clearTimeout(timer); timer = setTimeout(flush, 800);
  };
  const table = sheetTable({
    storageKey: 'kier.dane.q', defaultVisible: 14, userKey: (X.ctx && X.ctx.user && (X.ctx.user.email || X.ctx.user.name)) || '',
    onEdit, editable: (r, c) => canEdit && !c.ro, readOnlyNote: canEdit ? 'Ta kolumna jest wyliczana (słownik zleceń, nazwy maszyn, aliasy) – zmień Komis, K_Wew albo Pracownika.' : 'Tylko odczyt – poprawianie archiwum wymaga prawa kierownik.archEdit.',
    cellStyle: (r, c) => {
      if (c.key === 'q') { const a = Q.map.get(r.i); if (!a) return { background: '#f4f4f4' }; return a.some((x) => x.level === 'błąd') ? { background: '#fde0e0', color: '#8b0000' } : a.some((x) => x.level === 'ostrzeżenie') ? { background: '#fff4c2', color: '#5d4300' } : { background: '#e3effa', color: '#234' }; }
      return c.ro ? { background: '#f4f4f4', color: '#555' } : null;
    },
    onDraw: (rows) => { sums.textContent = `Σ h ${fmtNum(rows.reduce((t, r) => t + (r.h || 0), 0)) || 0} · Σ Nh ${fmtNum(rows.reduce((t, r) => t + (r.nhRaw || 0), 0)) || 0}`; last = rows; },
    toolbar: [
      h('button', { class: 'btn', title: 'Wiersze po filtrach jako CSV (Excel)', onclick: () => downloadText('historia-raportow.csv', K.toCsv([cols.map((c) => c.title), ...last.map((r) => cols.map((c) => c.get(r)))])) }, '⬇ CSV'),
      h('button', { class: 'btn', title: 'Wiersze po filtrach jako plik Excel (.xlsx)', onclick: () => exportXlsx('historia-raportow.xlsx', 'Historia', cols.map((c) => c.title), last.map((r) => cols.map((c) => c.get(r)))) }, '⬇ XLSX'),
      X.canImport ? h('button', { class: 'btn', title: 'Import wierszy historii: plik Raport_matka / Excel / CSV albo zakres wklejony z Excela / Arkuszy Google (GOD)', onclick: () => importHistDialog(X) }, '⬆ Import') : null,
      qSel, qRefresh, sums, status,
    ].filter(Boolean),
  });
  let last = [];
  table.setData(cols, recs, (r, c) => String(c.get(r) ?? ''));
  table.el.style.height = 'calc(100vh - 330px)'; table.el.style.flex = 'none';
  box.append(table.el);
}

/**
 * Zapis zaimportowanej historii [imp] = { rows, inf } do archiwum (kier_hist). mode: 'months' – zastąp całe miesiące z importu, 'days' – tylko dni z importu,
 * 'append' – dopisz. [withInf] – zapisz też słownik zleceń z importu (nowe wartości nadpisują). Zwraca true po zapisie.
 */
async function saveHistImport(X, imp, mode, withInf, onProg = () => {}) {
  if (!imp || !imp.rows.length) return false;
  const yms = [...new Set(imp.rows.map((r) => r.date.slice(0, 7)))].sort(), existing = X.rows.filter((r) => yms.includes(r.date.slice(0, 7)));
  const merged = mode === 'months' ? imp.rows : mode === 'days' ? K.replaceDates(existing, imp.rows) : existing.concat(imp.rows);
  if (!(await confirmBox('Zapis do bazy', `Zapisanych zostanie ${yms.length} miesięcy (${merged.length.toLocaleString('pl-PL')} wierszy)${mode === 'months' ? ', z zastąpieniem istniejących danych tych miesięcy' : mode === 'days' ? ', z zastąpieniem dni występujących w imporcie' : ' (dopisanie – możliwe duplikaty)'}. Kontynuować?`, 'Zapisz'))) return false;
  try {
    const packed = K.packMonths(merged); for (const ym of yms) if (!packed[ym]) packed[ym] = [];
    const r = await saveMonths(packed, (d, t) => onProg(`Zapisuję dokumenty: ${d}/${t}`), X.me());
    if (withInf && imp.inf && imp.inf.length) { onProg('Zapisuję słownik zleceń…'); await saveInf(mergeInf(X.inf, imp.inf).list); }
    toast(`Zapisano ${r.docs} dokumentów.`); await X.reload(true); return true;
  } catch (e) { toast('Zapis: ' + (e.message || e), true); onProg('Błąd: ' + (e.message || e)); return false; }
}

/** Okno „Import do Dane”: pliki Raport_matka / tabela z nagłówkami jak ZR / wklejony zakres → podgląd, tryb, zapis do archiwum (GOD). */
function importHistDialog(X) {
  const st = { imp: null, mode: 'days', inf: false };
  const out = h('div', { style: { marginTop: '8px' } });
  const g = K.groupBy(X.ds.recs, (r) => r.ym);
  const draw = (label) => {
    const imp = st.imp;
    if (!imp.rows.length) return fill(out, h('p', { class: 'err' }, `Nie rozpoznano wierszy historii (${label}). Potrzebne kolumny z nagłówkami: Data, Pracownik, h (oraz lp., Zmiana, poz, K_Wew, Operacja, Komis, Nh).`));
    const dates = imp.rows.map((r) => r.date).sort(), yms = [...new Set(dates.map((d) => d.slice(0, 7)))];
    const prog = h('span', { class: 'muted' }), btn = h('button', { class: 'btn primary', onclick: async () => { btn.disabled = true; const ok = await saveHistImport(X, imp, st.mode, st.inf, (t) => { prog.textContent = t; }); if (ok) m.close(); else btn.disabled = false; } }, '⬆ Zapisz do bazy');
    fill(out, h('div', { class: 'kr-info' },
      h('div', {}, h('b', {}, `${imp.rows.length.toLocaleString('pl-PL')} wierszy`), ` (${label}) · ${plDate(dates[0])} – ${plDate(dates[dates.length - 1])} · miesięcy: ${yms.length} (już w bazie: ${yms.filter((x) => g.has(x)).length})` + (imp.skipped ? ` · pominięto ${imp.skipped} niepełnych` : '')),
      row(labeled('Tryb', h('select', { onchange: (e) => { st.mode = e.target.value; } }, ...[['days', 'Zastąp tylko dni występujące w imporcie (zalecane przy wklejaniu)'], ['months', 'Zastąp całe miesiące z importu'], ['append', 'Dopisz bez usuwania (możliwe duplikaty)']].map(([a, b]) => h('option', { value: a, selected: a === st.mode }, b)))),
        imp.inf.length ? h('label', {}, h('input', { type: 'checkbox', checked: st.inf, onchange: (e) => { st.inf = e.target.checked; } }), ` zapisz też słownik zleceń z pliku (${imp.inf.length})`) : null),
      h('div', { class: 'row' }, btn, prog)));
  };
  const m = modal('Import danych do historii raportów', h('div', { style: { minWidth: '640px' } },
    note('Plik „PO_Raport_matka … .xlsx” (arkusz ZR i słownik Inf), dowolny arkusz / CSV z nagłówkami jak ZR (lp., Data, Zmiana, poz, Pracownik, K_Wew, Operacja, Komis, h, Nh) albo zakres wklejony z Excela / Arkuszy Google. Przed zapisem zobaczysz podgląd.'),
    importSource((sheets, label) => { st.imp = histFromSheets(sheets); draw(label); }, { multiple: true }), out,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'))), { wide: true });
}

// =====================================================================================================  SŁOWNIK ZLECEŃ
// Tabela jak arkusz (sheetTable + cellGrid): filtr i sortowanie kolumn, zaznaczanie, Ctrl+C / X / V (także całe bloki – wklejenie poza ostatni wiersz
// dopisuje nowe zlecenia), Delete, Ctrl+Z / Y; zapis do bazy sam po chwili (GOD – prawo słownika). Import / eksport: CSV, .xlsx, wklejony zakres.
function infSection(box, X) {
  const canEdit = !!X.canDict;
  const blank = () => ({ komis: '', status: '', client: '', desc: '', budget: 0, budgetPP: 0, masa: 0, _new: true });
  let rows = X.inf.map((o) => ({ ...o }));
  const status = h('span', { class: 'muted', style: { fontSize: '12px', minWidth: '150px' } });
  const title = h('div', { class: 'kr-sec-h' }, `Słownik zleceń (${X.inf.length})`);
  let timer = null, saving = false, dirty = false;
  const listNow = () => rows.filter((r) => String(r.komis || '').trim()).map(({ _new, ...o }) => o);
  const flush = async () => {
    timer = null;
    if (saving) { timer = setTimeout(flush, 500); return; }
    if (!dirty) return;
    dirty = false; saving = true; const list = listNow();
    status.style.color = ''; status.textContent = `Zapisuję słownik (${list.length})…`;
    try { await saveInf(list); X.inf = list; setKomisDict(list); X.rebuild(); title.textContent = `Słownik zleceń (${list.length})`; status.style.color = '#2e7d32'; status.textContent = `✓ Zapisano ${new Date().toLocaleTimeString('pl-PL').slice(0, 5)}`; }
    catch (e) { dirty = true; status.style.color = '#c00000'; status.textContent = '⚠ Błąd zapisu'; toast('Zapis słownika: ' + (e.message || e), true); }
    finally { saving = false; }
  };
  const later = () => { dirty = true; status.style.color = ''; status.textContent = 'Niezapisane zmiany…'; clearTimeout(timer); timer = setTimeout(flush, 800); };
  const onEdit = async (r, c, text) => {
    const t = String(text ?? '').trim();
    if (c.key === 'komis') {
      if (!t && !r._new) throw new Error('Numer zlecenia nie może być pusty – usuń wiersz przyciskiem „Usuń wiersze”.');
      if (t && rows.some((x) => x !== r && K.komisKey(x.komis) === K.komisKey(t))) throw new Error(`Zlecenie ${t} już jest w słowniku.`);
      r.komis = t;
    } else if (c.num) {
      const n = t === '' ? 0 : numOf(t);
      if (t !== '' && !isNumText(t)) throw new Error(`„${t}” to nie liczba (${c.title}).`);
      r[c.key] = n;
    } else r[c.key] = t;
    later();
  };
  const fmtN = (x) => (x ? f0(x) : '');
  const cols = INF_COLS.map((c) => ({ key: c.key, title: c.title, num: !!c.num }));
  const del = h('button', { class: 'btn small', title: 'Usuń wiersze z zaznaczonymi komórkami (zlecenia znikają ze słownika)', disabled: !canEdit, onclick: async () => {
    const sel = [...new Set((table.grid ? table.grid.selection() : []).map((x) => x.row))];
    if (!sel.length) return toast('Zaznacz komórki w wierszach do usunięcia.', true);
    const named = sel.filter((r) => String(r.komis || '').trim());
    if (named.length && !(await confirmBox('Usuń zlecenia', `Usunąć ze słownika ${named.length} zleceń (${named.slice(0, 6).map((r) => r.komis).join(', ')}${named.length > 6 ? '…' : ''})?`, 'Usuń'))) return;
    rows = rows.filter((r) => !sel.includes(r)); table.setData(cols, rows, get); later();
  } }, '🗑 Usuń wiersze');
  const get = (r, c) => (c.num ? fmtN(r[c.key]) : String(r[c.key] ?? ''));
  const exportRows = () => listNow().map((o) => INF_COLS.map((c) => (c.num ? (o[c.key] || '') : o[c.key] || '')));
  const table = sheetTable({
    storageKey: 'kier.inf', defaultVisible: 7,
    onEdit, editable: () => canEdit, readOnlyNote: 'Edycja słownika zleceń wymaga poziomu GOD w Kierowniku.',
    onGrow: canEdit ? (n) => Array.from({ length: n }, blank) : null, pinLast: (r) => !!r._new,
    cellStyle: (r) => (r._new && !String(r.komis || '').trim() ? { background: '#f7fbf7' } : null),
    toolbar: [
      canEdit ? h('button', { class: 'btn small', title: 'Nowy pusty wiersz na końcu tabeli (albo wklej blok poniżej ostatniego wiersza)', onclick: () => { rows.push(blank()); table.setData(cols, rows, get); } }, '＋ Wiersz') : null,
      canEdit ? h('button', { class: 'btn small', onclick: () => askText('Dodaj zlecenie', 'Numer zlecenia (np. 25/900)', (k) => X.editOrder(k)) }, '＋ Zlecenie (okno)') : null,
      canEdit ? del : null,
      canEdit ? h('button', { class: 'btn small', title: 'Import słownika: plik .xlsx / CSV albo zakres wklejony z Excela / Arkuszy Google', onclick: () => importInfDialog(X, (list) => { rows = list.map((o) => ({ ...o })); table.setData(cols, rows, get); title.textContent = `Słownik zleceń (${list.length})`; }) }, '⬆ Import') : null,
      h('button', { class: 'btn small', title: 'Cały słownik jako CSV (Excel)', onclick: () => downloadText('slownik-zlecen.csv', K.toCsv([INF_COLS.map((c) => c.title), ...exportRows()])) }, '⬇ CSV'),
      h('button', { class: 'btn small', title: 'Cały słownik jako plik Excel (.xlsx)', onclick: () => exportXlsx('slownik-zlecen.xlsx', 'Słownik zleceń', INF_COLS.map((c) => c.title), exportRows()) }, '⬇ XLSX'),
      status,
    ].filter(Boolean),
  });
  table.setData(cols, rows, get);
  table.el.style.height = '420px'; table.el.style.flex = 'none';
  box.append(h('div', { class: 'kr-sec' }, title,
    note('Źródło: arkusz Inf (klient, opis, status, budżet, masa). Tabela jak w Excelu / Arkuszach Google: zaznaczanie myszą, strzałki, Ctrl+C / Ctrl+X / Ctrl+V (całe bloki; wklejenie poniżej ostatniego wiersza dopisuje nowe zlecenia), Delete, Ctrl+Z / Ctrl+Y, filtr i sortowanie w nagłówkach.' + (canEdit ? ' Zmiany zapisują się same po chwili.' : ' Edycja: poziom GOD.')),
    table.el));
}

/** Okno importu słownika zleceń: plik (.xlsx – arkusz Inf albo tabela z nagłówkami; CSV) albo wklejony zakres → podgląd → dopisz / zastąp. */
function importInfDialog(X, onSaved) {
  const out = h('div', { style: { marginTop: '8px' } });
  let mode = 'merge';
  const m = modal('Import słownika zleceń', h('div', { style: { minWidth: '620px' } },
    note('Kolumny rozpoznawane po nagłówkach: Komis, Status, Klient, Opis, Budżet, Budżet PP+PO, Masa (bez nagłówka – w tej kolejności). Plik Raport_matka – arkusz Inf.'),
    importSource((sheets, label) => {
      const infWs = sheets.find((s) => String(s.name || '').trim().toLowerCase() === 'inf');
      const inc = infWs ? K.parseInfSheet(infWs) : infFromAoa(aoaFromSheet(sheets[0])).list;
      if (!inc.length) return fill(out, h('p', { class: 'err' }, `Nie znaleziono zleceń (${label}).`));
      const paint = () => {
        const r = mergeInf(X.inf, inc, mode), prog = h('span', { class: 'muted' });
        const btn = h('button', { class: 'btn primary', onclick: async () => {
          if (mode === 'replace' && !(await confirmBox('Zastąpić słownik?', `Słownik będzie zawierał tylko ${r.list.length} zleceń z importu (usuniętych: ${r.removed}).`, 'Zastąp'))) return;
          btn.disabled = true; prog.textContent = 'Zapisuję…';
          try { await saveInf(r.list); X.inf = r.list; setKomisDict(r.list); X.rebuild(); toast(`Zapisano słownik: nowych ${r.added}, zmienionych ${r.changed}.`); onSaved(r.list); m.close(); }
          catch (e) { btn.disabled = false; prog.textContent = ''; toast('Zapis: ' + (e.message || e), true); }
        } }, '⬆ Zapisz w słowniku');
        fill(out, h('div', { class: 'kr-info' },
          h('div', {}, h('b', {}, `${inc.length} zleceń`), ` (${label}) · nowych: ${r.added} · zmienionych: ${r.changed} · bez zmian: ${r.same}` + (mode === 'replace' ? ` · usuniętych: ${r.removed}` : '')),
          row(labeled('Tryb', h('select', { onchange: (e) => { mode = e.target.value; paint(); } }, h('option', { value: 'merge', selected: mode === 'merge' }, 'Dopisz nowe i zaktualizuj istniejące (zalecane)'), h('option', { value: 'replace', selected: mode === 'replace' }, 'Zastąp cały słownik importem')))),
          h('div', { class: 'row' }, btn, prog)));
      };
      paint();
    }), out,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'))), { wide: true });
}

// =====================================================================================================  JAKOŚĆ
export function tabJakosc(box, X) {
  const rep = K.qualityReport(X.ds, { today: X.today });
  const lvl = { 'błąd': '#d32f2f', 'ostrzeżenie': '#f9a825', info: '#4e79a7' };
  const cnt = (l) => rep.filter((i) => i.level === l).length;
  box.append(h('div', { class: 'kr-kpis' }, kpi('Błędy', f0(cnt('błąd')), 'do poprawy', { color: cnt('błąd') ? '#d32f2f' : '#2e7d32' }), kpi('Ostrzeżenia', f0(cnt('ostrzeżenie'))), kpi('Informacje', f0(cnt('info'))), kpi('Wiersze historii', f0(X.ds.recs.length))));
  box.append(note('Kontrola dotyczy całej historii (bez filtrów globalnych). Poprawki zapisywane są w bazie tylko przez użytkownika z poziomem GOD – nazwiska, nazwy maszyn i słownik zleceń można poprawić „na zewnątrz” (aliasy), bez zmieniania surowych wierszy.'));
  if (!rep.length) return box.append(h('div', { class: 'panel' }, '✅ Nie znaleziono problemów.'));
  box.append(row(h('button', { class: 'btn', title: 'Cała historia w zakładce Dane z kolumną „Jakość” – tylko wiersze z problemami (filtr można zmienić)', onclick: () => X.showRows('', null, 'any') }, '🗄 Wszystkie problemy w Dane (cała baza)'),
    note('Problemy są też w kolumnie „Jakość” w zakładce Dane – można je tam filtrować i od razu poprawiać wiersze.')));
  for (const it of rep) {
    const fix = [];
    if (it.rows.length) fix.push(h('button', { class: 'btn small', onclick: () => X.showRows(it.title, it.rows, it.code) }, '🔎 Pokaż wiersze'), h('button', { class: 'btn small', onclick: () => downloadText(`jakosc-${it.code}.csv`, K.toCsv([['data', 'zm', 'pracownik', 'K_Wew', 'operacja', 'komis', 'h', 'Nh'], ...it.rows.map((i) => X.ds.recs[i]).map((r) => [r.date, r.shift, r.nameRaw, r.kwew, r.opRaw, r.komisRaw, r.h, r.nhRaw])])) }, '⬇ CSV'));
    if (X.canFix && it.code === 'dup') fix.push(h('button', { class: 'btn small primary', onclick: () => removeRows(X, it.rows, 'duplikaty') }, '🗑 Usuń duplikaty z bazy'));
    if (X.canDict && it.code === 'names') fix.push(h('button', { class: 'btn small primary', onclick: () => saveNameAliases(X) }, '✔ Zapisz aliasy (połącz zapisy)'));
    if (X.canDict && (it.code === 'unkKwew' || it.code === 'noKwew')) fix.push(h('button', { class: 'btn small primary', onclick: () => X.go('ustawienia') }, '⚙ Nazwij maszyny'));
    if (X.canDict && it.code === 'notInInf') fix.push(h('button', { class: 'btn small primary', onclick: () => missingOrdersDialog(X) }, '✎ Uzupełnij słownik zleceń'));
    box.append(h('div', { class: 'kr-issue' }, h('div', { class: 'kr-issue-h' }, h('span', { class: 'kr-badge', style: { background: lvl[it.level] } }, it.level), h('b', {}, it.title), h('span', { class: 'kr-count' }, it.count.toLocaleString('pl-PL')), h('span', { style: { flex: 1 } }), ...fix),
      it.hint ? h('div', { class: 'muted', style: { fontSize: '12px' } }, it.hint) : null, it.examples.length ? h('ul', { class: 'kr-ex' }, ...it.examples.map((e) => h('li', {}, e))) : null));
  }
}
async function removeRows(X, idxList, what) {
  const drop = new Set(idxList); if (!(await confirmBox('Usunąć z bazy?', `Z bazy zostanie usuniętych ${drop.size} wierszy (${what}). Miesiące zawierające te wiersze zostaną zapisane od nowa. Tej operacji nie można cofnąć.`, 'Usuń'))) return;
  const keep = X.rows.filter((_, i) => !drop.has(i)), yms = new Set([...drop].map((i) => X.rows[i].date.slice(0, 7)));
  const packed = K.packMonths(keep.filter((r) => yms.has(r.date.slice(0, 7))));
  for (const ym of yms) if (!packed[ym]) packed[ym] = [];
  try { await saveMonths(packed, () => {}, X.me()); toast('Usunięto. Wczytuję dane ponownie…'); await X.reload(true); } catch (e) { toast('Zapis: ' + (e.message || e), true); }
}
async function saveNameAliases(X) {
  const aliases = { ...X.cfg.aliases };
  for (const vr of X.ds.nameCanon.variants) for (const f of vr.forms) if (f.form !== vr.canon) aliases[f.form] = vr.canon;
  try { X.cfg = { ...X.cfg, aliases }; await saveCfg(cfgToDoc(X.cfg)); X.rebuild(); toast('Zapisano aliasy nazwisk.'); X.refresh(); } catch (e) { toast('Zapis: ' + (e.message || e), true); }
}
function missingOrdersDialog(X) {
  const miss = K.groupBy(X.ds.recs.filter((r) => r.status === '(nie ma w słowniku)' && r.kind !== 'Centrum kosztów (MPK)'), (r) => r.komis);
  const list = [...miss.entries()].map(([k, a]) => ({ komis: k, raw: a[0].komisRaw, h: sumH(a) })).sort((a, b) => b.h - a.h).slice(0, 60);
  const inputs = list.map((o) => ({ o, cl: h('input', { placeholder: 'klient', style: { width: '140px' } }), ds: h('input', { placeholder: 'opis', style: { width: '220px' } }), bu: h('input', { type: 'number', placeholder: 'budżet', style: { width: '80px' } }), ma: h('input', { type: 'number', placeholder: 'masa', style: { width: '70px' } }) }));
  const m = modal('Uzupełnij słownik zleceń (60 największych bez wpisu)', h('div', {}, note('Wypełnij tylko te zlecenia, które znasz – puste wiersze zostaną pominięte.'), h('div', { style: { maxHeight: '55vh', overflow: 'auto' } }, h('table', { class: 't' }, h('thead', {}, h('tr', {}, ...['Zlecenie', 'Godz.', 'Klient', 'Opis', 'Budżet', 'Masa'].map((x) => h('th', {}, x)))), h('tbody', {}, ...inputs.map((i) => h('tr', {}, h('td', {}, i.o.komis), h('td', { style: { textAlign: 'right' } }, f0(i.o.h)), h('td', {}, i.cl), h('td', {}, i.ds), h('td', {}, i.bu), h('td', {}, i.ma)))))),
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'), h('button', { class: 'btn primary', onclick: async () => {
      const add = inputs.filter((i) => i.cl.value.trim() || i.ds.value.trim()).map((i) => ({ komis: i.o.raw, status: '', client: i.cl.value.trim(), desc: i.ds.value.trim(), budget: Number(i.bu.value) || 0, budgetPP: 0, masa: Number(i.ma.value) || 0 }));
      if (!add.length) return m.close();
      try { const list2 = [...X.inf, ...add]; await saveInf(list2); X.inf = list2; setKomisDict(list2); X.rebuild(); toast(`Dodano ${add.length} zleceń do słownika.`); m.close(); X.refresh(); } catch (e) { toast('Zapis: ' + (e.message || e), true); }
    } }, 'Zapisz'))), { wide: true });
}

// =====================================================================================================  DANE I IMPORT
export function tabUstawienia(box, X) {
  const v = X.view.ustaw ||= { mode: 'months', inf: true, imp: null, sync: null };
  const g = K.groupBy(X.ds.recs, (r) => r.ym), months = [...g.keys()].sort();
  const bytes = X.rows.reduce((s, r) => s + K.encodeRow(r).length + 2, 0);
  box.append(h('div', { class: 'kr-kpis' }, kpi('Wiersze w bazie', f0(X.rows.length)), kpi('Miesięcy', f0(months.length), months.length ? `${K.monthLabel(months[0])} – ${K.monthLabel(months[months.length - 1])}` : ''), kpi('Rozmiar (szac.)', f1(bytes / 1e6) + ' MB', 'dokumenty miesięczne'), kpi('Słownik zleceń', f0(X.inf.length)), kpi('Odczyt', X.fromCache ? 'z pamięci podręcznej' : 'z bazy', 'przy otwarciu: 1 odczyt, gdy dane bez zmian')));

  // ---- import ----
  if (X.canImport) {
    const out = h('div', {});
    const drawImp = () => {
      clear(out); const imp = v.imp;
      if (!imp) return;
      const dates = imp.rows.map((r) => r.date).sort(), yms = [...new Set(dates.map((d) => d.slice(0, 7)))];
      const exist = yms.filter((m) => g.has(m)).length;
      out.append(h('div', { class: 'kr-info' }, h('div', {}, h('b', {}, `${imp.rows.length.toLocaleString('pl-PL')} wierszy`), ` z ${imp.files.length} plików · ${dates.length ? plDate(dates[0]) + ' – ' + plDate(dates[dates.length - 1]) : ''} · ${yms.length} miesięcy (${exist} już w bazie) · słownik zleceń: ${imp.inf.length}${imp.skipped ? ` · pominięto ${imp.skipped} niepoprawnych wierszy` : ''}`),
        h('ul', { class: 'kr-ex' }, ...imp.files.map((f) => h('li', {}, `${f.name}: ${f.rows} wierszy, arkusze: ${f.found.join(', ') || 'nie rozpoznano'}`))),
        row(labeled('Tryb', h('select', { onchange: (e) => { v.mode = e.target.value; } }, ...[['months', 'Zastąp całe miesiące z plików (zalecane)'], ['days', 'Zastąp tylko dni występujące w plikach'], ['append', 'Dopisz bez usuwania (uwaga: możliwe duplikaty)']].map(([a, b]) => h('option', { value: a, selected: a === v.mode }, b)))),
          h('label', {}, h('input', { type: 'checkbox', checked: v.inf, onchange: (e) => { v.inf = e.target.checked; } }), ` zapisz słownik zleceń z arkusza Inf (${imp.inf.length}; nowe wartości nadpisują istniejące)`)),
        h('div', { class: 'row' }, h('button', { class: 'btn primary', id: 'kr-save', onclick: saveImport }, '⬆ Zapisz do bazy'), h('span', { id: 'kr-prog', class: 'muted' }, ''))));
    };
    async function saveImport() {
      const btn = document.getElementById('kr-save'), prog = document.getElementById('kr-prog');
      if (btn) btn.disabled = true;
      const ok = await saveHistImport(X, v.imp, v.mode, v.inf, (t) => { if (prog) prog.textContent = t; });
      if (ok) v.imp = null; else if (btn) btn.disabled = false;
    }
    const fileIn = h('input', { type: 'file', accept: '.xlsx', multiple: true, onchange: async (e) => {
      const files = [...e.target.files]; if (!files.length) return;
      const imp = { rows: [], inf: [], files: [], skipped: 0 }; const info = document.getElementById('kr-parse'); if (info) info.textContent = 'Czytam pliki…';
      try {
        for (const f of files) { if (info) info.textContent = `Czytam: ${f.name}…`; const sheets = await readXlsx(await f.arrayBuffer()); const w = K.parseKierWorkbook(sheets); imp.rows.push(...w.rows); if (w.inf.length) imp.inf = w.inf; imp.skipped += w.skipped; imp.files.push({ name: f.name, rows: w.rows.length, found: w.found }); }
        if (info) info.textContent = ''; v.imp = imp; drawImp();
      } catch (err) { if (info) info.textContent = ''; toast('Nie udało się odczytać pliku: ' + (err.message || err), true); }
    } });
    box.append(section('Import historii z plików Excel (Raport_matka)', note('Wskaż jeden lub kilka plików „PO_Raport_matka … .xlsx”: czytany jest arkusz ZR (lp., Data, Zmiana, poz, Pracownik, K_Wew, Operacja, Komis, h, Nh) oraz słownik zleceń Inf. Dane są dzielone na dokumenty miesięczne w bazie.'), row(fileIn, h('span', { id: 'kr-parse', class: 'muted' })), out));
    drawImp();

    // ---- przeniesienie miesięcy z Raportów do archiwum ----
    // Reguły: raport miesiąca wolno przenieść dopiero po upływie miesiąca (od 1. dnia następnego – nie wcześniej); przed zapisem kontrola powtórzeń
    // (w samym raporcie i względem miesięcy już w archiwum). Raporty w bazie raportowania zostają bez zmian.
    const syncOut = h('div', {});
    const prevMonth = K.monthKey(K.addDays(K.firstDayOf(X.today.slice(0, 7)), -1));
    const fIn = h('input', { type: 'month', value: v.syncFrom || prevMonth, max: prevMonth }), tIn = h('input', { type: 'month', value: v.syncTo || prevMonth, max: prevMonth });
    const monthsOf = () => { const a = fIn.value, b = tIn.value; if (!a || !b || a > b) return []; return K.monthsRange(a, b); };
    const drawSync = () => {
      clear(syncOut); const s = v.sync; if (!s) return;
      const chk = s.chk, dup = chk.dupInside, taken = chk.months.filter((m) => m.inArchive);
      const tbl = h('table', { class: 'kr-tbl', style: { margin: '6px 0' } }, h('thead', {}, h('tr', {}, ...['Miesiąc', 'Linie w Raportach', 'Powtórzone w raporcie', 'Już w archiwum (linii)', 'Dni do zastąpienia', 'Identyczne z archiwum'].map((t) => h('th', { style: { padding: '2px 8px', textAlign: 'left' } }, t)))),
        h('tbody', {}, ...chk.months.map((m) => h('tr', {}, h('td', { style: { padding: '2px 8px' } }, K.monthLabel(m.ym)), h('td', { style: { padding: '2px 8px', textAlign: 'right' } }, f0(m.incoming)), h('td', { style: { padding: '2px 8px', textAlign: 'right', color: m.dupInside ? '#c62828' : '', fontWeight: m.dupInside ? 700 : 400 } }, f0(m.dupInside)),
          h('td', { style: { padding: '2px 8px', textAlign: 'right', color: m.inArchive ? '#ef6c00' : '' } }, f0(m.inArchive)), h('td', { style: { padding: '2px 8px', textAlign: 'right' } }, f0(m.overlapDays)), h('td', { style: { padding: '2px 8px', textAlign: 'right' } }, f0(m.alreadyIdentical))))));
      syncOut.append(h('div', { class: 'kr-info' }, `Z Raportów: ${s.rows.length} linii, ${s.days} dni z kartami.`, tbl,
        dup ? h('div', { style: { color: '#c62828', fontWeight: 700 } }, `Wykryto ${dup} powtórzonych identycznych linii w Raportach – przy zapisie zostaną pominięte (zostaje pierwsze wystąpienie).`) : h('div', { style: { color: '#2e7d32' } }, 'Brak powtórzeń w Raportach.'),
        taken.length ? h('div', { style: { color: '#ef6c00' } }, `Miesiące już w archiwum: ${taken.map((m) => K.monthLabel(m.ym)).join(', ')} – zapis zastąpi w archiwum linie z dni objętych raportem (bez dublowania).`) : h('div', { style: { color: '#2e7d32' } }, 'Tych miesięcy nie ma jeszcze w archiwum – brak ryzyka duplikatów.'),
        chk.months.some((m) => !m.incoming) ? h('div', { style: { color: '#c62828' } }, `Brak kart pracy w Raportach dla: ${chk.months.filter((m) => !m.incoming).map((m) => K.monthLabel(m.ym)).join(', ')} – te miesiące nie zostaną przeniesione.`) : null,
        h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: saveSync }, '⬆ Przenieś do archiwum'), h('span', { id: 'kr-sprog', class: 'muted' }))));
    };
    async function saveSync() {
      const s = v.sync; if (!s) return;
      const yms = s.chk.months.filter((m) => m.incoming > 0).map((m) => m.ym); if (!yms.length) return toast('Brak danych do przeniesienia.', true);
      const late = yms.filter((ym) => !K.monthElapsed(ym, X.today)); if (late.length) return toast(`Miesiąc ${late.map(K.monthLabel).join(', ')} jeszcze trwa – raport przenosi się do archiwum po upływie miesiąca.`, true);
      const fresh = K.archiveCheck(s.rows, X.rows, yms);   // ponowna kontrola na aktualnych danych archiwum
      const ded = K.dedupeRows(s.rows.filter((r) => yms.includes(K.monthKey(r.date)))), existing = X.rows.filter((r) => yms.includes(K.monthKey(r.date)));
      if (!(await confirmBox('Przeniesienie do archiwum', `Przenieść ${yms.map(K.monthLabel).join(', ')} do archiwum?\n\nLinii z Raportów: ${ded.rows.length}${ded.removed ? ` (pominięto ${ded.removed} powtórzonych)` : ''}.${fresh.months.some((m) => m.inArchive) ? `\nW archiwum jest już ${fresh.months.reduce((a, m) => a + m.inArchive, 0)} linii tych miesięcy – linie z dni objętych raportem zostaną zastąpione (bez dublowania).` : ''}`, 'Przenieś'))) return;
      const merged = K.replaceDates(existing, ded.rows), packed = K.packMonths(merged), p = document.getElementById('kr-sprog');
      try { await saveMonths(packed, (d, t) => { if (p) p.textContent = `Zapisuję: ${d}/${t}`; }, X.me()); toast(`Przeniesiono do archiwum: ${yms.map(K.monthLabel).join(', ')}.`); v.sync = null; await X.reload(true); } catch (e) { toast('Zapis: ' + (e.message || e), true); }
    }
    const syncBtn = h('button', { class: 'btn', onclick: async () => {
      v.syncFrom = fIn.value; v.syncTo = tIn.value; const yms = monthsOf(); if (!yms.length) return toast('Wybierz zakres miesięcy (od – do).', true);
      const late = yms.filter((ym) => !K.monthElapsed(ym, X.today)); if (late.length) return toast(`Do archiwum można przenieść tylko miesiące zakończone (od 1. dnia następnego miesiąca). Jeszcze trwa: ${late.map(K.monthLabel).join(', ')}.`, true);
      if (yms.length > 12) return toast('Najwyżej 12 miesięcy naraz.', true);
      syncBtn.disabled = true; syncBtn.textContent = 'Sprawdzam Raporty…';
      try {
        const isos = yms.flatMap((ym) => monthIsos(ym)), res = await fetchReportRows(isos);
        v.sync = { rows: res.rows, days: res.days, chk: K.archiveCheck(res.rows, X.rows, yms) }; drawSync();
        if (!res.rows.length) toast('W tych miesiącach nie ma kart pracy z godzinami.', true);
      } catch (e) { toast('Odczyt Raportów: ' + (e.message || e), true); } finally { syncBtn.disabled = false; syncBtn.textContent = 'Sprawdź (podgląd)'; }
    } }, 'Sprawdź (podgląd)');
    box.append(section('Przenieś miesiące z Raportów do archiwum', note('Raport miesiąca wolno przenieść do bazy archiwalnej dopiero po jego upływie (od 1. dnia następnego miesiąca, nie wcześniej). Przed zapisem program sprawdza powtórzenia: identyczne linie w samych Raportach oraz miesiące, które są już w archiwum. Zamienia karty pracy (Raporty → Karty pracy) w wiersze historii: K_Wew = komis własny pracownika (Kompetencje), Komis = obciążany komis operacji, Nh = nadgodziny. Bieżący miesiąc jest widoczny w Wypłatach i premiach bezpośrednio z Raportów.'), row(labeled('Od miesiąca', fIn), labeled('Do miesiąca', tIn), syncBtn), syncOut));
  } else box.append(h('div', { class: 'panel muted' }, 'Import i synchronizację z Raportami wykonuje użytkownik z poziomem GOD w module Kierownik.'));

  // ---- słownik maszyn ----
  const codes = [...new Set([...Object.keys(K.MPK_DEFAULT), ...Object.keys(X.cfg.mpk || {}), ...X.ds.recs.map((r) => r.kwew).filter(Boolean)])].sort();
  const mi = Object.fromEntries(codes.map((c) => [c, h('input', { value: X.ds.mpkMap[c] || c, style: { width: '200px' }, disabled: !X.canDict })]));
  box.append(section('Maszyny: kody K_Wew → nazwy', note('Kod K_Wew pracownika (MPK) identyfikuje maszynę. Nazwy domyślne pochodzą z arkusza Inf (Correa, Eustachio, Konwen, Schiess, Union…); tu możesz je zmienić.'),
    h('table', { class: 't' }, h('thead', {}, h('tr', {}, h('th', {}, 'K_Wew'), h('th', {}, 'Nazwa'), h('th', { style: { textAlign: 'right' } }, 'Godziny w historii'))), h('tbody', {}, ...codes.map((c) => h('tr', {}, h('td', {}, c), h('td', {}, mi[c]), h('td', { style: { textAlign: 'right' } }, f0(sumH(X.ds.recs.filter((r) => r.kwew === c)))))))),
    X.canDict ? h('button', { class: 'btn primary', onclick: async () => { const mpk = {}; for (const c of codes) { const val = mi[c].value.trim(), def = K.MPK_DEFAULT[c] || c; if (val && val !== def) mpk[c] = val; } try { X.cfg = { ...X.cfg, mpk }; await saveCfg(cfgToDoc(X.cfg)); X.rebuild(); toast('Zapisano nazwy maszyn.'); X.refresh(); } catch (e) { toast('Zapis: ' + (e.message || e), true); } } }, 'Zapisz nazwy maszyn') : null));

  // ---- aliasy nazwisk + parametry ----
  const aliasTa = h('textarea', { rows: 6, style: { width: '100%', fontFamily: 'monospace' }, disabled: !X.canDict, placeholder: 'Zapis z błędem → nazwisko poprawne, np.\nSkupnIK Adam → Skupnik Adam' }, Object.entries(X.cfg.aliases || {}).map(([a, b]) => `${a} → ${b}`).join('\n'));
  const rate = h('input', { type: 'number', min: 0, step: 0.5, value: X.cfg.rate || '', style: { width: '90px' }, disabled: !X.canDict }), cap = h('input', { type: 'number', min: 1, step: 0.5, value: X.cfg.capacity || 8, style: { width: '70px' }, disabled: !X.canDict });
  box.append(section('Aliasy nazwisk i parametry', note('Warianty różniące się wielkością liter lub polskimi znakami są łączone automatycznie. Tu dodasz własne przekierowania (literówki, zmiana nazwiska) – nie zmieniają surowych danych.'), aliasTa,
    row(labeled('Stawka (zł / godzinę)', rate), labeled('Godzin pracy maszyny na dzień (do obciążenia)', cap), X.canDict ? h('button', { class: 'btn primary', onclick: async () => {
      const aliases = {}; for (const line of aliasTa.value.split('\n')) { const m = /^(.+?)\s*(?:→|->|=>)\s*(.+)$/.exec(line.trim()); if (m) aliases[m[1].trim()] = m[2].trim(); }
      try { X.cfg = { ...X.cfg, aliases, rate: Number(rate.value) || 0, capacity: Number(cap.value) || 8 }; await saveCfg(cfgToDoc(X.cfg)); X.rebuild(); toast('Zapisano ustawienia.'); X.refresh(); } catch (e) { toast('Zapis: ' + (e.message || e), true); }
    } }, 'Zapisz') : null)));

  // ---- słownik zleceń ----
  infSection(box, X);

  // ---- eksport / utrzymanie ----
  box.append(section('Eksport i utrzymanie', row(...(!X.acc.export ? [] : [
    h('button', { class: 'btn', onclick: () => downloadText('historia-raportow.csv', K.toCsv([['lp.', 'Data', 'Zmiana', 'poz', 'Pracownik', 'K_Wew', 'Operacja', 'Komis', 'h', 'Nh'], ...X.rows.map((r) => [r.lp, r.date, r.shift, r.poz, r.name, r.kwew, r.op, r.komis, r.h, r.nh || ''])])) }, '⬇ Cała historia (CSV)'),
    h('button', { class: 'btn', onclick: () => downloadText('slownik-zlecen.csv', K.toCsv([['Komis', 'Status', 'Klient', 'Opis', 'Budżet', 'Budżet PP+PO', 'Masa'], ...X.inf.map((o) => [o.komis, o.status, o.client, o.desc, o.budget, o.budgetPP, o.masa])])) }, '⬇ Słownik zleceń (CSV)')]),
    h('button', { class: 'btn', onclick: async () => { await dropCache(); toast('Wyczyszczono pamięć podręczną – kolejne otwarcie pobierze dane z bazy.'); } }, 'Wyczyść pamięć podręczną'))));
  // ---- status miesięcy ----
  const mrows = months.map((m) => { const a = g.get(m); return { m, n: a.length, h: sumH(a), nh: K.sum(a.map((r) => r.nh)), days: new Set(a.map((r) => r.date)).size, workers: new Set(a.map((r) => r.name)).size, docs: Math.max(1, Math.ceil(a.length / K.ROWS_PER_DOC)) }; });
  box.append(section('Miesiące w bazie', dataTable({ name: 'miesiace', height: 300, rows: mrows, sort: { key: 'm', dir: -1 }, onRow: X.canFix ? async (r) => { if (await confirmBox('Usunąć miesiąc z bazy?', `Zostaną usunięte wszystkie wiersze historii z ${K.monthLabel(r.m)} (${r.n}). Nie można cofnąć.`, 'Usuń')) { try { await deleteMonths([r.m]); toast('Usunięto.'); await X.reload(true); } catch (e) { toast('Usuwanie: ' + (e.message || e), true); } } } : null, cols: [
    { key: 'm', label: 'Miesiąc', fmt: K.monthLabel, w: 110 }, { key: 'n', label: 'Wierszy', num: true, sum: true, w: 80 }, { key: 'h', label: 'Godziny', num: true, sum: true, fmt: fh, w: 90 }, { key: 'nh', label: 'Nadg.', num: true, sum: true, fmt: fh, w: 80 }, { key: 'days', label: 'Dni', num: true, w: 60 }, { key: 'workers', label: 'Pracownicy', num: true, w: 90 }, { key: 'docs', label: 'Dok.', num: true, sum: true, w: 60 }] }).el, X.canFix ? note('Kliknięcie wiersza usuwa miesiąc z bazy (po potwierdzeniu).') : null));
  void copyText;
}
