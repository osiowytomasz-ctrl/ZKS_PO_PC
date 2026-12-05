// Import skoroszytu R_mm_rrrr.xlsx (arkusz Google pobrany jako .xlsx) do Raportów: obstawa tygodni (Obst_Tn) i karty pracy dni (arkusze dd.mm.rrrr).
// Wejście: arkusze z readXlsx (logic/xlsxRead.js) – { name, cells: Map('B4' → { v }) }; wartości formuł są zapamiętane w pliku, więc nazwiska z formuł też się wczytują.
// Testy: test/raporty-import.test.js.
import { cellKey, rowKey, SLOTS, MAX_OPS, weekStart, dayIndex, emptyRow, parseZtKey, parsePlDate, addDays } from './raporty.js';

const colNum = (L) => { let n = 0; for (const ch of L) n = n * 26 + ch.charCodeAt(0) - 64; return n; };
const colLet = (n) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const SHEET_DATE = /^(\d{2})\.(\d{2})\.(\d{4})$/;
const txt = (v) => (v === null || v === undefined ? '' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(+v.toFixed(4))) : String(v).trim());
const isErr = (s) => /^#(N\/A|REF!|NAME\?|VALUE!|DIV\/0!)/.test(s);
export const isoOfSheet = (name) => { const m = SHEET_DATE.exec(String(name || '').trim()); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };

/** Wartość komórki (tekst, bez błędów formuł). */
function get(ws, ref) { const c = ws.cells.get(ref); const t = c ? txt(c.v) : ''; return isErr(t) ? '' : t; }

/** Obstawa z arkusza Obst_Tn: bloki zmian I/II/III po 20 wierszy (od wierszy 2, 23, 44), kolumny C–I = poniedziałek–niedziela. */
export function parseObstSheet(ws) {
  const cells = {};
  [['I', 2], ['II', 23], ['III', 44]].forEach(([sh, r0]) => {
    for (let s = 0; s < SLOTS; s++) for (let d = 0; d < 7; d++) {
      const v = get(ws, `${colLet(3 + d)}${r0 + s}`);
      if (v && v !== '.') cells[cellKey(sh, s, d)] = v;
    }
  });
  return cells;
}

/** Karta pracy z arkusza dnia: bloki „KARTA PRACY” (kolumna D) – dane w 20 wierszach po trzech wierszach nagłówka. [obst] – obstawa tego tygodnia (do wykrycia ręcznej zmiany nazwiska). */
export function parseDaySheet(ws, iso, obst = {}) {
  const heads = [];
  for (let r = 1; r <= ws.maxRow; r++) if (get(ws, `D${r}`) === 'KARTA PRACY') heads.push(r);
  const rows = {}, d = dayIndex(iso);
  ['I', 'II', 'III'].forEach((sh, bi) => {
    const r0 = (heads[bi] || 0) + 3; if (!heads[bi]) return;
    for (let s = 0; s < SLOTS; s++) {
      const r = r0 + s, name = get(ws, `B${r}`), lines = get(ws, `D${r}`).split('\n');
      const ops = Array.from({ length: MAX_OPS }, () => ({ t: '', c: '', h: '' }));
      let next = 0;
      for (const line of lines) {
        if (!line.trim()) continue;
        const m = /^\s*([1-4])\s*\.\s*(.*)$/.exec(line), i = m ? Number(m[1]) - 1 : Math.min(MAX_OPS - 1, next);
        ops[i].t = (m ? m[2] : line).trim(); next = i + 1;
      }
      for (let i = 0; i < MAX_OPS; i++) { ops[i].c = get(ws, `${colLet(5 + i)}${r}`); ops[i].h = get(ws, `${colLet(9 + i)}${r}`); }
      let last = ops.length - 1; while (last >= 0 && !(ops[last].t || ops[last].c || ops[last].h)) last--;   // numery operacji 1–4 zostają na swoich miejscach (lp ZT)
      const row = { ...emptyRow(), ops: ops.slice(0, last + 1), g: get(ws, `M${r}`), ng: get(ws, `N${r}`), mb: get(ws, `O${r}`) };
      const any = row.ops.length || row.g || row.ng || row.mb;
      if (!any && !name) continue;
      if (name) row.n = name;   // nazwisko zapisane w karcie – historia nie zależy od obstawy ani Grafiku
      rows[rowKey(sh, s)] = row;
    }
  });
  return rows;
}

/**
 * Arkusz ZT-baza (jedna linia na pracownika × operację 1–4 × dzień; klucz „lp” = PO_{dzień}.{zmiana}{operacja}{wiersz}): odtwarza obstawę i karty pracy dni.
 * Kolumny: A lp, B data, C zmiana, D poz, E pracownik, F komis PO, G operacja, H konto (komis obciążony), I godz., J nadgodziny. Wartości błędów (#REF!) pomijane.
 */
