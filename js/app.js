import { bellButton, startWfNotify } from './views/wfBell.js';
import { h, clear, api, apiCached, toast } from './ui.js';
import { initTheme, themeMode, setThemeMode } from './theme.js';
import { watchAccessMatrix, loadCachedMatrix, setAccessUser, syncStaffList } from './accessMatrixStore.js';
import { resolveOn, getOverrides, onOverridesChange } from './logic/accessOverlay.js';
import { kierownikAccess } from './logic/kierownikAccess.js';
import { tablicaAccess } from './logic/tablicaAccess.js';
import { applyPreview, previewLevel, setPreviewLevel, isRealGod, PREVIEW_CHOICES } from './logic/levelPreview.js';
import { HARM_LABELS } from './logic/harmAccess.js';
import { nextMode, THEME_LABELS } from './logic/theme.js';
import { preload, setContourGenAdmin } from './catalog.js';
import { permissionsSummary, contrastColor } from './logic/common.js';
import { grafikAccess, grafikLevelOf } from './logic/grafikAccess.js';
import { toolroomAccess, toolroomLevelOf, appAccess } from './logic/toolroomAccess.js';
import { moduleLevelOf } from './logic/moduleLevels.js';
import { searchAccess } from './views/searchModule.js';
import { startDirtyUi, paintDirtyBadges } from './views/dirtyUi.js';
import { mountWeb } from './views/web.js';
import { mountPlaceholder } from './views/placeholder.js';
import { mountToolRoom } from './views/toolroom.js';
import { windowNo, isExtraWindow, startModule } from './windowInfo.js';

/**
 * Moduł ładowany dopiero przy otwarciu (szybszy start programu).
 * Zwraca funkcję sprzątającą, gdy moduł ją podał (także z obietnicy).
 */
const lazy = (load, name) => (el, c) => {
  let dead = false, inner = null;
  el.append(h('div', { class: 'muted', style: { padding: '12px' } }, 'Ładowanie…'));
  load().then((m) => {
    if (dead) return;
    clear(el);
    owner = el;                       // nasłuchy klawiatury modułu na dokumencie działają tylko, gdy jego ekran jest widoczny (patrz niżej)
    let res; try { res = m[name](el, c); } finally { owner = null; }
    Promise.resolve(res).then((r) => { if (typeof r === 'function') { if (dead) r(); else inner = r; } });
  }).catch((e) => { if (!dead) { clear(el); el.append(h('div', { class: 'err', style: { padding: '12px' } }, 'Nie wczytano modułu: ' + e.message)); } });
  const stop = () => { dead = true; if (inner) inner(); };
  stop.onShow = () => { if (inner && inner.onShow) inner.onShow(); };
  return stop;
};

// Moduły trzymane w tle przez całą sesję: po wyjściu ekran jest tylko ukrywany, po powrocie wraca w tym samym stanie (bez ponownego
// wczytywania, filtry, zaznaczenie, przewinięcie). Nasłuchy klawiatury i schowka, które moduł dodaje na `document`, są owijane tak,
// by ukryty moduł nie reagował na klawisze wciśnięte w innym module.
let owner = null;
const GUARDED = new Set(['keydown', 'keyup', 'keypress', 'paste', 'copy', 'cut']);
const wrappedListeners = new WeakMap();
{
  const add = document.addEventListener.bind(document), rm = document.removeEventListener.bind(document);
  document.addEventListener = function (type, listener, opts) {
    if (owner && GUARDED.has(type) && typeof listener === 'function') {
      const screen = owner;
      let w = wrappedListeners.get(listener);
      if (!w) { w = function (e) { if (screen.style.display === 'none') return undefined; return listener.call(this, e); }; wrappedListeners.set(listener, w); }
      return add(type, w, opts);
    }
    return add(type, listener, opts);
  };
  document.removeEventListener = function (type, listener, opts) { return rm(type, wrappedListeners.get(listener) || listener, opts); };
}
const KEEP_IDS = new Set(['grafik', 'plan', 'harmonogram-fb', 'mistrz', 'kompetencje', 'raporty', 'kierownik', 'zakupy', 'toolbuilder', 'assemtool', 'tooltrack', 'czesci', 'produkty', 'pomiarowe', 'zniszczone', 'zuzycie']);
const kept = new Map();   // id modułu → { screen, cleanup }
/** Zamyka wszystkie moduły trzymane w tle (po zmianie użytkownika, uprawnień albo klucza – muszą się zbudować od nowa). */
export function purgeKept() {
  for (const k of kept.values()) { try { if (k.cleanup) k.cleanup(); } catch { /* ignorujemy */ } k.screen.remove(); }
  kept.clear();
}
const mountHome = lazy(() => import('./views/home.js'), 'mountHome');
const mountSettings = lazy(() => import('./views/settings.js'), 'mountSettings');
const mountCompetence = lazy(() => import('./views/competence.js'), 'mountCompetence');
const mountMistrz = lazy(() => import('./views/mistrz.js'), 'mountMistrz');
const mountScanner = lazy(() => import('./views/scanner.js'), 'mountScanner');
const mountGrafik = lazy(() => import('./views/grafik.js'), 'mountGrafik');
const mountZakupy = lazy(() => import('./views/zakupy.js'), 'mountZakupy');
const mountToolTrack = lazy(() => import('./views/tooltrack.js'), 'mountToolTrack');
const mountContours = lazy(() => import('./views/contours.js'), 'mountContours');
const mountParts = lazy(() => import('./views/parts.js'), 'mountParts');
const mountHarmLive = lazy(() => import('./views/harmLive.js'), 'mountHarmLive');
const mountPlan = lazy(() => import('./views/plan.js'), 'mountPlan');
const mountHelp = lazy(() => import('./views/help.js'), 'mountHelp');
const mountHelpFeed = lazy(() => import('./views/help.js'), 'mountHelpFeed');
const mountHelpChords = lazy(() => import('./views/help.js'), 'mountHelpChords');
const mountHelpCoords = lazy(() => import('./views/help.js'), 'mountHelpCoords');
const mountHelpLinear = lazy(() => import('./views/help.js'), 'mountHelpLinear');
const mountBuilder = lazy(() => import('./views/builder.js'), 'mountBuilder');
const mountBn = lazy(() => import('./views/bn.js'), 'mountBn');
const mountDestroyed = lazy(() => import('./views/destroyed.js'), 'mountDestroyed');
const mountProducts = lazy(() => import('./views/products.js'), 'mountProducts');
const mountMeasuring = lazy(() => import('./views/measuring.js'), 'mountMeasuring');
const mountSkrzynka = lazy(() => import('./views/skrzynka.js'), 'mountSkrzynka');
const mountRaporty = lazy(() => import('./views/raporty.js'), 'mountRaporty');
const mountKierownik = lazy(() => import('./views/kierownik.js'), 'mountKierownik');
const mountUwagi = lazy(() => import('./views/uwagi.js'), 'mountUwagi');
const mountZuzycie = lazy(() => import('./views/zuzycie.js'), 'mountZuzycie');
const mountKartoteka = lazy(() => import('./views/kartoteka.js'), 'mountKartoteka');
const mountLinks = lazy(() => import('./views/links.js'), 'mountLinks');
const mountSearch = lazy(() => import('./views/searchModule.js'), 'mountSearch');

