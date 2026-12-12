// Zestawienie Harmonogramu (poziomy III, II, I i komisy): tabele z filtrem i sortowaniem w każdej kolumnie (sheetTable – jak autofiltr arkusza),
// własne widoki 👁, kopiowanie do Excela. Czas zrealizowany przez pracowników – z kart pracy (Raporty / archiwum Kierownika, opcjonalnie plan wg Grafiku),
// rozbity na zmiany I, II, III.
import { h, clear, modal, toast } from '../ui.js';
import { sheetTable } from './sheetTable.js';
import { summaryRows, shiftRows, subtreeIds } from '../logic/harmSummary.js';
import { fmtDt } from '../logic/harmModel.js';

const n2 = (x) => (x == null || !Number.isFinite(x) ? '' : String(Math.round(x * 100) / 100).replace('.', ','));
const nz = (x) => (x ? n2(x) : '');
const dt = (ms) => (ms == null ? '' : fmtDt(ms));
const isoPl = (iso) => (iso ? iso.split('-').reverse().join('.') : '');
const SRC = { rap: 'Raporty', arch: 'archiwum', graf: 'Grafik (plan)' };

const OPS_COLS = [
  { key: 'levelName', title: 'Poziom', get: (r) => r.levelName },
  { key: 'lp', title: 'Lp', get: (r) => r.lp },
  { key: 'element', title: 'Opis operacji', get: (r) => r.element },
  { key: 'start', title: 'Start', isDate: true, get: (r) => dt(r.start) },
  { key: 'end', title: 'Koniec', isDate: true, get: (r) => dt(r.end) },
  { key: 'plan', title: 'Czas założony [h]', get: (r) => nz(r.plan) },
  { key: 'dur', title: 'Czas trwania start → koniec [h]', get: (r) => nz(r.dur) },
  { key: 'act', title: 'Czas zrealizowany przez pracowników [h]', get: (r) => nz(r.act) },
  { key: 'pct', title: '% założonego', get: (r) => (r.pct == null || !r.act ? '' : Math.round(r.pct) + '%') },
  { key: 'rest', title: 'Pozostało z założonego [h]', get: (r) => (r.plan ? n2(Math.max(0, r.plan - r.act)) : '') },
  { key: 'shI', title: 'Zm. I [h]', get: (r) => nz(r.sh.I) },
  { key: 'shII', title: 'Zm. II [h]', get: (r) => nz(r.sh.II) },
  { key: 'shIII', title: 'Zm. III [h]', get: (r) => nz(r.sh.III) },
  { key: 'workers', title: 'Pracownicy', get: (r) => r.workers.join(', ') },
  { key: 'komis', title: 'Komis', get: (r) => r.komis },
  { key: 'client', title: 'Klient', get: (r) => r.client },
  { key: 'stanowisko', title: 'Stanowisko', get: (r) => r.stanowisko },
  { key: 'status', title: 'Status', get: (r) => r.status },
  { key: 'actRap', title: 'Wykonane wg kart [h]', get: (r) => nz(r.actRap) },
  { key: 'actGraf', title: 'Plan wg Grafiku [h]', get: (r) => nz(r.actGraf) },
  { key: 'days', title: 'Dni pracy', get: (r) => (r.days ? String(r.days) : '') },
  { key: 'first', title: 'Pierwsza praca', isDate: true, get: (r) => dt(r.first) },
  { key: 'last', title: 'Ostatnia praca', isDate: true, get: (r) => dt(r.last) },
  { key: 'diff', title: 'Zrealizowany − założony [h]', get: (r) => (r.plan && r.act ? n2(r.act - r.plan) : '') },
  { key: 'subCount', title: 'Suboperacji / operacji komisu', get: (r) => (r.subCount ? String(r.subCount) : '') },
  { key: 'wysylka', title: 'Wysyłka', isDate: true, get: (r) => r.wysylka || '' },
  { key: 'dostawa', title: 'Dostawa', isDate: true, get: (r) => r.dostawa || '' },
  { key: 'late', title: 'Koniec po wysyłce', get: (r) => (r.late ? 'TAK' : '') },
];
const SHIFT_COLS = [
  { key: 'iso', title: 'Data', isDate: true, get: (r) => isoPl(r.iso) },
  { key: 'shift', title: 'Zmiana', get: (r) => r.shift },
  { key: 'name', title: 'Pracownik', get: (r) => r.name },
  { key: 'lp', title: 'Lp', get: (r) => r.lp },
  { key: 'element', title: 'Opis operacji', get: (r) => r.element },
  { key: 'h', title: 'Godziny [h]', get: (r) => n2(r.h) },
  { key: 'from', title: 'Od', isDate: true, get: (r) => dt(r.from) },
  { key: 'to', title: 'Do', isDate: true, get: (r) => dt(r.to) },
  { key: 'komis', title: 'Komis', get: (r) => r.komis },
  { key: 'station', title: 'Stanowisko', get: (r) => r.station },
  { key: 'kwew', title: 'K_Wew', get: (r) => r.kwew },
  { key: 'src', title: 'Źródło', get: (r) => SRC[r.src] || r.src },
  { key: 't', title: 'Opis z karty', get: (r) => r.t },
];
const WORKER_COLS = [
  { key: 'name', title: 'Pracownik', get: (r) => r.name },
  { key: 'h', title: 'Godziny [h]', get: (r) => n2(r.h) },
  { key: 'shI', title: 'Zm. I [h]', get: (r) => nz(r.sh.I) },
  { key: 'shII', title: 'Zm. II [h]', get: (r) => nz(r.sh.II) },
  { key: 'shIII', title: 'Zm. III [h]', get: (r) => nz(r.sh.III) },
  { key: 'days', title: 'Dni', get: (r) => String(r.days.size) },
  { key: 'shifts', title: 'Zmian (dzień × zmiana)', get: (r) => String(r.shifts.size) },
  { key: 'ops', title: 'Operacje', get: (r) => [...r.ops].join(', ') },
  { key: 'komis', title: 'Komisy', get: (r) => [...r.komis].join(', ') },
  { key: 'stations', title: 'Stanowiska', get: (r) => [...r.stations].join(', ') },
  { key: 'first', title: 'Pierwsza praca', isDate: true, get: (r) => dt(r.first) },
  { key: 'last', title: 'Ostatnia praca', isDate: true, get: (r) => dt(r.last) },
];
function workerRows(shifts) {
  const m = new Map();
  for (const e of shifts) {
    if (!m.has(e.name)) m.set(e.name, { name: e.name, h: 0, sh: { I: 0, II: 0, III: 0 }, days: new Set(), shifts: new Set(), ops: new Set(), komis: new Set(), stations: new Set(), first: e.from, last: e.to });
    const g = m.get(e.name);
    g.h += e.h; if (g.sh[e.shift] != null) g.sh[e.shift] += e.h;
    g.days.add(e.iso); g.shifts.add(e.iso + e.shift); g.ops.add(e.lp); if (e.komis) g.komis.add(e.komis); if (e.station) g.stations.add(e.station);
    g.first = Math.min(g.first, e.from); g.last = Math.max(g.last, e.to);
  }
  return [...m.values()].sort((a, b) => b.h - a.h);
}