export function parseZtBaza(ws) {
  const weeks = {}, days = {}, noDate = new Set();
  const num = (t) => { const x = Number(String(t).replace(',', '.')); return Number.isFinite(x) ? x : 0; };
  for (let r = 2; r <= ws.maxRow; r++) {
    const key = parseZtKey(get(ws, `A${r}`)); if (!key) continue;
    const iso = parsePlDate(get(ws, `B${r}`)); if (!iso) { noDate.add(get(ws, `B${r}`)); continue; }
    const name = get(ws, `E${r}`); if (!name) continue;
    if (dayIndex(iso) !== key.day) continue;                                  // data niezgodna z numerem dnia w kluczu – pomijamy
    const mon = weekStart(iso);
    weeks[mon] = weeks[mon] || {}; weeks[mon][cellKey(key.shift, key.slot, key.day)] = name;
    const t = get(ws, `G${r}`), c = get(ws, `H${r}`), h = get(ws, `I${r}`), ng = get(ws, `J${r}`);
    days[iso] = days[iso] || {};
    const row = days[iso][rowKey(key.shift, key.slot)] = days[iso][rowKey(key.shift, key.slot)] || { ...emptyRow(), n: name, _ng: 0, _h: 0 };
    if (t || c || h) {
      while (row.ops.length < key.op) row.ops.push({ t: '', c: '', h: '' });
      row.ops[key.op - 1] = { t, c, h }; row._h += num(h); row._ng += num(ng);
    }
  }
  // godziny karty: nadgodziny = suma nadgodzin operacji, godziny zwykłe = reszta
  for (const rows of Object.values(days)) for (const row of Object.values(rows)) {
    if (row._h) { row.ng = row._ng ? String(row._ng) : ''; row.g = row._h - row._ng > 0 ? String(+(row._h - row._ng).toFixed(2)) : ''; }
    delete row._h; delete row._ng;
  }
  return { weeks, days, noDate: noDate.size };
}

/**
 * Cały skoroszyt → { weeks: { poniedziałek: cells }, days: { iso: rows }, report }. Tydzień obstawy = tydzień dni, których arkusze wskazują na dany Obst_Tn
 * (komórka B1 arkusza dnia). Arkusze dni bez żadnych danych pomijane.
 */
export function parseWorkbook(sheets) {
  const byName = new Map(sheets.map((s) => [s.name, s]));
  const weeks = {}, days = {}, report = { obstSheets: [], daySheets: [], skipped: [] };
  const dayList = sheets.filter((s) => isoOfSheet(s.name));
  const obstOfWeek = {};
  for (const ws of dayList) {
    const iso = isoOfSheet(ws.name), ref = get(ws, 'B1');
    if (ref && byName.has(ref) && !obstOfWeek[weekStart(iso)]) obstOfWeek[weekStart(iso)] = ref;
  }
  for (const [monday, name] of Object.entries(obstOfWeek)) {
    const cells = parseObstSheet(byName.get(name));
    if (Object.keys(cells).length) { weeks[monday] = cells; report.obstSheets.push({ sheet: name, monday, people: new Set(Object.values(cells)).size, cells: Object.keys(cells).length }); }
  }
  for (const ws of dayList) {
    const iso = isoOfSheet(ws.name), rows = parseDaySheet(ws, iso, weeks[weekStart(iso)] || {});
    const filled = Object.values(rows).filter((r) => r.ops.length || r.g || r.ng || r.mb).length;
    if (!Object.keys(rows).length) { report.skipped.push(ws.name); continue; }
    days[iso] = rows; report.daySheets.push({ sheet: ws.name, iso, rows: Object.keys(rows).length, filled, hidden: false });
  }
  // ZT-baza uzupełnia dni i tygodnie, których nie ma w arkuszach dni (historia po usunięciu arkuszy)
  const zb = byName.get('ZT-baza');
  if (zb) {
    const z = parseZtBaza(zb); report.zt = { days: 0, weeks: 0 };
    for (const [mon, cells] of Object.entries(z.weeks)) if (!weeks[mon]) { weeks[mon] = cells; report.zt.weeks++; report.obstSheets.push({ sheet: 'ZT-baza', monday: mon, people: new Set(Object.values(cells)).size, cells: Object.keys(cells).length }); }
    for (const [iso, rows] of Object.entries(z.days)) if (!days[iso] && Object.keys(rows).length) {
      days[iso] = rows; report.zt.days++;
      report.daySheets.push({ sheet: 'ZT-baza', iso, rows: Object.keys(rows).length, filled: Object.values(rows).filter((r) => r.ops.length).length, hidden: false });
    }
  }
  report.daySheets.sort((a, b) => a.iso.localeCompare(b.iso)); report.obstSheets.sort((a, b) => a.monday.localeCompare(b.monday));
  return { weeks, days, report };
}
export { colNum };
