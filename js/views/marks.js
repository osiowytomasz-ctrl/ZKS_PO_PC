// Znaczki ostrzeżeń w rejestrach Mistrza i na Tablicy: żółty trójkąt z czarną krawędzią i czarnym „!” (brak operacji startowej,
// braki operacji dokumentu) oraz fioletowy pasek na całą wysokość wiersza z czarną krawędzią (pominięta operacja).
import { h } from '../ui.js';

/** Trójkąt ostrzegawczy (SVG) – [px] wysokość, [title] podpowiedź. */
export function warnIcon(px = 14, title = '') {
  const el = h('span', { title, style: { display: 'inline-block', width: px + 'px', height: px + 'px', verticalAlign: '-2px', marginRight: '3px', flex: '0 0 auto', lineHeight: 0 } });
  el.innerHTML = `<svg viewBox="0 0 100 90" width="${px}" height="${px}" aria-label="ostrzeżenie"><path d="M50 4 L96 86 L4 86 Z" fill="#ffd200" stroke="#000" stroke-width="8" stroke-linejoin="round"/>`
    + '<rect x="45" y="30" width="10" height="32" rx="4" fill="#000"/><circle cx="50" cy="73" r="6" fill="#000"/></svg>';
  return el;
}

/** Fioletowy pasek (pominięta operacja): w wierszu flex – na całą wysokość (alignSelf: stretch); w komórce tabeli – absolutnie przy lewej krawędzi. */
export function skipBar(title = '', inCell = false) {
  const base = { background: '#8e44ad', border: '1px solid #000', boxSizing: 'border-box', width: '9px' };
  return h('span', { title, style: inCell ? { ...base, position: 'absolute', left: '1px', top: 0, bottom: 0 } : { ...base, alignSelf: 'stretch', flex: '0 0 auto', margin: '-1px 4px -1px 0', display: 'inline-block' } });
}

/** Zegarek z „!” (start operacji 10 późniejszy niż start kolejnej operacji) – [px] wysokość, [title] podpowiedź. */
export function clockWarnIcon(px = 14, title = '') {
  const el = h('span', { title, style: { display: 'inline-block', width: px + 'px', height: px + 'px', verticalAlign: '-2px', marginRight: '3px', flex: '0 0 auto', lineHeight: 0 } });
  el.innerHTML = `<svg viewBox="0 0 100 100" width="${px}" height="${px}" aria-label="zły czas startu"><circle cx="50" cy="50" r="43" fill="#fff" stroke="#c62828" stroke-width="10"/>`
    + '<path d="M50 24 V50 L68 62" fill="none" stroke="#000" stroke-width="8" stroke-linecap="round"/>'
    + '<circle cx="80" cy="22" r="19" fill="#c62828"/><rect x="76.5" y="10" width="7" height="15" rx="3" fill="#fff"/><circle cx="80" cy="31" r="3.6" fill="#fff"/></svg>';
  return el;
}
