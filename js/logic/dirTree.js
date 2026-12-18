// Lista plików znalezionych w katalogu (przeglądarka MPP → „Szukaj w lokalizacji”) jako tabela katalogów: kolumna 1 – katalog 1. poziomu, kolumna 2 – następny…,
// nazwa katalogu tylko przy pierwszym wierszu, w którym się pojawia; plik w kolumnie zaraz za swoim katalogiem. Czyste funkcje (testy: test/dir-tree.test.js).

const cmp = (a, b) => String(a).localeCompare(String(b), 'pl', { numeric: true, sensitivity: 'base' });
const keyOf = (dirs) => dirs.join('/');

/** Porządek: katalog po katalogu (pliki katalogu przed jego podkatalogami), w katalogu – nazwy jak w Eksploratorze (numerycznie). */
export function sortFiles(files) {
  return [...files].sort((a, b) => {
    const n = Math.min(a.dirs.length, b.dirs.length);
    for (let i = 0; i < n; i++) { const c = cmp(a.dirs[i], b.dirs[i]); if (c) return c; }
    if (a.dirs.length !== b.dirs.length) return a.dirs.length - b.dirs.length;
    return cmp(a.name, b.name);
  });
}

/**
 * Wiersze tabeli: files – [{ dirs: ['2026', '26-901', 'Harmonogram'], name, … }] (ścieżka względem wybranego katalogu, bez nazwy pliku).
 * Wynik: { depth – najdłuższa ścieżka (liczba kolumn katalogów), rows: [{ file, col – kolumna pliku (= liczba katalogów), cells: [{ name, key, show, count }] }] }.
 * show – nazwa katalogu widoczna (pierwszy wiersz z tym katalogiem); count – ile plików jest w nim (z podkatalogami).
 */
export function treeRows(files) {
  const list = sortFiles(files), count = new Map();
  for (const f of list) for (let i = 1; i <= f.dirs.length; i++) { const k = keyOf(f.dirs.slice(0, i)); count.set(k, (count.get(k) || 0) + 1); }
  let prev = [];
  const rows = list.map((f) => {
    let same = 0; while (same < f.dirs.length && same < prev.length && f.dirs[same] === prev[same]) same++;
    const cells = f.dirs.map((name, i) => { const key = keyOf(f.dirs.slice(0, i + 1)); return { name, key, show: i >= same, count: count.get(key) }; });
    prev = f.dirs;
    return { file: f, col: f.dirs.length, cells };
  });
  return { depth: list.reduce((m, f) => Math.max(m, f.dirs.length), 0), rows };
}

/** Pliki w katalogu [key] (z podkatalogami); '' – wszystkie. */
export const filesUnder = (files, key) => files.filter((f) => !key || keyOf(f.dirs) === key || keyOf(f.dirs).startsWith(key + '/'));

/** Filtr tekstu: wszystkie słowa w ścieżce albo nazwie pliku (bez wielkości liter). */
export function filterFiles(files, q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return files;
  return files.filter((f) => { const s = (f.dirs.join('/') + '/' + f.name).toLowerCase(); return words.every((w) => s.includes(w)); });
}

/** Czy plik jest harmonogramem MS Project ([xml] – także XML MS Project); pomija pliki tymczasowe „~$…”. */
export const isScheduleFile = (name, xml = false) => !/^~\$/.test(name) && (/\.(mpp|mpt)$/i.test(name) || (xml && /\.xml$/i.test(name)));
