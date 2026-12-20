// Wspólne dla wyszukiwarek dokumentów w katalogach zleceń (KTK; KT ma własną kopię): biblioteka Excela, lista zleceń z katalogu ([lata] > zlecenia)
// i okno wyboru komisów (rok, wszystkie / żadne / ostatnie N), wybór zapamiętany per katalog.
import { h, clear, modal, toast } from '../ui.js';
import { komisList, komisCmp } from '../logic/specMap.js';
import { subdirs, ensureRead, savedDir, pickDir, isBazyDir, BAZY_ONLY, BAZY_PATH } from './dirPick.js';
import { downloadBytes } from './kierIO.js';
import { BASE_FILE, checkBase, makeBase } from '../logic/scanBase.js';

export const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
export const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* bez pamięci */ } };
export const pause = () => new Promise((r) => setTimeout(r, 0));
const hasYear = (n) => /(^|\D)(19|20)\d\d(\D|$)/.test(n);
const yearKey = (x) => (x.y === null ? 'inne' : '20' + String(x.y).padStart(2, '0'));

let libLoading = null;
/** SheetJS (window.XLSX) z vendor/, raz na sesję. */
export function loadXlsx() {
  if (window.XLSX) return Promise.resolve();
  if (!libLoading) libLoading = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'vendor/xlsx.full.min.js'; s.onload = () => res(); s.onerror = () => { libLoading = null; rej(new Error('Nie wczytano biblioteki Excela.')); };
    document.head.append(s);
  });
  return libLoading;
}
export async function pool(items, k, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(k, items.length) }, async () => { while (i < items.length) await fn(items[i++]); })); }

/**
 * Zlecenia katalogu [root]: [{ name, h, path }] posortowane rok/nr; katalog z latami – zlecenia o poziom niżej.
 * [isOrderOwn(name)] – podkatalog, po którym poznać, że [root] to jedno zlecenie (wynik z .single = true).
 */
export async function listOrders(root, isOrderOwn, onStatus = () => {}) {
  const kids = await subdirs(root);
  if (kids.some(([n]) => isOrderOwn(n))) return Object.assign([{ name: root.name, h: root, path: root.name }], { single: true });
  let list = kids.map(([n, x]) => ({ name: n, h: x, path: root.name + '/' + n }));
  if (!hasYear(root.name) && kids.length && kids.filter(([n]) => hasYear(n)).length >= kids.length / 2) {
    list = [];
    for (const [y, yh] of kids) { onStatus('Otwieram ' + y); for (const [n, x] of await subdirs(yh)) list.push({ name: n, h: x, path: root.name + '/' + y + '/' + n }); }
  }
  return list.sort((a, b) => komisCmp(a.name, b.name));
}

