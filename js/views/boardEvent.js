// Okno szczegółów zdarzenia Tablicy (klik w zdarzenie na liście „Zdarzenia z ostatnich 7 dni”):
//  - operacja: która, kiedy, kto; dokument i postęp; rejestrujący operacje przewodnika; lista operacji 10…n (także puste) ze startem, końcem, osobami i czasem
//    (czas: koniec – start, a gdy koniec jest ponad godzinę po starcie następnej operacji w kolejności – do startu następnej; logic/boardDetail.js);
//  - dokument: kto, kiedy, czego dotyczy, postęp i kod QR dokumentu (ten sam układ, co czyta Skaner);
//  - pobranie płytek: jaka, ile, kto i kiedy, stan magazynu, zmiana / stanowisko (grafik) i co pracownik obrabiał (karta pracy z Raportów), historia pobierania;
//  - detal: dane z Listy detali i postęp.
// Dane czytane z bazy dopiero po kliknięciu (bez obciążania Tablicy).
import { h, modal, api, toast } from '../ui.js';
import { firebase } from '../fb.js';
import * as M from '../logic/mistrz.js';
import * as B from '../logic/boardDetail.js';
import { isoDay } from '../logic/boardFeed.js';
import { qrSvg } from '../logic/qr.js';
import { loadMistrz } from '../mistrzStore.js';
import { loadReg } from '../regStore.js';
import { getMode } from '../migrationStore.js';
import { scanPartInfoDb } from '../scanStore.js';
import { warnIcon, skipBar, clockWarnIcon } from './marks.js';

const t = (v) => String(v ?? '').trim();
const kv = (rows) => h('table', { class: 't', style: { fontSize: '12.5px', marginBottom: '6px' } }, h('tbody', {}, ...rows.filter((r) => r && r[1] !== '' && r[1] != null).map(([k, v]) => h('tr', {},
  h('td', { class: 'left', style: { color: '#555', whiteSpace: 'nowrap', paddingRight: '10px' } }, k), h('td', { class: 'left' }, v)))));
const head = (txt) => h('div', { style: { fontWeight: 700, margin: '8px 0 3px', color: '#1565c0' } }, txt);
const errBox = (e) => h('div', { class: 'err' }, e.code === 'permission-denied' ? 'Brak uprawnień do tych danych.' : 'Nie wczytano: ' + (e.message || e));
const pctText = (x) => (x === '' || x == null ? '' : M.pct(x));

let mistrzCache = { at: 0, p: null };
function mistrz() {
  if (!mistrzCache.p || Date.now() - mistrzCache.at > 60000) mistrzCache = { at: Date.now(), p: loadMistrz().catch((e) => { mistrzCache.p = null; throw e; }) };
  return mistrzCache.p;
}

/** Przycisk „🔎 Znajdź w przewodniku”: karta KTK (komis + nr KTK) z bazy „Baza_KTK.json” i podświetlona operacja [oper] (views/ktkBrowser.js). */
const guideBtn = (komis, ktk, oper) => h('div', { style: { margin: '2px 0 6px' } }, h('button', { class: 'btn primary', title: 'Otwiera kartę KTK tego przewodnika z bazy KTK (moduł „🔎 Wyszukiwarka”) i pokazuje na niej operację',
  onclick: async () => { try { (await import('./ktkBrowser.js')).findInGuide({ komis: t(komis), ktk: t(ktk), oper: oper == null ? null : t(oper) }); } catch (err) { toast('Nie otwarto przewodnika: ' + (err.message || err), true); } } }, oper == null ? '🔎 Pokaż przewodnik (KTK)' : '🔎 Znajdź w przewodniku'));

/** Otwiera okno szczegółów (analizy) zdarzenia [e] (z mergeFeed albo wiersza Rejestru operacji: { kind: 'ops', ref: { C, D, E, I, H }, at, who }).
 * [guide] – przycisk „🔎 Znajdź w przewodniku” (uprawnienie Wyszukiwarka › KTK). */
