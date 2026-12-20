// Wersja ZKS PO na iPhone'a: Skaner i Chat (status + komunikator) – ten sam kod i te same zasady co w programie PC i aplikacji na Androida.
// Strona działa w Safari (po „Dodaj do ekranu początkowego” – jak aplikacja). Klucz użytkownika i adres API jak w aplikacji na Androida:
// adres pobiera się sam z bazy, wpisuje się tylko klucz.
import { createZks } from './shim.js';
import { installBarcodeDetector } from './barcode-shim.js';
import { VERSION } from './version.js';
import { grafikAccess, grafikLevelOf } from './js/logic/grafikAccess.js';
import { appAccess } from './js/logic/toolroomAccess.js';
import { moduleLevelOf } from './js/logic/moduleLevels.js';
import { tablicaAccess } from './js/logic/tablicaAccess.js';
import { harmAccess, legacyLevel } from './js/logic/harmAccess.js';
import { personalOn, fine } from './js/logic/accessOverlay.js';
import { watchAccessMatrix, setAccessUser, onProfilesChange } from './js/accessMatrixStore.js';
import { harmLevel } from './js/fb.js';
import { searchAccess } from './js/views/searchModule.js';

window.zks = createZks({ storage: window.localStorage, version: VERSION });
installBarcodeDetector(window);   // Safari nie ma BarcodeDetector – odczyt kodów robi ZXing

const { h, clear, api, toast, modal } = await import('./js/ui.js');

const root = document.getElementById('app');
const ctx = { user: null, version: VERSION, platform: 'ios', go() {}, canWrite: () => true };
// poziomy jak w programie PC (ctx.level używają m.in. widoki skanera)
ctx.level = (perm) => {
  if (!ctx.user) return 'none';
  const have = (ctx.user.permissions || {})[perm] || 'none';
  if (perm === 'plan' && have === 'write' && !appAccess(moduleLevelOf(ctx.user, 'plan')).editPlan) return 'read';   // CLERIK i TOURIST: Plan tylko do przeglądania
  return have;
};
ctx.grafikAcc = () => grafikAccess(grafikLevelOf(ctx.user));
ctx.acc = (key) => grafikAccess(moduleLevelOf(ctx.user, key), key);   // poziom w module [key]   // Grafik: GOD / MASTER / CLERIK / TOURIST jak w programie PC

