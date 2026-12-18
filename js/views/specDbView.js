/**
 * Baza szczegółospisów – okno (Mistrz → Dodaj detale → 🔎 Szczegółospisy → 🗄 Baza) i przypomnienia o aktualizacji.
 * Folder zleceń (domyślnie Z:\zlecenia) > ROK > ZLECENIE > „3.…” > pliki Excel; szczegółospis = arkusz, którego nagłówek zgadza się ze wzorem ZKS w co najmniej 80% (logic/specDb.js: headerScore).
 * Zlecenie bez folderu „3.…” → „brak danych”. Baza = jeden plik (JSON spakowany gzip) we wskazanym miejscu (main: specDb.cjs).
 * Aktualizacja czyta tylko zmienione pliki (inna wielkość albo data), resztę bierze z poprzedniej bazy.
 */
import { h, clear, modal, toast, confirmBox } from '../ui.js';
import { RULE, SPEC_MIN, specSheets, prevIndex, sameFile, orderStatus, mergeDb, parseDb, dbStats, ageDays, remindDue, NO_DATA, REMIND_AFTER } from '../logic/specDb.js';

const api = () => (window.zks && window.zks.specDb) || null;
export const specDbAvailable = () => !!api();

let libLoading = null;
function loadXlsx() {
  if (window.XLSX) return Promise.resolve();
  if (!libLoading) libLoading = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'vendor/xlsx.full.min.js'; s.onload = () => res(); s.onerror = () => { libLoading = null; rej(new Error('Nie wczytano biblioteki Excela.')); };
    document.head.append(s);
  });
  return libLoading;
}
function parseXlsx(buf) {
  const wb = window.XLSX.read(buf, { type: 'array', cellDates: true, cellFormula: false, cellHTML: false, cellStyles: false, bookVBA: false });
  return wb.SheetNames.map((n) => { const ws = wb.Sheets[n]; return { name: n, aoa: ws['!ref'] ? window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: true }) : [] }; });
}
const pause = () => new Promise((r) => setTimeout(r, 0));
const fmt = (ms) => (ms ? new Date(ms).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const zl = (n) => n + ' ' + (n === 1 ? 'zlecenie' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'zlecenia' : 'zleceń');
const mb = (n) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';

// baza w pamięci (jedna na okno programu) – czytana z pliku przy pierwszym użyciu, po aktualizacji podmieniana
let cache = null;   // { db, mtime }
export async function loadDb(force = false) {
  const A = api(); if (!A) throw new Error('Baza szczegółospisów działa w programie na komputer.');
  const st = await A.stat();
  if (!force && cache && st.exists && cache.mtime === st.mtime) return cache.db;
  const r = await A.load();
  if (!r.ok) throw new Error(r.error || 'Nie wczytano bazy.');
  const db = parseDb(r.text);
  if (!db) throw new Error('Plik nie jest bazą szczegółospisów.');
  cache = { db, mtime: r.mtime };
  return db;
}

let running = null;   // trwająca aktualizacja: { stop }
/**
 * Aktualizacja bazy dla lat [years]: lista folderów, odczyt zmienionych plików, zapis pliku bazy.
 * onStatus(tekst, ułamek 0–1) – postęp; zwraca podsumowanie albo rzuca błąd.
 */
export async function updateDb(years, onStatus = () => {}) {
  const A = api(); if (!A) throw new Error('Baza szczegółospisów działa w programie na komputer.');
  if (running) throw new Error('Aktualizacja już trwa.');
  const cfg = await A.cfg();
  if (!cfg.file) throw new Error('Najpierw wskaż, gdzie przechowywać bazę (plik).');
  if (!years || !years.length) throw new Error('Zaznacz co najmniej jeden rok (folder).');
  const ctl = { stopped: false, stop() { this.stopped = true; } }; running = ctl;
  const off = A.onProgress((n, of) => onStatus(`Czytam foldery zleceń: ${n} z ${of}`, of ? (n / of) * 0.1 : 0));
  try {
    await loadXlsx();
    let prev = null; try { prev = await loadDb(true); } catch { prev = null; }
    onStatus('Czytam foldery zleceń…', 0);
    const sc = await A.scan(years);
    off();
    if (!sc.ok) throw new Error(sc.error || 'Nie odczytano folderów.');
    const idx = prevIndex(prev), errors = [];
    const todo = []; for (const o of sc.orders) for (const f of o.files) if (!sameFile(idx.get(f.rel), f)) todo.push(f);
    let read = 0, reused = 0;
    const got = new Map();
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(3, todo.length) }, async () => {
      while (i < todo.length && !ctl.stopped) {
        const f = todo[i++];
        try {
          const r = await A.read(f.path);
          if (!r.ok) throw new Error(r.error);
          got.set(f.rel, specSheets(parseXlsx(r.data)));
        } catch (e) { errors.push(f.rel + ': ' + (e.message || e)); }
        read++;
        onStatus(`Czytam pliki: ${read} z ${todo.length} (bez zmian: ${sc.orders.reduce((a, o) => a + o.files.length, 0) - todo.length})`, 0.1 + 0.85 * (read / todo.length));
        await pause();
      }
    }));
    if (ctl.stopped) throw new Error('Zatrzymano – baza bez zmian.');
    const orders = sc.orders.map((o) => {
      const files = [];
      for (const f of o.files) {
        const p = idx.get(f.rel);
        if (got.has(f.rel)) { const g = got.get(f.rel); files.push({ rel: f.rel, name: f.name, size: f.size, mtime: f.mtime, rule: RULE, score: g.score, sheets: g.sheets }); }
        else if (sameFile(p, f)) { files.push(p); reused++; }
        // plik nieczytelny (zablokowany): zostaje poprzedni wpis, jeśli był
        else if (p) files.push(p);
      }
      return { year: o.year, order: o.order, status: orderStatus(o.specDirs, files), specDirs: o.specDirs, files };
    });
    const db = mergeDb(prev, years, orders, { root: sc.root, by: cfg.user || '' });
    onStatus('Zapisuję plik bazy…', 0.97);
    const sv = await A.save(JSON.stringify(db));
    if (!sv.ok) throw new Error('Nie zapisano bazy: ' + (sv.error || ''));
    cache = { db, mtime: sv.mtime };
    try { localStorage.removeItem(NAG_KEY); } catch { /* brak */ }
    const s = dbStats(db, years);
    return { ...s, read: todo.length, reused, errors, size: sv.size, missingYears: sc.missingYears || [], fromIndex: !!sc.fromIndex, indexCreated: sc.indexCreated };
  } finally { off(); running = null; }
}

