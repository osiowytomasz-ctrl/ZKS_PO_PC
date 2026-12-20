// Ustawienia (GOD) → „Uprawnienia – tabela”: dla każdego modułu przycisk, a w nim tabela elementów (moduły, podmoduły, przyciski, opcje)
// × poziomy GOD / MASTER / CLERIK / TOURIST / PEASANT × ZAPIS / ODCZYT / UKRYTY. Zasady i zapis: logic/accessOverlay.js, accessMatrixStore.js.
import { h, toast, modal, confirmBox, api } from '../ui.js';
import { SECTIONS, MATRIX_LEVELS, LEVEL_LABELS, STATE_LABELS, ELEMENTS, rowOf, defaultState, ownState, stateOf, effectiveState, effectiveTable, depthOf, diffFromDefaults, BOARD_PRESET, BOARD_LEVELS, baseOn } from '../logic/accessMatrix.js';
import { createCellGrid } from './cellGrid.js';
import { getOverrides, personalState } from '../logic/accessOverlay.js';
import { saveAccessMatrix, saveProfile, getProfiles, onProfilesChange, staffList } from '../accessMatrixStore.js';
import { onStaffList, swChoice } from '../logic/swietaAccess.js';
import { MODULE_LEVELS, HARM_LABELS } from '../logic/moduleLevels.js';

/** Zmieniony względem domyślnych elementów sekcji (liczba, dla przycisku). */
const changedCount = (sec) => sec.elements.filter((e) => getOverrides()[e.id]).length;

const COLORS = { write: '#c8e6c9', read: '#fff59d', hidden: '#ffcdd2', inherit: '#bbdefb' };
const SHORT = { z: 'write', w: 'write', o: 'read', r: 'read', u: 'hidden', h: 'hidden', d: 'inherit', i: 'inherit' };
/** Tekst z komórki / schowka → stan; pusty tekst = domyślny z kodu; zły – null. */
function parseState(txt, id, lv) {
  const t = String(txt ?? '').trim().toLowerCase();
  if (!t) return defaultState(id, lv);
  if (t === '↑') return 'inherit';
  return SHORT[t[0]] || null;
}