export function openEventDialog(e, { guide = false } = {}) {
  const box = h('div', { style: { minWidth: '560px', maxHeight: '72vh', overflow: 'auto' } }, h('p', { class: 'muted' }, 'Wczytywanie…'));
  const titles = { ops: 'Operacja', docs: 'Dokument', plates: 'Pobranie płytek', dreg: 'Detal' };
  const m = modal(titles[e.kind] || 'Zdarzenie', h('div', {}, box, h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => m.close() }, 'Zamknij'))), { wide: true });
  m.root.style.maxWidth = '96vw'; m.root.style.width = '940px';
  const fill = (...kids) => { box.replaceChildren(...[kids].flat(Infinity).filter(Boolean)); };
  const run = e.kind === 'ops' ? opDetail : e.kind === 'docs' ? docDetail : e.kind === 'plates' ? plateDetail : e.kind === 'dreg' ? detailDetail : null;
  if (!run) { fill(kv([['Zdarzenie', e.what], ['Kiedy', e.at], ['Kto', e.who]])); return; }
  run(e, guide).then((kids) => fill(kids)).catch((err) => fill(kv([['Zdarzenie', e.what], ['Kiedy', e.at], ['Kto', e.who]]), errBox(err)));
}

/** Wiersze dokumentu (rejestr i Ar. dok) i operacji (rejestr i archiwum) przewodnika komis + nr dok. */
function guide(data, C, D) {
  const k = M.eq(C) + '|' + M.eq(D), same = (r) => M.eq(r.v.C) + '|' + M.eq(r.v.D) === k;
  const docs = (data.docs || []).filter(same), docsArch = (data.docsArch || []).filter(same);
  const ops = [...(data.ops || []).filter(same), ...(data.opsArch || []).filter(same).map((r) => ({ ...r, arch: true }))];
  const calc = M.computeDocs([...docs, ...docsArch], data.ops || [], data.opsArch || []);
  return { doc: docs[0] || docsArch[0] || null, docArch: !docs.length && !!docsArch.length, calc: calc[0] || null, ops };
}
function docSummary(g) {
  if (!g.doc) return [kv([['Dokument', h('span', { style: { color: '#b00000' } }, 'Brak dokumentu w Rejestrze dokumentacji i w Ar. dok')]])];
  const v = g.doc.v, c = g.calc || {}, gaps = M.docGapsText(c);
  return [kv([
    ['Dokument', `${t(v.E)} ${t(v.F)}`.trim() + (g.docArch ? ' (Ar. dok)' : '')],
    ['Komis / nr dok', `${t(v.C)} / ${t(v.D)}`], ['Rysunek', t(v.G)], ['Id', t(v.H)], ['Ilość operacji', t(v.I)],
    ['Postęp', c.K ? `${c.K} (${pctText(c.M)})` : ''],
    ['Start obróbki', c.N ? M.fmtStamp(c.N) : ''], ['Koniec obróbki', c.P ? M.fmtStamp(c.P) : ''], ['Czas obróbki', c.O !== '' && c.O != null ? B.fmtDur(c.O * 3600000) : ''],
    ['Braki', gaps ? h('span', {}, M.docHasHole(c) ? warnIcon(13) : null, gaps) : ''],
  ])];
}

