// Narzędziownia → Zniszczone: wszystkie narzędzia ze stanem zużycia i ich historia (karta ZN: procent zniszczenia, kto / gdzie, data, kwota strat, opis zniszczeń, przyczyna)
// oraz rozszerzona informacja o narzędziu (katalog i PSWT: grupa, rodzaj, Φ, L, Lrob, mocowania, firma, lokalizacja, rysunek 2D). W ToolBuilderze zostaje informacja ogólna.
// Dane karty ZN: odczyt z arkusza raz, zapis w bazie Firebase (klucz „zn”), potem na życzenie (przycisk „Odśwież z karty ZN”; zapis w bazie: MASTER / GOD).
import { h, clear, api, toast, modal, confirmBox } from '../ui.js';
import { getSnapshot, putSnapshot } from '../snapStore.js';
import { pswtSnapshot } from '../pswtSnap.js';
import { toolCatalog, confirmedContoursQuick } from '../catalog.js';
import { ndLoad } from '../ndStore.js';
import { normCode, wearPercent } from '../logic/tooltrack.js';
import * as G from '../logic/toolGeometry.js';
import * as D from '../logic/destroyed.js';
import { stackSvg, fullScreen, lazyFill } from './toolViews.js';
import { naturalCompare } from '../logic/common.js';
import { viewMemory } from '../logic/viewMemory.js';
import { getMode, MODES } from '../migrationStore.js';
import { openMigrationDialog } from './migrationDialog.js';
import { loadZnEntries, addZnEntry, importZnEntries, updateZnEntries, deleteZnEntries } from '../znStore.js';
import * as Z from '../logic/znEdit.js';
import { entriesFromSheet, computeZnValues, compareZn, pswtLookup } from '../logic/znDb.js';
import { moduleLevelOf } from '../logic/moduleLevels.js';
import { fine } from '../logic/accessOverlay.js';
import { sheetTable } from './sheetTable.js';

