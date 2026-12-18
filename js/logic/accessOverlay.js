// Tabela uprawnień (Ustawienia → Uprawnienia – tabela): nadpisania domyślnych praw poszczególnych elementów modułów dla poziomów
// GOD / MASTER / CLERIK / TOURIST / PEASANT. Plik bez zależności (importują go funkcje dostępu: grafikAccess, toolroomAccess, appAccess, harmAccess).
// Stan elementu na poziomie: 'write' (ZAPIS – widoczny i można go używać), 'read' (ODCZYT – widoczny, bez możliwości zmian), 'hidden' (UKRYTY).
// Element rodzaju 'edit' (przycisk / opcja zmieniająca dane) jest dostępny tylko w stanie ZAPIS; rodzaju 'view' (widok, moduł, sekcja) – w stanie ZAPIS i ODCZYT.
// Brak nadpisania = dotychczasowe zasady (kod funkcji dostępu). Poziom „---” (brak dostępu) nigdy nie dostaje więcej niż daje kod.
// UWAGA: tabela steruje programem (przyciski, widoki). Twarde blokady po stronie serwera (reguły Firestore, Api.gs) zostają bez zmian, więc nadanie praw
// ponad nie nie wystarczy do zapisu w bazie – rozszerzenie praw zapisu wymaga też zmiany reguł.

export const STATE_LABELS = { write: 'ZAPIS', read: 'ODCZYT', hidden: 'UKRYTY', inherit: 'DZIEDZICZ' };
/** Stany do wyboru w tabeli; „inherit” (DZIEDZICZ) = prawo takie samo jak w elemencie nadrzędnym (np. moduł → jego podmoduły i przyciski). */
export const STATES = ['write', 'read', 'hidden', 'inherit'];
const CONCRETE = ['write', 'read', 'hidden'];
const RANK = { hidden: 0, read: 1, write: 2 };
/** Poziomy w tabeli – od najwyższego (kolejność kolumn). */
export const MATRIX_LEVELS = ['god', 'master', 'clerik', 'tourist', 'peasant'];

let over = {};
const listeners = new Set();
let parents = {};                 // id elementu → id elementu nadrzędnego (rejestruje katalog: logic/accessMatrix.js)
let defaultOwn = null;            // (id, poziom) → dotychczasowy stan z kodu (rejestruje katalog)
export function registerHierarchy(p, defaults) { parents = p || {}; defaultOwn = defaults || null; }
export const parentOf = (id) => parents[id] || null;

/** Nadpisania: { 'grafik.cells': { god: 'write', master: 'write', clerik: 'read', … }, … }. */
export function setOverrides(o) {
  over = o && typeof o === 'object' ? o : {};
  for (const fn of listeners) { try { fn(over); } catch { /* słuchacz nie psuje zmiany */ } }
}
export function getOverrides() { return over; }
export function onOverridesChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// Profil osobisty zalogowanego użytkownika (np. Dyrektor spoza listy pracowników): { '<id elementu>': write / read / hidden / inherit }.
// Gdy jest – dodatkowo ZAWĘŻA prawa wynikające z poziomów: element bez wpisu dziedziczy po nadrzędnym, a moduł (element główny) bez wpisu jest UKRYTY.
// Profil nigdy nie daje więcej niż poziomy modułów (np. Raporty wymagają poziomu CLERIK w Mistrzu – tego pilnuje też serwer).
let personal = null;
export function setPersonal(m) {
  personal = m && typeof m === 'object' && Object.keys(m).length ? m : null;
  for (const fn of listeners) { try { fn(over); } catch { /* słuchacz nie psuje zmiany */ } }
}
export const getPersonal = () => personal;
/** Obowiązujący stan elementu w profilu osobistym [prof] (bez wpisu: podrzędny – jak nadrzędny, główny – UKRYTY). */
export function personalState(id, prof = personal) {
  if (!prof) return 'write';
  return effectiveState(id, '_p', (x) => {
    const v = prof && STATES.includes(prof[x]) ? prof[x] : 'inherit';
    return v === 'inherit' && !parents[x] ? 'hidden' : v;
  });
}
export function personalOn(id, kind) {
  if (!personal) return true;
  const st = personalState(id);
  return kind === 'edit' ? st === 'write' : st !== 'hidden';
}

/** Nadpisany (własny) stan elementu [id] na poziomie [level] albo undefined. */
export function overrideState(id, level) {
  const st = over[id] && over[id][level];
  return STATES.includes(st) ? st : undefined;
}

/**
 * Obowiązujący stan elementu: własny ([getOwn] – write / read / hidden / inherit) ograniczony stanem elementu nadrzędnego
 * (ukryty moduł ukrywa wszystko w środku, moduł „tylko odczyt” nie pozwala niczego zmieniać). DZIEDZICZ – dokładnie stan nadrzędnego.
 * Element bez nadrzędnego z DZIEDZICZ – ZAPIS.
 */
export function effectiveState(id, level, getOwn, depth = 0) {
  const own = getOwn(id, level);
  const p = parents[id];
  if (!p || depth > 8) return CONCRETE.includes(own) ? own : 'write';
  const pe = effectiveState(p, level, getOwn, depth + 1);
  if (!CONCRETE.includes(own)) return pe;
  return RANK[own] <= RANK[pe] ? own : pe;
}

/** Czy element [id] albo któryś z jego przodków ma nadpisanie na poziomie [level] – tylko wtedy zasady z kodu są modyfikowane. */
function touched(id, level) {
  for (let i = 0, x = id; x && i < 9; i++, x = parents[x]) if (overrideState(x, level)) return true;
  return false;
}

/** Czy element dostępny (z poziomu i – jeśli jest – profilu osobistego): [kind] 'edit' – tylko ZAPIS, 'view' – ZAPIS i ODCZYT. Bez nadpisań (własnych i przodków) albo na poziomie „---” – [baseOn] z kodu. */
export function resolveOn(id, level, kind, baseOn) {
  return levelOn(id, level, kind, baseOn) && personalOn(id, kind);
}
function levelOn(id, level, kind, baseOn) {
  if (level === 'none' || level == null) return baseOn;
  if (!defaultOwn) {   // katalog nie zarejestrowany (testy bez katalogu): tylko własne nadpisanie
    const st = overrideState(id, level);
    if (!st || st === 'inherit') return baseOn;
    return kind === 'edit' ? st === 'write' : st !== 'hidden';
  }
  if (!touched(id, level)) return baseOn;
  const st = effectiveState(id, level, (x, lv) => overrideState(x, lv) || defaultOwn(x, lv));
  return kind === 'edit' ? st === 'write' : st !== 'hidden';
}

/**
 * Drobny element (przycisk, opcja, lista, pole wyboru) – w katalogu ma `inh: true`, więc domyślnie DZIEDZICZY prawo elementu nadrzędnego.
 * [parentOn] – wartość flagi nadrzędnej w kodzie (bez zmian w tabeli wynik jest dokładnie taki jak dotąd). [kind]: 'edit' (tylko ZAPIS) albo 'view'.
 */
export function fine(id, level, parentOn, kind = 'edit') { return resolveOn(id, level, kind, !!parentOn); }

/** Nakłada nadpisania na flagi: [spec] = { nazwaFlagi: 'view' | 'edit' }, identyfikator elementu to `${mod}.${nazwaFlagi}`. */
export function overlayFlags(flags, mod, level, spec) {
  for (const [flag, kind] of Object.entries(spec || {})) if (flag in flags) flags[flag] = resolveOn(`${mod}.${flag}`, level, kind, !!flags[flag]);
  return flags;
}
