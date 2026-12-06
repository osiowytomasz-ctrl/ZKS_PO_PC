// Ustawienia → „Połączenia z arkuszem Google” (tylko GOD): przegląd, które części programu pracują jeszcze na arkuszu, jednym przyciskiem „Odłącz arkusz”
// (wszystkie rejestry → „Tylko baza”, po sprawdzeniu, że baza ma dane) oraz „Wyeksportuj wszystko do arkusza” (na polecenie). Dalej arkusz łączy się wyłącznie przyciskami Import/Eksport.
import { h, clear, toast, api, confirmBox } from '../ui.js';
import { MODES, LABELS, getMode, setMode } from '../migrationStore.js';
import { loadRegMeta } from '../regStore.js';
import { firebase } from '../fb.js';
import { openUsersMigration } from './usersMigration.js';

const DOMAINS = ['zn', 'zp', 'zwg', 'zakupy', 'n', 'pswt', 'bn'];
const EXPORT_KEY = { zn: 'ZN', zp: 'ZP', zwg: 'ZWG', zakupy: 'ZAKUPY', n: 'N', pswt: 'PSWT', bn: 'BN' };

/** Liczba wpisów rejestru w bazie (0 – brak danych, więc przełączenie na „Tylko baza” pokazałoby puste widoki). */
async function dbCount(domain) {
  try { const m = await loadRegMeta(domain); return Number(m.count) || (Number(m.next) > 1 ? Number(m.next) - 1 : 0); } catch { return 0; }
}

export function sheetLinksPanel(ctx) {
  const user = (ctx.user && (ctx.user.name || ctx.user.email)) || '';
  const box = h('div', { style: { marginTop: '12px' } });
  const tbl = h('div', {}), status = h('div', { class: 'muted', style: { fontSize: '12px', margin: '4px 0' } });
  async function draw() {
    clear(tbl); tbl.append(h('div', { class: 'muted' }, 'Sprawdzanie trybów i danych w bazie…'));
    const rows = await Promise.all(DOMAINS.map(async (d) => ({ d, mode: await getMode(d, true), n: await dbCount(d) })));
    let ndN = 0; try { const { sdk, db } = await firebase(); const m = await sdk.getDoc(sdk.doc(db, 'nd_meta', 'main')); ndN = m.exists() ? m.data().count || 0 : 0; } catch { /* brak */ }
    clear(tbl);
    tbl.append(h('table', { class: 't', style: { width: 'auto' } }, h('thead', {}, h('tr', {}, ...['Część programu', 'Tryb', 'Wpisów w bazie', 'Połączenie z arkuszem'].map((x) => h('th', {}, x)))),
      h('tbody', {}, ...rows.map((r) => h('tr', {}, h('td', { class: 'left' }, LABELS[r.d] || r.d), h('td', { class: 'left', style: { color: r.mode === 'db' ? '#1b5e20' : '#c62828', fontWeight: 600 } }, MODES[r.mode]), h('td', {}, String(r.n)),
        h('td', { class: 'left' }, r.mode === 'db' ? 'tylko na polecenie (import / eksport)' : 'AUTOMATYCZNE (czyta/zapisuje arkusz)')))
        .concat([h('tr', {}, h('td', { class: 'left' }, 'Kontury narzędzi (nd_*)'), h('td', { class: 'left' }, 'Tylko baza'), h('td', {}, String(ndN)), h('td', { class: 'left' }, 'tylko na polecenie (Narzędziownia → Kontury w Ustawieniach)'))]))));
    const blockers = rows.filter((r) => r.mode !== 'db' && r.n === 0);
    status.textContent = rows.every((r) => r.mode === 'db') ? '✔ Wszystkie rejestry pracują na bazie.' : blockers.length ? `Nie można odłączyć: brak danych w bazie dla: ${blockers.map((r) => LABELS[r.d]).join(', ')} – najpierw zaimportuj je z arkusza (okno „Migracja” w danym module).` : 'Gotowe do odłączenia – baza ma dane wszystkich rejestrów.';
    off.disabled = rows.every((r) => r.mode === 'db') || blockers.length > 0; box._rows = rows;
  }
  const off = h('button', { class: 'btn primary', onclick: async () => {
    const todo = (box._rows || []).filter((r) => r.mode !== 'db');
    if (!todo.length) return;
    if (!(await confirmBox('Odłączyć arkusz?', `Rejestry: ${todo.map((r) => LABELS[r.d]).join(', ')} przejdą na „Tylko baza” u WSZYSTKICH użytkowników (PC i Android) – od teraz program nie czyta ani nie zapisuje w tych kartach arkusza.\n\nArkusz zaktualizujesz przyciskiem eksportu. Wycofanie: ustawienie trybu „Arkusz” w oknie Migracja danego modułu.`, 'Odłącz arkusz'))) return;
    off.disabled = true;
    try { for (const r of todo) await setMode(r.d, 'db', user); toast('Arkusz odłączony: rejestry pracują tylko na bazie.'); } catch (e) { toast('Nie zapisano trybu: ' + (e.message || e), true); }
    draw();
  } }, 'Odłącz arkusz (wszystkie rejestry → Tylko baza)');
  const exp = h('button', { class: 'btn', onclick: async () => {
    if (!(await confirmBox('Eksport do arkusza', 'Wpisać dane wszystkich rejestrów z bazy do kart w arkuszu (tylko komórki bez formuł)? Może potrwać kilka minut.', 'Eksportuj'))) return;
    exp.disabled = true; status.textContent = 'Eksport do arkusza…';
    try { const r = await api('exportToSheet', ['ALL'], { timeoutMs: 540000 }); status.textContent = ((r && r.results) || []).map((x) => `${x.card}: ${x.written ?? '?'} kom.`).join(' · ') || 'Gotowe.'; } catch (e) { toast('Eksport: ' + (e.message || e), true); }
    exp.disabled = false;
  } }, 'Eksportuj wszystko do arkusza');
  box.append(h('h3', {}, 'Połączenia z arkuszem Google'), h('p', { class: 'muted', style: { margin: '2px 0' } }, 'Arkusz powinien łączyć się z programem wyłącznie na polecenie (przyciski Import / Eksport). Poniżej widać, co jeszcze pracuje na arkuszu automatycznie.'),
    tbl, status, h('div', { class: 'row', style: { gap: '8px' } }, off, exp, h('button', { class: 'btn', onclick: () => openUsersMigration() }, '⇄ Migracja użytkowników'), h('button', { class: 'btn small', onclick: draw }, '⟳ Odśwież')));
  draw();
  return box;
}
