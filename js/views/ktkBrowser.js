// Moduł „🔎 Wyszukiwarka” › „KTK i operacje”: karty technologii i kontroli (KTK) i ich operacje z katalogów zleceń:
// katalog > [lata] > zlecenia > „13. Obróbka mechaniczna” > „KTK” > pliki Excel (z podkatalogami). Przewodnik (plik) może mieć kilka kart –
// w osobnych arkuszach albo jedna pod drugą w arkuszu (logic/ktkParse.js); każda karta ma numer w pliku („karta 2 z 3”).
// Widoki: „Operacje” – wiersz = operacja (komis, klient, nr id, nazwa wyrobu, nr rysunku, waga, nr operacji, treść z formatowaniem, stanowisko, opracował,
// kody QR dokumentu i operacji jak w Excelu); „Karty (przewodniki)” – wiersz = karta (liczba operacji, stanowiska).
// Tabela pokazuje TYLKO plik bazy „Baza_KTK.json” z wybranego katalogu (logic/scanBase.js); czytanie kart z folderów – okno „🔄 Odśwież bazę…”
// (orderScan.refreshDialog). Odczytane pliki w pamięci przeglądarki (IndexedDB) – czytane ponownie tylko po zmianie. SheetJS: vendor/xlsx.full.min.js (cellHTML).
import { h, clear, modal, toast } from '../ui.js';
import { cacheGet, cachePut } from '../cacheDb.js';
import { exportXlsx } from './kierIO.js';
import { komisCmp } from '../logic/specMap.js';
import { komisFromDir } from '../logic/ktParse.js';
import { parseKtkBook, isMachDir, isKtkDir, isKtkFile, cardLabel, findKtkCards } from '../logic/ktkParse.js';
import { qrSvg } from '../logic/qr.js';
import { canPickDir, NO_FS, ensureRead, subdirs, savedBazy, pickBazy, isBazyDir, BAZY_PATH, BAZY_NAME } from './dirPick.js';
import { lsGet, lsSet, pause, loadXlsx, pool, listOrders, safeHtml, readBase, openBaseFile, refreshDialog } from './orderScan.js';
import { sheetTable } from './sheetTable.js';
import { baseInfo, BASE_FILE } from '../logic/scanBase.js';

const TYPE = 'zks-ktk-base', BASE = BASE_FILE[TYPE], KEY = 'ktk', CACHE = 'ktk.cache2', LS_MISS = 'zks.ktk.miss', LS_MODE = 'zks.ktk.mode';

