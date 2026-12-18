// Czytnik plików XML MS Project (MSPDI – „Zapisz jako → Plik XML” w MS Project; działa też dla plików z P6, GanttProject, Planner itp. eksportujących MSPDI).
// Wynik ma TEN SAM kształt co logic/mppReader.js (parseMpp): { props, tasks, resources, assignments, warnings } – dalej działają model (mppModel), przeglądarka i portfel.
// Parser jest regułowy (bez DOMParser), szybki także dla plików 50 MB i działa w programie oraz w testach (Node). Daty „lokalne jak UTC” (ms), czasy w godzinach.

const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const unesc = (t) => String(t).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
/** Wartość pierwszego znacznika <tag>…</tag> w [block] (bez zagnieżdżeń) albo null. */
function tag(block, name) { const i = block.indexOf('<' + name + '>'); if (i < 0) return null; const j = block.indexOf('</' + name + '>', i); return j < 0 ? null : unesc(block.slice(i + name.length + 2, j)); }
/** ISO 8601 „2026-12-01T08:00:00” → ms (jak UTC). */
export function isoMs(s) { const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(String(s || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) : null; }
/** Czas ISO „PT8H30M0S” / „P2DT4H” → godziny. */
export function isoHours(s) { const m = /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(String(s || '')); return m ? num(m[1]) * 24 + num(m[2]) + num(m[3]) / 60 + num(m[4]) / 3600 : null; }
const TYPE = { 0: 'FF', 1: 'FS', 2: 'SF', 3: 'SS' };   // Typ powiązania w MSPDI; jednostka opóźnienia (LagFormat): 3/4 min, 5/6 godz., 7/8 dni, 9/10 tyg.
const CONSTRAINT = { 0: 'ASAP', 1: 'ALAP', 2: 'MSO', 3: 'MFO', 4: 'SNET', 5: 'SNLT', 6: 'FNET', 7: 'FNLT' };

/** Czy bufor / tekst wygląda na plik XML MS Project (MSPDI): zaczyna się od XML i ma znacznik <Project>. */
export function isMspdi(input) {
  const head = typeof input === 'string' ? input.slice(0, 1200) : new TextDecoder('utf-8').decode(new Uint8Array(input instanceof ArrayBuffer ? input : input.buffer).subarray(0, 1200));
  return /<Project[\s>]/.test(head);
}
/** Parsuje MSPDI (tekst albo ArrayBuffer). */
export function parseMspdi(input) {
  const xml = typeof input === 'string' ? input : new TextDecoder('utf-8').decode(input instanceof ArrayBuffer ? new Uint8Array(input) : input);
  if (!/<Project[\s>]/.test(xml)) throw new Error('To nie jest plik XML MS Project (brak znacznika <Project>).');
  const warnings = [];
  const headEnd = xml.indexOf('<Tasks>'), head = headEnd > 0 ? xml.slice(0, headEnd) : xml.slice(0, 20000);
  const mpd = num(tag(head, 'MinutesPerDay'), 480), mpw = num(tag(head, 'MinutesPerWeek'), 2400), dpm = num(tag(head, 'DaysPerMonth'), 20);
  const P = { title: tag(head, 'Title') || tag(head, 'Name') || '', subject: tag(head, 'Subject') || '', author: tag(head, 'Author') || '', manager: tag(head, 'Manager') || '', company: tag(head, 'Company') || '', appName: 'MSPDI (XML MS Project)',
    minutesPerDay: mpd, minutesPerWeek: mpw, daysPerMonth: dpm, statusDate: isoMs(tag(head, 'StatusDate')), startDate: isoMs(tag(head, 'StartDate')), finishDate: isoMs(tag(head, 'FinishDate')), scheduleFrom: 'START' };
  const U = { m: 1, em: 1, h: 60, eh: 60, d: mpd, ed: 1440, w: mpw, ew: 10080, mo: mpd * dpm, emo: 43200, '%': 0, 'e%': 0 };
  P.toMinutes = (d) => (d ? d.v * (U[d.u] ?? 1) : null);
  const hrs = (iso) => { const h = isoHours(iso); return h == null ? null : { v: Math.round(h * 1e4) / 1e4, u: 'h' }; };
  // zasoby
  const resources = [];
  for (const m of xml.matchAll(/<Resource>([\s\S]*?)<\/Resource>/g)) { const b = m[1], uid = num(tag(b, 'UID'), -1), name = tag(b, 'Name'); if (uid < 0 || !name) continue; resources.push({ uid, id: num(tag(b, 'ID')), type: tag(b, 'Type') === '1' ? 'WORK' : 'MATERIAL', f: { NAME: name, INITIALS: tag(b, 'Initials') || '' } }); }
  const rByUid = new Map(resources.map((r) => [r.uid, r]));
  // zadania
  const tasks = [], byUid = new Map();
  const tStart = xml.indexOf('<Tasks>'), tEnd = xml.indexOf('</Tasks>');
  const tBlock = tStart >= 0 ? xml.slice(tStart, tEnd >= 0 ? tEnd : undefined) : '';
  for (const m of tBlock.matchAll(/<Task>([\s\S]*?)<\/Task>/g)) {
    const b = m[1], uid = num(tag(b, 'UID'), -1); if (uid < 0) continue;
    const level = num(tag(b, 'OutlineLevel'), 1), summary = tag(b, 'Summary') === '1', pct = num(tag(b, 'PercentComplete'));
    const base = (b.match(/<Baseline>([\s\S]*?)<\/Baseline>/g) || []).find((x) => tag(x, 'Number') === '0') || '';
    const totSlack = tag(b, 'TotalSlack'), crit = tag(b, 'Critical') === '1';
    const t = { uid, id: num(tag(b, 'ID')), level: uid === 0 ? 0 : level, outline: tag(b, 'OutlineNumber') || '', isNull: tag(b, 'IsNull') === '1', summary, critical: crit, manual: tag(b, 'Manual') === '1', expanded: true, children: [], preds: [], succs: [], parent: null, assignments: [],
      f: { NAME: tag(b, 'Name') || '', WBS: tag(b, 'WBS') || '', START: isoMs(tag(b, 'Start')), FINISH: isoMs(tag(b, 'Finish')), PERCENT_COMPLETE: pct, MILESTONE: tag(b, 'Milestone') === '1', ACTIVE: tag(b, 'Active') === '0' ? false : undefined,
        DURATION: hrs(tag(b, 'Duration')), NOTES: tag(b, 'Notes') || '', CONSTRAINT_TYPE: CONSTRAINT[num(tag(b, 'ConstraintType'))] || '', CONSTRAINT_DATE: isoMs(tag(b, 'ConstraintDate')), DEADLINE: isoMs(tag(b, 'Deadline')),
        BASELINE_START: base ? isoMs(tag(base, 'Start')) : null, BASELINE_FINISH: base ? isoMs(tag(base, 'Finish')) : null, TOTAL_SLACK: totSlack == null ? null : { v: num(totSlack) / 600, u: 'h' }, ACTUAL_START: isoMs(tag(b, 'ActualStart')), ACTUAL_FINISH: isoMs(tag(b, 'ActualFinish')) },
      _links: [...b.matchAll(/<PredecessorLink>([\s\S]*?)<\/PredecessorLink>/g)].map((x) => ({ pred: num(tag(x[1], 'PredecessorUID'), -1), type: TYPE[num(tag(x[1], 'Type'), 1)] || 'FS', lag: (() => { const lag = num(tag(x[1], 'LinkLag')), fmt = num(tag(x[1], 'LagFormat'), 7); if (!lag) return null; const mins = lag / 10, r4 = (v) => Math.round(v * 1e4) / 1e4; return fmt === 3 || fmt === 4 ? { v: r4(mins), u: 'm' } : fmt === 5 || fmt === 6 ? { v: r4(mins / 60), u: 'h' } : fmt === 9 || fmt === 10 ? { v: r4(mins / mpw), u: 'w' } : { v: r4(mins / mpd), u: 'd' }; })() })) };
    if (t.isNull) continue;
    tasks.push(t); byUid.set(uid, t);
  }
  tasks.sort((a, b) => a.id - b.id || a.uid - b.uid);
  // hierarchia z poziomów konspektu (jak w czytniku MPP) i numeracja
  const stack = [], counters = [];
  for (const t of tasks) {
    if (t.uid === 0) { t.outline = '0'; stack.length = 0; stack.push(t); continue; }
    while (stack.length && stack[stack.length - 1].level >= t.level) stack.pop();
    t.parent = stack.length ? stack[stack.length - 1] : null; if (t.parent) t.parent.children.push(t); stack.push(t);
    if (!t.outline) { counters.length = t.level; counters[t.level - 1] = (counters[t.level - 1] || 0) + 1; for (let i = 0; i < t.level - 1; i++) counters[i] = counters[i] || 0; t.outline = counters.slice(0, t.level).join('.'); }
    if (!t.f.WBS) t.f.WBS = t.outline;
  }
  for (const t of tasks) t.summary = t.summary || t.children.length > 0;
  // relacje
  let bad = 0;
  for (const t of tasks) for (const l of t._links) { const p = byUid.get(l.pred); if (!p || p === t || (t.outline && p.outline && t.outline.startsWith(p.outline + '.'))) { if (!p) bad++; continue; } const rel = { uid: t.uid * 100000 + p.uid, pred: p.uid, succ: t.uid, type: l.type, lag: l.lag }; t.preds.push(rel); p.succs.push(rel); }
  for (const t of tasks) delete t._links;
  if (bad) warnings.push(`Pominięto ${bad} powiązań do nieistniejących zadań.`);
  // przydziały
  const assignments = [];
  for (const m of xml.matchAll(/<Assignment>([\s\S]*?)<\/Assignment>/g)) {
    const tu = num(tag(m[1], 'TaskUID'), -1), ru = num(tag(m[1], 'ResourceUID'), -1), t = byUid.get(tu), r = rByUid.get(ru); if (!t || !r) continue;
    const a = { uid: num(tag(m[1], 'UID')), task: tu, resource: ru, f: { ASSIGNMENT_UNITS: num(tag(m[1], 'Units'), 1) * 100 } }; assignments.push(a); t.assignments.push(a);
  }
  for (const t of tasks) t.resourceNames = t.assignments.map((a) => rByUid.get(a.resource).f.NAME).join(', ');
  const root = byUid.get(0); if (!P.title && root && root.f.NAME) P.title = root.f.NAME;
  return { props: P, tasks, resources, assignments, warnings };
}
