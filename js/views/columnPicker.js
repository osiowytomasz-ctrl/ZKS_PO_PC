// Okno „Widoczne kolumny” tabel z arkusza (Produkty, Pomiarowe, Zużycie): przejrzysta lista kolumn z wyszukiwaniem, grupy kolumn jednym kliknięciem
// (✔ wszystkie, ◐ część, ○ żadna) – grupy standardowe z kodu oraz własne zgrupowania użytkownika. Skład grup standardowych też można zmienić
// (przycisk „Przywróć domyślne” cofa), nazwy i skład własnych grup zapisują się osobno dla każdego użytkownika (logic/colGroups.js).
import { h, modal, toast, confirmBox } from '../ui.js';
import { resolveGroups, setGroup, addCustom, removeCustom, resetStandard, loadSaved, storeSaved } from '../logic/colGroups.js';

/** [cols] – kolumny ({ key, title }), [visible] – Set widocznych kluczy, [standard] – grupy standardowe (patrz resolveGroups), [onApply](Set) po „Zastosuj”. */
export function openColumnPicker({ cols, visible, standard = [], storageKey, userKey, onApply }) {
  const checked = new Set(visible);
  let saved = loadSaved(storageKey, userKey);
  let groups = resolveGroups(standard, cols, saved);
  const items = new Map();   // key → { label, box }
  const search = h('input', { type: 'search', placeholder: 'Szukaj kolumny…', class: 'cp-search', oninput: () => filter() });
  const list = h('div', { class: 'cp-list' });
  const chipBox = h('div', { class: 'cp-groups' });
  const count = h('span', { class: 'muted' });

  for (const c of cols) {
    const box = h('input', { type: 'checkbox', checked: checked.has(c.key), onchange: () => { if (box.checked) checked.add(c.key); else checked.delete(c.key); paint(); } });
    const label = h('label', { class: 'cp-item', title: c.title }, box, h('span', {}, c.title));
    items.set(c.key, { label, box, text: c.title.toLowerCase() });
    list.append(label);
  }
  function filter() { const q = search.value.trim().toLowerCase(); for (const it of items.values()) it.label.style.display = !q || it.text.includes(q) ? '' : 'none'; }
  function paint() {
    for (const [k, it] of items) { it.box.checked = checked.has(k); it.label.classList.toggle('on', checked.has(k)); }
    count.textContent = `Zaznaczone: ${checked.size} z ${cols.length}`;
    chipBox.querySelectorAll('button[data-g]').forEach((b) => {
      const g = groups.find((x) => x.id === b.dataset.g); if (!g) return;
      const n = g.keys.filter((k) => checked.has(k)).length;
      b.textContent = `${n === g.keys.length && n ? '✔' : n ? '◐' : '○'} ${g.label}`;
      b.classList.toggle('primary', n === g.keys.length && n > 0);
    });
  }
  function drawChips() {
    chipBox.replaceChildren();
    chipBox.append(h('span', { class: 'muted cp-lbl' }, 'Grupy:'));
    for (const g of groups) {
      if (!g.keys.length) continue;
      chipBox.append(h('button', { class: 'btn small' + (g.parent ? ' cp-sub' : ''), 'data-g': g.id, title: `${g.keys.length} kolumn${g.standard ? (g.customized ? ' · zmieniona grupa standardowa' : ' · grupa standardowa') : ' · Twoja grupa'}`,
        onclick: () => { const all = g.keys.every((k) => checked.has(k)); g.keys.forEach((k) => (all ? checked.delete(k) : checked.add(k))); paint(); } }));
    }
    chipBox.append(h('button', { class: 'btn small', title: 'Zmień skład grup standardowych albo utwórz własne zgrupowania (tylko dla Ciebie)', onclick: () => editGroups() }, '✎ Edytuj grupy…'));
    paint();
  }

  /** Edycja grup: zmiany zapisują się od razu (osobno dla użytkownika). */
  function editGroups() {
    let selId = (groups[0] || {}).id || null;
    const left = h('div', { class: 'cp-gl' }), right = h('div', { class: 'cp-gr' });
    const refresh = () => { groups = resolveGroups(standard, cols, saved); storeSaved(storageKey, userKey, saved); drawLeft(); drawRight(); drawChips(); };
    const cur = () => groups.find((g) => g.id === selId) || null;
    function drawLeft() {
      left.replaceChildren(
        ...groups.map((g) => h('button', { class: 'btn small cp-g' + (g.id === selId ? ' primary' : '') + (g.parent ? ' cp-sub' : ''), onclick: () => { selId = g.id; drawLeft(); drawRight(); } },
          `${g.label} (${g.keys.length})${g.standard ? (g.customized ? ' ✎' : '') : ' ★'}`)),
        h('button', { class: 'btn small', style: { marginTop: '8px' }, onclick: () => { const r = addCustom(saved, 'Nowa grupa', [...checked]); saved = r.saved; selId = r.id; refresh(); } }, '＋ Nowa grupa (z zaznaczonych kolumn)'));
    }
    function drawRight() {
      const g = cur();
      if (!g) { right.replaceChildren(h('p', { class: 'muted' }, 'Wybierz grupę po lewej albo dodaj własną.')); return; }
      const name = h('input', { type: 'text', value: g.label, class: 'cp-name', onchange: () => { saved = setGroup(saved, g, { label: name.value, keys: g.keys }); refresh(); } });
      const set = new Set(g.keys);
      const boxes = cols.map((c) => h('label', { class: 'cp-item' + (set.has(c.key) ? ' on' : ''), title: c.title },
        h('input', { type: 'checkbox', checked: set.has(c.key), onchange: (e) => { const next = cols.map((x) => x.key).filter((k) => (k === c.key ? e.target.checked : set.has(k))); saved = setGroup(saved, g, { label: name.value, keys: next }); refresh(); } }), h('span', {}, c.title)));
      const btns = h('div', { class: 'cp-gb' },
        h('button', { class: 'btn small', title: 'Skład grupy = kolumny zaznaczone w oknie „Widoczne kolumny”', onclick: () => { saved = setGroup(saved, g, { label: name.value, keys: [...checked].filter((k) => items.has(k)) }); refresh(); } }, 'Użyj kolumn zaznaczonych w oknie'),
        g.standard ? h('button', { class: 'btn small', disabled: !g.customized, onclick: () => { saved = resetStandard(saved, g.id); refresh(); } }, 'Przywróć domyślne')
          : h('button', { class: 'btn small danger', onclick: async () => { if (await confirmBox('Usunąć grupę', `Usunąć Twoją grupę „${g.label}”?`, 'Usuń')) { saved = removeCustom(saved, g.id); selId = (resolveGroups(standard, cols, saved)[0] || {}).id || null; refresh(); } } }, 'Usuń grupę'));
      right.replaceChildren(h('label', { class: 'cp-nl' }, h('span', {}, g.standard ? 'Nazwa grupy standardowej' : 'Nazwa Twojej grupy'), name), btns, h('div', { class: 'cp-list cp-list-s' }, ...boxes));
    }
    drawLeft(); drawRight();
    const m = modal('Grupy kolumn', h('div', { class: 'cp-ed' }, h('p', { class: 'muted cp-note' }, 'Ustawienia grup są zapisywane osobno dla każdego użytkownika (na tym komputerze). ✎ – zmieniona grupa standardowa, ★ – Twoja grupa.'),
      h('div', { class: 'cp-cols' }, left, right), h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => m.close() }, 'Gotowe'))), { wide: true, sticky: true });
  }

  const body = h('div', { class: 'colpick' },
    h('div', { class: 'cp-tools' }, search, h('button', { class: 'btn small', onclick: () => { cols.forEach((c) => checked.add(c.key)); paint(); } }, 'Wszystkie'),
      h('button', { class: 'btn small', onclick: () => { checked.clear(); paint(); } }, 'Żadne'),
      h('button', { class: 'btn small', onclick: () => { cols.forEach((c) => (checked.has(c.key) ? checked.delete(c.key) : checked.add(c.key))); paint(); } }, 'Odwróć'), count),
    chipBox, list,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'),
      h('button', { class: 'btn primary', onclick: () => { if (!checked.size) { toast('Zaznacz co najmniej jedną kolumnę.', true); return; } onApply(new Set(checked)); m.close(); } }, 'Zastosuj')));
  const m = modal('Widoczne kolumny', body, { wide: true });
  drawChips();
}