async function opDetail(e, withGuide = false) {
  const r = e.ref || B.parseOpWhat(e.what) || {};
  const data = (await mistrz()).data, g = guide(data, r.C, r.D);
  const marks = M.opMarks(data.ops || [], data.opsArch || []);
  const n = g.doc ? M.num(g.doc.v.I) : NaN, L = B.opTimeline(g.ops, n), me = M.num(r.E);
  const mk = marks({ C: r.C, D: r.D, E: r.E });
  const total = L.reduce((a, o) => a + (o.dur || 0), 0);
  const regs = B.registrants(g.ops);
  // ciągi co najmniej trzech pustych numerów (brak wpisu) – jeden wiersz „50-240”
  const shown = [];
  for (let i = 0; i < L.length;) {
    let j = i; while (L[i].missing && j + 1 < L.length && L[j + 1].missing) j++;
    if (L[i].missing && j - i >= 2) shown.push({ ...L[i], range: `${L[i].e}-${L[j].e}`, count: j - i + 1 }); else for (let q = i; q <= j; q++) shown.push(L[q]);
    i = j + 1;
  }
  const rows = shown.map((o) => {
    if (o.range) return h('tr', {}, h('td', { style: { background: '#f3f3f3', whiteSpace: 'nowrap' } }, o.range), h('td', { class: 'left', style: { background: '#f3f3f3' } }, h('i', { class: 'muted' }, 'brak')),
      h('td', { colspan: 4 }), h('td', { class: 'left', style: { fontSize: '11.5px', color: '#555' } }, `brak wpisu – ${o.count} operacji`));
    const om = o.missing ? { noStart: false, skip: [] } : marks({ C: r.C, D: r.D, E: o.e });
    const bg = o.missing ? '#f3f3f3' : o.status ? (M.cellColor('ops', { K: o.status }, 'A') || [''])[0] : '', fg = o.status ? ((M.cellColor('ops', { K: o.status }, 'A') || [])[1] || '') : '';
    return h('tr', { style: { outline: o.e === me ? '2px solid #1565c0' : '', outlineOffset: '-2px' } },
      h('td', { style: { position: 'relative', paddingLeft: om.skip.length ? '14px' : '4px', background: bg, color: fg, whiteSpace: 'nowrap' } },
        om.skip.length ? skipBar('Pominięto operację: ' + om.skip.slice().reverse().join(', '), true) : null, om.noStart ? warnIcon(12, 'Brak operacji startowej (10)') : null, om.late ? clockWarnIcon(12, M.lateText(om.late)) : null, String(o.e)),
      h('td', { class: 'left', style: { background: bg, color: fg } }, o.missing ? h('i', { class: 'muted' }, 'brak') : o.status),
      h('td', {}, o.start != null ? M.fmtStamp(o.start) : ''), h('td', {}, o.end != null ? M.fmtStamp(o.end) : ''),
      h('td', { class: 'left', style: { fontSize: '11.5px', whiteSpace: 'normal', wordBreak: 'break-word', maxWidth: '230px' } }, ...o.who.map((w) => h('div', {}, w))),   // każda osoba w osobnej linii – tabela nie rozjeżdża się wszerz
      h('td', { style: { fontWeight: 700, whiteSpace: 'nowrap' } }, B.fmtDur(o.dur)), h('td', { class: 'left', style: { fontSize: '11.5px', color: '#555' } }, o.note));
  });
  return [
    withGuide && r.C && r.D ? guideBtn(r.C, r.D, r.E) : null,
    kv([['Zdarzenie', h('span', {}, mk.noStart ? warnIcon(13, 'Brak operacji startowej (10)') : null, `Operacja ${t(r.E)} ${t(r.I)}`)], ['Kiedy', e.at], ['Kto', e.who || t(r.H)],
      ['Komis / przewodnik', `${t(r.C)} / ${t(r.D)}`],
      ['Uwagi', [mk.noStart ? 'Brak operacji startowej (10)' : '', mk.skip.length ? 'Pominięto operację: ' + M.opRanges(mk.skip) : ''].filter(Boolean).join('; ')]]),
    head('Dokument i postęp'), docSummary(g),
    head(`Rejestrujący operacje tego przewodnika (${regs.length})`),
    regs.length ? h('div', { style: { fontSize: '12.5px' } }, regs.map((x) => h('div', {}, `${x.who} – wpisów: ${x.count}` + (x.last != null ? ` · ostatni ${M.fmtStamp(x.last)}` : '')))) : h('div', { class: 'muted' }, 'brak'),
    head(`Operacje (${L.filter((o) => !o.missing).length} z ${L.length}) · suma czasów: ${B.fmtDur(total) || '–'}`),
    h('table', { class: 't', style: { fontSize: '12px', width: '100%' } },
      h('thead', {}, h('tr', {}, ...['Oper', 'Status', 'Start', 'Koniec', 'Kto', 'Czas', 'Uwagi'].map((x) => h('th', {}, x)))), h('tbody', {}, ...rows)),
    h('p', { class: 'muted', style: { fontSize: '11px' } }, `Czas: od startu do końca operacji; gdy koniec jest ponad ${B.FAR_MS / 3600000} h po starcie następnej operacji w kolejności (także po pominiętych) – do startu następnej. Wiersze „Usunięta” pominięte.`),
  ];
}

