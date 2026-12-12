import { previewLevel } from './logic/levelPreview.js';
// Połączenie z Firebase (Firestore): logowanie tokenem z Apps Script (api firebaseToken) i dostęp do bazy.
import { api } from './ui.js';
import { isExtraWindow } from './windowInfo.js';
import { createCounter, countedSdk, ptDay } from './logic/fbCount.js';

// Publiczna konfiguracja aplikacji Web (nie jest sekretem; dostępu pilnują reguły Firestore).
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDavZoJom1HP2JFWF90XDzk8K3tnl11RdY',
  authDomain: 'harmonohram-zks.firebaseapp.com',
  projectId: 'harmonohram-zks',
  storageBucket: 'harmonohram-zks.firebasestorage.app',
  messagingSenderId: '1010964987697',
  appId: '1:1010964987697:web:638a466ee73d20fddcba10',
};

let sdk = null, app = null, auth = null, db = null, expiresAt = 0, signing = null, harm = null;
const harmListeners = new Set();

async function load() { if (!sdk) sdk = await import('../vendor/firebase.js'); return sdk; }

/** Loguje do Firebase (jeśli trzeba) i zwraca {sdk, db}. Token jest odnawiany przed końcem ważności; [fresh] – zawsze nowy token (aktualny poziom z karty Uzytkownicy). */
export async function firebase({ fresh = false } = {}) {
  const s = await load();
  if (!app) {
    app = s.initializeApp(FIREBASE_CONFIG);
    auth = s.getAuth(app);
    // dodatkowe okno programu: pamięć bazy w RAM (IndexedDB z trybem jednego okna trzyma okno główne)
    db = isExtraWindow() ? s.initializeFirestore(app, {}) : s.initializeFirestore(app, { localCache: s.persistentLocalCache({ tabManager: s.persistentSingleTabManager() }) });
  }
  if (fresh && !signing) expiresAt = 0;
  if (!auth.currentUser || Date.now() > expiresAt - 5 * 60 * 1000) {
    signing = signing || (async () => {
      const t = await api('firebaseToken', []);
      await s.signInWithCustomToken(auth, t.token);
      expiresAt = t.expiresAt;
      const lv = t.harm == null ? null : String(t.harm);
      if (lv !== harm) { harm = lv; harmListeners.forEach((fn) => fn(harm)); }
    })().finally(() => { signing = null; });
    await signing;
  }
  if (!uTimer) {   // zużycie Firebase: sumy tej sesji zapisywane co 10 minut i przy zamykaniu okna
    uTimer = setInterval(() => { flushUsage(); }, 10 * 60 * 1000);
    try { window.addEventListener('beforeunload', () => { flushUsage(); }); } catch { /* bez okna (testy) */ }
  }
  return { sdk: csdk || (csdk = countedSdk(s, usageCounter)), db };
}

// ---------- Zużycie Firebase (bez Cloud Monitoring): program liczy swoje odczyty / zapisy / usunięcia (logic/fbCount.js) ----------
/** Licznik operacji tej sesji programu (wszystkie moduły dostają z firebase() owinięty moduł Firestore). */
export const usageCounter = createCounter();
let csdk = null, uTimer = null, uDay = ptDay(), uName = '';
const uSid = Date.now().toString(36) + Math.random().toString(36).slice(2, 5), uStart = Date.now();
const rollDay = () => { const d = ptDay(); if (d !== uDay) { uDay = d; usageCounter.reset(); } };

/** Zapis sum tej sesji do fb_usage/{doba} (gdy są zmiany); po północy czasu polskiego liczenie od nowa w nowej dobie. */
export async function flushUsage() {
  if (!db || !auth || !auth.currentUser || !usageCounter.dirty) { rollDay(); return; }
  const uid = auth.currentUser.uid;
  if (!uName) { try { uName = String((await auth.currentUser.getIdTokenResult()).claims.name || ''); } catch { /* bez nazwy */ } }
  usageCounter.add('w', 'fb_usage', 1);   // sam zapis licznika też jest zapisem
  const t = usageCounter.totals(); usageCounter.clean();
  try {
    await sdk.setDoc(sdk.doc(db, 'fb_usage', uDay), { u: { [uid]: { [`pc_${uSid}`]: { uid, n: uName, p: 'pc', s: uStart, at: Date.now(), ...t } } } }, { merge: true });
  } catch (e) { console.warn('Zużycie Firebase – zapis licznika:', (e && e.code) || e); }
  rollDay();
}

/** Identyfikator zalogowanego w Firebase (uid z tokenu) albo '' – klucz dokumentu własnego statusu (presence/{uid}). */
export const fbUid = () => (auth && auth.currentUser ? auth.currentUser.uid : '');

/** Poziom dostępu do Harmonogramu z ostatniego tokenu ('god'|'master'|'clerik'|'tourist'|'none'); null – serwer go nie podał (stary Firebase.gs). */
export const harmLevel = () => previewLevel() || harm;   // podgląd poziomu (Ustawienia, GOD) nadpisuje poziom z tokenu tylko w programie
/** Nasłuch zmiany poziomu (po odnowieniu tokenu); zwraca funkcję wyłączającą. */
export const onHarmLevel = (fn) => { harmListeners.add(fn); return () => harmListeners.delete(fn); };

/**
 * Naprawa pamięci lokalnej bazy (IndexedDB): wyłączenie Firestore, usunięcie jego pamięci i przeładowanie programu.
 * Dane są w bazie na serwerze – po przeładowaniu program pobiera je od nowa. Raz na sesję (ochrona przed pętlą przeładowań).
 */
export async function resetFirestoreCache(reason = '', force = false) {
  const KEY = 'zks.fb.cacheReset';
  try { if (!force && sessionStorage.getItem(KEY)) return false; sessionStorage.setItem(KEY, String(Date.now())); } catch { /* bez pamięci sesji */ }
  console.warn('Firestore: czyszczenie pamięci lokalnej –', reason);
  const s = await load();
  if (!db) { try { await firebase(); } catch { /* bez logowania też czyścimy */ } }
  try { if (db) await s.terminate(db); } catch (e) { console.warn(e); }
  if (!isExtraWindow()) { try { if (db) await s.clearIndexedDbPersistence(db); } catch (e) { console.warn('clearIndexedDbPersistence', e); } }
  location.reload();
  return true;
}
