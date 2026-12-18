// Karta szczegółów (drill-down) w module Kierownik: dla maszyny, zlecenia, klienta, pracownika, operacji, rodziny, dnia itd.
// Pokazuje wskaźniki, wykres miesięczny z podziałem, rozbicia na inne wymiary i listę wierszy historii.
import { h, modal, toast } from '../ui.js';
import * as K from '../logic/kierownik.js';
import { columns, hbars, kpi, colorAt, colorFor, gauge, legend, donut } from './kierCharts.js';
import { dataTable } from './kierTable.js';
import { f0, f1, fh, fp, plDate, section, select, row } from './kierUi.js';
import { skillsBlock, findPerson } from './personCard.js';
import { loadCompetence, loadPeople } from '../kierownikStore.js';

// umiejętności pracownika (matryca kompetencji kp/main + osoby z Grafiku) – czytane raz na sesję modułu
let skillSrc = null;
const skillData = () => (skillSrc ||= Promise.all([loadCompetence(), loadPeople()]).then(([kp, people]) => ({ kp, people })).catch(() => { skillSrc = null; return { kp: null, people: [] }; }));
function skillsSection(name) {
  const box = h('div', {}, h('p', { class: 'muted' }, 'Wczytywanie umiejętności…'));
  skillData().then(({ kp, people }) => {
    const p = findPerson(people, { name });
    box.replaceChildren(p ? skillsBlock(kp, p.id) : h('p', { class: 'muted' }, kp ? 'Nie znaleziono pracownika w Grafiku – brak powiązania z matrycą kompetencji.' : 'Umiejętności: brak dostępu (MASTER lub GOD) albo brak danych.'));
  });
  return box;
}

export const RAW_COLS = [
  { key: 'date', label: 'Data', w: 86, fmt: plDate }, { key: 'shift', label: 'Zm.', w: 40, align: 'center' }, { key: 'poz', label: 'Poz', w: 36, num: true },
  { key: 'name', label: 'Pracownik', w: 150, person: true }, { key: 'mpk', label: 'Maszyna', w: 100, station: true }, { key: 'kwew', label: 'K_Wew', w: 84 }, { key: 'op', label: 'Operacja', w: 300 },
  { key: 'komisRaw', label: 'Komis', w: 90 }, { key: 'client', label: 'Klient', w: 130 }, { key: 'h', label: 'h', num: true, w: 54, sum: true, fmt: fh }, { key: 'nh', label: 'Nh', num: true, w: 50, sum: true, fmt: (v) => (v ? fh(v) : '') },
  { key: 'fam', label: 'Rodzina', w: 150 }, { key: 'lp', label: 'lp.', w: 84 },
];
/** Rozbicia pokazywane w karcie – zależnie od tego, co oglądamy (pomijamy wymiar, po którym już filtrujemy). */
const BREAKS = { maszyna: ['pracownik', 'zlecenie', 'rodzina', 'klient'], zlecenie: ['maszyna', 'pracownik', 'rodzina', 'zmiana'], klient: ['zlecenie', 'maszyna', 'pracownik', 'rodzina'], pracownik: ['maszyna', 'zlecenie', 'rodzina', 'klient'], operacja: ['maszyna', 'pracownik', 'zlecenie', 'klient'], rodzina: ['maszyna', 'pracownik', 'zlecenie', 'operacja'], dzien: ['pracownik', 'maszyna', 'zlecenie', 'zmiana'], miesiac: ['maszyna', 'pracownik', 'zlecenie', 'klient'] };

