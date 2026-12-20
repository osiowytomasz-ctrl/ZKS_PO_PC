// Moduł „🔎 Wyszukiwarka”: wyszukiwarki dokumentów w katalogach zleceń – zakładki KT (karty technologiczne, „06. KT”), Szczegółospisy i KTK (karty technologii
// i kontroli z operacjami, „13. Obróbka mechaniczna” › „KTK”). Uprawnienia: sekcja „🔎 Wyszukiwarka” tabeli uprawnień (wyszukiwarka.enter, .kt, .ktk,
// .ktRefresh, .ktkRefresh, .ktExport, .ktkExport; poziom z kolumny Mistrz). Program PC i przeglądarka (Chrome / Edge – czytanie folderów z dysku).
import { h, clear, toast } from '../ui.js';
import { grafikAccess } from '../logic/grafikAccess.js';
import { moduleLevelOf } from '../logic/moduleLevels.js';
import { fine } from '../logic/accessOverlay.js';

const LS_TAB = 'zks.search.tab';
const TABS = [
  { id: 'kt', title: 'KT – karty technologiczne', hint: 'Karty technologiczne z folderów „06. KT” zleceń: zlecenie, zamawiający, opracowano przez, sekcje 5 i 12', load: async () => (await import('./ktBrowser.js')).mountKtBrowser },
  { id: 'spec', title: 'Szczegółospisy', hint: 'Wyszukiwarka zapisów w szczegółospisach zleceń (pliki „3.…” albo baza szczegółospisów) – jak w Mistrz › Lista detali › „+ Dodaj detale”, bez Listy detali', load: async () => mountSpec },
  { id: 'ktk', title: 'KTK i operacje', hint: 'Karty technologii i kontroli z folderów „13. Obróbka mechaniczna” › „KTK”: operacje, stanowiska, kody QR', load: async () => (await import('./ktkBrowser.js')).mountKtkBrowser },
];

/** Zakładka Szczegółospisy: wyszukiwarka z Listy detali (views/szczegolospis.js) w trybie samodzielnym – bez tabeli pozycji i strzałek ←;
 * ustawienia wspólne („📤 Ustaw dla wszystkich”) te same co w „+ Dodaj detale” (mp_meta/spec). */
function mountSpec(host, o) {
  let stop = null, dead = false;
  const box = h('div', { style: { flex: '1', minHeight: '0', display: 'flex', flexDirection: 'column' } });
  host.append(box);
  (async () => {
    const [{ mountSzczegolospis }, { loadSpecCfg, saveSpecCfg }] = await Promise.all([import('./szczegolospis.js'), import('../mistrzStore.js')]);
    if (dead) return;
    const s = await mountSzczegolospis(box, { standalone: true, access: o.spec, shared: { canPublish: o.spec.publish, load: loadSpecCfg, save: (cfg) => saveSpecCfg(cfg, o.email) } });
    if (dead) s(); else stop = s;
  })().catch((e) => { box.textContent = 'Nie wczytano wyszukiwarki szczegółospisów: ' + (e.message || e); });
  return () => { dead = true; if (stop) stop(); };
}

/** Dostęp: { enter, kt, ktRefresh, ktExport, ktk, ktkRefresh, ktkExport, spec, specAcc, any } wg poziomu w kolumnie Mistrz i sekcji „🔎 Wyszukiwarka” tabeli uprawnień. */
export function searchAccess(user) {
  const a = grafikAccess(moduleLevelOf(user, 'mistrz'), 'mistrz');
  const on = (id, base, kind = 'view') => !!base && fine('wyszukiwarka.' + id, a.level, base, kind);
  const enter = on('enter', a.cells), kt = on('kt', enter), ktk = on('ktk', enter), spec = on('spec', enter), specBase = on('specBase', spec);
  // szczegółospisy: { base, edit, folder, export, publish } – jak mistrz.spec* w „+ Dodaj detale”
  const specAcc = { base: specBase, edit: on('specBaseEdit', specBase, 'edit'), folder: on('specFolder', specBase), export: on('specExport', spec), publish: on('specPublish', spec && a.level === 'god', 'edit') };
  return { enter, aceFinder: on('aceFinder', enter), kt, ktRefresh: on('ktRefresh', kt, 'edit'), ktExport: on('ktExport', kt), ktk, ktkRefresh: on('ktkRefresh', ktk, 'edit'), ktkExport: on('ktkExport', ktk), spec, specAcc, any: enter && (kt || ktk || spec) };
}

/** Przycisk-ikona Ace Finder: uruchamia najnowszą wersję programu (folder „Ace_Finder_v…” o najwyższym numerze w Z:\PO_Obróbka mechaniczna\Oprogramowanie)
 * w osobnym oknie, poza ZKS-PO (main: toolApps.cjs). Tylko program PC – w przeglądarce null. */
