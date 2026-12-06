// Kartoteka pracownika w Firestore: tr_kart/{klucz pracownika} = { name, items: { id: pozycja } } (logic/kartoteka.js).
// Czyta Narzędziownia (od CLERIK), zmienia narzędziowiec (MASTER / GOD) – reguły Firestore: tr_kart. Lista pracowników z Grafiku: gr_meta/main.
import { firebase } from './fb.js';

/** Wszystkie kartoteki na żywo: [cb](Map klucz → dokument); [onErr](błąd). Zwraca funkcję wypisania. */
export async function watchKartoteka(cb, onErr) {
  const { sdk, db } = await firebase();
  return sdk.onSnapshot(sdk.collection(db, 'tr_kart'), (snap) => { const m = new Map(); snap.forEach((d) => m.set(d.id, d.data())); cb(m); }, onErr);
}

/** Pracownicy z Grafiku (bez separatorów) – nazwiska i imiona. */
export async function grafikPeople() {
  try {
    const { sdk, db } = await firebase();
    const s = await sdk.getDoc(sdk.doc(db, 'gr_meta', 'main'));
    return ((s.exists() && s.data().people) || []).filter((p) => !p.sep).map((p) => String(p.name || '').trim()).filter(Boolean);
  } catch { return []; }
}

/** Zapis pozycji [id] (cała albo część pól) w kartotece pracownika [key] / [name]. */
export async function saveItem(key, name, id, fields) {
  const { sdk, db } = await firebase();
  await sdk.setDoc(sdk.doc(db, 'tr_kart', key), { name, items: { [id]: fields } }, { merge: true });
}

/** Usunięcie pozycji (pomyłka we wpisie) – bez śladu w historii. */
export async function deleteItem(key, id) {
  const { sdk, db } = await firebase();
  await sdk.setDoc(sdk.doc(db, 'tr_kart', key), { items: { [id]: sdk.deleteField() } }, { merge: true });
}
