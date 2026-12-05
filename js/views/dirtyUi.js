// Interfejs niezapisanych zmian: znacznik ⚠ przy przyciskach modułów w górnym pasku (np. Harmonogram) i okno przy zamykaniu programu, które pokazuje, gdzie są zmiany
// i co należy zapisać (źródła: logic/dirty.js). Zamykanie: main/closeGuard.cjs wstrzymuje zamknięcie okna i prosi o to okno.
import { h, modal } from '../ui.js';
import { collectDirty, onDirty, splitDirty, badgeModule } from '../logic/dirty.js';

const WARN = '#d84315';
/** Odświeża znaczniki ⚠ na przyciskach z atrybutem data-mod (wywoływane po każdej zmianie i po przerysowaniu górnego paska). */
export function paintDirtyBadges() {
  const { unsaved } = splitDirty(collectDirty()), by = new Map();
  for (const it of unsaved) { const k = badgeModule(it.module); if (!by.has(k)) by.set(k, []); by.get(k).push(it); }
  for (const b of document.querySelectorAll('.nav-bar button[data-mod]')) {
    const items = by.get(b.dataset.mod) || [], mark = b.querySelector('.dirty-mark');
    if (b.dataset.baseTitle === undefined) b.dataset.baseTitle = b.title || '';
    b.classList.toggle('dirty', items.length > 0);
    if (items.length && !mark) b.append(h('span', { class: 'dirty-mark' }, ' ⚠')); else if (!items.length && mark) mark.remove();
    b.title = (b.dataset.baseTitle || '') + (items.length ? '\n⚠ Niezapisane zmiany:\n' + items.map((x) => '• ' + x.title + (x.lines.length ? '\n   ' + x.lines.join('\n   ') : '')).join('\n') : '');
  }
}
/** Okno zamykania programu. go(id) – przejście do modułu; onConfirm / onCancel – odpowiedź dla procesu głównego. */
export function showCloseDialog({ go, onConfirm, onCancel }) {
  const { unsaved, info } = splitDirty(collectDirty());
  let done = false; const finish = (fn) => { if (done) return; done = true; m.close(); fn(); };
  const card = (it, warn) => h('div', { style: { border: `1px solid ${warn ? WARN : '#999'}`, borderLeft: `6px solid ${warn ? WARN : '#888'}`, padding: '6px 10px', margin: '6px 0', background: warn ? 'rgba(216,67,21,.08)' : 'rgba(128,128,128,.08)' } },
    h('div', { style: { fontWeight: 700 } }, (warn ? '⚠ ' : 'ℹ ') + it.title),
    ...(it.lines || []).map((l) => h('div', { style: { fontSize: '12.5px', marginLeft: '14px' } }, '• ' + l)),
    it.hint ? h('div', { style: { fontSize: '12.5px', marginTop: '3px' } }, h('b', {}, 'Co zrobić: '), it.hint) : null,
    it.module ? h('div', { style: { marginTop: '4px' } }, h('button', { class: 'btn small', onclick: () => finish(() => { onCancel(); go(it.module); }) }, '➜ Przejdź tam')) : null);
  const body = h('div', { style: { maxHeight: '58vh', overflow: 'auto' } },
    unsaved.length ? h('div', {}, h('div', { style: { fontWeight: 700, color: WARN } }, `Niezapisane zmiany: ${unsaved.length} ${unsaved.length === 1 ? 'miejsce' : 'miejsc'} – po zamknięciu programu mogą zostać utracone`), ...unsaved.map((x) => card(x, true)))
      : h('div', { style: { color: '#2e7d32', fontWeight: 700, margin: '4px 0' } }, '✔ Nie znaleziono niezapisanych zmian.'),
    info.length ? h('div', { style: { marginTop: '8px' } }, h('div', { style: { fontWeight: 700 } }, 'Do wiadomości'), ...info.map((x) => card(x, false))) : null);
  const m = modal('Zamykanie programu ZKS PO', h('div', {}, body,
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => finish(onCancel) }, 'Wróć do programu'), h('button', { class: 'btn' + (unsaved.length ? '' : ' primary'), style: unsaved.length ? { borderColor: WARN, color: WARN, fontWeight: 700 } : {}, onclick: () => finish(onConfirm) }, unsaved.length ? 'Zamknij mimo to' : 'Zamknij program'))), { wide: true, sticky: true, onClose: () => { if (!done) { done = true; onCancel(); } } });
  return m;
}
/** Start: nasłuch zmian (znaczniki) i prośby o zamknięcie z procesu głównego. */
export function startDirtyUi({ go }) {
  onDirty(paintDirtyBadges); paintDirtyBadges();
  const z = typeof window !== 'undefined' ? window.zks : null;
  if (z && z.onCloseRequest) z.onCloseRequest(() => {
    try { z.closeAck(); } catch { /* proces główny sam zamknie po czasie */ }
    showCloseDialog({ go, onConfirm: () => z.closeConfirm(), onCancel: () => z.closeCancel() });
  });
  else window.addEventListener('beforeunload', (e) => { if (splitDirty(collectDirty()).unsaved.length) { e.preventDefault(); e.returnValue = ''; } });   // przeglądarka (bez Electrona)
}
