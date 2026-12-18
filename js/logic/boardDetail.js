// Szczegóły zdarzenia Tablicy (okno po kliknięciu w zdarzenie): operacje przewodnika z czasami, rejestrujący, kod QR dokumentu,
// dopasowanie pobierającego płytki do karty pracy / grafiku (zmiana, stanowisko, co obrabiał). Czyste funkcje – testy: test/board-detail.test.js.
import { eq, num, stamp } from './mistrz.js';

const t = (v) => String(v ?? '').trim();
/** Próg „koniec daleko poza startem następnej operacji”: dłużej niż godzina po jej starcie – czas liczony do startu następnej. */
export const FAR_MS = 60 * 60000;

/** Kod QR dokumentu – ten sam układ, co czyta Skaner (parseDocCode): *komis*#przewodnik#^typ^$nazwa$!rysunek!~id~@ilość operacji@. */
export const docQrText = (v) => `*${t(v.C)}*#${t(v.D)}#^${t(v.E)}^$${t(v.F)}$!${t(v.G)}!~${t(v.H)}~@${t(v.I)}@`;

/** Zdarzenie operacji z tekstu Tablicy („Operacja 250 W toku – K3/24/672 19”), gdy zdarzenie nie ma pola ref (lista zapisana przez starszy program / Androida). */
export function parseOpWhat(what) {
  const m = /^Operacja\s+(\S+)\s+(.*?)\s+–\s+(\S+)\s+(.+)$/.exec(t(what));
  return m ? { E: m[1], I: m[2], C: m[3], D: m[4] } : null;
}
/** Zdarzenie płytek z tekstu („Płytki CNMG… – 2 szt”). */
export function parsePlateWhat(what) {
  const m = /^Płytki\s+(.+?)(?:\s+–\s+([\d.,]+)\s*szt)?$/.exec(t(what));
  return m ? { code: m[1], qty: m[2] || '' } : null;
}
/** Zdarzenie dokumentu z tekstu („Dokument KTK nazwa – komis”). */
export function parseDocWhat(what) {
  const m = /^Dokument\s+(.*?)(?:\s+–\s+(\S+))?$/.exec(t(what));
  return m ? { rest: m[1], C: m[2] || '' } : null;
}

/** Rejestrujący operacje przewodnika: [{ who, count, last }] – od najczęstszego. */
export function registrants(rows) {
  const by = new Map();
  for (const { v } of rows || []) {
    const w = t(v.H); if (!w || eq(v.I) === 'usunięta') continue;
    const x = by.get(w) || { who: w, count: 0, last: null }, s = stamp(v.A, v.B);
    x.count++; if (s != null && (x.last == null || s > x.last)) x.last = s;
    by.set(w, x);
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.who.localeCompare(b.who));
}

/**
 * Operacje przewodnika z czasami: numery 10 … max(ilość×10, najwyższy zeskanowany) – także puste (brak wpisu).
 * Dla każdej: start (najwcześniejszy „Start”), koniec (pierwszy „Koniec” nie wcześniejszy od startu), kto, status, czas [ms] i uwaga:
 *  – koniec – start; gdy koniec jest dalej niż [far] po starcie następnej operacji w kolejności (najbliższy wyższy numer ze startem, także po pominiętych) –
 *    czas do startu następnej („do startu op. X”);
 *  – bez końca: do startu następnej (jeśli jest), inaczej „w toku”.
 * [n] – ilość operacji z dokumentu (może być NaN). Wiersze „Usunięta” pomijane.
 */
