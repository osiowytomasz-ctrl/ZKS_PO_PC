// Ustawienia → „Zużycie Firebase” (tylko GOD): odczyty, zapisy i usunięcia Firestore policzone przez programy PC i Android (fb_usage),
// dzień po dniu, według osób / urządzeń i kolekcji, z porównaniem do darmowego limitu dziennego. Liczby przybliżone (bez iPhone'a i skryptu Google).
import { h, modal, toast } from '../ui.js';
import { KINDS, levelOf, LEVEL_COLOR, pct, fmtNum, shortDay, summary } from '../logic/fbUsage.js';
import { tagRows } from '../logic/fbCount.js';
import { loadUsage } from '../fbUsageStore.js';

let lastDays = 7;
const PLAT = { pc: 'PC', and: 'Android' };

export function openFbUsage() {
  const body = h('div', {}, h('p', { class: 'muted' }, 'Wczytywanie…'));
  modal('Zużycie Firebase', body, { wide: true });
  const load = async (n) => {
    lastDays = n;
    body.replaceChildren(h('p', { class: 'muted' }, 'Wczytywanie…'));
    try { draw(await loadUsage(n), n); }
    catch (e) { body.replaceChildren(ctl(n), h('p', { class: 'err' }, 'Nie wczytano zużycia: ' + (e.code === 'permission-denied' ? 'brak uprawnień – opublikuj reguły Firestore (fb_usage).' : e.message || e))); }
  };
  const ctl = (n) => h('div', { class: 'row', style: { gap: '6px', alignItems: 'center', margin: '4px 0 8px' } },
    h('b', {}, 'Okres:'), ...[7, 14, 31].map((k) => h('button', { class: 'btn small' + (k === n ? ' primary' : ''), onclick: () => load(k) }, `${k} dni`)),
    h('button', { class: 'btn small', onclick: () => load(n) }, '↻ Odśwież'));
  const bar = (v, limit, max, color) => h('div', { style: { position: 'relative', height: '12px', background: '#eceff1', minWidth: '120px' } },
    h('div', { style: { position: 'absolute', left: 0, top: 0, bottom: 0, width: Math.min(100, (Number(v || 0) / max) * 100) + '%', background: color } }),
    limit && limit <= max ? h('div', { title: 'limit dzienny', style: { position: 'absolute', top: '-2px', bottom: '-2px', left: (limit / max) * 100 + '%', width: '2px', background: '#c62828' } }) : null);
  const table = (head, rows) => h('table', { class: 't', style: { width: '100%' } }, h('thead', {}, h('tr', {}, ...head.map((x) => h('th', {}, x)))), h('tbody', {}, ...rows));
  const num = (v) => h('td', { style: { textAlign: 'right' } }, fmtNum(v));
  function draw(d, n) {
    const s = summary(d), lim = d.limits;
    const card = (k) => {
      const v = s.today[k.key], lv = levelOf(v, lim[k.key]);
      return h('div', { style: { border: `2px solid ${LEVEL_COLOR[lv]}`, borderRadius: '6px', padding: '8px 12px', minWidth: '180px' } },
        h('div', { class: 'muted' }, k.label + ' – dziś'),
        h('div', { style: { fontSize: '22px', fontWeight: 700, color: LEVEL_COLOR[lv] } }, fmtNum(v)),
        h('div', { class: 'muted' }, `${pct(v, lim[k.key])}% limitu ${fmtNum(lim[k.key])}`),
        h('div', { class: 'muted', style: { fontSize: '11px' } }, `średnio ${fmtNum(s.avg[k.key])}/dobę · najwięcej ${fmtNum(s.peak[k.key].v)}${s.peak[k.key].day ? ' (' + shortDay(s.peak[k.key].day) + ')' : ''}` + (s.overDays[k.key] ? ` · ponad limit: ${s.overDays[k.key]} dób` : '')));
    };
    const mx = Object.fromEntries(KINDS.map((k) => [k.key, Math.max(lim[k.key] || 0, ...d.days.map((x) => x[k.key]), 1)]));
    const dayRows = [...d.days].reverse().map((x) => h('tr', {}, h('td', { style: { whiteSpace: 'nowrap' } }, shortDay(x.day) + (x === s.today ? ' (dziś)' : '')),
      ...KINDS.flatMap((k) => { const lv = levelOf(x[k.key], lim[k.key]); return [h('td', { style: { textAlign: 'right', color: LEVEL_COLOR[lv], fontWeight: lv === 'ok' ? 400 : 700 } }, fmtNum(x[k.key])), h('td', {}, bar(x[k.key], lim[k.key], mx[k.key], LEVEL_COLOR[lv]))]; })));
    const userRows = d.period.users.map((u) => h('tr', {}, h('td', {}, u.n || u.uid.slice(0, 8)), h('td', {}, PLAT[u.p] || u.p), num(u.r), num(u.w), num(u.x)));
    const tagRowsEl = tagRows(d.period.tags).slice(0, 40).map((t) => h('tr', {}, h('td', {}, t.tag), num(t.r), num(t.w), num(t.x)));
    body.replaceChildren(ctl(n),
      h('div', { class: 'row', style: { gap: '10px', flexWrap: 'wrap' } }, ...KINDS.map(card)),
      h('p', { class: 'muted' }, `Liczby policzone przez programy PC i Android (każdy zapisuje swoje sumy co 10 minut i przy zamknięciu) – przybliżone: bez iPhone'a i skryptu Google, odczyty z pamięci komputera / telefonu się nie liczą. Doba – od północy czasu polskiego. Uwaga: darmowy limit Google odnawia się o północy czasu pacyficznego, u nas o ${d.resetPl}. Czerwona kreska – limit dzienny.`),
      h('div', { style: { maxHeight: '60vh', overflow: 'auto' } },
        table(['Doba', ...KINDS.flatMap((k) => [`${k.label} (limit ${fmtNum(lim[k.key])})`, ''])], dayRows),
        h('h4', { style: { margin: '12px 0 4px' } }, `Kto – ostatnie ${n} dni`),
        userRows.length ? table(['Osoba', 'Urządzenie', 'Odczyty', 'Zapisy', 'Usunięcia'], userRows) : h('p', { class: 'muted' }, 'Brak danych – programy zapisują sumy co 10 minut (po aktualizacji i opublikowaniu reguł).'),
        h('h4', { style: { margin: '12px 0 4px' } }, `Kolekcje – ostatnie ${n} dni`),
        tagRowsEl.length ? table(['Kolekcja / moduł', 'Odczyty', 'Zapisy', 'Usunięcia'], tagRowsEl) : null));
  }
  load(lastDays).catch((e) => toast(String(e.message || e), true));
}
