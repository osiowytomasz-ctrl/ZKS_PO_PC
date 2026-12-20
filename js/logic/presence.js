// Status i dostępność pracowników (prawy dolny róg programu): stany, uprawnienie do historii, klucze dzienników i sortowanie.
// Dane w Firestore: presence/{uid} – bieżący stan każdego pracownika; presence_log/{rrrr-mm-dd} – dziennik zmian dnia ({ e: { klucz: wpis } }).
// Historię (dziennik) widzą tylko osoby z listy HISTORY_USERS (te same nazwy pilnują reguły Firestore), pozostali – tylko stan bieżący.
// Czyste funkcje – testy: test/presence.test.js.

/**
 * Status automatyczny: program / aplikacja włączona = „Dostępny” (online), wyłączona = „Niedostępny” (offline) – zaznaczenie obecności i kto używa programu.
 * Włączony program odnawia wpis co HEARTBEAT_MS; brak odnowienia przez ONLINE_MS (komputer uśpiony, program zamknięty bez pożegnania) = niedostępny.
 */
export const STATUSES = [
  { id: 'online', label: 'Dostępny', color: '#2e7d32', free: true },
  { id: 'offline', label: 'Niedostępny', color: '#9e9e9e', free: false },
];
/** Dawne statusy ustawiane ręcznie (historia, starsze wersje aplikacji) – tylko do wyświetlenia. */
const LEGACY = [
  { id: 'available', label: 'Dostępny', color: '#2e7d32', free: true },
  { id: 'machine', label: 'Przy maszynie', color: '#f9a825', free: false },
  { id: 'busy', label: 'Zajęty', color: '#c62828', free: false },
  { id: 'meeting', label: 'Spotkanie / narada', color: '#6a1b9a', free: false },
  { id: 'break', label: 'Przerwa', color: '#1565c0', free: false },
  { id: 'away', label: 'Nieobecny', color: '#757575', free: false },
];
const BY_ID = new Map(STATUSES.map((s) => [s.id, s]));
const ANY_ID = new Map([...LEGACY, ...STATUSES].map((s) => [s.id, s]));
export const statusOf = (id) => ANY_ID.get(id) || { id: '', label: 'Niedostępny', color: '#bdbdbd', free: false };
/** Odnawianie wpisu przez włączony program (ms) i czas, po którym brak odnowienia oznacza „Niedostępny”. */
export const HEARTBEAT_MS = 15 * 60 * 1000;
export const ONLINE_MS = 35 * 60 * 1000;
/** Czy osoba ma teraz włączony program: status inny niż „offline” i wpis odnowiony w ciągu ONLINE_MS. */
export const isOnline = (p, now = Date.now()) => !!(p && p.status && p.status !== 'offline' && p.updatedAt && now - Number(p.updatedAt) <= ONLINE_MS);
/** Stan osoby do pokazania: { online, label, color }. */
export function presenceOf(p, now = Date.now()) {
  const on = isOnline(p, now);
  return { online: on, label: on ? 'Dostępny' : 'Niedostępny', color: on ? STATUSES[0].color : STATUSES[1].color };
}

/** Osoby, które widzą historię zmian statusu (pozostali – tylko stan bieżący). */
export const HISTORY_USERS = ['Osiowy Tomasz', 'Kumała Łukasz', 'Skupnik Adam'];
/** Osoby, które przy nazwisku widzą wersję oprogramowania i rodzaj urządzenia (PC / Android). */
export const DEVICE_USERS = ['Osiowy Tomasz'];
/** Platformy zgłaszające urządzenie (PC – program Electron, android – aplikacja, ios – wersja na iPhone'a). */
export const PLATFORMS = ['pc', 'android', 'ios'];
/** Czas (ms), po którym urządzenie uznajemy za dawno nieużywane (brak zgłoszenia od 7 dni). */
export const DEVICE_STALE_MS = 7 * 86400000;
/** Zgłoszenie urządzenia do zapisu: { name, email, platform: 'pc' | 'android' | 'ios', ver, seenAt }; nieznana platforma – null. */
export function makeDevice(user, platform, ver, now = Date.now()) {
  if (!PLATFORMS.includes(platform)) return null;
  return { name: String((user && (user.name || user.email)) || '').trim(), email: String((user && user.email) || '').trim(), platform, ver: String(ver ?? '').trim(), seenAt: now };
}
/** Urządzenia osoby o uid [uid] z dokumentów presence_dev (id = „{uid}_{platforma}”): [{ platform, ver, seenAt, stale }] – PC przed Androidem. */
export function devicesFor(uid, devMap, now = Date.now()) {
  const out = [];
  for (const [id, d] of devMap instanceof Map ? devMap.entries() : Object.entries(devMap || {})) {
    if (!id.startsWith(String(uid) + '_') || !d) continue;
    out.push({ platform: d.platform, ver: String(d.ver ?? ''), seenAt: Number(d.seenAt) || 0, stale: now - (Number(d.seenAt) || 0) > DEVICE_STALE_MS });
  }
  return out.sort((a, b) => PLATFORMS.indexOf(a.platform) - PLATFORMS.indexOf(b.platform));
}
/** Nazwa bez wielkości liter, spacji na brzegach i polskich znaków – „Kumala Łukasz” = „Kumała Łukasz”. */
export const normName = (s) => String(s ?? '').trim().toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ');
const HISTORY_SET = new Set(HISTORY_USERS.map(normName));
export const canSeeHistory = (name) => HISTORY_SET.has(normName(name));
const DEVICE_SET = new Set(DEVICE_USERS.map(normName));
export const canSeeDevices = (name) => DEVICE_SET.has(normName(name));

