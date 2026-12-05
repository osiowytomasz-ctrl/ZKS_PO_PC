// Ikona brygadzisty (niebieski kask na białym polu) do wstawiania w tekście: wysokość = wysokość tekstu (1.15 em), obok nazwiska.
import { HELMET_URI } from '../logic/foreman.js';

export function helmetImg() {
  const i = document.createElement('img');
  i.src = HELMET_URI; i.alt = 'brygadzista'; i.title = 'Brygadzista'; i.className = 'helmet';
  i.style.cssText = 'height:1.15em;width:1.15em;vertical-align:-0.2em;margin-right:4px;background:#fff;flex:none;pointer-events:none';
  return i;
}
/** Dopisuje ikonę na początku elementu (np. komórki z nazwiskiem), jeśli [on]. Zwraca element. */
export function markForeman(el, on) { if (on && !el.querySelector('.helmet')) el.prepend(helmetImg()); return el; }
