// Archiwum danych (Ustawienia → Pamięć i archiwum, tylko GOD): zapis wybranych zbiorów bazy Firebase do pliku na dysku.
// Nazwa pliku: ZKS-archiwum_<data>_<godzina>_PC-<wersja programu>_<kto zrobił>.json. Archiwum czyta WSZYSTKIE dokumenty wybranych zbiorów
// (liczy się do dziennego limitu odczytów Firebase), dlatego zbiory wybiera się z listy i nic nie jest robione samo.
import { h, toast } from '../ui.js';
import { firebase } from '../fb.js';

/** Zbiory bazy pogrupowane wg modułów: [klucz grupy, nazwa, [zbiory Firestore]]. Pominięte: obecność, komunikator, testy i użytkownicy (nie są danymi roboczymi / klienci ich nie czytają). */
export const ARCHIVE_GROUPS = [
  ['grafik', 'Grafik i Kompetencje', ['gr_meta', 'gr_days', 'gr_codes', 'kp']],
  ['harm', 'Harmonogram', ['harm_ops', 'harm_archive', 'config']],
  ['rej', 'Rejestry Mistrza i Narzędziowni (ZP, ZwG, Zakupy, PSWT, N, BN, płytki, zniszczone)', ['reg_meta', 'reg_zp', 'reg_zwg', 'reg_zakupy', 'reg_zakupy_ar', 'reg_pswt', 'reg_n', 'reg_plk', 'reg_bn', 'zn_entries', 'zn_meta']],
  ['mp', 'Mistrz – tabele z arkusza (mp_*)', ['mp_meta', 'mp_rows', 'mp_marks']],
  ['plan', 'Plan', ['plan_layout', 'plan_meta', 'plan_rows']],
  ['wf', 'Tablica (Workflow) i Skrzynka donosów', ['wf_tasks', 'wf_meta', 'skrzynka', 'skrzynka_punkty', 'swieta_rank']],
  ['nd', 'Narzędziownia – kontury, migawki i karty pomiarowe', ['nd_meta', 'nd_rows', 'snap_meta', 'snap_rows', 'karta', 'karta_draft']],
  ['cfg', 'Ustawienia wspólne (adres API, tryby pracy, tabela uprawnień)', ['app_config']],
];

const pad = (n) => String(n).padStart(2, '0');
/** Nazwa pliku archiwum: data, godzina, program (PC + wersja) i kto zrobił archiwum. Bez znaków niedozwolonych w nazwach plików. */
export function archiveFileName(now, version, who) {
  const d = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
  const clean = (x) => String(x || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return `ZKS-archiwum_${d}_PC-${clean(version) || 'x'}_${clean(who) || 'nieznany'}.json`;
}

/** Czyta cały zbiór i zwraca { idDokumentu: dane }. Znaczniki czasu Firestore zamieniane są na liczby (ms). */
async function readCollection(name) {
  const { sdk, db } = await firebase();
  const snap = await sdk.getDocs(sdk.collection(db, name));
  const out = {};
  snap.forEach((d) => { out[d.id] = d.data(); });
  return out;
}

const replacer = (_k, v) => (v && typeof v === 'object' && typeof v.toMillis === 'function' ? { __ts: v.toMillis() } : v);

/** Panel w Ustawieniach: lista zbiorów do wyboru i przycisk „Zapisz archiwum danych na dysku”. */
export function archivePanel(ctx) {
  const checks = ARCHIVE_GROUPS.map(([key, title, cols]) => {
    const c = h('input', { type: 'checkbox', checked: true });
    return { key, title, cols, c, row: h('label', { class: 'row', style: { gap: '6px', alignItems: 'flex-start' } }, c, h('span', {}, h('b', {}, title), h('span', { class: 'muted', style: { fontSize: '11px', display: 'block' } }, cols.join(', ')))) };
  });
  const out = h('div', { class: 'muted', style: { marginTop: '6px', whiteSpace: 'pre-wrap' } });
  const btn = h('button', { class: 'btn', onclick: async () => {
    const chosen = checks.filter((x) => x.c.checked);
    if (!chosen.length) { toast('Zaznacz co najmniej jedną grupę', true); return; }
    btn.disabled = true;
    const who = (ctx.user && (ctx.user.name || ctx.user.email)) || '';
    const data = {}, counts = {};
    try {
      const skipped = [];
      for (const g of chosen) for (const name of g.cols) {
        out.textContent = `Czytanie: ${name}…`;
        try { data[name] = await readCollection(name); counts[name] = Object.keys(data[name]).length; }
        catch (e) { if (e && e.code === 'permission-denied') skipped.push(name); else throw e; }   // zbiór bez uprawnień odczytu (np. stare reguły) – pomijany, reszta zapisana
      }
      out.textContent = 'Zapisywanie pliku…';
      const now = new Date();
      const archive = { meta: { app: 'ZKS PO (PC)', version: ctx.version || '', madeBy: who, madeAt: now.toISOString(), groups: chosen.map((g) => g.key), documents: counts, skipped }, data };
      const name = archiveFileName(now, ctx.version, who);
      const ok = await window.zks.saveText(name, JSON.stringify(archive, replacer));
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      out.textContent = ok ? `Zapisano archiwum (${total} dokumentów): ${name}` + (skipped.length ? `\nPominięto zbiory bez uprawnień odczytu (opublikuj aktualne reguły Firestore): ${skipped.join(', ')}` : '') : 'Anulowano zapis pliku (dane zostały odczytane z bazy, ale plik nie powstał).';
      if (ok) toast('Archiwum danych zapisane');
    } catch (e) { out.className = 'muted err'; out.textContent = 'Nie zrobiono archiwum: ' + (e.code === 'permission-denied' ? 'brak uprawnień do odczytu zbioru (reguły Firestore)' : (e.message || e)) + (Object.keys(counts).length ? `\nOdczytano wcześniej: ${Object.keys(counts).join(', ')}` : ''); }
    btn.disabled = false;
  } }, 'Zapisz archiwum danych na dysku…');
  return h('div', { style: { marginTop: '8px' } }, h('h3', {}, 'Archiwum danych'),
    h('p', { class: 'muted' }, 'Zapisuje kopię wybranych danych z bazy Firebase do pliku na dysku. W nazwie pliku: data i godzina, program (PC i wersja) oraz kto zrobił archiwum. Archiwum czyta wszystkie dokumenty wybranych grup (liczy się do limitu odczytów Firebase) – rób je z rozwagą, np. przed większą zmianą. Tylko GOD.'),
    h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', margin: '6px 0' } }, ...checks.map((x) => x.row)),
    btn, out);
}