/**
 * Moduły w kolejności przycisków górnego paska: Skaner, Grafik, Plan, Harmonogram, Mistrz, Narzędziownia, Help (potem zakładki Braki i Tablica).
 * [color] – pastelowe tło przycisku w pasku. Kompetencje są w module Mistrz (inMistrz), Zakupy w Narzędziowni (inToolRoom).
 */
/** Dostęp do Narzędziowni i Zakupów wg poziomu z kolumny „Narzędziownia” (logic/toolroomAccess.js). */
export const tra = () => toolroomAccess(toolroomLevelOf(ctx.user));
/** Moduł Wyszukiwarka widoczny, gdy dostępna choć jedna zakładka (KT / KTK) – jak searchAccess w views/searchModule.js. */
const searchVisible = () => searchAccess(ctx.user).any;   // sekcja „🔎 Wyszukiwarka” tabeli uprawnień, poziom z kolumny Mistrz

export const MODULES = [
  { id: 'skaner', title: 'Skaner', color: '#ffd1dc', mount: mountScanner, lock: () => !!ctx.user && !resolveOn('skaner.enter', moduleLevelOf(ctx.user, 'skaner'), 'view', moduleLevelOf(ctx.user, 'skaner') !== 'none') },   // poziom „---” w Skanerze – przycisk niedostępny
  { id: 'grafik', title: 'Grafik', color: '#ffe0b2', perm: 'grafik', mount: mountGrafik },
  { id: 'plan', title: 'Plan', color: '#fff4b0', perm: 'plan', mount: mountPlan },
  // Harmonogram z bazy Firebase (Grafik też z bazy – gr_meta, gr_days); dawny widok z arkusza Google usunięty.
  { id: 'harmonogram-fb', title: 'Harmonogram', color: '#d4efb9', mount: mountHarmLive, lock: () => !appAccess(moduleLevelOf(ctx.user, 'harmonogram'), 'harmonogram').harmonogram },   // TOURIST – przycisk niedostępny
  // Mistrz: zakładki arkusza Mistrz_po z bazy Firebase (kolumny liczone liczy program); od CLERIK, import od MASTER; w środku przycisk Kompetencje
  { id: 'mistrz', title: 'Mistrz', color: '#b9ecd9', perm: 'grafik', mount: mountMistrz, visible: () => grafikAccess(moduleLevelOf(ctx.user, 'mistrz'), 'mistrz').cells },
  // Kierownik: analiza historii raportów (maszyny, zlecenia, pracownicy, trendy…) – własny poziom („Poziom: Kierownik”) i wiersze „Kierownik” w tabeli Poziomy dostępu
  { id: 'kierownik', title: 'Kierownik', color: '#e6c7a0', perm: 'grafik', mount: mountKierownik, visible: () => kierownikAccess(moduleLevelOf(ctx.user, 'kierownik')).view },
  { id: 'narzedziownia', title: 'Narzędziownia', color: '#bfe3f7', mount: mountToolRoom, visible: () => tra().enter },   // TOURIST – bez przycisku i bez wejścia
  { id: 'help', title: 'Poradnik PO', color: '#d6d2f8', mount: mountHelp },
  // Linki: zakładki użytkowników (grupa, nazwa, adres, opis) – publiczne dla wszystkich albo prywatne; dla każdego zalogowanego (views/links.js)
  { id: 'linki', title: '🔗 Linki', color: '#cde7f0', mount: mountLinks },
  // Wyszukiwarka: KT („06. KT”) i KTK z operacjami („13. Obróbka mechaniczna” › „KTK”) w katalogach zleceń; uprawnienia: sekcja „🔎 Wyszukiwarka” (views/searchModule.js)
  { id: 'wyszukiwarka', title: '🔎 Wyszukiwarka', color: '#d9e8c4', mount: mountSearch, visible: () => searchVisible() },
  // Skrzynka uwag (tylko PC): pomysły, błędy i uwagi użytkowników; wiersze „Tablica → Skrzynka uwag” w tabeli Poziomy dostępu
  { id: 'uwagi', title: '💡 Uwagi', color: '#ffe9a8', mount: mountUwagi, visible: () => tablicaAccess(moduleLevelOf(ctx.user, 'tablica')).uwagi },
  // Kompetencje: otwierane przyciskiem w module Mistrz (nie ma ich w górnym pasku)
  { id: 'kompetencje', title: 'Kompetencje', perm: 'grafik', inMistrz: true, mount: mountCompetence, visible: () => grafikAccess(moduleLevelOf(ctx.user, 'kompetencje'), 'kompetencje').competence },
  // Raporty: obstawa, karty pracy, zestawienie i zezwolenia – przycisk w module Mistrz (inMistrz), pastelowy pomarańcz
  { id: 'raporty', title: 'Raporty', color: '#ffd0a6', perm: 'grafik', inMistrz: true, mount: mountRaporty, visible: () => grafikAccess(moduleLevelOf(ctx.user, 'mistrz'), 'mistrz').raporty },
  { id: 'symulator', title: 'Symulator', inHelp: true, web: 'symulator.html' },
  { id: 'symulatornum', title: 'SymulatorNUM', inHelp: true, web: 'symulator-num.html' },
  { id: 'pomiary', title: 'Pomiary', inHelp: true, web: 'karta-pomiaru.html', gas: true },
  // każdy kalkulator Help to osobny kafelek i osobna aplikacja
  // Skrzynka donosów jest częścią Tablicy (przycisk w Tablicy; uprawnienia: wiersze „Tablica” w tabeli Poziomy dostępu)
  { id: 'skrzynka', title: '📮 Skrzynka donosów', inTablica: true, mount: mountSkrzynka, visible: () => tablicaAccess(moduleLevelOf(ctx.user, 'tablica')).skrzynka },
  { id: 'poradnik', title: 'Poradnik CNC', inHelp: true, web: 'poradnik-cnc.html' },   // kalkulatory, geometria, Sinumerik 840D, NUM, tabele (web/poradnik-cnc.html – ten sam plik na Androidzie)
  { id: 'help-posuw', title: 'Posuw dla Rply i Ra', inHelp: true, mount: mountHelpFeed },
  { id: 'help-ciecwy', title: 'Cięciwy na podziale', inHelp: true, mount: mountHelpChords },
  { id: 'help-wspolrzedne', title: 'Współrzędne otworów', inHelp: true, mount: mountHelpCoords },
  { id: 'help-fmm', title: 'F° na Fmm', inHelp: true, mount: mountHelpLinear },
  // Symulator, SymulatorNUM i Pomiary mają przyciski na ekranie Help (inHelp), nie na ekranie głównym.
  // Przyciski ekranu Narzędziownia (nie ma ich na ekranie głównym).
  { id: 'toolbuilder', title: 'ToolBuilder', style: 'green', inToolRoom: true, mount: mountBuilder },
  { id: 'assemtool', title: 'Assem.Tool', style: 'green', inToolRoom: true, mount: mountBn },
  { id: 'tooltrack', title: 'ToolTrack', style: 'green', inToolRoom: true, mount: mountToolTrack },
  { id: 'kontury', title: 'Kontury', style: 'green', inToolRoom: true, viaBuilder: true, mount: mountContours },   // bez przycisku: dostępne tylko po kliknięciu obrazu narzędzia w ToolBuilderze
  { id: 'czesci', title: 'Części', style: 'green', inToolRoom: true, mount: mountParts },
  { id: 'produkty', title: 'Produkty', style: 'green', inToolRoom: true, mount: mountProducts },
  { id: 'pomiarowe', title: 'Pomiarowe', style: 'green', inToolRoom: true, mount: mountMeasuring },
  { id: 'zniszczone', title: 'Zniszczone', style: 'green', inToolRoom: true, mount: mountDestroyed },
  { id: 'zuzycie', title: 'Zużycie', style: 'green', inToolRoom: true, mount: mountZuzycie },   // rejestry ZP (płytki) i ZwG (wiertła, gwintowniki, trepany)
  { id: 'kartoteka', title: 'Kartoteka', style: 'green', inToolRoom: true, mount: mountKartoteka },   // narzędzia na stałe na stanie pracownika (elektro, ręczne, pomocnicze, pomiarowe)
  { id: 'pomiarowka', title: 'Pomiarówka', style: 'green', inToolRoom: true, disabled: true },
  { id: 'zakupy', title: 'Zakupy', perm: 'zakupy', inToolRoom: true, mount: mountZakupy },
];