export function opTimeline(rows, n, far = FAR_MS) {
  const by = new Map();
  let top = Number.isFinite(n) && n > 0 && n <= 1000 ? n * 10 : 0;
  for (const { v } of rows || []) {
    const e = num(v.E), st = eq(v.I);
    if (!Number.isFinite(e) || st === 'usunięta') continue;
    if (e > top && e % 10 === 0 && e <= 10000) top = e;
    const x = by.get(e) || { starts: [], ends: [], any: [], who: new Set(), rank: 0 };
    const s = stamp(v.A, v.B);
    if (s != null) { if (st === 'start') x.starts.push(s); else if (st === 'koniec') x.ends.push(s); x.any.push(s); }
    if (t(v.H)) x.who.add(t(v.H));
    x.rank = Math.max(x.rank, st === 'koniec' ? 3 : st === 'w toku' ? 2 : st === 'start' ? 1 : 0);
    by.set(e, x);
  }
  const nums = new Set(); for (let e = 10; e <= top; e += 10) nums.add(e); for (const e of by.keys()) nums.add(e);
  const list = [...nums].sort((a, b) => a - b).map((e) => {
    const x = by.get(e);
    if (!x) return { e, status: '', start: null, end: null, who: [], dur: null, note: 'brak wpisu', missing: true };
    const start = x.starts.length ? Math.min(...x.starts) : null;
    const ends = x.ends.filter((s) => start == null || s >= start).sort((a, b) => a - b);
    return { e, status: ['', 'Start', 'W toku', 'Koniec'][x.rank], start, end: ends.length ? ends[0] : null, who: [...x.who], dur: null, note: '', missing: false };
  });
  list.forEach((o, i) => {
    if (o.missing) return;
    const next = o.start == null ? null : list.slice(i + 1).find((q) => q.start != null && q.start > o.start);
    if (o.start != null && o.end != null) {
      if (next && o.end - next.start > far) { o.dur = next.start - o.start; o.note = `do startu op. ${next.e}`; }
      else o.dur = o.end - o.start;
    } else if (o.start != null) {
      if (next) { o.dur = next.start - o.start; o.note = `bez końca – do startu op. ${next.e}`; } else o.note = 'w toku';
    } else o.note = o.end != null ? 'brak startu' : '';
  });
  return list;
}
/** Czas w ms → „3 h 05 min” / „45 min”. */
export function fmtDur(ms) {
  if (ms == null || !Number.isFinite(ms)) return '';
  const m = Math.round(ms / 60000), hh = Math.floor(m / 60), mm = m % 60;
  return hh ? `${hh} h ${String(mm).padStart(2, '0')} min` : `${mm} min`;
}

const fold = (s) => t(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z]/g, '');
/**
 * Pracownik (nazwisko i imię z grafiku / obstawy) dla rejestrującego zapisanego e-mailem lub jego początkiem („maciejmedon31”, „hubertsliwinski2@…”):
 * najpierw nazwisko i imię w adresie, potem samo nazwisko (gdy jednoznaczne). Wynik: { name, how: 'pełne' | 'nazwisko' } albo null.
 */
export function matchPerson(who, names) {
  const w = fold(t(who).split('@')[0]);
  if (w.length < 3) return null;
  const list = [...new Set((names || []).map(t).filter(Boolean))];
  const parts = (n) => n.split(/\s+/).map(fold).filter((p) => p.length >= 3);
  const full = list.filter((n) => { const p = parts(n); return p.length >= 2 && p.every((x) => w.includes(x)); });
  if (full.length === 1) return { name: full[0], how: 'pełne' };
  const sur = list.filter((n) => { const p = parts(n); return p.length && p[0].length >= 4 && w.includes(p[0]); });
  if (sur.length === 1) return { name: sur[0], how: 'nazwisko' };
  return null;
}

/** Zmiana dla daty i godziny („rrrr-mm-dd”, „gg:mm”): I 6–14, II 14–22, III 22–6 (przed 6:00 – zmiana III dnia poprzedniego). { iso, shift } albo null. */
export function shiftOf(iso, hm) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t(iso)), h = /^(\d{1,2})[:.]?(\d{2})?/.exec(t(hm));
  if (!m || !h) return null;
  const hour = Number(h[1]);
  if (hour >= 6 && hour < 14) return { iso, shift: 'I' };
  if (hour >= 14 && hour < 22) return { iso, shift: 'II' };
  if (hour >= 22) return { iso, shift: 'III' };
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] - 1));
  return { iso: d.toISOString().slice(0, 10), shift: 'III' };
}