async function docDetail(e, withGuide = false) {
  const r = e.ref || {};
  const data = (await mistrz()).data;
  let C = r.C, D = r.D;
  if (!D) {   // zdarzenie bez ref – dokument po komisie, dacie i godzinie
    const p = B.parseDocWhat(e.what) || {}, [d, tm] = t(e.at).split(' ');
    const hit = [...(data.docs || []), ...(data.docsArch || [])].find((x) => M.eq(x.v.C) === M.eq(p.C) && isoDay(d) === t(x.v.A).slice(0, 10) && (!tm || t(x.v.B).startsWith(tm)));
    if (hit) { C = hit.v.C; D = hit.v.D; } else C = p.C;
  }
  const g = guide(data, C, D);
  const out = [withGuide && C && D ? guideBtn(C, D, null) : null, kv([['Zdarzenie', e.what], ['Zarejestrował', e.who], ['Kiedy', e.at]]), head('Dokument'), docSummary(g)];
  if (g.doc) {
    const code = B.docQrText(g.doc.v), q = h('div', { style: { width: '170px', height: '170px', background: '#fff' } });
    q.innerHTML = qrSvg(code, { px: 170, border: 2 });
    out.push(head('Kod QR dokumentu'), h('div', { style: { display: 'flex', gap: '12px', alignItems: 'flex-start' } }, q, h('pre', { style: { whiteSpace: 'pre-wrap', fontSize: '12px', userSelect: 'text', margin: 0 } }, code)));
  }
  return out;
}

async function detailDetail(e) {
  const r = e.ref || {};
  const data = (await mistrz()).data, k = [r.C, r.D, r.E, r.F].map(M.looseKey).join('|');
  const calc = M.computeDetailList(data.dlist || [], data.dreg || []);
  const i = (data.dlist || []).findIndex((x) => [x.v.B, x.v.D, x.v.E, x.v.F].map(M.looseKey).join('|') === k);
  const d = i >= 0 ? calc[i] : null;
  return [kv([['Zdarzenie', e.what], ['Kiedy', e.at], ['Kto', e.who]]), head('Lista detali'),
    d ? kv([['Komis', t(d.B)], ['Nazwa', t(d.C)], ['Rysunek', t(d.D)], ['Poz.', t(d.E)], ['Kpl.', t(d.F)], ['Zlecono', t(d.G)], ['Zrobiono', String(d.P)], ['Postęp', pctText(d.L)], ['Uwagi', t(d.O)]])
      : h('div', { class: 'muted' }, 'Detalu nie ma w Liście detali.')];
}

async function readDoc(coll, id) { const { sdk, db } = await firebase(); const s = await sdk.getDoc(sdk.doc(db, coll, id)); return s.exists() ? s.data() : null; }