const when = (m) => new Date(m.updatedAt).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function mountDestroyed(el, ctx) {
  const canStore = true;   // wspólna kopia karty ZN w bazie: zapisuje każdy zalogowany (narzędziowiec dopisujący wpis od razu ją odświeża); reguły Firestore: klucz `zn`
  const st = { mode: 'sheet', values: null, meta: null, groups: [], index: null, params: {}, cat: null, q: '', grp: '', firma: '', year: '', min: 0, sort: 'date', dir: 1, noPct: false, track: true, view: 'tiles', loading: false, stop: null };
  const mem = viewMemory('destroyed', st, ['q', 'grp', 'firma', 'year', 'min', 'sort', 'dir', 'noPct', 'track', 'view']);   // filtry, sortowanie i szukanie zapamiętane na tym komputerze
  mem.load();
  const status = h('span', { class: 'muted' }), info = h('span', { class: 'muted' });
  // widok: lista / kafelki / baza (tabela z filtrem i sortowaniem w każdej kolumnie) – zapamiętany na tym komputerze
  const NEXT_VIEW = { list: 'tiles', tiles: 'base', base: 'card', card: 'list' }, VIEW_LABEL = { list: '☰ Lista', tiles: '▦ Kafelki', base: '🗄 Baza', card: '📝 Karta ZN' };
  if (!VIEW_LABEL[st.view]) st.view = 'tiles';
  const viewBtn = h('button', { class: 'btn', title: 'Zmiana widoku: lista / kafelki / baza (narzędzia) / karta ZN (wpisy jak w arkuszu – edycja, Ctrl+C / Ctrl+V)', onclick: () => { st.view = NEXT_VIEW[st.view]; paintView(); draw(); } });
  const table = sheetTable({ storageKey: 'destroyed', defaultVisible: 16, onRow: (g) => detail(g), rowStyle: (g) => (g.tracked ? { color: '#555', fontStyle: 'italic' } : null) });
  const tableBox = h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } }, table.el);
  const paintView = () => { viewBtn.textContent = VIEW_LABEL[NEXT_VIEW[st.view]]; grid.className = st.view === 'list' ? 'tool-list' : 'tool-grid'; grid.style.gridTemplateColumns = st.view === 'tiles' ? 'repeat(auto-fill, minmax(330px, 1fr))' : '';
    gridBox.style.display = st.view === 'base' || st.view === 'card' ? 'none' : ''; tableBox.style.display = st.view === 'base' ? 'flex' : 'none'; cardBox.style.display = st.view === 'card' ? 'flex' : 'none';
    for (const x of groupCtl) x.style.display = st.view === 'card' ? 'none' : ''; };
  const grid = h('div', { class: 'tool-grid', style: { gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))' } });
  const sel = (fn, ...opts) => { const s = h('select', { class: 'filter-dd', onchange: () => { fn(s.value); s.classList.toggle('on', !!s.value && s.value !== '0'); draw(); } }, ...opts); return s; };
  const grpSel = sel((v) => { st.grp = v; }), firmaSel = sel((v) => { st.firma = v; }), yearSel = sel((v) => { st.year = v; });
  const minSel = sel((v) => { st.min = Number(v); }, ...[[0, 'Stan: wszystkie'], [20, 'Stan ≥ 20%'], [50, 'Stan ≥ 50%'], [100, 'Stan 100%']].map(([v, l]) => h('option', { value: v }, l)));
  const sortSel = h('select', { title: 'Sortowanie', onchange: () => { st.sort = sortSel.value; draw(); } }, ...D.SORTS.map(([v, l]) => h('option', { value: v }, 'Sortuj: ' + l)));
  const dirBtn = h('button', { class: 'btn', title: 'Kierunek sortowania', onclick: () => { st.dir = -st.dir; dirBtn.textContent = st.dir > 0 ? '↑' : '↓'; draw(); } }, '↑');
  const search = h('input', { type: 'search', placeholder: 'Szukaj: numer, opis, firma, kto, przyczyna…', style: { width: '260px', padding: '4px 8px' }, oninput: () => { st.q = search.value.trim().toLowerCase(); draw(); } });
  search.value = st.q || ''; sortSel.value = st.sort; dirBtn.textContent = st.dir > 0 ? '↑' : '↓'; minSel.value = String(st.min);
  grpSel.classList.toggle('on', !!st.grp); firmaSel.classList.toggle('on', !!st.firma); yearSel.classList.toggle('on', !!st.year); minSel.classList.toggle('on', st.min > 0);
  const mkChk = (label, key, tip) => { const i = h('input', { type: 'checkbox', checked: st[key], onchange: () => { st[key] = i.checked; draw(); } }); return h('label', { class: 'row', style: { gap: '4px' }, title: tip }, i, label); };
  const refreshBtn = h('button', { class: 'btn', title: 'Połącz z kartą ZN w arkuszu i zapisz aktualne dane w bazie Firebase', onclick: () => refresh() }, 'Odśwież z karty ZN');
  const trLv = () => moduleLevelOf(ctx.user, 'narzedziownia');   // drobne elementy z tabeli uprawnień (domyślnie DZIEDZICZ)
  if (!fine('narzedziownia.znRefresh', trLv(), true)) refreshBtn.style.display = 'none';
  const userName = () => (ctx.user && (ctx.user.name || ctx.user.email)) || '';
  const isGodHere = () => moduleLevelOf(ctx.user, 'narzedziownia') === 'god';
  const migrateBtn = h('button', { class: 'btn small', style: { display: 'none' }, title: 'Przejście karty ZN z arkusza do bazy: tryb pracy, import, porównanie (tylko GOD)', onclick: () => migrationDialog() }, '⇄ Migracja ZN');
  const paintMode = () => { refreshBtn.textContent = st.mode === 'sheet' ? 'Odśwież z karty ZN' : 'Odśwież z bazy'; refreshBtn.title = st.mode === 'sheet' ? refreshBtn.title : 'Wczytaj wpisy ZN z bazy Firebase od nowa'; migrateBtn.style.display = isGodHere() ? '' : 'none'; };
  const addBtn = h('button', { class: 'btn primary', title: 'Dopisz zniszczone narzędzie po oględzinach (wpis do karty ZN)', onclick: () => addDialog('') }, '+ Dodaj zniszczone narzędzie');
  if (!fine('narzedziownia.znAdd', trLv(), true)) addBtn.style.display = 'none';

  const toolOf = (code) => (st.index ? st.index.tool(code) : null);
  /** Grupy do listy: narzędzia z karty ZN oraz (opcjonalnie) narzędzia z zużyciem z ToolTrack bez wpisu w ZN. */
  function allGroups() {
    const zn = D.groupByTool(D.parseZn(st.values || [])), keys = new Set(zn.map((g) => g.key)), out = zn.slice();
    if (st.cat) for (const t of st.cat.tools || []) {
      const p = wearPercent(t.wear), k = normCode(t.productCode);
      if (!(p > 0) || keys.has(k) || !String(t.productCode ?? '').trim()) continue;
      out.push({ key: k, code: t.productCode, entries: [], pct: p, maxPct: p, lastTs: null, loss: 0, events: 0, opis: [t.columnP, t.name, t.columnO].filter((x) => String(x || '').trim()).join(' | '), firma: t.columnP || '', mark: '', cena: '', who: [], tracked: true });
    }
    return out;
  }
  function fillFilters(groups) {
    const fill = (s, label, vals, keep) => { clear(s).append(h('option', { value: '' }, label), ...vals.map((v) => h('option', { value: v, selected: v === keep }, v))); };
    fill(grpSel, 'Grupa', [...new Set(groups.map((g) => String((toolOf(g.code) || {}).columnD || '').trim()).filter(Boolean))].sort(naturalCompare), st.grp);
    fill(firmaSel, 'Firma', [...new Set(groups.map((g) => String(g.firma || (toolOf(g.code) || {}).columnP || '').trim()).filter(Boolean))].sort(naturalCompare), st.firma);
    fill(yearSel, 'Rok', [...new Set(groups.flatMap((g) => g.entries.map((e) => (e.ts != null ? String(new Date(e.ts).getUTCFullYear()) : ''))).filter(Boolean))].sort().reverse(), st.year);
  }
  const text = (g) => [g.code, g.opis, g.firma, g.mark, ...g.who, ...g.entries.flatMap((e) => [e.damage, e.cause, e.who])].join(' ').toLowerCase();

  function infoRows(g) {
    const t = toolOf(g.code) || {}, p = st.params[normCode(g.code)] || {}, d = st.index && st.index.details ? st.index.details(g.code) : null;
    const rows = [['Opis', g.opis || [t.columnP, t.name, t.columnO].filter(Boolean).join(' | ')], ['Firma', g.firma || t.columnP], ['Oznaczenie', g.mark], ['Cena', g.cena], ['Grupa / rodzaj', [t.columnD, t.columnE].filter(Boolean).join(' / ')],
      ['Φ mniejsze', t.columnF], ['Pochylenie płytki', t.columnG], ['Promień', t.columnH], ['Φ większe', p.I], ['Długość L', t.columnJ], ['Długość robocza (Lrob)', p.K], ['Ząb / zbieżność', p.L],
      ['Mocowanie początkowe', t.columnM], ['Mocowanie końcowe', t.columnN], ['Lokalizacja', t.location], ['Zużycie (ToolTrack)', t.wear != null && t.wear !== '' ? Math.round(wearPercent(t.wear)) + '%' : ''],
      ['Stan magazynowy', t.status != null && t.status !== '' ? `stan ${G.numberText(t.status || 0)} · zapas ${G.numberText(t.stock || 0)} · dostępne ${G.numberText(t.available || 0)}` : ''],
      ['Części (płytki)', d && (d.partsCutting || []).length ? d.partsCutting.join(', ') : ''], ['Akcesoria', d && (d.partsAccessories || []).length ? d.partsAccessories.join(', ') : '']];
    return rows.filter(([, v]) => String(v ?? '').trim());
  }
  function thumb(code, w, hgt) {
    const stt = st.index && toolOf(code) ? st.index.stackTool(code) : null, stack = stt ? G.buildStack([stt], true, false) : null;
    return h('div', { class: 'tool-mini', style: { width: w + 'px', height: hgt + 'px', cursor: stack ? 'pointer' : 'default', background: '#fff' }, onclick: stack ? () => open2d(code) : null }, stack ? stackSvg(stack, { pad: 4, width: w, height: hgt }) : h('span', { class: 'muted', style: { fontSize: '10px' } }, 'brak rysunku'));
  }
  function open2d(code) {
    const stt = st.index.stackTool(code), s = stt && G.buildStack([stt], true, false);
    if (!s) { toast('Brak danych konturu 2D.', true); return; }
    fullScreen('Widok 2D · ' + code, h('div', { style: { flex: 1, minHeight: 0, background: '#fff', overflow: 'auto' } }, stackSvg(s, { width: 560, height: 760, dims: true })));
  }
  function bar(p) { return h('div', { style: { height: '8px', background: '#e0e0e0', border: '1px solid #888', marginTop: '3px' } }, h('div', { style: { width: Math.max(0, Math.min(100, p || 0)) + '%', height: '100%', background: D.wearColor(p) } })); }
  function tile(g) {
    const last = g.entries[0], t = toolOf(g.code) || {};
    return h('div', { class: 'tool-tile click', onclick: () => detail(g), style: { minHeight: '0' } },
      h('div', { class: 'tile-head' }, h('div', { style: { flex: 1, padding: '4px 8px', background: '#fff' } }, h('b', {}, String(g.code).toUpperCase()), '   ', h('b', { style: { color: D.wearColor(g.pct) } }, g.pct == null ? 'brak %' : Math.round(g.pct) + '%'), bar(g.pct))),
      h('div', { style: { display: 'flex', gap: '6px', padding: '4px 6px' } }, thumb(g.code, 80, 120),
        h('div', { style: { flex: 1, minWidth: 0, fontSize: '12px' } }, h('div', { style: { fontWeight: 600 } }, g.opis || [t.columnP, t.name].filter(Boolean).join(' | ') || '—'),
          h('div', { class: 'muted' }, [g.firma, g.mark, [t.columnD, t.columnE].filter(Boolean).join('/'), t.columnF ? 'Φ' + t.columnF : '', t.columnJ ? 'L' + t.columnJ : ''].filter(Boolean).join(' · ')),
          g.events ? h('div', {}, `Wpisów: ${g.events}`, g.lastTs != null ? ` · ostatni ${last.date}` : '', g.loss ? ` · straty ${D.money(g.loss)}` : '') : h('div', { class: 'muted' }, 'Zużycie z ToolTrack · brak wpisu w karcie ZN'),
          g.who.length ? h('div', { class: 'muted' }, 'Kto / gdzie: ' + g.who.join(', ')) : null,
          last && (last.damage || last.cause) ? h('div', { style: { fontSize: '11px', whiteSpace: 'pre-wrap', maxHeight: '48px', overflow: 'hidden' } }, [last.damage, last.cause ? 'Przyczyna: ' + last.cause : ''].filter(Boolean).join('\n')) : null)));
  }
  function detail(g) {
    const kv = h('table', { class: 't', style: { width: '100%' } }, h('tbody', {}, ...infoRows(g).map(([k, v]) => h('tr', {}, h('th', { class: 'left', style: { width: '36%' } }, k), h('td', { class: 'left' }, String(v))))));
    const hist = g.entries.length ? h('table', { class: 't', style: { width: '100%' } }, h('thead', {}, h('tr', {}, ...['Data', 'Stan', 'Kto / gdzie', 'Kwota strat', 'Opis zniszczeń', 'Przyczyna'].map((x) => h('th', {}, x)))),
      h('tbody', {}, ...g.entries.map((e) => h('tr', {}, h('td', {}, e.date || '—'), h('td', { style: { fontWeight: 700, color: D.wearColor(e.pct) } }, e.pct == null ? '' : Math.round(e.pct) + '%'), h('td', { class: 'left' }, e.who), h('td', {}, e.loss != null ? D.money(e.loss) : ''),
        h('td', { class: 'left', style: { whiteSpace: 'pre-wrap' } }, e.damage), h('td', { class: 'left', style: { whiteSpace: 'pre-wrap' } }, e.cause))))) : h('div', { class: 'muted' }, 'Brak wpisów w karcie ZN dla tego narzędzia (zużycie pochodzi z ToolTrack).');
    const m = modal(`Zniszczone · ${String(g.code).toUpperCase()}${g.pct != null ? ' · ' + Math.round(g.pct) + '%' : ''}`, h('div', {},
      h('div', { style: { display: 'flex', gap: '10px', alignItems: 'flex-start' } }, thumb(g.code, 120, 240), h('div', { style: { flex: 1, minWidth: 0 } }, kv)),
      h('h4', { style: { margin: '10px 0 4px' } }, `Historia (${g.events})${g.loss ? ' · suma strat ' + D.money(g.loss) : ''}`), hist,
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => { m.close(); addDialog(g.code); } }, '+ Dodaj wpis'), h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'))), { wide: true });
  }

  /** Formularz oględzin: narzędziowiec wpisuje zniszczone narzędzie tak jak w karcie ZN (numer, procent, kto / gdzie, data, opis zniszczeń, przyczyna). */
  function addDialog(code0) {
    const codes = (st.cat && st.cat.tools ? st.cat.tools : []).map((t) => String(t.productCode ?? '').trim()).filter(Boolean).sort(naturalCompare);
    const who = [...new Set(D.parseZn(st.values || []).flatMap((e) => String(e.who).split(/\r?\n/)).map((x) => x.trim()).filter(Boolean))].sort(naturalCompare);
    const code = h('input', { type: 'text', list: 'zn-codes', value: code0, placeholder: 'np. FA025', style: { width: '100%' }, autocomplete: 'off' });
    const pct = h('input', { type: 'number', min: 0, max: 100, step: 5, placeholder: '0–100', style: { width: '90px' } });
    const whoIn = h('input', { type: 'text', list: 'zn-who', placeholder: 'np. C_Par', style: { width: '100%' }, autocomplete: 'off' });
    const date = h('input', { type: 'date', value: D.todayKey() });
    const damage = h('textarea', { rows: 3, placeholder: 'Oględziny: co jest uszkodzone (np. utrata 2 rzędów z 5, uszkodzone gniazda)', style: { width: '100%' } });
    const cause = h('textarea', { rows: 2, placeholder: 'Przyczyna (np. kolizja, zbyt wysoki posuw)', style: { width: '100%' } });
    const note = h('div', { class: 'muted', style: { minHeight: '18px', fontSize: '12px' } });
    const showTool = () => { const t = toolOf(code.value.trim()); note.textContent = t ? [t.columnP, t.name, t.columnO, [t.columnD, t.columnE].filter(Boolean).join('/'), t.columnF ? 'Φ' + t.columnF : '', t.columnJ ? 'L' + t.columnJ : ''].filter((x) => String(x || '').trim()).join(' · ') : (code.value.trim() ? 'Numeru nie ma w katalogu narzędzi – wpis zostanie dodany z tym numerem.' : ''); };
    code.addEventListener('input', showTool); showTool();
    const quick = h('span', { style: { display: 'inline-flex', gap: '4px', marginLeft: '6px' } }, ...[20, 30, 50, 70, 100].map((v) => h('button', { class: 'btn small', onclick: () => { pct.value = v; } }, v + '%')));
    const row = (label, el2) => h('label', { style: { display: 'block', margin: '6px 0' } }, h('div', { class: 'muted', style: { fontSize: '12px' } }, label), el2);
    const save = h('button', { class: 'btn primary', onclick: async () => {
      const r = D.makeZnEntry({ code: code.value, pct: pct.value, who: whoIn.value, date: date.value, damage: damage.value, cause: cause.value });
      if (r.error) { note.textContent = r.error; note.style.color = '#c62828'; return; }
      save.disabled = true; note.style.color = ''; note.textContent = st.mode === 'sheet' ? 'Zapisywanie w karcie ZN…' : 'Zapisywanie w bazie…';
      if (st.mode !== 'sheet') {   // baza (i w trybie „równolegle” także arkusz)
        try {
          const saved = await addZnEntry(r.entry, userName());
          let warn = '';
          if (st.mode === 'dual') { try { await api('znAddEntry', [r.entry]); } catch (e2) { warn = ` – UWAGA: nie zapisano w arkuszu (${e2.message || e2})`; } }
          m.close(); toast(`Dodano wpis ZN (lp ${saved.lp})${warn}`, !!warn); await loadFromDb();
        } catch (e) { save.disabled = false; note.style.color = '#c62828'; note.textContent = 'Błąd zapisu w bazie: ' + (e.code === 'permission-denied' ? 'brak uprawnień (opublikuj reguły Firestore: zn_entries)' : e.message || e); }
        return;
      }
      try { const res = await api('znAddEntry', [r.entry]); m.close(); toast(`Dodano do karty ZN (wiersz ${res && res.row})`); await refresh(); }
      catch (e) { save.disabled = false; note.style.color = '#c62828'; note.textContent = /Nieznana funkcja|UNKNOWN_FN/i.test(e.message || '') ? 'W Apps Script brak funkcji znAddEntry – wgraj nowe Baza.gs i Api.gs oraz wdróż API.' : e.message; }
    } }, 'Zapisz w karcie ZN');
    const m = modal('Dodaj zniszczone narzędzie', h('div', {},
      h('datalist', { id: 'zn-codes' }, ...codes.map((c) => h('option', { value: c }))), h('datalist', { id: 'zn-who' }, ...who.map((c) => h('option', { value: c }))),
      row('Numer narzędzia', code), row('Stan zniszczenia (%)', h('div', {}, pct, quick)), row('Kto / gdzie', whoIn), row('Data oględzin', date), row('Opis zniszczeń (oględziny)', damage), row('Przyczyna', cause), note,
      h('div', { class: 'actions' }, save, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'))), { wide: true });
    setTimeout(() => (code0 ? pct.focus() : code.focus()), 0);
  }

  const pctTxt = (p) => (p == null ? '' : Math.round(p) + '%');
  const BASE_COLS = [
    { key: 'code', title: 'Numer', get: (g) => String(g.code).toUpperCase() },
    { key: 'pct', title: 'Stan', get: (g) => pctTxt(g.pct) },
    { key: 'maxPct', title: 'Stan maks.', get: (g) => pctTxt(g.maxPct) },
    { key: 'opis', title: 'Opis', get: (g) => g.opis || [(toolOf(g.code) || {}).columnP, (toolOf(g.code) || {}).name].filter(Boolean).join(' | ') },
    { key: 'firma', title: 'Firma', get: (g) => g.firma || (toolOf(g.code) || {}).columnP || '' },
    { key: 'mark', title: 'Oznaczenie', get: (g) => g.mark || '' },
    { key: 'grp', title: 'Grupa', get: (g) => (toolOf(g.code) || {}).columnD || '' },
    { key: 'kind', title: 'Rodzaj', get: (g) => (toolOf(g.code) || {}).columnE || '' },
    { key: 'fi', title: 'Φ', get: (g) => (toolOf(g.code) || {}).columnF || '' },
    { key: 'L', title: 'L', get: (g) => (toolOf(g.code) || {}).columnJ || '' },
    { key: 'events', title: 'Wpisów ZN', get: (g) => (g.events ? String(g.events) : '') },
    { key: 'last', title: 'Ostatni wpis', isDate: true, get: (g) => (g.entries[0] && g.entries[0].date) || '' },
    { key: 'loss', title: 'Straty', get: (g) => (g.loss ? D.money(g.loss) : '') },
    { key: 'who', title: 'Kto / gdzie', get: (g) => g.who.join(', ') },
    { key: 'damage', title: 'Ostatni opis zniszczeń', get: (g) => (g.entries[0] && g.entries[0].damage) || '' },
    { key: 'cause', title: 'Przyczyna', get: (g) => (g.entries[0] && g.entries[0].cause) || '' },
    { key: 'cena', title: 'Cena', get: (g) => g.cena || '' },
    { key: 'loc', title: 'Lokalizacja', get: (g) => (toolOf(g.code) || {}).location || '' },
    { key: 'src', title: 'Źródło', get: (g) => (g.tracked ? 'ToolTrack (bez wpisu ZN)' : 'karta ZN') },
  ];
  // ---------------------------------------------------------------- 📝 Karta ZN jak arkusz
  // Wpisy jeden pod drugim (jak w arkuszu ZN): zaznaczanie komórek, strzałki / Tab / Enter, wpisanie znaku, F2 / dwuklik, Delete, Ctrl+C / X / V (także bloki
  // z Excela / Arkuszy Google – wklejenie poza ostatni wiersz dopisuje nowe wpisy), Ctrl+Z / Y. Zapis sam po chwili, w bazie (zn_entries): zmiana i usuwanie –
  // MASTER / GOD, nowe wiersze – kto może dodawać wpisy. W trybie „tylko arkusz” – podgląd (edycja po przejściu na bazę: ⇄ Migracja ZN).
  const canManage = () => ['master', 'god'].includes(trLv());
  const canAdd = () => fine('narzedziownia.znAdd', trLv(), true);
  const cardEditable = () => st.mode !== 'sheet';
  const fx = (e) => {   // kolumny liczone (ƒ) jak formuły karty ZN
    const r = computeZnValues([{ ...e, lp: e.lp || 0 }], st.lookup || (() => null))[2] || [];
    return { opis: r[3] || '', cena: r[4] || '', firma: r[5] || '', mark: r[6] || '', month: r[9] || '', loss: r[10] || '' };
  };
  const CARD_COLS = [
    { key: 'lp', title: 'lp.', ro: true, get: (e) => (e.draft ? '＋ nowy' : String(e.lp ?? '')) },
    { key: 'code', title: 'Nr narz.', list: true, get: (e) => Z.cellText(e, 'code') },
    { key: 'pct', title: 'Procent', get: (e) => Z.cellText(e, 'pct') },
    { key: 'opis', title: 'ƒ Opis narzędzia', ro: true, get: (e) => fx(e).opis },
    { key: 'cena', title: 'ƒ Cena', ro: true, get: (e) => fx(e).cena },
    { key: 'firma', title: 'ƒ Firma', ro: true, get: (e) => fx(e).firma },
    { key: 'mark', title: 'ƒ Oznaczenie', ro: true, get: (e) => fx(e).mark },
    { key: 'who', title: 'Kto / gdzie', get: (e) => Z.cellText(e, 'who') },
    { key: 'date', title: 'Data', isDate: true, get: (e) => Z.cellText(e, 'date') },
    { key: 'loss', title: 'ƒ Kwota strat', ro: true, get: (e) => fx(e).loss },
    { key: 'damage', title: 'Opis zniszczeń', get: (e) => Z.cellText(e, 'damage') },
    { key: 'cause', title: 'Przyczyna', get: (e) => Z.cellText(e, 'cause') },
  ];
  const card = { rows: [], base: new Map(), drafts: 0, pending: new Set(), timer: null, saving: false, warnedDual: false };
  const cardStatus = h('span', { class: 'muted', style: { fontSize: '12px', minWidth: '150px' } });
  const setCardStatus = (t, color = '') => { cardStatus.textContent = t; cardStatus.style.color = color; };
  const rowEditable = (e, c) => cardEditable() && !c.ro && (e.draft ? canAdd() : canManage());
  const addDrafts = (n) => { const out = []; for (let i = 0; i < n; i++) out.push(Z.newDraft(++card.drafts)); return out; };
  const cardTable = sheetTable({
    storageKey: 'destroyed.card', defaultVisible: 12, userKey: userName(),
    editable: rowEditable,
    readOnlyNote: 'Tylko odczyt',
    pinLast: (e) => !!e.draft,
    onGrow: (n) => (cardEditable() && canAdd() ? addDrafts(n) : []),
    cellStyle: (e, c) => (c.ro ? { background: '#f4f4f4', color: '#555' } : e.draft ? { background: '#f1f8e9' } : null),
    onEdit: async (e, c, text) => {
      if (!rowEditable(e, c)) throw new Error(!cardEditable() ? 'Karta ZN w trybie arkusza – edycja tylko w bazie (⇄ Migracja ZN).' : c.ro ? 'Kolumna liczona z PSWT – zmień numer narzędzia.' : 'Zmiana zapisanych wpisów: MASTER / GOD.');
      const r = Z.applyCell(e, c.key, text, { draft: !!e.draft });
      if (r.error) throw new Error(r.error);
      for (const k of Object.keys(e)) if (!(k in r.entry)) delete e[k];
      Object.assign(e, r.entry);
      card.pending.add(e); setCardStatus('Niezapisane zmiany…');
      clearTimeout(card.timer); card.timer = setTimeout(flushCard, 800);
    },
    toolbar: [
      h('button', { class: 'btn small', title: 'Dopisz pusty wiersz na końcu (wklejenie bloku poza ostatni wiersz i Enter w ostatnim wierszu dopisują same)', onclick: () => {
        if (!cardEditable()) return toast('Karta ZN w trybie arkusza – edycja tylko w bazie (⇄ Migracja ZN).', true);
        if (!canAdd()) return toast('Brak prawa dodawania wpisów ZN.', true);
        card.rows.push(...addDrafts(1)); paintCard(); } }, '＋ Wiersz'),
      h('button', { class: 'btn small', title: 'Usuń wiersze z zaznaczonymi komórkami (MASTER / GOD)', onclick: () => removeCardRows() }, '🗑 Usuń wiersze'),
      h('button', { class: 'btn small', title: 'Cofnij (Ctrl+Z)', onclick: () => cardTable.grid && cardTable.grid.undo() }, '↶'),
      h('button', { class: 'btn small', title: 'Ponów (Ctrl+Y)', onclick: () => cardTable.grid && cardTable.grid.redo() }, '↷'),
      cardStatus,
    ],
  });
  const cardNote = h('div', { class: 'muted', style: { fontSize: '12px' } });
  const cardList = h('datalist', { id: 'zn-card-codes' });
  const cardBox = h('div', { style: { display: 'none', flexDirection: 'column', gap: '4px', flex: 1, minHeight: 0 } }, cardNote, cardTable.el, cardList);
  function paintCard() {
    const rows = st.mode === 'sheet' ? entriesFromSheet(st.values || []) : card.rows;
    if (st.mode === 'sheet') card.rows = [];
    cardNote.textContent = !cardEditable() ? 'Karta ZN z arkusza – tylko podgląd (kopiowanie Ctrl+C działa). Edycja jak w arkuszu – po przejściu karty ZN na bazę (⇄ Migracja ZN, GOD).'
      : 'Jak w arkuszu: klik / przeciąganie / Shift – zaznaczanie, strzałki / Tab / Enter, wpisanie znaku albo F2 / dwuklik – edycja, Delete – czyszczenie, Ctrl+C / X / V – także bloki z Excela i Arkuszy Google (wklejenie poza ostatni wiersz dopisuje nowe wpisy), Ctrl+Z / Y. Zapis w bazie sam po chwili. Kolumny ƒ (szare) liczone z PSWT.'
        + (canManage() ? '' : ' Zapisane wpisy zmienia MASTER / GOD – Ty możesz dopisywać nowe wiersze.') + (st.mode === 'dual' ? ' Tryb „równolegle”: nowe wiersze idą też do arkusza, zmiany i usunięcia – tylko do bazy.' : '');
    if (!cardList.childElementCount && st.cat && st.cat.tools) cardList.append(...[...new Set(st.cat.tools.map((t) => String(t.productCode ?? '').trim()).filter(Boolean))].map((c) => h('option', { value: c })));
    cardTable.setData(CARD_COLS, rows, (e, c) => String(c.get(e) ?? ''));
  }
  async function flushCard() {
    card.timer = null;
    if (card.saving) { card.timer = setTimeout(flushCard, 500); return; }
    const list = [...card.pending]; card.pending.clear();
    const upd = list.filter((e) => !e.draft && card.base.has(e.lp) && Z.changed(e, card.base.get(e.lp)));
    const fresh = list.filter((e) => e.draft && Z.draftReady(e));
    const waiting = card.rows.filter((e) => e.draft && !Z.draftReady(e) && Object.values(Z.entryFields(e)).some((v) => v != null && v !== ''));
    if (!upd.length && !fresh.length) { setCardStatus(waiting.length ? `Nowy wiersz czeka na numer narzędzia (${waiting.length})` : ''); return; }
    card.saving = true; setCardStatus(`Zapisuję ${upd.length + fresh.length}…`);
    const errs = [];
    try {
      if (upd.length) {
        const base = (e) => card.base.get(e.lp) || {};
        await updateZnEntries(upd.map((e) => ({ ...Z.entryFields(e), createdAt: base(e).createdAt, createdBy: base(e).createdBy })), userName());
        for (const e of upd) card.base.set(e.lp, { ...e });
        if (st.mode === 'dual' && !card.warnedDual) { card.warnedDual = true; toast('Tryb „równolegle”: zmiany zapisano w bazie – arkusz ZN ich nie dostaje (zmień je tam ręcznie albo przejdź na „tylko baza”).'); }
      }
      for (const e of fresh) {
        const { lp: _lp, ...fields } = Z.entryFields(e);
        if (!fields.date) { fields.date = D.todayKey(); e.date = fields.date; }   // jak w formularzu oględzin: pusta data = dziś
        try {
          const saved = await addZnEntry(fields, userName());
          delete e.draft; e.lp = saved.lp; e.createdAt = Date.now(); e.createdBy = userName(); card.base.set(e.lp, { ...e }); st.entries.push(e);
          if (st.mode === 'dual') { try { await api('znAddEntry', [fields]); } catch (e2) { errs.push(`lp ${saved.lp} nie trafił do arkusza (${e2.message || e2})`); } }
        } catch (e3) { errs.push(e3.code === 'permission-denied' ? 'brak uprawnień do dodawania wpisów ZN' : e3.message || String(e3)); }
      }
      st.values = computeZnValues(st.entries, st.lookup || (() => null));
      if (errs.length) { setCardStatus('⚠ ' + errs[0], '#c62828'); toast('Karta ZN: ' + errs.join(' · '), true); }
      else setCardStatus(`✓ Zapisano (${upd.length + fresh.length}) ${new Date().toLocaleTimeString('pl-PL').slice(0, 5)}`, '#2e7d32');
      if (fresh.length) paintCard(); else if (cardTable.grid) cardTable.grid.repaint();
    } catch (e) {
      setCardStatus('⚠ Błąd zapisu', '#c62828');
      toast('Zapis karty ZN: ' + (e.code === 'permission-denied' ? 'brak uprawnień – zmiana zapisanych wpisów: MASTER / GOD (reguły Firestore: zn_entries)' : e.message || e), true);
      for (const x of upd) card.pending.add(x);   // ponowna próba przy następnej zmianie
    } finally { card.saving = false; }
  }
  async function removeCardRows() {
    const sel = cardTable.grid ? cardTable.grid.selection() : [];
    const rows = [...new Set(sel.map((x) => x.row))];
    if (!rows.length) return toast('Zaznacz komórki w wierszach do usunięcia.', true);
    if (!cardEditable()) return toast('Karta ZN w trybie arkusza – edycja tylko w bazie (⇄ Migracja ZN).', true);
    const real = rows.filter((e) => !e.draft);
    if (real.length && !canManage()) return toast('Usuwanie wpisów ZN: MASTER / GOD.', true);
    if (real.length && !(await confirmBox('Usunąć wiersze karty ZN?', `${real.length} wpis(ów): lp ${real.slice(0, 12).map((e) => e.lp).join(', ')}${real.length > 12 ? '…' : ''}\nTego nie można cofnąć.`, 'Usuń'))) return;
    try {
      if (real.length) await deleteZnEntries(real.map((e) => e.lp));
      const gone = new Set(rows);
      card.rows = card.rows.filter((e) => !gone.has(e)); st.entries = st.entries.filter((e) => !gone.has(e)); for (const e of real) card.base.delete(e.lp);
      st.values = computeZnValues(st.entries, st.lookup || (() => null));
      if (cardTable.grid) cardTable.grid.clearHistory();
      paintCard(); toast(`Usunięto wierszy: ${rows.length}.`);
    } catch (e) { toast('Nie usunięto: ' + (e.code === 'permission-denied' ? 'brak uprawnień (MASTER / GOD)' : e.message || e), true); }
  }

  function draw() {
    mem.save();
    if (!st.values) return;
    if (st.view === 'card') { if (st.stop) { st.stop(); st.stop = null; } paintCard(); return; }
    const all = allGroups().filter((g) => st.track || !g.tracked);
    fillFilters(all);
    const items = all.filter((g) => (st.noPct || (g.pct != null && g.pct > 0)) && (g.pct == null ? st.min === 0 : g.pct >= st.min) && (!st.q || text(g).includes(st.q))
      && (!st.grp || String((toolOf(g.code) || {}).columnD || '').trim() === st.grp) && (!st.firma || String(g.firma || (toolOf(g.code) || {}).columnP || '').trim() === st.firma)
      && (!st.year || g.entries.some((e) => e.ts != null && String(new Date(e.ts).getUTCFullYear()) === st.year)));
    const sorted = D.sortGroups(items, st.sort, st.dir);
    info.textContent = `Narzędzi: ${sorted.length} z ${all.length} · wpisów w ZN: ${all.reduce((a, g) => a + g.events, 0)}`;
    if (st.stop) st.stop();
    if (st.view === 'base') { st.stop = null; table.setData(BASE_COLS, sorted, (g, c) => String(c.get(g) ?? '')); return; }
    clear(grid);
    if (!sorted.length) grid.append(h('div', { class: 'muted', style: { padding: '12px' } }, 'Brak narzędzi spełniających kryteria.'));
    st.stop = lazyFill(grid, sorted, tile, 60);
  }
  async function loadAux() {
    try { st.cat = await toolCatalog(); st.index = G.toolIndex(st.cat, await confirmedContoursQuick()); } catch { /* bez katalogu – tylko dane z karty ZN */ }
    try { st.params = (await ndLoad({ manage: false })).params || {}; } catch { st.params = {}; }
  }
  async function loadStored() {
    try {
      const snap = await getSnapshot('zn');
      if (!snap || !snap.data) return false;
      st.values = snap.data.values || []; st.meta = snap.meta; status.textContent = `Karta ZN z bazy Firebase: ${when(snap.meta)}${snap.meta.updatedBy ? ', ' + snap.meta.updatedBy : ''}`; draw(); return true;
    } catch (e) { status.textContent = 'Baza Firebase: ' + (e.code === 'permission-denied' ? 'brak dostępu (opublikuj reguły z snap_meta / snap_rows)' : e.message); return false; }
  }
  /** Tryb „równolegle” i „tylko baza”: wpisy ZN z bazy Firebase, kolumny liczone (opis, cena, firma, oznaczenie, kwota strat) z PSWT jak formuły karty ZN. */
  async function loadFromDb() {
    status.textContent = 'Wczytywanie wpisów ZN z bazy…';
    try {
      const entries = await loadZnEntries();
      let lookup = () => null;
      try { const snap = await pswtSnapshot(); lookup = pswtLookup(snap && snap.data); } catch { /* bez PSWT – bez kolumn liczonych */ }
      st.values = computeZnValues(entries, lookup);
      st.entries = entries; st.lookup = lookup;   // karta ZN jak arkusz: wpisy z bazy (zmieniane w miejscu) i ich stan w bazie
      card.base = new Map(entries.map((e) => [e.lp, { ...e }])); card.rows = [...entries, ...card.rows.filter((e) => e.draft)]; card.pending.clear();
      status.textContent = `ZN z bazy Firebase (${MODES[st.mode]}) · wpisów: ${entries.length}`;
      draw(); return true;
    } catch (e) { status.textContent = 'Błąd bazy ZN: ' + (e.code === 'permission-denied' ? 'brak uprawnień (opublikuj reguły Firestore: zn_entries)' : e.message || e); return false; }
  }
  /** Okno migracji (GOD): tryb pracy, import z arkusza do bazy, porównanie bazy z arkuszem (wspólne okno migrationDialog.js). */
  function migrationDialog() {
    openMigrationDialog({ title: 'Migracja karty ZN: arkusz → baza', domain: 'zn', exportKey: 'ZN', user: userName(),
      importFn: async () => {
        const snapP = await pswtSnapshot(true).catch(() => null);
        if (!snapP || !snapP.data) throw new Error('Najpierw wczytaj Produkty (PSWT) do bazy: Narzędziownia → Produkty → „Odśwież z arkusza PSWT”.');
        const d = await api('baseSheet', ['ZN'], { timeoutMs: 300000 }), entries = entriesFromSheet(d.values || [], pswtLookup(snapP.data));
        if (!(await confirmBox('Import ZN do bazy', `Zastąpić wpisy ZN w bazie wpisami z arkusza (${entries.length})? Wpisy dodane w bazie po ostatnim imporcie przepadną.`, 'Importuj'))) return 'Anulowano.';
        await importZnEntries(entries, userName()); if (st.mode !== 'sheet') await loadFromDb();
        return `Zaimportowano wpisów: ${entries.length}.`;
      },
      compareFn: async () => {
        const d = await api('baseSheet', ['ZN'], { timeoutMs: 300000 }), entries = await loadZnEntries();
        let lookup = () => null; try { const snap = await pswtSnapshot(true); lookup = pswtLookup(snap && snap.data); } catch { /* bez PSWT */ }
        return compareZn(d.values || [], computeZnValues(entries, lookup));
      },
      onMode: async (v) => { st.mode = v; paintMode(); if (v === 'sheet') { const ok = await loadStored(); if (!ok) await refresh(); } else await loadFromDb(); } });
  }
  async function refresh() {
    if (st.mode !== 'sheet') { if (st.loading) return; st.loading = true; refreshBtn.disabled = true; await loadFromDb(); st.loading = false; refreshBtn.disabled = false; return; }
    if (st.loading) return; st.loading = true; refreshBtn.disabled = true; status.textContent = 'Czytanie karty ZN…';
    try {
      const d = await api('baseSheet', ['ZN'], { timeoutMs: 300000 }), data = { sheet: d.sheet, values: d.values || [] };
      st.values = data.values;
      try { st.meta = await putSnapshot('zn', data, { user: (ctx.user && (ctx.user.name || ctx.user.email)) || '', info: `wierszy: ${data.values.length}` }); status.textContent = `Karta ZN zapisana w bazie Firebase (${when(st.meta)}).`; }
      catch { status.textContent = 'Karta ZN z arkusza (nie zapisano w bazie – brak dostępu; opublikuj reguły Firestore).'; }
      draw();
    } catch (e) { status.textContent = 'Błąd: ' + (/Nieznana karta|Nieznana funkcja|UNKNOWN_FN/i.test(e.message || '') ? 'w Apps Script brak karty ZN w Baza.gs – wgraj nowy Baza.gs i wdróż API.' : e.message); }
    st.loading = false; refreshBtn.disabled = false;
  }
  const gridBox = h('div', { style: { overflow: 'auto', flex: 1, minHeight: 0 } }, grid);
  const groupCtl = [search, grpSel, firmaSel, yearSel, minSel, sortSel, dirBtn];   // filtry listy narzędzi – w karcie ZN filtry są w nagłówkach kolumn
  paintView();
  el.style.display = 'flex'; el.style.flexDirection = 'column'; el.style.gap = '6px'; el.style.height = '100%';
  el.append(h('div', { class: 'row panel', style: { flexWrap: 'wrap', gap: '6px', alignItems: 'center' } }, h('b', {}, 'Zniszczone narzędzia'), migrateBtn, search, grpSel, firmaSel, yearSel, minSel, sortSel, dirBtn,
    mkChk('też bez procentu', 'noPct', 'Pokaż także narzędzia z wpisem w ZN bez procentu zniszczenia'), mkChk('z ToolTrack', 'track', 'Dodaj narzędzia ze zużyciem z ToolTrack, których nie ma w karcie ZN'), h('span', { class: 'grow' }), viewBtn, info, status, addBtn, refreshBtn),
    gridBox, tableBox, cardBox);
  clear(grid).append(h('div', { class: 'muted', style: { padding: '12px' } }, 'Ładowanie…'));
  loadAux().then(() => (st.values ? draw() : null));
  getMode('zn').then((m) => {
    st.mode = m; paintMode();
    if (m !== 'sheet') return loadFromDb();
    return loadStored().then((ok) => { if (!ok && canStore) refresh(); else if (!ok) status.textContent = 'Brak danych w bazie – poproś MASTER / GOD o pobranie karty ZN albo użyj przycisku (dane tylko lokalnie).'; });
  });
}