export function aceButton() {
  const z = window.zks;
  if (!z || !z.toolLaunch) return null;
  const tip = 'Ace Finder – uruchamia najnowszą wersję programu z Z:\\PO_Obróbka mechaniczna\\Oprogramowanie (osobne okno)';
  let busy = false;
  const img = h('img', { src: 'img/ace_finder.png', alt: '', style: { width: '60px', height: '60px', display: 'block', borderRadius: '50%' } });
  const b = h('button', { class: 'ace-btn', title: tip, style: { marginLeft: 'auto', padding: '0 6px 0 0', border: '0', background: 'transparent', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '14px', borderRadius: '30px' },
    onmouseenter: async () => {   // podpowiedź: która wersja zostanie uruchomiona
      try { const r = await z.toolLatest('aceFinder'); b.title = r && r.ok ? `${tip}\nNajnowsza wersja: v${r.version} – ${r.exe}` : `${tip}\n⚠ ${(r && r.error) || 'nie znaleziono programu'}`; } catch { /* */ }
    },
    onclick: async () => {
      if (busy) return; busy = true; b.style.opacity = '.5';
      try {
        const r = await z.toolLaunch('aceFinder');
        if (r && r.ok) toast(`Uruchomiono ${r.name} v${r.version}` + (r.newest ? '' : ' (najnowszy folder nie ma pliku programu – poprzednia wersja)'));
        else toast('Ace Finder: ' + ((r && r.error) || 'nie uruchomiono'), true);
      } catch (e) { toast('Ace Finder: ' + (e.message || e), true); }
      busy = false; b.style.opacity = '';
    } }, img, h('span', {}, 'Ace Finder'));
  return b;
}

export function mountSearch(el, ctx) {
  const acc = searchAccess(ctx.user), tabs = TABS.filter((t) => acc[t.id]);
  el.style.display = 'flex'; el.style.flexDirection = 'column'; el.style.gap = '6px'; el.style.minHeight = '0';
  if (!tabs.length) { el.append(h('div', { class: 'panel' }, 'Wyszukiwarka: brak dostępu (sekcja „🔎 Wyszukiwarka” w tabeli uprawnień, poziom w kolumnie Mistrz).')); return () => {}; }
  let cur = null, cleanup = null, gen = 0;
  // przyciski podmodułów (KT, KTK) w drugim rzędzie nagłówka programu (ctx.nav2 – jak Raporty / Mistrz); bez nagłówka (iPhone, test) – w ramce modułu
  const bar = ctx.nav2 || h('div', { class: 'row', style: { gap: '6px', alignItems: 'center', flexWrap: 'wrap' } });
  const body = h('div', { style: { flex: 1, minHeight: '0', display: 'flex', flexDirection: 'column' } });
  el.append(h('div', { class: 'panel', style: { display: 'flex', flexDirection: 'column', gap: '6px', flex: 1, minHeight: '0', height: 'calc(100vh - 120px)' } }, ctx.nav2 ? null : bar, body));
  const ace = acc.aceFinder ? aceButton() : null;   // Ace Finder – program zewnętrzny (tylko program PC)
  const paintBar = () => {
    clear(bar).append(...(ctx.nav2 ? [] : [h('b', {}, '🔎 Wyszukiwarka')]), ...tabs.map((t) => h('button', { class: 'btn small' + (t.id === cur ? (ctx.nav2 ? ' glow' : ' primary') : ''), title: t.hint, onclick: () => show(t.id) }, t.title)), ace);
  };
  async function show(id) {
    if (id === cur) return;
    cur = id; try { localStorage.setItem(LS_TAB, id); } catch { /* */ }
    paintBar();
    if (cleanup) { cleanup(); cleanup = null; }
    clear(body).append(h('div', { class: 'muted' }, 'Wczytywanie…'));
    const my = ++gen, t = tabs.find((x) => x.id === id), mount = await t.load();
    if (my !== gen) return;
    clear(body);
    cleanup = mount(body, { canExport: !!acc[id + 'Export'], canRefresh: !!acc[id + 'Refresh'], userKey: (ctx.user && (ctx.user.email || ctx.user.name)) || '', spec: acc.specAcc, email: (ctx.user && ctx.user.email) || '' });
  }
  let start = 'kt'; try { start = localStorage.getItem(LS_TAB) || 'kt'; } catch { /* */ }
  show(tabs.some((t) => t.id === start) ? start : tabs[0].id);
  return () => { gen++; if (cleanup) cleanup(); };
}