/** Czas (ms), po którym status uznajemy za nieaktualny (brak zmiany od 12 godzin). */
export const STALE_MS = 12 * 3600 * 1000;
export const isStale = (p, now = Date.now()) => !p || !p.updatedAt || now - Number(p.updatedAt) > STALE_MS;

const pad = (n) => String(n).padStart(2, '0');
/** Dzień dziennika: „rrrr-mm-dd” (czas lokalny). */
export const dayKey = (ts) => { const d = new Date(Number(ts)); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** Lista dni dziennika od [now] wstecz: [dni] kluczy (najnowszy pierwszy). */
export function lastDays(now, days) {
  const out = [], d = new Date(now); d.setHours(12, 0, 0, 0);
  for (let i = 0; i < Math.max(1, days); i++) { out.push(dayKey(d.getTime() - i * 86400000)); }
  return out;
}
/** „14:05” (dziś) albo „22.11 14:05”. */
export function timeText(ts, now = Date.now()) {
  const d = new Date(Number(ts)), hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return dayKey(ts) === dayKey(now) ? hm : `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${hm}`;
}
/** Godzina „do” (HH:MM) albo ''; niepoprawny zapis – ''. */
export const untilText = (v) => { const m = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(String(v ?? '')); return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${pad(Number(m[1]))}:${m[2]}` : ''; };

/** Stan do zapisu: { name, email, status ('online' | 'offline'), note, until, updatedAt }; nieznany status – null. */
export function makeState(user, { status, note = '', until = '' }, now = Date.now()) {
  if (!BY_ID.has(status)) return null;
  return { name: String((user && user.name) || (user && user.email) || '').trim(), email: String((user && user.email) || '').trim(), status, note: String(note ?? '').trim().slice(0, 140), until: untilText(until), updatedAt: now };
}
/** Wpis dziennika zmiany statusu: stan + poprzedni status; klucz unikalny (czas + uid). */
export function makeLogEntry(uid, state, prevStatus = '') {
  return { key: `${String(state.updatedAt).padStart(13, '0')}_${String(uid).slice(0, 8)}`, entry: { uid, name: state.name, email: state.email, status: state.status, prev: prevStatus || '', note: state.note, until: state.until, ts: state.updatedAt } };
}
/** Czy zmiana jest rzeczywista (inny status, notatka albo godzina „do”) – bez wpisów dziennika dla powtórnego zapisu tego samego. */
export const changed = (prev, next) => !prev || prev.status !== next.status || (prev.note || '') !== (next.note || '') || (prev.until || '') !== (next.until || '');
/** Pracownicy do listy: dostępni (nazwiska rosnąco), potem niedostępni – ostatnio widziani najpierw. */
export function sortPresence(list, now = Date.now()) {
  return list.slice().sort((a, b) => {
    const oa = isOnline(a, now), ob = isOnline(b, now);
    if (oa !== ob) return oa ? -1 : 1;
    if (!oa && Number(b.updatedAt || 0) !== Number(a.updatedAt || 0)) return Number(b.updatedAt || 0) - Number(a.updatedAt || 0);
    return String(a.name || '').localeCompare(String(b.name || ''), 'pl');
  });
}
/** Wpisy dziennika z dokumentów dni ({ dzień: { e: { klucz: wpis } } }) – najnowsze pierwsze; [name] – tylko jedna osoba (nazwa dokładnie, '' – wszyscy). */
export function logEntries(dayDocs, name = '') {
  const out = [];
  for (const d of Object.values(dayDocs || {})) for (const e of Object.values((d && d.e) || {})) if (!name || e.name === name) out.push(e);
  return out.sort((a, b) => Number(b.ts) - Number(a.ts));
}
