// ToolBuilder – jak w aplikacji na Androida (BuilderScreen.kt): składanie zestawu narzędzi. Pierwsze narzędzie z listy z filtrami,
// kolejne pasują mocowaniem (Mk = Ms ostatniego). Wiersze z paskiem zużycia i miniaturą; zapis do BN z podglądem 2D, 3D i współrzędnymi,
// części zamienne, przekazanie do ToolTrack i eksport DXF.
import { h, clear, api, toast, modal, alertBox, confirmBox } from '../ui.js';
import { toolCatalog, confirmedContoursQuick, invalidateConfirmed, contourGenOn } from '../catalog.js';
import { ndLoad, ndPatch, ndApi } from '../ndStore.js';
import { saveBn } from '../bnStore.js';
import * as E from '../logic/contourEditor.js';
import { fullContour } from '../logic/contourGen.js';
import { grafikAccess, grafikLevelOf } from '../logic/grafikAccess.js';
import { toolroomAccess, toolroomLevelOf } from '../logic/toolroomAccess.js';
import * as B from '../logic/builder.js';
import * as FU from '../logic/fused.js';   // narzędzia scalone (zapieczone) – jeden komponent
import * as G from '../logic/toolGeometry.js';
import { warnTriangle, withWarn, multiFilter, toolRow, toolTile, miniSvg, stackSvg, view3d, toolView3d, partsTable, fullScreen, filterDropdown, statusLine, lazyFill, setToolStations, locColor, contrast, dimsOn, dimsToggle } from './toolViews.js';
import { firebase } from '../fb.js';
import { stationList } from '../logic/harmModel.js';
import * as T from '../logic/tooltrack.js';
import { setToolTrackSelection } from './tooltrack.js';
import { openContoursFor, mountContours, regionsText } from './contours.js';
import { viewMemory } from '../logic/viewMemory.js';
import * as TP from '../logic/toolParts.js';
import { toolBaseView } from './toolBase.js';

const FILTERS = [['location', 'Lokal'], ['group', 'Grupa'], ['type', 'Rodzaj'], ['company', 'Firma'], ['diameter', 'Φ'], ['length', 'L'], ['rAlpha', 'r/α'], ['mIn', 'Ms (wejście)'], ['mOut', 'Mk (wyjście)']];