/** Tabela jednej sekcji (modułu): siatka „jak w Excelu” – strzałki, Shift+strzałki, Z/O/U/D, Delete, Ctrl+C / Ctrl+V (także z i do Excela), Ctrl+Z. */
function sectionTable(sec, ctx) {
  const rows = Object.fromEntries(sec.elements.map((e) => [e.id, rowOf(e.id)]));   // robocza kopia: własne stany
  const body = h('div', { class: 'table-wrap', style: { maxHeight: '62vh', overflow: 'auto' } });
  const info = h('span', { class: 'muted' });
  const own = (id, lv) => rows[id][lv];
  const eff = (id, lv) => effectiveState(id, lv, (x, l) => (rows[x] ? rows[x][l] : stateOf(x, l)));
  const paintInfo = () => {
    const n = Object.keys(diffFromDefaults(rows)).length;
    info.textContent = n ? `Elementów różniących się od domyślnych: ${n}` : 'Wszystko jak domyślnie (dotychczasowe zasady).';
  };
  const labelOf = (row) => '\u00A0\u00A0'.repeat(depthOf(row.id) * 2) + (depthOf(row.id) ? '↳ ' : '') + row.label;
  const cols = [{ key: 'label', title: 'Element', left: true }, ...MATRIX_LEVELS.map((lv) => ({ key: lv, title: LEVEL_LABELS[lv] }))];
  const grid = createCellGrid({
    body,
    text: (row, col) => {
      if (col.key === 'label') return labelOf(row);
      const o = own(row.id, col.key), e = eff(row.id, col.key);
      return STATE_LABELS[o] + (o === 'inherit' || o !== e ? ` → ${STATE_LABELS[e]}` : '');
    },
    editable: (row, col) => col.key !== 'label',
    cellStyle: (row, col) => {
      if (col.key === 'label') return { background: '', fontWeight: depthOf(row.id) ? '' : '700' };
      const o = own(row.id, col.key), e = eff(row.id, col.key);
      return { background: COLORS[o === 'inherit' ? e : o], fontWeight: o !== defaultState(row.id, col.key) ? '700' : '', color: '#000' };
    },
    quick: (row, col, ch) => { const st = SHORT[String(ch).toLowerCase()]; return st ? STATE_LABELS[st] : null; },
    commit: async (changes) => { const res = changes.map((c) => {
      const st = parseState(c.text, c.row.id, c.col.key);
      if (!st) return { ok: false, error: 'Wpisz Z (ZAPIS), O (ODCZYT), U (UKRYTY) albo D (DZIEDZICZ)' };
      if (st === 'inherit' && !c.row.parent) return { ok: false, error: `„${c.row.label}” nie ma elementu nadrzędnego – nie może dziedziczyć` };
      rows[c.row.id][c.col.key] = st;
      return { ok: true, text: STATE_LABELS[st] };
    }); paintInfo(); return res; },
    readOnlyNote: 'Kolumna z nazwą elementu jest tylko do odczytu',
  });
  const origRender = () => grid.render(cols, sec.elements, h('tr', {}, ...cols.map((c) => h('th', { class: c.left ? 'left' : '' }, c.title))));
  const redraw = () => { origRender(); paintInfo(); };
  redraw();
  setTimeout(() => body.focus(), 50);

  const reset = () => { for (const e of sec.elements) for (const lv of MATRIX_LEVELS) rows[e.id][lv] = defaultState(e.id, lv); grid.clearHistory(); redraw(); };
  const save = async (m) => {
    const next = { ...getOverrides() };
    for (const e of sec.elements) delete next[e.id];
    Object.assign(next, diffFromDefaults(rows));
    // obowiązujące stany wszystkich elementów (dla telefonu): wiersze tej sekcji z roboczej kopii, reszta z zapisanych nadpisań albo domyślnych
    const all = {};
    for (const id of Object.keys(ELEMENTS)) all[id] = next[id] || Object.fromEntries(MATRIX_LEVELS.map((lv) => [lv, defaultState(id, lv)]));
    try {
      await saveAccessMatrix(next, ctx.user && (ctx.user.name || ctx.user.email), effectiveTable(all));
      toast(`Zapisano poziomy dostępu: ${sec.title}. Zmiana działa od razu (na pozostałych komputerach i telefonach – po chwili).`);
      grid.destroy(); m.close();
    } catch (e) { toast('Nie zapisano: ' + (e.code || '') + ' ' + (e.message || e), true); }
  };
  const snap0 = JSON.stringify(rows);
  return { body, info, reset, save, destroy: () => grid.destroy(), dirty: () => JSON.stringify(rows) !== snap0 };
}

function openSection(sec, ctx) {
  const t = sectionTable(sec, ctx);
  const box = h('div', {},
    h('p', { class: 'muted', style: { maxWidth: '980px' } },
      'Poruszaj się strzałkami jak w arkuszu; zaznaczaj Shift+strzałki albo myszą. Wpisz Z – ZAPIS, O – ODCZYT, U – UKRYTY, D – DZIEDZICZ (prawo jak w elemencie nadrzędnym, np. moduł → podmoduł); Delete – wartość domyślna; Ctrl+C / Ctrl+V – kopiowanie komórek (także z i do Excela, jedna wartość wypełni całe zaznaczenie); Ctrl+Z / Ctrl+Y – cofnij / ponów. ',
      'Zmiana trafia do bazy dopiero po „Zapisz”. Wiersz podrzędny (z wcięciem) jest ograniczony prawem wiersza nadrzędnego: ukryty moduł chowa wszystko w środku, moduł „tylko odczyt” nie pozwala niczego zmieniać. Pogrubione = różni się od dotychczasowych zasad. ',
      'Tabela steruje przyciskami i widokami programu na komputerze i w telefonie. Twarde blokady serwera (reguły bazy) zostają – nadanie praw zapisu ponad nie nie pozwoli zapisać danych w bazie.'),
    h('div', { class: 'row', style: { gap: '10px', fontSize: '12px', marginBottom: '4px' } },
      ...Object.entries(COLORS).map(([st, c]) => h('span', { style: { background: c, color: '#000', padding: '1px 8px', border: '1px solid #888' } }, STATE_LABELS[st]))),
    t.body, t.info);
  const m = modal('', box, { wide: true, sticky: true });
  m.root.style.maxWidth = '96vw'; m.root.style.width = 'min(1250px, 96vw)';
  const close = async () => { if (t.dirty() && !(await confirmBox('Niezapisane zmiany', 'Są niezapisane zmiany w tabeli – zamknięcie je odrzuci.', 'Zamknij bez zapisu'))) return; t.destroy(); m.close(); };
  m.root.append(h('div', { class: 'actions' },
    h('button', { class: 'btn', onclick: async () => { if (await confirmBox('Przywrócić domyślne?', `Wszystkie elementy modułu ${sec.title} wrócą do dotychczasowych zasad (po zapisie).`, 'Przywróć')) t.reset(); } }, 'Przywróć domyślne'),
    h('span', { class: 'grow' }),
    h('button', { class: 'btn', onclick: close }, 'Zamknij'),
    h('button', { class: 'btn go', onclick: () => t.save(m) }, 'Zapisz')));
}

