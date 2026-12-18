// Indeks plików dysku w przeglądarce / oknie programu (bez Node): plik IXD4 (*.idx, np. Baza_plikow.idx – wszystkie pliki dysku Z:\ z datą i wielkością)
// albo JSON (po przetłumaczeniu .idx → .json w programie PC, albo baza harmonogramów zapisana przez „Szukaj w lokalizacji”). Układ IXD4 – src/main/ixd4.cjs.
// Zwracane są tylko pliki spełniające [keep(path)] (np. harmonogramy .mpp) – z 464 tys. plików zostaje kilka tysięcy obiektów.

const FT_EPOCH = 11644473600000;
const dec = new TextDecoder('utf-16le'), dec8 = new TextDecoder();

/** IXD4 z ArrayBuffer → { created (ms), root, total, files: [{ path, mtime, size }] } (tylko keep(path)). Błąd przy złym formacie. */
export function parseIxd4(buf, keep = () => true) {
  const v = new DataView(buf), b = new Uint8Array(buf); let p = 4;
  if (buf.byteLength < 32 || dec8.decode(b.subarray(0, 4)) !== 'IXD4') throw new Error('To nie jest indeks plików IXD4.');
  const need = (n) => { if (p + n > buf.byteLength) throw new Error('Indeks jest uszkodzony (koniec pliku w środku danych).'); };
  const u32 = () => { need(4); const x = v.getUint32(p, true); p += 4; return x; };
  const u64 = () => { need(8); const lo = v.getUint32(p, true), hi = v.getUint32(p + 4, true); p += 8; return hi * 4294967296 + lo; };
  const str = () => { const n = u32(); need(2 * n); const t = dec.decode(b.subarray(p, p + 2 * n)); p += 2 * n; return t; };
  u32(); const created = Math.round(u64() / 10000 - FT_EPOCH); u32(); u32(); const root = str();
  const n = u32(), hit = [];
  for (let i = 0; i < n; i++) { const s = str(); if (keep(s)) hit.push([i, s]); }
  const base = p; need(16 * n);
  const files = hit.map(([i, path]) => { p = base + 16 * i; const mt = u64(), size = u64(); return { path, mtime: Math.round(mt / 10000 - FT_EPOCH), size }; });
  return { created, root, total: n, files };
}

/** Indeks JSON ({ created, root, files: [{ path, modified|mtime, size }] }) → jak parseIxd4. */
export function parseIndexJson(text, keep = () => true) {
  const o = JSON.parse(text);
  if (!o || !Array.isArray(o.files)) throw new Error('Plik nie jest indeksem plików.');
  const files = o.files.filter((f) => f && typeof f.path === 'string' && keep(f.path))
    .map((f) => ({ path: f.path, size: Number(f.size) || 0, mtime: typeof f.modified === 'string' ? Date.parse(f.modified) || 0 : Number(f.mtime) || 0 }));
  return { created: typeof o.created === 'string' ? Date.parse(o.created) || 0 : Number(o.created) || 0, root: String(o.root || ''), total: Number(o.fileCount) || o.files.length, files, format: o.format || '' };
}

/** Indeks z pliku (ArrayBuffer): IXD4 albo JSON. */
export function parseIndex(buf, keep) {
  const b = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
  return dec8.decode(b) === 'IXD4' ? parseIxd4(buf, keep) : parseIndexJson(dec8.decode(buf), keep);
}

/** Ścieżka z indeksu → { dirs, name } (podział na „\” i „/”, bez litery dysku „Z:”). */
export function splitPath(path) {
  const ps = String(path).split(/[\\/]+/).filter(Boolean);
  if (ps.length && /^[A-Za-z]:$/.test(ps[0])) ps.shift();
  const name = ps.pop() || '';
  return { dirs: ps, name };
}

/** Baza harmonogramów do zapisania obok plików (JSON, jeden plik na wiersz – czytelny w edytorze, zgodny z parseIndexJson). */
export function indexJson({ root, created = Date.now(), files }) {
  const iso = (ms) => new Date(ms || 0).toISOString();
  const out = ['{', `"format": "ZKS-MPP", "created": ${JSON.stringify(iso(created))}, "root": ${JSON.stringify(root)}, "fileCount": ${files.length},`, '"files": ['];
  files.forEach((f, i) => out.push(JSON.stringify({ path: [...f.dirs, f.name].join('/'), modified: iso(f.mod), size: f.size || 0 }) + (i < files.length - 1 ? ',' : '')));
  out.push(']', '}');
  return out.join('\n');
}
