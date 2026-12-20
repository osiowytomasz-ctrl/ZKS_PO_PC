// Przeglądarka MPP → „🔎 Szukaj w lokalizacji”: lista harmonogramów (MS Project) do wczytania – bez przeszukiwania dysku przy każdym otwarciu.
// Źródła listy:
//   • Katalog – wskazany katalog (zapamiętany w przeglądarce); lista z pliku bazy „Baza_harmonogramow.json” w KATALOGU BAZ (Z:\PO_Obróbka mechaniczna\###BAZY###,
//     wspólny z KT i KTK – zapis plików dozwolony tylko tam). „🔄 Odśwież bazę” przeszukuje katalog raz i zapisuje plik bazy od nowa.
//   • Indeks plików dysku – plik IXD4 (np. Baza_plikow.idx, wszystkie pliki dysku Z:\) albo jego wersja .json; z indeksu brane są tylko harmonogramy.
// Lista jak drzewo: kolumna 1 – katalog 1. poziomu (nazwa raz), kolumna 2 – następny…, plik w kolumnie za swoim katalogiem.
// Wczytanie: pojedynczy plik (⤓ przy pliku), cały katalog (⤓ przy katalogu, z podkatalogami) albo zaznaczone.
// Odczyt pliku: uchwyt z przeszukania; w programie PC – po pełnej ścieżce z indeksu; w przeglądarce – przez wskazany katalog (część ścieżki pliku).
import { h, clear, modal, toast } from '../ui.js';
import { cacheGet, cachePut } from '../cacheDb.js';
import { treeRows, filesUnder, filterFiles, isScheduleFile, sortFiles } from '../logic/dirTree.js';
import { parseIndex, splitPath, indexJson } from '../logic/ixd4.js';
import { canPickDir, NO_FS, savedDir, pickDir, ensureRead, savedBazy, pickBazy, isBazyDir, BAZY_PATH, BAZY_ONLY } from './dirPick.js';
import { askWrite } from './orderScan.js';

const KEY = 'mpp', BASE = 'Baza_harmonogramow.json', LS_XML = 'zks.mppFind.xml', LS_SRC = 'zks.mppFind.src', IDX_H = 'fileh.mppidx', IDX_LIST = 'mppfind.idx';
const MAX_DEPTH = 12, MAX_ROWS = 3000, OLD = 7 * 86400000;
const ANY_SCHEDULE = (n) => isScheduleFile(n, true);
const pathOf = (f) => [...f.dirs, f.name].join('/');
const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' kB');
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleDateString('pl-PL') : '');
const fmtDT = (ms) => (ms ? new Date(ms).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : '?');
const lsGet = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* bez pamięci */ } };
const isPc = () => !!(window.zks && window.zks.mppReadAbs);