// ---------- Profile osobiste (np. Dyrektor spoza listy pracowników) ----------
// Profil zawęża prawa wynikające z poziomów modułów: moduł bez wpisu jest UKRYTY, element podrzędny bez wpisu – jak nadrzędny.
// Dostęp do danych w bazie nadal wynika z poziomów (reguły serwera), dlatego wzór „Podgląd dla kierownictwa” umie też ustawić poziomy.

const P_LABELS = { '': 'DZIEDZICZ', write: 'ZAPIS', read: 'ODCZYT', hidden: 'UKRYTY' };
const by = (ctx) => ctx.user && (ctx.user.name || ctx.user.email);

function openProfile(ctx, user, onDone) {
  const email = user.email;
  const saved = getProfiles()[email];
  let prof = { ...((saved && saved.m) || (saved ? {} : BOARD_PRESET)) };   // nowa osoba – od razu wzór „Podgląd dla kierownictwa”
  const name = h('input', { value: (saved && saved.name) || user.name || '', placeholder: 'Nazwa, np. Dyrektor', title: 'Nazwa profilu (widoczna na przycisku w Ustawieniach)', style: { width: '240px' } });
  const mail = h('input', { type: 'email', value: email, placeholder: 'e-mail logowania', title: 'E-mail, którym ta osoba loguje się do programu (jak w zakładce Uzytkownicy). Zmiana przenosi profil na inny e-mail.', style: { width: '280px' } });
  const list = h('div', { style: { maxHeight: '52vh', overflow: 'auto', border: '1px solid #ccc' } });
  const lvBox = h('div', { class: 'muted', style: { fontSize: '12px', margin: '6px 0' } });
  const paintLevels = () => {
    const lv = user.levels || {};
    lvBox.textContent = 'Poziomy modułów tej osoby: ' + MODULE_LEVELS.map(([k, l]) => `${l}: ${HARM_LABELS[(lv[k] || {}).effective || 'none'] || '---'}`).join(' · ');
  };
  // ostrzeżenia: element dozwolony w profilu, ale poziom osoby w module na niego nie pozwala (profil nie daje więcej niż poziom)
  const warnBox = h('div', { class: 'err', style: { fontSize: '12px', margin: '4px 0', whiteSpace: 'pre-wrap' } });
  const LEVEL_KEY = { chat: 'tablica', wyszukiwarka: 'mistrz', ustawienia: null };
  // Harmonogram na stronie (iPhone / przeglądarka) jest dostępny od TOURIST – element nadrzędny liczony jak w stronie, drobne elementy jak ich nadrzędny
  // z uwzględnieniem tabeli „Poziomy dostępu” (stateOf – nadpisania GOD), nie tylko domyślnych zasad
  const okAt = (id, lv) => {
    if (id === 'harmonogram.harmonogram') return ['tourist', 'clerik', 'master', 'god'].includes(lv);
    if (id.startsWith('harmonogram.')) return ELEMENTS[id].inh ? okAt(ELEMENTS[id].parent, lv) : okAt('harmonogram.harmonogram', lv) && baseOn(id, lv);
    if (lv === 'none' || !MATRIX_LEVELS.includes(lv)) return false;
    const st = stateOf(id, lv);
    return ELEMENTS[id].kind === 'edit' ? st === 'write' : st !== 'hidden';
  };
  const paintWarn = () => {
    const out = [];
    for (const sec of SECTIONS) {
      const key = sec.key in LEVEL_KEY ? LEVEL_KEY[sec.key] : sec.key;
      if (!key) continue;
      const lv = ((user.levels || {})[key] || {}).effective || 'none';
      const failing = new Set(sec.elements.filter((e) => (e.kind === 'edit' ? personalState(e.id, prof) === 'write' : personalState(e.id, prof) !== 'hidden') && !(lv !== 'none' && okAt(e.id, lv))).map((e) => e.id));
      for (const e of sec.elements) if (failing.has(e.id) && !failing.has(e.parent)) out.push(`• ${sec.title}: „${e.label}” – poziom tej osoby w module (${HARM_LABELS[lv] || '---'}) albo tabela „Poziomy dostępu” na to nie pozwala`);
    }
    warnBox.textContent = out.length ? 'Profil pozwala, ale poziom modułu blokuje (osoba tego NIE zobaczy):\n' + out.slice(0, 15).join('\n') + (out.length > 15 ? `\n… i ${out.length - 15} więcej` : '') + '\nPodnieś poziom w „Uprawnienia użytkowników” albo przyciskiem „Ustaw poziomy modułów pod wzór”.' : '';
  };
  const paint = () => {
    paintWarn();
    list.replaceChildren(...SECTIONS.map((sec) => h('div', {},
      h('div', { style: { background: '#eee', fontWeight: 700, padding: '3px 6px' } }, sec.title),
      ...sec.elements.map((e) => {
        const sel = h('select', { onchange: () => { if (sel.value) prof[e.id] = sel.value; else delete prof[e.id]; paint(); } },
          ...Object.entries(P_LABELS).map(([v, l]) => h('option', { value: v, selected: (prof[e.id] || '') === v }, v === '' && !e.parent ? 'BRAK (ukryty)' : l)));
        const eff = personalState(e.id, prof);
        return h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', padding: '1px 6px', borderBottom: '1px solid #f0f0f0' } },
          h('span', { style: { flex: 1, paddingLeft: depthOf(e.id) * 16 + 'px', fontWeight: e.parent ? '' : '700' } }, (e.parent ? '↳ ' : '') + e.label),
          sel, h('span', { style: { width: '74px', textAlign: 'center', fontSize: '12px', background: COLORS[eff], color: '#000' } }, STATE_LABELS[eff]));
      }))));
  };
  const setLevels = async () => {
    if (!(await confirmBox('Ustawić poziomy modułów?', `${user.name || email}: Harmonogram – TOURIST, Mistrz – CLERIK (odczyt Raportów), Tablica – CLERIK (zdarzenia), pozostałe moduły – „---”.\nProfil i tak ogranicza widoki do tego, co w nim zaznaczono (bez możliwości zmian).`, 'Ustaw'))) return;
    let ok = 0;
    for (const [k, l] of MODULE_LEVELS) {
      const lv = BOARD_LEVELS[k] || 'none';
      try { await api('api_setUserLevel', [email, k, lv]); ok++; user.levels = user.levels || {}; user.levels[k] = { set: lv, effective: lv }; }
      catch (e) { toast(`${l}: ${e.message || e}`, true); }
    }
    paintLevels(); paintWarn();
    toast(`Ustawiono poziomy: ${ok} z ${MODULE_LEVELS.length}. Osoba zobaczy je po ponownym zalogowaniu / odświeżeniu.`);
  };
  // świąteczny wygaszacz ekranu i wojna (tryb walki): domyślnie mają je pracownicy z listy Grafiku, pozostałym – według wyboru GOD tutaj
  const sw = { ...((saved && saved.sw) || {}) };
  const onList = onStaffList(staffList(), (saved && saved.name) || user.name || name.value);
  const swSel = (key) => h('select', { onchange: (e) => { const v = e.target.value; if (v === '') delete sw[key]; else sw[key] = v === '1'; } },
    h('option', { value: '', selected: swChoice({ sw }, key) == null }, `Domyślnie – ${onList ? 'TAK (na liście pracowników)' : 'NIE (spoza listy pracowników)'}`),
    h('option', { value: '1', selected: swChoice({ sw }, key) === true }, 'TAK'),
    h('option', { value: '0', selected: swChoice({ sw }, key) === false }, 'NIE'));
  const swBox = h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', flexWrap: 'wrap', margin: '6px 0', padding: '4px 6px', background: '#f3f8ff', border: '1px solid #d6e4f5' } },
    h('b', {}, '🎄 Święta:'), h('span', { class: 'muted' }, 'Wygaszacz ekranu'), swSel('saver'), h('span', { class: 'muted' }, 'Wojna (tryb walki)'), swSel('war'),
    h('span', { class: 'muted', style: { fontSize: '12px' } }, staffList() ? '' : '(lista pracowników jeszcze nie zapisana w bazie – do tego czasu wszyscy mają dostęp)'));
  const box = h('div', {},
    h('p', { class: 'muted', style: { maxWidth: '900px' } },
      'Profil osobisty dodatkowo OGRANICZA to, co osoba widzi w programie i na stronie (iPhone / przeglądarka): moduł bez wpisu jest ukryty, element podrzędny „DZIEDZICZ” ma prawo modułu. ',
      'Profil nie daje więcej niż poziomy modułów – do odczytu danych z bazy potrzebne są poziomy (przycisk „Ustaw poziomy modułów pod wzór”).'),
    h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', flexWrap: 'wrap' } }, h('span', { class: 'muted' }, 'Nazwa:'), name, h('span', { class: 'muted' }, 'E-mail:'), mail),
    swBox, lvBox, warnBox, list);
  paintLevels(); paint();
  const m = modal('Profil osobisty', box, { wide: true, sticky: true });
  m.root.style.width = 'min(980px, 96vw)';
  m.root.append(h('div', { class: 'actions' },
    h('button', { class: 'btn', title: 'Harmonogram z MPP, Tablica – tylko zdarzenia z ostatnich 7 dni, Raporty – odczyt', onclick: () => { prof = { ...BOARD_PRESET }; paint(); } }, 'Wzór: podgląd dla kierownictwa'),
    h('button', { class: 'btn', onclick: setLevels }, 'Ustaw poziomy modułów pod wzór'),
    saved ? h('button', { class: 'btn danger', onclick: async () => {
      if (!(await confirmBox('Usunąć profil?', `${email} wróci do praw wynikających tylko z poziomów modułów.`, 'Usuń'))) return;
      try { await saveProfile(email, null, by(ctx)); toast('Usunięto profil'); m.close(); onDone(); } catch (e) { toast('Nie usunięto: ' + (e.message || e), true); }
    } }, 'Usuń profil') : null,
    h('span', { class: 'grow' }),
    h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'),
    h('button', { class: 'btn go', onclick: async () => {
      const to = mail.value.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) { toast('Wpisz poprawny e-mail', true); return; }
      if (to !== email) {
        if (getProfiles()[to] && !(await confirmBox('Zastąpić profil?', `${to} ma już profil („${getProfiles()[to].name || to}”). Zastąpić go tym profilem?`, 'Zastąp'))) return;
        let known = true;
        try { known = (await api('api_listUserLevels', [])).some((u) => u.email === to); } catch { /* bez listy – bez sprawdzenia */ }
        if (!known && !(await confirmBox('Nieznany e-mail', `${to} nie ma w zakładce Uzytkownicy. Profil zadziała dopiero, gdy ta osoba będzie tam dodana. Zapisać mimo to?`, 'Zapisz'))) return;
      }
      try { await saveProfile(to, { name: name.value.trim(), m: prof, sw }, by(ctx), email); toast(`Zapisano profil: ${name.value.trim() || to}${to !== email ? ` (przeniesiony z ${email} na ${to})` : ''}. Działa od razu (po odświeżeniu u tej osoby).`); m.close(); onDone(); }
      catch (e) { toast('Nie zapisano: ' + (e.code || '') + ' ' + (e.message || e), true); }
    } }, 'Zapisz')));
}

