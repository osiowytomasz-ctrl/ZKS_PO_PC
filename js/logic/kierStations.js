// Kolory stanowisk w module Kierownik: te same co w Grafiku i Harmonogramie (lista stanowisk z kolorami: harmModel.stationList).
// Maszyna z raportów (K_Wew: Union, Correa, Dozór…) dostaje kolor stanowiska, którego skrót (bez cyfry, np. „Un” z „2Un”) jest początkiem nazwy maszyny.
// Zasada programu: kolory stanowisk zawsze propagujemy na wszystkie tabele i informacje w Kierowniku (nazwy maszyn / stanowisk).
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]/g, '');
const abbr = (name) => norm(String(name).replace(/^\d+/, ''));

/** Stanowisko pasujące do nazwy maszyny / miejsca pracy (dokładna nazwa, „1Si2” → 1Si albo początek nazwy maszyny) lub null. */
export function stationFor(text, stations) {
  const t = norm(text); if (!t) return null;
  const list = stations || [];
  for (const s of list) if (norm(s.name) === t) return s;
  for (const s of list) { const a = abbr(s.name); if (a.length >= 2 && t.startsWith(a)) return s; }
  for (const s of list) { const n = norm(s.name); if (/^\d/.test(String(s.name)) && t.startsWith(n)) return s; }   // „1Si2” → stanowisko 1Si
  return null;
}
/** Funkcja (tekst) → { background, color } albo null; z pamięcią podręczną. */
export function stationStyler(stations) {
  const memo = new Map();
  return (text) => {
    const k = String(text ?? ''); if (memo.has(k)) return memo.get(k);
    const s = stationFor(k, stations), r = s ? { background: s.bg, color: s.color, fontWeight: 600 } : null; memo.set(k, r); return r;
  };
}
