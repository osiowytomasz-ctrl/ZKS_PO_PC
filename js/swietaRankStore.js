// Ranking polowania na Mikołaje i renifery w bazie: trafienia z biblioteki świątecznej (zdarzenie „swieta:traf”) zbierane w buforze
// i dopisywane transakcją do własnego dokumentu swieta_rank/{uid} PO KOŃCU PARTII (koniec trybu walki; także przy zamknięciu / ukryciu okna).
// Jedna partia = 1 odczyt + 1 zapis (transakcja) + po 1 odczycie u każdego, kto ma otwarty ranking na Tablicy. Ranking (cała kolekcja – jeden dokument na osobę) czyta Tablica na żywo.
import { firebase, fbUid } from './fb.js';
import { HIT_KINDS, RANK_COLL, addHits, seasonKey } from './logic/swietaRank.js';

const FLUSH_MS = 1000;
const empty = () => Object.fromEntries(HIT_KINDS.map((k) => [k, 0]));
let buf = empty(), timer = null, busy = false, started = false, nameOf = () => '';

async function flush() {
  timer = null;
  if (busy) { schedule(); return; }
  const take = buf; buf = empty();
  if (!HIT_KINDS.some((k) => take[k])) return;
  busy = true;
  try {
    const { sdk, db } = await firebase();
    const uid = fbUid(); if (!uid) throw new Error('brak logowania');
    const ref = sdk.doc(db, RANK_COLL, uid);
    await sdk.runTransaction(db, async (tx) => { const prev = await tx.get(ref); tx.set(ref, addHits(prev.exists() ? prev.data() : null, take, nameOf(), seasonKey())); });
  } catch (e) {
    // bez sieci / reguł – trafienia wracają do bufora (następna próba za chwilę); brak uprawnień – porzucamy
    if (!(e && e.code === 'permission-denied')) { HIT_KINDS.forEach((k) => { buf[k] += take[k]; }); schedule(30000); }
    else console.warn('Ranking świąteczny: opublikuj reguły Firestore (swieta_rank).');
  }
  busy = false;
}
function schedule(ms = FLUSH_MS) { if (!timer) timer = setTimeout(flush, ms); }

/** Nasłuch trafień biblioteki świątecznej – raz po zalogowaniu; [name]() – nazwisko do rankingu. */
export function startSwietaRank(name) {
  nameOf = name;
  if (started) return; started = true;
  document.addEventListener('swieta:traf', (e) => { const k = e.detail && e.detail.kind; if (!HIT_KINDS.includes(k)) return; buf[k]++; });
  // koniec partii (wyjście z trybu walki) – zapis wyniku; zamknięcie / ukrycie okna w trakcie – też
  document.addEventListener('swieta:polowanie', (e) => { if (!(e.detail && e.detail.on)) schedule(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  window.addEventListener('beforeunload', () => { flush(); });
}
/** Reset statystyk (tylko GOD – reguły: delete isGod): usuwa wszystkie dokumenty rankingu (wszyscy gracze, wszystkie sezony). Zwraca liczbę usuniętych. */
export async function resetSwietaRank() {
  const { sdk, db } = await firebase();
  const snap = await sdk.getDocs(sdk.collection(db, RANK_COLL));
  const refs = []; snap.forEach((d) => refs.push(d.ref));
  for (let i = 0; i < refs.length; i += 400) { const b = sdk.writeBatch(db); refs.slice(i, i + 400).forEach((r) => b.delete(r)); await b.commit(); }
  buf = empty();   // własne niezapisane trafienia też przepadają
  return refs.length;
}
/** Ranking na żywo: [cb](dokumenty). Zwraca funkcję zatrzymującą. */
export async function watchSwietaRank(cb, onError = () => {}) {
  const { sdk, db } = await firebase();
  return sdk.onSnapshot(sdk.collection(db, RANK_COLL), (snap) => { const docs = []; snap.forEach((d) => docs.push(d.data())); cb(docs); }, onError);
}
