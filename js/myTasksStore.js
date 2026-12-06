// Indywidualna lista zadań w Firestore: my_tasks/{uid wykonawcy} = { t: { id: zadanie }, g: { uid: true } } – t: zadania tej osoby (własne i zlecone jej przez innych),
// g: osoby, którym ta osoba zleciła zadania (żeby widzieć ich status w „Zlecone innym”). Czyta każdy zalogowany, zmienia każdy zalogowany (zlecanie, status),
// usuwa dokument tylko właściciel (reguły Firestore: my_tasks). Jedna subskrypcja na cały program – okno statusu i Tablica rysują z tej samej pamięci.
import { firebase, fbUid } from './fb.js';
import { toast } from './ui.js';
import * as T from './logic/myTasks.js';

const st = { started: null, uid: '', name: '', sdk: null, db: null, docs: new Map(), watching: new Map(), people: [], listeners: new Set(), ready: false, last: [], error: '' };

const emit = () => { for (const fn of [...st.listeners]) { try { fn(); } catch (e) { console.warn('myTasks listener', e); } } };

/** Wszystkie wczytane zadania (moje i zlecone przeze mnie innym) z polami id i owner. */
export function allTasks() {
  const out = [];
  for (const [owner, d] of st.docs) for (const [id, t] of Object.entries((d && d.t) || {})) if (t && t.x) out.push({ ...t, id, owner: t.owner || owner });
  return out;
}
export const myUid = () => st.uid;
export const myName = () => st.name;
export const people = () => st.people;
export const lastError = () => st.error;
export const isReady = () => st.ready;

/** Subskrypcja zmian (lista, osoby); zwraca funkcję wypisania. */
export function onTasks(fn) { st.listeners.add(fn); return () => st.listeners.delete(fn); }

function watchDoc(uid) {
  if (!uid || st.watching.has(uid)) return;
  const { sdk, db } = st;
  st.watching.set(uid, sdk.onSnapshot(sdk.doc(db, 'my_tasks', uid), (snap) => {
    st.docs.set(uid, snap.exists() ? snap.data() : null); st.error = '';
    if (uid === st.uid) for (const g of Object.keys((snap.exists() && snap.data().g) || {})) watchDoc(g);   // osoby, którym zleciłem zadania
    notify();
    emit();
  }, (e) => { st.error = e.code === 'permission-denied' ? 'Brak dostępu do listy zadań (opublikuj reguły Firestore – my_tasks).' : (e.message || String(e)); emit(); }));
}

/** Powiadomienia (po wczytaniu początkowym): nowe zadanie od innej osoby, zmiana statusu zadania, które zleciłem. */
function notify() {
  const next = allTasks();
  if (st.ready) for (const c of T.changes(st.last, next, st.uid)) {
    if (c.kind === 'new') toast(`📋 Nowe zadanie od ${c.task.fromName || '—'}: ${String(c.task.x).slice(0, 80)}`);
    else toast(`📋 ${c.task.ownerName || '—'}: „${String(c.task.x).slice(0, 50)}” → ${T.statusOf(c.task.s).label}`);
  }
  st.last = next;
}

/** Start (raz na program): moje zadania, zadania zlecone innym i lista osób (presence – do wyboru wykonawcy). */
export function startMyTasks(ctx) {
  if (st.started) return st.started;
  st.started = (async () => {
    const { sdk, db } = await firebase();
    st.sdk = sdk; st.db = db; st.uid = fbUid(); st.name = (ctx.user && (ctx.user.name || ctx.user.email)) || '';
    if (!st.uid) throw new Error('Brak logowania do Firebase.');
    watchDoc(st.uid);
    sdk.onSnapshot(sdk.collection(db, 'presence'), (snap) => {
      const list = []; snap.forEach((d) => list.push({ uid: d.id, name: (d.data() || {}).name || d.id }));
      st.people = list.sort((a, b) => a.name.localeCompare(b.name, 'pl')); emit();
    }, () => {});
    setTimeout(() => { st.ready = true; }, 4000);
  })().catch((e) => { st.started = null; st.error = e.message || String(e); emit(); throw e; });
  return st.started;
}

/** Nowe zadanie (dla siebie albo dla [owner]). Zwraca id. */
export async function addTask({ text, due, owner }) {
  const r = T.makeTask({ text, due, me: { uid: st.uid, name: st.name }, owner });
  if (r.error) throw new Error(r.error);
  const id = `${String(r.task.ts).padStart(13, '0')}_${st.uid.slice(0, 6)}_${Math.floor(Math.random() * 1e4)}`;
  const { sdk, db } = st;
  await sdk.setDoc(sdk.doc(db, 'my_tasks', r.task.owner), { t: { [id]: r.task } }, { merge: true });
  if (r.task.owner !== st.uid) { await sdk.setDoc(sdk.doc(db, 'my_tasks', st.uid), { g: { [r.task.owner]: true } }, { merge: true }); watchDoc(r.task.owner); }
  return id;
}

/** Zmiana statusu zadania. */
export async function setStatus(task, s) {
  const { sdk, db } = st;
  await sdk.setDoc(sdk.doc(db, 'my_tasks', task.owner), { t: { [task.id]: T.statusPatch(s, st.name) } }, { merge: true });
}

/** Zmiana treści i terminu. */
export async function editTask(task, { text, due }) {
  const x = String(text ?? '').trim().slice(0, T.MAX_TEXT), d = String(due ?? '').trim();
  if (!x) throw new Error('Wpisz treść zadania.');
  if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('Termin w formacie rrrr-mm-dd.');
  const { sdk, db } = st;
  await sdk.setDoc(sdk.doc(db, 'my_tasks', task.owner), { t: { [task.id]: { x, due: d, upd: Date.now(), updBy: st.name } } }, { merge: true });
}

/** Usunięcie zadania (wykonawca albo zlecający). */
export async function removeTask(task) {
  const { sdk, db } = st;
  await sdk.setDoc(sdk.doc(db, 'my_tasks', task.owner), { t: { [task.id]: sdk.deleteField() } }, { merge: true });
}
