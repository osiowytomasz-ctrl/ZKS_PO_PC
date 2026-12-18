import { h } from '../ui.js';
import { kartaCall } from '../pomiaryStore.js';
import { saveSimState, loadSimState } from '../logic/simSession.js';

/** Funkcje, które strona Pomiary może wołać (jak GasCalls.allowed w aplikacji na Androida). */
export const GAS_ALLOWED = new Set([
  'karta_zapiszPomiar', 'karta_szukajPomiarow', 'karta_wczytajPomiar', 'karta_listaPomiarow',
  'karta_getCurrentUserEmail', 'karta_cacheSave', 'karta_cacheLoad',
]);

const BASE = 'zks-web://app/';
export const WEB_BASE = BASE;   // strony HTML programu (np. Poradnik CNC w ekranie Pomocy)

/** Kotwica dla najbliższego otwarcia strony (np. '#t=<id>' – jedno zagadnienie Poradnika z ekranu Pomoc); zużywana przy montażu. */
let pendingHash = '';
export function setWebHash(hash) { pendingHash = hash || ''; }

const takeHash = () => { const x = pendingHash; pendingHash = ''; return x; };

/** Moduły ze stron HTML w ramce (zks-web://). Wywołania google.script.run trafiają do głównego okna przez postMessage. */
export function mountWeb(el, ctx, mod) {
  el.style.padding = '0';
  el.style.overflow = 'hidden';
  const params = new URLSearchParams({ email: ctx.user?.email || '', name: ctx.user?.name || '' });
  const frame = h('iframe', { class: 'frame', src: BASE + mod.web + (mod.gas ? '?' + params : '') + takeHash(), allow: 'camera; clipboard-write' });
  el.append(frame);

  const reply = (id, ok, payload) => frame.contentWindow && frame.contentWindow.postMessage({ type: 'gas-done', id, ok, payload }, '*');

  const onMessage = async (e) => {
    if (e.source !== frame.contentWindow || !e.data || typeof e.data !== 'object') return;
    const d = e.data;
    if (d.type === 'gas-call') {
      if (!GAS_ALLOWED.has(d.fn)) return reply(d.id, false, { message: `Funkcja „${d.fn}” nie jest dostępna w aplikacji.` });
      // Pomiary: wszystko w bazie Firebase (karta, karta_draft) – bez arkusza
      try { reply(d.id, true, await kartaCall(d.fn, Array.isArray(d.args) ? d.args : [], ctx.user && ctx.user.email)); }
      catch (err) { reply(d.id, false, { message: err.message || 'Błąd serwera.' }); }
    } else if (d.type === 'fs-call') {
      // symulator: foldery programów (tylko wskazane przez użytkownika; patrz src/main/simFiles.cjs)
      const A = Array.isArray(d.args) ? d.args : [];
      const table = { dirs: () => window.zks.simDirs(), pick: () => window.zks.simPick(String(A[0])), set: () => window.zks.simSet(String(A[0]), A[1] || null), list: () => window.zks.simList(String(A[0])), write: () => window.zks.simWrite(String(A[0]), String(A[1]), String(A[2])) };
      const fn = table[d.fn];
      if (!fn) return frame.contentWindow && frame.contentWindow.postMessage({ type: 'fs-done', id: d.id, ok: false, payload: { message: 'Nieznana funkcja.' } }, '*');
      try { frame.contentWindow && frame.contentWindow.postMessage({ type: 'fs-done', id: d.id, ok: true, payload: await fn() }, '*'); }
      catch (err) { frame.contentWindow && frame.contentWindow.postMessage({ type: 'fs-done', id: d.id, ok: false, payload: { message: err.message || 'Błąd.' } }, '*'); }
    } else if (d.type === 'cam-call') {
      // CAM w symulatorze: narzędzia z Assem.Tool (tylko odczyt)
      const A = Array.isArray(d.args) ? d.args : [], cr = (ok, payload) => frame.contentWindow && frame.contentWindow.postMessage({ type: 'cam-done', id: d.id, ok, payload }, '*');
      try {
        const cam = await import('./camBridge.js');
        if (d.fn === 'tools') cr(true, await cam.camTools()); else if (d.fn === 'profile') cr(true, await cam.camProfile(A[0])); else cr(false, { message: 'Nieznana funkcja.' });
      } catch (err) { cr(false, { message: err.message || 'Błąd.' }); }
    } else if (d.type === 'sim-get') {
      // symulator pyta o stan z poprzedniego otwarcia (model 3D i jego położenie trzymane w pamięci sesji programu)
      frame.contentWindow && frame.contentWindow.postMessage({ type: 'sim-restore', state: loadSimState() }, '*');
    } else if (d.type === 'sim-state') {
      saveSimState(d.state);
    } else if (d.type === 'save-file') {
      window.zks.saveFile(String(d.name || 'plik'), String(d.mime || ''), String(d.base64 || ''));
    } else if (d.type === 'print-html') {
      window.zks.printHtml(String(d.html || ''));
    } else if (d.type === 'close') {
      ctx.home();
    }
  };
  window.addEventListener('message', onMessage);
  return () => { window.removeEventListener('message', onMessage); el.style.padding = ''; el.style.overflow = ''; };
}