/**
 * Okno bazy: folder zleceń, kafelki lat (zaznaczone – aktualizacja i przeszukiwanie), plik bazy, aktualizacja i przeszukanie.
 * onSearch(years) – „🔎 Przeszukaj bazę” (wyszukiwarka szczegółospisów przeszukuje bazę zamiast plików);
 * [canEdit] – aktualizacja bazy i ustawienia (folder zleceń, indeks, plik bazy; uprawnienie mistrz.specBaseEdit);
 * [folder] – { name, active, pick() } „📁 Wybierz folder ze zleceniami” (przeszukiwanie plików zamiast bazy; mistrz.specFolder), null – bez tej sekcji;
 * [lastSearch]() → HTML podsumowania ostatniego przeszukania (wcześniej w pasku wyszukiwarki).
 */
export async function openSpecDbDialog({ onSearch, canEdit = true, folder = null, lastSearch = null } = {}) {
  const A = api();
  let dlg = null;   // okno (oba warianty)
  // sekcje wspólne: przeszukiwanie plików z folderu i ostatnie przeszukanie
  const extra = () => {
    const last = lastSearch && lastSearch(), lastBox = h('div', { style: { fontSize: '12px' } }); if (last) lastBox.innerHTML = last;
    return [
      folder ? h('h4', { style: { margin: '8px 0 2px' } }, 'Przeszukiwanie plików z folderu (bez bazy)') : null,
      folder ? h('div', { class: 'row', style: { alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
        h('button', { class: 'btn' + (folder.active ? ' primary' : ''), title: 'Folder roku albo zleceń (tylko odczyt) – przeszukiwane są pliki szczegółospisów zamiast bazy; najpierw wybór komisów',
          onclick: () => { const p = folder.pick(); if (dlg) dlg.close(); return p; } }, '📁 Wybierz folder ze zleceniami (np. rok)…'),
        h('span', { class: 'muted', style: { fontSize: '12px' } }, folder.name ? (folder.active ? 'Przeszukiwany folder: ' : 'Ostatni folder: ') + folder.name : 'Folder nie wybrany.')) : null,
      last ? h('details', { open: true }, h('summary', { style: { fontWeight: 600 } }, 'Ostatnie przeszukanie'), lastBox) : null,
    ].filter(Boolean);
  };
  if (!A) {
    if (!folder && !(lastSearch && lastSearch())) { toast('Baza szczegółospisów działa w programie na komputer', true); return; }
    const m = dlg = modal('🗄 Baza szczegółospisów', h('div', { style: { minWidth: 'min(560px, 90vw)' } },
      h('p', { class: 'muted', style: { fontSize: '12px', marginTop: 0 } }, 'Baza z wielu lat działa w programie na komputer – tutaj przeszukiwanie plików z folderu.'),
      ...extra(), h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => m.close() }, 'Zamknij'))));
    return;
  }
  let cfg = await A.cfg(), years = [], sel = new Set(cfg.years || []), busy = false;
  const rootTxt = h('code', {}), fileTxt = h('code', {}), stat = h('div', { class: 'muted', style: { fontSize: '12px' } });
  const tiles = h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '4px', margin: '4px 0' } });
  const yearsNote = h('div', { class: 'muted', style: { fontSize: '12px' } });
  const prog = h('div', { style: { height: '6px', background: '#e0e0e0', borderRadius: '3px', overflow: 'hidden', display: 'none' } }, h('div', { style: { height: '100%', width: '0', background: '#1a73e8' } }));
  const msg = h('div', { style: { fontSize: '12px', whiteSpace: 'pre-wrap', minHeight: '1.2em' } });
  const sum = h('div', { style: { fontSize: '12px' } });
  const saveSel = () => A.setCfg({ years: [...sel] }).catch(() => {});

  const drawTiles = () => {
    clear(tiles);
    for (const y of years) tiles.append(h('button', { class: 'btn small' + (sel.has(y) ? ' primary' : ''), title: sel.has(y) ? 'Zaznaczony – kliknij, aby odznaczyć' : 'Kliknij, aby zaznaczyć',
      onclick: () => { sel.has(y) ? sel.delete(y) : sel.add(y); saveSel(); drawTiles(); drawSum(); } }, (sel.has(y) ? '☑ ' : '☐ ') + y));
    yearsNote.textContent = years.length ? `Zaznaczone: ${[...sel].filter((y) => years.includes(y)).length} z ${years.length}. Aktualizacja i przeszukiwanie obejmują zaznaczone foldery.` : '';
  };
  const loadYears = async () => {
    rootTxt.textContent = cfg.root || '(nie ustawiono)';
    const r = await A.years().catch((e) => ({ ok: false, error: e.message }));
    years = r.ok ? r.years : [];
    if (!r.ok) yearsNote.textContent = r.error || '';
    // pierwsze otwarcie: zaznaczamy foldery z rokiem w nazwie
    if (r.ok && !(cfg.years || []).length && !sel.size) { for (const y of years) if (/(19|20)\d\d/.test(y)) sel.add(y); saveSel(); }
    drawTiles();
  };
  // indeks plików dysku (.idx z programu indeksującego albo .json po przetłumaczeniu): lista lat, zleceń i plików bez przeglądania dysku
  const ixTxt = h('code', {}), ixNote = h('div', { class: 'muted', style: { fontSize: '12px' } });
  const drawIndex = async () => {
    const r = A.indexInfo ? await A.indexInfo().catch((e) => ({ file: '?', ok: false, error: e.message })) : { file: '' };
    ixTxt.textContent = r.file || '(nie używany – foldery czytane z dysku)';
    ixNote.style.color = r.file && !r.ok ? '#c00000' : '';
    ixNote.textContent = !r.file ? 'Opcjonalnie: indeks plików dysku (.idx albo .json) – lista lat, zleceń i plików z indeksu (szybko), z dysku czytane są tylko pliki Excel szczegółospisów.'
      : r.ok ? `Indeks z ${fmt(r.created)}: ${r.files.toLocaleString('pl-PL')} plików, ${r.dirs.toLocaleString('pl-PL')} folderów. Pliki dodane po tej dacie nie trafią do bazy – odśwież indeks.` + (Date.now() - r.created > REMIND_AFTER ? ' ⚠ indeks starszy niż 7 dni.' : '')
        : 'Indeks niedostępny: ' + (r.error || '') + ' – wskaż inny albo „Nie używaj”.';
  };
  const drawStat = async () => {
    const st = await A.stat();
    fileTxt.textContent = st.file || '(nie ustawiono – wskaż plik)';
    const d = ageDays(st.mtime);
    stat.textContent = !st.file ? 'Wskaż, gdzie ma być przechowywana baza (np. na dysku sieciowym – wspólna dla kilku komputerów).'
      : !st.exists ? 'Bazy jeszcze nie ma – kliknij „Aktualizuj bazę”.'
        : `Ostatnia aktualizacja: ${fmt(st.mtime)} (${d === 0 ? 'dziś' : d + ' dni temu'}) · ${mb(st.size)}` + (Date.now() - st.mtime >= REMIND_AFTER ? ' – ⚠ starsza niż 7 dni, zaktualizuj' : '');
    stat.style.color = st.exists && Date.now() - st.mtime >= REMIND_AFTER ? '#c00000' : '';
  };
  const drawSum = async () => {
    clear(sum);
    let db = null; try { db = await loadDb(); } catch { db = null; }
    if (!db) return;
    const s = dbStats(db, [...sel]), all = Object.keys(db.years || {});
    sum.append(...[
      h('div', {}, `W bazie (zaznaczone lata): ${zl(s.orders)} – ze szczegółospisem ${s.ok}, `, h('b', {}, `${NO_DATA}: ${s.noData}`), s.noSpec ? `, folder „3.…” bez szczegółospisu: ${s.noSpec}` : '', ` · plików ${s.files}, arkuszy ${s.sheets}, wierszy ${s.rows}.`),
      s.sheets ? h('div', { class: 'muted' }, 'Rozpoznane arkusze: ' + Object.entries(s.why).map(([k, v]) => `${k === 'tytuł' ? 'po napisie „Szczegółospis”' : k === 'układ' ? 'po układzie nagłówka (bez napisu)' : 'po numerze SS i układzie'}: ${v}`).join(', ')) : null,
      all.length ? h('div', { class: 'muted' }, 'Lata w bazie: ' + all.map((y) => `${y} (${fmt(db.years[y].updated)})`).join(', ')) : null,
      s.noData ? h('details', {}, h('summary', {}, `Zlecenia bez folderu „3.…” – ${NO_DATA} (${s.noData})`), h('div', { style: { maxHeight: '140px', overflow: 'auto' } }, s.noDataList.join(', '))) : null,
      s.noSpec ? h('details', {}, h('summary', {}, `Folder „3.…” bez szczegółospisu (${s.noSpec})`), h('div', { style: { maxHeight: '140px', overflow: 'auto' } }, s.noSpecList.join(', '))) : null,
      // przeglądarka odrzuconych plików: dopasowanie nagłówka do wzoru (od najlepszego) – widać, co jest blisko progu
      s.rejected.length ? h('details', {}, h('summary', {}, `Pliki odrzucone – nagłówek niezgodny ze wzorem szczegółospisu (${s.rejected.length}, próg ${Math.round(SPEC_MIN * 100)}%)`),
        h('div', { style: { maxHeight: '220px', overflow: 'auto' } }, h('table', { class: 'grid', style: { fontSize: '12px' } },
          h('tr', {}, h('th', {}, 'Zgodność'), h('th', {}, 'Plik')),
          ...s.rejected.slice(0, 500).map((r) => h('tr', {}, h('td', { style: { textAlign: 'right', color: r.score >= 0.6 ? '#b36b00' : '' } }, r.score == null ? '—' : Math.round(r.score * 100) + '%'), h('td', { title: r.rel }, r.rel)))),
          s.rejected.length > 500 ? h('div', { class: 'muted' }, `… i ${s.rejected.length - 500} więcej`) : null)) : null].filter(Boolean));
  };

  const upBtn = h('button', { class: 'btn primary', onclick: async () => {
    if (busy) { running && running.stop(); return; }
    busy = true; upBtn.textContent = '⏹ Zatrzymaj'; prog.style.display = ''; msg.textContent = '';
    try {
      const r = await updateDb([...sel].filter((y) => years.includes(y)), (t, f) => { msg.textContent = t; prog.firstChild.style.width = Math.round((f || 0) * 100) + '%'; });
      msg.textContent = `Baza zaktualizowana: ${zl(r.orders)} (${NO_DATA}: ${r.noData}), przeczytane pliki: ${r.read}, bez zmian: ${r.reused}, plik ${mb(r.size)}.`
        + (r.fromIndex ? `\nLista folderów i plików z indeksu z ${fmt(r.indexCreated)}.` : '')
        + (r.missingYears.length ? `\nNiedostępne foldery: ${r.missingYears.join(', ')}` : '')
        + (r.errors.length ? `\nNie przeczytano ${r.errors.length}: ${r.errors.slice(0, 8).join('; ')}${r.errors.length > 8 ? ' …' : ''}` : '');
      toast('Baza szczegółospisów zaktualizowana');
    } catch (e) { msg.textContent = e.message || String(e); }
    busy = false; upBtn.textContent = '⟳ Aktualizuj bazę'; prog.style.display = 'none';
    drawStat(); drawSum();
  } }, '⟳ Aktualizuj bazę');

  const content = h('div', { style: { minWidth: 'min(760px, 90vw)' } },
    h('p', { class: 'muted', style: { fontSize: '12px', marginTop: 0 } }, 'Baza wpisów ze szczegółospisów (wszystkie wiersze) z wielu lat. Szczegółospis = plik Excel w folderze „3.…” zlecenia (albo „4./5. Szczegółospis”, także w folderze fazy, np. „Faza A\\03. Szczegółospis”), z napisem „Szczegółospis” w wierszach 1–3; bez napisu (np. numer dokumentu 944/SS/26 zamiast tytułu) – rozpoznany po układzie: nagłówek (Nazwa obiektu, Data, Zamawiający, Nr zlecenia, Lp., Nr rysunku, Nr poz., Masa netto, Uwagi…) zgodny ze wzorem w co najmniej 80% (z numerem SS – 50%); dopisane kolumny nie przeszkadzają. Zlecenie bez folderu „3.…” jest zapisywane jako „brak danych”. Pliki zleceń są tylko czytane.'),
    h('h4', { style: { margin: '6px 0 2px' } }, 'Folder zleceń'),
    h('div', { class: 'row', style: { alignItems: 'center', gap: '6px' } }, rootTxt,
      canEdit ? h('button', { class: 'btn small', onclick: async () => { const r = await A.pickRoot(); if (r && r.ok) { cfg = await A.cfg(); sel = new Set(cfg.years || []); loadYears(); } } }, 'Zmień…') : null),
    h('h4', { style: { margin: '8px 0 2px' } }, 'Foldery (lata) do przeszukania'),
    tiles, yearsNote,
    h('div', { class: 'row', style: { gap: '4px' } },
      h('button', { class: 'btn small', onclick: () => { for (const y of years) sel.add(y); saveSel(); drawTiles(); drawSum(); } }, 'Wszystkie'),
      h('button', { class: 'btn small', onclick: () => { sel.clear(); saveSel(); drawTiles(); drawSum(); } }, 'Żaden'),
      h('button', { class: 'btn small', onclick: loadYears }, '↻ Odśwież listę')),
    h('h4', { style: { margin: '8px 0 2px' } }, 'Indeks plików dysku'),
    h('div', { class: 'row', style: { alignItems: 'center', gap: '6px', flexWrap: 'wrap' } }, ixTxt, ...(!canEdit ? [] : [
      h('button', { class: 'btn small', title: 'Wskaż indeks .idx albo .json', onclick: async () => { const r = await A.pickIndex(); if (r && r.ok) { await drawIndex(); loadYears(); } else if (r && r.error) msg.textContent = r.error; } }, 'Wskaż…'),
      h('button', { class: 'btn small', title: 'Tłumaczy plik .idx na .json (zwykły tekst) i używa go jako indeksu', onclick: async () => {
        msg.textContent = 'Tłumaczę indeks na JSON…';
        const r = await A.convertIndex();
        msg.textContent = r && r.ok ? `Zapisano ${r.file}: ${r.files.toLocaleString('pl-PL')} plików, ${r.dirs.toLocaleString('pl-PL')} folderów – baza korzysta z tego pliku.` : r && r.canceled ? '' : 'Nie przetłumaczono: ' + ((r && r.error) || '');
        await drawIndex(); loadYears();
      } }, 'Przetłumacz .idx → .json…'),
      h('button', { class: 'btn small', onclick: async () => { await A.clearIndex(); await drawIndex(); loadYears(); } }, 'Nie używaj')])),
    ixNote,
    h('h4', { style: { margin: '8px 0 2px' } }, 'Plik bazy'),
    h('div', { class: 'row', style: { alignItems: 'center', gap: '6px' } }, fileTxt,
      canEdit ? h('button', { class: 'btn small', onclick: async () => { const r = await A.pickFile(); if (r && r.ok) { cache = null; drawStat(); drawSum(); } } }, 'Zmień…') : null),
    stat,
    h('div', { style: { margin: '8px 0 4px' } }, prog), msg, sum,
    ...extra(),
    canEdit ? null : h('div', { class: 'muted', style: { fontSize: '11px', marginTop: '4px' } }, 'Aktualizacja bazy i zmiana ustawień – według uprawnień (Mistrz › Baza szczegółospisów: aktualizacja i ustawienia).'),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'),
      canEdit ? upBtn : null,
      onSearch ? h('button', { class: 'btn primary', onclick: async () => {
        const ys = [...sel];
        try { await loadDb(); } catch (e) { msg.textContent = e.message; return; }
        m.close(); onSearch(ys);
      } }, '🔎 Przeszukaj bazę') : null));
  const m = dlg = modal('🗄 Baza szczegółospisów', content, { onClose: () => { if (busy && running) running.stop(); } });
  Object.assign(m.root.style, { maxWidth: '96vw', width: 'auto' });
  await Promise.all([loadYears(), drawStat(), drawIndex()]);
  drawSum();
}

