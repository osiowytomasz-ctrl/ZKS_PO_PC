// Linki (moduł „🔗 Linki”): zakładki jak w menedżerach zakładek (Raindrop, Linkwarden, pasek zakładek przeglądarki) – grupy, nazwa, adres, opis.
// Link publiczny widzą wszyscy, prywatny – tylko twórca; zmienia i usuwa twórca, GOD – wszystko. Logika bez Firebase (testy).

export const MAX = { g: 60, n: 120, u: 2000, d: 1000 };
export const NO_GROUP = 'Bez grupy';

/** Ścieżka katalogu na dysku: „C:\\…”, „Z:/…”, sieciowa „\\\\serwer\\udział…” albo „file:///…” (po normUrl – zawsze z ukośnikami Windows). */
export const isDirPath = (s) => /^[a-z]:[\\/]/i.test(String(s ?? '').trim()) || /^\\\\[^\\/]+[\\/][^\\/]+/.test(String(s ?? '').trim());
/** „file:///C:/a%20b” → „C:\\a b”, „file://serwer/udział” → „\\\\serwer\\udział”; ukośniki → „\\”, bez cudzysłowów i końcowego „\\”. */
export function normPath(s) {
  let t = String(s ?? '').trim().replace(/^"(.*)"$/, '$1');
  const f = /^file:\/\/(\/)?(.*)$/i.exec(t);
  if (f) { try { t = decodeURIComponent(f[2]); } catch { t = f[2]; } if (!f[1] && !/^[a-z]:/i.test(t)) t = '\\\\' + t; }
  t = t.replace(/\//g, '\\');
  return /^[a-z]:\\$/i.test(t) ? t : t.replace(/\\+$/, '');
}
/** Ostatni człon ścieżki (podpowiedź nazwy linku do katalogu). */
export const pathName = (p) => String(p ?? '').split(/[\\/]/).filter(Boolean).pop() || String(p ?? '');

/** Adres z pola: bez spacji na brzegach, bez schematu – https:// (np. „wp.pl” → „https://wp.pl”); ścieżka katalogu – bez zmian (ukośniki Windows). Puste – ''. */
export function normUrl(s) {
  const t = String(s ?? '').trim();
  if (!t) return '';
  if (/^file:/i.test(t) || isDirPath(t.replace(/^"(.*)"$/, '$1'))) return normPath(t);
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return t;
  return 'https://' + t.replace(/^\/+/, '');
}

/** Host adresu bez „www.” (do podpisu kafelka i litery ikony); dla innych schematów – sam schemat. */
export function hostOf(url) {
  if (isDirPath(url)) return pathName(url);
  try { const u = new URL(url); return (u.hostname || u.protocol.replace(':', '')).replace(/^www\./, ''); } catch { return ''; }
}

/** Błąd danych linku albo '' (wymagane: nazwa i poprawny adres http/https/mailto). */
export function validate(x) {
  if (!String(x.n ?? '').trim()) return 'Podaj nazwę linku.';
  const u = normUrl(x.u);
  if (!u) return 'Podaj adres.';
  // strony WWW, poczta i KATALOGI na dysku (program PC otwiera tylko katalog w Eksploratorze – nigdy pliku ani programu: link publiczny tworzy każdy)
  if (isDirPath(u)) return u.length > MAX.u ? 'Za długa ścieżka.' : '';
  if (!/^(https?|mailto):/i.test(u)) return 'Dozwolone adresy: strony WWW (http://, https://), poczta (mailto:) i katalogi na dysku (np. Z:\\Zlecenia albo \\\\serwer\\udział\\katalog).';
  if (/^https?:/i.test(u)) { try { if (!new URL(u).hostname.includes('.') && !/^https?:\/\/localhost/i.test(u)) return 'Adres wygląda na niepełny (brak domeny, np. „.pl”).'; } catch { return 'Niepoprawny adres.'; } }
  for (const k of ['g', 'n', 'u', 'd']) if (String(x[k] ?? '').length > MAX[k]) return `Za długie pole (${k}).`;
  return '';
}

/** Dokument do zapisu (pola krótkie – mniej danych w bazie): g grupa, n nazwa, u adres, d opis, pub publiczny. */
export function toDoc(x, uid, by, now = Date.now()) {
  return { g: String(x.g ?? '').trim().slice(0, MAX.g), n: String(x.n ?? '').trim().slice(0, MAX.n), u: normUrl(x.u).slice(0, MAX.u), d: String(x.d ?? '').trim().slice(0, MAX.d),
    pub: !!x.pub, uid, by: String(by || '').slice(0, 120), at: x.at || now, up: now };
}

/** Czy użytkownik [uid] (GOD – [god]) może zmienić / usunąć link. */
export const canEdit = (link, uid, god) => !!god || (!!uid && link.uid === uid);

/** Klucz porównania bez polskich znaków i wielkości liter. */
const fold = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');

/**
 * Filtr: [scope] – 'all' | 'mine' | 'pub' | 'priv' | 'fav'; [q] – słowa (wszystkie muszą wystąpić w nazwie, adresie, opisie, grupie albo autorze).
 */
export function filterLinks(list, { q = '', scope = 'all', uid = '', fav = new Set() } = {}) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  return list.filter((x) => {
    if (scope === 'mine' && x.uid !== uid) return false;
    if (scope === 'pub' && !x.pub) return false;
    if (scope === 'priv' && x.pub) return false;
    if (scope === 'fav' && !fav.has(x.id)) return false;
    if (!words.length) return true;
    const hay = fold([x.n, x.u, x.d, x.g, x.by].join(' '));
    return words.every((w) => hay.includes(w));
  });
}

/** Grupy: [[nazwa grupy, linki]] – grupy alfabetycznie („Bez grupy” na końcu), linki w grupie alfabetycznie po nazwie. */
export function groupLinks(list) {
  const m = new Map(), label = new Map();   // grupy bez względu na wielkość liter i polskie znaki („Normy” = „normy”) – nazwa z pierwszego linku
  for (const x of list) {
    const g = String(x.g ?? '').trim() || NO_GROUP, k = fold(g);
    if (!label.has(k)) label.set(k, g);
    const name = label.get(k); if (!m.has(name)) m.set(name, []); m.get(name).push(x);
  }
  const cmp = (a, b) => a.localeCompare(b, 'pl', { sensitivity: 'base' });
  for (const v of m.values()) v.sort((a, b) => cmp(String(a.n), String(b.n)));
  return [...m.entries()].sort(([a], [b]) => (a === NO_GROUP) - (b === NO_GROUP) || cmp(a, b));
}

/** Nazwy istniejących grup (podpowiedzi w polu „Grupa”). */
export function groupNames(list) {
  const m = new Map(); for (const x of list) { const g = String(x.g ?? '').trim(); if (g && !m.has(fold(g))) m.set(fold(g), g); }
  return [...m.values()].sort((a, b) => a.localeCompare(b, 'pl'));
}

/** Kolor ikony z nazwy hosta (stały dla danej strony, pastelowy). */
export function hueOf(s) {
  let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360}, 55%, 42%)`;
}
