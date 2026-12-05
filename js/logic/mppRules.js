// Reguły kolorowania charakterystycznych operacji wg słów kluczowych (np. obróbk, machining, assembly, welding) w Przeglądarce MPP. Czysta logika – test: test/mpp-rules.test.js.
// Reguła: { label, kw: 'słowo1, słowo2', color: '#rrggbb', scope: 'name' | 'res' | 'both', on }. Dopasowanie: fragment tekstu, bez rozróżniania wielkości liter i polskich znaków
// („obróbk” pasuje do „Obróbka zgrubna”, „weld” do „Welding of flange”). Pierwsza pasująca reguła z listy wygrywa (kolejność = priorytet).
export const DEFAULT_RULES = [
  { label: 'Obróbka', kw: 'obróbk, machin, toczen, frezow, turning, milling, cnc, wierceni, drilling', color: '#4e79a7', scope: 'name', on: true },
  { label: 'Montaż', kw: 'montaż, assembl, asmbly, assy, zespoł', color: '#f28e2b', scope: 'name', on: true },
  { label: 'Spawanie', kw: 'spawan, weld', color: '#e15759', scope: 'name', on: true },
  { label: 'Kontrola', kw: 'kontrol, pomiar, inspect, quality, odbiór', color: '#59a14f', scope: 'name', on: true },
  { label: 'Obróbka cieplna / malowanie', kw: 'cieplna, heat treat, malowan, paint, coating, piaskow', color: '#b07aa1', scope: 'name', on: true },
  { label: 'Wysyłka / transport', kw: 'wysyłk, transport, shipping, delivery, pakowan', color: '#76b7b2', scope: 'name', on: true },
  { label: 'Technologia / programy', kw: 'technolog, programow, engineering, design, rysunk', color: '#edc948', scope: 'name', on: true },
];
export const FILE_PALETTE = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#86bcb6', '#d37295', '#8cd17d'];
export const fileColor = (i) => FILE_PALETTE[((i % FILE_PALETTE.length) + FILE_PALETTE.length) % FILE_PALETTE.length];
export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/gi, 'l').toLowerCase();
const HEX = /^#[0-9a-f]{6}$/i;
/** Czyści zapisane reguły (nieprawidłowe kolory i puste wpisy odpadają). */
export function cleanRules(list) {
  return (Array.isArray(list) ? list : []).map((r) => ({ label: String((r && r.label) || '').slice(0, 60), kw: String((r && r.kw) || '').slice(0, 400), color: HEX.test(r && r.color) ? r.color : '#888888', scope: ['name', 'res', 'both'].includes(r && r.scope) ? r.scope : 'name', on: !r || r.on !== false })).filter((r) => r.kw.trim() || r.label.trim());
}
/** Reguły do dopasowywania: [{ i (indeks w liście), color, label, scope, words: [znormalizowane słowa] }] (tylko włączone i niepuste). */
export function compileRules(rules) {
  const out = [];
  (rules || []).forEach((r, i) => { if (r.on === false) return; const words = String(r.kw || '').split(/[,;\n]/).map((w) => norm(w).trim()).filter(Boolean); if (words.length) out.push({ i, color: r.color, label: r.label || words[0], scope: r.scope || 'name', words }); });
  return out;
}
/** Indeks (w liście reguł) pierwszej reguły pasującej do zadania [row] (name, resourceText) albo -1. */
export function ruleOf(row, compiled) {
  if (!compiled.length) return -1;
  const name = norm(row.name), res = norm(row.resourceText);
  for (const c of compiled) { const text = c.scope === 'res' ? res : c.scope === 'both' ? name + '\u0001' + res : name; for (const w of c.words) if (text.includes(w)) return c.i; }
  return -1;
}
/** Zapisuje w wierszach pole `rule` (indeks reguły albo -1) i zwraca liczności zadań (bez sumarycznych) na regułę: Map(indeks → liczba). */
export function applyRules(rows, rules) {
  const compiled = compileRules(rules), counts = new Map();
  for (const r of rows) { r.rule = r.isProject ? -1 : ruleOf(r, compiled); if (r.rule >= 0 && !r.summary) counts.set(r.rule, (counts.get(r.rule) || 0) + 1); }
  return counts;
}