/** Kolory pastelowe zakładek Braki i Tablica (ekran główny). */
const TAB_COLORS = { braki: '#f8c8e8', workflow: '#e8d5b5' };

// widoczność modułów Narzędziowni wg poziomu (ToolBuilder, Assem.Tool, ToolTrack, Części – CLERIK; wszystko – MASTER, GOD)
for (const m of MODULES) if (m.inToolRoom) m.visible = m.id === 'zakupy' ? () => tra().enter && toolroomAccess(moduleLevelOf(ctx.user, 'zakupy'), 'zakupy').zakupy : () => tra().moduleVisible(m.id);   // Zakupy mają własny poziom

export const ctx = {
  version: '',         // numer wersji programu PC (np. 1.1.0)
  user: null,          // { email, name, roles, permissions }
  homeTab: 'workflow',    // ekran główny: po uruchomieniu Tablica (Workflow); Braki – przycisk w górnym pasku albo logo
  userError: null,
  go,
  home: () => go('home'),
  /** [fresh] – z pominięciem pamięci (sprawdzenie połączenia w Ustawieniach, bez przebudowy ekranu). */
  async loadUser({ fresh = false } = {}) {
    try {
      // najpierw dane z pamięci (szybki start), potem świeże z serwera: gdy uprawnienia się zmieniły (np. poziom „Grafik dostęp”),
      // pasek i bieżący ekran są budowane od nowa – inaczej obowiązywałyby stare uprawnienia do następnego uruchomienia
      await apiCached('api_whoami', [], (u, meta) => {
        setAccessUser(u && u.email, u && u.name);   // profil osobisty (np. Dyrektor) – zawęża prawa z poziomów; nazwisko – lista pracowników (wygaszacz, wojna)
        if (fresh) { ctx.realUser = u; ctx.user = applyPreview(u); return; }
        const before = JSON.stringify(ctx.user || null);
        ctx.realUser = u; ctx.user = applyPreview(u);
        if (meta && !meta.cached && current && before !== 'null' && before !== JSON.stringify(u || null)) { purgeKept(); go(current); }
      }, { force: fresh });
      ctx.userError = null;
      setContourGenAdmin(toolroomAccess(toolroomLevelOf(ctx.user)).editContours);   // kontury z generatora: na stałe włączone, wyłączyć może tylko GOD
      try { localStorage.setItem('zks.level', grafikLevelOf(ctx.user)); } catch { /* bez pamięci */ }   // zapamiętany poziom (Ustawienia, gdy serwer nie odpowiada)
    } catch (e) {
      ctx.user = null;
      ctx.userError = e.message;
    }
    return ctx.user;
  },
  /** Prawdziwy użytkownik z serwera (bez podglądu poziomu). */
  realUser: null,
  isRealGod() { return isRealGod(ctx.realUser); },
  /** Podgląd poziomu (GOD): program zachowuje się, jakby użytkownik miał we wszystkich modułach wybrany poziom; null/'god' – koniec podglądu. */
  setPreview(level) {
    if (!ctx.isRealGod()) return;
    setPreviewLevel(level);
    ctx.user = applyPreview(ctx.realUser);
    purgeKept();
    toast(previewLevel() ? `Podgląd poziomu: ${HARM_LABELS[previewLevel()]} – tak widzi program każdy użytkownik z tym poziomem` : 'Koniec podglądu – znów GOD');
    go(current);
  },
  canWrite(perm) { return !!ctx.user && (!perm || (ctx.user.permissions || {})[perm] === 'write' || (!(perm in (ctx.user.permissions || {})) && false)); },
  level(perm) {
    if (!ctx.user) return 'none';
    if (perm === 'zakupy') return toolroomAccess(moduleLevelOf(ctx.user, 'zakupy'), 'zakupy').zakupy ? 'write' : 'none';   // Zakupy: MASTER i GOD – zamówienia i zatwierdzanie zakupów, niżej – bez Zakupów
    const have = (ctx.user.permissions || {})[perm] || 'none';
    if (perm === 'plan' && have === 'write' && !appAccess(moduleLevelOf(ctx.user, 'plan'), 'plan').editPlan) return 'read';   // CLERIK i TOURIST: Plan tylko do przeglądania
    return have;
  },
  /** Uprawnienia w Grafiku i Kompetencjach (GOD / MASTER / CLERIK / TOURIST). */
  grafikAcc() { return grafikAccess(grafikLevelOf(ctx.user), 'grafik'); },
  /** Uprawnienia (jak w Grafiku) wg poziomu użytkownika w module [key] – Mistrz, Kompetencje, Tablica… */
  acc(key) { return grafikAccess(moduleLevelOf(ctx.user, key), key); },
};

