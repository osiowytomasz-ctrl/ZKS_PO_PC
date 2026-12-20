// Narzędziownia → Kartoteka pracownika: narzędzia na stałe na stanie pracownika (elektronarzędzia, ręczne, pomocnicze, pomiarowe – nie narzędzia skrawające obróbcze).
// Firestore: tr_kart/{klucz pracownika} = { name, items: { id: pozycja } }; pozycja = { cat, name, inv (nr ewidencyjny / seryjny), qty, at (wydano, rrrr-mm-dd), by (wydał),
// note, ret (zwrócono, rrrr-mm-dd – pusta = na stanie), retBy, upd }. Zwrócone zostają w historii kartoteki. Czyste funkcje – testy: test/kartoteka.test.js.

export const CATEGORIES = [
  { id: 'elektro', label: 'Elektronarzędzie' },
  { id: 'reczne', label: 'Narzędzie ręczne' },
  { id: 'pomocnicze', label: 'Narzędzie pomocnicze' },
  { id: 'pomiarowe', label: 'Narzędzie pomiarowe' },
];
export const catLabel = (id) => (CATEGORIES.find((c) => c.id === id) || { label: id || '—' }).label;
export const MAX_TEXT = 200;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Klucz dokumentu pracownika: nazwisko i imię małymi literami, bez polskich znaków i znaków niedozwolonych w id dokumentu. */
export function personKey(name) {
  const k = String(name ?? '').trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return k.slice(0, 120);
}

/** Pozycja z formularza → { item } albo { error }. [today] – „rrrr-mm-dd” (domyślna data wydania). */
export function makeItem(f, by, today, now = Date.now()) {
  const name = String((f && f.name) ?? '').trim().slice(0, MAX_TEXT);
  if (!name) return { error: 'Podaj nazwę narzędzia.' };
  const cat = String((f && f.cat) ?? '');
  if (!CATEGORIES.some((c) => c.id === cat)) return { error: 'Wybierz rodzaj narzędzia.' };
  const q = Number(String((f && f.qty) ?? '1').replace(',', '.') || 1);
  if (!Number.isFinite(q) || q <= 0 || q > 10000) return { error: 'Ilość musi być większa od zera.' };
  const at = String((f && f.at) ?? '').trim() || today;
  if (!ISO.test(at)) return { error: 'Data wydania w formacie rrrr-mm-dd.' };
  return { item: { cat, name, inv: String((f && f.inv) ?? '').trim().slice(0, 80), qty: q, at, by: String(by ?? '').trim(), note: String((f && f.note) ?? '').trim().slice(0, MAX_TEXT), ret: '', retBy: '', upd: now } };
}

/** Identyfikator nowej pozycji. */
export const newId = (now = Date.now()) => `${String(now).padStart(13, '0')}_${Math.floor(Math.random() * 1e5)}`;

/** Pozycje dokumentu jako lista { id, … }: na stanie (rodzaj, nazwa) albo zwrócone (od ostatnio zwróconych). */
export function itemsOf(doc, { returned = false } = {}) {
  const all = Object.entries((doc && doc.items) || {}).filter(([, v]) => v && v.name).map(([id, v]) => ({ id, ...v }));
  if (returned) return all.filter((x) => x.ret).sort((a, b) => (a.ret < b.ret ? 1 : a.ret > b.ret ? -1 : 0));
  const order = (c) => { const i = CATEGORIES.findIndex((x) => x.id === c); return i < 0 ? 99 : i; };
  return all.filter((x) => !x.ret).sort((a, b) => order(a.cat) - order(b.cat) || a.name.localeCompare(b.name, 'pl', { numeric: true }) || String(a.at).localeCompare(String(b.at)));
}

/** Liczba pozycji na stanie (sztuki) i według rodzaju. */
export function summary(doc) {
  const list = itemsOf(doc), byCat = {};
  for (const x of list) byCat[x.cat] = (byCat[x.cat] || 0) + Number(x.qty || 0);
  return { positions: list.length, pieces: list.reduce((s, x) => s + Number(x.qty || 0), 0), byCat };
}

/**
 * Lista pracowników do wyboru: z Grafiku ([people] – nazwiska) i z kartotek ([docs] – Map klucz → dokument), bez powtórzeń, alfabetycznie;
 * { key, name, count (pozycji na stanie), inGrafik }.
 */
export function workerList(people, docs) {
  const out = new Map();
  for (const n of people || []) { const name = String(n ?? '').trim(), key = personKey(name); if (key && !out.has(key)) out.set(key, { key, name, count: 0, inGrafik: true }); }
  for (const [key, d] of docs || new Map()) {
    const cnt = itemsOf(d).length, cur = out.get(key);
    if (cur) cur.count = cnt; else if (d && d.name) out.set(key, { key, name: d.name, count: cnt, inGrafik: false });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}

/** Szukanie narzędzia u wszystkich: pozycje na stanie, których nazwa / nr ewidencyjny / uwagi zawierają [q]; { key, worker, item }. */
export function findTool(docs, q) {
  const t = String(q ?? '').trim().toLowerCase(); if (!t) return [];
  const out = [];
  for (const [key, d] of docs || new Map()) for (const it of itemsOf(d)) if ([it.name, it.inv, it.note].some((v) => String(v || '').toLowerCase().includes(t))) out.push({ key, worker: d.name || key, item: it });
  return out.sort((a, b) => a.worker.localeCompare(b.worker, 'pl'));
}

/** „rrrr-mm-dd” → „dd.mm.rrrr”. */
export const plDate = (iso) => (ISO.test(String(iso || '')) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : String(iso || ''));
