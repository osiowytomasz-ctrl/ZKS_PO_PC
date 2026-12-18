// Plan → widok „Karta pracy”: ta sama karta pracy co w Mistrz → Raporty → Karty pracy (wygląd i zawartość 1:1: dni, widok arkusz / operacje pod sobą,
// kolory stanowisk, zakładki dni), tylko do odczytu, dla wszystkich zalogowanych. Rysuje ją views/raporty.js w trybie ctx.cardView.
import { h } from '../ui.js';
import { mountRaporty } from './raporty.js';

/** Widok karty pracy; zwraca { el, show(), stop() }. Raporty montowane przy pierwszym pokazaniu. */
export function workCardView(ctx) {
  const el = h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } });
  let unmount = null;
  return {
    el,
    show: () => { if (!unmount) unmount = mountRaporty(el, { ...ctx, cardView: true }) || (() => {}); },
    stop: () => { if (unmount) { unmount(); unmount = null; } },
  };
}
