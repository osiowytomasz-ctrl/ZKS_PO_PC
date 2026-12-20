// Kolumny Harmonogramu jak w pliku (A–H, I, J, K, L, M, Q, R, S, T, X, AB) oraz edycja danych twardych (zapis, dodawanie, usuwanie).
// Kolumny liczone przez program (I, M, S) są tylko do odczytu.
import { h, clear, modal, confirmBox, toast } from '../ui.js';
import { parseDateTime, parseNumber } from '../logic/harmImport.js';
import { isTodayFormula, todayStartMs } from '../logic/harmToday.js';
import { updateOp, saveOps, deleteOps, renameOp } from '../harmStore.js';
import { predError, predecessorChoices, validateNewOps, renamePlan, isSyntheticId, lpCompare, idError, subOps } from '../logic/harmModel.js';
import { komisOfId, KOMIS_RE, makeId, parseId } from '../logic/harmId.js';

// group: 'z' = zależności (ukrywane razem); calc = liczone przez program; letter = kolumna w pliku
export const COLS = [
  { key: 'lp', letter: 'A', title: 'lp.', w: 124, text: true, isNumberAware: true },
  { key: 'z1', letter: 'B', title: 'Z1', w: 104, group: 'z', pred: 0 }, { key: 'z2', letter: 'C', title: 'Z2', w: 104, group: 'z', pred: 1 },
  { key: 'z3', letter: 'D', title: 'Z3', w: 104, group: 'z', pred: 2 }, { key: 'z4', letter: 'E', title: 'Z4', w: 104, group: 'z', pred: 3 },
  { key: 'client', letter: 'F', title: 'Klient', w: 130, text: true },
  { key: 'element', letter: 'H', title: 'Opis operacji nazwa/element', w: 300, text: true },
  { key: 'start', letter: 'I', title: 'Start zlec.', w: 116, ro: true, isDate: true },
  { key: 'startManual', letter: 'J', title: 'Start ręcznie', w: 116, date: true, isDate: true },
  { key: 'hours', letter: 'K', title: 'Czas [h]', w: 34, num: true, vertical: true },
  { key: 'endManual', letter: 'L', title: 'Koniec ręcznie', w: 116, date: true, isDate: true },
  { key: 'koniec', letter: 'M', title: 'Koniec zlec.', w: 116, ro: true, isDate: true },
  { key: 'wysylka0', letter: 'Q', title: 'Wysyłka pocz.', w: 116, date: true, isDate: true },   // pierwotna data wysyłki (stała, do porównania z „Wysyłka”)
  { key: 'wysylka', letter: 'R', title: 'Wysyłka', w: 116, date: true, isDate: true },
  { key: 'key', letter: 'S', title: 'Stat. (klucz)', w: 48, ro: true, vertical: true },
  { key: 'status', letter: 'T', title: 'Status', w: 30, text: true, vertical: true },
  { key: 'dostawa', letter: 'X', title: 'Dostawa', w: 116, date: true, isDate: true },
  { key: 'station', letter: 'AB', title: 'Stan.', w: 34, text: true },
];
/**
 * Kolumna lp. ma trzy sposoby filtrowania i sortowania (filtry i poziomy sortowania sumują się): jak w komórkach (pełny numer), po komisach (RR/KKK)
 * i po numerach po kropce (np. 2ba). Dwa ostatnie to kolumny „wirtualne” – nie ma ich w tabeli, są tylko w oknie filtra kolumny lp.
 */
export const LP_VIRTUAL = [
  { key: 'lp:komis', letter: 'A', title: 'lp. – po komisach', virtual: 'komis', of: 'lp' },
  { key: 'lp:rest', letter: 'A', title: 'lp. – po numerach po kropce', virtual: 'rest', of: 'lp' },
];
export const FILTER_COLS = [...COLS, ...LP_VIRTUAL];
export const isSynthetic = isSyntheticId;

