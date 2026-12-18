// Słownik komisów (zleceń) z Kierownika – kier_inf/main: { komis, status, client, desc, budget, budgetPP, masa }.
// Wyszukiwanie po numerze niezależnie od wielkości liter, spacji i zer wiodących w numerze („26/0101” = „26/101”). Czyste funkcje – testy: test/komis-dict.test.js.

/** Klucz wyszukiwania numeru komisu. */
export const dictKey = (k) => String(k ?? '').toUpperCase().replace(/\s+/g, '').replace(/(^|[/-])0+(?=\d)/g, '$1');

/** Indeks słownika: Map klucz → wpis. */
export function buildDict(list) {
  const m = new Map();
  for (const o of list || []) { const k = dictKey(o && o.komis); if (k && !m.has(k)) m.set(k, o); }
  return m;
}

/** Wpis słownika dla numeru komisu albo null. */
export const lookup = (dict, k) => (dict && k ? dict.get(dictKey(k)) || null : null);

/** Opis wpisu do podpowiedzi: „25/900 – ZKS · Podpory tokarki (Zakończone)”. */
export function describe(o) {
  if (!o) return '';
  const tail = [o.client, o.desc].filter(Boolean).join(' · ');
  return `${o.komis}${tail ? ' – ' + tail : ''}${o.status ? ` (${o.status})` : ''}`;
}