// ---------- przypomnienie: baza starsza niż 7 dni → przypomnienie, potem co godzinę do aktualizacji ----------
const NAG_KEY = 'zks.specdb.nag';
let nagTimer = null;
export function startSpecDbReminder() {
  const A = api(); if (!A || nagTimer) return;
  const check = async () => {
    if (running || document.querySelector('.overlay')) return;   // trwa aktualizacja albo otwarte inne okno – spróbujemy później
    let st; try { st = await A.stat(); } catch { return; }
    const lastNag = Number(localStorage.getItem(NAG_KEY) || 0);
    if (!remindDue({ configured: !!st.file, mtime: st.exists ? st.mtime : 0, lastNag })) return;
    try { localStorage.setItem(NAG_KEY, String(Date.now())); } catch { /* brak */ }
    const d = st.exists ? ageDays(st.mtime) : null;
    const ok = await confirmBox('Baza szczegółospisów – aktualizacja',
      (d == null ? 'Baza szczegółospisów nie została jeszcze utworzona.' : `Baza szczegółospisów była aktualizowana ${d} dni temu (${fmt(st.mtime)}).`)
      + '\nAktualizacja jest potrzebna co 7 dni – do tego czasu przypomnienie wraca co godzinę.', 'Otwórz bazę i aktualizuj');
    if (ok) openSpecDbDialog();
  };
  setTimeout(check, 60000);
  nagTimer = setInterval(check, 5 * 60000);
}
