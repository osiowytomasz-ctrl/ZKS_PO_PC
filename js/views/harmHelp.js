// Instrukcja Harmonogramu: ikona „i” w niebieskim kółku (jak znak informacji – białe koło wewnętrzne, pochyłe szeryfowe „i”)
// na pasku narzędzi Harmonogramu i okno z instrukcją (spis treści, rozdziały, wydruk). Treść: logic/harmHelpText.js.
import { h, modal, toast } from '../ui.js';
import { HARM_HELP, HARM_HELP_TITLE } from '../logic/harmHelpText.js';

const BLUE = '#1484bb';
/** Ikona informacji (SVG) o boku [size] px. */
export function infoIconSvg(size = 22) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">
<circle cx="50" cy="50" r="49" fill="${BLUE}"/><circle cx="50" cy="50" r="42.5" fill="none" stroke="#fff" stroke-width="3.2"/>
<circle cx="53.5" cy="27" r="7.2" fill="#fff"/>
<path d="M38.5 41.5 L57.5 39.5 L52 72 Q51.3 76 55 74.5 L60.5 71.5 L61.5 74 Q53 80.5 45.5 80 Q40 79.5 41.2 73 L45.6 47.2 Q46 44.6 42.6 44.9 L38.2 45.3 Z" fill="#fff"/></svg>`;
}
const icon = (size) => { const s = h('span', { style: { display: 'inline-flex', lineHeight: 0 } }); s.innerHTML = infoIconSvg(size); return s; };

const CSS = `.hh{font-size:13.5px;line-height:1.5;color:#1d2733}
.hh h4{margin:16px 0 6px;font-size:15px;color:#0f5d85;border-bottom:2px solid #d6e8f3;padding-bottom:2px}
.hh table{border-collapse:collapse;margin:4px 0 8px;width:100%}
.hh th,.hh td{border:1px solid #cdd7e1;padding:3px 7px;text-align:left;vertical-align:top}
.hh th{background:#eef5fa}
.hh code{background:#f1f3f5;padding:0 4px;border:1px solid #e1e5ea}
.hh ul,.hh ol{margin:4px 0 8px;padding-left:22px}
.hh .toc{columns:2;column-gap:24px;margin:0 0 6px;padding:6px 10px;background:#f6fafd;border:1px solid #d6e8f3}
.hh .toc a{display:block;color:#0f5d85;text-decoration:none;padding:1px 0;cursor:pointer}
.hh .toc a:hover{text-decoration:underline}
.hh-i{display:inline-block;width:18px;height:18px;border-radius:50%;background:${BLUE};color:#fff;font:italic 700 13px/18px Georgia,serif;text-align:center}`;

/** Pełny dokument HTML instrukcji (wydruk / PDF). */
export function harmHelpHtml() {
  return `<!DOCTYPE html><html lang="pl"><head><meta charset="utf-8"><title>${HARM_HELP_TITLE}</title><style>body{font-family:Segoe UI,Arial,sans-serif;margin:18mm}${CSS}.hh h4{break-after:avoid}</style></head>
<body><div class="hh"><h2 style="color:#0f5d85;margin:0 0 8px">${HARM_HELP_TITLE}</h2>${HARM_HELP.map(([, t, body]) => `<h4>${t}</h4>${body}`).join('\n')}</div></body></html>`;
}

/** Okno z instrukcją Harmonogramu. */
export function openHarmHelp() {
  const body = h('div', { class: 'hh', style: { maxHeight: '72vh', overflow: 'auto', paddingRight: '6px' } });
  body.innerHTML = `<style>${CSS}</style>`;   // stała treść programu (logic/harmHelpText.js), bez danych z zewnątrz
  const toc = h('div', { class: 'toc' });
  const secs = HARM_HELP.map(([id, title, html], i) => {
    const sec = h('div', { 'data-sec': id });
    sec.innerHTML = `<h4>${i + 1}. ${title}</h4>${html}`;
    toc.append(h('a', { onclick: () => sec.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, `${i + 1}. ${title}`));
    return sec;
  });
  body.append(toc, ...secs);
  const head = h('div', { class: 'row', style: { alignItems: 'center', gap: '8px', marginBottom: '6px' } }, icon(30), h('b', { style: { fontSize: '17px', color: '#0f5d85' } }, HARM_HELP_TITLE));
  const m = modal('', h('div', {}, head, body), { wide: true });
  m.root.style.width = 'min(960px, 96vw)';
  m.root.append(h('div', { class: 'actions' },
    h('button', { class: 'btn', title: 'Wydruk albo zapis do PDF', onclick: () => (window.zks && window.zks.printHtml ? window.zks.printHtml(harmHelpHtml()) : toast('Drukowanie dostępne w aplikacji na komputerze.', true)) }, '🖨 Drukuj / PDF'),
    h('span', { class: 'grow' }),
    h('button', { class: 'btn primary', onclick: () => m.close() }, 'Zamknij')));
  return m;
}

/** Przycisk „i” w niebieskim kółku (pasek narzędzi Harmonogramu). */
export function harmHelpButton() {
  const b = h('button', { class: 'btn small', title: 'Instrukcja Harmonogramu', 'aria-label': 'Instrukcja Harmonogramu', onclick: openHarmHelp,
    style: { width: '30px', height: '30px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none', border: 'none', background: 'transparent' } });
  b.append(icon(26));
  return b;
}
