// Kierownik – zakładka „Wypłaty i premie”: lista płac miesiąca = godziny × stawka godzinowa + premia (podstawowa 300 zł co 50 zł, pomniejszana proporcjonalnie
// za L4), wyrównanie stawki i ręczne korekty. Godziny: raporty (historia Kierownika) albo Grafik; L4 i dni robocze: Grafik + święta. Logika: logic/payroll.js,
// baza: kier_pay (tylko GOD – kierownikStore.js). Dostęp: kierownik.wyplaty (podgląd) i kierownik.wyplatyEdit (stawki, zasady, korekty) w tabeli uprawnień.
import { h, clear, toast, modal } from '../ui.js';
import * as P from '../logic/payroll.js';
import * as K from '../logic/kierownik.js';
import { stationFor } from '../logic/kierStations.js';
import { loadPay, savePay, loadAdj, saveAdj, loadGrafikMonth, loadCompetence } from '../kierownikStore.js';
import { points as skillPoints } from '../logic/competence.js';
import { dataTable, copyText } from './kierTable.js';
import { fetchReportRows, monthIsos } from './kierLive.js';
import { kpi } from './kierCharts.js';
import { loadLogo } from './harmShare.js';
import { helmetImg } from './foremanUi.js';
import { helmetHtml } from '../logic/foreman.js';
import { section, row, note, select, labeled, f0, f2, plDate } from './kierUi.js';

const zl = (x) => (x === null || x === undefined ? '' : f2(x) + ' zł');
const inp = (value, { type = 'text', w = '100%', ph = '', step = '' } = {}) => h('input', { type, value: value ?? '', placeholder: ph, step, style: { width: w, padding: '3px 5px', boxSizing: 'border-box' } });

