// Przeglądarka MPP – „Podsumowanie operacji”: jeden pasek na rodzaj operacji (np. Montaż) od pierwszego do ostatniego zadania tego rodzaju.
// Kolor pasków: im więcej zadań tego rodzaju trwa naraz, tym intensywniejszy (kolor grupy) albo – z opcją „mapa ciepła” – niebieski → czerwony.
// Logika: logic/mppSummary.js.
import { h, clear, modal } from '../ui.js';
import { summaryGroups, overlapProfile, heatColor } from '../logic/mppSummary.js';
import { fileColor } from '../logic/mppRules.js';

const LS = 'zks.mpp.summary';
const lsGet = () => { try { return JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch { return {}; } };
const lsSet = (v) => { try { localStorage.setItem(LS, JSON.stringify(v)); } catch { /* brak pamięci */ } };
const p2 = (n) => String(n).padStart(2, '0');
const fD = (ms) => { const d = new Date(ms); return `${p2(d.getUTCDate())}.${p2(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`; };
const fDH = (ms) => `${fD(ms)} ${p2(new Date(ms).getUTCHours())}:00`;
const DAY = 86400000, BAR_W = 760, BAR_H = 22;
const hexA = (hex, a) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '')); const n = m ? parseInt(m[1], 16) : 0x4e79a7; return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