/** Ekran logowania: klucz użytkownika (adres API zwykle pobiera się z bazy; gdy go nie ma – pole adresu). */
async function loginView(message = '') {
  const cfg = await window.zks.getSettings();
  const needUrl = !cfg.url;
  const url = h('input', { type: 'url', placeholder: 'https://script.google.com/macros/s/…/exec', value: cfg.url, autocapitalize: 'off', spellcheck: 'false' });
  const key = h('input', { type: 'password', placeholder: 'Klucz użytkownika', value: cfg.key, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  const err = h('div', { class: 'err', style: { marginTop: '8px', whiteSpace: 'pre-wrap' } }, message);
  const go = async () => {
    err.textContent = '';
    if (needUrl) { const c = await window.zks.checkLink(url.value); if (!c.ok) { err.textContent = c.error; return; } url.value = c.url; }
    await window.zks.saveSettings({ url: url.value, key: key.value });
    start();
  };
  clear(root).append(h('div', { class: 'm-main' }, h('div', { class: 'm-login' },
    h('div', { style: { textAlign: 'center', marginBottom: '8px' } }, h('img', { src: 'img/logo.png', style: { height: '64px', background: '#fff', padding: '3px' } })),
    h('h2', { style: { margin: '4px 0 8px' } }, 'ZKS PO – logowanie'),
    h('p', { class: 'muted' }, needUrl ? 'Wpisz adres API i swój klucz użytkownika (klucz dostajesz od administratora).' : 'Wpisz swój klucz użytkownika (dostajesz go od administratora). Adres API pobiera się sam.'),
    needUrl ? h('div', { style: { marginBottom: '8px' } }, url) : null, key,
    h('button', { class: 'btn primary', onclick: go }, 'Zaloguj'), err)));
}

async function shell() {
  const scanEl = h('div', { style: { minHeight: '100%' } });
  const main = h('div', { class: 'm-main' }, scanEl);
  const badge = h('span', { class: 'm-badge', style: { display: 'none' } });
  const scanBtn = h('button', { class: 'on', onclick: () => select('scan') }, 'Skaner');
  const chatBtn = h('button', { onclick: () => select('chat') }, 'Chat', badge);
  const wfBtn = h('button', { class: 'm-wf', onclick: () => select('wf') }, 'Tablica');
  // Grafik i Plan – te same widoki co w programie PC (dane na żywo z bazy); przyciski tylko dla tych, którzy mają dostęp
  const grBtn = h('button', { class: 'm-grafik', onclick: () => select('grafik') }, 'Grafik');
  const plBtn = h('button', { class: 'm-plan', onclick: () => select('plan') }, 'Plan');
  // Harmonogram (z przeglądarką MPP) i Raporty – te same widoki co w programie PC; profil osobisty (np. Dyrektor) może zostawić tylko je
  const hrBtn = h('button', { class: 'm-harm', onclick: () => select('harm') }, 'Harmonogram');
  const rpBtn = h('button', { class: 'm-rap', onclick: () => select('rap') }, 'Raporty');
  // Wyszukiwarka (KT i KTK) – ten sam moduł co w programie PC; czytanie folderów działa w Chrome / Edge na komputerze (iPhone – komunikat)
  const szBtn = h('button', { class: 'm-szuk', onclick: () => select('szuk') }, 'Wyszukiwarka');
  const hasGrafik = ctx.grafikAcc().view, hasPlan = ((ctx.user && ctx.user.permissions) || {}).plan && ctx.level('plan') !== 'none' && personalOn('plan.editPlan', 'view');
  const hasScan = personalOn('skaner.enter', 'view');
  const hasBoard = tablicaAccess(moduleLevelOf(ctx.user, 'tablica')).view;
  const hasHarm = harmAccess(harmLevel() ?? moduleLevelOf(ctx.user, 'harmonogram') ?? legacyLevel(ctx.user && ctx.user.permissions)).view && personalOn('harmonogram.harmonogram', 'view');
  const hasRap = !!ctx.acc('mistrz').raporty;
  const hasSearch = searchAccess(ctx.user).any;
  const tl = moduleLevelOf(ctx.user, 'tablica'), hasChat = fine('chat.enter', tl, true, 'view') && fine('chat.chat', tl, true, 'view');
  const modEl = h('div', { class: 'm-main m-tab-mod', style: { display: 'none' } });
  let modCleanup = null;
  const head = h('div', { class: 'm-head' }, h('img', { src: 'img/logo.png', alt: 'ZKS PO' }),
    h('div', { class: 'm-title' }, h('b', {}, (ctx.user && (ctx.user.name || ctx.user.email)) || ''), h('span', {}, `ZKS PO · iPhone · wersja ${VERSION}`)),
    h('span', { id: 'm-bell' }),
    h('button', { onclick: menu, title: 'Ustawienia' }, '⚙'));
  const wfEl = h('div', { class: 'm-main m-tab-wf', style: { display: 'none' } });
  clear(root).append(head, main, wfEl, modEl, h('div', { class: 'm-nav' }, hasScan ? scanBtn : null, hasGrafik ? grBtn : null, hasPlan ? plBtn : null, hasHarm ? hrBtn : null, hasRap ? rpBtn : null, hasSearch ? szBtn : null, hasBoard ? wfBtn : null, hasChat ? chatBtn : null));

  // Tablica (Workflow) i powiadomienia – ten sam kod i te same zasady co w programie PC (zmiany tylko MASTER i GOD, inni przeglądają)
  const { createWorkflow } = await import('./js/views/workflow.js');
  const { startWfNotify, bellButton } = await import('./js/views/wfBell.js');
  const { createInfoBoard } = await import('./js/views/infoBoard.js');
  const wf = createWorkflow(ctx), board = createInfoBoard(ctx);
  wfEl.append(h('div', { class: 'panel', style: { margin: '8px', padding: '6px' } }, board.node, wf.node));
  document.getElementById('m-bell').append(bellButton(ctx));
  // licznik nieprzeczytanych powiadomień także na ikonie aplikacji (iOS 16.4+, aplikacja dodana do ekranu początkowego)
  const bellHost = document.getElementById('m-bell');
  const paintAppBadge = () => { const n = parseInt((bellHost.querySelector('.bell-badge') || {}).textContent, 10) || 0; try { if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()); } catch { /* bez licznika na ikonie */ } };
  new MutationObserver(paintAppBadge).observe(bellHost, { childList: true, subtree: true, characterData: true });
  startWfNotify(ctx);                                  // nasłuch zadań: dzwonek, wyskakujące komunikaty, powiadomienia systemowe (gdy aplikacja otwarta)
  let wfLoaded = false;

  if (hasScan) { const { mountScanner } = await import('./js/views/scanner.js'); mountScanner(scanEl, ctx); }
  const { mountPresence } = await import('./js/views/presence.js');
  const presence = mountPresence(ctx);   // okno statusu i komunikatora (tu: pełny ekran po wybraniu „Chat”)
  presence.toggle(false);

  // licznik nieprzeczytanych i dostępnych z „pigułki” okna statusu przenosimy na przycisk Chat
  const pill = document.querySelector('.presence-pill');
  const mirror = () => { const un = pill && pill.querySelector('.presence-unread'); badge.textContent = un ? un.textContent : ''; badge.style.display = un ? '' : 'none'; };
  if (pill) new MutationObserver(mirror).observe(pill, { childList: true, subtree: true, characterData: true });
  mirror();

  function closeMod() { if (modCleanup) { try { modCleanup(); } catch { /* ignorujemy */ } modCleanup = null; } clear(modEl); }
  async function openMod(what) {
    closeMod();
    const host = h('div', { class: 'm-mod-host' }); modEl.append(host);
    host.append(h('p', { class: 'muted', style: { padding: '12px' } }, 'Ładowanie…'));
    try {
      const mod = what === 'grafik' ? (await import('./js/views/grafik.js')).mountGrafik
        : what === 'plan' ? (await import('./js/views/plan.js')).mountPlan
          : what === 'harm' ? (await import('./js/views/harmLive.js')).mountHarmLive
          : what === 'szuk' ? (await import('./js/views/searchModule.js')).mountSearch
            : (await import('./js/views/raporty.js')).mountRaporty;
      if (current !== what) return;                         // w międzyczasie wybrano inną kartę
      clear(host);
      const r = await mod(host, ctx);
      // pasek narzędzi (daty, filtry, przyciski) zwinięty – tabela dostaje cały ekran; przycisk „Narzędzia” rozwija go
      const tools = h('button', { class: 'btn small m-tools-btn', onclick: () => { const open = host.classList.toggle('m-tools-open'); tools.textContent = open ? 'Narzędzia ▴' : 'Narzędzia ▾'; } }, 'Narzędzia ▾');
      host.prepend(tools);
      if (typeof r === 'function') { if (current === what) modCleanup = r; else r(); }
    } catch (e) { clear(host); host.append(h('p', { class: 'err', style: { padding: '12px' } }, 'Nie można otworzyć: ' + (e.message || e))); }
  }
  const MODS = ['grafik', 'plan', 'harm', 'rap', 'szuk'];
  let current = 'scan';
  function select(what) {
    const chat = what === 'chat', tab = what === 'wf', mod = MODS.includes(what);
    const prev = current; current = what;
    scanBtn.className = what === 'scan' ? 'on' : ''; wfBtn.className = (tab ? 'on ' : '') + 'm-wf'; chatBtn.className = chat ? 'on' : '';
    grBtn.className = (what === 'grafik' ? 'on ' : '') + 'm-grafik'; plBtn.className = (what === 'plan' ? 'on ' : '') + 'm-plan';
    hrBtn.className = (what === 'harm' ? 'on ' : '') + 'm-harm'; rpBtn.className = (what === 'rap' ? 'on ' : '') + 'm-rap'; szBtn.className = (what === 'szuk' ? 'on ' : '') + 'm-szuk';
    main.style.display = what === 'scan' || chat ? '' : 'none';
    main.style.visibility = chat ? 'hidden' : 'visible';   // przy Chacie układ zostaje (dolny pasek na swoim miejscu), kamera i pola Skanera ukryte
    wfEl.style.display = tab ? '' : 'none';
    modEl.style.display = mod ? '' : 'none';
    if (mod) { if (prev !== what) openMod(what); } else if (MODS.includes(prev)) closeMod();   // widok Grafiku / Planu działa tylko na swojej karcie (bez zbędnego nasłuchu bazy)
    if (tab && !wfLoaded) { wfLoaded = true; wf.refresh(); board.refresh(); }
    presence.toggle(chat);
  }
  ctx.go = () => select('wf');                         // kliknięcie powiadomienia w dzwonku otwiera Tablicę
  document.addEventListener('visibilitychange', () => { if (!document.hidden && wfLoaded) { wf.refresh(); board.refresh(); } });   // po powrocie do aplikacji – świeże dane
  select(hasScan ? 'scan' : hasHarm ? 'harm' : hasRap ? 'rap' : hasBoard ? 'wf' : hasGrafik ? 'grafik' : 'chat');   // pierwsza dostępna karta
  // zmiana profilu osobistego / tabeli uprawnień przez GOD – karty budują się od nowa
  const navSig = () => [personalOn('skaner.enter', 'view'), personalOn('harmonogram.harmonogram', 'view'), !!ctx.acc('mistrz').raporty, searchAccess(ctx.user).any, tablicaAccess(moduleLevelOf(ctx.user, 'tablica')).view].join();
  const sig0 = navSig();
  const offProf = onProfilesChange(() => { if (navSig() !== sig0) { offProf(); location.reload(); } });

  function menu() {
    const out = h('div', {},
      h('p', {}, `Zalogowano: ${(ctx.user && (ctx.user.name || ctx.user.email)) || '—'}`),
      h('p', { class: 'muted' }, `Wersja ${VERSION}. Skaner i komunikator działają jak w aplikacji na Androida.`),
      h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
        h('button', { class: 'btn', onclick: () => location.reload() }, 'Odśwież aplikację'),
        h('button', { class: 'btn', onclick: async () => { await window.zks.saveSettings({ url: (await window.zks.getSettings()).url, key: '' }); location.reload(); } }, 'Wyloguj (usuń klucz)')));
    const mm = modal('Ustawienia', h('div', {}, out, h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => mm.close() }, 'Zamknij'))));
  }
}

