import { h, clear, api, apiCached, toast, modal } from '../ui.js';
import { myTasksView } from './myTasks.js';
import { BOARD_SECTIONS, boardLayout, moveSection } from '../logic/myTasks.js';
import { fine } from '../logic/accessOverlay.js';
import { createWorkflow } from './workflow.js';
import { createInfoBoard } from './infoBoard.js';
import { filterParts, levelsPresent, LEVELS, levelOf } from '../logic/home.js';
import { parseSheetColor, contrastColor } from '../logic/common.js';
import { viewMemory } from '../logic/viewMemory.js';
import { getMode } from '../migrationStore.js';
import { tablicaAccess } from '../logic/tablicaAccess.js';
import { moduleLevelOf } from '../logic/moduleLevels.js';

export function mountHome(el, ctx) {
  const state = { parts: null, loading: false, error: null, code: '', level: '', tab: 'braki' };
  const mem = viewMemory('home.braki', state, ['code', 'level']);   // szukanie kodu i poziom braków zapamiętane na tym komputerze
  mem.load();

  // Przyciski modułów oraz Braki / Workflow są w górnym pasku (app.js); ekran główny pokazuje wybraną zakładkę na całą szerokość.
  const draw = () => {};

  const listBox = h('div', {});
  const buyNum = (x) => Number(String(x ?? '').replace(',', '.')) || 0;
  // braki z karty ND_CACHE (arkusz) nie mają minimum – dociągane z katalogu w bazie (PSWT), gdy jest dostępny
  async function addMinimum(parts) {
    if (!parts || !parts.length || parts.every((p) => p.minimum != null)) return;
    try {
      const { loadCatalogDb } = await import('../pswtStore.js');
      const by = new Map(); for (const r of await loadCatalogDb()) { const k = String(r.code || '').trim().toLowerCase(); if (k && !by.has(k)) by.set(k, r); }
      for (const p of parts) { const r = by.get(String(p.partCode || '').trim().toLowerCase()); if (r && p.minimum == null) { p.minimum = r.minimum; p.buy = r.zam !== undefined ? String(r.zamQty || 0) : r.kup; p.buyText = r.zam ?? ''; p.retired = !!r.wyc; } }
      if (state.parts === parts) renderList();
    } catch { /* bez bazy PSWT – kolumny Min / Kup puste */ }
  }
  const renderList = () => {
    mem.save();
    clear(listBox);
    if (state.loading) { listBox.append(h('div', { class: 'muted' }, 'Wczytywanie braków części…')); return; }
    if (state.error) { listBox.append(h('div', { class: 'err' }, state.error, ' ', h('button', { class: 'btn small', onclick: refresh }, 'Ponów'))); return; }
    if (!state.parts) return;
    const shown = filterParts(state.parts, { code: state.code, level: state.level || null });
    if (!shown.length) { listBox.append(h('div', { class: 'muted' }, state.parts.length ? 'Brak części pasujących do filtrów.' : 'Brak braków części.')); return; }
    const tbody = h('tbody', {});
    for (const p of shown) {
      const bg = parseSheetColor(p.color, '#ffffff');
      tbody.append(h('tr', { style: p.retired ? { textDecoration: 'line-through', color: '#888' } : {}, title: p.retired ? 'Nie kupujemy – to ostatnie sztuki' : '' },
        h('td', { class: 'left', style: { background: bg, color: levelOf(p.color) === 'red' ? '#fff' : contrastColor(bg), fontWeight: 600 } }, p.partCode),
        h('td', {}, p.status), h('td', {}, p.stock), h('td', {}, p.available), h('td', {}, p.minimum ?? ''),
        h('td', { style: { fontWeight: 700, color: buyNum(p.buy) > 0 ? '#b00000' : '' }, title: 'Ile kupić do minimum: płytki frezarskie w pełnych opakowaniach (brak mniejszy niż opakowanie – w porządku), reszta na sztuki; wycofane – nie kupujemy' }, p.buyText ? p.buyText : buyNum(p.buy) > 0 ? p.buy : (p.buy === '' || p.buy == null ? '' : '0'))));
    }
    listBox.append(h('div', { class: 'table-wrap', style: { maxHeight: 'calc(100vh - 190px)', minHeight: '160px' } },
      h('table', { class: 't', style: { width: '100%' } },
        h('thead', {}, h('tr', {}, ...[['KOD części'], ['Stan'], ['Zapas'], ['Dost'], ['Min', 'Minimum (kolumna AN karty PSWT)'], ['Kup', 'Ile kupić do minimum (minimum − stan)']].map(([t, ti]) => h('th', { title: ti || '' }, t)))), tbody)));
    listBox.append(h('div', { class: 'muted', style: { marginTop: '4px' } }, `Pozycji: ${shown.length}${shown.length !== state.parts.length ? ' z ' + state.parts.length : ''}` + (state.stale ? '  ·  dane z pamięci, odświeżanie…' : '')));
  };

  const codeInput = h('input', { type: 'search', placeholder: 'Szukaj kodu części…', value: state.code || '', style: { padding: '4px 8px', width: '240px' }, oninput: () => { state.code = codeInput.value; renderList(); } });
  const levelSel = h('select', { style: { padding: '4px' }, onchange: () => { state.level = levelSel.value; renderList(); } }, h('option', { value: '' }, 'Wszystkie poziomy'));
  const fillLevels = () => {
    while (levelSel.options.length > 1) levelSel.remove(1);
    for (const l of levelsPresent(state.parts || [])) levelSel.append(h('option', { value: l, selected: state.level === l }, LEVELS[l]));
  };

  async function refresh() {
    state.loading = true; state.error = null; state.parts = null; renderList();
    try {
      if (!ctx.user) await ctx.loadUser();
      draw();
      if ((await getMode('pswt')) === 'db') {   // PSWT „tylko baza”: braki liczone z bazy (bez karty ND_CACHE)
        const { loadMissingPartsDb } = await import('../pswtStore.js');
        state.parts = await loadMissingPartsDb(); state.loading = false; state.error = null; state.stale = false; fillLevels(); renderList();
        return;
      }
      await apiCached('getHomeMissingPartsFromNdCacheV2', [], (res, meta) => {
        state.parts = Array.isArray(res) ? res : (res && res.rows) || [];
        state.loading = false; state.error = null; state.stale = meta.cached;
        fillLevels(); renderList(); addMinimum(state.parts);
      });
    } catch (e) {
      state.error = e.message;
    }
    state.loading = false;
    renderList();
  }

  draw();
  const braki = h('div', { class: 'panel', style: { maxWidth: '1100px', margin: '0 auto' } },
    h('div', { class: 'row', style: { marginBottom: '8px' } },
      h('h2', { style: { margin: 0 } }, 'Braki części'), h('span', { class: 'grow' }),
      codeInput, levelSel, h('button', { class: 'btn', onclick: refresh }, 'Odśwież')),
    listBox);
  const wf = createWorkflow(ctx); const board = createInfoBoard(ctx);
  const tabAcc = () => tablicaAccess(moduleLevelOf(ctx.user, 'tablica'));   // uprawnienia Tablicy (osobne od Mistrza)
  // Tablica pracy – układ osobisty (zapamiętany na tym komputerze dla zalogowanego): kolejność i widoczność sekcji „Moje zadania”, „Tablica informacyjna”, „Lista zadań”
  const LAYOUT_KEY = 'zks.tablica.layout.' + ((ctx.user && (ctx.user.email || ctx.user.name)) || '');
  let layout = boardLayout((() => { try { return JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null'); } catch { return null; } })());
  const mayTasks = () => fine('chat.tasks', moduleLevelOf(ctx.user, 'tablica'), true, 'view');
  // „Moje zadania” – osobna karta Tablicy (jedyne miejsce listy zadań; w komunikatorze jej nie ma)
  const mine = mayTasks() ? h('div', { class: 'panel', style: { maxWidth: '1400px', margin: '0 auto 8px' } }, h('h3', { style: { margin: '0 0 6px' } }, '📋 Moje zadania'), myTasksView(ctx)) : h('div', { class: 'panel' }, 'Lista zadań jest ukryta dla Twojego poziomu (tabela Poziomy dostępu: chat.tasks).');
  const sections = { info: h('div', {}, board.node), tasks: h('div', {}, wf.node) };   // własne opakowania – widoczność sekcji niezależna od uprawnień w środku
  const CARD_KEY = 'zks.tablica.card';
  let card = (() => { try { return localStorage.getItem(CARD_KEY) === 'mine' ? 'mine' : 'board'; } catch { return 'board'; } })();
  const holder = h('div', {});
  const applyLayout = () => { clear(holder); for (const id of layout.order) { const n = sections[id]; if (!n) continue; n.style.display = layout.hidden.includes(id) ? 'none' : ''; holder.append(n); } };
  function layoutDialog() {
    let draft = { order: [...layout.order], hidden: [...layout.hidden] };
    const box = h('div', {});
    const paint = () => {
      clear(box);
      draft.order.forEach((id, i) => {
        const sec = BOARD_SECTIONS.find((x) => x.id === id); if (!sec || id === 'mine') return;   // „Moje zadania” – osobna karta
        const cb = h('input', { type: 'checkbox', checked: !draft.hidden.includes(id), onchange: () => { draft.hidden = cb.checked ? draft.hidden.filter((x) => x !== id) : [...draft.hidden, id]; } });
        box.append(h('div', { class: 'row', style: { gap: '6px', alignItems: 'center', margin: '4px 0' } },
          h('button', { class: 'btn small', disabled: i === 0, title: 'Wyżej', onclick: () => { draft = moveSection(draft, id, -1); paint(); } }, '↑'),
          h('button', { class: 'btn small', disabled: i === draft.order.length - 1, title: 'Niżej', onclick: () => { draft = moveSection(draft, id, 1); paint(); } }, '↓'),
          h('label', { style: { display: 'inline-flex', gap: '6px', alignItems: 'center' } }, cb, sec.label)));
      });
    };
    paint();
    const m = modal('Mój układ Tablicy', h('div', {}, h('p', { class: 'muted', style: { margin: '0 0 6px', fontSize: '12px' } }, 'Kolejność i widoczność sekcji Tablicy – tylko dla Ciebie, zapamiętane na tym komputerze.'), box,
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: () => { layout = boardLayout(draft); try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)); } catch { /* bez pamięci */ } applyLayout(); m.close(); } }, 'Zapisz'),
        h('button', { class: 'btn', onclick: () => { draft = boardLayout(null); paint(); } }, 'Domyślny'),
        h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'))));
  }
  applyLayout();
  const boardCard = h('div', {}, holder), mineCard = h('div', {}, mine);
  const cardBtns = { board: h('button', { class: 'btn', onclick: () => setCard('board') }, '🗂 Tablica'), mine: h('button', { class: 'btn', title: 'Moja lista zadań – własne i zlecone innym, ze statusem', onclick: () => setCard('mine') }, '📋 Moje zadania') };
  function setCard(c) {
    card = c; try { localStorage.setItem(CARD_KEY, c); } catch { /* bez pamięci */ }
    boardCard.style.display = c === 'board' ? '' : 'none'; mineCard.style.display = c === 'mine' ? '' : 'none';
    for (const [k, b] of Object.entries(cardBtns)) b.classList.toggle('primary', k === c);
    layoutBtn.style.display = c === 'board' ? '' : 'none';
  }
  const layoutBtn = h('button', { class: 'btn small', title: 'Kolejność i widoczność sekcji Tablicy (tablica informacyjna, lista zadań)', onclick: layoutDialog }, '⚙ Mój układ');
  const topBar = h('div', { class: 'row', style: { margin: '0 0 6px', gap: '6px' } }, cardBtns.board, cardBtns.mine,
    tabAcc().skrzynka ? h('button', { class: 'btn', title: 'Skrzynka donosów i pochwał – część Tablicy', onclick: () => ctx.go('skrzynka') }, '📮 Skrzynka donosów') : null,
    h('span', { class: 'grow' }), layoutBtn);
  setCard(card);
  const workflow = tabAcc().view ? h('div', {}, topBar, boardCard, mineCard) : h('div', { class: 'panel' }, 'Tablica jest ukryta dla Twojego poziomu (tabela Poziomy dostępu).');   // Tablica pracy: sekcje w układzie osobistym
  const tab = ctx.homeTab === 'workflow' ? 'workflow' : 'braki';
  braki.style.display = tab === 'braki' ? '' : 'none'; workflow.style.display = tab === 'workflow' ? '' : 'none';
  el.append(braki, workflow);
  if (tab === 'workflow') { wf.refresh(); board.refresh(); } else refresh();
  return () => board.stop();
}
