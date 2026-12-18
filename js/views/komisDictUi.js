// Słownik komisów przy komórkach (Raporty, Harmonogram): lista podpowiedzi (datalist) z numerami zleceń, opis klienta i zlecenia w podpowiedzi
// komórki, numer spoza słownika – pomarańczowe podkreślenie. Dane: komisDictStore.js (kier_inf z Kierownika).
import { h } from '../ui.js';
import { loadKomisDict, komisDict, komisList, komisDictLoaded, onKomisDict } from '../komisDictStore.js';
import { lookup, describe } from '../logic/komisDict.js';

export const KOMIS_LIST_ID = 'komis-dict';

/** Datalist z numerami ze słownika (jedna na dokument; uzupełniana po wczytaniu). */
export function ensureKomisDatalist() {
  let dl = document.getElementById(KOMIS_LIST_ID);
  if (!dl) { dl = h('datalist', { id: KOMIS_LIST_ID }); document.body.append(dl); }
  const fill = () => { if (dl.childElementCount === komisList().length && dl.childElementCount) return; dl.replaceChildren(...komisList().map((o) => h('option', { value: o.komis, label: describe(o) }))); };
  fill(); if (!komisDictLoaded()) loadKomisDict().then(fill);
  return dl;
}

/**
 * Pole numeru komisu: podpowiedzi ze słownika, podpowiedź z klientem i opisem, oznaczenie numeru spoza słownika.
 * [resolve](tekst) → pełny numer (np. końcówka stanowiska → numer); [baseTitle] – stała część podpowiedzi; [markUnknown] – oznaczać numer spoza słownika.
 */
export function attachKomis(inp, { resolve = (t) => t, baseTitle = '', markUnknown = true } = {}) {
  ensureKomisDatalist();
  inp.setAttribute('list', KOMIS_LIST_ID);
  const paint = () => {
    const v = String(inp.value || '').trim(), full = v ? resolve(v) : '', o = full ? lookup(komisDict(), full) : null;
    const unknown = markUnknown && !!v && komisDictLoaded() && komisDict().size > 0 && !o;
    inp.style.textDecoration = unknown ? 'underline wavy #ef6c00' : '';
    inp.title = [baseTitle, o ? 'Słownik zleceń: ' + describe(o) : unknown ? `${full} – brak w słowniku zleceń (Kierownik → Ustawienia → Słownik zleceń)` : ''].filter(Boolean).join('\n');
  };
  inp.addEventListener('input', paint); inp.addEventListener('change', paint);
  paint(); if (!komisDictLoaded()) loadKomisDict().then(paint);
  return inp;
}

/** Wpis słownika dla numeru (po wczytaniu; wcześniej null). */
export const komisEntry = (k) => lookup(komisDict(), k);
export { loadKomisDict, onKomisDict, describe };