async function start() {
  try { await window.zks.syncLink(false); } catch { /* bez połączenia z bazą zostaje adres lokalny */ }
  const cfg = await window.zks.getSettings();
  if (!cfg.key || !cfg.url) { await loginView(); return; }
  clear(root).append(h('div', { class: 'm-main' }, h('p', { style: { color: '#fff', padding: '16px' } }, 'Łączenie…')));
  try { ctx.user = await api('api_whoami', []); }
  catch (e) { await loginView('Nie zalogowano: ' + (e.message || e)); return; }
  // tabela uprawnień i profil osobisty (np. Dyrektor) – przed zbudowaniem kart; najwyżej 4 s czekania na bazę (potem kopia z pamięci)
  setAccessUser(ctx.user && ctx.user.email, ctx.user && ctx.user.name);
  await new Promise((res) => { const off = onProfilesChange(() => { off(); res(); }); setTimeout(res, 4000); watchAccessMatrix(); });
  await shell();
}

// Safari na iPhone'ie nie wysyła „dblclick” przy podwójnym stuknięciu – dodajemy je (edycja komórek tabel jak dwuklik na komputerze)
let lastTap = { t: 0, el: null };
document.addEventListener('touchend', (e) => {
  const el = e.target, now = Date.now();
  if (lastTap.el === el && now - lastTap.t < 350 && el.closest && el.closest('td, th')) {
    const t = e.changedTouches[0];
    el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: t.clientX, clientY: t.clientY }));
    lastTap = { t: 0, el: null };
  } else lastTap = { t: now, el };
}, { passive: true });

window.addEventListener('unhandledrejection', (e) => { try { toast('Błąd: ' + ((e.reason && e.reason.message) || e.reason), true); } catch { /* bez komunikatu */ } });
start();