/** Okno wyboru komisów; [sel] – Set dotychczasowego wyboru albo null (wszystkie); [onGo(selOrNull)] – null = wszystkie. */
export function komisDialog({ title, orders, sel, onGo, goLabel = '🔎 Przeszukaj zaznaczone' }) {
  const all = komisList(orders.map((o) => o.name)), draft = new Set(sel ? [...sel] : all.map((x) => x.name));
  const kq = h('input', { type: 'search', placeholder: 'Szukaj komisu…', style: { width: '200px' }, oninput: () => paint() });
  const lastN = h('input', { type: 'number', value: 20, min: 1, style: { width: '60px' } });
  const list = h('div', { style: { maxHeight: '55vh', overflow: 'auto', margin: '6px 0' } }), info = h('span', { class: 'muted' });
  let vis = all;
  function paint() {
    const t = kq.value.trim().toLowerCase(); vis = t ? all.filter((x) => x.komis.toLowerCase().includes(t) || String(x.name).toLowerCase().includes(t)) : all;
    const by = new Map(); for (const x of vis) { const k = yearKey(x); if (!by.has(k)) by.set(k, []); by.get(k).push(x); }
    clear(list);
    for (const [y, xs] of by) {
      list.append(h('div', { style: { fontWeight: 700, borderTop: '1px solid #ddd', marginTop: '4px', paddingTop: '2px' } },
        h('label', {}, h('input', { type: 'checkbox', checked: xs.every((x) => draft.has(x.name)), onchange: (e) => { for (const x of xs) e.target.checked ? draft.add(x.name) : draft.delete(x.name); paint(); } }), ' ', y),
        h('span', { class: 'muted', style: { fontWeight: 400, marginLeft: '8px' } }, `${xs.filter((x) => draft.has(x.name)).length} z ${xs.length}`)),
      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(90px,1fr))', gap: '2px 8px' } },
        ...xs.map((x) => h('label', { title: x.name }, h('input', { type: 'checkbox', checked: draft.has(x.name), onchange: (e) => { e.target.checked ? draft.add(x.name) : draft.delete(x.name); paint(); } }), ' ', x.komis))));
    }
    if (!vis.length) list.append(h('p', { class: 'muted' }, 'Brak komisów.'));
    info.textContent = `zaznaczone: ${draft.size} z ${all.length}`;
  }
  const km = modal(title, h('div', {},
    h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', alignItems: 'center' } }, kq,
      h('button', { class: 'btn small', onclick: () => { for (const x of vis) draft.add(x.name); paint(); } }, 'Wszystkie'),
      h('button', { class: 'btn small', onclick: () => { for (const x of vis) draft.delete(x.name); paint(); } }, 'Żadne'),
      h('button', { class: 'btn small', title: 'Tylko ostatnie N komisów (wg roku i numeru)', onclick: () => { draft.clear(); for (const x of vis.filter((v) => v.y !== null).slice(-Math.max(1, +lastN.value || 20))) draft.add(x.name); paint(); } }, 'Ostatnie'), lastN, info),
    list,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => km.close() }, 'Anuluj'),
      h('button', { class: 'btn primary', onclick: () => { if (!draft.size) { info.textContent = 'Zaznacz co najmniej jeden komis.'; return; } km.close(); onGo(draft.size === all.length ? null : draft); } }, goLabel))), { wide: true });
  paint();
}

/** Treść z formatowaniem (HTML z SheetJS) → bezpieczny fragment DOM: tylko tekst, b/i/u/br/sub/sup i span z pogrubieniem, kursywą, podkreśleniem, kolorem. */
export function safeHtml(html) {
  const frag = document.createDocumentFragment();
  const doc = new DOMParser().parseFromString('<body>' + String(html || '') + '</body>', 'text/html');
  const OK = new Set(['B', 'I', 'U', 'S', 'STRONG', 'EM', 'SUB', 'SUP', 'BR', 'SPAN', 'FONT']);
  const copy = (from, to) => {
    for (const n of from.childNodes) {
      if (n.nodeType === 3) { to.append(n.textContent); continue; }
      if (n.nodeType !== 1) continue;
      const tag = OK.has(n.tagName) ? (n.tagName === 'FONT' ? 'SPAN' : n.tagName) : 'SPAN', el = document.createElement(tag);
      const st = n.style || {};
      if (st.fontWeight) el.style.fontWeight = st.fontWeight;
      if (st.fontStyle) el.style.fontStyle = st.fontStyle;
      if (st.textDecoration) el.style.textDecoration = st.textDecoration;
      const color = st.color || n.getAttribute('color'); if (color) el.style.color = color;
      if (st.verticalAlign) el.style.verticalAlign = st.verticalAlign;
      copy(n, el); to.append(el);
    }
  };
  copy(doc.body, frag);
  return frag;
}

