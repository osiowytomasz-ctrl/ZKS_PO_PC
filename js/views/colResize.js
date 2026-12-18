// Szerokości kolumn ustawiane przez użytkownika (przeciąganie prawej krawędzi nagłówka), zapamiętywane na tym urządzeniu (localStorage).
// Działa też w shadow DOM (bez importów i bez stylów zewnętrznych).

/** Zapamiętane szerokości: { klucz kolumny: px }. */
export function loadWidths(storeKey) {
  try { const o = JSON.parse(localStorage.getItem(storeKey) || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; }
}
function saveWidth(storeKey, key, px) {
  const o = loadWidths(storeKey); o[key] = Math.round(px);
  try { localStorage.setItem(storeKey, JSON.stringify(o)); } catch { /* bez zapisu – tylko na teraz */ }
}

/**
 * Ustala szerokości kolumn tabeli [table] (pierwszy wiersz nagłówka; [keys] – klucz każdej kolumny, null – bez zmiany szerokości przez użytkownika)
 * i dokłada uchwyty do przeciągania. Szerokości: zapamiętane albo obecne (zmierzone), [min] – najmniejsza. Tabela przechodzi na table-layout: fixed.
 */
export function resizableColumns(table, keys, storeKey, { min = 24, fallback = 90 } = {}) {
  const row = table && table.tHead && table.tHead.rows[0];
  if (!row) return;
  const ths = [...row.cells], saved = loadWidths(storeKey);
  const widths = ths.map((th, i) => { const k = keys[i]; const w = k != null && saved[k] ? saved[k] : th.getBoundingClientRect().width || fallback; return Math.max(min, Math.round(w)); });
  const total = () => widths.reduce((a, b) => a + b, 0);
  const apply = () => { ths.forEach((th, i) => { th.style.width = widths[i] + 'px'; th.style.minWidth = widths[i] + 'px'; th.style.maxWidth = widths[i] + 'px'; }); table.style.width = total() + 'px'; };
  table.style.tableLayout = 'fixed'; table.style.minWidth = '0';
  apply();
  ths.forEach((th, i) => {
    const k = keys[i]; if (k == null) return;
    if (getComputedStyle(th).position === 'static') th.style.position = 'relative';
    const grip = document.createElement('span');
    grip.title = 'Przeciągnij: szerokość kolumny (zapamiętywana na tym komputerze)';
    grip.style.cssText = 'position:absolute;top:0;right:-3px;width:7px;height:100%;cursor:col-resize;z-index:3';
    grip.addEventListener('mousedown', (e) => {
      e.preventDefault(); e.stopPropagation();
      const x0 = e.clientX, w0 = widths[i];
      const mv = (ev) => { widths[i] = Math.max(min, Math.round(w0 + ev.clientX - x0)); apply(); };
      const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); saveWidth(storeKey, k, widths[i]); };
      document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
    });
    grip.addEventListener('click', (e) => e.stopPropagation());   // bez sortowania / filtra po puszczeniu
    th.append(grip);
  });
}
