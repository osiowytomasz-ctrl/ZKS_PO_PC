// Kafelki kolumn w oknie widoku („Kolumny: widok, filtr, sort”) – wspólne dla wszystkich tabel z „Moimi widokami” (Harmonogram, MPP, Zakupy,
// Narzędziownia, Kartoteka, tabele arkuszy i Kierownika, szczegółospisy).
//   kafelek podświetlony + 👁 – kolumna widoczna w widoku (klik lewy przełącza),
//   ▲ / ▼ – sortowanie (cyfra = kolejność, gdy sortowanych kolumn jest kilka), lejek – filtr,
//   klik prawy – okno filtrowania i sortowania tej kolumny (to samo co w nagłówku tabeli).
// Style w linii – kafelki działają także w oknach z shadow DOM (szczegółospisy).
import { h, clear } from '../ui.js';

const FUNNEL = '<svg viewBox="0 0 16 16" width="11" height="11" style="vertical-align:-1px"><path d="M1 2h14l-5.5 6.5V14l-3-1.5V8.5z" fill="currentColor"/></svg>';

/**
 * o: { columns() → [{ key, title }],
 *      visible(key) → true / false (null – kolumny nie da się ukryć, np. kolumna tylko do filtrowania),
 *      toggle(key) – klik lewy: pokaż / ukryj,
 *      filtered(key) → bool, sort(key) → { asc, n } | null (n – miejsce w kolejności sortowania, gdy sortowań jest kilka),
 *      onFilter(kolumna) – klik prawy: okno filtrowania i sortowania,
 *      hint – opcjonalny tekst pod kafelkami }
 * Zwraca { el, render() }.
 */
export function colTiles(o) {
  const box = h('div', { class: 'ct-box', style: { display: 'flex', flexWrap: 'wrap', gap: '4px', margin: '4px 0' } });
  function render() {
    clear(box);
    for (const c of o.columns()) {
      const vis = o.visible(c.key), filt = !!o.filtered(c.key), srt = o.sort(c.key);
      const on = vis === true;
      const b = h('button', {
        type: 'button', class: 'btn small ct-tile' + (on ? ' primary' : ''), 'data-key': c.key,
        title: `${c.title}\n` + (vis == null ? 'Kolumna tylko do filtrowania' : on ? 'Widoczna w widoku – klik lewy: ukryj' : 'Ukryta w widoku – klik lewy: pokaż')
          + (filt ? '\nFiltr ustawiony' : '') + (srt ? `\nSortowanie ${srt.asc ? 'rosnąco' : 'malejąco'}` : '') + '\nKlik prawy – filtr i sortowanie',
        style: { opacity: vis === false ? '.75' : '1', display: 'inline-flex', alignItems: 'center', gap: '3px' },
        onclick: () => { if (vis == null) { o.onFilter(c); return; } o.toggle(c.key); render(); },
        oncontextmenu: (e) => { e.preventDefault(); o.onFilter(c); },
      });
      if (on) b.append(h('span', { 'aria-label': 'widoczna' }, '👁'));
      b.append(h('span', {}, c.title));
      if (filt) { const f = h('span', { class: 'ct-funnel', title: 'filtr' }); f.innerHTML = FUNNEL; b.append(f); }
      if (srt) b.append(h('span', { class: 'ct-sort' }, (srt.asc ? '▲' : '▼') + (srt.n ? String(srt.n) : '')));
      box.append(b);
    }
    if (o.hint !== false) box.append(h('div', { class: 'muted', style: { flexBasis: '100%', fontSize: '11px', marginTop: '2px' } },
      o.hint || 'Klik lewy – pokaż / ukryj kolumnę (podświetlona z 👁 = widoczna) · klik prawy – filtr i sortowanie · ▲▼ sortowanie · lejek – filtr'));
  }
  render();
  return { el: box, render };
}

/** Pomocnik: { asc, n } dla kolumny [key] z listy sortowań [{ key, ascending }] (n tylko przy kilku sortowaniach). */
export function sortInfo(sorts, key) {
  const list = sorts || [], i = list.findIndex((s) => s.key === key);
  if (i < 0) return null;
  return { asc: list[i].ascending !== false, n: list.length > 1 ? i + 1 : 0 };
}
