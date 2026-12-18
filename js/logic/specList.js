// Szczegółospisy ↔ Lista detali: przy przywołaniu szczegółospisu tabela pozycji pokazuje też detale z Listy detali tego komisu.
// Detal już przypisany (komis, nr rysunku, nr poz.) staje obok swojego wiersza szczegółospisu; nieprzypisany (stare zapisy) – na końcu
// grupy swojego komisu, z pustym wierszem po stronie szczegółospisu.

const n = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * [items] – wiersze szczegółospisu w kolejności tabeli: { key, link, fields: { komis, rysunek, pozycja } } (pozycja domyślna ze strzałki ←, link – stały klucz);
 * [list] – wiersze Listy detali (wyliczone: B komis, D nr rysunku, E nr poz., …). [o.listKey](wiersz listy) – klucz detalu,
 * [o.saved] – Map(klucz detalu → link) zapisanych dopasowań, [o.manual] – Map(klucz wiersza szczegółospisu → klucz detalu) przeciągniętych, niezapisanych
 * (mają pierwszeństwo przed zapisanymi i automatycznymi – ręczna poprawka błędnego dopasowania), [o.reject] – Set kluczy wierszy szczegółospisu
 * odłączonych ręcznie (bez dopasowania automatycznego).
 * Zwraca sloty: { key, ex?, how? } (wiersz szczegółospisu; ex – dopasowany detal, how: 'saved' | 'manual' | 'auto') albo { key: null, ex } (detal bez wiersza).
 */
export function arrangeWithList(items = [], list = [], o = {}) {
  const listKey = o.listKey || ((r) => [r.B, r.D, r.E, r.F].map(n).join('|'));
  const komisy = new Set(items.map((it) => n(it.fields && it.fields.komis)).filter(Boolean));
  const used = new Set(), match = new Map(), how = new Map();
  const pair = (it, r, h) => { used.add(r); match.set(it.key, r); how.set(it.key, h); };
  // 1) przeciągnięte ręcznie, 2) zapisane dopasowania (także detale innego komisu niż domyślny)
  if (o.manual && o.manual.size) {
    const byKey = new Map(list.map((r) => [listKey(r), r]));
    for (const it of items) { const r = byKey.get(o.manual.get(it.key)); if (r && !match.has(it.key) && !used.has(r)) { pair(it, r, 'manual'); komisy.add(n(r.B)); } }
  }
  if (o.saved && o.saved.size) {
    const byLink = new Map(items.map((it) => [it.link, it]));
    for (const r of list) { const l = o.saved.get(listKey(r)), it = l ? byLink.get(l) : null; if (it && !match.has(it.key) && !used.has(r)) { pair(it, r, 'saved'); komisy.add(n(r.B)); } }
  }
  const off = (it) => o.reject && o.reject.has(it.key);
  const pool = list.filter((r) => komisy.has(n(r.B)));
  // 3) automatycznie: komis + nr rysunku + nr poz.; 4) komis + nr rysunku, gdy w liście został tylko jeden taki detal (stare zapisy z innym nr poz.)
  // indeksy detali (kolejność listy) – bez porównywania każdego wiersza szczegółospisu z każdym detalem (baza z wielu lat: dziesiątki tysięcy wierszy)
  const by3 = new Map(), by2 = new Map(), add = (m, k, r) => { const a = m.get(k); if (a) a.push(r); else m.set(k, [r]); };
  for (const r of pool) { const k2 = n(r.B) + '\u0001' + n(r.D); add(by2, k2, r); add(by3, k2 + '\u0001' + n(r.E), r); }
  for (const it of items) {
    const f = it.fields || {}; if (match.has(it.key) || off(it) || !n(f.rysunek)) continue;
    const r = (by3.get(n(f.komis) + '\u0001' + n(f.rysunek) + '\u0001' + n(f.pozycja)) || []).find((x) => !used.has(x));
    if (r) pair(it, r, 'auto');
  }
  for (const it of items) {
    const f = it.fields || {};
    if (match.has(it.key) || off(it) || !n(f.rysunek)) continue;
    const c = (by2.get(n(f.komis) + '\u0001' + n(f.rysunek)) || []).filter((r) => !used.has(r));
    if (c.length === 1) pair(it, c[0], 'auto');
  }
  const lastOf = new Map(); items.forEach((it, i) => lastOf.set(n(it.fields && it.fields.komis), i));
  const rest = new Map();   // komis → nieprzypisane detale (kolejność listy)
  for (const r of pool) if (!used.has(r)) { const k = n(r.B); if (!rest.has(k)) rest.set(k, []); rest.get(k).push(r); }
  const out = [];
  items.forEach((it, i) => {
    out.push(match.has(it.key) ? { key: it.key, link: it.link, ex: match.get(it.key), how: how.get(it.key) } : { key: it.key, link: it.link });
    const k = n(it.fields && it.fields.komis);
    if (lastOf.get(k) === i && rest.has(k)) { for (const r of rest.get(k)) out.push({ key: null, ex: r }); rest.delete(k); }
  });
  for (const rs of rest.values()) for (const r of rs) out.push({ key: null, ex: r });   // komis spoza obecnych wierszy (np. tylko z zapisanych)
  return out;
}