const root = document.getElementById('app');
let cleanup = null;
let current = 'home';

/** Moduły z Narzędziowni wracają do Narzędziowni, moduły z Helpu do Helpu, reszta do ekranu głównego. */
function backTarget(id) {
  const mod = MODULES.find((m) => m.id === id);
  if (mod && mod.inToolRoom) return 'narzedziownia';
  if (mod && mod.inHelp) return 'help';
  if (mod && mod.inMistrz) return 'mistrz';
  if (mod && mod.inTablica) { ctx.homeTab = 'workflow'; return 'home'; }   // powrót do zakładki Tablica
  return 'home';
}

/**
 * Górny pasek: logo i przyciski modułów (dawniej na ekranie głównym) oraz zakładki Braki i Tablica – widoczne na każdym ekranie,
 * więc między modułami przechodzi się jednym kliknięciem. Moduły z Narzędziowni i Helpu mają dodatkowo „← Wróć” i swój tytuł.
 */
const THEME_ICON = { auto: '◐', light: '☀', dark: '☾' };
/** Przycisk motywu w pasku: jasny → ciemny → zgodnie z systemem. Pełny wybór jest też w Ustawieniach. */
function themeButton() {
  const paint = (b) => { const m = themeMode(); b.textContent = THEME_ICON[m]; b.title = `Motyw: ${THEME_LABELS[m]} (kliknij, aby zmienić)`; };
  const b = h('button', { class: 'theme-btn', onclick: () => { const n = nextMode(themeMode()); setThemeMode(n); paint(b); toast(`Motyw: ${THEME_LABELS[n]}`); } });
  paint(b);
  return b;
}