// ---------- plik bazy wyszukiwarki (JSON w katalogu zleceń – logic/scanBase.js) ----------
/** Baza [type] z katalogu baz [root]; null – brak pliku; wyjątek – plik nieczytelny. */
export async function readBase(root, type) {
  try { const f = await (await root.getFileHandle(BASE_FILE[type])).getFile(); return checkBase(JSON.parse(await f.text()), type); }
  catch (e) { if (e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return null; throw e; }
}
/** Zgoda na zapis w katalogu – pytanie tylko z kliknięcia (gest użytkownika). */
export async function askWrite(root) {
  try { if (await root.queryPermission({ mode: 'readwrite' }) === 'granted') return true; return (await root.requestPermission({ mode: 'readwrite' })) === 'granted'; } catch { return false; }
}
/** Zapis bazy do jej pliku w katalogu baz [root] – tylko „###BAZY###” (dirPick.isBazyDir). */
export async function writeBase(root, base) {
  if (!isBazyDir(root)) throw new Error(BAZY_ONLY);
  const w = await (await root.getFileHandle(BASE_FILE[base.type], { create: true })).createWritable();
  await w.write(JSON.stringify(base)); await w.close();
}
/** Okno wyboru pliku bazy z dysku (działa też na iPhonie); null – anulowano. */
export function openBaseFile(type) {
  return new Promise((res, rej) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
    i.onchange = async () => { const f = i.files && i.files[0]; if (!f) { res(null); return; } try { res(checkBase(JSON.parse(await f.text()), type)); } catch (e) { rej(e instanceof SyntaxError ? new Error('to nie jest plik JSON') : e); } };
    i.click();
  });
}
/** Pobranie bazy jako plik (PC – okno zapisu, przeglądarka – pobieranie). */
export async function saveBaseAs(base) {
  const name = BASE_FILE[base.type], bytes = new TextEncoder().encode(JSON.stringify(base));
  if (window.zks && window.zks.saveFile) {
    let b = ''; for (let i = 0; i < bytes.length; i += 0x8000) b += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return window.zks.saveFile(name, 'application/json', btoa(b));
  }
  downloadBytes(name, bytes, 'application/json'); return true;
}

/**
 * Okno „Baza” wyszukiwarki (KT / KTK) – wszystko poza samą tabelą: katalog baz (Z:\PO_Obróbka mechaniczna\###BAZY###), otwarcie / pobranie pliku bazy
 * i (z uprawnieniem) „🔄 Odśwież bazę”: katalog zleceń (tylko odczyt, zapamiętany), wybór komisów, przeszukanie folderów i zapis pliku bazy w katalogu baz
 * (tylko „###BAZY###”, dirPick.isBazyDir). Główne okno wyszukiwarki czyta tylko plik bazy.
 * [o]: { title, type, canRefresh, canExport, getBazy() → katalog baz albo null, chooseBazy() → nowy katalog baz (wyszukiwarka wczytuje z niego bazę),
 *        openFile(), getBase() → bieżąca baza, ordersKey, komPrefix, getOrders(root, say), scan(root, list, { live, say, errs }) → { items, miss, summary }, onDone(base) }
 * Wpisy komisów spoza wyboru zostają w bazie bez zmian (logic/scanBase.js makeBase), jeśli baza dotyczy tego samego katalogu zleceń.
 */
