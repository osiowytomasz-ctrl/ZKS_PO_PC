// Tabela uprawnień w bazie: dokument app_config/access = { m: { '<id elementu>': { god, master, clerik, tourist, peasant } } (własne stany zmienionych elementów: write / read / hidden / inherit),
// eff: { '<id elementu>': { … } } (obowiązujące stany wszystkich elementów po uwzględnieniu dziedziczenia – czyta je telefon),
// p: { '<e-mail>': { name, m: { '<id elementu>': write / read / hidden / inherit }, sw: { saver, war }, by, at } } (profile osobiste – np. Dyrektor spoza listy pracowników;
// sw – dostęp do świątecznego wygaszacza i wojny), l: [nazwiska pracowników z Grafiku – kto ma wygaszacz i wojnę domyślnie], by, at }.
// Czytają wszyscy zalogowani (nasłuch na żywo + kopia w pamięci przeglądarki na start bez połączenia), zapisuje tylko GOD (reguły Firestore).
import { firebase } from './fb.js';
import { setOverrides, getOverrides, setPersonal } from './logic/accessOverlay.js';
import './logic/accessMatrix.js';
import { swietaAccess, staffNames } from './logic/swietaAccess.js';   // rejestruje hierarchię elementów i domyślne prawa (dziedziczenie) w warstwie nakładki

const LS = 'zks.access.m', LS_P = 'zks.access.p', LS_L = 'zks.access.l';
let watching = false;
let lastDoc = { m: {}, eff: {}, p: {}, l: null };   // ostatni stan dokumentu – zapis tabeli nie gubi profili osobistych i odwrotnie
let myEmail = '', myName = '';
const profileListeners = new Set();
const normEmail = (e) => String(e || '').trim().toLowerCase();

/** E-mail zalogowanego użytkownika – wybiera jego profil osobisty (jeśli GOD go założył). */
export function setAccessUser(email, name = '') {
  myEmail = normEmail(email); myName = String(name || '');
  applyPersonal();
}
function applyPersonal() {
  const p = lastDoc.p && lastDoc.p[myEmail];
  setPersonal(p && p.m ? p.m : null);
  applySwieta();
}
// świąteczny wygaszacz i wojna: pracownik z listy albo wybór GOD w profilu (logic/swietaAccess.js); przed zalogowaniem – bez zmian
let swNow = { saver: true, war: true, onList: true };
function applySwieta() {
  if (!myEmail && !myName) return;
  swNow = swietaAccess(lastDoc.l, lastDoc.p && lastDoc.p[myEmail], myName);
  try { if (window.Swieta && window.Swieta.allow) window.Swieta.allow(swNow); } catch { /* bez biblioteki świątecznej */ }
}
/** Obowiązujący dostęp zalogowanego do wygaszacza i wojny: { saver, war, onList }. */
export const swietaNow = () => swNow;
/** Lista nazwisk pracowników zapisana w bazie (null – jeszcze nie zapisana). */
export const staffList = () => lastDoc.l;
export const getProfiles = () => lastDoc.p || {};
export function onProfilesChange(fn) { profileListeners.add(fn); return () => profileListeners.delete(fn); }

/** Kopia z poprzedniego uruchomienia – żeby przyciski były od razu zgodne z tabelą, zanim odpowie baza. */
export function loadCachedMatrix() {
  try { const v = JSON.parse(localStorage.getItem(LS) || 'null'); if (v && typeof v === 'object') { lastDoc.m = v; setOverrides(v); } } catch { /* bez pamięci */ }
  try { const l = JSON.parse(localStorage.getItem(LS_L) || 'null'); if (Array.isArray(l)) lastDoc.l = l; } catch { /* bez pamięci */ }
  try { const p = JSON.parse(localStorage.getItem(LS_P) || 'null'); if (p && typeof p === 'object') { lastDoc.p = p; applyPersonal(); } } catch { /* bez pamięci */ }
}
function remember(d) {
  lastDoc = { m: d.m && typeof d.m === 'object' ? d.m : {}, eff: d.eff && typeof d.eff === 'object' ? d.eff : {}, p: d.p && typeof d.p === 'object' ? d.p : {}, l: Array.isArray(d.l) ? d.l : null };
  setOverrides(lastDoc.m);
  applyPersonal();
  try { localStorage.setItem(LS, JSON.stringify(lastDoc.m)); localStorage.setItem(LS_P, JSON.stringify(lastDoc.p)); localStorage.setItem(LS_L, JSON.stringify(lastDoc.l)); } catch { /* bez pamięci */ }
  for (const fn of profileListeners) { try { fn(lastDoc.p); } catch { /* słuchacz nie psuje zmiany */ } }
}