const tsvOf = (cols, rows) => [cols.map((c) => c.title).join('\t'), ...rows.map((r) => cols.map((c) => String(c.get(r) ?? '').replace(/[\t\n]/g, ' ')).join('\t'))].join('\n');

/**
 * Okno zestawienia. [getRows]() → wiersze harmonogramu, [getResult]() → terminy, [getActual]() → { pieces } albo null, [actualControls](odśwież) → element z przyciskami
 * wczytania raportów / archiwum / wg grafiku, [rootId] – tylko gałąź tej operacji, [title], [onOpen](id) – szczegóły operacji (klik wiersza).
 */
export function openHarmSummary({ getRows, getResult, getActual, actualControls, rootId = null, komis = null, getKomisInfo = () => null, title = 'Zestawienie operacji', onOpen = null }) {
  const tabs = [
    { id: 'ops', label: 'Komisy i operacje (IV, III, II, I)', cols: OPS_COLS },
    { id: 'shifts', label: 'Pracownicy na zmianach', cols: SHIFT_COLS },
    { id: 'workers', label: 'Pracownicy – suma', cols: WORKER_COLS },
  ].filter((t) => !t.skip);
  const tables = Object.fromEntries(tabs.map((t) => [t.id, sheetTable({ storageKey: 'harmSum.' + t.id, defaultVisible: t.id === 'ops' ? 14 : 20, onRow: t.id === 'ops' && onOpen ? (r) => onOpen(r.id, r) : null,
    rowStyle: t.id === 'ops' ? (r) => (r.level >= 4 ? { fontWeight: 700, background: '#fff2cc', borderTop: '2px solid #bf9000' } : r.level === 3 ? { fontWeight: 700, background: '#eef3fb' } : r.level === 2 ? { fontWeight: 600, background: '#f6f8fc' } : null) : t.id === 'shifts' ? (r) => (r.src === 'graf' ? { fontStyle: 'italic', color: '#555' } : null) : null })]));
  let cur = tabs[0].id, data = {};
  const head = h('div', {}), tabBar = h('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap' } }), holder = h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } });
  const copyBtn = h('button', { class: 'btn small', title: 'Kopiuj wiersze widoczne po filtrach jako tabelę (wklejenie do Excela)', onclick: async () => {
    const t = tabs.find((x) => x.id === cur), rows = data[cur] || [];
    try { await navigator.clipboard.writeText(tsvOf(t.cols, rows)); toast(`Skopiowano ${rows.length} wierszy (wszystkie kolumny, bez filtrów).`); } catch { toast('Nie udało się skopiować.', true); }
  } }, '⧉ Kopiuj do Excela');
  const show = (id) => {
    cur = id;
    for (const b of tabBar.children) b.classList.toggle('primary', b.dataset.id === id);
    clear(holder); holder.append(tables[id].el);
  };
  for (const t of tabs) tabBar.append(h('button', { class: 'btn small', 'data-id': t.id, onclick: () => show(t.id) }, t.label));
  tabBar.append(copyBtn);
  const fill = () => {
    const rows = getRows() || [], result = getResult(), act = getActual();
    const pieces = act ? act.pieces : null;
    const sum = summaryRows(rows, result, pieces, { rootId, komis }, getKomisInfo());
    const kOk = (r) => komis == null || String(r.komis || '').trim() === String(komis).trim();
    const keep = rootId ? new Set(subtreeIds(rows.filter((r) => !r.komisRow)).get(rootId) || [rootId]) : komis != null ? new Set(rows.filter((r) => !r.komisRow && kOk(r)).map((r) => r.id)) : null;
    const byId = new Map(rows.map((r) => [r.id, r]));
    const sh = shiftRows(pieces, byId, keep);
    data = { ops: sum, shifts: sh, workers: workerRows(sh) };
    for (const t of tabs) tables[t.id].setData(t.cols, data[t.id], (r, c) => c.get(r));
    clear(head);
    const ops = sum.filter((r) => r.level < 4), tot = ops.filter((r) => !r.depth || (rootId && r.id === rootId));
    const P = tot.reduce((a, r) => a + r.plan, 0), A = tot.reduce((a, r) => a + r.act, 0);
    head.append(actualControls(fill),
      h('div', { style: { margin: '4px 0', fontWeight: 600 } }, (rootId ? '' : `Komisów (IV): ${sum.length - ops.length} · `) + `Operacji: ${ops.length} (III: ${ops.filter((r) => r.level === 3).length}, II: ${ops.filter((r) => r.level === 2).length}, I: ${ops.filter((r) => r.level === 1).length}) · założone ${n2(P)} h · zrealizowane przez pracowników ${n2(A)} h` + (P ? ` (${Math.round(A / P * 100)}%)` : '') + ` · wpisów pracowników na zmianach: ${sh.length}`),
      ...(act ? [] : [h('div', { class: 'muted', style: { fontSize: '12px' } }, 'Czas zrealizowany: dane z kart pracy nie są wczytane – użyj przycisków powyżej.')]),
      h('div', { class: 'muted', style: { fontSize: '11px' } }, 'Czas zrealizowany = godziny z kart pracy przypisane operacji i jej potomkom (komis karty = komis operacji, maszyna = stanowisko; wpis leży od początku zmiany: I 6:00, II 14:00, III 22:00). Kliknięcie nagłówka kolumny: filtr i sortowanie. Poziom IV = komis (suma operacji głównych komisu, żółty wiersz) – filtr kolumny Poziom pokazuje wybrane poziomy. Kliknięcie wiersza: szczegóły operacji albo podsumowanie komisu.'));
  };
  const m = modal(title, h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', height: '78vh' } }, head, tabBar, holder,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'))), { wide: true });
  Object.assign(m.root.style, { width: '94vw', maxWidth: '94vw', maxHeight: '94vh', overflow: 'hidden', display: 'flex', flexDirection: 'column' });
  fill();
  show(cur);
  return { refresh: fill, close: () => m.close() };
}