/** Okno wyszukiwania; [onLoad(files)] – wczytanie wybranych plików (obiekty File) do przeglądarki MPP. */
export function openMppFind({ onLoad }) {
  if (!canPickDir() && !isPc()) { modal('🔎 Szukaj w lokalizacji', h('p', {}, NO_FS)); return; }
  let src = lsGet(LS_SRC, 'dir') === 'idx' ? 'idx' : 'dir';
  let root = null, bazy = null, idxH = null, all = [], info = '', gen = 0, busy = false;
  const sel = new Set();
  const status = h('div', { class: 'muted', style: { fontSize: '12px', minHeight: '16px', whiteSpace: 'pre-line' } });
  const xmlChk = h('input', { type: 'checkbox', checked: lsGet(LS_XML, '0') === '1', onchange: () => { lsSet(LS_XML, xmlChk.checked ? '1' : '0'); sel.clear(); draw(); } });
  const q = h('input', { type: 'search', placeholder: 'Filtr: katalog, komis, nazwa…', style: { width: '220px' }, oninput: () => draw() });
  const table = h('div', { style: { overflow: 'auto', maxHeight: '58vh', border: '1px solid #ccc' } });
  const loadSelBtn = h('button', { class: 'btn primary', onclick: () => load(files().filter((f) => sel.has(pathOf(f)))) }, '⤓ Wczytaj zaznaczone');
  const stopBtn = h('button', { class: 'btn small', hidden: true, onclick: () => { gen++; busy = false; stopBtn.hidden = true; status.textContent = 'Zatrzymano – plik bazy nie został zmieniony.'; draw(); } }, '⏹ Stop');
  const srcBtn = (v, t, title) => h('label', { title, style: { marginRight: '8px' } }, h('input', { type: 'radio', name: 'mppfind-src', checked: src === v, onchange: () => { src = v; lsSet(LS_SRC, v); sel.clear(); start(); } }), ' ', t);
  const bar = h('div', { class: 'row', style: { gap: '6px', alignItems: 'center', flexWrap: 'wrap' } });
  const box = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
    h('div', { class: 'row', style: { gap: '6px', alignItems: 'center', flexWrap: 'wrap' } }, h('b', {}, 'Źródło listy:'),
      srcBtn('dir', '📁 Katalog z plikiem bazy', `Lista z pliku „${BASE}” we wskazanym katalogu; „Odśwież bazę” przeszukuje katalog i zapisuje plik od nowa`),
      srcBtn('idx', '📇 Indeks plików dysku (.idx)', 'Lista harmonogramów z indeksu plików dysku (np. Baza_plikow.idx) – bez przeszukiwania dysku'),
      h('label', { title: 'Także pliki XML MS Project (MSPDI)' }, xmlChk, ' także .xml'), q),
    bar, status, table,
    h('div', { class: 'actions', style: { flexWrap: 'wrap', justifyContent: 'space-between' } },
      h('div', { class: 'row', style: { gap: '6px' } },
        h('button', { class: 'btn small', onclick: () => { for (const f of view()) sel.add(pathOf(f)); draw(); } }, '☑ Zaznacz widoczne'),
        h('button', { class: 'btn small', onclick: () => { sel.clear(); draw(); } }, '☐ Odznacz')),
      h('div', { class: 'row', style: { gap: '6px' } }, loadSelBtn, h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'))));
  const m = modal('🔎 Szukaj harmonogramów w lokalizacji', box, { wide: true, onClose: () => { gen++; } });
  m.root.classList.add('kr-dialog');

  const files = () => all.filter((f) => isScheduleFile(f.name, xmlChk.checked));
  const view = () => filterFiles(files(), q.value);
  const btn = (t, title, fn, cls = '') => h('button', { class: 'btn small ' + cls, title, onclick: fn }, t);
  const say = (t) => { status.textContent = [info, t].filter(Boolean).join('\n'); };

  function drawBar() {
    clear(bar);
    if (src === 'dir') {
      bar.append('Katalog:', h('b', {}, root ? root.name : '—'),
        btn('📁 Wybierz katalog…', 'Wskaż katalog z harmonogramami (np. dysk sieciowy z komisami) – zapamiętany w tej przeglądarce', chooseDir),
        root ? btn('🔄 Odśwież bazę', `Przeszukaj katalog (z podkatalogami) i zapisz listę w pliku „${BASE}” w katalogu baz – następne otwarcia czytają tylko ten plik`, () => refresh(true)) : null,
        stopBtn, h('span', { class: 'muted', style: { marginLeft: '10px' } }, 'Plik bazy w:'), h('b', { style: { color: bazy && !isBazyDir(bazy) ? '#b3261e' : '' } }, bazy ? bazy.name : '—'),
        btn('📁 Katalog baz…', `Katalog baz ${BAZY_PATH} – tylko tam program zapisuje pliki baz (wspólny z wyszukiwarką KT / KTK)`, chooseBazy));
    } else {
      bar.append('Indeks:', h('b', {}, idxH ? idxH.name : '—'),
        btn('📇 Wybierz plik indeksu…', 'Plik indeksu plików dysku: .idx (IXD4, np. Baza_plikow.idx) albo .json', chooseIdx),
        idxH ? btn('🔄 Wczytaj ponownie', 'Przeczytaj indeks jeszcze raz (np. po jego aktualizacji)', () => readIdx(true)) : null);
      if (!isPc()) bar.append(h('span', { class: 'muted', style: { marginLeft: '10px' } }, 'Do wczytania plików:'), h('b', {}, root ? root.name : '—'),
        btn('📁 Katalog z dysku…', 'W przeglądarce pliki z indeksu otwierane są przez wskazany katalog – wskaż katalog, który jest częścią ich ścieżki (np. „Zlecenia” albo „Harmonogramy produkcyjne”)', chooseDir));
    }
  }

  // ---------- katalog + plik bazy ----------
  async function chooseDir() {
    if (!canPickDir()) { toast(NO_FS, true); return; }
    try { const d = await pickDir(KEY); if (!d) return; root = d; drawBar(); if (src === 'dir') { sel.clear(); await fromDir(true); } else draw(); }
    catch (e) { say('Nie udało się otworzyć katalogu: ' + (e.message || e)); }
  }
  async function chooseBazy() {
    if (!canPickDir()) { toast(NO_FS, true); return; }
    try { const d = await pickBazy(); if (!d) return; bazy = d; drawBar(); if (!isBazyDir(d)) toast(BAZY_ONLY, true); if (src === 'dir') await fromDir(true); }
    catch (e) { say('Nie udało się otworzyć katalogu: ' + (e.message || e)); }
  }
  /** Lista z pliku bazy (katalog baz, baza tego katalogu); brak pliku – przeszukanie (i zapis pliku w katalogu baz, gdy [gesture] – po kliknięciu). */
  async function fromDir(gesture = false) {
    all = []; info = ''; draw();
    if (!root) { say('Wskaż katalog z harmonogramami („📁 Wybierz katalog…”) – zostanie zapamiętany.'); return; }
    if (!(await ensureRead(root, gesture))) { say(''); bar.append(btn('🔓 Wznów dostęp', 'Przeglądarka pyta o zgodę na czytanie katalogu po ponownym uruchomieniu', async () => { if (await ensureRead(root, true)) { drawBar(); fromDir(true); } }, 'primary')); say(`Kliknij „Wznów dostęp”, aby przeglądarka znów pozwoliła czytać katalog ${root.name}.`); return; }
    let base = null;
    if (bazy && await ensureRead(bazy, gesture)) {
      try { const fh = await bazy.getFileHandle(BASE); const file = await fh.getFile(); base = parseIndex(await file.arrayBuffer(), ANY_SCHEDULE); base.at = file.lastModified; }
      catch (e) { if (e && e.name !== 'NotFoundError') say('Plik bazy nieczytelny: ' + (e.message || e)); }
      if (base && base.root && base.root !== root.name) { info = `Plik bazy w ${bazy.name} dotyczy katalogu „${base.root}”, nie „${root.name}”.`; base = null; }
    }
    if (base) {
      all = sortFiles(base.files.map((f) => ({ ...splitPath(f.path), size: f.size, mod: f.mtime })));
      const created = base.created || base.at;
      info = `Baza „${BASE}” z ${fmtDT(created)}: ${all.length} plików` + (Date.now() - created > OLD ? ' – ⚠ starsza niż 7 dni, kliknij „🔄 Odśwież bazę”' : ' („🔄 Odśwież bazę” – nowe i usunięte pliki)');
      say(''); draw(); return;
    }
    // bez pliku bazy: ostatnia lista z pamięci przeglądarki albo przeszukanie
    let last = null; try { last = await cacheGet('mppfind.list'); } catch { /* */ }
    if (last && last.root === root.name && Array.isArray(last.files) && last.files.length) {
      all = last.files; info = `Lista z pamięci przeglądarki (${fmtDT(last.at)}): ${all.length} plików – w katalogu baz nie ma pliku bazy tego katalogu; „🔄 Odśwież bazę” go utworzy.`; say(''); draw(); return;
    }
    refresh(gesture);
  }
  /** Przeszukanie katalogu i zapis pliku bazy (zgoda na zapis – tylko po kliknięciu). */
  async function refresh(gesture) {
    if (!root) return;
    let canWrite = false;
    if (gesture && isBazyDir(bazy)) canWrite = await askWrite(bazy);   // zapis tylko w katalogu baz (###BAZY###)
    const my = ++gen, found = [], live = () => my === gen; let dirsSeen = 0;
    busy = true; stopBtn.hidden = false; info = ''; all = []; draw();
    const walk = async (dir, path, depth) => {
      const subs = [];
      try {
        for await (const [n, x] of dir.entries()) {
          if (!live()) return;
          if (x.kind === 'directory') { if (depth < MAX_DEPTH && !/^[.$~]/.test(n)) subs.push([n, x]); }
          else if (ANY_SCHEDULE(n)) found.push({ dirs: path, name: n, h: x });
        }
      } catch { return; }   // katalog bez dostępu – pomijamy
      if (++dirsSeen % 25 === 0) { say(`Szukam… katalogów: ${dirsSeen}, plików: ${found.length} (${path.join('/')})`); await new Promise((r) => setTimeout(r, 0)); }
      for (const [n, x] of subs) { if (!live()) return; await walk(x, [...path, n], depth + 1); }
    };
    say('Szukam plików w ' + root.name + '…');
    try { await walk(root, [], 0); } catch (e) { if (live()) say('Nie udało się przeszukać: ' + (e.message || e)); }
    if (!live()) return;
    await Promise.all(found.map(async (f) => { try { const x = await f.h.getFile(); f.size = x.size; f.mod = x.lastModified; } catch { /* */ } }));
    if (!live()) return;
    all = sortFiles(found); busy = false; stopBtn.hidden = true;
    const plain = all.map(({ dirs, name, size, mod }) => ({ dirs, name, size, mod }));
    try { await cachePut('mppfind.list', { root: root.name, at: Date.now(), files: plain }); } catch { /* bez pamięci */ }
    let saved = '';
    if (canWrite) {
      try { const fh = await bazy.getFileHandle(BASE, { create: true }), w = await fh.createWritable(); await w.write(indexJson({ root: root.name, files: plain })); await w.close(); saved = `zapisano plik bazy „${BASE}” w katalogu ${bazy.name}`; }
      catch (e) { saved = `nie udało się zapisać pliku bazy (${e.message || e.name}) – lista zapamiętana tylko w tej przeglądarce`; }
    } else saved = !isBazyDir(bazy) ? `plik bazy nie powstał – ${BAZY_ONLY} Wskaż go: „📁 Katalog baz…”; lista zapamiętana w tej przeglądarce`
      : `bez zgody na zapis – plik bazy nie powstał (kliknij „🔄 Odśwież bazę” i pozwól na zapis w ${bazy.name}); lista zapamiętana w tej przeglądarce`;
    info = `${root.name}: ${all.length} plików w ${dirsSeen} katalogach · ${fmtDT(Date.now())} – ${saved}`;
    say(''); draw();
  }

  // ---------- indeks plików dysku ----------
  async function chooseIdx() {
    if (!window.showOpenFilePicker) { toast(NO_FS, true); return; }
    try {
      const [fh] = await window.showOpenFilePicker({ id: 'zks-mppidx', types: [{ description: 'Indeks plików (.idx, .json)', accept: { 'application/octet-stream': ['.idx'], 'application/json': ['.json'] } }] });
      idxH = fh; try { await cachePut(IDX_H, fh); } catch { /* */ }
      drawBar(); readIdx(true);
    } catch (e) { if (e && e.name !== 'AbortError') say('Nie udało się otworzyć indeksu: ' + (e.message || e)); }
  }
  async function readIdx(force = false) {
    all = []; info = ''; draw();
    if (!idxH) { say('Wskaż plik indeksu plików dysku („📇 Wybierz plik indeksu…”, np. Baza_plikow.idx) – zostanie zapamiętany.'); return; }
    try { if (await idxH.queryPermission({ mode: 'read' }) !== 'granted' && (await idxH.requestPermission({ mode: 'read' })) !== 'granted') throw Object.assign(new Error('perm'), { name: 'NotAllowedError' }); }
    catch { bar.append(btn('🔓 Wznów dostęp', 'Przeglądarka pyta o zgodę na czytanie pliku indeksu po ponownym uruchomieniu', async () => { try { if (await idxH.requestPermission({ mode: 'read' }) === 'granted') { drawBar(); readIdx(); } } catch { /* */ } }, 'primary')); say('Kliknij „Wznów dostęp”, aby przeczytać indeks ' + idxH.name + '.'); return; }
    const my = ++gen;
    try {
      const file = await idxH.getFile(), stamp = `${idxH.name}|${file.size}|${file.lastModified}`;
      let ix = null;
      if (!force) { try { const c = await cacheGet(IDX_LIST); if (c && c.stamp === stamp) ix = c.ix; } catch { /* */ } }
      if (!ix) {
        say(`Czytam indeks ${idxH.name} (${fmtSize(file.size)})…`); await new Promise((r) => setTimeout(r, 30));
        ix = parseIndex(await file.arrayBuffer(), (p) => ANY_SCHEDULE(p.slice(Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')) + 1)));
        try { await cachePut(IDX_LIST, { stamp, ix }); } catch { /* */ }
      }
      if (my !== gen) return;
      all = sortFiles(ix.files.map((f) => ({ ...splitPath(f.path), abs: f.path, size: f.size, mod: f.mtime })));
      const created = ix.created || file.lastModified;
      info = `Indeks ${idxH.name} z ${fmtDT(created)}: ${all.length} harmonogramów z ${ix.total} plików dysku` + (Date.now() - created > OLD ? ' – ⚠ indeks starszy niż 7 dni (nowe pliki może pomijać)' : '');
      say(!isPc() && !root ? 'Aby wczytać pliki w przeglądarce, wskaż też katalog z dysku („📁 Katalog z dysku…”), np. „Zlecenia”.' : '');
    } catch (e) { say('Nie udało się przeczytać indeksu: ' + (e.message || e)); }
    draw();
  }

  // ---------- wczytanie ----------
  /** Uchwyt pliku przez wskazany katalog: ścieżka względna (baza katalogu) albo część ścieżki z indeksu od katalogu o nazwie [root.name]. */
  async function viaRoot(f) {
    if (!root) throw new Error('wskaż katalog z dysku („📁 Katalog z dysku…”)');
    let dirs = f.dirs;
    if (f.abs) {
      const i = dirs.findIndex((d) => d.toLowerCase() === root.name.toLowerCase());
      if (i < 0) throw new Error(`plik nie leży w katalogu „${root.name}” – wskaż katalog z jego ścieżki`);
      dirs = dirs.slice(i + 1);
    }
    let d = root; for (const n of dirs) d = await d.getDirectoryHandle(n);
    return (await d.getFileHandle(f.name)).getFile();
  }
  async function getFile(f) {
    if (f.h) return f.h.getFile();
    if (f.abs && isPc()) { const r = await window.zks.mppReadAbs(f.abs); if (!r || !r.ok) throw new Error((r && r.error) || 'brak odczytu'); return new File([r.data], r.name || f.name, { lastModified: r.mtime || f.mod || Date.now() }); }
    return viaRoot(f);
  }
  async function load(list) {
    if (!list.length) { toast('Zaznacz pliki do wczytania.', true); return; }
    const viaDir = list.some((f) => !f.h && !(f.abs && isPc()));   // pliki otwierane przez wskazany katalog – potrzebna zgoda na odczyt
    if (viaDir && root && !(await ensureRead(root, true))) { toast('Brak dostępu do katalogu.', true); return; }
    const out = [], bad = [];
    say(`Otwieram ${list.length} ${list.length === 1 ? 'plik' : 'plików'}…`);
    for (const f of list) { try { out.push(await getFile(f)); } catch (e) { bad.push(`${f.name}: ${e.message || e.name}`); } }
    if (bad.length) { say('Nie udało się otworzyć:\n' + bad.slice(0, 8).join('\n') + (bad.length > 8 ? `\n… i ${bad.length - 8} więcej` : '')); toast('Nie udało się otworzyć ' + bad.length + ' plików', true); }
    if (!out.length) return;
    m.close(); onLoad(out);
  }

  function draw() {
    const vis = view(), { depth, rows } = treeRows(vis.slice(0, MAX_ROWS));
    loadSelBtn.textContent = `⤓ Wczytaj zaznaczone (${sel.size})`; loadSelBtn.disabled = !sel.size;
    clear(table);
    if (!vis.length) { table.append(h('div', { class: 'muted', style: { padding: '12px' } }, busy ? 'Szukam…' : all.length ? 'Brak plików pasujących do filtra.' : 'Brak listy – wskaż źródło powyżej.')); return; }
    const cellBox = { verticalAlign: 'top', textAlign: 'left', padding: '2px 6px', whiteSpace: 'nowrap', borderLeft: '1px solid #e2e2e2' };
    const dirCell = (c) => {
      const under = filesUnder(vis, c.key), on = under.length && under.every((f) => sel.has(pathOf(f)));
      const chk = h('input', { type: 'checkbox', checked: on, title: 'Zaznacz wszystkie pliki z tego katalogu (z podkatalogami)', onchange: (e) => { for (const f of under) e.target.checked ? sel.add(pathOf(f)) : sel.delete(pathOf(f)); draw(); } });
      return h('td', { style: { ...cellBox, background: '#f6f6f4', borderTop: '1px solid #ccc' } }, h('label', { title: c.key }, chk, ' 📁 ', c.name), ' ',
        h('span', { class: 'muted', style: { fontSize: '11px' } }, `(${c.count})`), ' ',
        h('button', { class: 'btn small', style: { padding: '0 5px' }, title: `Wczytaj cały katalog: ${c.count} ${c.count === 1 ? 'plik' : 'plików'}`, onclick: () => load(under) }, '⤓'));
    };
    const body = rows.map((r) => {
      const f = r.file, p = pathOf(f), tds = [];
      for (let i = 0; i < depth + 1; i++) {
        if (i < r.col) tds.push(r.cells[i].show ? dirCell(r.cells[i]) : h('td', { style: cellBox }));
        else if (i === r.col) tds.push(h('td', { style: { ...cellBox, borderTop: r.cells.length && r.cells[r.cells.length - 1].show ? '1px solid #ccc' : '' } },
          h('label', { title: f.abs || p }, h('input', { type: 'checkbox', checked: sel.has(p), onchange: (e) => { e.target.checked ? sel.add(p) : sel.delete(p); draw(); } }), ' 🗓 ', f.name), ' ',
          h('button', { class: 'btn small', style: { padding: '0 5px' }, title: 'Wczytaj ten harmonogram', onclick: () => load([f]) }, '⤓')));
        else tds.push(h('td', { style: cellBox }));
      }
      tds.push(h('td', { style: { ...cellBox, color: '#666', fontSize: '11px' } }, f.size ? fmtSize(f.size) : ''), h('td', { style: { ...cellBox, color: '#666', fontSize: '11px' } }, fmtDate(f.mod)));
      return h('tr', {}, ...tds);
    });
    // kolumny = poziomy ścieżki: katalog 1. poziomu, następny…; plik stoi w kolumnie zaraz za swoim katalogiem
    const head = [...Array.from({ length: depth + 1 }, (_, i) => (i ? `Poziom ${i + 1}` : 'Poziom 1 (katalog / plik)')), 'Rozmiar', 'Zmieniony'];
    table.append(h('table', { class: 't', style: { borderCollapse: 'collapse', width: '100%', fontSize: '12px' } },
      h('thead', {}, h('tr', {}, ...head.map((x) => h('th', { style: { position: 'sticky', top: 0, background: '#eee', textAlign: 'left', padding: '3px 6px' } }, x)))),
      h('tbody', {}, ...body)));
    if (vis.length > MAX_ROWS) table.append(h('div', { class: 'muted', style: { padding: '6px' } }, `Pokazano ${MAX_ROWS} z ${vis.length} plików – zawęź filtrem.`));
  }

  async function start() {
    gen++; busy = false; stopBtn.hidden = true;
    if (!root) root = await savedDir(KEY);
    if (!bazy) bazy = await savedBazy();
    if (src === 'idx' && !idxH) { try { const x = await cacheGet(IDX_H); if (x && x.kind === 'file') idxH = x; } catch { /* */ } }
    drawBar();
    if (src === 'idx') readIdx(); else fromDir(false);
  }
  start();
}