/** Wybór osoby z zakładki Uzytkownicy (także spoza listy pracowników). */
async function pickUser(ctx, onDone) {
  let users = [];
  try { users = (await api('api_listUserLevels', [])).sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'pl')); }
  catch (e) { toast('Nie wczytano użytkowników: ' + (e.message || e), true); return; }
  const q = h('input', { placeholder: 'Szukaj (imię, e-mail)…', style: { width: '100%' } });
  const list = h('div', { style: { maxHeight: '50vh', overflow: 'auto' } });
  const m = modal('Profil osobisty – wybierz osobę', h('div', {}, h('p', { class: 'muted' }, 'Lista wszystkich użytkowników z zakładki Uzytkownicy – także osób spoza listy pracowników (np. Dyrektor).'), q, list));
  const paint = () => {
    const t = q.value.trim().toLowerCase();
    list.replaceChildren(...users.filter((u) => !t || (u.name + ' ' + u.email).toLowerCase().includes(t)).map((u) =>
      h('div', { class: 'row', style: { padding: '3px 4px', borderBottom: '1px solid #eee', cursor: 'pointer', gap: '8px' }, onclick: () => { m.close(); openProfile(ctx, u, onDone); } },
        h('b', {}, u.name || '—'), h('span', { class: 'muted' }, u.email), u.active ? null : h('span', { class: 'muted' }, '(nieaktywny)'), getProfiles()[u.email] ? h('span', {}, '★ ma profil') : null)));
  };
  q.addEventListener('input', paint); paint(); setTimeout(() => q.focus(), 50);
}

