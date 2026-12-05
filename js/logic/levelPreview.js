// Podgląd poziomu (Ustawienia → „Podgląd poziomu”, tylko prawdziwy GOD): program pokazuje się tak, jakby zalogowany miał we WSZYSTKICH modułach wybrany poziom
// (GOD / MASTER / CLERIK / TOURIST / PEASANT / „---”) – żeby sprawdzić, jak każdy poziom widzi i obsługuje moduły. Dotyczy tylko tego programu i tej sesji
// (sessionStorage – po zamknięciu programu wraca GOD); uprawnienia po stronie serwera (reguły bazy) zostają prawdziwe, czyli GOD nadal MA prawo zapisu w bazie.
import { normLevel, ALL_LEVELS } from './harmAccess.js';
import { MODULE_KEYS } from './moduleLevels.js';

const KEY = 'zks.preview';
export const PREVIEW_CHOICES = [...ALL_LEVELS].reverse();   // god … none

/** Wybrany poziom podglądu albo null (brak podglądu). */
export function previewLevel() {
  try { const v = normLevel(sessionStorage.getItem(KEY)); return v && v !== 'god' ? v : null; } catch { return null; }
}
export function setPreviewLevel(lv) {
  try { const v = normLevel(lv); if (!v || v === 'god') sessionStorage.removeItem(KEY); else sessionStorage.setItem(KEY, v); } catch { /* bez pamięci sesji */ }
}

/** Czy prawdziwy (z serwera) użytkownik jest GOD-em – tylko on może włączyć podgląd. */
export function isRealGod(user) { return !!user && normLevel(user.grafikLevel) === 'god'; }

/** Użytkownik „widziany” przez program: przy aktywnym podglądzie (i prawdziwym GOD) poziomy wszystkich modułów zastąpione wybranym. Nie zmienia oryginału. */
export function applyPreview(user, level = previewLevel()) {
  if (!user || !level || !isRealGod(user)) return user;
  const perm = level === 'none' || level === 'peasant' ? 'none' : level === 'tourist' ? 'read' : 'write';   // karty Uzytkownicy: grafik / plan / zakupy
  return {
    ...user,
    grafikLevel: level, toolroomLevel: level, harmLevel: level,
    levels: Object.fromEntries(MODULE_KEYS.map((k) => [k, level])),
    permissions: { ...(user.permissions || {}), grafik: perm, plan: perm, zakupy: perm },
    previewOf: 'god',
  };
}