/** ⧉ Nowe okno programu (PC): zaczyna od bieżącego modułu; dodatkowe okna mają pamięć bazy w RAM (windowInfo.js). */
async function openNewWindow() {
  if (!window.zks || !window.zks.newWindow) { toast('Nowe okno jest dostępne w programie na komputer', true); return; }
  try { const r = await window.zks.newWindow(current && current !== 'settings' ? current : 'home'); if (r && r.error) toast(r.error, true); }
  catch (e) { toast('Nie otwarto okna: ' + (e.message || e), true); }
}
document.addEventListener('keydown', (e) => { if (e.ctrlKey && e.shiftKey && !e.altKey && (e.key === 'N' || e.key === 'n')) { e.preventDefault(); openNewWindow(); } });
if (isExtraWindow()) document.title = `ZKS PO (okno ${windowNo()})`;

function topbar(title, showBack) {
  const who = (ctx.user ? `Zalogowano: ${ctx.user.name || ctx.user.email}` : '') + (ctx.version ? `${ctx.user ? '  ·  ' : ''}ZKS PO (PC) wersja ${ctx.version}` : '');
  const curMod = MODULES.find((m) => m.id === current);
  const sub = curMod && (curMod.inHelp || curMod.inTablica) ? curMod : null;   // „← Wróć” i tytuł tylko w kafelkach Help; Mistrz i Narzędziownia mają przyciski w drugim rzędzie nagłówka
  const activeMain = curMod && (curMod.inToolRoom || curMod.inHelp || curMod.inMistrz || curMod.inTablica) ? backTarget(current) : current;
  const navBtn = (label, onclick, { active = false, style = '', color = '', disabled = false, title: tip = '', mod = '' } = {}) =>
    h('button', { class: 'nav ' + style + (active ? ' on' : ''), style: color ? { background: color } : {}, disabled, title: tip || label, onclick, ...(mod ? { 'data-mod': mod } : {}) }, label);
  const nav = h('div', { class: 'nav-bar' });
  for (const m of MODULES.filter((x) => !x.inToolRoom && !x.inHelp && !x.inMistrz && (!x.visible || x.visible()))) {
    const denied = (m.lock && m.lock()) || (m.perm === 'grafik' ? !!ctx.user && !grafikAccess(grafikLevelOf(ctx.user)).view : m.perm && ctx.user && (ctx.user.permissions || {})[m.perm] === 'none');
    // Mistrz z paska modułów zawsze otwiera Raporty (gdy są dostępne)
    const target = () => { if (m.id === 'mistrz') { const r = MODULES.find((x) => x.id === 'raporty'); if (r && (!r.visible || r.visible())) return 'raporty'; } return m.id; };
    nav.append(navBtn(m.title, () => go(target()), { active: activeMain === m.id, style: 'pastel', color: m.color, disabled: !!denied, title: denied ? `${m.title}: brak uprawnień` : m.title, mod: m.id }));
  }
  for (const [tab, label, color] of [['braki', 'Braki', TAB_COLORS.braki], ['workflow', 'Tablica', TAB_COLORS.workflow]]) {
    nav.append(navBtn(label, () => { ctx.homeTab = tab; go('home'); }, { active: (current === 'home' || (curMod && curMod.inTablica)) && (ctx.homeTab || 'braki') === tab, style: 'pastel', color, disabled: tab === 'workflow' && !!ctx.user && !tablicaAccess(moduleLevelOf(ctx.user, 'tablica')).view, title: label === 'Braki' ? 'Braki części' : 'Tablica – ogłoszenia, zdarzenia, zadania, Skrzynka donosów' }));
  }
  // nagłówek dwa razy wyższy: logo (90% wysokości) po lewej, po prawej dwa rzędy – moduły i (pod nimi) przyciski główne wybranego modułu
  ctx.nav2 = h('div', { class: 'nav-bar nav-bar2' });
  // Narzędziownia: przyciski podmodułów w drugim rzędzie (jak w Mistrzu), w kolorze przycisku modułu; wybrany – zielona poświata
  // Kolejność i kolory (TOOLROOM_BAR): „Narzędzia ▾” (ToolBuilder … Części, Zniszczone, Zużycie – menu), potem Pomiarowe i Pomiarówka obok siebie,
  // Zakupy, Produkty, Kartoteka; każdy przycisk we własnym kolorze, tekst czarny albo biały wg jasności tła
  if (activeMain === 'narzedziownia') {
    const vis = (id) => MODULES.find((x) => x.id === id && x.inToolRoom && (!x.visible || x.visible()));
    const btnStyle = (color) => ({ background: color, color: contrastColor(color), borderColor: 'rgba(0,0,0,.45)' });
    const modBtn = (m, color) => {
      const denied = m.perm && ctx.user && ctx.level(m.perm) === 'none';
      return h('button', { class: 'btn small' + (m.id === current ? ' glow' : ''), style: btnStyle(color), disabled: !!m.disabled || !!denied,
        title: m.disabled ? 'Moduł w budowie' : denied ? `${m.title}: brak uprawnień` : m.title, onclick: () => go(m.id) }, m.title);
    };
    for (const item of TOOLROOM_BAR) {
      if (item.group) {
        const items = item.group.map(([id, color]) => [vis(id), color]).filter(([m]) => m);
        if (!items.length) continue;
        const cur = items.find(([m]) => m.id === current || (m.id === 'toolbuilder' && current === 'kontury'));
        const btn = h('button', { class: 'btn small' + (cur ? ' glow' : ''), style: btnStyle(item.color), title: 'Narzędzia: ' + items.map(([m]) => m.title).join(', '),
          onclick: (e) => { e.stopPropagation(); toolsMenu(btn, items, modBtn); } }, cur ? `${item.title}: ${cur[0].title} ▾` : `${item.title} ▾`);
        ctx.nav2.append(btn);
      } else { const m = vis(item.id); if (m) ctx.nav2.append(modBtn(m, item.color)); }
    }
  }
  queueMicrotask(paintDirtyBadges);   // znaczniki ⚠ (niezapisane zmiany) po zbudowaniu paska
  return h('div', { class: 'topbar' },
    h('img', { class: 'brand', src: 'img/logo.png', alt: 'ZKS PO', title: 'ZKS PO – Braki części', onclick: () => { ctx.homeTab = 'braki'; go('home'); } }),
    h('div', { class: 'tb-main' },
      h('div', { class: 'tb-row' },
        nav,
        h('span', { class: 'grow' }),
        ctx.isRealGod() ? previewSelect(ctx) : null,   // podgląd poziomu (tylko prawdziwy GOD) – zawsze pod ręką w górnym pasku
        ctx.user ? bellButton(ctx) : null,
        ctx.presenceNode || null,   // status i komunikator (dawniej w prawym dolnym rogu) – teraz w górnym pasku
        h('span', { class: 'who' }, who),
        themeButton(),
        window.zks && window.zks.newWindow ? h('button', { class: 'theme-btn', title: 'Nowe okno programu (Ctrl+Shift+N) – np. Mistrz w jednym, Tablica w drugim', onclick: openNewWindow }, '⧉') : null,
        current !== 'settings' ? h('button', { onclick: () => go('settings') }, 'Ustawienia') : null),
      h('div', { class: 'tb-row' },
        sub ? h('span', { class: 'sub' }, h('button', { onclick: () => go(backTarget(current)), title: 'Wróć' }, '← Wróć'), h('b', {}, title)) : null,
        ctx.nav2)));
}