export function tabWyplaty(box, X) {
  const v = X.view.wyplaty ||= { ym: '', pay: null, by: {}, busy: false };
  // miesiące: archiwum + bieżący (i poprzedni, jeśli jeszcze nie przeniesiony) – bieżący miesiąc kierownik widzi od razu, z modułu Raporty (przydzielanie premii)
  const canEdit = !!X.acc.wyplatyEdit, arch = new Set(X.ds.months), curYm = X.today.slice(0, 7), prevYm = K.monthKey(K.addDays(K.firstDayOf(curYm), -1));
  const months = [...new Set([...arch, curYm, prevYm])].sort().reverse();
  if (!v.ym || !months.includes(v.ym)) v.ym = curYm;
  const ym = v.ym, cur = v.by[ym], isLive = !arch.has(ym);
  if (!v.pay || !cur || (isLive && !cur.live)) {
    box.append(h('div', { class: 'kr-loading' }, h('div', { class: 'kr-spin' }), h('div', {}, 'Wczytuję stawki, korekty i Grafik…')));
    if (!v.busy) {
      v.busy = true;
      (async () => {
        try {
          if (!v.pay) v.pay = await loadPay();
          if (v.kp === undefined) v.kp = await loadCompetence();   // punkty umiejętności (kp/main; bez dostępu – null, kolumna pusta)
          if (!v.by[ym]) { const adj = await loadAdj(ym); let graf = null, grafErr = ''; try { graf = await loadGrafikMonth(ym); } catch (e) { grafErr = e.message || String(e); } v.by[ym] = { adj, graf, grafErr }; }
          if (isLive && !v.by[ym].live) {
            try { const upTo = ym === curYm ? X.today : ''; const res = await fetchReportRows(monthIsos(ym, upTo)); v.by[ym].live = { recs: res.rows.map((r) => ({ date: r.date, name: X.ds.nameCanon.canon(r.name), h: r.h, nh: r.nh || 0 })), days: res.days, upTo: upTo || K.lastDayOf(ym) }; }
            catch (e) { v.by[ym].live = { recs: [], days: 0, upTo: '', err: e.message || String(e) }; }
          }
        } catch (e) { toast('Wypłaty: ' + (e.message || e) + (/permission/i.test(String(e.message)) ? ' – opublikuj ponownie reguły Firestore (kier_pay, tylko GOD).' : ''), true); v.pay = v.pay || { rules: P.cleanRules(null), emps: new Map() }; v.by[ym] = v.by[ym] || { adj: new Map(), graf: null, grafErr: 'brak odczytu' }; }
        v.busy = false; if (X.tab === 'wyplaty') X.refresh();
      })();
    }
    return;
  }
  const { rules, emps } = v.pay, { adj, graf, grafErr } = cur;
  const rows = P.buildPayroll({ ym, recs: isLive ? cur.live.recs : X.ds.recs, emps, adj, rules, people: graf ? graf.people : [], codes: graf ? graf.codes : {}, holidays: graf ? graf.holidays : new Set() });
  for (const r of rows) { const st = stationFor(r.place, X.stations); r.stanowisko = st ? st.name : r.place || ''; const kp = v.kp, kpp = kp && r.pid ? (kp.people || {})[r.pid] : null; r.skillPts = kpp ? skillPoints(kpp, kp.skills || []) : null; }
  const tot = (k) => rows.reduce((s, r) => s + (r[k] || 0), 0);

  // ---- pasek ----
  const msel = select(months.map((m) => [m, K.monthLabel(m) + (arch.has(m) ? '' : m === curYm ? ' (bieżący – z Raportów)' : ' (z Raportów)')]), ym, (x) => { v.ym = x; X.refresh(); });
  box.append(row(labeled('Miesiąc', msel),
    h('button', { class: 'btn small', title: 'Podstawa premii, krok, nieobecności, źródło godzin', onclick: () => rulesDialog() }, '⚙ Zasady premiowania'),
    h('button', { class: 'btn small', title: 'Stawki godzinowe, premia bazowa, wyrównanie stawki, powiązanie z Grafikiem', onclick: () => ratesDialog() }, '👥 Stawki pracowników'),
    h('button', { class: 'btn small', title: 'Wczytaj ponownie stawki, korekty i Grafik z bazy', onclick: () => { v.pay = null; v.by = {}; v.kp = undefined; X.refresh(); } }, '⟳')));
  const missing = rows.filter((r) => !r.hasRate), unlinked = rows.filter((r) => !r.linked && r.hours > 0);
  box.append(h('div', { class: 'kr-kpis' }, kpi('Pracowników', f0(rows.length)), kpi('Godziny', f0(tot('hours'))), kpi('Brutto za godziny', zl(tot('gross'))), kpi('Premie przyznane', zl(tot('granted'))), ...(tot('foremanPay') ? [kpi('Stawki brygadzistowskie', zl(tot('foremanPay')), `${rows.filter((r) => r.isForeman).length} brygadzistów`)] : []), kpi('Korekty ±', zl(tot('add'))),
    kpi('Razem do wypłaty', zl(tot('total')), `${rows.length} osób`, { color: '#2e7d32' }), ...(missing.length ? [kpi('Bez stawki', String(missing.length), 'uzupełnij w „Stawki pracowników”', { color: '#c62828' })] : [])));
  const warn = [];
  if (isLive) warn.push(cur.live.err ? `Nie udało się odczytać Raportów (${cur.live.err}).` : `${K.monthLabel(ym)} jest jeszcze poza archiwum – godziny z modułu Raporty (karty z ${cur.live.days} dni, do ${plDate(cur.live.upTo)}). ${ym === curYm ? 'Wartości rosną z każdym dniem; po upływie miesiąca raport przenosi się do archiwum (Kierownik → Dane i import).' : 'Miesiąc zakończony – przenieś go do archiwum (Kierownik → Dane i import).'}`);
  const when = v.pay.at ? new Date(v.pay.at).toLocaleString('pl-PL') : '';
  box.append(h('div', { class: 'muted', style: { fontSize: '12px', margin: '2px 0' } }, v.pay.exists ? `Zasady i stawki są zapisane w bazie Firebase (kier_pay) – wspólne dla wszystkich użytkowników z dostępem. Ostatnia zmiana: ${v.pay.by || '—'}, ${when}.` : 'Zasady i stawki nie są jeszcze zapisane w bazie – zapisz je w „Zasady premiowania” i „Stawki pracowników” (zapis w Firebase, wspólny dla wszystkich z dostępem).'));
  if (grafErr) warn.push(`Grafik niedostępny (${grafErr}) – nieobecności L4 nie są uwzględnione, premie liczone bez pomniejszeń.`);
  else if (unlinked.length) warn.push(`Nie rozpoznano w Grafiku (L4 = 0): ${unlinked.slice(0, 8).map((r) => r.name).join(', ')}${unlinked.length > 8 ? '…' : ''} – wskaż osobę w „Stawki pracowników”.`);
  if (rules.hoursSource === 'grafik') warn.push('Godziny liczone z Grafiku (kody zmian), nie z raportów.');
  box.append(note(`Zasady: premia ${f0(rules.base)} zł co ${f0(rules.step)} zł, pomniejszana proporcjonalnie za ${rules.absCodes.join(', ')} (dni robocze miesiąca: ${rows[0] ? rows[0].workdays : '–'}); wypłata = (godziny + nadgodziny × dopłata) × stawka + premia podstawowa + premia uznaniowa (+ wyrównanie stawki × godziny płatne i korekty). Kliknij wiersz, aby wpisać premię ręczną lub korektę.`));
  for (const w of warn) box.append(h('div', { class: 'panel', style: { margin: '4px 0', padding: '6px 10px', borderLeft: '4px solid #ef6c00' } }, w));

  const mark = (r) => (r.equalizing ? ' ⚖' : '') + (r.manual ? ' ✎' : '');
  let tbl = null;
  const mailBtn = h('button', { class: 'btn small primary', title: 'Tabela do wklejenia w mailu: Pracownik | stanowisko | premia regulaminowa | premia uznaniowa (z wyrównaniem) | premia przyznana | brygadzista', onclick: () => mailDialog(tbl ? tbl.view() : rows) }, '📧 Tabela do maila');
  tbl = dataTable({ toolbar: [mailBtn], copyPicker: true, myViews: true, name: 'wyplaty', height: 560, rows, sort: { key: 'name', dir: 1 }, onRow: (r) => adjDialog(r),
    cols: [
      { key: 'name', label: 'Pracownik', w: 170, render: (r) => h('span', { title: r.person ? 'Grafik: ' + r.person : 'Brak powiązania z Grafikiem' }, ...(r.isForeman ? [helmetImg()] : []), r.name + mark(r)) },
      { key: 'stanowisko', label: 'Stanowisko', w: 100, style: (r) => (X.stationStyle ? X.stationStyle(r.place) : null), title: 'Miejsce pracy z Grafiku; kolor stanowiska jak w Grafiku i Harmonogramie' },
      { key: 'skillPts', label: 'Punkty umiej.', num: true, fmt: (x) => (x === null || x === undefined ? '' : f2(x)), w: 90, title: v.kp ? 'Punkty całościowe umiejętności z matrycy kompetencji (suma: poziom × waga)' : 'Punkty umiejętności: brak dostępu do matrycy kompetencji (MASTER lub GOD)' },
      { key: 'rate', label: 'Stawka zł/h', num: true, fmt: (x) => (x ? f2(x) : '—'), w: 90 },
      { key: 'hours', label: 'Godziny', num: true, sum: true, fmt: (x) => f2(x), w: 80 }, { key: 'nh', label: 'w tym nadg.', num: true, sum: true, fmt: (x) => f2(x), w: 86 }, { key: 'paid', label: 'Godz. płatne', num: true, sum: true, fmt: (x) => f2(x), w: 90, title: 'Godziny + nadgodziny × dopłata (100% = nadgodziny liczone podwójnie)' },
      { key: 'gross', label: 'Brutto za godz.', num: true, sum: true, fmt: zl, w: 120 },
      { key: 'workdays', label: 'Dni rob.', num: true, w: 66 }, { key: 'absDays', label: `Dni ${rules.absCodes[0]}`, num: true, sum: true, w: 66 },
      { key: 'factor', label: 'Mnożnik premii', num: true, fmt: (x) => f2(x), w: 100 },
      { key: 'bonus', label: 'Premia wyliczona', num: true, sum: true, fmt: zl, w: 120, title: 'Premia regulaminowa (podstawa × mnożnik, zaokrąglona; albo ręcznie wpisana ✎)' },
      { key: 'uzn', label: 'Premia uznaniowa', num: true, sum: true, fmt: (x) => (x ? zl(x) : ''), w: 120 },
      { key: 'equal', label: 'Wyrównanie stawki', num: true, sum: true, fmt: (x) => (x ? zl(x) : ''), w: 120 },
      { key: 'granted', label: 'Premia przyznana', num: true, sum: true, fmt: zl, w: 125, title: 'Wyliczona + uznaniowa + wyrównanie stawki' },
      { key: 'foremanPay', label: 'Brygadzista', num: true, sum: true, fmt: (x) => (x ? zl(x) : ''), w: 110, title: 'Stawka brygadzistowska – dla osób oznaczonych jako brygadzista w Kompetencjach (kasku przy nazwisku)' },
      { key: 'add', label: 'Korekta ±', num: true, sum: true, fmt: (x) => (x ? zl(x) : ''), w: 90 },
      { key: 'total', label: 'Razem brutto + premia', num: true, sum: true, fmt: zl, w: 150, bar: true }, { key: 'note', label: 'Uwagi', w: 160 }] });
  box.append(section(`Lista płac – ${K.monthLabel(ym)}`, tbl.el));

  // ---- okna ----
  function rulesDialog() {
    if (!canEdit) return toast('Zmiana zasad wymaga uprawnienia „Wypłaty: zmiana stawek, zasad i korekt”.', true);
    const base = inp(rules.base, { type: 'number', w: '110px' }), step = inp(rules.step, { type: 'number', w: '110px' }), abs = inp(rules.absCodes.join(', '), { w: '180px' }), nhx = inp(rules.nhPct, { type: 'number', w: '110px' }), fmr = inp(rules.foremanRate, { type: 'number', w: '110px' }), fpr = h('input', { type: 'checkbox', checked: rules.foremanProrate !== false });
    const rnd = select(P.ROUNDING, rules.rounding, () => {}), src = select(P.HOURS_SOURCES, rules.hoursSource, () => {});
    const m = modal('Zasady premiowania i wypłat', h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 16px', alignItems: 'center' } },
      labeled('Premia podstawowa [zł]', base), labeled('Krok premii [zł]', step), labeled('Zaokrąglanie do kroku', rnd), labeled('Kody pomniejszające premię (Grafik)', abs),
      labeled('Dopłata do nadgodzin [%] (100 = liczone podwójnie)', nhx), labeled('Źródło godzin', src), labeled('Stawka brygadzistowska [zł/mies.]', fmr), h('label', { style: { fontSize: '12px' } }, fpr, ' stawka brygadzistowska proporcjonalnie do dni roboczych w okresach brygadzisty'),
      h('div', { class: 'muted', style: { gridColumn: '1 / -1', fontSize: '12px' } }, 'Premia pracownika = podstawa × (1 − dni z kodem nieobecności / dni robocze miesiąca), zaokrąglona do kroku. Dni robocze: pon–pt bez świąt z Ustawień programu. Kody oddziel przecinkami (np. L4, OP). Stawkę brygadzistowską dostają osoby, które w kolumnie Brygadzista (Kompetencje → Dane) mają okres obejmujący dany miesiąc (do 3 okresów od–do); w liście płac to osobna kolumna wliczana do kwoty razem. Pozostałe zasady uzupełnimy później.'),
      h('div', { class: 'actions', style: { gridColumn: '1 / -1' } }, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'),
        h('button', { class: 'btn primary', onclick: async () => {
          const next = P.cleanRules({ base: base.value, step: step.value, rounding: rnd.value, absCodes: abs.value, nhPct: nhx.value, hoursSource: src.value, foremanRate: fmr.value, foremanProrate: fpr.checked });
          try { await savePay({ rules: next, emps }, X.me()); v.pay.rules = next; v.pay.by = X.me(); v.pay.at = Date.now(); v.pay.exists = true; toast('Zapisano zasady w bazie (Firebase) – widzą je wszyscy z dostępem.'); m.close(); X.refresh(); } catch (e) { toast('Zapis: ' + (e.message || e), true); }
        } }, 'Zapisz'))));
  }
  function ratesDialog() {
    const people = graf ? graf.people.filter((p) => !p.sep && p.name) : [];
    const recent = new Set(X.ds.recs.filter((r) => r.date >= K.addDays(X.ds.maxDate || ym + '-28', -400)).map((r) => r.name));
    const names = [...new Set([...recent, ...emps.keys()])].sort((a, b) => a.localeCompare(b, 'pl'));
    const ctl = new Map();
    const mk = (name) => {
      const e = emps.get(name) || {}, auto = P.matchPerson(name, people);
      const rate = inp(e.rate || '', { type: 'number', w: '80px', step: '0.01' }), bb = inp(e.bonusBase ?? '', { type: 'number', w: '80px', ph: String(rules.base) }), tg = inp(e.targetRate ?? '', { type: 'number', w: '80px', step: '0.01', ph: '—' });
      const gs = h('select', { style: { width: '170px', padding: '3px' } }, h('option', { value: '' }, auto ? `auto: ${auto.name}` : '(nie rozpoznano)'), ...people.map((p) => h('option', { value: p.id, selected: p.id === e.grafik }, p.name)));
      const act = h('input', { type: 'checkbox', checked: e.active !== false }), nt = inp(e.note || '', { w: '140px' });
      ctl.set(name, { rate, bb, tg, gs, act, nt });
      const tr = h('tr', {}, h('td', { style: { whiteSpace: 'nowrap' } }, name), h('td', {}, rate), h('td', {}, bb), h('td', {}, tg), h('td', {}, gs), h('td', { style: { textAlign: 'center' } }, act), h('td', {}, nt)); tr.dataset.name = name.toLowerCase(); return tr;
    };
    const q = h('input', { type: 'search', placeholder: 'Szukaj pracownika…', style: { padding: '4px 6px', width: '220px' } });
    const tbody = h('tbody', {}, ...names.map(mk));
    q.addEventListener('input', () => { const s = q.value.trim().toLowerCase(); for (const tr of tbody.children) tr.style.display = !s || tr.dataset.name.includes(s) ? '' : 'none'; });
    const m = modal('Stawki pracowników', h('div', {}, row(q, h('span', { class: 'muted' }, canEdit ? 'Stawka [zł/h brutto]. Premia bazowa: puste = z zasad. Stawka docelowa: tylko dla osób z wyrównaniem stawki (np. Bartek Turek) – dodatek (docelowa − stawka) × godziny płatne, np. (184 + 24) × (42 − 36).' : 'Podgląd (brak prawa zmiany).')),
      h('div', { style: { maxHeight: '60vh', overflow: 'auto', marginTop: '6px' } }, h('table', { class: 'kr-tbl' },
        h('thead', {}, h('tr', {}, ...['Pracownik', 'Stawka zł/h', 'Premia bazowa', 'Stawka docelowa', 'Osoba w Grafiku', 'Aktywny', 'Uwagi'].map((t) => h('th', { style: { textAlign: 'left', padding: '3px 6px' } }, t)))), tbody)),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, canEdit ? 'Anuluj' : 'Zamknij'), canEdit ? h('button', { class: 'btn primary', onclick: async () => {
        const next = new Map();
        for (const [name, c] of ctl) {
          const e = { rate: Number(String(c.rate.value).replace(',', '.')) || 0, bonusBase: c.bb.value.trim() === '' ? null : Number(c.bb.value.replace(',', '.')), targetRate: c.tg.value.trim() === '' ? null : Number(c.tg.value.replace(',', '.')), grafik: c.gs.value, active: c.act.checked, note: c.nt.value.trim() };
          if (e.rate || e.bonusBase != null || e.targetRate != null || e.grafik || e.note || e.active === false || emps.has(name)) next.set(name, e);
        }
        for (const [n, e] of emps) if (!next.has(n)) next.set(n, e);
        try { await savePay({ rules, emps: next }, X.me()); v.pay.emps = next; v.pay.by = X.me(); v.pay.at = Date.now(); v.pay.exists = true; toast('Zapisano stawki w bazie (Firebase) – widzą je wszyscy z dostępem.'); m.close(); X.refresh(); } catch (e) { toast('Zapis: ' + (e.message || e), true); }
      } }, 'Zapisz stawki') : null)), { wide: true, sticky: true });
  }
  function adjDialog(r) {
    const a = adj.get(r.name) || {}, bo = inp(a.bonusOverride ?? '', { type: 'number', w: '120px', ph: String(r.bonusCalc) }), uz = inp(a.uzn || '', { type: 'number', w: '120px', step: '0.01', ph: '0' }), add = inp(a.add || '', { type: 'number', w: '120px', step: '0.01', ph: '0' }), nt = inp(a.note || '');
    const line = (l, val) => h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '20px' } }, h('span', {}, l), h('b', {}, val));
    const m = modal(`${r.name} – ${K.monthLabel(ym)}`, h('div', { style: { minWidth: '420px' } },
      line('Godziny', `${f2(r.hours)} h (w tym nadg. ${f2(r.nh)}) → płatne ${f2(r.paid)} h`), line('Stawka', r.rate ? f2(r.rate) + ' zł/h' : 'brak – uzupełnij w „Stawki pracowników”'), line('Brutto za godziny', zl(r.gross)),
      line('Dni robocze / nieobecne', `${r.workdays} / ${r.absDays}`), line('Mnożnik premii', f2(r.factor)), line('Premia wyliczona', `${zl(r.bonusCalc)} (podstawa ${zl(r.base)})`), line('Wyrównanie stawki', zl(r.equal)), line('Premia uznaniowa', zl(r.uzn)), line('Razem', zl(r.total)),
      h('hr'), labeled('Premia ręczna [zł] (puste = wyliczona)', bo), labeled('Premia uznaniowa [zł] (dodawana do premii podstawowej)', uz), labeled('Korekta ± [zł]', add), labeled('Uwagi', nt),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, canEdit ? 'Anuluj' : 'Zamknij'), canEdit ? h('button', { class: 'btn primary', onclick: async () => {
        const next = new Map(adj), item = { bonusOverride: bo.value.trim() === '' ? null : Number(bo.value.replace(',', '.')), add: Number(String(add.value).replace(',', '.')) || 0, uzn: Number(String(uz.value).replace(',', '.')) || 0, note: nt.value.trim() };
        if (item.bonusOverride == null && !item.add && !item.uzn && !item.note) next.delete(r.name); else next.set(r.name, item);
        try { await saveAdj(ym, next, X.me()); cur.adj = next; toast('Zapisano korektę.'); m.close(); X.refresh(); } catch (e) { toast('Zapis: ' + (e.message || e), true); }
      } }, 'Zapisz') : null)));
  }
  /** Tabela do maila (jak w Raportach). Domyślny układ: Pracownik | Stanowisko | Premia regulaminowa | Premia uznaniowa (z wyrównaniem stawki) | Premia przyznana | Brygadzista.
   *  „Kopiuj tabelę” otwiera okno wyboru kolumn do udostępnienia. Nazwisko i stanowisko w kolorze stanowiska, tabela dopasowana do tekstu, tytuł „Premia za …”, stopka z datą, autorem, wersją i logo (15 mm). */
  function mailDialog(list) {
    const MC = [
      { key: 'name', label: 'Pracownik', get: (r) => r.name }, { key: 'stanowisko', label: 'Stanowisko', get: (r) => r.stanowisko },
      { key: 'rate', label: 'Stawka zł/h', get: (r) => (r.rate ? f2(r.rate) : ''), right: true }, { key: 'hours', label: 'Godziny', get: (r) => f2(r.hours), right: true }, { key: 'paid', label: 'Godz. płatne', get: (r) => f2(r.paid), right: true },
      { key: 'gross', label: 'Brutto za godziny', get: (r) => kw(r.gross), right: true, sum: (r) => r.gross },
      { key: 'bonus', label: 'Premia regulaminowa', get: (r) => kw(r.bonus), right: true, sum: (r) => r.bonus },
      { key: 'uznEq', label: 'Premia uznaniowa', get: (r) => kw(r.uzn + r.equal), right: true, sum: (r) => r.uzn + r.equal, hint: 'zawiera wyrównanie stawki' },
      { key: 'equal', label: 'Wyrównanie stawki', get: (r) => kw(r.equal), right: true, sum: (r) => r.equal }, { key: 'uzn', label: 'Premia uznaniowa (bez wyrównania)', get: (r) => kw(r.uzn), right: true, sum: (r) => r.uzn },
      { key: 'granted', label: 'Premia przyznana', get: (r) => kw(r.granted), right: true, sum: (r) => r.granted }, { key: 'foremanPay', label: 'Brygadzista', get: (r) => (r.foremanPay ? kw(r.foremanPay) : ''), right: true, sum: (r) => r.foremanPay, hint: 'stawka brygadzistowska' },
      { key: 'add', label: 'Korekta ±', get: (r) => kw(r.add), right: true, sum: (r) => r.add }, { key: 'total', label: 'Razem brutto + premia', get: (r) => kw(r.total), right: true, sum: (r) => r.total }, { key: 'note', label: 'Uwagi', get: (r) => r.note },
    ];
    const DEF = ['name', 'stanowisko', 'bonus', 'uznEq', 'granted', 'foremanPay'];
    let sel = DEF; try { const sv = JSON.parse(localStorage.getItem('kr.mailcols') || 'null'); if (Array.isArray(sv) && sv.some((k) => MC.some((c) => c.key === k))) sel = sv; } catch { /* bez pamięci */ }
    function kw(x) { return f2(x) + ' zł'; }
    let only = false, logo = null; loadLogo(256).then((d) => { logo = d; render(); });
    const holder = h('div', { style: { maxHeight: '380px', overflow: 'auto', border: '1px solid #ccc', padding: '8px', background: '#fff', color: '#000' } }), info = h('div', { class: 'muted', style: { fontSize: '12px', margin: '4px 0' } });
    const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const F = 'font-family:Calibri,Arial,sans-serif;';
    const td = (t, o = {}) => `<td style="border:1px solid #999;padding:2px 8px;${F}font-size:12px;white-space:nowrap;${o.bg ? `background:${o.bg};color:${o.color || '#000'};font-weight:600;` : ''}${o.right ? 'text-align:right;' : ''}${o.bold ? 'font-weight:700;' : ''}">${o.pre || ''}${esc(t)}</td>`;
    const th = (t, right) => `<th style="border:1px solid #999;padding:2px 8px;${F}font-size:12px;font-weight:700;white-space:nowrap;background:#d9d9d9;text-align:${right ? 'right' : 'left'}">${esc(t)}</th>`;
    const monthName = `${K.MONTHS_PL[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`, title = `Premia za ${monthName}`;
    const build = () => {
      const cs = MC.filter((c) => sel.includes(c.key)), rs = list.filter((r) => !only || r.granted > 0), n = cs.length || 1;
      const data = rs.map((r) => cs.map((c) => c.get(r))), sums = cs.map((c, i) => (i === 0 ? 'Razem' : c.sum ? kw(rs.reduce((a, r) => a + c.sum(r), 0)) : ''));
      const trs = rs.map((r, ri) => { const stl = X.stationStyle ? X.stationStyle(r.place) : null; return `<tr>${cs.map((c, ci) => td(data[ri][ci], { right: c.right, ...(c.key === 'name' && r.isForeman ? { pre: helmetHtml(14) } : {}), ...((c.key === 'name' || c.key === 'stanowisko') && stl ? { bg: stl.background, color: stl.color } : {}) })).join('')}</tr>`; });
      const d = new Date(), p2 = (x) => String(x).padStart(2, '0'), when = `${p2(d.getDate())}.${p2(d.getMonth() + 1)}.${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
      const ver = (X.ctx && X.ctx.version) || '', foot = `Wygenerowano: ${when} · ${X.me() || '—'}${ver ? ' · ZKS PO (PC) wersja ' + ver : ''}`;
      const html = `<table style="border-collapse:collapse;width:auto"><tr><td colspan="${n}" style="border:0;padding:0 0 8px 0;${F}font-size:20px;font-weight:700;white-space:nowrap">${esc(title)}</td></tr>`
        + `<tr>${cs.map((c) => th(c.label, c.right)).join('')}</tr>${trs.join('')}<tr>${sums.map((x, i) => td(x, { bold: true, right: cs[i] && cs[i].right })).join('')}</tr>`
        + `<tr><td colspan="${n}" style="border:0;padding:8px 0 0 0;text-align:right;${F}font-size:11px;color:#444;white-space:nowrap">${esc(foot)}${logo ? ` <img src="${logo}" alt="ZKS PO" style="height:15mm;width:15mm;vertical-align:middle;margin-left:8px">` : ''}</td></tr></table>`;
      const tsv = [[title], cs.map((c) => c.label), ...data, sums, [foot]].map((r) => r.map((x) => String(x).replace(/[\t\n]/g, ' ')).join('\t')).join('\n');
      return { html, tsv, n: rs.length };
    };
    let cur = build();
    function render() { cur = build(); holder.innerHTML = cur.html; info.textContent = `${cur.n} osób – ${K.monthLabel(ym)}. Premia uznaniowa zawiera wyrównanie stawki. Nazwisko i stanowisko w kolorze stanowiska z Grafiku; wklej tabelę w mailu (Ctrl+V) albo do Excela.`; }
    render();
    const doCopy = async () => {
      render();
      try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([cur.html], { type: 'text/html' }), 'text/plain': new Blob([cur.tsv], { type: 'text/plain' }) })]); toast('Skopiowano tabelę – wklej ją w mailu'); return; } catch { /* zapasowo: zaznaczenie */ }
      const range = document.createRange(); range.selectNodeContents(holder); const sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(range);
      const ok = document.execCommand('copy'); sl.removeAllRanges(); if (ok) toast('Skopiowano tabelę – wklej ją w mailu'); else copyText(cur.tsv, 'Skopiowano tabelę (tekst).');
    };
    /** Okno wyboru kolumn po wciśnięciu „Kopiuj tabelę”. */
    const pickAndCopy = () => {
      const chosen = new Set(sel); const boxes = MC.map((c) => { const cb = h('input', { type: 'checkbox', checked: chosen.has(c.key), onchange: () => { if (cb.checked) chosen.add(c.key); else chosen.delete(c.key); } }); return h('label', { style: { display: 'block', margin: '3px 0' } }, cb, ' ' + c.label, c.hint ? h('span', { class: 'muted' }, ' – ' + c.hint) : null); });
      const pm = modal('Kopiuj tabelę – wybierz kolumny do udostępnienia', h('div', {}, h('div', { class: 'muted', style: { fontSize: '12px', marginBottom: '6px' } }, 'Kolejność kolumn jak na liście. Wybór zostanie zapamiętany.'), ...boxes,
        h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => { chosen.clear(); DEF.forEach((k) => chosen.add(k)); boxes.forEach((l, i) => { l.firstChild.checked = chosen.has(MC[i].key); }); } }, 'Układ domyślny'), h('button', { class: 'btn', onclick: () => pm.close() }, 'Anuluj'),
          h('button', { class: 'btn primary', onclick: async () => {
            const use = MC.filter((c) => chosen.has(c.key)).map((c) => c.key); if (!use.length) return toast('Zaznacz co najmniej jedną kolumnę.', true);
            sel = use; try { localStorage.setItem('kr.mailcols', JSON.stringify(use)); } catch { /* bez pamięci */ } pm.close(); await doCopy();
          } }, '📋 Kopiuj'))));
    };
    const m = modal('Tabela do maila – ' + title, h('div', {}, h('label', {}, h('input', { type: 'checkbox', onchange: (e) => { only = e.target.checked; render(); } }), ' tylko osoby z premią przyznaną > 0'), info, holder,
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: pickAndCopy }, '📋 Kopiuj tabelę…'), h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'))), { wide: true });
  }
}