const pos = (r) => (r.of ? `karta ${r.idx} z ${r.of}` : '');
// Kolumny tabel (views/sheetTable.js – filtr / sortowanie w nagłówku jak w Produktach i Harmonogramie, „👁 Moje widoki”, wybór kolumn).
const KOM = { key: 'komis', title: 'Komis', get: (r) => r.komis };
const NR = { key: 'ktk', title: 'Nr KTK', get: (r) => (r.missing ? '⚠ Brak karty KTK – ' + r.missing : r.ktk) };
const POS = { key: 'pos', title: 'Karta', get: (r) => pos(r) };
const SHEET = { key: 'sheet', title: 'Arkusz', get: (r) => (r.sheet || '') + (r.block > 1 ? ` (${r.block}. w arkuszu)` : '') };
const FILE = { key: 'file', title: 'Plik', get: (r) => r.file };
const PATH = { key: 'path', title: 'Ścieżka', get: (r) => r.path };
const card = (key, title) => ({ key, title, get: (r) => r[key] });
/** Widok „Operacje” – wiersz = operacja. */
const COLS = [
  KOM, NR, POS, card('klient', 'Klient'), card('id', 'Nr id'), card('nazwa', 'Nazwa wyrobu'), card('rysunek', 'Nr rysunku'), card('waga', 'Waga'),
  { key: 'nr', title: 'Nr oper.', get: (r) => (r.op ? r.op.nr : '') },
  { key: 'text', title: 'Treść operacji', get: (r) => (r.op ? r.op.text : ''), wide: true },
  { key: 'station', title: 'Stanowisko', get: (r) => (r.op ? r.op.station : '') },
  card('opracowal', 'Opracował'),
  SHEET, FILE,
  { key: 'notes', title: 'Uwagi', get: (r) => (r.op ? r.op.notes : '') },
  card('ilosc', 'Ilość'),
  card('docQr', 'QR dokumentu'),
  { key: 'opQr', title: 'QR operacji', get: (r) => (r.op ? r.op.qr : '') },
  PATH,
];
/** Widok „Karty (przewodniki)” – wiersz = karta. */
const CCOLS = [
  KOM, NR, POS, card('klient', 'Klient'), card('id', 'Nr id'), card('nazwa', 'Nazwa wyrobu'), card('rysunek', 'Nr rysunku'), card('waga', 'Waga'), card('ilosc', 'Ilość'),
  card('nOps', 'Operacji'), { key: 'stations', title: 'Stanowiska', get: (r) => r.stations, wide: true }, card('opracowal', 'Opracował'),
  SHEET, FILE, card('docQr', 'QR dokumentu'), PATH,
];
const SECTIONS = [
  { id: 'card', label: 'Karta (nagłówek)', test: (c) => ['komis', 'ktk', 'pos', 'klient', 'id', 'nazwa', 'rysunek', 'waga', 'ilosc', 'opracowal'].includes(c.key) },
  { id: 'op', label: 'Operacja', test: (c) => ['nr', 'text', 'station', 'notes', 'nOps', 'stations'].includes(c.key) },
  { id: 'qr', label: 'Kody QR', test: (c) => /Qr$/.test(c.key) },
  { id: 'file', label: 'Plik', test: (c) => ['sheet', 'file', 'path'].includes(c.key) },
];

/** Karty (wpisy bazy) → wiersze tabeli: jeden na operację (karta bez operacji – jeden wiersz); [first] – pierwszy wiersz karty (widok „Karty”). */
function cardRows(cards) {
  const out = [];
  for (const card of cards) {
    const ops = card.ops || [];
    const base = { ...card, ops: undefined, komis: card.komis || komisFromDir(card.dir) || card.dir, ktk: card.nr, cardKey: card.path + '|' + card.sheet + '|' + (card.block || 1),
      nOps: ops.length, stations: [...new Set(ops.map((o) => o.station).filter(Boolean))].join(', '), opsText: ops.map((o) => o.text).join(' ') };
    if (!ops.length) out.push({ ...base, op: null, first: true });
    else ops.forEach((op, i) => out.push({ ...base, op, first: i === 0 }));
  }
  return out;
}

function readBook(buf) { return window.XLSX.read(buf, { type: 'array', cellHTML: true, cellFormula: false, cellStyles: false, cellDates: true, bookVBA: false }); }

