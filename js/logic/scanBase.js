// Plik bazy wyszukiwarek KT / KTK (JSON w wybranym katalogu zleceń, np. „Baza_KT.json”): to, co znalazło przeszukanie –
// wpisy (karty) i zlecenia bez kart. Otwarcie wyszukiwarki czyta plik zamiast przeszukiwać katalogi; „🔄 Odśwież bazę” przeszukuje
// zaznaczone komisy i podmienia w bazie tylko ich wpisy (pozostałe zostają). Bez zależności od przeglądarki – testy w test/scan-base.test.js.

export const BASE_VER = 1;
export const BASE_OLD = 7 * 864e5;   // baza starsza niż 7 dni – podpowiedź odświeżenia

/** Pliki bazy w katalogu zleceń. */
export const BASE_FILE = { 'zks-kt-base': 'Baza_KT.json', 'zks-ktk-base': 'Baza_KTK.json' };

/**
 * Nowa baza [type] dla katalogu [root]: [items] – wpisy (z polem dir = katalog zlecenia), [miss] – zlecenia bez kart.
 * [prev] – dotychczasowa baza tego katalogu: wpisy zleceń spoza [dirs] (przeszukanych teraz) zostają; [dirs] = null – pełna wymiana.
 */
export function makeBase(type, root, items, miss, prev = null, dirs = null, now = Date.now()) {
  const same = prev && prev.type === type && prev.root === root && dirs;
  const keep = (a) => (same && Array.isArray(a) ? a.filter((x) => !dirs.has(x.dir)) : []);
  const all = [...keep(prev && prev.items), ...items], miss2 = [...keep(prev && prev.miss), ...miss];
  return { type, version: BASE_VER, created: now, root, orders: new Set([...all, ...miss2].map((x) => x.dir)).size, items: all, miss: miss2 };
}

/** Sprawdzenie wczytanego pliku: baza [type] albo wyjątek z opisem. */
export function checkBase(j, type) {
  if (!j || typeof j !== 'object' || !Array.isArray(j.items)) throw new Error('to nie jest plik bazy wyszukiwarki');
  if (j.type !== type) throw new Error(`to plik innej bazy (${j.type || 'nieznany'}), oczekiwano ${BASE_FILE[type] || type}`);
  if (Number(j.version) > BASE_VER) throw new Error('plik bazy z nowszej wersji programu – zaktualizuj program');
  return { ...j, miss: Array.isArray(j.miss) ? j.miss : [], created: Number(j.created) || 0 };
}

/** Opis bazy do paska stanu. */
export function baseInfo(b, now = Date.now()) {
  const d = b.created ? new Date(b.created).toLocaleString('pl-PL') : '?';
  return `Baza „${BASE_FILE[b.type] || 'JSON'}” z ${d}` + (b.created && now - b.created > BASE_OLD ? ' – ⚠ starsza niż 7 dni, kliknij „🔄 Odśwież bazę”' : '');
}
