// Narzędzia scalone (trwale złączone, „zapieczone”) – ToolBuilder i ToolTrack traktują je jak jeden komponent.
// Przy narzędziu w bazie PSWT: fi – kod narzędzia scalonego na WEJŚCIU (strona wrzeciona, mocowanie Ms – kolumna M; np. frez → oprawka),
// fo – kod narzędzia scalonego na WYJŚCIU (strona narzędzia skrawającego, mocowanie Mk – kolumna N; np. stożek → redukcja). Redukcja może mieć oba.
// Łańcuch w kolejności ToolBuildera: od narzędzia skrawającego (pierwsze) do stożka (ostatnie) – jak „wybrane” w ToolBuilderze.
// Wspólne z Androidem (ui/builder/FusedLogic.kt – te same przypadki testów).

const norm = (t) => String(t ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Łańcuchy scalonych narzędzi z listy [tools] ({ productCode, fusedIn, fusedOut }). Krawędź a → b: b jest za a (bliżej wrzeciona).
 * Zwraca { next: Map, prev: Map, chainOf: Map(kod → [kody łańcucha]), conflicts: [tekst] } – tylko kody istniejące w [tools].
 */
export function fusedChains(tools) {
  const known = new Set((tools || []).map((t) => norm(t.productCode)).filter(Boolean));
  const next = new Map(), prev = new Map(), conflicts = [];
  const add = (a, b) => {
    if (!a || !b || a === b || !known.has(a) || !known.has(b)) return;
    if (next.get(a) === b) return;
    if (next.has(a) || prev.has(b)) { conflicts.push(`${a.toUpperCase()} ↔ ${b.toUpperCase()}: narzędzie ma już inne scalenie po tej stronie`); return; }
    next.set(a, b); prev.set(b, a);
  };
  for (const t of tools || []) {
    const c = norm(t.productCode);
    if (t.fusedIn) add(c, norm(t.fusedIn));
    if (t.fusedOut) add(norm(t.fusedOut), c);
  }
  const chainOf = new Map();
  for (const c of new Set([...next.keys(), ...prev.keys()])) {
    if (chainOf.has(c)) continue;
    let head = c; const seen = new Set([head]);
    while (prev.has(head) && !seen.has(prev.get(head))) { head = prev.get(head); seen.add(head); }
    const chain = [head], walk = new Set([head]);
    let x = head;
    while (next.has(x) && !walk.has(next.get(x))) { x = next.get(x); chain.push(x); walk.add(x); }
    for (const k of chain) chainOf.set(k, chain);
  }
  return { next, prev, chainOf, conflicts };
}

/** Czy narzędzie jest dalszą częścią scalonego kompletu (nie pierwszym elementem) – ToolBuilder go nie pokazuje osobno. */
export const isFusedTail = (F, code) => !!(F && F.prev.has(norm(code)));
/** Kody kompletu, do którego należy narzędzie (od narzędzia skrawającego do stożka); samo narzędzie – [kod]. */
export const fusedSet = (F, code) => (F && F.chainOf.get(norm(code))) || [norm(code)];
/** Opis kompletu: „FA025 + OPR12 + SK40”. */
export const fusedLabel = (F, code) => fusedSet(F, code).map((c) => c.toUpperCase()).join(' + ');

/** Mapa narzędzi po kodzie znormalizowanym (małe litery, pojedyncze spacje) – do expandFused. */
export const byNormCode = (tools) => new Map((tools || []).map((t) => [norm(t.productCode), t]));
/** Narzędzia kompletu (obiekty z [byCode] – Map kod → narzędzie; klucze dowolnej wielkości liter), w kolejności ToolBuildera; brakujące pominięte. */
export function expandFused(F, tool, byCode) {
  const set = fusedSet(F, tool.productCode);
  if (set.length < 2) return [tool];
  let m = byCode;
  if (set.some((c) => !m.has(c))) m = new Map([...byCode.values()].map((t) => [norm(t.productCode), t]));
  return set.map((c) => m.get(c)).filter(Boolean);
}
/** Czy narzędzie należy do scalonego kompletu (co najmniej dwa elementy). */
export const isFused = (F, code) => fusedSet(F, code).length > 1;
/** Pola scalenia z bazy ([map]: kod → { fi, fo }) dopisane do narzędzi katalogu z arkusza (tryb PSWT „równolegle”). Zmienia [tools] w miejscu. */
export function attachFused(tools, map) {
  for (const t of tools || []) { const x = map.get(norm(t.productCode)); t.fusedIn = x ? norm(x.fi) : (t.fusedIn || ''); t.fusedOut = x ? norm(x.fo) : (t.fusedOut || ''); }
  return tools;
}

/** Usunięcie od pozycji [i] w wybranych: cofnięcie na początek kompletu scalonego (komplet zawsze w całości). */
export function fusedRemoveIndex(F, selected, i) {
  let k = i;
  while (k > 0 && F && F.prev.get(norm(selected[k].productCode)) === norm(selected[k - 1].productCode)) k--;
  return k;
}

/**
 * Kontrola pól edytora: [tool] – narzędzie, [fi] / [fo] – kody scalone na wejściu / wyjściu, [byCode] – Map kod → narzędzie.
 * Zwraca { errors: [], warnings: [] } – błąd: nie ma kodu, to samo narzędzie, to samo po obu stronach; ostrzeżenie: mocowania nie pasują.
 */
export function checkFused(tool, fi, fo, byCode) {
  const errors = [], warnings = [], me = norm(tool.productCode);
  const one = (code, side) => {
    const c = norm(code); if (!c) return;
    if (c === me) { errors.push(`Scalone na ${side}: to samo narzędzie.`); return; }
    const t = byCode.get(c);
    if (!t) { errors.push(`Scalone na ${side}: nie ma narzędzia ${code} w katalogu.`); return; }
    if (side === 'wejściu' && norm(t.columnN) !== norm(tool.columnM)) warnings.push(`${c.toUpperCase()} – mocowanie na wyjściu (Mk „${t.columnN || '—'}”) nie pasuje do wejścia tego narzędzia (Ms „${tool.columnM || '—'}”).`);
    if (side === 'wyjściu' && norm(t.columnM) !== norm(tool.columnN)) warnings.push(`${c.toUpperCase()} – mocowanie na wejściu (Ms „${t.columnM || '—'}”) nie pasuje do wyjścia tego narzędzia (Mk „${tool.columnN || '—'}”).`);
  };
  one(fi, 'wejściu'); one(fo, 'wyjściu');
  if (norm(fi) && norm(fi) === norm(fo)) errors.push('To samo narzędzie po obu stronach.');
  return { errors, warnings };
}

/**
 * Które strony pokazać w edytorze: narzędzie skrawające (frez) – tylko wejście; stożek (oprawka, do której wejścia nic nie pasuje) – tylko wyjście;
 * redukcja / przedłużka / oprawka – obie. [type] – typ narzędzia (logic/toolParts.js), [tools] – katalog.
 */
export function fusedSides(tool, type, tools) {
  const holder = type === 'holder' || type === 'holder0';
  if (!holder) return { input: true, output: false };
  const m = norm(tool.columnM);
  const cone = !m || !(tools || []).some((t) => norm(t.columnN) === m && norm(t.productCode) !== norm(tool.productCode));
  return { input: !cone, output: true };
}

/** Zmiany wpisów PSWT przy zapisie scalenia [code]: własne fi/fo i druga strona (symetrycznie: A.fi = B ⇔ B.fo = A). [cur] – Map kod → { fi, fo } (stan w bazie). Zwraca Map kod → { fi?, fo? }. */
export function fusedWrites(code, fi, fo, cur) {
  const me = norm(code), out = new Map();
  const set = (c, k, v) => { if (!c) return; const o = out.get(c) || {}; o[k] = v; out.set(c, o); };
  const was = cur.get(me) || {}, oldFi = norm(was.fi), oldFo = norm(was.fo), newFi = norm(fi), newFo = norm(fo);
  set(me, 'fi', newFi); set(me, 'fo', newFo);
  if (oldFi && oldFi !== newFi && norm((cur.get(oldFi) || {}).fo) === me) set(oldFi, 'fo', '');
  if (oldFo && oldFo !== newFo && norm((cur.get(oldFo) || {}).fi) === me) set(oldFo, 'fi', '');
  if (newFi) { const x = norm((cur.get(newFi) || {}).fo); if (x && x !== me && norm((cur.get(x) || {}).fi) === newFi) set(x, 'fi', ''); set(newFi, 'fo', me); }   // przejęcie: stare scalenie tamtej strony znika
  if (newFo) { const x = norm((cur.get(newFo) || {}).fi); if (x && x !== me && norm((cur.get(x) || {}).fo) === newFo) set(x, 'fo', ''); set(newFo, 'fi', me); }
  return out;
}