/** Przeszukanie zleceń [list] (okno „Odśwież bazę”): karty z „13. Obróbka mechaniczna” › „KTK” → { items (karty), miss, summary }. */
async function scanKtk(root, list, { live, say, errs }) {
  await loadXlsx();
  const files = [], miss = []; let k = 0;
  await pool(list, 6, async (o) => {
    if (!live()) return;
    const noKtk = (why) => miss.push({ missing: why, komis: komisFromDir(o.name) || o.name, dir: o.name, path: o.path });
    let ktk = o.ktk || null;
    try {
      if (!ktk) {
        const mach = o.mach || (await subdirs(o.h)).filter(([n]) => isMachDir(n));
        if (!mach.length) { noKtk('brak folderu „13. Obróbka mechaniczna”'); return; }
        ktk = [];
        for (const [mn, mh] of mach) for (const [kn, kh] of await subdirs(mh)) if (isKtkDir(kn)) ktk.push([mn + '/' + kn, kh]);
        if (!ktk.length) { noKtk('brak folderu „KTK” w „' + mach.map(([n]) => n).join('”, „') + '”'); return; }
      }
    } catch { errs.push(o.path + ': brak dostępu'); return; }
    let mine = 0;
    for (const [kn, kh] of ktk) {
      const take = async (dir, path, depth) => {
        for await (const [n, x] of dir.entries()) {
          if (x.kind === 'file' && isKtkFile(n) && ++mine) files.push({ order: o.name, name: n, h: x, path: path + '/' + n });
          else if (x.kind === 'directory' && depth < 2 && !/^[.~$]/.test(n)) await take(x, path + '/' + n, depth + 1);
        }
      };
      try { await take(kh, o.ktk ? o.path : o.path + '/' + kn, 0); } catch { errs.push(o.path + '/' + kn + ': brak dostępu'); }
    }
    if (!mine) noKtk('folder „KTK” bez plików Excel');
    say(`Szukam kart KTK: zlecenie ${++k} z ${list.length}${o.name ? ': ' + o.name : ''}`);
  });
  if (!live()) return { items: [], miss: [], summary: '' };
  let cache = {}; try { cache = (await cacheGet(CACHE)) || {}; } catch { /* */ }
  let done = 0, fresh = 0, multi = 0; const items = [];
  await pool(files, 3, async (f) => {
    if (!live()) return;
    try {
      const file = await f.h.getFile(), ck = root.name + '/' + f.path, c = cache[ck];
      let data;
      if (c && c.size === file.size && c.mod === file.lastModified) data = c.data;
      else { data = parseKtkBook(readBook(await file.arrayBuffer())); cache[ck] = { size: file.size, mod: file.lastModified, data }; fresh++; }
      if (data.length > 1) multi++;
      items.push(...data.map((card) => ({ ...card, dir: f.order, file: f.name, path: f.path, mod: file.lastModified })));
    } catch (e) { errs.push(f.path + ': ' + (e && e.name === 'NotReadableError' ? 'plik zablokowany lub niedostępny' : 'nie udało się odczytać')); }
    if (++done % 5 === 0) { say(`Czytam przewodniki: ${done} z ${files.length} (nowe / zmienione: ${fresh})`); await pause(); }
  });
  if (fresh) { try { await cachePut(CACHE, cache); } catch { /* bez pamięci */ } }
  const ops = items.reduce((n, c) => n + c.ops.length, 0);
  return { items, miss, summary: `${root.name}: przeszukano ${list.length} ${list.length === 1 ? 'zlecenie' : 'zleceń'} – plików ${files.length} (odczytane na nowo: ${fresh}), kart ${items.length}` +
    (multi ? ` (plików z kilkoma kartami: ${multi})` : '') + `, operacji ${ops}, bez KTK: ${miss.length} · ${new Date().toLocaleTimeString('pl-PL')}` };
}

/** Okno z kodem QR (do zeskanowania z ekranu) i jego treścią. */
function qrDialog(title, text, off) {
  const img = h('div', { style: { width: '240px', height: '240px', margin: '0 auto', background: '#fff' } }); img.innerHTML = qrSvg(text, { px: 240 });
  const m = modal(title, h('div', {}, img,
    h('pre', { style: { userSelect: 'all', whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontSize: '13px', background: '#f4f4f4', padding: '6px' } }, text),
    off ? h('p', { class: 'muted' }, 'W pliku kody QR są wyłączone (komórka H1 = „x”) – kod policzony ze wzoru karty.') : null,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: async () => { try { await (window.zks && window.zks.copyText ? window.zks.copyText(text) : navigator.clipboard.writeText(text)); toast('Skopiowano treść kodu'); } catch (e) { toast('Nie skopiowano: ' + e.message, true); } } }, 'Kopiuj treść'),
      h('button', { class: 'btn primary', onclick: () => m.close() }, 'Zamknij'))));
}

