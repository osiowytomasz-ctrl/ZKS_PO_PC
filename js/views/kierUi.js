// Wspólne drobiazgi interfejsu modułu Kierownik: formaty liczb, sekcje, listy wyboru, okno wielokrotnego wyboru.
import { h, modal } from '../ui.js';
import { fmtNum } from '../logic/kierownik.js';

export const f0 = (x) => fmtNum(x, 0), f1 = (x) => fmtNum(x, 1), f2 = (x) => fmtNum(x, 2);
export const fh = (x) => (x === null || x === undefined ? '' : fmtNum(x, 1));
export const fp = (x) => (x === null || x === undefined || Number.isNaN(x) ? '' : fmtNum(x, 1) + '%');
export const fd = (x) => (x === null || x === undefined || Number.isNaN(x) ? '' : (x > 0 ? '+' : '') + fmtNum(x, 1));
export const fdp = (x) => (x === null || x === undefined || Number.isNaN(x) ? '' : (x > 0 ? '+' : '') + fmtNum(x, 1) + '%');
export const plDate = (iso) => (iso && iso.length >= 10 ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');

/** Sekcja z nagłówkiem (panel). */
export function section(title, ...kids) { return h('div', { class: 'kr-sec' }, title ? h('div', { class: 'kr-sec-h' }, title) : null, ...kids); }
export const row = (...kids) => h('div', { class: 'kr-row' }, ...kids);
export const note = (text) => h('div', { class: 'muted', style: { fontSize: '12px', margin: '2px 0 6px' } }, text);
/** Lista rozwijana: options [[value,label]] albo [value]. */
export function select(options, value, onchange, { title = '', cls = '' } = {}) {
  const s = h('select', { title, class: cls, onchange: () => onchange(s.value) }, ...options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v, selected: String(v) === String(value) }, l); }));
  return s;
}
export function labeled(label, ...ctl) { return h('label', { class: 'kr-lab' }, h('span', {}, label), ...ctl); }
export function chips(options, current, onpick) {
  return h('span', { class: 'kr-chips' }, ...options.map(([v, l]) => h('button', { class: 'btn small' + (v === current ? ' primary' : ''), onclick: () => onpick(v) }, l)));
}

/**
 * Okno wielokrotnego wyboru z wyszukiwaniem: options [{ value, label?, hint? }]; selected: Set (pusty = wszystko);
 * onApply(Set). Przyciski: wszystkie / żadne / tylko wyniki wyszukiwania / dołóż wyniki.
 */
export function pickDialog({ title, options, selected, onApply }) {
  const sel = new Set(selected || []);
  const q = h('input', { type: 'search', placeholder: 'Szukaj…', style: { width: '100%', padding: '6px', margin: '4px 0' } });
  const list = h('div', { class: 'opts', style: { maxHeight: '48vh', overflow: 'auto' } });
  const shown = () => { const s = q.value.trim().toLowerCase(); return options.filter((o) => !s || (o.label || o.value).toLowerCase().includes(s)); };
  const draw = () => {
    list.replaceChildren(...shown().map((o) => { const cb = h('input', { type: 'checkbox', checked: sel.has(o.value), onchange: () => { cb.checked ? sel.add(o.value) : sel.delete(o.value); count(); } }); return h('label', {}, cb, o.label || o.value, o.hint ? h('span', { class: 'count' }, o.hint) : null); }));
  };
  const cnt = h('span', { class: 'muted' }); const count = () => { cnt.textContent = sel.size ? `Wybrano: ${sel.size}` : 'Wszystko (bez filtra)'; };
  q.addEventListener('input', draw);
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && q.value.trim()) { e.preventDefault(); sel.clear(); shown().forEach((o) => sel.add(o.value)); draw(); count(); } });
  const m = modal(title, h('div', {}, q, h('div', { class: 'row', style: { gap: '6px' } },
    h('button', { class: 'btn small', onclick: () => { shown().forEach((o) => sel.add(o.value)); draw(); count(); } }, '＋ Zaznacz wyniki'),
    h('button', { class: 'btn small', onclick: () => { sel.clear(); shown().forEach((o) => sel.add(o.value)); draw(); count(); } }, 'Tylko wyniki'),
    h('button', { class: 'btn small', onclick: () => { sel.clear(); draw(); count(); } }, 'Wyczyść (wszystko)'), cnt), list,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'), h('button', { class: 'btn primary', onclick: () => { onApply(sel); m.close(); } }, 'OK'))));
  draw(); count(); q.focus();
  return m;
}
