// Indywidualna lista zadań (okno statusu → „Zadania” i panel „Moje zadania” na Tablicy): zadania własne i zlecone innym osobom, ze statusem.
// Firestore: my_tasks/{id} = { owner: uid wykonawcy, ownerName, from: uid zlecającego, fromName, x: treść, s: status, due: 'rrrr-mm-dd' | '', ts: utworzenie (ms), upd: zmiana (ms), updBy: kto zmienił }.
// Czyste funkcje – testy: test/my-tasks.test.js (Android: ui/chat/MyTasksLogic.kt – te same zasady).

export const MAX_TEXT = 1000;   // treść wielowierszowa
/** Statusy zadania: id → { label, color, active } (aktywne – liczone i pokazywane na górze). */
export const STATUSES = [
  { id: 'todo', label: 'Do zrobienia', color: '#1565c0', active: true },
  { id: 'doing', label: 'W toku', color: '#ef6c00', active: true },
  { id: 'hold', label: 'Wstrzymane', color: '#6d4c41', active: true },
  { id: 'done', label: 'Zrobione', color: '#2e7d32', active: false },
  { id: 'cancel', label: 'Anulowane', color: '#757575', active: false },
];
export const statusOf = (id) => STATUSES.find((s) => s.id === id) || STATUSES[0];
export const isActive = (t) => statusOf(t && t.s).active;

/** Nowe zadanie: { task } albo { error }. [owner] – { uid, name } wykonawcy (domyślnie ja). */
export function makeTask({ text, due = '', me, owner = null }, now = Date.now()) {
  const x = String(text ?? '').trim().slice(0, MAX_TEXT);
  if (!x) return { error: 'Wpisz treść zadania.' };
  const d = String(due ?? '').trim();
  if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return { error: 'Termin w formacie rrrr-mm-dd.' };
  if (!me || !me.uid) return { error: 'Brak połączenia z bazą (zaloguj się ponownie).' };
  const o = owner && owner.uid ? owner : me;
  return { task: { owner: String(o.uid), ownerName: String(o.name ?? '').trim(), from: String(me.uid), fromName: String(me.name ?? '').trim(), x, s: 'todo', due: d, ts: now, upd: now, updBy: String(me.name ?? '').trim() } };
}

/** Zmiana statusu: pola do zapisania. */
export const statusPatch = (s, who, now = Date.now()) => ({ s: statusOf(s).id, upd: now, updBy: String(who ?? '').trim() });

/**
 * Kolejność na liście: najpierw aktywne, wśród nich z terminem (najbliższy pierwszy, rrrr-mm-dd), potem bez terminu od najnowszych;
 * zakończone (zrobione, anulowane) na końcu, od ostatnio zmienionych.
 */
export function sortTasks(list) {
  return [...(list || [])].sort((a, b) => {
    const aa = isActive(a), ba = isActive(b);
    if (aa !== ba) return aa ? -1 : 1;
    if (!aa) return Number(b.upd || 0) - Number(a.upd || 0);
    const ad = a.due || '', bd = b.due || '';
    if (ad && bd && ad !== bd) return ad < bd ? -1 : 1;
    if (!!ad !== !!bd) return ad ? -1 : 1;
    return Number(b.ts || 0) - Number(a.ts || 0);
  });
}

/** Podział na „moje” (wykonuję ja) i „zlecone innym” (zleciłem komuś innemu). */
export function split(list, myUid) {
  const mine = [], given = [];
  for (const t of list || []) { if (t.owner === myUid) mine.push(t); else if (t.from === myUid) given.push(t); }
  return { mine: sortTasks(mine), given: sortTasks(given) };
}

/** Termin: „dziś”, „jutro”, „po terminie (3 dni)” albo „dd.mm.rrrr”; [late] – po terminie i nadal aktywne. */
export function dueText(t, today) {
  const d = t && t.due; if (!d) return { text: '', late: false };
  const utc = (s) => { const [y, m, dd] = String(s).split('-').map(Number); return Date.UTC(y, m - 1, dd); };
  const days = Math.round((utc(d) - utc(today)) / 86400000);
  const active = isActive(t);
  if (active && days < 0) return { text: `po terminie (${-days} ${-days === 1 ? 'dzień' : 'dni'})`, late: true };
  if (days === 0) return { text: 'dziś', late: false };
  if (days === 1) return { text: 'jutro', late: false };
  const [y, m, dd] = d.split('-'); return { text: `${dd}.${m}.${y}`, late: false };
}

/** Zdarzenia do powiadomień po zmianie listy: nowe zadania od innych i zmiany statusu zadań, które zleciłem. */
export function changes(prev, next, myUid) {
  const out = [], before = new Map((prev || []).map((t) => [t.id, t]));
  for (const t of next || []) {
    const p = before.get(t.id);
    if (!p) { if (t.owner === myUid && t.from !== myUid) out.push({ kind: 'new', task: t }); continue; }
    if (p.s !== t.s && t.from === myUid && t.owner !== myUid) out.push({ kind: 'status', task: t });
  }
  return out;
}

/** Liczba aktywnych zadań, które wykonuję. */
export const activeCount = (list, myUid) => (list || []).filter((t) => t.owner === myUid && isActive(t)).length;

/** Układ Tablicy (personalizacja): sekcje w kolejności i ukryte. Nieznane pomijane, brakujące dopisywane na końcu. */
export const BOARD_SECTIONS = [
  { id: 'mine', label: 'Moje zadania' },
  { id: 'info', label: 'Tablica informacyjna (karty i zdarzenia)' },
  { id: 'tasks', label: 'Lista zadań (wspólna)' },
];
export function boardLayout(saved) {
  const ids = BOARD_SECTIONS.map((s) => s.id);
  const order = [...new Set([...((saved && saved.order) || []).filter((x) => ids.includes(x)), ...ids])];
  const hidden = ((saved && saved.hidden) || []).filter((x) => ids.includes(x));
  return { order, hidden };
}
/** Przesunięcie sekcji [id] o [dir] (−1 w górę, +1 w dół). */
export function moveSection(layout, id, dir) {
  const order = [...layout.order], i = order.indexOf(id), j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return layout;
  [order[i], order[j]] = [order[j], order[i]];
  return { ...layout, order };
}
