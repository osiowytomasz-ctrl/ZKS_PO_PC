// Indywidualna lista zadań – karta „Moje zadania” na Tablicy (jedyne miejsce; w oknie statusu/komunikatora zadań nie ma).
// Moje zadania (własne i zlecone mi) ze statusem do ustawienia, „Zlecone innym” (status u wykonawcy), dodawanie: treść, wykonawca, termin.
import { h, clear, toast, modal, confirmBox } from '../ui.js';
import * as T from '../logic/myTasks.js';
import * as S from '../myTasksStore.js';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const SHOW_KEY = 'zks.myTasks.showDone';

/** Widok listy zadań. [compact] – okno statusu (węższe, niższa lista). Odświeża się sam; po usunięciu z dokumentu wypisuje się z subskrypcji. */
export function myTasksView(ctx, { compact = false } = {}) {
  const root = h('div', { class: 'mytasks' + (compact ? ' compact' : '') });
  let showDone = localStorage.getItem(SHOW_KEY) === '1';
  // treść wielowierszowa: Enter = nowa linia, zapis tylko przyciskiem „Dodaj zadanie”; pole rośnie z tekstem
  const grow = () => { text.style.height = 'auto'; text.style.height = Math.min(220, text.scrollHeight + 2) + 'px'; };
  const text = h('textarea', { rows: 2, maxLength: T.MAX_TEXT, placeholder: 'Nowe zadanie… (Enter – nowa linia, zapis przyciskiem „Dodaj zadanie”)', style: { width: '100%', boxSizing: 'border-box', resize: 'vertical', fontFamily: 'inherit', fontSize: 'inherit' }, oninput: () => grow() });
  const who = h('select', { title: 'Wykonawca – możesz zlecić zadanie innej osobie' });
  const due = h('input', { type: 'date', title: 'Termin (opcjonalnie)' });
  const addBtn = h('button', { class: 'btn primary', onclick: () => add() }, 'Dodaj zadanie');
  const doneBox = h('input', { type: 'checkbox', checked: showDone, onchange: () => { showDone = doneBox.checked; localStorage.setItem(SHOW_KEY, showDone ? '1' : '0'); paint(); } });
  const list = h('div', { class: 'mytasks-list' });
  let painted = false;
  const msg = h('div', { class: 'muted', style: { fontSize: '11px' } });

  function paintWho() {
    const cur = who.value || '';
    clear(who).append(h('option', { value: '' }, 'Ja'), ...S.people().filter((p) => p.uid !== S.myUid()).map((p) => h('option', { value: p.uid }, p.name)));
    who.value = cur;
  }
  async function add() {
    const p = S.people().find((x) => x.uid === who.value);
    if (!text.value.trim()) { toast('Wpisz treść zadania.', true); text.focus(); return; }
    addBtn.disabled = true;
    try { await S.addTask({ text: text.value, due: due.value, owner: p || null }); text.value = ''; due.value = ''; grow(); text.focus(); if (p) toast(`Zlecono zadanie: ${p.name}`); }
    catch (e) { toast('Nie dodano: ' + (e.code === 'permission-denied' ? 'brak dostępu (opublikuj reguły Firestore – my_tasks)' : e.message || e), true); }
    addBtn.disabled = false;
  }
  function editDialog(t) {
    const x = h('textarea', { rows: 3, maxLength: T.MAX_TEXT, style: { width: '100%', boxSizing: 'border-box' } }); x.value = t.x;
    const d = h('input', { type: 'date', value: t.due || '' });
    const save = h('button', { class: 'btn primary', onclick: async () => {
      save.disabled = true;
      try { await S.editTask(t, { text: x.value, due: d.value }); m.close(); } catch (e) { save.disabled = false; toast('Nie zapisano: ' + (e.message || e), true); }
    } }, 'Zapisz');
    const m = modal('Zadanie', h('div', {}, x, h('div', { class: 'row', style: { gap: '6px', margin: '6px 0' } }, h('span', { class: 'muted' }, 'Termin'), d,
      h('button', { class: 'btn small', onclick: () => { d.value = ''; } }, 'bez terminu')),
      h('div', { class: 'muted', style: { fontSize: '11px' } }, `Wykonawca: ${t.ownerName || '—'} · zlecił: ${t.fromName || '—'} · utworzone ${new Date(Number(t.ts)).toLocaleString('pl-PL')}` + (t.updBy ? ` · ostatnia zmiana: ${t.updBy}` : '')),
      h('div', { class: 'actions' }, save, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'))));
    setTimeout(() => x.focus(), 0);
  }
  function row(t, given) {
    const s = T.statusOf(t.s), du = T.dueText(t, today()), me = S.myUid();
    const sel = h('select', { class: 'mytasks-status', style: { borderColor: s.color, color: s.color }, title: 'Status zadania', onchange: async () => {
      try { await S.setStatus(t, sel.value); } catch (e) { toast('Nie zmieniono: ' + (e.message || e), true); sel.value = t.s; }
    } }, ...T.STATUSES.map((x) => h('option', { value: x.id, selected: x.id === s.id }, x.label)));
    const meta = [given ? `dla: ${t.ownerName || '—'}` : t.from !== me ? `od: ${t.fromName || '—'}` : '', du.text ? `termin: ${du.text}` : ''].filter(Boolean).join(' · ');
    return h('div', { class: 'mytasks-row' + (s.active ? '' : ' closed') },
      sel,
      h('div', { style: { flex: 1, minWidth: 0 } },
        h('div', { class: 'mytasks-text', title: 'Kliknij, aby zmienić treść albo termin', onclick: () => editDialog(t) }, t.x),
        meta ? h('div', { class: 'muted', style: { fontSize: '11px', color: du.late ? '#c62828' : '' } }, meta) : null),
      (t.owner === me || t.from === me) ? h('button', { class: 'mytasks-del', title: 'Usuń zadanie', onclick: async () => {
        if (!(await confirmBox('Usuń zadanie', `Usunąć zadanie „${String(t.x).slice(0, 80)}”?` + (t.owner !== t.from ? `\nZniknie u ${t.owner === me ? t.fromName : t.ownerName} też.` : ''), 'Usuń'))) return;
        try { await S.removeTask(t); } catch (e) { toast('Nie usunięto: ' + (e.message || e), true); }
      } }, '✕') : null);
  }
  function paint() {
    if (!root.isConnected && painted) { off(); return; }
    paintWho();
    const { mine, given } = T.split(S.allTasks(), S.myUid());
    const vis = (l) => (showDone ? l : l.filter(T.isActive));
    clear(list);
    const err = S.lastError(); msg.textContent = err;
    msg.style.color = err ? '#c62828' : '';
    const n = mine.filter(T.isActive).length;
    list.append(h('div', { class: 'mytasks-head' }, `Moje zadania (${n} aktywnych)`));
    const vm = vis(mine);
    if (!vm.length) list.append(h('div', { class: 'muted', style: { padding: '4px' } }, mine.length ? 'Brak aktywnych zadań.' : 'Brak zadań. Dodaj pierwsze powyżej.'));
    for (const t of vm) list.append(row(t, false));
    if (given.length) {
      list.append(h('div', { class: 'mytasks-head' }, `Zlecone innym (${given.filter(T.isActive).length} aktywnych)`));
      const vg = vis(given);
      if (!vg.length) list.append(h('div', { class: 'muted', style: { padding: '4px' } }, 'Wszystkie zlecone zadania są zakończone.'));
      for (const t of vg) list.append(row(t, true));
    }
  }
  const off = S.onTasks(paint);
  root.append(
    text,
    h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginTop: '4px' } }, h('span', { class: 'muted', style: { fontSize: '12px' } }, 'Wykonawca'), who, h('span', { class: 'muted', style: { fontSize: '12px' } }, 'Termin'), due, h('span', { class: 'grow' }), addBtn),
    h('label', { class: 'muted', style: { fontSize: '11px', display: 'inline-flex', gap: '4px', alignItems: 'center', margin: '4px 0' } }, doneBox, 'pokaż zakończone (zrobione, anulowane)'),
    msg, list);
  S.startMyTasks(ctx).catch(() => {});
  paint(); painted = true;
  root._focus = () => text.focus();
  return root;
}
