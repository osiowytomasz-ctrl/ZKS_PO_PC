// Model harmonogramu z pliku MS Project (.mpp) dla Przeglądarki MPP w Harmonogramie (views/harmMpp.js). Czysta logika (bez DOM) – testy: test/mpp-model.test.js.
// Wejście: wynik logic/mppReader.js (parseMpp). Zależności z pliku są przepisane na język programu:
//  – numer zadania (lp.) = WBS z pliku (a gdy go brak – numeracja konspektu 1, 1.1, 1.2…), poprzedniki trafiają do kolumn Z1–Z4 jak w Harmonogramie
//    (zapis „2.3”, a przy relacji innej niż zakończenie→rozpoczęcie lub z opóźnieniem: „2.3 RR+2d”), pełna lista poprzedników i następników – w kolumnach/oknie szczegółów;
//  – typy relacji po polsku: ZR (zakończenie→rozpoczęcie, jak w programie), RR, ZZ, RZ; opóźnienie/wyprzedzenie jako +2d / −4h.

export const REL = { FS: 'ZR', SS: 'RR', FF: 'ZZ', SF: 'RZ' };
export const REL_LONG = { FS: 'Zakończenie → Rozpoczęcie (czeka na koniec poprzednika)', SS: 'Rozpoczęcie → Rozpoczęcie', FF: 'Zakończenie → Zakończenie', SF: 'Rozpoczęcie → Zakończenie' };
const HOUR = 3600000, DAY = 24 * HOUR;
const UNITS = { m: 'min', em: 'min', h: 'h', eh: 'h', d: 'd', ed: 'd', w: 'tyg', ew: 'tyg', mo: 'mies', emo: 'mies', '%': '%', 'e%': '%' };
const num = (v, d = 2) => { const x = Math.round(v * 10 ** d) / 10 ** d; return String(x).replace('.', ','); };

/** Czas z pliku { v, u } → tekst („2,5 d”, „8 h”, „3 d” przy czasie szacowanym: „e”). */
export function durText(d) {
  if (!d || d.v == null) return '';
  const est = d.u.startsWith('e') && d.u !== 'e%';
  return `${num(d.v)} ${UNITS[d.u] || d.u}${est ? '?' : ''}`;
}
/** Opóźnienie relacji jako „+2d” / „−4h” (pusty, gdy brak). */
export function lagText(lag) {
  if (!lag || lag.v == null || Math.abs(lag.v) < 1e-9) return '';
  return (lag.v > 0 ? '+' : '−') + num(Math.abs(lag.v)) + (UNITS[lag.u] || lag.u).replace(' ', '');
}
const toMs = (lag, P) => {
  if (!lag || lag.v == null) return 0;
  const m = P && P.toMinutes ? P.toMinutes(lag) : null;
  return m == null ? 0 : m * 60000;
};

