// Odczyt kodu QR (i kodów kreskowych) z pliku obrazu – skaner z obrazu na PC.
// Najpierw BarcodeDetector (jeśli wersja go ma), potem biblioteka html5-qrcode (ZXing) wczytywana na żądanie.

let libLoading = null;
function loadLib() {
  if (window.__Html5QrcodeLibrary__) return Promise.resolve();
  if (!libLoading) libLoading = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'vendor/html5-qrcode.min.js';
    s.onload = () => res(); s.onerror = () => { libLoading = null; rej(new Error('Nie wczytano biblioteki QR.')); };
    document.head.append(s);
  });
  return libLoading;
}

/** Pierwszy plik obrazu z listy plików (drop, schowek, wybór pliku); brak – null. */
export function imageFileOf(files) {
  return Array.from(files || []).find((f) => f && /^image\//.test(f.type || '')) || null;
}

async function viaDetector(file) {
  if (!('BarcodeDetector' in window) || typeof createImageBitmap !== 'function') return null;
  try {
    const bmp = await createImageBitmap(file);
    const found = await new BarcodeDetector().detect(bmp);
    bmp.close?.();
    const hit = found.find((b) => b.rawValue && b.rawValue.trim());
    return hit ? hit.rawValue.trim() : null;
  } catch (e) { return null; }
}

/** Zmniejsza duże zdjęcia (ZXing jest wolny i gubi kody na bardzo dużych obrazach). */
async function shrink(file, max = 1600) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (k >= 1) { bmp.close?.(); return file; }
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return blob ? new File([blob], 'qr.png', { type: 'image/png' }) : file;
  } catch (e) { return file; }
}

async function viaZxing(file) {
  await loadLib();
  const L = window.__Html5QrcodeLibrary__;
  const host = document.createElement('div');
  host.id = 'qrimg-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  host.style.cssText = 'position:fixed;left:-9999px;top:0;width:10px;height:10px;overflow:hidden';
  document.body.append(host);
  const q = new L.Html5Qrcode(host.id, { verbose: false });
  try {
    for (const f of [file, await shrink(file)]) {
      try { const t = await q.scanFile(f, false); if (t && String(t).trim()) return String(t).trim(); } catch (e) { /* następna próba */ }
    }
    return null;
  } finally { try { q.clear(); } catch (e) { /* */ } host.remove(); }
}

/** Tekst kodu z obrazu albo null, gdy na obrazie nie znaleziono kodu. */
export async function decodeImage(file) {
  return (await viaDetector(file)) || (await viaZxing(file));
}
