// Ustawienia → Dostęp (tylko GOD): poziomy dostępu każdego użytkownika osobno dla każdego modułu.
// Dane: API api_listUserLevels (lista z poziomami wpisanymi i faktycznymi) i api_setUserLevel (zmiana jednego poziomu); zapis w kolumnach zakładki Uzytkownicy.
import { h, clear, api, toast, modal, confirmBox } from '../ui.js';
import { MODULE_LEVELS, ALL_LEVELS, HARM_LABELS } from '../logic/moduleLevels.js';
import { openUsersMigration } from './usersMigration.js';
import { createCellGrid } from './cellGrid.js';

const CHOICES = [...ALL_LEVELS].reverse();   // GOD … ---

const LV_SHORT = { g: 'god', m: 'master', c: 'clerik', t: 'tourist', p: 'peasant', '-': 'none', '0': 'none' };
/** Tekst z komórki / schowka → poziom (GOD, MASTER, … albo „---”); zły – null. */
function parseLevel(txt) {
  const t = String(txt ?? '').trim().toLowerCase();
  if (!t) return null;
  if (/^-+$/.test(t)) return 'none';
  const full = ALL_LEVELS.find((l) => l === t || HARM_LABELS[l].toLowerCase() === t);
  return full || LV_SHORT[t[0]] || null;
}