async function plateDetail(e) {
  const r = e.ref || { ...(B.parsePlateWhat(e.what) || {}), who: e.who };
  const code = t(r.code), m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(t(r.at));
  const iso = m ? m[1] : isoDay(t(e.at).split(' ')[0]), hm = m && m[2] ? m[2] : t(e.at).split(' ')[1] || '';
  const out = [kv([['Płytka', code], ['Ilość', r.qty ? String(r.qty).replace('.', ',') + ' szt' : ''], ['Pobrał', r.who || e.who], ['Kiedy', e.at]])];
  // stan magazynu (jak podgląd w Skanerze)
  out.push(head('Stan'));
  try {
    const info = (await getMode('zp')) === 'db' ? await scanPartInfoDb(code) : await api('scanPartInfo', [code]);
    const p = (info && info.part) || null;
    out.push(p ? kv([['Stan', p.stan], ['Zapas', p.zapas], ['Dostępne', p.dostepne], ['Lokalizacja', p.location],
      ['Pasuje do narzędzi', (info.tools || []).slice(0, 12).map((x) => String(x.code).toUpperCase()).join(', ') + ((info.tools || []).length > 12 ? ' …' : '')]]) : h('div', { class: 'muted' }, 'Brak danych o stanie.'));
  } catch (err) { out.push(errBox(err)); }
  // zmiana, stanowisko i obróbka: pracownik z grafiku / obstawy (dopasowany po adresie), karta pracy tego dnia i zmiany
  out.push(head('Maszyna i obróbka (grafik, karta pracy)'));
  try {
    const sh = B.shiftOf(iso, hm);
    const { weekStart, dayIndex, obstOfDay, rowKey, rowName } = await import('../logic/raporty.js');
    const [gr, obst, day] = sh ? await Promise.all([readDoc('gr_meta', 'main').catch(() => null), readDoc('rap_obst', weekStart(sh.iso)).catch(() => null), readDoc('rap_days', sh.iso).catch(() => null)]) : [null, null, null];
    const people = ((gr && gr.people) || []).filter((p) => !p.sep);
    const slots = sh ? obstOfDay((obst && obst.cells) || {}, dayIndex(sh.iso), sh.shift) : [];
    const card = (day && day.rows) || {};
    const cardNames = Object.entries(card).filter(([k]) => sh && k.startsWith(sh.shift + '_')).map(([k, row]) => rowName(row, (slots.find((s) => rowKey(sh.shift, s.slot) === k) || {}).name));
    const who = B.matchPerson(r.who || e.who, [...slots.map((s) => s.name), ...cardNames, ...people.map((p) => p.name)]);
    if (!sh) out.push(h('div', { class: 'muted' }, 'Nie rozpoznano daty i godziny pobrania.'));
    else if (!who) out.push(h('div', { class: 'muted' }, `Nie dopasowano pracownika „${r.who || e.who}” do grafiku / obstawy (zmiana ${sh.shift}, ${M.display(sh.iso)}).`));
    else {
      const place = (people.find((p) => M.eq(p.name) === M.eq(who.name)) || {}).place || '';
      const slot = slots.find((s) => M.eq(s.name) === M.eq(who.name));
      const key = slot ? rowKey(sh.shift, slot.slot) : Object.keys(card).find((k) => k.startsWith(sh.shift + '_') && M.eq(rowName(card[k], '')) === M.eq(who.name));
      const ops = ((key && card[key] && card[key].ops) || []).filter((o) => o && (t(o.t) || t(o.c)));
      out.push(kv([['Pracownik', who.name + (who.how === 'nazwisko' ? ' (dopasowano po nazwisku)' : '')], ['Zmiana', `${sh.shift} · ${M.display(sh.iso)}` + (slot ? '' : ' (brak w obstawie)')], ['Stanowisko (grafik)', place || '–']]));
      out.push(ops.length ? h('table', { class: 't', style: { fontSize: '12px' } }, h('thead', {}, h('tr', {}, h('th', {}, 'Komis'), h('th', {}, 'Co obrabiał (karta pracy)'), h('th', {}, 'Godz.'))),
        h('tbody', {}, ...ops.map((o) => h('tr', {}, h('td', {}, t(o.c)), h('td', { class: 'left' }, t(o.t)), h('td', {}, t(o.h))))))
        : h('div', { class: 'muted' }, 'Brak wpisów w karcie pracy tej zmiany.'));
    }
  } catch (err) { out.push(errBox(err)); }
  // historia pobierania tej płytki
  try {
    const all = (await loadReg('zp')).filter((x) => M.eq(x.code) === M.eq(code)).sort((a, b) => (t(b.at) > t(a.at) ? 1 : t(b.at) < t(a.at) ? -1 : b.n - a.n));
    const sum = all.reduce((a, x) => a + (Number(String(x.qty).replace(',', '.')) || 0), 0);
    out.push(head(`Historia pobierania (${all.length} · razem ${String(Math.round(sum * 100) / 100).replace('.', ',')} szt)`),
      h('table', { class: 't', style: { fontSize: '12px' } }, h('thead', {}, h('tr', {}, h('th', {}, 'Kiedy'), h('th', {}, 'Ilość'), h('th', {}, 'Kto'))),
        h('tbody', {}, ...all.slice(0, 100).map((x) => h('tr', { style: { fontWeight: t(x.at) === t(r.at) ? 700 : 400 } }, h('td', {}, t(x.at).replace('T', ' ')), h('td', {}, String(x.qty).replace('.', ',')), h('td', { class: 'left' }, t(x.who)))))));
  } catch (err) { out.push(head('Historia pobierania'), errBox(err)); }
  return out;
}
