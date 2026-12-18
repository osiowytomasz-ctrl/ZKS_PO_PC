// Linki użytkowników w Firestore: user_links/{id} = { g, n, u, d, pub, uid, by, at, up } (logic/links.js).
// Odczyt zgodny z regułami: GOD – cała kolekcja; pozostali – dwa zapytania (publiczne + własne), łączone po id.
import { firebase, fbUid } from './fb.js';
import * as L from './logic/links.js';

/** Nasłuch linków: cb(lista z polem id). Zwraca funkcję zatrzymania. */
export async function watchLinks(god, cb, onError) {
  const { sdk, db } = await firebase();
  const uid = fbUid();
  const col = sdk.collection(db, 'user_links');
  const parts = new Map();   // źródło → Map(id → link)
  const emit = () => { const all = new Map(); for (const m of parts.values()) for (const [id, x] of m) all.set(id, x); cb([...all.values()]); };
  const listen = (key, q) => sdk.onSnapshot(q, (snap) => {
    const m = new Map(); snap.forEach((d) => m.set(d.id, { ...d.data(), id: d.id })); parts.set(key, m); emit();
  }, onError);
  const uns = god ? [listen('all', col)]
    : [listen('pub', sdk.query(col, sdk.where('pub', '==', true))), ...(uid ? [listen('mine', sdk.query(col, sdk.where('uid', '==', uid)))] : [])];
  return () => uns.forEach((u) => u());
}

/** Nowy link albo zmiana ([old] – istniejący dokument: twórca i data utworzenia zostają). */
export async function saveLink(x, by, old = null) {
  const { sdk, db } = await firebase();
  const uid = fbUid();
  if (!uid) throw new Error('Brak logowania do Firebase.');
  const ref = old ? sdk.doc(db, 'user_links', old.id) : sdk.doc(sdk.collection(db, 'user_links'));
  const d = L.toDoc({ ...x, at: old ? old.at : 0 }, old ? old.uid : uid, old ? old.by : by);
  await sdk.setDoc(ref, d);
  return ref.id;
}

export async function deleteLink(id) {
  const { sdk, db } = await firebase();
  await sdk.deleteDoc(sdk.doc(db, 'user_links', id));
}

export const myLinkUid = () => fbUid();