/** Zapis jednej komórki (dane twarde). Zwraca true, gdy zapisano albo nic się nie zmieniło. */
export async function saveCell(opsByLp, id, col, raw) {
  let patch;
  if (col.key === 'lp') {            // zmiana numeru operacji: przenosi operację pod nowy numer i poprawia powiązania
    const plan = renamePlan(opsByLp, id, raw.trim());
    if (plan.error) { toast(plan.error); return false; }
    if (plan.same) return true;
    try { await renameOp(plan); toast(`Numer ${plan.oldId} zmieniony na ${plan.newId}` + (plan.moves.length > 1 ? ` (razem z suboperacjami: ${plan.moves.length - 1})` : '') + (plan.referrers.length ? ` (poprawiono powiązania: ${plan.referrers.length})` : '')); return true; }
    catch (e) { toast('Nie zapisano: ' + (e.code === 'permission-denied' ? 'brak uprawnień do edycji' : e.message || e)); return false; }
  }
  if (col.pred !== undefined) {
    const err = predError(opsByLp, id, col.pred, raw);
    if (err) { toast(err); return false; }
    const preds = [...(opsByLp[id]?.preds || [])]; while (preds.length <= col.pred) preds.push('');
    preds[col.pred] = raw; patch = { preds: preds.filter(Boolean) };
  } else if (col.key === 'startManual' && isTodayFormula(raw)) {
    patch = { startManual: todayStartMs(), startToday: true };   // „=dziś()”: data przeliczana na dziś przy każdym wczytaniu
  } else if (col.date) {
    const v = raw ? parseDateTime(raw) : null;
    if (raw && v == null) { toast('Nie rozpoznano daty. Wpisz np. 14.11.2026 14:00' + (col.key === 'startManual' ? ' albo =dziś()' : '')); return false; }
    patch = { [col.key]: v };
  } else if (col.num) {
    const v = raw ? parseNumber(raw) : null;
    if (raw && (v == null || v < 0)) { toast('Czas to liczba godzin, np. 46 albo 7,5'); return false; }
    patch = { hours: v };
  } else patch = { [col.key]: raw || null };
  try { await updateOp(id, patch); return true; } catch (e) { toast('Nie zapisano: ' + (e.code === 'permission-denied' ? 'brak uprawnień do edycji' : e.message || e)); return false; }
}

export async function removeOp(opsByLp, id) {
  const op = opsByLp[id] || {};
  const subs = subOps(opsByLp, id);
  const extra = subs.length ? `\n\nRazem z nią zostanie usunięte suboperacji: ${subs.length} (${subs.join(', ')}).` : '';
  if (!(await confirmBox('Usuń operację', `Usunąć operację ${isSynthetic(id) ? '' : id + ' '}„${op.element || komisOfId(id) || ''}”?${extra}`, 'Usuń'))) return;
  try { await deleteOps([id, ...subs]); } catch (e) { toast('Nie usunięto: ' + (e.code || e.message)); }
}