/** Okno karty KTK: nagłówek karty, kod QR dokumentu i operacje ([ops]); operacja [hiNr] podświetlona i przewinięta do widoku. [card] – wpis bazy albo wiersz tabeli. */
export function ktkCardDialog(card, ops, hiNr = null) {
  const r = { ...card, komis: card.komis || komisFromDir(card.dir) || card.dir, ktk: card.ktk ?? card.nr };
  const line = (l, v) => h('div', {}, h('b', {}, l + ': '), v || '—');
  const same = (op) => hiNr != null && String(op.nr).trim() === String(hiNr).trim();
  let hiRow = null;
  const dm = modal(`KTK ${r.ktk || ''} – ${r.komis}`, h('div', { style: { userSelect: 'text' } },
    h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 16px' } },
      line('Komis', r.komis), line('Klient', r.klient), line('Nr KTK', r.ktk), line('Nr id elementu', r.id), line('Nazwa wyrobu', r.nazwa), line('Nr rysunku', r.rysunek),
      line('Waga', r.waga), line('Ilość', r.ilosc), line('Opracował', r.opracowal), line('Karta w pliku', cardLabel(r))),
    h('div', { style: { margin: '6px 0' } }, h('button', { class: 'btn small', onclick: () => qrDialog('QR dokumentu', r.docQr, r.qrOff) }, '▦ QR dokumentu'), ' ', h('span', { style: { fontFamily: 'monospace', fontSize: '11px' } }, r.docQr)),
    hiNr != null && !ops.some(same) ? h('div', { class: 'err', style: { margin: '4px 0' } }, `Operacji ${hiNr} nie ma na tej karcie.`) : null,
    h('table', { class: 't', style: { borderCollapse: 'collapse', width: '100%', fontSize: '12px' } },
      h('thead', {}, h('tr', {}, ...['Nr', 'Treść operacji', 'Stanowisko', 'Uwagi', 'QR'].map((t) => h('th', { style: { textAlign: 'left', background: '#eee', padding: '3px 5px' } }, t)))),
      h('tbody', {}, ...ops.map((op) => { const d = h('div', { style: { whiteSpace: 'pre-wrap' } }); d.append(op.html ? safeHtml(op.html) : op.text);
        const tr = h('tr', { style: same(op) ? { background: '#fff3b0', outline: '2px solid #1565c0', outlineOffset: '-2px' } : {} }, h('td', { style: { verticalAlign: 'top', padding: '3px 5px', fontWeight: 700 } }, String(op.nr)), h('td', { style: { verticalAlign: 'top', padding: '3px 5px', textAlign: 'left' } }, d),
          h('td', { style: { verticalAlign: 'top', padding: '3px 5px' } }, op.station), h('td', { style: { verticalAlign: 'top', padding: '3px 5px' } }, op.notes),
          h('td', { style: { verticalAlign: 'top', padding: '3px 5px' } }, h('button', { class: 'btn small', title: op.qr, onclick: () => qrDialog('QR operacji ' + op.nr, op.qr, r.qrOff) }, '▦')));
        if (same(op) && !hiRow) hiRow = tr;
        return tr; }))),
    h('div', { class: 'muted', style: { fontSize: '12px', marginTop: '6px' } }, '📄 ', r.path),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => dm.close() }, 'Zamknij'))), { wide: true });
  dm.root.classList.add('kr-dialog');
  if (hiRow) setTimeout(() => hiRow.scrollIntoView({ block: 'center' }), 50);
  return dm;
}

