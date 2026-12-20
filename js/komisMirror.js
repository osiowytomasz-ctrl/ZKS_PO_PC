// Komisy wewnętrzne pracowników (K_Wew z Kompetencji) dla Raportów i Harmonogramu: kp_komis/main = { people: { id: { komis, name } }, at }.
// Pełne Kompetencje (kp/main – badania, uprawnienia, umiejętności) czyta tylko MASTER / GOD w Kompetencjach; komis obciążający w karcie pracy i zestawieniu
// potrzebuje każdy z dostępem do Raportów, więc kopia samych komisów jest w osobnym dokumencie. Aktualizuje ją osoba z prawem do kp/main – przy odczycie
// Kompetencji (Raporty, Kompetencje); bez zmian nic nie jest zapisywane.
import { firebase } from './fb.js';

/** Kopia komisów z [people] kp/main: tylko osoby z komisem (id → { komis, name }). */
export function komisMirrorOf(people) {
  const out = {};
  for (const [id, p] of Object.entries(people || {})) { const k = String((p && p.komis) || '').trim(); if (k) out[id] = { komis: k, name: String((p && p.name) || '').trim() }; }
  return out;
}

let last = '';
/** Zapis kopii, gdy różni się od ostatnio zapisanej / zapisanej w bazie (błąd – po cichu: brak prawa zapisu to nie błąd odczytu). */
export async function syncKomisMirror(people) {
  try {
    const m = komisMirrorOf(people), js = JSON.stringify(m);
    if (js === last) return false;
    const { sdk, db } = await firebase();
    const ref = sdk.doc(db, 'kp_komis', 'main');
    const cur = await sdk.getDoc(ref);
    if (cur.exists() && JSON.stringify(komisMirrorOf(cur.data().people)) === js) { last = js; return false; }
    await sdk.setDoc(ref, { people: m, at: Date.now() });
    last = js; return true;
  } catch (e) { console.warn('kp_komis', e); return false; }
}

/** Kopia komisów z bazy ({ id: { komis, name } }) – dla osób bez dostępu do pełnych Kompetencji. */
export async function loadKomisMirror() {
  const { sdk, db } = await firebase();
  const s = await sdk.getDoc(sdk.doc(db, 'kp_komis', 'main'));
  return (s.exists() && s.data().people) || {};
}