/** Filtr kolumny ←/✓: all | none (bez pozycji) | draft (utworzona pozycja ←) | pair (dopasowane, do zapisu) | saved (zapisane) | blank (detal bez wiersza). */
export const SLOT_FILTERS = [['all', 'Wszystkie'], ['none', '← bez pozycji'], ['draft', '← utworzona pozycja'], ['pair', '✓ dopasowane – do zapisu'], ['saved', '✓ zapisane dopasowania'], ['blank', 'detale bez wiersza (do dopasowania)']];
export function slotKind(slot, hasDraft = () => false) {
  if (!slot.key) return 'blank';
  if (slot.ex) return slot.how === 'saved' ? 'saved' : 'pair';
  return hasDraft(slot.key) ? 'draft' : 'none';
}

/** Status detalu z listy: postęp L (szt zrobione / szt x kpl), zrobione P i zatwierdzenie wypuszczenia [mark]. */
export function detailStatus(r, mark = null) {
  const L = Number(r && r.L) || 0, P = Number(r && r.P) || 0, G = Number(r && r.G);
  const base = L >= 1 ? 'zrobiony' : P > 0 ? 'w toku' : 'nie rozpoczęty';
  return { status: base + (mark ? ' · zatw.' : ''), done: `${P}${Number.isFinite(G) && G ? ' / ' + G : ''}`, pct: `${Math.round(L * 100)}%`, L };
}

/** Pola pozycji ↔ kolumny Listy detali. */
export const LIST_COL = { komis: 'B', rysunek: 'D', pozycja: 'E', komplet: 'F', ilosc: 'G', nazwa: 'C', uwagi: 'O' };
const same = (f, a, b) => (f === 'ilosc' && a !== '' && b !== '' && Number.isFinite(Number(String(a).replace(',', '.'))) ? Number(String(a).replace(',', '.')) === Number(String(b).replace(',', '.')) : a === b);
/**
 * Ponowne przepisanie: różnice między detalem z Listy detali [ex] a polami ze szczegółospisu [fields] – tylko pola z [want] i z niepustą wartością
 * w szczegółospisie. Zwraca { patch, expect, diffs: [{ f, col, from, to }], rekey (zmienia się komis / rysunek / poz. / komplet – klucz detalu i kod QR) }.
 */
export function retransferPatch(ex, fields, want = Object.keys(LIST_COL)) {
  const patch = {}, expect = {}, diffs = [];
  for (const f of want) {
    const col = LIST_COL[f]; if (!col) continue;
    const to = String((fields || {})[f] ?? '').replace(/\s+/g, ' ').trim(), from = String((ex || {})[col] ?? '').trim();
    if (!to || same(f, to, from)) continue;
    patch[col] = to; expect[col] = from; diffs.push({ f, col, from, to });
  }
  return { patch, expect, diffs, rekey: diffs.some((d) => 'BDEF'.includes(d.col)) };
}