export function accessPanel(ctx) {
  let users = [], q = '';
  /** Zmiany czekające na „Zapisz”: klucz `email|moduł` → poziom. Nic nie idzie do bazy, dopóki nie klikniesz Zapisz (mniej odczytów i zapisów). */
  const pending = new Map();
  const body = h('div', { class: 'table-wrap', style: { maxHeight: '60vh', overflow: 'auto' } });
  const search = h('input', { type: 'search', placeholder: 'Szukaj użytkownika…', style: { width: '240px', padding: '4px 8px' }, oninput: () => { q = search.value.trim().toLowerCase(); draw(); } });
  const info = h('span', { class: 'muted' });
  const saveBtn = h('button', { class: 'btn go', disabled: true, onclick: () => save() }, 'Zapisz');
  const discardBtn = h('button', { class: 'btn', disabled: true, onclick: () => { pending.clear(); draw(); paintSave(); } }, 'Odrzuć zmiany');
  const keyOf = (u, k) => `${u.email}|${k}`;
  /** Poziom dotychczasowy: wpisany w arkuszu, a gdy pusty – wynikający ze starych ustawień. */
  const baseOf = (u, k) => { const lv = u.levels[k] || { set: '', effective: 'none' }; return lv.set || lv.effective || 'none'; };
  const levelOf = (u, k) => pending.get(keyOf(u, k)) ?? baseOf(u, k);
  const paintSave = () => {
    const n = pending.size;
    saveBtn.textContent = n ? `Zapisz (${n})` : 'Zapisz';
    saveBtn.disabled = !n; discardBtn.disabled = !n;
    info.textContent = n ? `Niezapisane zmiany: ${n}` : `Użytkowników: ${users.length}`;
  };

  async function save() {
    if (!pending.size) return;
    saveBtn.disabled = true; discardBtn.disabled = true;
    const todo = [...pending.entries()];
    let ok = 0; const failed = [];
    for (const [k, level] of todo) {
      const [email, key] = k.split('|');
      info.textContent = `Zapisywanie… ${ok + failed.length + 1} z ${todo.length}`;
      try { await api('api_setUserLevel', [email, key, level]); pending.delete(k); ok++; }
      catch (e) { failed.push(`${email} → ${(MODULE_LEVELS.find(([m]) => m === key) || [])[1] || key}: ${e.message || e}`); }
    }
    await load(true);   // jedno wczytanie po wszystkich zmianach (poziomy domyślne innych modułów mogły się zmienić)
    if (failed.length) toast(`Zapisano ${ok}, nie zapisano ${failed.length}: ${failed[0]}`, true);
    else toast(`Zapisano zmiany poziomów: ${ok}`);
    paintSave();
  }

  // siatka „jak w arkuszu”: strzałki, Shift+strzałki, G/M/C/T/P/- ustawia poziom, Delete cofa zmianę, Ctrl+C / Ctrl+V (także z i do Excela), Ctrl+Z
  const COLORS = { god: '#ffcc80', master: '#ffe082', clerik: '#c5e1a5', tourist: '#b3e5fc', peasant: '#e1bee7', none: '#eeeeee' };
  let grid = null, shown = [];
  const cols = [{ key: 'user', title: 'Użytkownik', left: true }, ...MODULE_LEVELS.map(([key, title]) => ({ key, title }))];
  function ensureGrid() {
    if (grid) return;
    grid = createCellGrid({
      body,
      text: (u, col) => (col.key === 'user' ? (u.name || u.email) + (u.active ? '' : ' (nieaktywny)') : HARM_LABELS[levelOf(u, col.key)] || levelOf(u, col.key)),
      editable: (u, col) => col.key !== 'user',
      cellStyle: (u, col) => col.key === 'user' ? { background: '', color: u.active ? '' : '#888' } : { background: pending.has(keyOf(u, col.key)) ? '#ffe082' : COLORS[levelOf(u, col.key)] || '', color: '#000', fontWeight: pending.has(keyOf(u, col.key)) ? '700' : '' },
      quick: (u, col, ch) => { const lv = LV_SHORT[String(ch).toLowerCase()]; return lv ? HARM_LABELS[lv] : null; },
      commit: async (changes) => {
        const res = changes.map((c) => {
          const lv = c.text === '' ? baseOf(c.row, c.col.key) : parseLevel(c.text);   // Delete / pusty = cofnięcie zmiany
          if (!lv) return { ok: false, error: 'Wpisz G (GOD), M (MASTER), C (CLERIK), T (TOURIST), P (PEASANT) albo - (brak dostępu)' };
          const k = keyOf(c.row, c.col.key);
          if (lv === baseOf(c.row, c.col.key)) pending.delete(k); else pending.set(k, lv);
          return { ok: true, text: HARM_LABELS[lv] };
        });
        paintSave();
        return res;
      },
      readOnlyNote: 'Kolumna z nazwiskiem jest tylko do odczytu',
    });
  }
  function draw() {
    ensureGrid();
    shown = users.filter((u) => !q || (u.email + ' ' + u.name).toLowerCase().includes(q));
    if (!shown.length) { clear(body); body.append(h('p', { class: 'muted', style: { padding: '8px' } }, users.length ? 'Brak pasujących użytkowników.' : 'Brak danych.')); return; }
    grid.render(cols, shown, h('tr', {}, ...cols.map((c) => h('th', { class: c.left ? 'left' : '' }, c.title))));
  }

  async function load(quiet = false) {
    if (!quiet) { info.textContent = 'Wczytywanie…'; }
    try { users = (await api('api_listUserLevels', [])).sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'pl')); draw(); paintSave(); setTimeout(() => body.focus(), 50); }
    catch (e) { info.textContent = ''; clear(body).append(h('p', { class: 'err', style: { padding: '8px' } }, /UNKNOWN_FN|Nieznana funkcja/i.test(e.message || '') ? 'Serwer nie ma jeszcze poziomów modułów – wklej nowe Api.gs i Firebase.gs i wdróż nową wersję.' : (e.message || String(e)))); }
  }

  const node = h('div', { style: { marginTop: '14px' } }, h('h3', {}, 'Uprawnienia użytkowników'),
    h('p', { class: 'muted' }, 'Każdy moduł ma własny poziom. GOD – zapis i odczyt oraz opcje zaawansowane (importy, kolory harmonogramu i stanowisk, ustawienia); MASTER – zapis i odczyt bez opcji zaawansowanych; CLERIK i TOURIST – jak dotychczas; PEASANT – nowy poziom; „---” – brak dostępu. Tabela działa jak arkusz: strzałki i Shift+strzałki, litera ustawia poziom (G – GOD, M – MASTER, C – CLERIK, T – TOURIST, P – PEASANT, „-” – brak dostępu), Delete cofa zmianę, Ctrl+C / Ctrl+V kopiuje komórki (także z i do Excela; jedna wartość wypełni całe zaznaczenie), Ctrl+Z cofa. Zmiany (żółte) trafiają do bazy dopiero po „Zapisz” i działają od następnego wejścia użytkownika do programu (token odnawia się co godzinę).'),
    h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', marginBottom: '6px' } }, search, h('button', { class: 'btn small', onclick: async () => { if (pending.size && !(await confirmBox('Niezapisane zmiany', 'Odświeżenie listy odrzuci niezapisane zmiany. Kontynuować?', 'Odśwież'))) return; pending.clear(); if (grid) grid.clearHistory(); load(); } }, 'Odśwież'), h('button', { class: 'btn small', title: 'Karta Uzytkownicy → baza Firebase: tryb, import, porównanie, eksport (tylko GOD)', onclick: () => openUsersMigration() }, '⇄ Migracja użytkowników'), info), body);
  load();
  node.dirty = () => pending.size > 0;
  node.saveBtn = saveBtn; node.discardBtn = discardBtn;
  node.destroy = () => { if (grid) grid.destroy(); };
  return node;
}

/** Przycisk w Ustawieniach (GOD) otwierający tabelę poziomów w dużym oknie. */
export function accessButton(ctx) {
  return h('div', { style: { marginTop: '14px' } }, h('h3', {}, 'Uprawnienia użytkowników'),
    h('p', { class: 'muted' }, 'Poziomy dostępu każdego użytkownika osobno dla każdego modułu (Skaner, Grafik, Plan, Harmonogram, Mistrz, Kompetencje, Narzędziownia, Zakupy, Tablica). Tylko GOD.'),
    h('button', { class: 'btn', onclick: () => {
      const panel = accessPanel(ctx);
      const m = modal('', panel, { wide: true, sticky: true });
      m.root.style.maxWidth = '96vw'; m.root.style.width = '96vw';
      m.root.append(h('div', { class: 'actions' }, panel.discardBtn, panel.saveBtn,
        h('button', { class: 'btn', onclick: async () => { if (panel.dirty() && !(await confirmBox('Niezapisane zmiany', 'Są niezapisane zmiany poziomów – zamknięcie je odrzuci.', 'Zamknij bez zapisu'))) return; panel.destroy(); m.close(); } }, 'Zamknij')));
    } }, 'Uprawnienia użytkowników…'));
}