/** [getRows(onlyVisible)] – wiersze przeglądarki, [rules] – reguły słów kluczowych, [stations] – stanowiska programu (kolory). */
export function openMppSummary({ getRows, rules = [], stations = [] }) {
  const o = { by: 'rule', heat: false, visible: false, scale: 'all', ...lsGet() };
  const save = () => lsSet(o);
  const sel = (opts, key, title) => { const s = h('select', { title, onchange: () => { o[key] = s.value; save(); paint(); } }, ...opts.map(([v, l]) => h('option', { value: v, selected: o[key] === v }, l))); return s; };
  const chk = (key, label, title) => h('label', { title, style: { whiteSpace: 'nowrap' } }, h('input', { type: 'checkbox', checked: !!o[key], onchange: (e) => { o[key] = e.target.checked; save(); paint(); } }), ' ' + label);
  const list = h('div', { style: { overflow: 'auto', maxHeight: '64vh', border: '1px solid #bbb' } });
  const legend = h('div', { class: 'row', style: { gap: '6px', alignItems: 'center', fontSize: '12px', marginTop: '6px' } });
  const tip = h('div', { style: { position: 'fixed', zIndex: 9999, pointerEvents: 'none', display: 'none', background: '#fffde7', border: '1px solid #999', padding: '2px 6px', font: '12px sans-serif', whiteSpace: 'pre' } });
  document.body.append(tip);
  const m = modal('Podsumowanie operacji (MPP)', h('div', {},
    h('div', { class: 'row', style: { gap: '12px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '6px' } },
      h('span', {}, 'Grupuj wg: ', sel([['rule', 'rodzaju operacji (słowa kluczowe)'], ['name', 'nazwy operacji'], ['station', 'stanowiska / zasobu']], 'by', 'Co jest jedną „operacją” – jednym paskiem')),
      chk('heat', 'mapa ciepła', 'Kolor wg liczby nałożonych zadań: niebieski (1) → zielony → żółty → czerwony (najwięcej). Bez zaznaczenia – kolor operacji, tym intensywniejszy, im więcej zadań naraz'),
      h('span', {}, 'Skala: ', sel([['all', 'wspólna dla wszystkich'], ['row', 'osobno w każdym wierszu']], 'scale', 'Do czego odnosić intensywność: do największego nałożenia we wszystkich operacjach czy w danym wierszu')),
      chk('visible', 'tylko widoczne zadania (filtry, szukanie, zwinięte)', 'Bez zaznaczenia – wszystkie zadania z wczytanych plików')),
    list, legend,
    h('p', { class: 'muted', style: { margin: '6px 0 0' } }, 'Jeden pasek = jedna operacja: od początku pierwszego do końca ostatniego zadania tego rodzaju. Najedź na pasek – data i liczba zadań trwających naraz. Zadania sumaryczne i kamienie milowe są pominięte.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'))), { wide: true });
  Object.assign(m.root.style, { maxWidth: '96vw', width: 'auto' });
  const obs = new MutationObserver(() => { if (!list.isConnected) { tip.remove(); obs.disconnect(); } });
  obs.observe(document.body, { childList: true, subtree: true });

  function paint() {
    clear(list); clear(legend);
    const stColor = (label, i) => { const s = stations.find((x) => x.name === label); return s ? s.bg : fileColor(i); };
    const groups = summaryGroups(getRows(!!o.visible), { by: o.by, rules, colorOf: o.by === 'station' ? stColor : (label, i) => fileColor(i) });
    if (!groups.length) { list.append(h('div', { class: 'muted', style: { padding: '12px' } }, 'Brak zadań z terminem do podsumowania.')); return; }
    const profs = groups.map((g) => overlapProfile(g.tasks));
    const gMax = Math.max(1, ...profs.map((p) => p.max));
    const t0 = Math.floor(Math.min(...groups.map((g) => g.start)) / DAY) * DAY, t1 = Math.ceil(Math.max(...groups.map((g) => g.end)) / DAY) * DAY;
    const sx = BAR_W / Math.max(DAY, t1 - t0), X = (ms) => (ms - t0) * sx;
    const fill = (g, n, max) => (o.heat ? heatColor(max <= 1 ? 1 : (n - 1) / (max - 1)) : hexA(g.color, 0.18 + 0.82 * (n / max)));
    // oś: etykiety co tyle dni, żeby zmieściło się ok. 12
    const days = (t1 - t0) / DAY, stepD = [1, 2, 7, 14, 30, 61, 91, 182, 365].find((s) => days / s <= 12) || 365;
    const axis = h('canvas'); drawCanvas(axis, BAR_W, 20, (c) => {
      c.fillStyle = '#333'; c.font = '11px sans-serif'; c.textBaseline = 'top';
      for (let t = t0; t <= t1; t += stepD * DAY) { const x = X(t); c.fillRect(x, 12, 1, 8); if (x < BAR_W - 40) c.fillText(fD(t).slice(0, stepD >= 30 ? 10 : 5), x + 2, 0); }
    });
    const th = (t, w, al = 'left') => h('th', { style: { padding: '2px 6px', textAlign: al, position: 'sticky', top: 0, background: '#eee', zIndex: 1, width: w } }, t);
    const tb = h('tbody');
    groups.forEach((g, gi) => {
      const p = profs[gi], max = o.scale === 'row' ? Math.max(1, p.max) : gMax;
      const cv = h('canvas', { style: { display: 'block', cursor: 'crosshair' } });
      drawCanvas(cv, BAR_W, BAR_H, (c) => {
        c.fillStyle = '#f4f4f4'; c.fillRect(0, 0, BAR_W, BAR_H);
        for (const s of p.segs) { c.fillStyle = fill(g, s.n, max); c.fillRect(X(s.a), 2, Math.max(1, X(s.b) - X(s.a)), BAR_H - 4); }
        c.strokeStyle = '#333'; c.lineWidth = 1; c.strokeRect(Math.floor(X(g.start)) + 0.5, 1.5, Math.max(2, X(g.end) - X(g.start)) - 1, BAR_H - 3);   // jeden pasek: od pierwszego do ostatniego zadania
      });
      cv.addEventListener('mousemove', (e) => {
        const r = cv.getBoundingClientRect(), ms = t0 + (e.clientX - r.left) / sx, s = p.segs.find((x) => ms >= x.a && ms < x.b);
        tip.textContent = `${g.label}\n${fDH(ms)}: ${s ? s.n : 0} ${s && s.n === 1 ? 'zadanie' : 'zadań'} naraz` + (s ? `\n${fDH(s.a)} → ${fDH(s.b)}` : '');
        Object.assign(tip.style, { display: 'block', left: e.clientX + 12 + 'px', top: e.clientY + 14 + 'px' });
      });
      cv.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
      tb.append(h('tr', { style: { borderTop: '1px solid #ddd' } },
        h('td', { style: { padding: '2px 6px', whiteSpace: 'nowrap', maxWidth: '230px', overflow: 'hidden', textOverflow: 'ellipsis' }, title: g.label }, h('span', { style: { display: 'inline-block', width: '10px', height: '10px', background: g.color, marginRight: '5px', border: '1px solid #555' } }), g.label),
        h('td', { style: { padding: '2px 6px', textAlign: 'right' } }, String(g.count)),
        h('td', { style: { padding: '2px 6px', textAlign: 'right' } }, String(Math.round(g.hours * 10) / 10).replace('.', ',')),
        h('td', { style: { padding: '2px 6px', whiteSpace: 'nowrap' } }, fD(g.start)), h('td', { style: { padding: '2px 6px', whiteSpace: 'nowrap' } }, fD(g.end)),
        h('td', { style: { padding: '2px 6px', textAlign: 'right', fontWeight: 700 } }, String(p.max)),
        h('td', { style: { padding: '2px 6px' } }, cv)));
    });
    list.append(h('table', { style: { borderCollapse: 'collapse', fontSize: '12px', width: '100%' } },
      h('thead', {}, h('tr', {}, th('Operacja', '230px'), th('Zadań', '50px', 'right'), th('Suma h', '60px', 'right'), th('Od', '80px'), th('Do', '80px'), th('Max naraz', '60px', 'right'), h('th', { style: { padding: '2px 6px', position: 'sticky', top: 0, background: '#eee', zIndex: 1 } }, axis))), tb));
    // legenda skali
    const lg = h('canvas'); const lmax = o.scale === 'row' ? null : gMax;
    drawCanvas(lg, 200, 12, (c) => { for (let x = 0; x < 200; x++) { c.fillStyle = o.heat ? heatColor(x / 199) : hexA('#444444', 0.18 + 0.82 * (x / 199)); c.fillRect(x, 0, 1, 12); } });
    legend.append(h('span', {}, 'Nałożenie zadań:'), h('span', {}, '1'), lg, h('span', {}, lmax == null ? 'najwięcej w wierszu' : String(lmax)), h('span', { class: 'muted' }, o.heat ? '(mapa ciepła)' : '(intensywność koloru operacji)'));
  }
  function drawCanvas(cv, w, hh, fn) {
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(w * dpr); cv.height = Math.round(hh * dpr); cv.style.width = w + 'px'; cv.style.height = hh + 'px';
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); fn(c);
  }
  paint();
}