/** Czy relacja wymaga dopisku w komórce Z (inna niż ZR albo z opóźnieniem). */
export const relSuffix = (type, lag) => (type !== 'FS' || lagText(lag) ? ` ${REL[type] || type}${lagText(lag)}` : '');

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/gi, 'l').toLowerCase().trim();
/** Stanowisko programu dla nazwy zasobu: nazwa zasobu równa nazwie stanowiska, zaczyna się od niej albo ją zawiera (np. „1Si1 – Konwen” → 1Si). Brak dopasowania → null. */
export function autoStation(resource, stations) {
  const r = norm(resource); if (!r) return null;
  let best = null;
  for (const s of stations || []) { const n = norm(s.name); if (!n) continue; if (r === n || r.startsWith(n) || (n.length >= 3 && r.includes(n))) { if (!best || n.length > norm(best.name).length) best = s; } }
  return best ? best.name : null;
}
const PALETTE = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#86bcb6', '#d37295', '#8cd17d'];
const hash = (s) => { let h = 5381; for (const ch of String(s)) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0; return h; };
/** Kolor tekstu czytelny na tle [bg] (#rrggbb). */
export function inkOn(bg) { const m = /^#?([0-9a-f]{6})$/i.exec(bg || ''); if (!m) return '#000'; const n = parseInt(m[1], 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255; return (r * 299 + g * 587 + b * 114) / 1000 < 140 ? '#fff' : '#000'; }
/** Kolor paska zasobu: stanowisko programu (kolory z ustawień Harmonogramu) albo stały kolor z palety wyliczony z nazwy. */
export function resourceColor(resource, stationName, stations) {
  const s = stationName && (stations || []).find((x) => x.name === stationName);
  if (s) return { bg: s.bg, color: s.color || inkOn(s.bg), station: s.name };
  if (!resource) return { bg: '#cccccc', color: '#000', station: '' };
  const bg = PALETTE[hash(resource) % PALETTE.length]; return { bg, color: inkOn(bg), station: '' };
}

/** Wypełnia komórki Z1–Z4, tekst następników i listy preds/succs wierszy na podstawie [links] (numery lp. z link.fromLp / link.toLp). */
export function attachLinks(rows, links) {
  const lpOrder = (a, b) => a.fromLp.localeCompare(b.fromLp, 'pl', { numeric: true });
  for (const r of rows) { r.preds = []; r.succs = []; }
  const by = new Map(rows.map((r) => [r.uid, r]));
  for (const l of links) { const a = by.get(l.from), b = by.get(l.to); if (a && b) { b.preds.push(l); a.succs.push(l); } }
  for (const r of rows) {
    r.preds.sort(lpOrder); r.succs.sort((a, b) => a.toLp.localeCompare(b.toLp, 'pl', { numeric: true }));
    const cells = r.preds.map((l) => l.fromLp + relSuffix(l.type, l.lag));
    r.predCells = [cells[0] || '', cells[1] || '', cells[2] || '', cells.length > 4 ? `${cells[3]} +${cells.length - 4}` : cells[3] || ''];
    r.predMore = Math.max(0, cells.length - 4);
    r.succText = r.succs.map((l) => l.toLp + relSuffix(l.type, l.lag)).join('; ');
    r.predText = cells.join('; ');
  }
}

/**
 * Harmonogram z wyniku czytnika. opts: { fileName, stations (lista stanowisk programu), resMap: { nazwaZasobu: nazwaStanowiska | '' } (ręczne przypisania; '' = bez stanowiska), today (ms, „lokalny jak UTC”) }.
 * Wynik: { title, props, rows[], byUid, links[], range, kpis, resources[] }.
 */
export function buildSchedule(res, { fileName = '', stations = [], resMap = {}, today = Date.now() } = {}) {
  const P = res.props || {}, tasks = (res.tasks || []).filter((t) => !t.isNull && t.uid !== 0);
  const proj = (res.tasks || []).find((t) => t.uid === 0 && !t.isNull) || null;
  const byUid = new Map(), rows = [];
  const hoursOf = (d) => { try { const m = P.toMinutes ? P.toMinutes(d) : null; return m == null ? null : m / 60; } catch { return null; } };
  const ref = P.statusDate || today;
  for (const t of tasks) {
    const f = t.f || {}, level = Math.max(1, t.level || 1);
    const resources = (t.assignments || []).map((a) => { const r = (res.resources || []).find((x) => x.uid === a.resource); return r && r.f && r.f.NAME ? r.f.NAME : ''; }).filter(Boolean);
    const first = resources[0] || '';
    const stName = Object.prototype.hasOwnProperty.call(resMap, first) ? (resMap[first] || null) : autoStation(first, stations);
    const col = resourceColor(first, stName, stations);
    const pct = f.PERCENT_COMPLETE == null ? 0 : f.PERCENT_COMPLETE, summary = !!t.summary, milestone = !!f.MILESTONE;
    const start = f.START == null ? null : f.START, end = f.FINISH == null ? (start == null ? null : start) : f.FINISH;
    const slackH = f.TOTAL_SLACK && P.toMinutes ? P.toMinutes(f.TOTAL_SLACK) / 60 : null;
    const row = {
      uid: t.uid, id: t.id, file: fileName, lp: String(f.WBS || t.outline || t.id), outline: t.outline || '', level, parentUid: t.parent && t.parent.uid !== 0 ? t.parent.uid : null, summary,
      name: f.NAME || '', start, end, hours: hoursOf(f.DURATION), durText: durText(f.DURATION), pct, milestone, critical: !!t.critical, manual: !!t.manual, inactive: f.ACTIVE === false,
      late: !summary && pct < 100 && end != null && end < ref, resources, resourceText: resources.join(', '), resource: first, station: stName || '', color: col.bg, ink: col.color,
      bStart: f.BASELINE_START == null ? null : f.BASELINE_START, bEnd: f.BASELINE_FINISH == null ? null : f.BASELINE_FINISH, slackDays: slackH == null ? null : Math.round(slackH / ((P.minutesPerDay || 480) / 60) * 10) / 10,
      notes: f.NOTES || '', constraint: f.CONSTRAINT_TYPE || '', constraintDate: f.CONSTRAINT_DATE == null ? null : f.CONSTRAINT_DATE, deadline: f.DEADLINE == null ? null : f.DEADLINE,
      expandedDefault: t.expanded !== false, preds: [], succs: [], predCells: ['', '', '', ''], predMore: 0, succText: '', raw: t,
    };
    rows.push(row); byUid.set(row.uid, row);
  }
  // relacje z pliku → lp, typ po polsku, opóźnienie
  const links = [];
  for (const t of tasks) {
    for (const r of t.preds || []) {
      const a = byUid.get(r.pred), b = byUid.get(r.succ == null ? t.uid : r.succ);
      if (!a || !b || a === b) continue;
      const link = { from: a.uid, to: b.uid, fromLp: a.lp, toLp: b.lp, type: r.type || 'FS', rel: REL[r.type || 'FS'] || r.type, lag: r.lag || null, lagText: lagText(r.lag), lagMs: toMs(r.lag, P), critical: a.critical && b.critical };
      links.push(link); b.preds.push(link); a.succs.push(link);
    }
  }
  attachLinks(rows, links);
  const dated = rows.filter((r) => r.start != null);
  const start = dated.length ? Math.min(...dated.map((r) => Math.min(r.start, r.bStart ?? Infinity))) : today, end = dated.length ? Math.max(...dated.map((r) => Math.max(r.end ?? r.start, r.bEnd ?? 0))) : today + 30 * DAY;
  const leaf = rows.filter((r) => !r.summary);
  const rid = new Map(); for (const r of rows) { const k = r.resource || ''; if (k) rid.set(k, { name: k, station: r.station, n: (rid.get(k) ? rid.get(k).n : 0) + 1 }); }
  const kpis = { tasks: leaf.length, milestones: leaf.filter((r) => r.milestone).length, critical: leaf.filter((r) => r.critical).length, late: leaf.filter((r) => r.late).length, links: links.length, done: leaf.filter((r) => r.pct >= 100).length,
    start: proj && proj.f.START != null ? proj.f.START : start, finish: proj && proj.f.FINISH != null ? proj.f.FINISH : end, pct: proj && proj.f.PERCENT_COMPLETE != null ? proj.f.PERCENT_COMPLETE : null };
  return { title: P.title || fileName, fileName, props: P, rows, byUid, links, range: { start, end }, kpis, resources: [...rid.values()].sort((a, b) => b.n - a.n), statusDate: P.statusDate || null };
}

/** Zbiór uid zadań połączonych łańcuchem zależności od [uid]: dir 'pred' – wszyscy poprzednicy (rekurencyjnie), 'succ' – następnicy; zawiera [uid]. Odporny na pętle. */
export function chain(sched, uid, dir) {
  const seen = new Set([uid]), stack = [uid];
  while (stack.length) {
    const r = sched.byUid.get(stack.pop()); if (!r) continue;
    for (const l of dir === 'pred' ? r.preds : r.succs) { const n = dir === 'pred' ? l.from : l.to; if (!seen.has(n)) { seen.add(n); stack.push(n); } }
  }
  return seen;
}
/** Łącza do narysowania dla zaznaczonego zadania w trybie: 'sel' (bezpośrednie), 'chain' (cały łańcuch poprzedników i następników), 'all'. Każde z rolą 'pred' / 'succ' / 'other'. */
export function linksFor(sched, uid, mode) {
  if (mode === 'none') return [];
  if (mode === 'all') return sched.links.map((l) => ({ link: l, role: uid != null && l.to === uid ? 'pred' : uid != null && l.from === uid ? 'succ' : 'other' }));
  if (uid == null) return [];
  if (mode === 'sel') return sched.links.filter((l) => l.to === uid || l.from === uid).map((l) => ({ link: l, role: l.to === uid ? 'pred' : 'succ' }));
  const up = chain(sched, uid, 'pred'), down = chain(sched, uid, 'succ');
  return sched.links.filter((l) => (up.has(l.to) && up.has(l.from)) || (down.has(l.from) && down.has(l.to))).map((l) => ({ link: l, role: up.has(l.to) && up.has(l.from) ? 'pred' : 'succ' }));
}

/**
 * Łamana łącznika (orthogonal) między paskami: pasek poprzednika A i następnika B, współrzędne w pikselach. a, b = { x0, x1, y } (x0 – początek, x1 – koniec paska; y – środek wiersza).
 * Zwraca listę punktów [x, y]; ostatni odcinek wchodzi w zadanie następnika (grot strzałki). gap – wysunięcie z paska, row – wysokość wiersza.
 */
export function linkPoints(type, a, b, { gap = 9, row = 26 } = {}) {
  const dir = b.y >= a.y ? 1 : -1, mid = a.y + dir * (row / 2 + 1);
  if (type === 'SS') { const x = Math.min(a.x0, b.x0) - gap; return [[a.x0, a.y], [x, a.y], [x, b.y], [b.x0, b.y]]; }
  if (type === 'FF') { const x = Math.max(a.x1, b.x1) + gap; return [[a.x1, a.y], [x, a.y], [x, b.y], [b.x1, b.y]]; }
  if (type === 'SF') { const xa = a.x0 - gap, xb = b.x1 + gap; return [[a.x0, a.y], [xa, a.y], [xa, mid], [xb, mid], [xb, b.y], [b.x1, b.y]]; }
  const xa = a.x1 + gap;   // ZR: koniec poprzednika → początek następnika
  if (b.x0 - gap >= xa) return [[a.x1, a.y], [xa, a.y], [xa, b.y], [b.x0, b.y]];
  const xb = b.x0 - gap;   // następnik zaczyna się przed końcem poprzednika: obejście (pętla) między wierszami
  return [[a.x1, a.y], [xa, a.y], [xa, mid], [xb, mid], [xb, b.y], [b.x0, b.y]];
}
/** Ścieżka SVG z łamanej (zaokrąglone narożniki promieniem r). */
export function pathOf(points, r = 4) {
  if (points.length < 2) return '';
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i - 1], [x, y] = points[i], [nx, ny] = points[i + 1];
    const l1 = Math.hypot(x - px, y - py), l2 = Math.hypot(nx - x, ny - y), k = Math.min(r, l1 / 2, l2 / 2);
    if (k < 0.5) { d += ` L${x},${y}`; continue; }
    d += ` L${x - ((x - px) / l1) * k},${y - ((y - py) / l1) * k} Q${x},${y} ${x + ((nx - x) / l2) * k},${y + ((ny - y) / l2) * k}`;
  }
  const L = points[points.length - 1]; return d + ` L${L[0]},${L[1]}`;
}