/** Okno wyboru poprzednika: lista tylko tych operacji, które nie spowodują cyklu ani duplikatu; można wpisać numer, komis albo opis. */
export function predPicker(opsByLp, id, slot, onDone) {
  const choices = predecessorChoices(opsByLp, id, slot);
  const current = (opsByLp[id]?.preds || [])[slot] || '';
  const search = h('input', { type: 'search', placeholder: 'Wpisz numer (np. 25/803.1), komis albo opis…', style: { width: '100%', padding: '6px' }, spellcheck: 'false' });
  const list = h('div', { style: { maxHeight: '320px', overflow: 'auto', border: '1px solid #ccc', marginTop: '6px' } });
  const label = (lp) => { const o = opsByLp[lp]; return [isSynthetic(lp) ? '' : lp, o.element, o.station].filter(Boolean).join('  ·  '); };   // komis jest częścią numeru
  const pick = async (lp) => { m.close(); onDone(lp); };
  let shownNow = [];
  const render = () => {
    const q = search.value.trim().toLowerCase();
    clear(list);
    const shown = choices.filter((lp) => !q || label(lp).toLowerCase().includes(q));
    shownNow = shown;
    for (const lp of shown.slice(0, 300)) list.append(h('div', { style: { padding: '5px 8px', cursor: 'pointer', borderBottom: '1px solid #eee', fontWeight: lp === current ? 700 : 400 }, onclick: () => pick(lp) }, label(lp)));
    if (!shown.length) list.append(h('div', { class: 'muted', style: { padding: '8px' } }, 'Brak operacji do wyboru (nie ma takich albo powiązanie utworzyłoby cykl).'));
    else if (shown.length > 300) list.append(h('div', { class: 'muted', style: { padding: '6px' } }, `Pokazano 300 z ${shown.length}. Zawęź wyszukiwanie.`));
  };
  search.addEventListener('input', render);
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter' && shownNow.length) { e.preventDefault(); pick(shownNow.find((lp) => lp === search.value.trim()) || shownNow[0]); } });
  render();
  const m = modal(`Poprzednik Z${slot + 1} · operacja ${isSynthetic(id) ? '' : id}`, h('div', {},
    h('p', { class: 'muted' }, 'Na liście są tylko operacje, które można połączyć bez konfliktu (bez cyklu i powtórzeń).'), search, list,
    h('div', { class: 'actions' }, current ? h('button', { class: 'btn', onclick: () => pick('') }, 'Usuń powiązanie') : null, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'))));
  search.focus();
}

/**
 * Podpowiedzi pod komórką Z1–Z4 podczas wpisywania: lista rozwijana tylko z dopuszczalnymi poprzednikami (bez cyklu i powtórzeń – predecessorChoices),
 * filtrowana wpisanym tekstem (numer, opis, stanowisko). ↑ ↓ – wybór, Enter / Tab / klik – wstawienie, Esc – zamknięcie listy.
 * [input] – pole edycji komórki; [onPick](lp) – wybrano pozycję. Zwraca { key(e) → true, gdy klawisz obsłużony; destroy() }.
 */
export function predSuggest(input, opsByLp, id, slot, onPick, { onMore = null, filter = false } = {}) {
  const choices = predecessorChoices(opsByLp, id, slot);
  const label = (lp) => { const o = opsByLp[lp] || {}; return { num: isSynthetic(lp) ? '' : lp, rest: [o.element, o.station].filter(Boolean).join('  ·  ') }; };
  const box = h('div', { style: { position: 'fixed', zIndex: 3000, background: '#fff', color: '#111', border: '1px solid #1a73e8', boxShadow: '0 3px 10px rgba(0,0,0,.25)', maxHeight: '280px', overflow: 'auto', minWidth: '320px', fontSize: '12px' } });
  let shown = [], active = filter && input.value.trim() ? 0 : -1, open = true, typedYet = filter;   // edycja istniejącej wartości – cała lista, dopóki nic nie wpisano
  const place = () => { const r = input.getBoundingClientRect(); box.style.left = Math.max(0, Math.min(r.left, window.innerWidth - 340)) + 'px'; const below = window.innerHeight - r.bottom; if (below < 200 && r.top > below) { box.style.top = ''; box.style.bottom = window.innerHeight - r.top + 'px'; } else { box.style.bottom = ''; box.style.top = r.bottom + 'px'; } };
  const pick = (lp) => { open = false; box.remove(); onPick(lp); };
  function render() {
    if (!open) return;
    const q = typedYet ? input.value.trim().toLowerCase() : '';
    shown = choices.filter((lp) => { if (!q) return true; const l = label(lp); return (l.num + ' ' + l.rest).toLowerCase().includes(q); });
    // dokładny numer i zaczynające się od wpisanego – na górze
    if (q) shown.sort((a, b) => (b.toLowerCase().startsWith(q) - a.toLowerCase().startsWith(q)));
    if (active >= shown.length) active = shown.length - 1;
    clear(box);
    box.append(h('div', { class: 'muted', style: { padding: '3px 8px', fontSize: '11px', background: '#f3f6fb', borderBottom: '1px solid #dde' } }, `Dopuszczalne poprzedniki Z${slot + 1}: ${shown.length}${shown.length > 200 ? ' (pierwsze 200 – wpisz więcej)' : ''} · ↑↓ Enter`));
    shown.slice(0, 200).forEach((lp, i) => { const l = label(lp);
      box.append(h('div', { style: { padding: '3px 8px', cursor: 'pointer', background: i === active ? '#d2e3fc' : '', borderBottom: '1px solid #f0f0f0', whiteSpace: 'nowrap' },
        onmousedown: (e) => { e.preventDefault(); pick(lp); }, onmouseenter: () => { active = i; paintActive(); } }, h('b', {}, l.num), l.rest ? h('span', { class: 'muted' }, '  ' + l.rest) : null)); });
    if (!shown.length) box.append(h('div', { class: 'muted', style: { padding: '6px 8px' } }, choices.length ? 'Nic nie pasuje do wpisanego tekstu.' : 'Brak operacji do wyboru (powiązanie utworzyłoby cykl albo powtórzenie).'));
    if (onMore) box.append(h('div', { style: { padding: '3px 8px', cursor: 'pointer', color: '#1a73e8', borderTop: '1px solid #dde' }, onmousedown: (e) => { e.preventDefault(); open = false; box.remove(); onMore(); } }, 'Więcej… (okno wyboru, Alt+↓)'));
    place();
  }
  const paintActive = () => { [...box.children].slice(1).forEach((el, i) => { if (i < Math.min(200, shown.length)) el.style.background = i === active ? '#d2e3fc' : ''; }); const el = box.children[active + 1]; if (el) el.scrollIntoView({ block: 'nearest' }); };
  input.addEventListener('input', () => { typedYet = true; active = input.value.trim() ? 0 : -1; render(); });
  box.addEventListener('mousedown', (e) => e.preventDefault());   // przewijanie listy nie zamyka edycji
  document.body.append(box); render();
  return {
    key(e) {
      if (!open) return false;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = Math.min(200, shown.length); if (!n) return true; active = e.key === 'ArrowDown' ? (active + 1) % n : (active <= 0 ? n - 1 : active - 1); paintActive(); return true; }
      if ((e.key === 'Enter' || e.key === 'Tab') && active >= 0 && shown[active]) { input.value = shown[active]; return false; }   // wstawia podświetloną pozycję; zapis jak zwykle
      if (e.key === 'Escape') { e.preventDefault(); open = false; box.remove(); return true; }
      return false;
    },
    destroy() { open = false; box.remove(); },
  };
}

/** Rozwijana lista stanowisk z kolorami (jak w harmonogramie). */
export function stationDropdown(stations, initial, onChange) {
  let value = initial || '';
  const chip = (s) => h('span', { style: { display: 'inline-block', minWidth: '52px', textAlign: 'center', padding: '1px 8px', fontStyle: 'italic', fontWeight: 700, background: s ? s.bg : '#fff', color: s ? s.color : '#000', border: '1px solid #bbb' } }, s ? s.name : '—');
  const btn = h('div', { style: { cursor: 'pointer', border: '1px solid #999', padding: '2px 4px', minHeight: '22px', background: '#fff' } });
  const menu = h('div', { style: { display: 'none', position: 'absolute', zIndex: 50, background: '#fff', border: '1px solid #666', boxShadow: '0 2px 8px rgba(0,0,0,.3)', maxHeight: '240px', overflow: 'auto' } });
  const box = h('div', { style: { position: 'relative' } }, btn, menu);
  const paint = () => { clear(btn); btn.append(chip(stations.find((s) => s.name === value))); };
  const close = () => { menu.style.display = 'none'; };
  for (const s of [null, ...stations]) menu.append(h('div', { style: { padding: '3px 6px', cursor: 'pointer' }, onclick: (e) => { e.stopPropagation(); value = s ? s.name : ''; onChange(value); paint(); close(); } }, chip(s)));
  btn.addEventListener('click', (e) => { e.stopPropagation(); menu.style.display = menu.style.display === 'none' ? 'block' : 'none'; });
  document.addEventListener('click', close);
  paint();
  return { el: box, get value() { return value; } };
}

const ADD_COLS = [
  { key: 'lp', title: 'lp. (RR/KKK.N)', w: 124 }, { key: 'client', title: 'Klient', w: 130 }, { key: 'element', title: 'Opis operacji', w: 300 },
  { key: 'station', title: 'Stan.', w: 96 }, { key: 'hours', title: 'Czas [h]', w: 64 }, { key: 'wysylka', title: 'Wysyłka', w: 120 }, { key: 'dostawa', title: 'Dostawa', w: 120 },
];
const ADD_ROWS = 10;

/** Następny wolny numer operacji (liczba po kropce) w komisie [komis] – po największym istniejącym. */
export function nextFreeNumber(opsByLp, komis) {
  let n = 0;
  for (const k of Object.keys(opsByLp)) { const p = parseId(k); if (p && p.komis === komis) n = Math.max(n, Number(p.num)); }
  return n + 1;
}

/**
 * Dodawanie operacji: tabela na dziesięć wierszy. Numer to pełny RR/KKK.N (komis jest jego częścią, np. 25/803.1, suboperacja 25/803.1a). Pole „Komis” u góry
 * wstawia kolejne wolne numery tego komisu w wierszach, w których numeru jeszcze nie wpisano ręcznie. Puste wiersze są pomijane, numery nie mogą się powtarzać.
 */
export function addDialog(opsByLp, stations, onSaved, onTree) {
  const rows = Array.from({ length: ADD_ROWS }, () => ({ lp: '', client: '', element: '', station: '', hours: '', wysylka: '', dostawa: '' }));
  const auto = new Set(rows.map((_, i) => i));          // wiersze, w których numer wstawił program (można go przeliczyć po zmianie komisu)
  const lpInputs = [];
  const markDupes = () => {
    const count = new Map(); for (const r of rows) if (r.lp.trim()) count.set(r.lp.trim(), (count.get(r.lp.trim()) || 0) + 1);
    rows.forEach((r, i) => { const e = r.lp.trim() ? idError(r.lp.trim(), opsByLp) : null; const bad = e || count.get(r.lp.trim()) > 1; lpInputs[i].style.background = bad ? '#ffd6d6' : '#fff'; lpInputs[i].title = bad ? (e || 'Numer powtórzony w tabeli') : ''; });
  };
  const komisInput = h('input', { type: 'text', placeholder: 'np. 25/803', spellcheck: 'false', style: { width: '110px', padding: '4px', marginLeft: '6px' } });
  const fillNumbers = () => {
    const k = komisInput.value.replace(/\s+/g, '');
    if (!KOMIS_RE.test(k)) return;
    let n = nextFreeNumber(opsByLp, k);
    rows.forEach((r, i) => { if (auto.has(i)) { r.lp = makeId(k, String(n++)); lpInputs[i].value = r.lp; } });
    markDupes();
  };
  komisInput.addEventListener('input', fillNumbers);
  const head = h('tr', {}, ...ADD_COLS.map((c) => h('th', { style: { padding: '3px 4px', background: '#eee', border: '1px solid #999', fontSize: '12px', textAlign: 'left' } }, c.title)));
  const body = rows.map((r, i) => h('tr', {}, ...ADD_COLS.map((c) => {
    if (c.key === 'station') { const dd = stationDropdown(stations, '', (v) => { r.station = v; }); return h('td', { style: { border: '1px solid #999', padding: 0, width: c.w + 'px' } }, dd.el); }
    const inp = h('input', { type: 'text', value: r[c.key], spellcheck: 'false', style: { width: c.w + 'px', boxSizing: 'border-box', border: 'none', padding: '3px 4px', fontSize: '12px' }, oninput: () => { r[c.key] = inp.value; if (c.key === 'lp') markDupes(); } });
    if (c.key === 'lp') { lpInputs[i] = inp; inp.placeholder = 'np. 25/803.1'; inp.addEventListener('input', () => auto.delete(i)); }
    return h('td', { style: { border: '1px solid #999', padding: 0 } }, inp);
  })));
  const errBox = h('div', { class: 'err', style: { whiteSpace: 'pre-wrap', marginTop: '6px', fontSize: '12px' } });
  const m = modal('Nowe operacje', h('div', {},
    h('p', { class: 'muted' }, `Wpisz do ${ADD_ROWS} operacji. Puste wiersze są pomijane. Numer ma postać RR/KKK.N – komis, kropka, numer: 25/803.1 (operacja), 25/803.1a (suboperacja/detal), 25/803.1aa (subsuboperacja); rodzic musi istnieć albo być w tej samej tabeli. Poprzedników (też w postaci pełnych numerów), start i koniec ręczny ustawisz potem w tabeli. Daty np. 14.11.2026 14:00.`),
    h('div', { style: { margin: '4px 0 6px' } }, h('b', {}, 'Komis dla wszystkich wierszy:'), komisInput, h('span', { class: 'muted', style: { marginLeft: '8px' } }, 'wstawia kolejne wolne numery w wierszach, w których numeru nie wpisano ręcznie')),
    h('div', { style: { overflow: 'auto', maxHeight: '60vh' } }, h('table', { style: { borderCollapse: 'collapse' } }, h('thead', {}, head), h('tbody', {}, ...body))),
    errBox,
    h('div', { class: 'actions' },
      onTree ? h('button', { class: 'btn', style: { marginRight: 'auto' }, title: 'Nowa operacja z suboperacjami i subsuboperacjami jako drzewo (z notatnikiem, importem i eksportem pliku)', onclick: () => { const k = komisInput.value.replace(/\s+/g, ''), lp = rows[0].lp.trim() || (KOMIS_RE.test(k) ? makeId(k, String(nextFreeNumber(opsByLp, k))) : ''); m.close(); onTree(lp); } }, 'Konfigurator drzewa…') : null,
      h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'), h('button', { class: 'btn primary', onclick: async () => {
      const { ops, errors } = validateNewOps(rows, opsByLp, parseDateTime, parseNumber);
      if (errors.length) { errBox.textContent = errors.join('\n'); return; }
      try { await saveOps(ops); m.close(); toast(`Dodano operacji: ${ops.length}`); if (onSaved) onSaved(); } catch (e) { errBox.textContent = 'Nie zapisano: ' + (e.code === 'permission-denied' ? 'brak uprawnień do edycji' : e.message || e); }
    } }, 'Dodaj'))), { wide: true });
  m.root.style.width = 'min(1060px, 96vw)'; m.root.style.maxWidth = '96vw';
  markDupes();
}
