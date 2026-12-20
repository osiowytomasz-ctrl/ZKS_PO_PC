// Zamówienia do stanu minimalnego z uwzględnieniem opakowań i produkty wycofane („nie kupujemy”) – karta PSWT w bazie.
// Płytki frezarskie kupuje się w pudełkach: ma być 40, jest 35 → w porządku (brak 5 < pudełko 10); jest 30 → dodaj 1 pudełko. Tokarskie (i reszta) – na sztuki: ma być 10, jest 9 → dodaj 1.
// Pola wpisu PSWT (tylko w bazie): pk – sztuk w opakowaniu (puste: płytka frezarska 10, reszta 1), wyc – wycofany (nie kupujemy, to ostatnie sztuki). Testy: test/pswt-order.test.js.
import { CUT_LETTERS } from './pswtLayout.js';

const lower = (s) => String(s ?? '').trim().toLowerCase();
const num = (x) => { if (typeof x === 'number') return x; const t = String(x ?? '').trim().replace(/\s+/g, '').replace(',', '.'); return t === '' ? null : Number.isFinite(Number(t)) ? Number(t) : null; };
export const MILL_PACK = 10;   // domyślnie sztuk w pudełku płytek frezarskich

/** Kody płytek (małe litery) używanych w narzędziach frezarskich (grupa D = „fre”): ply1–ply10. */
export function millingInserts(entries) {
  const out = new Set();
  for (const e of entries || []) { const v = e.v || {}; if (lower(v.D) !== 'fre') continue; for (const c of CUT_LETTERS) { const k = lower(v[c]); if (k) out.add(k); } }
  return out;
}
/** Sztuk w opakowaniu: wpisane (pk) albo domyślne – płytka frezarska 10, reszta 1. { pack, auto } */
export function packOf(entry, milling) {
  const pk = num(entry && entry.pk);
  if (pk != null && pk >= 1) return { pack: Math.round(pk), auto: false };
  return { pack: milling && milling.has(lower(((entry && entry.v) || {}).B)) ? MILL_PACK : 1, auto: true };
}
/** Czy produkt jest wycofany (nie kupujemy). */
export const isRetired = (entry) => !!String((entry && entry.wyc) ?? '').trim();

/**
 * Ile zamówić: [min] – stan minimalny (AN), [stock] – stan (AQ), [pack] – sztuk w opakowaniu, [retired] – nie kupujemy.
 * Wynik: { missing – brak do minimum, packs – opakowań, qty – sztuk do zamówienia, text }.
 * Opakowania: tylko pełne (brak mniejszy niż opakowanie – w porządku).
 */
export function orderQty(min, stock, pack = 1, retired = false) {
  const m = num(min), s = num(stock) ?? 0, p = Math.max(1, Math.round(num(pack) || 1));
  const missing = m && m > s ? Math.round((m - s) * 1000) / 1000 : 0;
  if (retired) return { missing, packs: 0, qty: 0, text: missing ? 'nie kupujemy' : '' };
  if (!missing) return { missing: 0, packs: 0, qty: 0, text: '' };
  if (p > 1) { const packs = Math.floor(missing / p); return { missing, packs, qty: packs * p, text: packs ? `${packs} op. (${packs * p} szt.)` : `w porządku (brak ${missing} < op. ${p})` }; }
  const qty = Math.ceil(missing); return { missing, packs: qty, qty, text: `${qty} szt.` };
}
