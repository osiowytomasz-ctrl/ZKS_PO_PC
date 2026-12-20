// Grupy kolumn tabeli (okno „Widoczne kolumny”): grupy standardowe (z kodu) + własne zgrupowania użytkownika.
// Każdy użytkownik ma własne ustawienia: zmiany składu grup standardowych (nazwa, kolumny) i własne grupy – zapis w localStorage pod kluczem użytkownika.
// Czyste funkcje – testy: test/col-groups.test.js.

/** Pusty zapis: { std: { [id]: { label?, keys? } }, custom: [{ id, label, keys }] }. */
export const emptySaved = () => ({ std: {}, custom: [] });

/**
 * Grupy do pokazania. [standard] – [{ id, label, test(kolumna) → bool, sub?: [{ id, label, test }] }], [columns] – kolumny tabeli ({ key }),
 * [saved] – zapis użytkownika. Wynik: [{ id, label, keys: [klucze kolumn], standard, parent?, customized, defaultKeys? }] – podgrupy po grupie nadrzędnej.
 */
export function resolveGroups(standard, columns, saved) {
  const sv = saved || emptySaved(), known = new Set(columns.map((c) => c.key)), out = [];
  const std = (g, parent) => {
    const defaultKeys = columns.filter((c) => g.test(c)).map((c) => c.key), o = (sv.std || {})[g.id] || {};
    const keys = Array.isArray(o.keys) ? o.keys.filter((k) => known.has(k)) : defaultKeys;
    out.push({ id: g.id, label: o.label || g.label, keys, standard: true, parent: parent || null, customized: !!(o.label || Array.isArray(o.keys)), defaultKeys, defaultLabel: g.label });
    (g.sub || []).forEach((x) => std(x, g.id));
  };
  (standard || []).forEach((g) => std(g, null));
  for (const g of sv.custom || []) out.push({ id: g.id, label: g.label, keys: (g.keys || []).filter((k) => known.has(k)), standard: false, parent: null, customized: true });
  return out.filter((g) => g.keys.length || !g.standard || g.customized);   // standardowa grupa bez kolumn znika, własna (nawet pusta) zostaje
}

/** Nowa wersja zapisu po ustawieniu składu i nazwy grupy [group] (z [resolveGroups]). */
export function setGroup(saved, group, { label, keys }) {
  const sv = clone(saved);
  const lab = String(label == null ? group.label : label).trim() || group.label;
  if (group.standard) {
    const o = {};
    if (lab !== group.defaultLabel) o.label = lab;
    const def = group.defaultKeys || [];
    if (keys.length !== def.length || keys.some((k) => !def.includes(k))) o.keys = [...keys];
    if (Object.keys(o).length) sv.std[group.id] = o; else delete sv.std[group.id];
  } else {
    const g = sv.custom.find((x) => x.id === group.id);
    if (g) { g.label = lab; g.keys = [...keys]; }
  }
  return sv;
}

/** Dodaje własną grupę; zwraca { saved, id }. */
export function addCustom(saved, label, keys = []) {
  const sv = clone(saved);
  let n = sv.custom.length + 1, id;
  do { id = 'u' + n++; } while (sv.custom.some((g) => g.id === id));
  sv.custom.push({ id, label: String(label || 'Nowa grupa').trim() || 'Nowa grupa', keys: [...keys] });
  return { saved: sv, id };
}

export function removeCustom(saved, id) { const sv = clone(saved); sv.custom = sv.custom.filter((g) => g.id !== id); return sv; }
export function resetStandard(saved, id) { const sv = clone(saved); delete sv.std[id]; return sv; }

const clone = (s) => { const x = s || emptySaved(); return { std: { ...(x.std || {}) }, custom: (x.custom || []).map((g) => ({ ...g, keys: [...(g.keys || [])] })) }; };

const key = (storageKey, user) => `zks.colgroups.${storageKey}.${String(user || 'anon').trim().toLowerCase()}`;
export function loadSaved(storageKey, user, storage = globalThis.localStorage) {
  try { const v = JSON.parse(storage.getItem(key(storageKey, user)) || 'null'); return v && typeof v === 'object' ? { std: v.std || {}, custom: Array.isArray(v.custom) ? v.custom : [] } : emptySaved(); } catch { return emptySaved(); }
}
export function storeSaved(storageKey, user, saved, storage = globalThis.localStorage) {
  try { storage.setItem(key(storageKey, user), JSON.stringify(saved)); } catch { /* bez pamięci */ }
}