export async function watchAccessMatrix() {
  if (watching) return; watching = true;
  loadCachedMatrix();
  try {
    const { sdk, db } = await firebase();
    sdk.onSnapshot(sdk.doc(db, 'app_config', 'access'), (d) => {
      remember(d.exists() ? d.data() : {});
    }, () => { watching = false; });
  } catch { watching = false; }
}

async function freshDoc(sdk, db) {
  const d = await sdk.getDoc(sdk.doc(db, 'app_config', 'access'));
  const x = d.exists() ? d.data() : {};
  const obj = (v) => (v && typeof v === 'object' ? v : {});
  return { m: obj(x.m), eff: obj(x.eff), p: obj(x.p), l: Array.isArray(x.l) ? x.l : null };
}

/** Zapis całej tabeli nadpisań (tylko GOD); [eff] – obowiązujące stany wszystkich elementów (dla telefonu). */
export async function saveAccessMatrix(m, by, eff = {}) {
  const { sdk, db } = await firebase();
  const cur = await freshDoc(sdk, db);
  const next = { m, eff, p: cur.p, ...(cur.l ? { l: cur.l } : {}), by: by || '', at: Date.now() };
  await sdk.setDoc(sdk.doc(db, 'app_config', 'access'), next);
  remember(next);
}

/** Zapis (albo usunięcie – [prof] null) profilu osobistego osoby [email] (tylko GOD); [fromEmail] – poprzedni e-mail profilu (zmiana e-maila: przeniesienie jednym zapisem). */
export async function saveProfile(email, prof, by, fromEmail = '') {
  const { sdk, db } = await firebase();
  const cur = await freshDoc(sdk, db);   // świeży stan z serwera – zapis profilu nie może cofnąć tabeli zmienionej na innym komputerze
  const p = { ...cur.p };
  const k = normEmail(email);
  const from = normEmail(fromEmail);
  if (from && from !== k) delete p[from];
  if (prof) p[k] = { name: prof.name || '', m: prof.m || {}, ...(prof.sw && Object.keys(prof.sw).length ? { sw: prof.sw } : {}), by: by || '', at: Date.now() }; else delete p[k];
  const next = { m: cur.m, eff: cur.eff, p, ...(cur.l ? { l: cur.l } : {}), by: by || '', at: Date.now() };
  await sdk.setDoc(sdk.doc(db, 'app_config', 'access'), next);
  remember(next);
}
/**
 * Lista pracowników (Grafik: gr_meta/main.people) → app_config/access.l – program GOD zapisuje ją, gdy się zmieniła (dostęp do wygaszacza i wojny czyta każdy z tej kopii,
 * bo Grafiku nie widzi każdy). Zwraca true, gdy zapisano.
 */
export async function syncStaffList() {
  const { sdk, db } = await firebase();
  const g = await sdk.getDoc(sdk.doc(db, 'gr_meta', 'main'));
  const names = staffNames(g.exists() ? (g.data() || {}).people : []);
  if (!names.length) return false;
  const ref = sdk.doc(db, 'app_config', 'access');
  const cur = await sdk.getDoc(ref);
  if (!cur.exists() || JSON.stringify((cur.data() || {}).l || null) === JSON.stringify(names)) return false;
  await sdk.updateDoc(ref, { l: names });
  return true;
}
export { getOverrides };