/** Wiersze widoczne: filtr tekstu i stanu (domyślnie tylko pasujące operacje – bez pasków podsumowania, także tych, których nazwa pasuje do zapytania; ancestors=true dodaje nadrzędne podsumowania), zwinięte gałęzie, ukryte poziomy. flt: all | crit | ms | late | prog | todo | done | linked. */
export function visibleTasks(sched, { q = '', flt = 'all', collapsed = new Set(), hiddenLevels = new Set(), showSummary = true, ancestors = false, ignoreCollapsed = false } = {}) {
  const needle = norm(q);
  const test = (r) => {
    if (needle && !(norm(r.name).includes(needle) || norm(r.lp).startsWith(needle) || String(r.id) === needle || norm(r.resourceText).includes(needle))) return false;
    switch (flt) {
      case 'crit': return r.critical && !r.summary; case 'ms': return r.milestone; case 'late': return r.late; case 'prog': return !r.summary && r.pct > 0 && r.pct < 100;
      case 'todo': return !r.summary && r.pct === 0; case 'done': return !r.summary && r.pct >= 100; case 'linked': return r.preds.length + r.succs.length > 0; default: return true;
    }
  };
  const filtering = !!needle || flt !== 'all';
  let keep = null;
  if (filtering) { keep = new Set(); for (const r of sched.rows) if (test(r) && (ancestors || !r.summary)) { let p = r; while (p) { keep.add(p.uid); if (!ancestors) break; p = p.parentUid == null ? null : sched.byUid.get(p.parentUid); } } }
  const hiddenByParent = (r) => { let p = r.parentUid == null ? null : sched.byUid.get(r.parentUid); while (p) { if (collapsed.has(p.uid)) return true; p = p.parentUid == null ? null : sched.byUid.get(p.parentUid); } return false; };
  return sched.rows.filter((r) => (!keep || keep.has(r.uid)) && (filtering || ignoreCollapsed || !hiddenByParent(r)) && !hiddenLevels.has(Math.min(r.level, 4)) && (showSummary || !r.summary));
}