/** Pasek Narzędziowni: kolejność i kolory przycisków (kolory obramowań z ilustracji użytkownika). */
const TOOLROOM_BAR = [
  { title: 'Narzędzia', color: '#3cb043', group: [['toolbuilder', '#3cb043'], ['assemtool', '#3cb043'], ['tooltrack', '#3cb043'], ['czesci', '#3cb043'], ['zniszczone', '#1b7a2a'], ['zuzycie', '#1b7a2a']] },
  { id: 'pomiarowe', color: '#1e88e5' },
  { id: 'pomiarowka', color: '#64b5f6' },
  { id: 'zakupy', color: '#9b59b6' },
  { id: 'produkty', color: '#f39c12' },
  { id: 'kartoteka', color: '#2b2bd6' },
];

/** Menu „Narzędzia ▾”: przyciski modułów pod przyciskiem; zamyka się po wyborze, kliknięciu obok albo Esc. */
function toolsMenu(anchor, items, modBtn) {
  document.querySelectorAll('.tools-menu').forEach((n) => n.remove());
  const r = anchor.getBoundingClientRect();
  const menu = h('div', { class: 'tools-menu', style: { position: 'fixed', left: r.left + 'px', top: (r.bottom + 4) + 'px', zIndex: 1000, display: 'flex', flexDirection: 'column', gap: '4px',
    padding: '6px', background: 'var(--panel, #fff)', border: '1px solid var(--border, rgba(0,0,0,.3))', borderRadius: '6px', boxShadow: '0 4px 14px rgba(0,0,0,.35)' } },
  ...items.map(([m, color]) => { const b = modBtn(m, color); b.style.textAlign = 'left'; b.style.minWidth = '130px'; b.addEventListener('click', () => close()); return b; }));
  const close = () => { menu.remove(); document.removeEventListener('click', onDoc, true); document.removeEventListener('keydown', onKey, true); };
  const onDoc = (e) => { if (!menu.contains(e.target) && e.target !== anchor) close(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  setTimeout(() => { document.addEventListener('click', onDoc, true); document.addEventListener('keydown', onKey, true); }, 0);
  document.body.append(menu);
}

/** Lista „Podgląd poziomu” w górnym pasku (tylko GOD): zmiana poziomu od razu przebudowuje program, bez przechodzenia do Ustawień. */
function previewSelect(ctx) {
  const labels = { god: 'GOD (bez podglądu)', master: 'MASTER', clerik: 'CLERIK', tourist: 'TOURIST', peasant: 'PEASANT', none: '--- (brak dostępu)' };
  const active = !!previewLevel();
  const sel = h('select', { title: 'Podgląd poziomu: pokaż program jako użytkownik z wybranym poziomem (wszystkie moduły naraz). To tylko wygląd i dostępność przycisków – zapis w bazie nadal działa jak GOD.',
    style: active ? { background: '#ff9800', color: '#000', fontWeight: 700, borderColor: '#e65100' } : {},
    onchange: () => ctx.setPreview(sel.value) },
  ...PREVIEW_CHOICES.map((l) => h('option', { value: l, selected: l === (previewLevel() || 'god') }, active || l !== 'god' ? labels[l] : 'Podgląd poziomu…')));
  return h('label', { class: 'row', style: { gap: '4px', margin: '0 6px', fontSize: '12px' } }, active ? 'Podgląd:' : null, sel);
}

export function go(id) {
  // Narzędziownia otwiera ostatnio używany podmoduł (przyciski podmodułów są w nagłówku)
  if (id === 'narzedziownia') {
    let last = null; try { last = localStorage.getItem('zks.toolroom.last'); } catch { /* bez pamięci */ }
    const ok = (x) => MODULES.some((m) => m.id === x && m.inToolRoom && !m.disabled && !m.viaBuilder && (!m.visible || m.visible()));
    id = ok(last) ? last : (MODULES.find((m) => ok(m.id)) || { id: 'toolbuilder' }).id;
  }
  { const m = MODULES.find((x) => x.id === id); if (m && m.inToolRoom) { try { localStorage.setItem('zks.toolroom.last', id); } catch { /* bez pamięci */ } } }
  try { sessionStorage.setItem('zks.current', id); } catch { /* bez pamięci sesji */ }
  if (current === 'settings' && id !== 'settings') purgeKept();   // po Ustawieniach (nowy klucz, adres) moduły w tle budują się od nowa
  if (cleanup) { try { cleanup(); } catch (e) { /* ignorujemy */ } cleanup = null; }
  current = id;
  // moduły trzymane w tle zostają w drzewie (ukryte), reszta jest usuwana
  // (układ ekranu – np. flex ustawiony przez moduł – jest zapamiętany i przywracany po powrocie, inaczej tabela traci własne przewijanie)
  for (const c of [...root.children]) { if (c.dataset && c.dataset.kept) { if (c.style.display !== 'none') c.dataset.disp = c.style.display; c.style.display = 'none'; } else c.remove(); }
  const back = kept.get(id);
  const screen = back ? back.screen : h('div', { class: 'screen' });
  let title = 'ZKS PO';
  let mount;
  if (id === 'home') { mount = mountHome; }
  else if (id === 'settings') { title = 'Ustawienia'; mount = mountSettings; }
  else {
    const mod = MODULES.find((m) => m.id === id);
    title = mod ? mod.title : id;
    if (mod && mod.visible && !mod.visible()) mount = (el) => el.append(h('div', { class: 'panel' }, `${mod.title}: brak dostępu.`));
    else if (mod && mod.mount) mount = mod.mount;
    else if (mod && mod.web) mount = (el, c) => mountWeb(el, c, mod);
    else mount = (el, c) => mountPlaceholder(el, c, mod);
  }
  // przyciski w module mają kolor przycisku modułu (podmoduły Narzędziowni, Helpu i Mistrza – kolor modułu nadrzędnego)
  const own = MODULES.find((m) => m.id === id);
  const parent = own && (own.inToolRoom || own.inHelp || own.inMistrz) ? MODULES.find((m) => m.id === backTarget(id)) : own;
  const modColor = id === 'home' || (own && own.inTablica) ? (ctx.homeTab === 'workflow' || (own && own.inTablica) ? TAB_COLORS.workflow : TAB_COLORS.braki) : parent && parent.color;
  root.style.setProperty('--modcolor', modColor || '');
  if (modColor) screen.classList.add('themed'); else screen.classList.remove('themed');
  root.prepend(topbar(title, id !== 'home'));
  document.title = id === 'home' ? 'ZKS PO' : `${title} – ZKS PO`;
  if (back) {
    screen.style.display = screen.dataset.disp || '';
    if (!screen.isConnected) root.append(screen);
    try { if (back.cleanup && back.cleanup.onShow) back.cleanup.onShow(); } catch { /* ignorujemy */ }
    window.dispatchEvent(new Event('resize'));   // widoki liczące rozmiar (Plan) odświeżają się po ponownym pokazaniu
    return;
  }
  root.append(screen);
  const result = mount(screen, ctx);
  if (KEEP_IDS.has(id) && own && !(own.visible && !own.visible())) { screen.dataset.kept = '1'; kept.set(id, { screen, cleanup: typeof result === 'function' ? result : null }); }
  else if (typeof result === 'function') cleanup = result;
}

initTheme();
loadCachedMatrix();   // tabela uprawnień z poprzedniego uruchomienia – przyciski od razu zgodne z nią, zanim odpowie baza
{   // zmiana tabeli uprawnień na żywo (GOD zapisał ją na innym komputerze albo tu): widoki budują się od nowa z nowymi prawami
  let last = JSON.stringify(getOverrides());
  onOverridesChange((o) => {
    const j = JSON.stringify(o);
    if (j === last) return;
    last = j;
    if (!ctx.user) return;
    purgeKept(); toast('Zmieniono tabelę uprawnień – widok odświeżony'); go(current);
  });
}
window.addEventListener('unhandledrejection', (e) => { toast('Błąd: ' + (e.reason && e.reason.message || e.reason), true); });

(async () => {
  // adres API trzymany jest w bazie: przy starcie przyjmujemy nowszy (PC administratora go zapisuje) – patrz linkStore.js
  try { await window.zks.syncLink(false); } catch { /* bez połączenia zostaje adres lokalny */ }
  const cfg = await window.zks.getSettings();
  try { ctx.version = (await window.zks.appVersion?.()) || ''; } catch { ctx.version = ''; }
  if (cfg.url && cfg.key) await ctx.loadUser();
  // po naprawie pamięci bazy (fb.js: resetFirestoreCache – przeładowanie) wracamy do tego samego modułu
  let reopen = null;
  try { const t = Number(sessionStorage.getItem('zks.fb.cacheReset') || 0); if (t && Date.now() - t < 60000) reopen = sessionStorage.getItem('zks.current'); } catch { /* bez pamięci sesji */ }
  const start0 = isExtraWindow() && startModule() && MODULES.some((m) => m.id === startModule()) ? startModule() : '';   // dodatkowe okno: moduł z okna, z którego je otwarto
  go(cfg.url && cfg.key ? (reopen && reopen !== 'settings' ? reopen : start0 || 'home') : 'settings');
  if (reopen) setTimeout(() => toast('Naprawiono pamięć lokalną bazy – dane pobrane z serwera od nowa'), 500);
  startDirtyUi({ go });   // znaczniki niezapisanych zmian + okno przy zamykaniu programu
  if (cfg.url && cfg.key) {
    preload(); apiCached('getProductCodes', [], () => {}).catch(() => {});
    watchAccessMatrix();   // tabela uprawnień z bazy (na żywo)
    startWfNotify(ctx);   // dzwoneczek Workflow
    setTimeout(() => import('./views/uwagi.js').then(({ checkUwagiAsks }) => checkUwagiAsks(ctx)).catch(() => {}), 8000);   // skrzynka uwag: pytania „czy działa?” do autora
    import('./swietaRankStore.js').then(({ startSwietaRank }) => startSwietaRank(() => (ctx.user && (ctx.user.name || ctx.user.email)) || '')).catch(() => {});   // ranking polowania na Mikołaje i renifery (Tablica)
    // administrator (GOD): lokalny adres API różny od zapisanego w bazie trafia do bazy (jedno miejsce prawdy dla PC i telefonów)
    // administrator (GOD): lista pracowników z Grafiku → baza (kto ma świąteczny wygaszacz i wojnę bez wpisu w profilu)
    if (ctx.user && grafikLevelOf(ctx.user) === 'god') syncStaffList().catch(() => {});
    if (ctx.user && grafikLevelOf(ctx.user) === 'god') import('./linkStore.js').then(({ publishIfDiffers }) => publishIfDiffers(cfg.url, ctx.user.name || ctx.user.email))
      .then((r) => { if (r && r.changed) toast(`Adres API zapisany w bazie (wersja ${r.ver}) – inne programy pobiorą go przy starcie`); }).catch(() => {});
    import('./views/presence.js').then(({ mountPresence }) => {
      mountPresence(ctx); ctx.presenceNode = document.getElementById('presence-widget');
      const row = document.querySelector('.topbar .tb-row'); if (row && ctx.presenceNode) row.insertBefore(ctx.presenceNode, row.querySelector('.who'));
    }).catch(() => {});   // status i dostępność pracowników (prawy dolny róg)
    if (!isExtraWindow()) import('./views/specDbView.js').then(({ startSpecDbReminder }) => startSpecDbReminder()).catch(() => {});   // baza szczegółospisów: przypomnienie po 7 dniach, potem co godzinę
    if (!isExtraWindow()) import('./prefetch.js').then(({ startBackgroundRefresh }) => startBackgroundRefresh(() => !ctx.user || (ctx.user.permissions || {}).grafik !== 'none')).catch(() => {});
  }
})();