// ---------- „🔎 Znajdź w przewodniku” (analiza operacji: Rejestr operacji, Tablica – views/boardEvent.js) ----------
let lastBase = null;   // ostatnio wczytana baza KTK (wyszukiwarka albo wyszukiwanie operacji) – bez ponownego czytania pliku
const cardKomis = (c) => c.komis || komisFromDir(c.dir) || c.dir;
async function ktkBase() {
  if (lastBase) return lastBase;
  if (!canPickDir()) return null;
  const root = await savedBazy();
  if (!root || !(await ensureRead(root, true))) return null;
  return (lastBase = await readBase(root, TYPE));
}
/** Szuka karty KTK operacji (komis, nr KTK, nr operacji) w bazie „Baza_KTK.json” z katalogu baz i pokazuje ją z podświetloną operacją. */
export async function findInGuide({ komis, ktk, oper }) {
  let base = null;
  try { base = await ktkBase(); } catch (e) { toast(`Nie wczytano bazy „${BASE}”: ${e.message || e}`, true); }
  if (!base) {
    const m = modal('🔎 Znajdź w przewodniku', h('div', {},
      h('p', {}, `Brak bazy KTK („${BASE}”). Wskaż katalog baz ${BAZY_PATH} w module „🔎 Wyszukiwarka” › „KTK i operacje” albo otwórz plik bazy.`),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij'),
        h('button', { class: 'btn primary', onclick: async () => { m.close(); try { const b = await openBaseFile(TYPE); if (b) { lastBase = b; findInGuide({ komis, ktk, oper }); } } catch (e) { toast('Nie wczytano bazy: ' + (e.message || e), true); } } }, '📂 Otwórz plik bazy…'))));
    return;
  }
  const { hits, ofKomis } = findKtkCards(base, komis, ktk, cardKomis);
  const withOp = hits.filter((c) => (c.ops || []).some((o) => String(o.nr).trim() === String(oper).trim()));
  const list = withOp.length ? withOp : hits;
  if (list.length === 1) { ktkCardDialog(list[0], list[0].ops || [], oper); return; }
  // kilka kart albo brak – wybór z listy (karty tego nr KTK, a gdy nie ma – wszystkie karty komisu)
  const pick = list.length ? list : ofKomis;
  const m = modal('🔎 Znajdź w przewodniku', h('div', {},
    h('p', {}, list.length ? `Komis ${komis}, KTK ${ktk}: ${list.length} kart${withOp.length ? ' z operacją ' + oper : ''} – wybierz:`
      : pick.length ? `W bazie nie ma karty KTK „${ktk}” komisu ${komis}. Karty tego komisu (${pick.length}):` : `W bazie (${baseInfo(base)}) nie ma kart komisu ${komis}.`),
    h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '50vh', overflow: 'auto' } }, ...pick.map((c) => h('button', { class: 'btn', style: { textAlign: 'left' }, onclick: () => { m.close(); ktkCardDialog(c, c.ops || [], oper); } },
      `KTK ${c.nr || '—'} · ${cardLabel(c)} · ${c.nazwa || ''} · ${c.rysunek || ''} · ${(c.ops || []).length} oper. · ${c.file}`))),
    h('p', { class: 'muted', style: { fontSize: '11px' } }, 'Baza: ' + baseInfo(base) + ' – nieaktualna? „🔄 Odśwież bazę…” w Wyszukiwarce.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => { lastBase = null; m.close(); findInGuide({ komis, ktk, oper }); } }, '↻ Wczytaj bazę ponownie'), h('button', { class: 'btn primary', onclick: () => m.close() }, 'Zamknij'))));
}

/** Wyszukiwarka w [host] (moduł „🔎 Wyszukiwarka”, views/searchModule.js); zwraca funkcję sprzątającą. Tabela pokazuje TYLKO plik bazy (Baza_KTK.json);
 * czytanie kart z folderów – w oknie „🔄 Odśwież bazę…” ([canRefresh]). */