export function profilesBlock(ctx) {
  const box = h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } });
  const paint = () => box.replaceChildren(
    ...Object.entries(getProfiles()).sort((a, b) => (a[1].name || a[0]).localeCompare(b[1].name || b[0], 'pl')).map(([email, p]) =>
      h('button', { class: 'btn', title: email, onclick: async () => {
        let u = { email, name: p.name };
        try { u = (await api('api_listUserLevels', [])).find((x) => x.email === email) || u; } catch { /* bez poziomów */ }
        openProfile(ctx, u, paint);
      } }, '👤 ' + (p.name ? `${p.name} (${email})` : email))),
    h('button', { class: 'btn', onclick: () => pickUser(ctx, paint) }, '＋ Profil osobisty'));
  paint();
  const off = onProfilesChange(() => { if (!box.isConnected) { off(); return; } paint(); });
  return h('div', { style: { marginTop: '10px' } }, h('h4', { style: { margin: '6px 0' } }, 'Profile osobiste'),
    h('p', { class: 'muted' }, 'Dla pojedynczych osób – np. Dyrektor spoza listy pracowników, który przez stronę ogląda Harmonogram (z MPP), zdarzenia z ostatnich 7 dni na Tablicy i Raporty (tylko odczyt). Profil ogranicza widoki ponad poziomy modułów.'),
    box);
}

/** Blok w Ustawieniach (tylko GOD): przycisk dla każdego modułu. */
export function accessMatrixPanel(ctx) {
  const btns = h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } });
  const paint = () => btns.replaceChildren(...SECTIONS.map((s) => {
    const n = changedCount(s);
    return h('button', { class: 'btn', title: `Tabela uprawnień modułu ${s.title}`, style: n ? { outline: '2px solid #f9a825' } : {}, onclick: () => openSection(s, ctx) }, s.title + (n ? ` (${n})` : ''));
  }));
  paint();
  return h('div', { style: { marginTop: '14px' } }, h('h3', {}, 'Poziomy dostępu'),
    h('p', { class: 'muted' }, 'Dla każdego modułu tabela praw jego elementów (moduły, podmoduły, przyciski, opcje) na poziomach GOD / MASTER / CLERIK / TOURIST / PEASANT: ZAPIS, ODCZYT albo UKRYTY. Poziomy użytkowników ustawia się wyżej („Uprawnienia użytkowników”). W nawiasie – liczba elementów zmienionych względem dotychczasowych zasad. Tylko GOD.'),
    btns);
}
