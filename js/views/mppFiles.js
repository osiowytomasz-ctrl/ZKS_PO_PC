// Okna Przeglądarki MPP: zapis wczytanych plików w wybranej lokalizacji (wspólny katalog bazy harmonogramów na dysku sieciowym albo pojedynczy plik JSON/CSV w dowolnym miejscu),
// wczytanie zapisanych harmonogramów z katalogu oraz edycja reguł kolorowania wg słów kluczowych. Nie używają Firebase ani arkusza – tylko pliki (main/mppStore.cjs).
import { h, clear, modal, toast, confirmBox } from '../ui.js';
import { projectFileName, parseProjectFileName, safeName } from '../logic/mppPortfolio.js';
import { DEFAULT_RULES, cleanRules } from '../logic/mppRules.js';

const api = () => (typeof window !== 'undefined' && window.zks && window.zks.mppDir ? window.zks : null);
const fmtMb = (n) => (n / 1e6 >= 0.1 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const stampPl = (s) => (/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/.test(s) ? s.replace(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/, '$3.$2.$1 $4:$5') : s);
export async function sha8(buf) { try { const d = await crypto.subtle.digest('SHA-256', buf); return [...new Uint8Array(d)].slice(0, 4).map((b) => b.toString(16).padStart(2, '0')).join(''); } catch { let x = 5381; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += Math.max(1, u.length >> 16)) x = ((x * 33) ^ u[i]) >>> 0; return x.toString(16).padStart(8, '0'); } }
function toBase64(buf) { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
const csvCell = (v) => { const s = String(v ?? ''); return /[;\n"]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

/**
 * Zapis wczytanych plików. files: [{ name, size, buf, store, komis, hash, saved, fromDb }] (zapisane i pochodzące z bazy są pomijane), rows: widoczne wiersze (do CSV), user: nazwa użytkownika.
 * onSaved(): po zapisie. Lokalizacja: katalog bazy (zapamiętany w profilu programu; zmiana przyciskiem) albo „Zapisz jako…”.
 */
export function saveDialog({ files, rows, user = '', onSaved = () => {} }) {
  const z = api(), box = h('div', {}), dirInfo = h('div', { style: { margin: '4px 0', fontSize: '13px' } }), out = h('div', { style: { maxHeight: '28vh', overflow: 'auto', fontSize: '12px', margin: '6px 0' } });
  const list = files.filter((f) => f.store && !f.saved && !f.fromDb);
  const komis = list.map((f) => h('input', { value: f.komis || '', style: { width: '120px', padding: '2px 4px' }, title: 'Numer komisu zapisany przy projekcie (nazwa pliku w bazie zaczyna się od niego)' }));
  const copyChk = h('input', { type: 'checkbox', checked: true });
  async function showDir() {
    if (!z) { dirInfo.textContent = 'Zapis do katalogu bazy jest dostępny tylko w programie PC (Electron). Możesz zapisać plik JSON poniżej.'; return null; }
    const d = await z.mppDir(); clear(dirInfo);
    dirInfo.append(h('b', {}, 'Lokalizacja bazy: '), d.configured ? (d.available ? d.dir : h('span', { style: { color: '#c00000' } }, d.dir + ' (niedostępna – sprawdź dysk sieciowy)')) : h('span', { style: { color: '#c00000' } }, 'nie wybrano'),
      h('button', { class: 'btn small', style: { marginLeft: '8px' }, onclick: async () => { const r = await z.mppPick(); if (r && r.ok) { if (r.warning) toast(r.warning, true); showDir(); } } }, '📁 Wybierz lokalizację…'));
    return d;
  }
  showDir();
  const saveBtn = h('button', { class: 'btn primary', onclick: async () => {
    if (!z) return toast('Zapis do katalogu działa w programie PC.', true);
    const st = await z.mppStatus(); if (!st.ok) return toast(st.error || 'Wybierz lokalizację bazy.', true);
    if (!list.length) return toast('Brak nowych plików do zapisania (pliki wczytane z bazy są już zapisane).');
    saveBtn.disabled = true; clear(out); const lines = [];
    try {
      const ex = await z.mppList('projekty'), have = new Set((ex.files || []).map((f) => { const p = parseProjectFileName(f.name); return p && p.hash; }));
      let i = 0;
      for (const f of list) {
        const k = komis[i++].value.trim() || f.komis || safeName(f.name.replace(/\.[^.]+$/, '')), hash = f.hash || (f.store && f.store.hash) || (f.buf ? await sha8(f.buf) : '00000000');
        if (have.has(hash)) { lines.push(`⏭ ${f.name}: ten sam plik jest już w bazie (pominięto).`); f.saved = true; continue; }
        const now = Date.now(), store = { ...f.store, komis: k, hash, importedBy: user + (st.user ? ` (${st.user}@${st.host || ''})` : ''), importedAt: now, host: st.host || '' };
        const jn = projectFileName(k, now, hash), r = await z.mppWrite('projekty', jn, { text: JSON.stringify(store) });
        if (!r.ok) { lines.push(`✖ ${f.name}: ${r.error}`); continue; }
        let extra = '';
        if (copyChk.checked && f.buf) { const ext = (/\.(mpp|mpt|xml)$/i.exec(f.name) || ['.mpp'])[0].toLowerCase(), rr = await z.mppWrite('oryginaly', jn.replace(/\.json$/, ext), { base64: toBase64(f.buf) }); extra = rr.ok ? ' + kopia oryginału' : ` (kopia oryginału: ${rr.error})`; }
        lines.push(`✔ ${f.name} → ${jn} (${store.tasks.length} zadań, ${fmtMb(r.size)})${extra}`); have.add(hash); f.saved = true; f.komis = k;
      }
      toast('Zapis zakończony.'); onSaved();
    } catch (e) { lines.push('✖ ' + (e.message || e)); }
    out.append(...lines.map((l) => h('div', {}, l))); saveBtn.disabled = false;
  } }, '💾 Zapisz w bazie');
  const fileSave = async (name, text) => { if (window.zks && window.zks.saveText) { const r = await window.zks.saveText(name, text); if (r && r.ok === false && r.canceled) return; toast('Zapisano plik.'); } else toast('Zapis pliku działa w programie PC.', true); };
  box.append(h('p', { class: 'muted', style: { margin: '2px 0 6px' } }, 'Dane z wczytanych plików (zadania, terminy, zależności, zasoby) trafiają jako pliki do wskazanego katalogu – np. wspólnego dysku sieciowego. Nic nie jest wysyłane do bazy Firebase ani arkusza. Każdy zapis to nowy plik, więc kilka osób może zapisywać naraz.'), dirInfo,
    list.length ? h('table', { class: 't', style: { width: '100%' } }, h('thead', {}, h('tr', {}, ...['Plik', 'Komis', 'Rozmiar'].map((x) => h('th', {}, x)))), h('tbody', {}, ...list.map((f, i) => h('tr', {}, h('td', { class: 'left' }, f.name), h('td', {}, komis[i]), h('td', {}, fmtMb(f.size)))))) : h('div', { class: 'muted' }, 'Brak nowych plików do zapisania w bazie (wczytane z bazy są już zapisane).'),
    h('label', { style: { display: 'block', margin: '6px 0' } }, copyChk, ' zapisz też kopie oryginalnych plików (folder oryginaly/)'), out,
    h('div', { class: 'actions', style: { flexWrap: 'wrap' } },
      h('button', { class: 'btn', title: 'Pojedynczy plik JSON z wszystkimi wczytanymi harmonogramami – w dowolnym miejscu (okno „Zapisz jako”)', onclick: () => fileSave(`harmonogramy-mpp-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ v: 1, projects: files.filter((f) => f.store).map((f) => f.store) })) }, '⬇ Zapisz jako plik JSON…'),
      h('button', { class: 'btn', title: 'Widoczne wiersze (lp., Z1–Z4, plik, nazwa, terminy) jako CSV do Excela', onclick: () => fileSave('harmonogram-mpp.csv', '﻿' + [['lp.', 'Z1', 'Z2', 'Z3', 'Z4', 'Plik', 'Nazwa', 'Start', 'Koniec', 'Czas [h]', '% wyk.', 'Zasoby', 'Następniki', 'Krytyczne'], ...rows.map((r) => [r.lp, ...r.predCells, r.file, r.name, r.start ? new Date(r.start).toISOString().slice(0, 16).replace('T', ' ') : '', r.end ? new Date(r.end).toISOString().slice(0, 16).replace('T', ' ') : '', r.hours ?? '', r.pct, r.resourceText, r.succText, r.critical ? 'tak' : ''])].map((a) => a.map(csvCell).join(';')).join('\r\n')) }, '⬇ Eksport CSV (widoczne wiersze)…'),
      saveBtn, h('button', { class: 'btn', onclick: () => dlg.close() }, 'Zamknij')));
  const dlg = modal('Zapis danych z plików MPP', box, { wide: true });
  return dlg;
}

/** Wczytanie zapisanych harmonogramów z katalogu bazy. onLoad(stores[]) – lista obiektów JSON (storeFromResult). */
export async function loadDbDialog({ onLoad }) {
  const z = api(); if (!z) return toast('Baza harmonogramów działa w programie PC.', true);
  const st = await z.mppStatus(); if (!st.ok) { toast(st.error || 'Wybierz lokalizację bazy (Zapisz → Wybierz lokalizację).', true); return; }
  const ls = await z.mppList('projekty'); if (!ls.ok) return toast(ls.error, true);
  const items = ls.files.map((f) => ({ ...f, p: parseProjectFileName(f.name) })).filter((x) => x.p), latest = new Map();
  for (const x of items) { const cur = latest.get(x.p.komisSafe); if (!cur || cur.p.stamp < x.p.stamp) latest.set(x.p.komisSafe, x); }
  let all = false; const sel = new Set(), tbody = h('tbody', {}), counter = h('span', { class: 'muted' });
  const draw = () => {
    clear(tbody); const show = (all ? items : [...latest.values()]).sort((a, b) => a.p.komisSafe.localeCompare(b.p.komisSafe, 'pl', { numeric: true }) || b.p.stamp.localeCompare(a.p.stamp));
    for (const x of show) { const cb = h('input', { type: 'checkbox', checked: sel.has(x.name), onchange: () => { cb.checked ? sel.add(x.name) : sel.delete(x.name); counter.textContent = `Zaznaczono: ${sel.size}`; } }); tbody.append(h('tr', {}, h('td', {}, cb), h('td', { class: 'left' }, x.p.komisSafe.replace('_', '/')), h('td', {}, stampPl(x.p.stamp)), h('td', {}, fmtMb(x.size)), h('td', { class: 'left' }, latest.get(x.p.komisSafe) === x ? 'najnowsza' : 'starsza wersja'))); }
    if (!show.length) tbody.append(h('tr', {}, h('td', { colspan: 5, class: 'muted' }, 'Katalog nie zawiera jeszcze zapisanych harmonogramów.')));
  };
  draw();
  const dlg = modal('Wczytaj harmonogramy z bazy (katalog)', h('div', {}, h('p', { class: 'muted', style: { margin: '2px 0 6px' } }, `Katalog: ${st.dir} · projektów: ${st.counts.projekty}`),
    h('label', { style: { display: 'block', margin: '4px 0' } }, h('input', { type: 'checkbox', onchange: (e) => { all = e.target.checked; draw(); } }), ' pokaż wszystkie wersje (historia importów)'),
    h('div', { style: { maxHeight: '45vh', overflow: 'auto' } }, h('table', { class: 't', style: { width: '100%' } }, h('thead', {}, h('tr', {}, ...['', 'Komis', 'Zapisano', 'Rozmiar', 'Wersja'].map((x) => h('th', {}, x)))), tbody)), counter,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => { for (const x of latest.values()) sel.add(x.name); draw(); counter.textContent = `Zaznaczono: ${sel.size}`; } }, 'Zaznacz najnowsze wszystkich'), h('button', { class: 'btn', onclick: () => dlg.close() }, 'Anuluj'),
      h('button', { class: 'btn primary', onclick: async () => {
        if (!sel.size) return toast('Zaznacz harmonogramy do wczytania.', true);
        const stores = [], errs = [];
        for (const n of sel) { const r = await z.mppRead('projekty', n); if (!r.ok) { errs.push(`${n}: ${r.error}`); continue; } try { const s = JSON.parse(r.text); s._file = n; stores.push(s); } catch { errs.push(`${n}: uszkodzony plik`); } }
        dlg.close(); if (errs.length) toast('Nie wczytano: ' + errs.join('; '), true); if (stores.length) onLoad(stores);
      } }, 'Wczytaj zaznaczone'))), { wide: true });
}

/** Edycja reguł kolorowania wg słów kluczowych. onSave(rules). */
export function rulesDialog({ rules, counts = new Map(), onSave }) {
  let list = cleanRules(rules).map((r) => ({ ...r })); const tbody = h('tbody', {});
  const draw = () => {
    clear(tbody);
    list.forEach((r, i) => {
      const color = h('input', { type: 'color', value: r.color, style: { width: '44px', height: '26px', padding: 0 }, oninput: () => { r.color = color.value; } });
      const scope = h('select', { onchange: () => { r.scope = scope.value; } }, ...[['name', 'w nazwie'], ['res', 'w zasobie'], ['both', 'w nazwie lub zasobie']].map(([v, l]) => h('option', { value: v, selected: v === r.scope }, l)));
      tbody.append(h('tr', {}, h('td', {}, h('input', { type: 'checkbox', checked: r.on, onchange: (e) => { r.on = e.target.checked; } })), h('td', {}, h('input', { value: r.label, style: { width: '150px' }, placeholder: 'nazwa grupy', oninput: (e) => { r.label = e.target.value; } })),
        h('td', {}, h('input', { value: r.kw, style: { width: '340px' }, placeholder: 'słowa kluczowe po przecinku, np. obróbk, machining', oninput: (e) => { r.kw = e.target.value; } })), h('td', {}, scope), h('td', {}, color), h('td', { class: 'muted' }, counts.has(i) ? String(counts.get(i)) : ''),
        h('td', {}, h('button', { class: 'btn small', title: 'Wyżej (ważniejsza)', onclick: () => { if (i > 0) { [list[i - 1], list[i]] = [list[i], list[i - 1]]; draw(); } } }, '▲'), h('button', { class: 'btn small', title: 'Niżej', onclick: () => { if (i < list.length - 1) { [list[i + 1], list[i]] = [list[i], list[i + 1]]; draw(); } } }, '▼'), h('button', { class: 'btn small', title: 'Usuń regułę', onclick: () => { list.splice(i, 1); draw(); } }, '✕'))));
    });
  };
  draw();
  const dlg = modal('Kolorowanie operacji wg słów kluczowych', h('div', {}, h('p', { class: 'muted', style: { margin: '2px 0 6px' } }, 'Zadanie dostaje kolor pierwszej pasującej reguły z listy (kolejność = ważność). Szukany jest fragment tekstu, bez rozróżniania wielkości liter i polskich znaków („obróbk” znajdzie „Obróbka zgrubna”, „weld” – „Welding”). Kolory pasków włącza lista „Kolor pasków” na pasku narzędzi.'),
    h('div', { style: { maxHeight: '48vh', overflow: 'auto' } }, h('table', { class: 't' }, h('thead', {}, h('tr', {}, ...['Wł.', 'Grupa', 'Słowa kluczowe', 'Szukaj', 'Kolor', 'Zadań', ''].map((x) => h('th', {}, x)))), tbody)),
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => { list.push({ label: '', kw: '', color: '#888888', scope: 'name', on: true }); draw(); } }, '＋ Dodaj regułę'),
      h('button', { class: 'btn', onclick: async () => { if (await confirmBox('Domyślne reguły', 'Zastąpić listę regułami domyślnymi (obróbka, montaż, spawanie, kontrola…)?', 'Przywróć')) { list = DEFAULT_RULES.map((r) => ({ ...r })); draw(); } } }, 'Przywróć domyślne'),
      h('button', { class: 'btn', onclick: () => dlg.close() }, 'Anuluj'), h('button', { class: 'btn primary', onclick: () => { onSave(cleanRules(list)); dlg.close(); } }, 'Zapisz'))), { wide: true });
}