export function mountKtkBrowser(host, { canExport = true, canRefresh = true, userKey = '' } = {}) {
  let root = null, rows = [], cards = [], missRows = [], base = null, alive = true, shown = [];   // root – katalog baz; shown – wiersze po filtrach (Excel)
  let mode = lsGet(LS_MODE, 'ops') === 'cards' ? 'cards' : 'ops';
  const status = h('div', { class: 'muted', style: { fontSize: '12px', minHeight: '16px', whiteSpace: 'pre-line' } });
  const resumeBtn = h('button', { class: 'btn small primary', hidden: true, onclick: async () => { if (root && await ensureRead(root, true)) { resumeBtn.hidden = true; load(); } } }, '🔓 Wznów dostęp');
  const showMiss = h('input', { type: 'checkbox', checked: lsGet(LS_MISS, false), onchange: () => { lsSet(LS_MISS, showMiss.checked); fill(); } });
  const modeBox = h('span', { class: 'tb-group' });
  const baseBtn = h('button', { class: 'btn', title: canRefresh ? `Baza KTK: katalog baz, otwarcie / pobranie pliku „${BASE}” i odświeżenie (przeszukanie folderów „13. Obróbka mechaniczna” › „KTK” zleceń)` : `Baza KTK: katalog baz i otwarcie / pobranie pliku „${BASE}”`, onclick: () => openBaseWin() }, canRefresh ? '🔄 Odśwież bazę…' : '🗄 Baza…');
  const mkTable = (key) => sheetTable({ storageKey: 'ktk.' + key, defaultVisible: 14, sections: SECTIONS, userKey,
    onRow: (r) => { if (!r.missing) details(r); },
    rowStyle: (r) => (r.missing ? { background: '#fff4f2', color: '#b3261e', fontStyle: 'italic' } : key === 'ops' && r.first ? { borderTop: '2px solid #bbb' } : null),
    cellStyle: (r, c) => ({ verticalAlign: 'top', whiteSpace: 'pre-wrap', ...(c.wide ? { minWidth: '260px', maxWidth: '520px' } : { maxWidth: '260px' }),
      ...(c.key === 'komis' || c.key === 'ktk' ? { fontWeight: 700 } : null), ...(c.key === 'pos' && r.of > 1 ? { color: '#8a4b00' } : null),
      ...(/Qr$|^path$/.test(c.key) ? { fontFamily: 'monospace', fontSize: '10px', wordBreak: 'break-all' } : null) }),
    onDraw: (list) => { if (mode === key) shown = list; },
    toolbar: [
      h('label', { title: 'Pokaż też zlecenia, w których nie znaleziono kart KTK (brak folderu „13. Obróbka mechaniczna” › „KTK” albo folder bez plików Excel)' }, showMiss, ' pokaż katalogi bez KTK'),
      canExport ? h('button', { class: 'btn', title: 'Widoczne wiersze (po filtrach) do pliku Excel', onclick: exportRows }, '⬇ Excel') : null] });
  // osobne tabele (filtry, kolumny i widoki zapamiętane osobno); pasek z przełącznikiem trybu nad tabelą
  const tables = { ops: mkTable('ops'), cards: mkTable('cards') };
  const holder = h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } });
  const box = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', height: '100%', minHeight: 0 } },
    h('div', { class: 'row', style: { gap: '6px', alignItems: 'center', flexWrap: 'wrap' } }, baseBtn, resumeBtn, modeBox, status), holder);
  host.append(box);
  const cleanup = () => { alive = false; tables.ops.destroy(); tables.cards.destroy(); };
  /** Dane do tabeli bieżącego trybu (zlecenia bez KTK na końcu, jeśli zaznaczone). */
  function fill() {
    const t = tables[mode], list = mode === 'cards' ? cards : rows;
    clear(holder).append(t.el);
    t.setData(mode === 'cards' ? CCOLS : COLS, showMiss.checked ? [...list, ...missRows] : list, (r, c) => { const v = c.get(r); return v == null ? '' : String(v); });
  }
  const paintMode = () => clear(modeBox).append(...[['ops', 'Operacje', 'Wiersz = operacja'], ['cards', 'Karty (przewodniki)', 'Wiersz = karta: przewodnik może mieć kilka kart – każda z numerem „karta n z m”']].map(([k, t, tip]) =>
    h('button', { class: 'btn' + (mode === k ? ' primary' : ''), title: tip, onclick: () => { mode = k; lsSet(LS_MODE, k); paintMode(); fill(); } }, t)));
  paintMode(); fill();
  if (!canPickDir()) { status.textContent = NO_FS + `\nMożesz otworzyć plik bazy „${BASE}” zapisany w programie PC („${baseBtn.textContent}”).`; return cleanup; }

  async function chooseBazy() {
    try { const d = await pickBazy(); if (!d) return null; root = d; rows = []; cards = []; missRows = []; base = null; fill(); await load(true); return d; }
    catch (e) { status.textContent = 'Nie udało się otworzyć katalogu: ' + (e.message || e); return null; }
  }
  /** Karty z bazy do tabeli. */
  function applyBase(b, from) {
    base = b; rows = cardRows(b.items).sort((x, y) => komisCmp(x.komis, y.komis) || String(x.cardKey).localeCompare(String(y.cardKey), 'pl', { numeric: true }) || (Number(x.op && x.op.nr) || 0) - (Number(y.op && y.op.nr) || 0)); cards = rows.filter((r) => r.first); missRows = b.miss; lastBase = b; fill();
    status.textContent = `${baseInfo(b)}${from ? ' (' + from + ')' : root ? ' w ' + root.name : ''}: ${b.items.length} kart KTK, ${rows.filter((r) => r.op).length} operacji w ${b.orders} zleceniach` + (missRows.length ? ` · bez KTK: ${missRows.length}` : '');
  }
  /** Plik bazy z katalogu baz (wyszukiwarka nie przeszukuje folderów – to robi okno „Odśwież bazę”). */
  async function load(gesture = false) {
    if (!root) { status.textContent = `Wskaż katalog baz ${BAZY_PATH}: „${baseBtn.textContent}” › „📁 Katalog baz…”.`; fill(); return; }
    const warn = isBazyDir(root) ? '' : `\n⚠ Wskazany katalog baz „${root.name}” to nie ${BAZY_NAME} – pliki baz są w ${BAZY_PATH}.`;
    if (!(await ensureRead(root, gesture))) { resumeBtn.hidden = false; status.textContent = `Kliknij „Wznów dostęp”, aby przeglądarka znów pozwoliła czytać katalog ${root.name}.`; return; }
    resumeBtn.hidden = true;
    let b = null;
    try { b = await readBase(root, TYPE); } catch (e) { if (alive) { status.textContent = `Plik bazy „${BASE}” w katalogu ${root.name} jest nieczytelny: ${e.message || e}`; fill(); } return; }
    if (!alive) return;
    if (b) { applyBase(b); status.textContent += warn; return; }
    rows = []; cards = []; missRows = []; base = null; fill();
    status.textContent = `W katalogu ${root.name} nie ma pliku bazy „${BASE}” – ` + (canRefresh ? 'utwórz go: „🔄 Odśwież bazę…”.' : 'utworzy go osoba z uprawnieniem „Odśwież bazę”.') + warn;
  }
  async function openFile() {
    try { const b = await openBaseFile(TYPE); if (b) applyBase(b, 'z pliku'); }
    catch (e) { toast('Nie wczytano bazy: ' + (e.message || e), true); }
  }
  function openBaseWin() {
    refreshDialog({ title: (canRefresh ? '🔄 Odśwież bazę KTK' : '🗄 Baza KTK'), type: TYPE, canRefresh, canExport, ordersKey: KEY, komPrefix: 'zks.ktk.kom:',
      getBazy: () => root, chooseBazy, openFile, getBase: () => base,
      getOrders: async (dir, say) => (isKtkDir(dir.name) ? Object.assign([{ name: '', h: dir, path: dir.name, ktk: [[dir.name, dir]] }], { single: true })
        : isMachDir(dir.name) ? Object.assign([{ name: '', h: dir, path: dir.name, mach: [[dir.name, dir]] }], { single: true })
          : listOrders(dir, isMachDir, say)),
      scan: (dir, list, ctx) => scanKtk(dir, list, ctx),
      onDone: (b) => { if (alive) applyBase(b, 'odświeżona'); } });
  }

  function details(r) { ktkCardDialog(r, rows.filter((x) => x.cardKey === r.cardKey && x.op).map((x) => x.op), r.op ? r.op.nr : null); }
  function exportRows() {
    const list = shown, cols = mode === 'cards' ? CCOLS : COLS; if (!list.length) { toast('Brak wierszy do zapisania.', true); return; }
    exportXlsx(`KTK_${mode === 'cards' ? 'karty' : 'operacje'}_${new Date().toISOString().slice(0, 10)}.xlsx`, 'KTK', cols.map((c) => c.title),
      list.map((r) => cols.map((c) => (r.missing && !['komis', 'ktk', 'path'].includes(c.key) ? '' : (() => { const v = c.get(r); return v == null ? '' : v; })()))));
  }

  (async () => { root = await savedBazy(); if (alive) load(); })();
  return cleanup;
}
