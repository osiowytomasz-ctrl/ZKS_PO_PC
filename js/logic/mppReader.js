// Czytnik plików Microsoft Project (.mpp, MPP14: Project 2010–2024) w czystym JavaScripcie – bez serwera i bibliotek. Struktura portowana z MPXJ (joniles/mpxj, LGPL) MPP14Reader.
// Wejście: ArrayBuffer pliku; wynik MPP.parse(buf): { props, tasks, resources, assignments, warnings } (zadania: uid, id, level, parent, summary, critical, preds/succs, f – pola wg MPP_FIELDS).
// Używane przez Przeglądarkę MPP w Harmonogramie (views/harmMpp.js, model: logic/mppModel.js).
import { MPP_FIELDS } from './mppFields.js';

/* MPP (Microsoft Project 2010-2024, MPP14) reader in plain JavaScript.
   Structure ported from MPXJ (https://github.com/joniles/mpxj, LGPL) MPP14Reader. */
const MPP = (() => {
  const FIELDS = MPP_FIELDS;
  const u16 = (b, o) => (o + 2 <= b.length) ? (b[o] | (b[o + 1] << 8)) : 0;
  const i32 = (b, o) => (o + 4 <= b.length) ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) : 0;
  const u32 = (b, o) => i32(b, o) >>> 0;
  const f64 = (b, o) => { if (o + 8 > b.length) return 0; const v = new DataView(b.buffer, b.byteOffset + o, 8).getFloat64(0, true); return isNaN(v) ? 0 : v; };
  const i64 = (b, o) => (o + 8 <= b.length) ? new DataView(b.buffer, b.byteOffset + o, 8).getBigInt64(0, true) : 0n;
  const utf16 = (b, o = 0, max = 0) => {
    if (!b || o >= b.length) return '';
    let end = b.length - ((b.length - o) % 2);
    for (let i = o; i < b.length - 1; i += 2) if (b[i] === 0 && b[i + 1] === 0) { end = i; break; }
    if (max > 0 && end - o > max) end = o + max;
    let s = ''; for (let i = o; i + 1 < end + 1 && i < end; i += 2) s += String.fromCharCode(b[i] | (b[i + 1] << 8));
    return s;
  };
  const ascii = (b, o, n) => { let s = ''; for (let i = 0; i < n; i++) { const c = b[o + i]; if (!c) break; s += String.fromCharCode(c); } return s; };

  /* ---------- OLE2 compound file ---------- */
  function cfb(buf) {
    const d = new Uint8Array(buf);
    if (u32(d, 0) !== 0xE011CFD0 || u32(d, 4) !== 0xE11AB1A1) throw new Error('To nie jest plik Microsoft Project (.mpp) – brak nagłówka OLE2.');
    const ss = 1 << u16(d, 30), ms = 1 << u16(d, 32);
    const nFat = u32(d, 44), dirStart = u32(d, 48), cutoff = u32(d, 56);
    const mfStart = u32(d, 60), difStart = u32(d, 68);
    const sec = n => (n + 1) * ss;
    const difat = [];
    for (let i = 0; i < 109; i++) { const v = u32(d, 76 + i * 4); if (v < 0xFFFFFFFA) difat.push(v); }
    let ds = difStart, guard = 0;
    while (ds < 0xFFFFFFFA && guard++ < 100000) {
      const per = ss / 4 - 1;
      for (let i = 0; i < per; i++) { const v = u32(d, sec(ds) + i * 4); if (v < 0xFFFFFFFA) difat.push(v); }
      ds = u32(d, sec(ds) + per * 4);
    }
    const fat = new Uint32Array(difat.length * ss / 4);
    difat.slice(0, nFat || difat.length).forEach((s, k) => { for (let i = 0; i < ss / 4; i++) fat[k * ss / 4 + i] = u32(d, sec(s) + i * 4); });
    const chain = (start, table) => { const r = []; let s = start, g = 0; while (s < 0xFFFFFFFA && s < table.length && g++ < 10000000) { r.push(s); s = table[s]; } return r; };
    const readBig = (start, size) => {
      const out = new Uint8Array(size); let p = 0;
      for (const s of chain(start, fat)) { if (p >= size) break; const n = Math.min(ss, size - p); out.set(d.subarray(sec(s), sec(s) + n), p); p += n; }
      return out;
    };
    const dirSecs = chain(dirStart, fat);
    const dirBytes = new Uint8Array(dirSecs.length * ss);
    dirSecs.forEach((s, k) => dirBytes.set(d.subarray(sec(s), sec(s) + ss), k * ss));
    const ents = [];
    for (let o = 0; o + 128 <= dirBytes.length; o += 128) {
      const nl = u16(dirBytes, o + 64);
      ents.push({ name: utf16(dirBytes.subarray(o, o + Math.max(0, nl - 2))), type: dirBytes[o + 66], l: u32(dirBytes, o + 68), r: u32(dirBytes, o + 72), c: u32(dirBytes, o + 76), start: u32(dirBytes, o + 116), size: u32(dirBytes, o + 120) });
    }
    const root = ents[0];
    const miniStream = readBig(root.start, root.size);
    const mfat = new Uint32Array(chain(mfStart, fat).length * ss / 4);
    chain(mfStart, fat).forEach((s, k) => { for (let i = 0; i < ss / 4; i++) mfat[k * ss / 4 + i] = u32(d, sec(s) + i * 4); });
    const readEntry = e => {
      if (e.size < cutoff) {
        const out = new Uint8Array(e.size); let p = 0;
        for (const s of chain(e.start, mfat)) { if (p >= e.size) break; const n = Math.min(ms, e.size - p); out.set(miniStream.subarray(s * ms, s * ms + n), p); p += n; }
        return out;
      }
      return readBig(e.start, e.size);
    };
    const kids = idx => {
      const m = new Map(), st = [ents[idx].c], seen = new Set();
      while (st.length) { const i = st.pop(); if (i >= ents.length || seen.has(i)) continue; seen.add(i); const e = ents[i]; m.set(e.name, i); st.push(e.l, e.r); }
      return m;
    };
    const node = idx => ({
      name: ents[idx].name,
      has(n) { return kids(idx).has(n); },
      dir(n) { const i = kids(idx).get(n); return i === undefined ? null : node(i); },
      get(n) { const i = kids(idx).get(n); if (i === undefined) return null; return readEntry(ents[i]); },
      names() { return [...kids(idx).keys()]; }
    });
    return node(0);
  }

  /* ---------- MPP components ---------- */
  function props14(b) {
    const m = new Map(); if (!b) return m;
    const count = u16(b, 12); let p = 16, found = 0;
    while (found < count && b.length - p >= 12) {
      const len = i32(b, p), key = i32(b, p + 4); p += 12;
      if (b.length - p < len || len < 1) break;
      m.set(key, b.subarray(p, p + len)); p += len; found++;
      if (len % 2) p++;
    }
    return m;
  }
  function fixedMeta(b, sizeFn) {
    if (!b || u32(b, 0) !== 0xFADFADBA) throw new Error('Uszkodzony blok FixedMeta');
    const itemCount = i32(b, 8), avail = b.length - 16;
    const size = typeof sizeFn === 'number' ? sizeFn : sizeFn(b.length, itemCount);
    const adj = Math.floor(avail / size), arr = [];
    for (let i = 0; i < adj; i++) arr.push(b.subarray(16 + i * size, 16 + (i + 1) * size));
    return { itemCount, adj, get: i => (i >= 0 && i < arr.length) ? arr[i] : null };
  }
  const sizeChooser = (other, sizes) => (fileSize, itemCount) => {
    let size = sizes[0], dist = -Infinity; const avail = fileSize - 16;
    for (const t of sizes) if (avail % t === 0) {
      if (avail / t === other.count) { size = t; break; }
      const td = itemCount * t - avail; if (td <= 0 && td > dist) { size = t; dist = td; }
    }
    return size;
  };
  function fixedData(meta, buf, maxExpected = 0, minSize = 0) {
    const n = meta.adj, arr = new Array(n).fill(null), offs = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      const off = i32(meta.get(i), 4);
      if (off < 0 || off > buf.length) continue;
      let size = (i + 1 === n) ? buf.length - off : i32(meta.get(i + 1), 4) - off;
      if (size === 0) size = minSize;
      const avail = buf.length - off;
      if (size < 0 || size > avail) size = maxExpected === 0 ? avail : Math.min(maxExpected, avail);
      if (maxExpected !== 0 && size > maxExpected) size = maxExpected;
      if (size > 0) { arr[i] = buf.subarray(off, off + size); offs[i] = off; }
    }
    return mkFixed(arr, offs);
  }
  function fixedDataSized(meta, itemSize, buf) {
    const n = meta.adj, arr = new Array(n).fill(null), offs = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      const off = i32(meta.get(i), 4);
      if (off < 0 || off > buf.length) continue;
      const avail = buf.length - off; if (itemSize > avail) itemSize = avail;
      arr[i] = buf.subarray(off, off + itemSize); offs[i] = off;
    }
    return mkFixed(arr, offs);
  }
  function fixedDataBlocks(itemSize, buf) {
    const n = Math.floor(buf.length / itemSize), arr = [], offs = [];
    for (let i = 0; i < n; i++) { arr.push(buf.subarray(i * itemSize, (i + 1) * itemSize)); offs.push(i * itemSize); }
    return mkFixed(arr, offs);
  }
  function mkFixed(arr, offs) {
    const idx = new Map(); offs.forEach((o, i) => { if (!idx.has(o)) idx.set(o, i); });
    return { count: arr.length, get: i => (i >= 0 && i < arr.length) ? arr[i] : null, valid: i => i != null && i >= 0 && i < arr.length, indexOf: o => idx.has(o) ? idx.get(o) : -1 };
  }
  function varMeta12(b) {
    const table = new Map();
    if (!b || b.length < 24) return { table, ids: [] };
    const count = i32(b, 8); let p = 24;
    for (let i = 0; i < count && b.length - p >= 12; i++) {
      const uid = i32(b, p), off = i32(b, p + 4), type = u16(b, p + 8); p += 12;
      if (!table.has(uid)) table.set(uid, new Map());
      table.get(uid).set(type, off);
    }
    return { table, ids: [...table.keys()].sort((a, c) => a - c) };
  }
  function var2Data(meta, b) {
    const cache = new Map();
    const raw = off => {
      if (off == null) return null;
      if (cache.has(off)) return cache.get(off);
      let r = null;
      if (b && off >= 0 && off + 4 <= b.length) { const sz = i32(b, off); if (sz >= 0 && sz <= b.length - off - 4) r = b.subarray(off + 4, off + 4 + sz); }
      cache.set(off, r); return r;
    };
    const get = (id, type) => { const m = meta.table.get(id); return m && type != null ? raw(m.get(type)) : null; };
    return { meta, get, types: id => meta.table.get(id) || new Map() };
  }

  /* ---------- value helpers ---------- */
  const EPOCH = Date.UTC(1983, 11, 31);
  const DAY = 86400000;
  function ts(b, o) {
    if (!b || o + 4 > b.length) return null;
    const days = u16(b, o + 2);
    if (days <= 1 || days === 65535) return null;
    let t = u16(b, o); if (t === 65535) t = 0;
    const r = EPOCH + days * DAY + t * 6000;
    if (days < 100 && (t * 6) % 60 !== 0) return null;
    return r;
  }
  const UNIT_CODES = { 3: 'm', 4: 'em', 5: 'h', 6: 'eh', 7: 'd', 8: 'ed', 9: 'w', 10: 'ew', 11: 'mo', 12: 'emo', 19: '%', 20: 'e%' };
  const durUnits = (v, def) => { const c = v & 0x1F; if (c === 21) return def || 'd'; return UNIT_CODES[c] || 'd'; };
  function adjDuration(P, raw, u) {
    if (raw === -1) return null;
    let v;
    switch (u) {
      case 'd': v = P.minutesPerDay ? raw / (P.minutesPerDay * 10) : 0; break;
      case 'ed': v = raw / 14400; break;
      case 'w': v = P.minutesPerWeek ? raw / (P.minutesPerWeek * 10) : 0; break;
      case 'ew': v = raw / 100800; break;
      case 'mo': v = (P.minutesPerDay * P.daysPerMonth) ? raw / (P.minutesPerDay * P.daysPerMonth * 10) : 0; break;
      case 'emo': v = raw / 432000; break;
      default: v = simpleDuration(raw, u).v;
    }
    return { v, u };
  }
  function simpleDuration(raw, u) {
    const div = { m: 10, em: 10, h: 600, eh: 600, d: 4800, ed: 14400, w: 24000, ew: 100800, mo: 96000, emo: 432000 }[u] || 1;
    return { v: raw / div, u };
  }
  const guid = (b, o) => {
    if (!b || o + 16 > b.length) return null;
    const h = (i) => b[o + i].toString(16).padStart(2, '0');
    return [3, 2, 1, 0].map(h).join('') + '-' + [5, 4].map(h).join('') + '-' + [7, 6].map(h).join('') + '-' + [8, 9].map(h).join('') + '-' + [10, 11, 12, 13, 14, 15].map(h).join('');
  };
  const CONSTRAINTS = ['ASAP', 'ALAP', 'MSO', 'MFO', 'SNET', 'SNLT', 'FNET', 'FNLT'];
  const TASK_TYPES = ['FIXED_UNITS', 'FIXED_DURATION', 'FIXED_WORK'];
  const TIME_UNITS = ['m', 'h', 'd', 'w', 'mo', '%', 'y', 'em', 'eh', 'ed', 'ew', 'emo', 'ey', 'e%'];

  function rtfToText(s) {
    if (!s) return s;
    if (!/^\s*\{\\rtf/.test(s)) return s.trim();
    let out = '', i = 0, depth = 0; const cpm = /\\ansicpg(\d+)/.exec(s); const cp = cpm ? cpm[1] : '1252';
    let skipping = false; const stack = [];
    while (i < s.length) {
      const c = s[i];
      if (c === '{') { stack.push(skipping); depth++; i++; if (s.startsWith('\\*', i)) skipping = true; continue; }
      if (c === '}') { skipping = stack.pop() || false; depth--; i++; continue; }
      if (c === '\\') {
        const m = /^\\([a-zA-Z]+)(-?\d+)? ?|^\\'([0-9a-fA-F]{2})|^\\(.)/.exec(s.slice(i, i + 40));
        if (!m) { i++; continue; }
        i += m[0].length;
        if (m[3]) { if (!skipping) out += hexChar(parseInt(m[3], 16), cp); continue; }
        if (m[4]) { if (!skipping && '\\{}'.includes(m[4])) out += m[4]; continue; }
        const w = m[1];
        if (['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer', 'listtable', 'listoverridetable', 'generator'].includes(w)) skipping = true;
        else if (!skipping) {
          if (w === 'par' || w === 'line') out += '\n';
          else if (w === 'tab') out += '\t';
          else if (w === 'u' && m[2]) { let n = +m[2]; if (n < 0) n += 65536; out += String.fromCharCode(n); if (s[i] === '?') i++; }
        }
        continue;
      }
      if (!skipping && c !== '\r' && c !== '\n') out += c;
      i++;
    }
    return out.replace(/\n{3,}/g, '\n\n').trim();
  }
  function hexChar(n, cp) { if (n < 128) return String.fromCharCode(n); try { return new TextDecoder('windows-' + cp).decode(new Uint8Array([n])); } catch (e) { return String.fromCharCode(n); } }

  /* ---------- Field map ---------- */
  const fieldSize = dt => ({ DATE: 4, INTEGER: 4, DURATION: 4, TIME_UNITS: 2, CONSTRAINT: 2, PRIORITY: 2, PERCENTAGE: 2, TASK_TYPE: 2, ACCRUE: 2, SHORT: 2, BOOLEAN: 2, DELAY: 2, WORKGROUP: 2, RATE_UNITS: 2, EARNED_VALUE_METHOD: 2, RESOURCE_REQUEST_TYPE: 2, CURRENCY: 8, UNITS: 8, RATE: 8, WORK: 8, WORK_UNITS: 1, GUID: 16 }[dt] || 0);
  const CLS = { 0x0B40: 'T', 0x0C40: 'R', 0x0F40: 'A', 0x0D40: 'C' };
  function fieldType(typeValue) {
    const cls = CLS[(typeValue >>> 16) & 0xFFFF]; if (!cls) return null;
    const f = FIELDS[cls][typeValue & 0xFFFF]; if (!f) return null;
    return { cls, name: f[0], dt: f[1], units: f[2] || null };
  }
  function fieldMap(data) {
    const map = new Map(), max = [0, 0];
    if (!data) return { map, max };
    let idx = 0, last = 0, block = 0;
    while (idx + 28 <= data.length) {
      const off = u16(data, idx + 4), typeValue = i32(data, idx + 12), cat = u16(data, idx + 20);
      const type = fieldType(typeValue);
      const varKey = typeValue & 0xFFFF;
      let loc;
      if (cat === 0x0B || cat === 0x64) loc = 'meta';
      else if (off !== 65535) {
        loc = 'fixed';
        if (off < last) block++;
        last = off;
        const sz = type ? fieldSize(type.dt) : 0;
        if (block < 2 && off + sz > max[block]) max[block] = off + sz;
      } else loc = varKey !== 0 ? 'var' : 'unknown';
      if (type) map.set(type.cls + '.' + type.name, { type, loc, block, off, varKey });
      idx += 28;
    }
    return { map, max };
  }
  function readContainer(fm, cls, id, fixed, vd, P) {
    const out = {};
    const read = (item) => {
      const { type, loc, block, off, varKey } = item;
      if (loc === 'fixed') {
        const b = fixed && fixed[block]; if (!b || off >= b.length) return undefined;
        switch (type.dt) {
          case 'DATE': return ts(b, off);
          case 'INTEGER': return i32(b, off);
          case 'DURATION': {
            let u = type.units ? get(type.units) : null; if (!u) u = P.defaultDurationUnits;
            return adjDuration(P, i32(b, off), u);
          }
          case 'TIME_UNITS': return durUnits(u16(b, off), P.defaultDurationUnits);
          case 'CONSTRAINT': return CONSTRAINTS[u16(b, off)] || 'ASAP';
          case 'PRIORITY': return u16(b, off);
          case 'PERCENTAGE': { const v = u16(b, off); return v <= 100 ? v : null; }
          case 'TASK_TYPE': return TASK_TYPES[u16(b, off)] || null;
          case 'CURRENCY': case 'UNITS': { let a = f64(b, off); if (Math.abs(a) < 0.1) a = 0; return a / 100; }
          case 'RATE': return f64(b, off);
          case 'WORK': { let w = f64(b, off); if (Math.abs(w) < 1000) w = 0; return { v: w / 60000, u: 'h' }; }
          case 'SHORT': return u16(b, off);
          case 'BOOLEAN': return u16(b, off) !== 0;
          case 'DELAY': return simpleDuration(u16(b, off), 'h');
          case 'RATE_UNITS': return TIME_UNITS[u16(b, off) - 1] || null;
          case 'GUID': return guid(b, off);
          default: return undefined;
        }
      }
      if (loc === 'var') {
        const raw = vd.get(id, varKey);
        switch (type.dt) {
          case 'STRING': return raw ? utf16(raw) : null;
          case 'NOTES': { if (!raw) return null; let e = raw.indexOf(0); if (e < 0) e = raw.length; let str = ''; for (let i = 0; i < e; i++) str += String.fromCharCode(raw[i]); return rtfToText(str) || null; }
          case 'DATE': return raw && raw.length >= 4 ? ts(raw, 0) : null;
          case 'NUMERIC': return raw && raw.length >= 8 ? f64(raw, 0) : null;
          case 'INTEGER': return raw && raw.length >= 4 ? i32(raw, 0) : 0;
          case 'CURRENCY': { let a = raw && raw.length >= 8 ? f64(raw, 0) : 0; if (Math.abs(a) < 0.1) a = 0; return a / 100; }
          case 'WORK': { let w = raw && raw.length >= 8 ? f64(raw, 0) : 0; if (Math.abs(w) < 1000) w = 0; return { v: w / 60000, u: 'h' }; }
          case 'TIME_UNITS': return durUnits(raw && raw.length >= 2 ? u16(raw, 0) : 0, P.defaultDurationUnits);
          case 'BOOLEAN': return !!(raw && raw.length >= 2 && u16(raw, 0));
          case 'PERCENTAGE': case 'SHORT': return raw && raw.length >= 2 ? u16(raw, 0) : 0;
          case 'GUID': return guid(raw, 0);
          default: return undefined;
        }
      }
      return undefined;
    };
    const memo = new Map();
    const get = (name) => {
      const key = cls + '.' + name;
      if (memo.has(key)) return memo.get(key);
      const it = fm.map.get(key); const v = it ? read(it) : undefined;
      memo.set(key, v); return v;
    };
    for (const [key, it] of fm.map) if (it.type.cls === cls) { const v = get(it.type.name); if (v !== undefined && v !== null) out[it.type.name] = v; }
    return out;
  }

  /* ---------- Summary information (title/author) ---------- */
  function summaryInfo(b) {
    const r = {};
    try {
      if (!b || b.length < 48) return r;
      const off = u32(b, 44);
      const n = u32(b, off + 4);
      const cp = { 2: 'title', 3: 'subject', 4: 'author', 5: 'keywords', 6: 'comments', 8: 'lastAuthor' };
      let codepage = 1252;
      const items = [];
      for (let i = 0; i < n; i++) items.push([u32(b, off + 8 + i * 8), u32(b, off + 12 + i * 8)]);
      for (const [id, po] of items) if (id === 1) codepage = u16(b, off + po + 4);
      for (const [id, po] of items) {
        if (!cp[id]) continue;
        const p = off + po, t = u32(b, p);
        if (t === 30) {
          const len = u32(b, p + 4); const bytes = b.subarray(p + 8, p + 8 + len);
          let s;
          try { s = new TextDecoder(codepage === 65001 ? 'utf-8' : 'windows-' + codepage).decode(bytes); } catch (e) { s = ascii(bytes, 0, len); }
          r[cp[id]] = s.replace(/\0+$/, '');
        } else if (t === 31) { const len = u32(b, p + 4); r[cp[id]] = utf16(b.subarray(p + 8, p + 8 + len * 2)); }
      }
    } catch (e) { }
    return r;
  }

  /* ---------- Main reader ---------- */
  function parse(buffer) {
    const root = cfb(buffer);
    const compObj = root.get('\u0001CompObj');
    let appName = '', format = '';
    if (compObj) {
      let p = 28; const l1 = i32(compObj, p); p += 4; appName = ascii(compObj, p, l1 - 1); p += l1;
      const l2 = i32(compObj, p); p += 4; if (l2 > 0) format = ascii(compObj, p, l2 - 1);
    }
    const vm = /Microsoft\.Project (\d+)\.0/.exec(appName); const appVersion = vm ? +vm[1] : 14;
    if (!/MPP14|MPT14|GLOBAL14/.test(format)) {
      const ver = { 'MSProject.MPP9': 'Project 2000–2003', 'MSProject.MPP12': 'Project 2007', 'MSProject.MPP8': 'Project 98' }[format];
      throw new Error(ver ? `Ten plik zapisano w formacie ${ver}. Przeglądarka obsługuje pliki z Project 2010 i nowszych (MPP14). Otwórz go w MS Project i zapisz ponownie lub wyeksportuj do XML.` : `Nieobsługiwany format pliku: ${format || 'nieznany'}.`);
    }
    const rootProps = props14(root.get('Props14'));
    const pwFlag = rootProps.get(893386752) ? rootProps.get(893386752)[0] : 0;
    if ((pwFlag & 1) && rootProps.get(893386756)) throw new Error('Plik jest zabezpieczony hasłem – nie można go odczytać.');
    const encCode = rootProps.get(893386759) ? rootProps.get(893386759)[0] : 0;
    const mask = pwFlag ? (encCode === 0 ? 0 : (0xFF - encCode) & 0xFF) : 0;
    const enc = b => { if (!b || !mask) return b; const o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b[i] ^ mask; return o; };

    const pdir = root.dir('   114');
    if (!pdir) throw new Error('Nie znaleziono danych projektu w pliku.');
    const props = props14(enc(pdir.get('Props')));
    const pI = k => props.get(k) ? i32(props.get(k), 0) : 0, pS = k => props.get(k) ? u16(props.get(k), 0) : 0;
    const pStr = k => props.get(k) ? utf16(props.get(k)) : null;
    const P = {
      appName, appVersion, format,
      defaultDurationUnits: durUnits(pS(37748757)),
      minutesPerDay: pI(37748765) || 480, minutesPerWeek: pI(37748766) || 2400, daysPerMonth: pS(37753743) || 20,
      startDate: props.get(37748738) ? ts(props.get(37748738), 0) : null,
      finishDate: props.get(37748739) ? ts(props.get(37748739), 0) : null,
      statusDate: props.get(37748805) ? ts(props.get(37748805), 0) : null,
      currencySymbol: pStr(37748752) || '',
      currencyDigits: pS(37748754),
      scheduleFrom: pS(37748740) ? 'FINISH' : 'START',
      ...Object.fromEntries(Object.entries({ title: 37748744, subject: 37748745, author: 37748748, company: 37748736, manager: 37748737, keywords: 37748749, comments: 37748741 }).map(([k, v]) => [k, pStr(v)]).filter(([, v]) => v)),
    };
    const si = summaryInfo(root.get('\u0005SummaryInformation'));
    for (const k of ['title', 'subject', 'author', 'keywords', 'comments']) if (si[k]) P[k] = si[k];
    const dsi = summaryInfo(root.get('\u0005DocumentSummaryInformation'));

    const warnings = [];

    /* --- resources --- */
    const resources = [];
    try {
      const fm = fieldMap(props.get(131093) || props.get(50331669));
      const rd = pdir.dir('TBkndRsc');
      const vm = varMeta12(rd.get('VarMeta')), vd = var2Data(vm, rd.get('Var2Data'));
      const meta = fixedMeta(rd.get('FixedMeta'), 37);
      const fd = fixedData(meta, enc(rd.get('FixedData')));
      const meta2 = fixedMeta(rd.get('Fixed2Meta'), sizeChooser(fd, [50, 51]));
      const fd2 = fixedData(meta2, enc(rd.get('Fixed2Data')));
      const uidOff = fm.map.get('R.UNIQUE_ID') ? fm.map.get('R.UNIQUE_ID').off : 0;
      const rmap = new Map();
      for (let i = 0; i < meta.adj; i++) { const b = fd.get(i); if (!b || b.length < fm.max[0]) continue; const uid = u16(b, uidOff); if (!rmap.has(uid)) rmap.set(uid, i); }
      for (const uid of vm.ids) {
        const off = rmap.get(uid); if (off === undefined) continue;
        const f = readContainer(fm, 'R', uid, [fd.get(off), fd2.get(off)], vd, P);
        const idIt = fm.map.get('R.ID');
        const r = { uid, id: idIt ? i32(fd.get(off), idIt.off) : null, f };
        const md2 = meta2.get(off);
        if (md2) {
          const isMat = appVersion > 14 ? (i32(md2, 8) & 0x10) : (i32(md2, 8) & 0x10);
          r.type = f.TYPE || null;
        }
        resources.push(r);
      }
      // resource type (work / material / cost)
      const rmeta = meta;
      for (const r of resources) {
        const off = rmap.get(r.uid), md = rmeta.get(off), md2 = meta2.get(off);
        const tOff = appVersion > 14 ? 12 : 9, tMask = appVersion > 14 ? 0x10 : 0x02;
        let type = 'WORK';
        if (md && (i32(md, tOff) & tMask) === 0) type = (md2 && (i32(md2, 8) & 0x10)) ? 'COST' : 'MATERIAL';
        r.type = type;
      }
    } catch (e) { warnings.push('Zasoby: ' + e.message); }

    /* --- tasks --- */
    const fm = fieldMap(props.get(131092) || props.get(50331668));
    const td = pdir.dir('TBkndTask');
    const tvm = varMeta12(td.get('VarMeta')), tvd = var2Data(tvm, td.get('Var2Data'));
    const tMeta = fixedMeta(td.get('FixedMeta'), 47);
    const tFd = fixedData(tMeta, td.get('FixedData'), fm.max[0]);
    const tMeta2 = fixedMeta(td.get('Fixed2Meta'), sizeChooser(tFd, [92, 93, 94, 95, 96]));
    const tFd2 = fixedData(tMeta2, td.get('Fixed2Data'));
    const off = n => fm.map.get('T.' + n) ? fm.map.get('T.' + n).off : -1;
    const uidOff = off('UNIQUE_ID');

    const taskMap = new Map();
    for (let i = tMeta.adj - 1; i > 2; i--) {
      const data = tFd.get(i), data2 = tFd2.get(i);
      if (!data || !data2) continue;
      const flags = i32(tMeta.get(i), 0);
      if (flags & 0x02) { const uid = u16(data, 0); if (!taskMap.has(uid)) taskMap.set(uid, null); }
      else if (data.length === 16) { const uid = i32(data, 0); if (!taskMap.has(uid)) taskMap.set(uid, i); }
      else {
        const maxSize = fm.max[0];
        if (maxSize === 0 || Math.floor(data.length * 100 / maxSize) > 75) {
          const uid = i32(data, uidOff);
          if (!taskMap.has(uid) || tvd.types(uid).size > 0) {
            if (!taskMap.has(uid) || (flags & 0x04) === 0) taskMap.set(uid, i);
          }
        }
      }
    }
    const zeroDup = (meta, fdx, i) => fdx.get(i - 1) === null && i32(meta.get(i - 1), 4) === i32(meta.get(i), 4);
    const resolveMeta = i => { while (i > 3 && zeroDup(tMeta, tFd, i) && zeroDup(tMeta2, tFd2, i) && (i32(tMeta.get(i - 1), 0) & 0x06) === 0) i--; return i; };

    const flags1 = appVersion <= 14
      ? [['MILESTONE', 8, 0x20], ['MARKED', 9, 0x40], ['ROLLUP', 10, 0x08], ['HIDE_BAR', 10, 0x80], ['EFFORT_DRIVEN', 11, 0x10]]
      : [['MILESTONE', 10, 0x02], ['MARKED', 12, 0x02], ['ROLLUP', 12, 0x04], ['HIDE_BAR', 12, 0x80], ['EFFORT_DRIVEN', 13, 0x08]];
    const flags2 = appVersion <= 14 ? [['ACTIVE', 8, 0x04], ['TASK_MODE', 8, 0x08]] : [['ACTIVE', 8, 0x40], ['TASK_MODE', 8, 0x80]];

    let tasks = [];
    const byId = new Map();
    const nullOrder = new Map(), taskOrder = [];
    const addNull = (data) => { const nid = i32(data, 4); if (!nullOrder.has(nid)) { const t = { uid: i32(data, 0), id: nid, isNull: true, f: {} }; tasks.push(t); nullOrder.set(nid, t.uid); } };
    const sortedUids = [...taskMap.keys()].sort((a, b) => a - b);
    for (const uid of sortedUids) {
      const o = taskMap.get(uid); if (!tFd.valid(o)) continue;
      let data = tFd.get(o);
      const mi = resolveMeta(o);
      const md = tMeta.get(mi);
      const id = i32(data, off('ID'));
      if (data.length === 16) { addNull(data); continue; }
      if (data.length < fm.max[0]) { const nd = new Uint8Array(fm.max[0] + 8); nd.set(data); data = nd; }
      const md2 = tMeta2.get(mi), data2 = tFd2.get(o);
      const tmp = byId.get(id);
      if (tmp) {
        if (!tvm.table.has(uid)) continue;
        if (tmp.f.NAME == null) { tasks = tasks.filter(x => x !== tmp); byId.delete(id); }
      }
      const f = readContainer(fm, 'T', uid, [data, data2], tvd, P);
      const t = { uid, id, f };
      for (const [n, ofs, m] of flags1) if (md) f[n] = (i32(md, ofs) & m) !== 0;
      for (const [n, ofs, m] of flags2) if (md2) f[n] = (i32(md2, ofs) & m) !== 0;
      t.manual = !!f.TASK_MODE;
      t.expanded = md ? (md[12] & 0x02) === 0 : true;
      if (f.START == null || (f.SCHEDULED_START != null && !t.manual)) f.START = f.SCHEDULED_START ?? null;
      if (f.FINISH == null || (f.SCHEDULED_FINISH != null && !t.manual)) f.FINISH = f.SCHEDULED_FINISH ?? null;
      if (f.DURATION == null || (f.SCHEDULED_DURATION != null && !t.manual)) f.DURATION = f.SCHEDULED_DURATION ?? null;
      if (f.CONSTRAINT_TYPE === 'ALAP') {
        if (f.LATE_START != null && (f.START == null || f.START < f.LATE_START)) f.START = f.LATE_START;
        if (f.LATE_FINISH != null && (f.FINISH == null || f.FINISH < f.LATE_FINISH)) f.FINISH = f.LATE_FINISH;
      } else if ((f.CONSTRAINT_TYPE === 'SNLT' || f.CONSTRAINT_TYPE === 'FNLT') && f.FINISH != null && f.START != null && f.FINISH < f.START) f.FINISH = f.LATE_FINISH;
      if (t.manual) f.DURATION = f.MANUAL_DURATION ?? f.DURATION; else delete f.MANUAL_DURATION;
      if (f.NAME == null && (!f.START || !f.FINISH || !f.CREATED)) { addNull(data); continue; }
      if (!data2 || data2.length < 24) nullOrder.set(id, uid); else taskOrder.push([i64(data2, 16), uid]);
      tasks.push(t); byId.set(id, t);
    }
    // post-process ordering (renumber IDs)
    {
      const byUid = new Map(tasks.map(t => [t.uid, t]));
      taskOrder.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      const map = new Map();
      const inc = (Math.floor(nullOrder.size / 1000) + 1) * 2000;
      let next = byUid.has(0) ? 0 : inc;
      for (const [, uid] of taskOrder) { map.set(next, uid); next += inc; }
      let ins = 0; const offMap = new Map();
      for (const [idv, uid] of [...nullOrder.entries()].sort((a, b) => a[0] - b[0])) {
        const base = (idv - ins) * inc; let target = base;
        const prev = offMap.get(base); let o2 = prev == null ? 0 : prev + 1; ins++;
        while (map.has(target)) { o2++; if (o2 === inc) break; target = base - (inc - o2); }
        offMap.set(base, o2); map.set(target, uid);
      }
      let nid = byUid.has(0) ? 0 : 1;
      for (const k of [...map.keys()].sort((a, b) => a - b)) { const t = byUid.get(map.get(k)); if (t) t.id = nid; nid++; }
    }
    tasks.sort((a, b) => a.id - b.id);

    // structure from outline levels
    const stack = [];
    for (const t of tasks) {
      t.level = t.isNull ? (stack.length ? stack[stack.length - 1].level : 0) : (t.f.OUTLINE_LEVEL ?? (t.uid === 0 ? 0 : 1));
      if (t.isNull) { t.parent = stack.length ? stack[stack.length - 1].parent : null; continue; }
      while (stack.length && stack[stack.length - 1].level >= t.level) stack.pop();
      t.parent = stack.length ? stack[stack.length - 1] : null;
      t.children = [];
      if (t.parent) t.parent.children.push(t);
      stack.push(t);
    }
    // outline numbers
    const counters = [];
    for (const t of tasks) {
      if (t.isNull || t.uid === 0 && t.level === 0) { if (!t.isNull) t.outline = '0'; continue; }
      const L = t.level; counters.length = L; counters[L - 1] = (counters[L - 1] || 0) + 1;
      for (let i = 0; i < L - 1; i++) counters[i] = counters[i] || 0;
      t.outline = counters.slice(0, L).join('.');
    }
    for (const t of tasks) if (!t.isNull) t.summary = t.children.length > 0;
    const toMin = d => d ? d.v * ({ m: 1, em: 1, h: 60, eh: 60, d: P.minutesPerDay, ed: 1440, w: P.minutesPerWeek, ew: 10080, mo: P.minutesPerDay * P.daysPerMonth, emo: 43200, '%': 0, 'e%': 0 }[d.u] ?? 1) : null;
    P.toMinutes = toMin;
    const slackLimit = pI(37748756) * P.minutesPerDay;
    for (const t of tasks) {
      if (t.isNull) continue; const f = t.f;
      if (f.ACTUAL_FINISH != null) f.TOTAL_SLACK = { v: 0, u: f.DURATION ? f.DURATION.u : 'h' };
      else if (f.ACTUAL_START != null) f.TOTAL_SLACK = f.FINISH_SLACK ?? null;
      else if (f.DURATION && f.START_SLACK && f.FINISH_SLACK) f.TOTAL_SLACK = toMin(f.START_SLACK) < toMin(f.FINISH_SLACK) ? f.START_SLACK : f.FINISH_SLACK;
      else f.TOTAL_SLACK = null;
      if (f.WBS == null) f.WBS = t.outline;
      for (const k of ['START', 'FINISH', 'DURATION']) if (f['BASELINE_' + k] == null && f['BASELINE_ESTIMATED_' + k] != null) f['BASELINE_' + k] = f['BASELINE_ESTIMATED_' + k];
      t.critical = f.ACTUAL_FINISH == null && f.TOTAL_SLACK != null && toMin(f.TOTAL_SLACK) <= slackLimit + 1e-6 && (f.PERCENT_COMPLETE || 0) !== 100 && (!t.manual || (f.DURATION_TEXT == null && f.START_TEXT == null && f.FINISH_TEXT == null));
    }

    /* --- relations --- */
    const byUid = new Map(tasks.filter(t => !t.isNull).map(t => [t.uid, t]));
    for (const t of byUid.values()) { t.preds = []; t.succs = []; }
    try {
      const cd = pdir.dir('TBkndCons');
      if (cd) {
        const cm = fixedMeta(cd.get('FixedMeta'), 10);
        const cfd = fixedDataSized(cm, 20, enc(cd.get('FixedData')));
        const p15 = appVersion > 14;
        const duo = p15 ? 18 : 14, dof = p15 ? 14 : 16;
        const TYPES = ['FF', 'FS', 'SF', 'SS'];
        for (let i = 0; i < cm.itemCount; i++) {
          const md = cm.get(i); if (!md || u16(md, 0) !== 0) continue;
          const ix = cfd.indexOf(i32(md, 4)); if (ix === -1) continue;
          const d = cfd.get(ix); if (!d || d.length < 14) continue;
          const a = i32(d, 4), b = i32(d, 8); if (!a || !b || a === b) continue;
          const t1 = byUid.get(a), t2 = byUid.get(b); if (!t1 || !t2) continue;
          if (t2.outline && t1.outline && t2.outline.startsWith(t1.outline + '.')) continue;
          const lag = adjDuration(P, i32(d, dof), durUnits(u16(d, duo)));
          const rel = { uid: i32(d, 0), pred: a, succ: b, type: TYPES[u16(d, 12)] || 'FS', lag };
          t2.preds.push(rel); t1.succs.push(rel);
        }
      }
    } catch (e) { warnings.push('Powiązania: ' + e.message); }

    /* --- assignments --- */
    const assignments = [];
    try {
      const fmA = fieldMap(props.get(131095) || props.get(50331671));
      const ad = pdir.dir('TBkndAssn');
      const avm = varMeta12(ad.get('VarMeta')), avd = var2Data(avm, ad.get('Var2Data'));
      const am = fixedMeta(ad.get('FixedMeta'), 34);
      const afd = fixedDataBlocks(110, enc(ad.get('FixedData')));
      const afd2 = fixedDataBlocks(48, enc(ad.get('Fixed2Data')));
      const rByUid = new Map(resources.map(r => [r.uid, r]));
      const ao = n => fmA.map.get('A.' + n) ? fmA.map.get('A.' + n).off : 0;
      const seen = new Set();
      for (let i = 0; i < am.itemCount; i++) {
        const meta = am.get(i); if (!meta || meta[0] !== 0) continue;
        const ix = afd.indexOf(i32(meta, 4));
        let data = afd.get(ix); if (!data) continue;
        if (data.length < fmA.max[0]) { const nd = new Uint8Array(fmA.max[0]); nd.set(data); data = nd; }
        const tuid = i32(data, ao('TASK_UNIQUE_ID')), ruid = i32(data, ao('RESOURCE_UNIQUE_ID'));
        const t = byUid.get(tuid); if (!t) continue;
        const key = tuid + ':' + ruid; if (seen.has(key)) continue; seen.add(key);
        const uid = i32(data, ao('UNIQUE_ID'));
        const f = readContainer(fmA, 'A', uid, [data, afd2.get(ix)], avd, P);
        const r = rByUid.get(ruid);
        if (ruid === -65535 || !r) continue;
        assignments.push({ uid, task: tuid, resource: ruid, f });
      }
    } catch (e) { warnings.push('Przydziały: ' + e.message); }
    const rByUid = new Map(resources.map(r => [r.uid, r]));
    for (const a of assignments) {
      const t = byUid.get(a.task); const r = rByUid.get(a.resource);
      (t.assignments ||= []).push(a);
      (r.assignments ||= []).push(a);
    }
    for (const t of byUid.values()) {
      const names = (t.assignments || []).map(a => { const r = rByUid.get(a.resource); const nm = r.f.NAME || ''; const u = a.f.ASSIGNMENT_UNITS; return nm + (r.type === 'WORK' && u != null && Math.abs(u - 100) > 0.01 ? `[${+u.toFixed(2)}%]` : ''); }).filter(Boolean);
      t.resourceNames = names.join(', ');
    }
    if (!P.title) { const s = byUid.get(0); if (s && s.f.NAME) P.title = s.f.NAME; }
    if (dsi.title && !P.title) P.title = dsi.title;
    return { props: P, tasks, resources, assignments, warnings };
  }

  return { parse, rtfToText };
})();

export const parseMpp = MPP.parse;
export const rtfToText = MPP.rtfToText;
export default MPP;
