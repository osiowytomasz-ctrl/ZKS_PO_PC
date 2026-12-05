// Kierownik – odczyt kart pracy z modułu Raporty (baza raportowania) jako wierszy historii: wspólne dla „Przenieś miesiące do archiwum” i listy płac bieżącego miesiąca.
import * as K from '../logic/kierownik.js';
import * as R from '../logic/raporty.js';
import { loadObst, loadDays, loadKomisMap } from '../raportyStore.js';

/** Dni [isos] (ISO) z Raportów → { rows (jak historia: date, shift, poz, name, kwew, op, komis, h, nh, lp), days (ile dni miało karty) }. */
export async function fetchReportRows(isos) {
  const cards = {};
  for (let i = 0; i < isos.length; i += 14) Object.assign(cards, await loadDays(isos.slice(i, i + 14)));
  const mondays = [...new Set(Object.keys(cards).map(R.weekStart))], obst = {};
  await Promise.all(mondays.map(async (m) => { obst[m] = await loadObst(m); }));
  const km = await loadKomisMap(), byName = new Map(Object.values(km).filter((p) => p && p.name).map((p) => [String(p.name).trim().toLowerCase(), p.komis || '']));
  const flat = R.flattenZt(cards, obst, (name) => byName.get(String(name).trim().toLowerCase()) || '');
  return { rows: K.fromZt(flat), days: Object.keys(cards).length };
}
/** Wszystkie dni miesiąca „RRRR-MM” do dnia [upTo] włącznie (domyślnie cały miesiąc). */
export function monthIsos(ym, upTo = '') { const out = []; for (let d = K.firstDayOf(ym), e = K.lastDayOf(ym); d <= e && (!upTo || d <= upTo); d = K.addDays(d, 1)) out.push(d); return out; }