export function openDrill(X, dim, value, { title = '', baseRecs = null } = {}) {
  const d = K.DIMS[dim]; if (!d) return;
  let useAll = false;
  const box = h('div', { class: 'kr-drill' });
  let by = (BREAKS[dim] || ['maszyna', 'pracownik', 'zlecenie', 'rodzina'])[0];
  const draw = () => {
    const src = baseRecs || (useAll ? X.ds.recs : X.recs());
    const recs = src.filter((r) => d.get(r) === value);
    box.replaceChildren();
    const h0 = K.sum(recs.map((r) => r.h)), nh = K.sum(recs.map((r) => r.nh));
    const days = new Set(recs.map((r) => r.date)).size, workers = new Set(recs.map((r) => r.name)).size, orders = new Set(recs.map((r) => r.komis)).size, machines = new Set(recs.map((r) => r.mpk)).size;
    const first = recs.reduce((m, r) => (r.date < m ? r.date : m), '9999'), last = recs.reduce((m, r) => (r.date > m ? r.date : m), '0000');
    const head = h('div', { class: 'kr-dhead' }, h('b', { style: { fontSize: '16px' } }, title || `${d.label}: ${value}`),
      h('label', { style: { marginLeft: '12px', fontSize: '12px' } }, h('input', { type: 'checkbox', checked: useAll, disabled: !!baseRecs, onchange: (e) => { useAll = e.target.checked; draw(); } }), ' cała historia (bez filtrów globalnych)'),
      h('span', { style: { flex: 1 } }), h('button', { class: 'btn small', title: 'Ustawia ten element jako filtr globalny', onclick: () => { X.addFilter(dim, value); toast('Filtr ustawiony.'); } }, '⛃ Ustaw jako filtr'), h('button', { class: 'btn small', onclick: () => modal_close() }, '✕ Zamknij'));
    box.append(head);
    if (dim === 'zlecenie') {
      const info = X.ds.infMap.get(K.komisKey(value)); const o = K.orderStats(recs, { rate: X.rate })[0];
      box.append(h('div', { class: 'kr-info' }, h('div', {}, h('b', {}, info ? info.client || '(bez klienta)' : '(nie ma w słowniku)'), ' – ', info ? info.desc : ''), h('div', { class: 'muted' }, `Rodzaj: ${K.komisKind(value)} · status: ${info ? info.status || 'otwarte' : '—'}${info && info.masa ? ` · masa: ${f0(info.masa)}` : ''}${info && info.budget ? ` · budżet: ${f0(info.budget)}` : ''}${info && info.budgetPP ? ` · budżet PP+PO: ${f0(info.budgetPP)}` : ''}`),
        o && o.burn !== null && o.burn !== undefined ? h('div', { style: { margin: '4px 0', maxWidth: '360px' } }, h('span', { class: 'muted' }, 'Godziny / budżet: '), gauge(o.burn)) : null,
        X.canDict ? h('button', { class: 'btn small', onclick: () => X.editOrder(value) }, '✎ Edytuj dane zlecenia (słownik)') : null));
    }
    box.append(h('div', { class: 'kr-kpis' }, kpi('Godziny', f0(h0)), kpi('Nadgodziny', f0(nh), fp(h0 ? nh / h0 * 100 : 0)), kpi('Dni z pracą', f0(days)), kpi('Pracownicy', f0(workers)), kpi('Zlecenia', f0(orders)), kpi('Maszyny', f0(machines)), kpi('Pierwszy wpis', plDate(first)), kpi('Ostatni wpis', plDate(last)), X.rate ? kpi('Wartość', f0(h0 * X.rate) + ' zł') : null));
    if (dim === 'pracownik') box.append(section('Umiejętności', skillsSection(value)));
    // wykres miesięczny z podziałem
    const months = K.monthsRange(first, last), sel = select(['maszyna', 'pracownik', 'zlecenie', 'klient', 'rodzina', 'zmiana', 'rodzaj'].filter((x) => x !== dim).map((k) => [k, K.DIMS[k].label]), by, (v) => { by = v; draw(); });
    const g = K.groupBy(recs, K.DIMS[by].get), keys = [...g.keys()].sort((a, b) => K.sum(g.get(b).map((r) => r.h)) - K.sum(g.get(a).map((r) => r.h)));
    const top = keys.slice(0, 8), series = top.map((k, i) => ({ name: k, color: colorFor(k, i), values: months.map((m) => K.sum(g.get(k).filter((r) => r.ym === m).map((r) => r.h))) }));
    if (keys.length > 8) series.push({ name: 'pozostałe', color: '#bbb', values: months.map((m) => K.sum(keys.slice(8).flatMap((k) => g.get(k)).filter((r) => r.ym === m).map((r) => r.h))) });
    box.append(section(null, row(h('b', {}, 'Godziny miesięcznie, podział wg: '), sel), months.length ? columns(months.map(K.monthLabel), series, { height: 200, minBar: 12 }) : h('div', { class: 'muted' }, 'Brak danych.'), legend(series.map((s) => ({ label: s.name, color: s.color })))));
    // rozbicia
    const cols = (BREAKS[dim] || ['maszyna', 'pracownik', 'zlecenie', 'rodzina']).filter((k) => k !== dim).slice(0, 4);
    box.append(h('div', { class: 'kr-grid2' }, ...cols.map((k) => { const gg = K.groupBy(recs, K.DIMS[k].get); const items = [...gg.entries()].map(([lab, a]) => ({ label: lab, value: K.sum(a.map((r) => r.h)), sub: K.sum(a.map((r) => r.nh)) ? `Nh ${f0(K.sum(a.map((r) => r.nh)))}` : '' })).sort((a, b) => b.value - a.value); return section('Wg: ' + K.DIMS[k].label.toLowerCase(), hbars(items.slice(0, 10), { total: h0, labelW: 140, onClick: (it) => { modal_close(); openDrill(X, k, it.label); } }), items.length > 10 ? h('div', { class: 'muted' }, `…i ${items.length - 10} kolejnych`) : null); })));
    const shiftItems = SH.map((s, i) => ({ label: 'Zmiana ' + s, value: K.sum(recs.filter((r) => r.shift === s).map((r) => r.h)), color: colorAt(i) }));
    box.append(h('div', { class: 'kr-grid2' }, section('Zmiany', donut(shiftItems, { size: 140 })), section('Dni tygodnia', hbars(K.DOW_PL.map((dw, i) => ({ label: dw, value: K.sum(recs.filter((r) => r.dow === i).map((r) => r.h)) })), { total: h0, labelW: 40 }))));
    const tb = dataTable({ cols: RAW_COLS, rows: recs, height: 320, sort: { key: 'date', dir: -1 }, name: 'szczegoly', rowH: 24 });
    box.append(section(`Wiersze historii (${recs.length.toLocaleString('pl-PL')})`, tb.el));
  };
  const SH = K.SHIFTS;
  const m = modal(null, box, { wide: true });
  const modal_close = () => m.close();
  m.root.classList.add('kr-dialog');
  draw();
  return m;
}
