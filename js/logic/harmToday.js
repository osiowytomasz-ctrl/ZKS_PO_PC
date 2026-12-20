// Formuła „=dziś()” w kolumnie Start ręcznie (harmonogram): w bazie zapisujemy znacznik startToday: true oraz datę z dnia zapisu
// (starsze wersje i Android widzą tę datę), a program przy każdym wczytaniu podstawia dzisiejszą datę – start „idzie” z kalendarzem.

/** Czy wpis to formuła dzisiejszej daty: „=dziś()”, „=dzis()”, „=today()”, „dziś”. */
export function isTodayFormula(raw) {
  return /^=?\s*(dzi[sś]|today)\s*(\(\s*\))?$/i.test(String(raw ?? '').trim());
}

/** Początek dzisiejszego dnia (czas lokalny zapisany jak UTC, zgodnie z parseDateTime). */
export function todayStartMs(now = new Date()) {
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

/** Podstawia dzisiejszą datę w startManual operacji ze znacznikiem startToday (zwraca nowy obiekt tylko gdy coś zmienia). */
export function resolveToday(opsByLp, now = new Date()) {
  const t = todayStartMs(now);
  let out = null;
  for (const [lp, o] of Object.entries(opsByLp || {})) {
    if (!o || !o.startToday || o.startManual === t) continue;
    if (!out) out = { ...opsByLp };
    out[lp] = { ...o, startManual: t };
  }
  return out || opsByLp;
}

/** Zmiana startManual bez znacznika kasuje formułę (przesunięcie na wykresie, wpisanie daty, wklejenie). */
export function withTodayFlag(patch) {
  if (!patch || !('startManual' in patch) || 'startToday' in patch) return patch;
  return { ...patch, startToday: null };
}