export function mountBuilder(el, ctx) {
  const st = { all: [], listed: [], index: null, filters: B.emptyFilters(), assign: '', selected: [], loading: false, view: 'list', stopFill: null };
  const mem = viewMemory('builder', st, ['simpleFilters', 'assign']);   // filtry zapamiętane na tym komputerze
  mem.load();
  const canBase = toolroomAccess(toolroomLevelOf(ctx.user)).editToolParts;   // widok „Baza” (typ narzędzia monolityczne / składane w tabeli) – tylko GOD
  try { const v = localStorage.getItem('zks.builder.view'); st.view = v === 'tiles' ? 'tiles' : v === 'base' && canBase ? 'base' : 'list'; } catch { /* domyślnie lista */ }
  const status = statusLine();
  const filtersBox = h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } });
  const list = h('div', { class: 'tool-list' });
  const newBtn = h('button', { class: 'btn', style: { display: 'none' }, onclick: () => { st.selected = []; status.set(''); draw(); } }, 'Nowe narzędzie');
  // widok: lista (jak na telefonie) albo kafelki – liczba kafelków w wierszu zależy od szerokości okna
  const NEXT_VIEW = { list: 'tiles', tiles: canBase ? 'base' : 'list', base: 'list' }, VIEW_LABEL = { list: '☰ Lista', tiles: '▦ Kafelki', base: '🗄 Baza' };
  const viewBtn = h('button', { class: 'btn', title: 'Zmiana widoku: lista / kafelki' + (canBase ? ' / baza (typy narzędzi – GOD)' : ''), onclick: () => { st.view = NEXT_VIEW[st.view] || 'list'; try { localStorage.setItem('zks.builder.view', st.view); } catch { /* bez pamięci */ } paintView(); drawList(); } });
  const paintView = () => { viewBtn.textContent = VIEW_LABEL[NEXT_VIEW[st.view]]; list.className = st.view === 'tiles' ? 'tool-grid' : 'tool-list'; };
  paintView();

  // po zapisie w edytorze „Części narzędzia” (Kontury nad ToolBuilderem): przypisanie i typ trafiają też do indeksu tego widoku, a lista (trójkąty „nie przypisano”) jest przerysowywana od razu
  const onParts = (e) => {
    if (!el.isConnected) { window.removeEventListener('zks:toolparts', onParts); return; }
    const d = e.detail || {};
    if (st.index && d.code) st.index.setParts(d.code, d.cut || [], d.acc || [], d.type);
    if (d.fused) {   // zmiana scalenia w edytorze części: pola narzędzi w pamięci i łańcuchy od nowa
      const byN = FU.byNormCode(st.all);
      for (const [c, p] of Object.entries(d.fused)) { const t = byN.get(c); if (t) { if ('fi' in p) t.fusedIn = p.fi || ''; if ('fo' in p) t.fusedOut = p.fo || ''; } }
      st.F = FU.fusedChains(st.all); st.selected = [];
    }
    if (st.all.length) draw();
  };
  window.addEventListener('zks:toolparts', onParts);

  async function load(force) {
    st.loading = true; clear(list).append(h('div', { class: 'muted', style: { padding: '12px' } }, 'Ładowanie narzędzi…'));
    try {
      const cat = await toolCatalog(force);
      st.all = (cat.tools || []).filter((t) => String(t.productCode ?? '').trim());
      st.listed = st.all.filter(B.isListed); st.index = G.toolIndex(cat, await confirmedContoursQuick()); st.selected = [];
      st.F = FU.fusedChains(st.all);   // narzędzia scalone: łańcuchy (kolejne elementy kompletu nie są pokazywane osobno)
      // kolory lokalizacji z kolorów stanowisk (Ustawienia programu – config/main)
      try { const { sdk, db } = await firebase(); const snap = await sdk.getDoc(sdk.doc(db, 'config', 'main')); setToolStations(stationList(snap.exists() ? snap.data() : null)); } catch { setToolStations(null); }
      draw();
      st.cat = cat; loadContourData();
    } catch (e) { clear(list).append(h('div', { class: 'err', style: { padding: '12px' } }, 'Nie wczytano narzędzi: ' + e.message, ' ', h('button', { class: 'btn small', onclick: () => load(true) }, 'Ponów'))); }
    st.loading = false;
  }

  // ---------- akceptacja konturu z kafelka: to samo co „✓ Potwierdź poprawność konturu” w Konturach (PSWT: BH, BC, BE) ----------
  const canConfirm = toolroomAccess(toolroomLevelOf(ctx.user)).confirmContours;   // zatwierdzanie konturów – tylko GOD (MASTER składa narzędzia, ale nie edytuje konturów)
  async function loadContourData() {
    if (!canConfirm) return;
    try {
      const cd = await ndLoad({ manage: true, user: (ctx.user && (ctx.user.name || ctx.user.email)) || '' });   // baza Firebase, gdy pusta – arkusz
      st.cd = { params: cd.params || {}, mounts: cd.mounts || {}, v: cd.v || {} };
      st.index = G.toolIndex(st.cat, overrides());
      paintFix();
      if (st.view === 'tiles') drawList();
    } catch (e) { st.cdError = e.message; if (st.view === 'tiles') drawList(); }
  }
  const nc = (t) => String(t.productCode || '').trim().toLowerCase().replace(/\s+/g, ' ');
  /** Kontur, który Kontury wczytałyby przy otwarciu (bez zmian): kolumna V, T albo dane D:N → prawa połowa SVG. */
  function autoContour(t) {
    const r = autoContour0(t);
    if (!r) return null;
    const p = st.cd.params[nc(t)], tre = E.isTrepan(p);   // wiertło rurowe ma własne linie w sylwecie – bez linii przez całą szerokość
    let svg = tre ? r.svg : E.addEdgeLines(r.svg);   // + linie krawędzi części obrotowej
    const sp = monoSplit(p, svg);
    if (sp && !tre) svg = E.addLineAt(svg, sp.z);
    return { ...r, svg, regions: sp ? regionsText(sp.regions) : null };
  }
  /** Narzędzie monolityczne bez rejonów w BE: podział istniejącego konturu wg długości roboczej (K) – ostrze od czubka, reszta oprawka. */
  const monoSplit = (p, svg) => (p && !String(p.BE || '').trim() && E.isMonolithic(p) && E.bladeLength(p) > 0 ? E.workSplit(svg, E.bladeLength(p)) : null);
  /** Kontury dla podglądów: zatwierdzone (BC), a przy włączonym generatorze – V albo wewnętrzny generator zamiast T. */
  const overrides = () => E.contourOverrides(st.cd.params, st.cd.mounts, { gen: contourGenOn(), v: st.cd.v });
  function autoContour0(t) {
    const k = nc(t), v = st.cd.v[k] || '';
    if (v) { const pts = E.svgToContour(v); return { svg: E.isHalf(pts) ? v : E.halfPathSvg(pts), label: 'z kolumny V (roboczy)' }; }
    const tp = origT(t);
    const g = E.generatedHalf(st.cd.params[k], st.cd.mounts);   // generator – sama prawa połowa
    const fromGen = g.length >= 3 ? { svg: E.halfPathSvg(g), label: 'z wewnętrznego generatora (PSWT D:N + karta „kontury”)' } : null;
    const fromT = tp.length >= 3 ? { svg: E.halfPathSvg(tp), label: 'z kolumny T' } : null;
    return contourGenOn() ? fromGen || fromT : fromT || fromGen;
  }
  /** Kontur z kolumny T (ND_CACHE) – także gdy w podglądach zastępuje go zatwierdzony BC. */
  function origT(t) { const d = (st.index && st.index.details(t.productCode)) || {}; return G.parseContour(((d.confirmedContour || d.generatedContour) ? d.originalAY : d.columnAY) || ''); }
  /**
   * Naprawa konturów zatwierdzonych bez zmian w wersji 1.50–1.53 (BC = sam obrys zewnętrzny z T / V / danych D:N):
   * zapis BC jeszcze raz – prawa połowa z liniami krawędzi; potwierdzenie (BH) i rejony (BE) bez zmian.
   */
  function fixableConfirmed() {
    if (!st.cd) return [];
    const out = [];
    for (const t of st.listed) {
      const p = st.cd.params[nc(t)];
      if (!p || !p.BH || !p.BC) continue;
      const srcs = [];
      const v = st.cd.v[nc(t)] || ''; if (v) srcs.push(E.svgToContour(v));
      const tp = origT(t); if (tp.length >= 3) srcs.push(tp);
      const g = G.parseContour(fullContour(p, st.cd.mounts) || ''); if (g.length >= 3) srcs.push(g);
      let svg = p.BC.trim();
      for (const pts of srcs) {   // zapisany sam obrys – weź połowę z liniami z tego samego źródła
        if (E.isHalf(pts)) continue;
        if (E.halfSvg(E.halfFromContour(pts)) === svg) { svg = E.halfPathSvg(pts); break; }
      }
      const tre = E.isTrepan(p);   // wiertło rurowe: własne linie w sylwecie
      if (!tre) svg = E.addEdgeLines(svg);   // brakujące linie krawędzi części obrotowej
      const sp = monoSplit(p, svg);   // monolityczne bez rejonów – podział wg długości roboczej
      if (sp && !tre) svg = E.addLineAt(svg, sp.z);
      if (svg !== p.BC.trim() || sp) out.push({ t, p, svg, regions: sp ? regionsText(sp.regions) : null });
    }
    return out;
  }
  async function fixConfirmed() {
    const list2 = fixableConfirmed();
    if (!list2.length) { toast('Brak konturów do poprawy'); return; }
    if (!(await confirmBox('Popraw zatwierdzone kontury', `Zatwierdzone kontury do uzupełnienia (${list2.length}): linie krawędzi elementów i części obrotowej (kolumna BC), a w narzędziach monolitycznych bez rejonów – podział ostrze / oprawka wg długości roboczej (kolumna BE). Zapisać je jeszcze raz w PSWT? Potwierdzenie (BH) się nie zmieni.\n\n${list2.slice(0, 12).map((x) => x.t.productCode).join(', ')}${list2.length > 12 ? ' …' : ''}`, 'Popraw'))) return;
    let ok = 0, bad = 0;
    for (const x of list2) {
      status.set(`Poprawianie konturów… ${ok + bad + 1} / ${list2.length}`, 'neutral');
      try { await ndApi('ndConfirmContour', [x.t.productCode, x.p.BH, x.svg, x.regions]); x.p.BC = x.svg; if (x.regions) x.p.BE = x.regions; ndPatch(x.t.productCode, x.p, st.cd.v[nc(x.t)]); ok++; } catch { bad++; }
    }
    status.set(`Poprawiono kontury: ${ok}` + (bad ? `, błędy: ${bad}` : '') + '.', bad ? 'error' : 'neutral');
    invalidateConfirmed(); st.index = G.toolIndex(st.cat, overrides()); paintFix(); drawList();
  }
  const fixBtn = h('button', { class: 'btn', style: { display: 'none' }, title: 'Zatwierdzone kontury bez linii krawędzi – dopisanie linii krawędzi elementów i części obrotowej', onclick: () => fixConfirmed() });
  const paintFix = () => { const n = canConfirm ? fixableConfirmed().length : 0; fixBtn.style.display = n ? '' : 'none'; fixBtn.textContent = `Popraw zatwierdzone kontury (${n})`; };

  function okButton(t) {
    if (!canConfirm) return null;
    const box = h('div', { class: 'tile-ok', onclick: (e) => e.stopPropagation(), oncontextmenu: (e) => e.stopPropagation() });
    const paint = () => {
      clear(box);
      if (!st.cd) { box.append(h('span', { class: 'muted', style: { fontSize: '11px' } }, st.cdError ? 'Kontur: brak danych PSWT' : 'Kontur: wczytywanie…')); return; }
      const p = st.cd.params[nc(t)];
      if (!p) { box.append(h('button', { class: 'btn small', disabled: true, title: 'Brak narzędzia w kolumnie B arkusza PSWT' }, '✓ Akceptuj kontur')); return; }
      if (p.BH) {
        box.append(h('span', { class: 'tile-ok-on', title: 'Kontur potwierdzony (PSWT, kolumna BH): ' + p.BH }, '✓ ' + p.BH),
          h('button', { class: 'btn small', title: 'Cofnij potwierdzenie konturu', onclick: async () => {
            if (!(await confirmBox('Potwierdzenie konturu', `Cofnąć potwierdzenie konturu ${t.productCode}?`, 'Cofnij'))) return;
            try { await ndApi('ndConfirmContour', [t.productCode, '', null, null]); p.BH = ''; ndPatch(t.productCode, p, st.cd.v[nc(t)]); after(t, box, false); toast('Cofnięto potwierdzenie'); } catch (e) { toast('Nie zapisano: ' + e.message, true); }
          } }, '↺'));
        return;
      }
      const src = autoContour(t);
      box.append(h('button', { class: 'btn small primary', disabled: !src, title: src ? 'Zatwierdza kontur ' + src.label + ' – jak „Potwierdź poprawność konturu” w Konturach' : 'Brak konturu (T, V ani danych D:N)', onclick: async () => {
        if (!(await confirmBox('Akceptacja konturu', `Zatwierdzić kontur narzędzia ${t.productCode} (${src.label}, bez zmian)? Do arkusza PSWT trafi: potwierdzenie (kolumna BH) i kontur – prawa połowa (kolumna BC).` + (src.regions ? ` Narzędzie monolityczne – podział wg długości roboczej (kolumna K): ${src.regions} (kolumna BE).` : ' Rejony (kolumna BE) zostają bez zmian.'), 'Zatwierdź'))) return;
        const d = new Date(), who = (ctx.user && (ctx.user.name || ctx.user.email)) || '';
        const value = `OK ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}${who ? ' ' + who : ''}`;
        try { await ndApi('ndConfirmContour', [t.productCode, value, src.svg, src.regions]); p.BH = value; p.BC = src.svg; if (src.regions) p.BE = src.regions; ndPatch(t.productCode, p, st.cd.v[nc(t)]); after(t, box, true); toast('Kontur zatwierdzony – kafelek przeniesiony na koniec listy'); } catch (e) { toast('Nie zapisano: ' + e.message, true); }
      } }, '✓ Akceptuj kontur'));
    };
    box._paint = paint; paint();
    return box;
  }
  /** Po zmianie potwierdzenia: zatwierdzone kontury (BC zamiast T) w miniaturach i podglądach, przerysowanie kafelków. */
  function after(t, box, toEnd) {
    invalidateConfirmed(); st.index = G.toolIndex(st.cat, overrides());
    const tile = box.closest('.tool-tile');
    if (toEnd && tile && st.stopFill && st.stopFill.add) { tile.remove(); st.stopFill.add(t); }   // zatwierdzony – na sam dół, bez przewijania listy
    else if (tile) tile.replaceWith(row(t, tile._rowOpts || { add: true }));
  }
  /** Kafelki: zatwierdzone kontury (PSWT BH) na końcu listy. */
  const okLast = (items) => (st.view === 'tiles' && st.cd ? [...items.filter((t) => !(st.cd.params[nc(t)] || {}).BH), ...items.filter((t) => (st.cd.params[nc(t)] || {}).BH)] : items);

  /** Stan przypisania części (dwa gniazda: płytki i części, zależnie od typu narzędzia) – trójkąt ostrzegawczy przy miniaturze i filtr. */
  const assignOf = (t) => TP.assignState(t, st.index && st.index.details(t.productCode), t.toolType);
  const ASSIGN_MISSING = 'Nie przypisano części', ASSIGN_OK = 'Przypisane';
  const assignPass = (t) => !st.assign || (st.assign === ASSIGN_MISSING ? !assignOf(t).ok : assignOf(t).ok);
  const notTail = (t) => !FU.isFusedTail(st.F, t.productCode);   // dalsze elementy scalonego kompletu – tylko razem z pierwszym
  const shown = () => B.sorted(st.selected.length ? B.nextCandidates(st.all, st.selected).filter(notTail) : B.filterTools(st.listed, st.filters).filter(assignPass).filter(notTail));
  const fusedNote = (t) => (FU.isFused(st.F, t.productCode) ? '🔗 Scalone: ' + FU.fusedLabel(st.F, t.productCode) : '');
  /**
   * Komplet scalony jako jeden komponent: miniatura złożenia wszystkich elementów (wg reguł składania jak zestaw) i pod nią małe miniatury
   * każdego elementu – kliknięcie otwiera Kontury tego elementu. Bez danych konturu – zwykła miniatura pierwszego elementu.
   */
  const fusedMini = (t, w, hgt) => {
    const set = FU.expandFused(st.F, t, FU.byNormCode(st.all));
    const parts = st.index ? set.map((x) => st.index.stackTool(x)) : [];
    if (set.length < 2 || parts.some((x) => !x)) return null;
    let stack = null; try { stack = G.buildStack(parts, false, false); } catch { stack = null; }
    if (!stack) return null;
    const big = h('div', { class: 'tool-mini', title: `Narzędzie scalone (połączenie zablokowane): ${FU.fusedLabel(st.F, t.productCode)} – kliknij: podgląd zestawu`, style: { width: w + 'px', height: hgt + 'px', cursor: 'pointer', position: 'relative' },
      onclick: (e) => { e.stopPropagation(); miniPreview(t); } }, stackSvg(stack, { width: w * 4, height: hgt * 4, pad: 8 }), h('span', { style: { position: 'absolute', left: '2px', top: '0', fontSize: '12px' } }, '🔒'));
    const smalls = h('div', { style: { display: 'flex', gap: '2px', justifyContent: 'center', marginTop: '2px' } },
      ...set.map((x) => h('div', { title: `${String(x.productCode).toUpperCase()} – kliknij: edycja konturu`, style: { textAlign: 'center', fontSize: '9px' } },
        miniSvg(st.index && G.buildMini(x, st.index.details(x.productCode), (c) => st.index.insertContour(c)), { w: 26, hgt: 32, onclick: () => contoursWindow(x) }), String(x.productCode).toUpperCase())));
    return h('div', {}, withWarn(big, assignOf(t).text, w >= 80 ? 26 : 20), smalls);
  };
  // ikonka narzędzia: Kontury z tym narzędziem; karta narzędzia – prawy przycisk myszy na wierszu / kafelku
  const mini = (t, w = 60, hgt = 70) => withWarn(miniSvg(st.index && G.buildMini(t, st.index.details(t.productCode), (c) => st.index.insertContour(c)), { w, hgt, onclick: () => contoursWindow(t) }), assignOf(t).text, w >= 80 ? 26 : 20);
  /**
   * Narzędzie jako kafelek albo wiersz. Zamiast kliknięcia – przycisk: kandydat ma „+ Dodaj do narzędzia” ([add]), narzędzie z zestawu – „Usuń narzędzie” ([remove] =
   * jego numer w zestawie): usuwa to narzędzie i wszystkie dodane po nim (niższe poziomy).
   */
  const row = (t, opts = {}) => {
    const { add, remove, lockedTo, ...rest } = opts;
    const act = lockedTo ? h('span', { class: 'muted', style: { fontSize: '12px' }, title: 'Narzędzie scalone – połączenie zablokowane; usuwa się cały komplet przyciskiem przy pierwszym elemencie' }, '🔒 scalone z ' + String(lockedTo).toUpperCase())
      : add ? h('button', { class: 'btn small primary', title: 'Dodaj to narzędzie do zestawu', onclick: (e) => { e.stopPropagation(); select(t); } }, '+ Dodaj do narzędzia')
      : remove != null ? h('button', { class: 'btn small danger', title: 'Usuń to narzędzie i wszystkie dodane po nim', onclick: (e) => { e.stopPropagation(); removeFrom(remove); } }, 'Usuń narzędzie') : null;
    const base = { warning: !!st.index && st.index.hasPartWarning(t.productCode), note: [fusedNote(t), assignOf(t).text].filter(Boolean).join(' · '), oncontextmenu: (e) => { e.preventDefault(); miniPreview(t); } };
    const fm = add && FU.isFused(st.F, t.productCode) ? (st.view === 'tiles' ? fusedMini(t, 90, 110) : fusedMini(t, 60, 70)) : null;   // kandydat scalony – miniatura całego kompletu
    if (fm && add) act.textContent = '+ Dodaj komplet';
    const el = st.view === 'tiles'
      ? toolTile(t, { ...base, mini: fm || mini(t, 90, 110), footer: h('div', {}, act ? h('div', { class: 'tile-act' }, act) : null, okButton(t)), ...rest })
      : toolRow(t, { ...base, mini: fm || mini(t), actions: act, ...rest });
    el._rowOpts = opts;   // do przerysowania po zmianie potwierdzenia konturu
    return el;
  };
  /** Usunięcie narzędzia o numerze [i] z zestawu wraz ze wszystkimi dodanymi po nim (np. z 10 narzędzi usunięcie piątego usuwa 5–10, zostają 1–4). */
  function removeFrom(i0) {
    const i = FU.fusedRemoveIndex(st.F, st.selected, i0);   // narzędzie scalone – usuwany cały komplet
    const n = st.selected.length - i;
    st.selected = B.removeFrom(st.selected, i);
    status.set(n > 1 ? `Usunięto ${n} narzędzia z zestawu: to i wszystkie dodane po nim.` : 'Usunięto narzędzie z zestawu.', 'neutral');
    draw();
  }

  function draw() {
    mem.save();
    newBtn.style.display = st.selected.length ? '' : 'none';
    clear(filtersBox);
    if (st.selected.length) filtersBox.append(h('span', { class: 'muted' }, 'Filtry są wyłączone. Kolejne narzędzie musi pasować mocowaniem: Mk = Ms ostatnio wybranego.'));
    else {
      const code = h('input', { type: 'search', class: 'filter-in', placeholder: 'Kod', value: st.filters.code, style: { width: '110px' }, oninput: () => { st.filters.code = code.value; drawList(); } });
      // filtry z wielokrotnym wyborem wartości – okno jak autofiltr w Grafiku i Harmonogramie (zaznaczanie, szukanie, liczniki)
      const multi = (fl) => multiFilter(fl, st.filters, st.listed, draw);
      const nMiss = st.listed.filter((t) => !assignOf(t).ok).length;
      filtersBox.append(code, ...FILTERS.map(multi),
        filterDropdown('Części', st.assign ? st.assign : '', [`${ASSIGN_MISSING}`, ASSIGN_OK], (v) => { st.assign = v; draw(); }, { allLabel: '(wszystkie)' }));
      if (nMiss) filtersBox.append(h('span', { class: 'muted', style: { fontSize: '12px' }, title: 'Narzędzia bez przypisanych płytek / części (wg typu narzędzia ustawionego w Konturach → „Części i typ…”)' }, `⚠ bez części: ${nMiss}`));
      if (B.hasFilters(st.filters) || st.assign) filtersBox.append(h('button', { class: 'btn small', onclick: () => { st.filters = B.emptyFilters(); st.assign = ''; draw(); } }, 'Wyczyść'));
    }
    drawList();
  }

  function drawList() {
    mem.save();
    const items = okLast(shown());
    if (st.stopFill) st.stopFill();
    clear(list);
    if (st.selected.length) {
      list.append(h('div', { class: 'tool-title' }, `Zestaw (${st.selected.length}) · L=${B.totalLength(st.selected)}`));
      st.selected.forEach((t, i) => {
        const d = st.index && st.index.details(t.productCode);
        const parts = d ? (d.partsCutting || []).length + (d.partsAccessories || []).length : null;
        const prevCode = i > 0 && st.F && st.F.prev.get(String(t.productCode).trim().toLowerCase().replace(/\s+/g, ' '));
        const locked = prevCode && prevCode === String(st.selected[i - 1].productCode).trim().toLowerCase().replace(/\s+/g, ' ') ? st.selected[i - 1].productCode : null;   // dalszy element kompletu scalonego
        list.append(row(t, locked ? { lockedTo: locked, description: B.description(t) + ' | CZĘŚCI: ' + (parts ?? 'brak danych') } : { remove: i, description: B.description(t) + ' | CZĘŚCI: ' + (parts ?? 'brak danych') }));
      });
      list.append(h('div', { class: 'tool-actions' },
        h('button', { class: 'btn primary', onclick: openSave }, 'Zapisz'),
        h('button', { class: 'btn', onclick: () => fullScreen('Części zamienne · ' + B.codesText(st.selected), partsTable(st.index ? st.index.partRows(st.selected.map((t) => t.productCode)) : [])) }, 'Części'),
        h('button', { class: 'btn', onclick: () => { setToolTrackSelection(st.selected); ctx.go('tooltrack'); } }, '→ ToolTrack'),
        B.isComposite(st.selected) ? h('button', { class: 'btn', title: 'Eksport DXF – tylko dla narzędzi złożonych (co najmniej dwa elementy)', onclick: dxf }, 'DXF') : null),
      h('hr', { style: { width: '100%', border: 0, borderTop: '1px solid #ccc', margin: '4px 0' } }));
    }
    if (st.view === 'base' && canBase && !st.selected.length) {
      list.append(toolBaseView({ tools: items, index: st.index, onChanged: () => { st.index = st.index; } }));
      return;
    }
    list.append(h('div', { class: 'muted', style: { fontSize: '12px' } }, (st.selected.length ? 'Pasujące narzędzia: ' : 'Narzędzia: ') + items.length));
    if (!items.length && st.all.length) list.append(h('div', {}, 'Brak narzędzi spełniających kryteria.'));
    // wszystkie narzędzia: dorysowywane porcjami przy przewijaniu (miniatury są kosztowne)
    st.stopFill = lazyFill(list, items, (t) => row(t, { add: true }));
  }

  function select(t) {
    if (st.selected.some((x) => x.productCode === t.productCode)) return;
    const set = FU.expandFused(st.F, t, FU.byNormCode(st.all)).filter((x) => !st.selected.some((y) => y.productCode === x.productCode));   // scalone – cały komplet
    st.selected.push(...set);
    t = st.selected[st.selected.length - 1];
    draw();
    if (set.length > 1) { status.set('Narzędzie scalone – dodano komplet: ' + set.map((x) => String(x.productCode).toUpperCase()).join(' + '), 'neutral'); return; }
    if (!String(t.columnM ?? '').trim()) status.set('Brak danych w kolumnie M dla wybranego narzędzia.', 'neutral');
    else if (!shown().length) status.set('Brak dalszych powiązanych narzędzi.', 'neutral');
    else status.set('');
  }

  /**
   * Kontury nad ToolBuilderem: okno na prawie cały ekran, reszta wyszarzona i nieaktywna; „Zamknij” albo Esc wraca do ToolBuildera
   * (przy niezapisanych zmianach – pytanie). ToolBuilder zostaje otwarty ze swoim stanem.
   */
  function contoursWindow(t) {
    openContoursFor(t.productCode);
    const host = h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } });
    let api2 = null;
    const close = async () => {
      if (api2 && api2.dirty() && !(await api2.leave('zamknięciem okna Kontury'))) return;
      document.removeEventListener('keydown', onKey, true); m.close();
    };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      const overlays = document.querySelectorAll('.overlay');
      if (overlays[overlays.length - 1] !== m.root.parentElement) return;   // Esc zamyka najpierw okna otwarte w Konturach
      e.preventDefault(); e.stopPropagation(); close();
    };
    const m = modal(null, h('div', { class: 'fs-dialog' },
      h('div', { class: 'row', style: { marginBottom: '6px' } }, h('h3', { style: { margin: 0, flex: 1 } }, `Kontury – ${t.productCode}`),
        h('span', { class: 'muted', style: { fontSize: '12px' } }, 'Esc – zamknij'), h('button', { class: 'btn', onclick: close }, 'Zamknij')),
      host), { wide: true, sticky: true });
    m.root.classList.add('fs');
    document.addEventListener('keydown', onKey, true);
    api2 = mountContours(host, { ...ctx, embedded: true });   // okno nad ToolBuilderem: bez filtrów i listy narzędzi (narzędzie już wybrane)
  }

  /** Karta narzędzia: kod, lokalizacja i zużycie; duży rysunek 2D, obracany 3D, parametry w kafelkach, części ze stanem; dodanie do zestawu. */
  function miniPreview(t) {
    const d = st.index && st.index.details(t.productCode);
    const lc = locColor(t.location), wear = T.wearPercent(t.wear), band = T.wearBand(wear);
    const wc = band === 'low' ? '#00c853' : band === 'medium' ? '#ffd600' : '#d50000';
    const one = st.index && st.index.stackTool(t);
    const stack = one ? G.buildStack([one], true, false) : null;
    const params = [['Firma', t.columnP], ['Grupa', t.columnD], ['Rodzaj', t.columnE], ['Φ', t.columnF], ['Długość', String(t.columnJ ?? '').trim() ? t.columnJ + ' mm' : ''],
      ['r / α', [t.columnG, t.columnH].find((x) => String(x ?? '').trim()) || ''], ['Ms', t.columnM], ['Mk', t.columnN], ['Stan', t.status], ['Dostępne', t.available]];
    const opis = [t.name, t.columnO].filter((x) => String(x ?? '').trim()).join(' · ');
    const canAdd = shown().some((x) => x.productCode === t.productCode) && !st.selected.some((x) => x.productCode === t.productCode);
    const parts = st.index ? st.index.partRows([t.productCode]) : [];
    const m = fullScreen('Karta narzędzia', h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
      h('div', { class: 'tcard-head' },
        h('span', { class: 'tcard-code' }, t.productCode),
        t.location ? h('span', { class: 'tcard-chip', style: { background: lc || '#eee', color: lc ? contrast(lc) : '#333' } }, t.location) : null,
        h('span', { class: 'muted' }, 'zużycie'), h('div', { class: 'tcard-wear', title: `Zużycie ${Math.round(wear)}%` }, h('div', { style: { width: wear + '%', height: '100%', background: wc } })), h('b', {}, Math.round(wear) + '%'),
        canAdd ? h('button', { class: 'btn primary', onclick: () => { m.close(); select(t); } }, st.selected.length ? '+ Dodaj do zestawu' : 'Wybierz jako pierwsze') : null),
      opis ? h('div', { style: { marginTop: '4px', fontSize: '14px' } }, opis) : null,
      h('div', { class: 'tcard-grid' },
        h('div', { class: 'tcard-pane' }, h('div', { class: 'muted' }, 'Rysunek 2D (płytki na złoto)'), h('div', { style: { flex: 1, minHeight: 0 } }, stack ? stackSvg(stack, { labels: false, width: 500, height: 600 }) : h('p', { class: 'muted', style: { padding: '10px' } }, 'Brak konturu 2D.'))),
        h('div', { class: 'tcard-pane' }, h('div', { class: 'muted' }, 'Podgląd 3D – przeciągnij, aby obrócić; kółko: przybliżenie'), h('div', { style: { flex: 1, minHeight: 0 } }, toolView3d(st.index, [t]))),
        h('div', { class: 'tcard-pane', style: { overflow: 'auto' } }, h('div', { class: 'muted' }, 'Parametry'),
          h('div', { class: 'tcard-params' }, ...params.filter(([, v]) => String(v ?? '').trim()).map(([k, v]) => h('div', { class: 'tcard-param' }, h('span', {}, k), h('b', {}, String(v))))),
          h('div', { class: 'muted' }, `Części (${parts.length})`), h('div', { style: { padding: '0 6px 6px' } }, partsTable(parts))))));
  }

  function openSave() {
    if (!st.selected.length) { status.set('Najpierw wybierz narzędzie!', 'error'); return; }
    const sel = [...st.selected];
    const ro = (label, value) => h('label', { class: 'f' }, h('span', {}, label), h('input', { type: 'text', value, readonly: true }));
    const komis = h('input', { type: 'text' }), ktk = h('input', { type: 'text' }), op = h('input', { type: 'text' });
    const stack = st.index ? G.buildStack(sel.map((t) => st.index.stackTool(t)), false, true) : null;
    const pane2d = h('div', { style: { flex: 1, minHeight: '300px', border: '1px solid #ddd' } });
    const draw2d = () => { clear(pane2d); pane2d.append(stack ? stackSvg(stack, { dims: dimsOn() }) : h('p', { class: 'muted' }, 'Brak danych konturu 2D.')); };   // wymiary można wyłączyć przyciskiem
    const save = h('button', { class: 'btn primary', onclick: async () => {
      const codes = B.codesText(sel), path = B.selectionPath(sel), len = String(B.totalLength(sel));
      if (!codes.trim() || !path.trim() || !len.trim()) { await alertBox('ToolBuilder', 'Wszystkie pola nieedytowalne muszą być wypełnione!'); return; }
      save.disabled = true; save.textContent = 'Zapisywanie…';
      try {
        await saveBn({ toolCodes: codes, selections: path, toolLength: len, toolKomis: komis.value.trim(), toolKtk: ktk.value.trim(), toolOperation: op.value.trim() }, String((ctx.user && ctx.user.email) || '').split('@')[0]);
        m.close(); await alertBox('ToolBuilder', 'Narzędzie zapisane!');
      } catch (e) {
        save.disabled = false; save.textContent = 'Zapisz';
        await alertBox('ToolBuilder', 'Błąd podczas zapisywania danych: ' + e.message + (e.code === 'NETWORK' ? ' Nie wiadomo, czy zapis się udał. Sprawdź arkusz BN, zanim spróbujesz ponownie.' : ''));
      }
    } }, 'Zapisz');
    const m = fullScreen('Zapis narzędzia', h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(280px, 380px) 1fr 1fr', gap: '12px', height: '100%' } },
      h('div', {}, ro('Kod narzędzia', B.codesText(sel)), ro('Wartości wyboru', B.selectionPath(sel)), ro('Długość narzędzia', String(B.totalLength(sel))),
        h('label', { class: 'f' }, h('span', {}, 'Komis'), komis), h('label', { class: 'f' }, h('span', {}, 'Nr KTK'), ktk), h('label', { class: 'f' }, h('span', {}, 'Numer operacji'), op),
        h('div', { class: 'row', style: { marginTop: '8px' } }, save, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj')),
        h('button', { class: 'btn', style: { marginTop: '8px', width: '100%' }, onclick: () => coordinates(sel) }, 'Współrzędne')),
      h('div', { style: { display: 'flex', flexDirection: 'column', minHeight: 0 } }, h('div', { class: 'row', style: { gap: '8px' } }, h('span', { class: 'muted' }, 'Podgląd 2D'), dimsToggle(draw2d)),
        pane2d),
      h('div', { style: { display: 'flex', flexDirection: 'column', minHeight: 0 } }, h('div', { class: 'muted' }, 'Podgląd 3D'),
        h('div', { style: { flex: 1, minHeight: '300px', border: '1px solid #ddd' } }, toolView3d(st.index, sel)))));
    draw2d();
    komis.focus();
  }

  function coordinates(sel) {
    const text = G.coordinatesText(sel.map((t) => st.index.coordinatesTool(t)));
    fullScreen('Współrzędne narzędzia i płytki', h('pre', { style: { fontSize: '11px', userSelect: 'text', margin: 0 } }, text));
  }

  function dxf() {
    const missing = st.selected.filter((t) => !st.index || st.index.dxfTool(t).contour.length === 0);
    if (missing.length) { alertBox('ToolBuilder', 'Brak konturu DXF dla: ' + missing.map((t) => t.productCode).join(', ')); return; }
    const o = G.defaultNameOptions();
    const box = (k, label) => { const c = h('input', { type: 'checkbox', checked: o[k], onchange: () => { o[k] = c.checked; } }); return h('label', { class: 'row' }, c, label); };
    const manual = h('input', { type: 'text', placeholder: 'np. Correa_op10' });
    const m = modal('Nazwa pliku DXF', h('div', {}, box('codes', 'Kody narzędzi'), box('length', 'Długość całkowita'), box('diameter', 'Średnica narzędzia'), box('toolType', 'Rodzaj narzędzia'),
      box('company', 'Firma narzędzia'), box('date', 'Data'), h('label', { class: 'f' }, h('span', {}, 'Opis ręczny'), manual),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'), h('button', { class: 'btn primary', onclick: async () => {
        o.manual = manual.value;
        const tools = st.selected, first = tools[0] || {};
        const name = G.dxfFileName(o, tools.map((t) => t.productCode), tools.reduce((s, t) => s + G.num(t.columnJ), 0), first.columnF || '', first.columnE || '', first.columnP || '', new Date().toISOString().slice(0, 10));
        const text = G.buildDxf(tools.map((t) => st.index.dxfTool(t)));
        m.close();
        const bytes = new TextEncoder().encode(text); let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
        const b64 = btoa(bin);
        try { const ok = await window.zks.saveFile(name, 'application/dxf', b64); if (ok) toast('Plik DXF został zapisany.'); } catch (e) { toast('Nie udało się zapisać pliku DXF: ' + e.message, true); }
      } }, 'Zapisz plik'))));
  }

  el.style.display = 'flex'; el.style.flexDirection = 'column'; el.style.gap = '6px';
  // jedna linia: filtry po lewej, przyciski (zestaw, widok lista / kafelki, odświeżanie) po prawej
  el.append(h('div', { class: 'row panel', style: { flexWrap: 'wrap', alignItems: 'center', gap: '6px' } }, filtersBox, h('span', { class: 'grow' }), fixBtn, viewBtn, newBtn,
    h('button', { class: 'btn', onclick: () => load(true) }, 'Odśwież')), status, list);
  load(false);
}