export function refreshDialog(o) {
  const { type } = o, file = BASE_FILE[type], fs = typeof window !== 'undefined' && !!window.showDirectoryPicker, canRun = !!o.canRefresh && fs;
  let bazy = o.getBazy(), root = null, orders = null, gen = 0, running = false;
  const komKey = () => (o.komPrefix || 'zks.' + type + '.kom:') + (root ? root.name : '');
  const komSel = () => { const v = lsGet(komKey(), null); return Array.isArray(v) ? new Set(v) : null; };
  const bazyLbl = h('b', {}), bazyWarn = h('span', { class: 'err' }), rootLbl = h('b', {}, '—'), baseLbl = h('div', {}), komLbl = h('span', {}), say = (t) => { prog.textContent = t; };
  const prog = h('div', { class: 'muted', style: { whiteSpace: 'pre-line', minHeight: '36px', fontSize: '12px', margin: '6px 0' } });
  const bazyBtn = h('button', { class: 'btn small', title: `Katalog baz ${BAZY_PATH} – wspólny dla KT, KTK i MPP, zapamiętany w tej przeglądarce`, onclick: async () => { const d = await o.chooseBazy(); if (d) { bazy = d; paint(); } } }, '📁 Katalog baz…');
  const rootBtn = h('button', { class: 'btn small', title: 'Katalog zleceń do przeszukania (np. katalog roku albo dysk z latami) – tylko odczyt, zapamiętany w tej przeglądarce', onclick: () => pickRoot() }, '📁 Katalog zleceń…');
  const komBtn = h('button', { class: 'btn small', title: 'Wybór komisów (zleceń) do przeszukania – zapamiętany dla katalogu', onclick: () => pickKom() }, '📁 Komisy…');
  const goBtn = h('button', { class: 'btn primary', title: `Przeszukaj foldery zaznaczonych komisów i zapisz plik ${file} w katalogu baz`, onclick: () => run() }, '🔄 Odśwież bazę');
  const stopBtn = h('button', { class: 'btn', hidden: true, onclick: () => { gen++; running = false; paint(); say('Zatrzymano – baza bez zmian.'); } }, '⏹ Stop');
  const closeBtn = h('button', { class: 'btn', onclick: () => m.close() }, 'Zamknij');
  const sec = (t) => h('div', { style: { fontWeight: 700, borderBottom: '1px solid #ccc', margin: '10px 0 4px' } }, t);
  function paint() {
    const b = o.getBase();
    bazyLbl.textContent = bazy ? (bazy.native ? bazy.path + ' (połączony automatycznie)' : bazy.name) : '— (wskaż)';
    bazyWarn.textContent = bazy && !isBazyDir(bazy) ? ' ⚠ ' + BAZY_ONLY : '';
    rootLbl.textContent = root ? root.name : '— (wskaż)';
    baseLbl.textContent = b ? `Plik bazy „${file}”: ${new Date(b.created).toLocaleString('pl-PL')} · katalog zleceń ${b.root} · wpisów ${b.items.length}, zleceń ${b.orders}` + (root && b.root !== root.name ? ' – ⚠ inny katalog zleceń: odświeżenie zastąpi całą bazę' : '') : `Plik bazy „${file}”: brak` + (canRun ? ' – utworzy go „🔄 Odśwież bazę”.' : '.');
    const sel = komSel(), n = orders ? orders.length : 0;
    komLbl.textContent = !root ? '' : orders && orders.single ? 'Katalog to jedno zlecenie.' : sel ? `Komisy: zaznaczone ${n ? orders.filter((x) => sel.has(x.name)).length : sel.size} z ${n || '?'}` : `Komisy: wszystkie${n ? ' (' + n + ')' : ''}`;
    komBtn.hidden = !root || !!(orders && orders.single);
    goBtn.disabled = running || !root || !isBazyDir(bazy); komBtn.disabled = running; rootBtn.disabled = running; bazyBtn.disabled = running; stopBtn.hidden = !running;
  }
  async function pickRoot() {
    try { const d = await pickDir(o.ordersKey); if (!d) return; root = d; orders = null; paint(); loadOrders(true); } catch (e) { say('Nie udało się otworzyć katalogu: ' + (e.message || e)); }
  }
  async function loadOrders(ask) {
    if (!root) return null;
    if (orders) return orders;
    if (!(await ensureRead(root, ask))) { say(`Przeglądarka pyta o zgodę na czytanie katalogu ${root.name} – kliknij „🔄 Odśwież bazę” albo „📁 Komisy…”.`); return null; }
    say('Czytam listę komisów…');
    try { orders = await o.getOrders(root, say); say(''); } catch (e) { say('Nie udało się czytać katalogu: ' + (e.message || e)); return null; }
    paint(); return orders;
  }
  async function pickKom() {
    if (!(await loadOrders(true)) || orders.single) return;
    komisDialog({ title: 'Komisy do przeszukania – ' + root.name, orders, sel: komSel(), goLabel: '✔ Zapisz wybór', onGo: (sel) => { lsSet(komKey(), sel ? [...sel] : null); paint(); } });
  }
  async function run() {
    if (!isBazyDir(bazy)) { say(BAZY_ONLY); return; }
    const canWrite = await askWrite(bazy);   // zgoda na zapis w katalogu baz – zaraz po kliknięciu (gest użytkownika)
    if (!canWrite) { say(`Bez zgody na zapis w katalogu ${bazy.name} nie da się odświeżyć bazy.`); return; }
    if (!(await loadOrders(true))) return;
    const my = ++gen, live = () => my === gen, errs = [];
    running = true; paint();
    try {
      const sel = orders.single ? null : komSel(), list = sel ? orders.filter((x) => sel.has(x.name)) : orders;
      const r = await o.scan(root, list, { live, say, errs });
      if (!live()) return;
      let prev = o.getBase();
      if (!prev) { try { prev = await readBase(bazy, type); } catch { prev = null; } }
      const base = makeBase(type, root.name, r.items, r.miss, prev, new Set(list.map((x) => x.name)));
      let saved;
      try { await writeBase(bazy, base); saved = `✔ Zapisano „${file}” w katalogu ${bazy.name} – wpisów ${base.items.length}, zleceń ${base.orders}.`; }
      catch (e) { saved = `⚠ Nie zapisano „${file}” (${e.message || e.name}) – wynik widać tylko do zamknięcia wyszukiwarki.`; }
      o.onDone(base); running = false; paint();
      say(`${r.summary}\n${saved}` + (errs.length ? `\nBłędy (${errs.length}): ${errs.slice(0, 8).join(' · ')}${errs.length > 8 ? ' …' : ''}` : ''));
    } catch (e) { if (live()) say('Nie udało się przeszukać: ' + (e.message || e)); }
    finally { if (live()) { running = false; paint(); } }
  }
  const m = modal(o.title, h('div', { style: { minWidth: '560px' } },
    sec('Plik bazy'),
    fs ? h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', flexWrap: 'wrap' } }, h('span', {}, 'Katalog baz:'), bazyLbl, bazyBtn, bazyWarn) : h('div', { class: 'muted' }, 'Ta przeglądarka nie czyta folderów – otwórz plik bazy zapisany w programie PC.'),
    baseLbl,
    h('div', { class: 'row', style: { gap: '6px', margin: '6px 0' } },
      h('button', { class: 'btn small', title: `Otwórz plik bazy (${file}) z dysku`, onclick: () => { m.close(); o.openFile(); } }, '📂 Otwórz plik bazy…'),
      o.canExport ? h('button', { class: 'btn small', title: `Zapisz bieżącą bazę jako plik ${file}`, onclick: () => { const b = o.getBase(); if (!b) toast('Brak bazy.', true); else saveBaseAs(b).then((ok) => ok && toast('Zapisano ' + file), (e) => toast('Nie zapisano: ' + e.message, true)); } }, '💾 Pobierz bazę') : null),
    canRun ? h('div', {},
      sec('🔄 Odśwież bazę'),
      h('div', { class: 'row', style: { gap: '8px', alignItems: 'center' } }, h('span', {}, 'Katalog zleceń (tylko odczyt):'), rootLbl, rootBtn),
      h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', margin: '6px 0' } }, komLbl, komBtn),
      h('div', { class: 'muted', style: { fontSize: '12px' } }, `Przeszukanie czyta dokumenty z folderów zaznaczonych komisów (nowe i zmienione pliki) i zapisuje wynik w pliku „${file}” w katalogu baz (${BAZY_PATH}). Wpisy pozostałych komisów zostają w bazie bez zmian. Wyszukiwarka pokazuje tylko zawartość pliku bazy.`),
      prog) : null,
    h('div', { class: 'actions' }, stopBtn, closeBtn, canRun ? goBtn : null)), { wide: true, onClose: () => { gen++; } });
  paint();
  if (canRun) (async () => { try { root = await savedDir(o.ordersKey); } catch { root = null; } paint(); if (root) loadOrders(false); })();
  return m;
}
