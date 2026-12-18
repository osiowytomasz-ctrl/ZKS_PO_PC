// Portfel harmonogramów: wiele plików MS Project (po jednym na komis) w jednej wspólnej bazie plikowej (katalog sieciowy) połączonych w jeden harmonogram.
// Czysta logika (bez DOM i bez dostępu do dysku) – testy: test/mpp-portfolio.test.js. Dane na dysku obsługuje main/mppStore.cjs, widok: views/harmPortfolio.js.
//  – zapis projektu: storeFromResult (wynik czytnika → JSON do bazy), odczyt: scheduleFromStore (JSON → harmonogram jak z pliku),
//  – łączenie: mergeSchedules (jedna oś czasu, wiersz sumaryczny na komis, lp. = „komis.numer”, powiązania wewnątrz komisów + powiązania ręczne między komisami),
//  – analiza: kolizje zasobów między komisami, obciążenie zasobów w tygodniach, wskaźniki spójności każdego harmonogramu.
import { buildSchedule, attachLinks, REL, relSuffix } from './mppModel.js';

const HOUR = 3600000, DAY = 24 * HOUR;
export const STORE_VERSION = 1;
const KOMIS_RE = /\b(?:[WR]\/)?\d{2}\/\d{2,4}[A-Za-z]?\b/;
/** Numer komisu z tytułu projektu / nazwy pliku (np. „25-803.mpp” → „25/803”); pusty, gdy nie rozpoznano. */
export function detectKomis(...texts) {
  for (const t of texts) {
    const s = String(t || '').replace(/\.(mpp|mpt)$/i, '');
    let m = KOMIS_RE.exec(s); if (m) return m[0].toUpperCase();
    m = /\b(\d{2})[-_ ](\d{2,4}[A-Za-z]?)\b/.exec(s); if (m) return `${m[1]}/${m[2]}`.toUpperCase();
  }
  return '';
}
export const safeName = (s) => String(s || 'bez-komisu').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, '_').slice(0, 60) || 'bez-komisu';
const stamp = (ms) => { const d = new Date(ms); const p = (n, l = 2) => String(n).padStart(l, '0'); return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`; };
/** Nazwa pliku projektu w bazie: komis__RRRRMMDD-GGMMSS__skrót.json. */
export const projectFileName = (komis, atMs, hash8) => `${safeName(komis)}__${stamp(atMs)}__${String(hash8 || '00000000').slice(0, 8)}.json`;
export const crossFileName = (id) => `lnk__${safeName(id)}.json`;
/** Rozbija nazwę pliku projektu na { komisSafe, stamp, hash }. */
export function parseProjectFileName(name) { const m = /^(.+?)__(\d{8}-\d{6})__([0-9a-f]{1,16})\.json$/i.exec(String(name)); return m ? { komisSafe: m[1], stamp: m[2], hash: m[3] } : null; }

// ---------------------------------------------------------------- zapis i odczyt projektu
/**
 * Wynik czytnika → JSON bazy. meta: { komis, client, fileName, size, hash, importedBy, importedAt, host, note }.
 * Zapamiętane są pola potrzebne do podglądu i analizy (nie całe pola MS Project).
 */
export function storeFromResult(res, meta = {}) {
  const P = res.props || {};
  const tasks = (res.tasks || []).filter((t) => !t.isNull && t.uid !== 0).map((t) => {
    const f = t.f || {}, ass = (t.assignments || []).map((a) => { const r = (res.resources || []).find((x) => x.uid === a.resource); return r && r.f && r.f.NAME ? r.f.NAME : ''; }).filter(Boolean);
    return {
      uid: t.uid, id: t.id, outline: t.outline || '', wbs: f.WBS == null ? '' : String(f.WBS), level: t.level || 1, parentUid: t.parent && t.parent.uid !== 0 ? t.parent.uid : null, summary: !!t.summary, expanded: t.expanded !== false,
      name: f.NAME || '', start: f.START ?? null, end: f.FINISH ?? null, pct: f.PERCENT_COMPLETE ?? 0, milestone: !!f.MILESTONE, critical: !!t.critical, manual: !!t.manual, inactive: f.ACTIVE === false,
      dur: f.DURATION || null, bStart: f.BASELINE_START ?? null, bEnd: f.BASELINE_FINISH ?? null, slack: f.TOTAL_SLACK || null, notes: f.NOTES || '', constraint: f.CONSTRAINT_TYPE || '', constraintDate: f.CONSTRAINT_DATE ?? null, deadline: f.DEADLINE ?? null,
      resources: ass, preds: (t.preds || []).map((r) => ({ pred: r.pred, type: r.type || 'FS', lag: r.lag || null })),
    };
  });
  const proj = (res.tasks || []).find((t) => t.uid === 0 && !t.isNull);
  return {
    v: STORE_VERSION, komis: String(meta.komis || '').trim(), client: meta.client || '', title: P.title || meta.title || '', fileName: meta.fileName || '', size: meta.size || 0, hash: meta.hash || '', importedAt: meta.importedAt || Date.now(), importedBy: meta.importedBy || '', host: meta.host || '', note: meta.note || '',
    props: { title: P.title || '', author: P.author || '', manager: P.manager || '', company: P.company || '', appName: P.appName || '', statusDate: P.statusDate ?? null, minutesPerDay: P.minutesPerDay || 480, minutesPerWeek: P.minutesPerWeek || 2400, daysPerMonth: P.daysPerMonth || 20, projStart: proj && proj.f.START != null ? proj.f.START : null, projFinish: proj && proj.f.FINISH != null ? proj.f.FINISH : null, projPct: proj && proj.f.PERCENT_COMPLETE != null ? proj.f.PERCENT_COMPLETE : null },
    resources: (res.resources || []).filter((r) => r.f && r.f.NAME).map((r) => r.f.NAME), tasks,
  };
}
const unitsMin = (P) => ({ m: 1, em: 1, h: 60, eh: 60, d: P.minutesPerDay, ed: 1440, w: P.minutesPerWeek, ew: 10080, mo: P.minutesPerDay * P.daysPerMonth, emo: 43200, '%': 0, 'e%': 0 });
/** JSON bazy → harmonogram (jak buildSchedule dla pliku). opts jak w buildSchedule: stations, resMap, today. */
export function scheduleFromStore(store, opts = {}) {
  const P = { ...(store.props || {}), title: store.title || (store.props && store.props.title) || store.komis };
  const U = unitsMin(P); P.toMinutes = (d) => (d ? d.v * (U[d.u] ?? 1) : null);
  const byUid = new Map(); const resources = (store.resources || []).map((n, i) => ({ uid: 1000000 + i, f: { NAME: n } })), rid = new Map(resources.map((r) => [r.f.NAME, r.uid]));
  const tasks = (store.tasks || []).map((t) => {
    const o = { uid: t.uid, id: t.id, level: t.level, outline: t.outline, isNull: false, summary: t.summary, critical: t.critical, manual: t.manual, expanded: t.expanded, children: [], preds: [], succs: [], parent: null,
      assignments: (t.resources || []).filter((n) => rid.has(n)).map((n) => ({ resource: rid.get(n) })),
      f: { NAME: t.name, START: t.start, FINISH: t.end, PERCENT_COMPLETE: t.pct, MILESTONE: t.milestone, WBS: t.wbs || t.outline, ACTIVE: t.inactive ? false : undefined, DURATION: t.dur, BASELINE_START: t.bStart, BASELINE_FINISH: t.bEnd, TOTAL_SLACK: t.slack, NOTES: t.notes, CONSTRAINT_TYPE: t.constraint, CONSTRAINT_DATE: t.constraintDate, DEADLINE: t.deadline } };
    byUid.set(o.uid, o); return o;
  });
  for (const t of store.tasks || []) { const o = byUid.get(t.uid); if (t.parentUid != null && byUid.has(t.parentUid)) { o.parent = byUid.get(t.parentUid); o.parent.children.push(o); } }
  for (const t of store.tasks || []) { const o = byUid.get(t.uid); for (const r of t.preds || []) if (byUid.has(r.pred)) o.preds.push({ pred: r.pred, succ: o.uid, type: r.type, lag: r.lag }); }
  return buildSchedule({ props: P, tasks, resources, assignments: [] }, { fileName: store.fileName, ...opts });
}

// ---------------------------------------------------------------- łączenie komisów w jeden harmonogram
const UID_BASE = 1000000;
/**
 * Łączy harmonogramy komisów: projects = [{ komis, title, sched }], cross = [{ id, from: { komis, uid, wbs, name }, to: {...}, type, lag, by, at, note }].
 * Wynik jak z buildSchedule + { projects: [{ komis, title, uid (wiersz sumaryczny), sched, rowCount }], cross: [...rozwiązane powiązania], unresolved: [...] }.
 */
export function mergeSchedules(projects, cross = []) {
  const rows = [], links = [], byProject = new Map(), uidMap = new Map();   // uidMap: komis → Map(uid starego → nowy)
  let nid = 1;
  projects.forEach((pr, pi) => {
    const s = pr.sched, komis = pr.komis || `PROJEKT ${pi + 1}`, sumUid = (pi + 1) * UID_BASE, map = new Map(); uidMap.set(komis, map);
    const k = s.kpis;
    const sum = { uid: sumUid, id: nid++, lp: komis, outline: komis, level: 1, parentUid: null, summary: true, name: pr.title ? (String(pr.title).startsWith(komis) ? pr.title : `${komis} – ${pr.title}`) : komis, start: s.range.start, end: s.range.end, hours: null, durText: '', pct: k.pct != null ? k.pct : (k.tasks ? Math.round(k.done / k.tasks * 100) : 0),
      milestone: false, critical: false, manual: false, inactive: false, late: false, resources: [], resourceText: '', resource: '', station: '', color: '#888888', ink: '#fff', bStart: null, bEnd: null, slackDays: null, notes: '', constraint: '', constraintDate: null, deadline: null,
      preds: [], succs: [], predCells: ['', '', '', ''], predMore: 0, succText: '', expandedDefault: true, project: komis, isProject: true, file: pr.file || (s.rows[0] && s.rows[0].file) || '' };
    rows.push(sum);
    for (const r of s.rows) {
      const uid = sumUid + r.uid + 1; map.set(r.uid, uid);
      rows.push({ ...r, file: pr.file || r.file, uid, id: nid++, lpLocal: r.lp, lp: `${komis}.${r.lp}`, level: r.level + 1, parentUid: r.parentUid == null ? sumUid : sumUid + r.parentUid + 1, preds: [], succs: [], project: komis, isProject: false });
    }
    for (const l of s.links) links.push({ ...l, from: map.get(l.from), to: map.get(l.to), fromLp: l.fromLp, toLp: l.toLp, project: komis, cross: false });
    byProject.set(komis, { komis, title: pr.title || '', uid: sumUid, sched: s, rowCount: s.rows.length });
  });
  const rowByUid = new Map(rows.map((r) => [r.uid, r]));
  const resolved = [], unresolved = [];
  const find = (ref) => {
    const map = uidMap.get(ref.komis); if (!map) return null;
    if (map.has(ref.uid)) return rowByUid.get(map.get(ref.uid));
    const pr = byProject.get(ref.komis); const hit = pr && pr.sched.rows.find((r) => (ref.wbs && r.lp === ref.wbs) && (!ref.name || r.name === ref.name)); return hit ? rowByUid.get(map.get(hit.uid)) : null;   // projekt wczytany ponownie – dopasowanie po numerze i nazwie
  };
  for (const c of cross) {
    const a = find(c.from), b = find(c.to);
    if (!a || !b || a === b) { unresolved.push(c); continue; }
    const lag = c.lag || null, link = { from: a.uid, to: b.uid, fromLp: a.lp, toLp: b.lp, type: c.type || 'FS', rel: REL[c.type || 'FS'], lag, lagText: lag && lag.v ? (lag.v > 0 ? '+' : '−') + Math.abs(lag.v) + lag.u : '', lagMs: lag ? lag.v * ({ h: HOUR, d: DAY }[lag.u] || HOUR) : 0, critical: false, cross: true, crossId: c.id, by: c.by, at: c.at, note: c.note || '' };
    links.push(link); resolved.push({ ...c, link, a, b });
  }
  // w komórkach Z: ten sam komis – krótki numer, inny komis – pełny „komis.numer”
  for (const l of links) { const a = rowByUid.get(l.from), b = rowByUid.get(l.to); if (!a || !b) continue; l.fromLp = a.project === b.project ? a.lpLocal : a.lp; l.toLp = a.project === b.project ? b.lpLocal : b.lp; }
  attachLinks(rows, links);
  const dated = rows.filter((r) => r.start != null), leaf = rows.filter((r) => !r.summary && !r.isProject);
  const range = dated.length ? { start: Math.min(...dated.map((r) => Math.min(r.start, r.bStart ?? Infinity))), end: Math.max(...dated.map((r) => Math.max(r.end ?? r.start, r.bEnd ?? 0))) } : { start: Date.now(), end: Date.now() + 30 * DAY };
  const rid = new Map(); for (const r of rows) if (r.resource) { const e = rid.get(r.resource) || { name: r.resource, station: r.station, n: 0 }; e.n++; rid.set(r.resource, e); }
  const kpis = { tasks: leaf.length, milestones: leaf.filter((r) => r.milestone).length, critical: leaf.filter((r) => r.critical).length, late: leaf.filter((r) => r.late).length, links: links.length, done: leaf.filter((r) => r.pct >= 100).length, start: range.start, finish: range.end, pct: null, projects: projects.length, crossLinks: resolved.length };
  const statusDates = projects.map((p) => p.sched.statusDate).filter(Boolean);
  return { title: `Portfel: ${projects.length} komisów`, fileName: '', props: { title: 'Portfel harmonogramów' }, rows, byUid: rowByUid, links, range, kpis, resources: [...rid.values()].sort((a, b) => b.n - a.n), statusDate: statusDates.length ? Math.max(...statusDates) : null, projects: [...byProject.values()], cross: resolved, unresolved };
}

// ---------------------------------------------------------------- analiza: kolizje zasobów
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/gi, 'l').toLowerCase().trim();
/** Zadania liczone do obciążenia: nie sumaryczne, z terminami, o dodatnim czasie, niewykonane w całości (onlyOpen), aktywne. */
const loadTasks = (sched, onlyOpen) => sched.rows.filter((r) => !r.summary && !r.isProject && !r.milestone && !r.inactive && r.start != null && r.end != null && r.end > r.start && r.resources.length && (!onlyOpen || r.pct < 100));
/**
 * Kolizje zasobów: przedziały czasu, w których ten sam zasób (osoba/maszyna) ma przypisanych kilka zadań naraz.
 * Wynik: [{ resource, start, end, hours (czas kolizji), peak (maks. zadań naraz), tasks: [uid], projects: [komis], cross (czy dotyczy ≥2 komisów) }] malejąco wg czasu; opts: { onlyOpen, minHours, onlyCross }.
 */
export function resourceConflicts(sched, { onlyOpen = true, minHours = 1, onlyCross = false } = {}) {
  const byRes = new Map();
  for (const t of loadTasks(sched, onlyOpen)) for (const rn of t.resources) { const k = norm(rn); if (!byRes.has(k)) byRes.set(k, { name: rn, tasks: [] }); byRes.get(k).tasks.push(t); }
  const out = [];
  for (const { name, tasks } of byRes.values()) {
    if (tasks.length < 2) continue;
    const ev = []; for (const t of tasks) { ev.push([t.start, 1, t]); ev.push([t.end, -1, t]); }
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);   // koniec przed początkiem przy tej samej chwili
    const active = new Set(); let segStart = null, peak = 0, seen = new Set();
    const close = (at) => { if (segStart == null) return; const hours = (at - segStart) / HOUR; if (hours >= minHours) { const ts = [...seen]; const projects = [...new Set(ts.map((t) => t.project))]; if (!onlyCross || projects.length > 1) out.push({ resource: name, start: segStart, end: at, hours, peak, tasks: ts.map((t) => t.uid), projects, cross: projects.length > 1 }); } segStart = null; peak = 0; seen = new Set(); };
    for (const [at, d, t] of ev) {
      if (d < 0) { active.delete(t); if (active.size < 2) close(at); }
      else { active.add(t); if (active.size >= 2) { if (segStart == null) { segStart = at; for (const a of active) seen.add(a); } for (const a of active) seen.add(a); peak = Math.max(peak, active.size); } }
    }
  }
  return out.sort((a, b) => b.hours - a.hours);
}
/** Obciążenie zasobów w tygodniach: [{ resource, weeks: Map(poniedziałek ms → { peak, tasks:Set(uid), projects:Set }) }], najwięcej kolizji pierwsze. */
export function loadByWeek(sched, { onlyOpen = true } = {}) {
  const mondayOf = (ms) => { const d = Math.floor(ms / DAY) * DAY, dow = (new Date(d).getUTCDay() + 6) % 7; return d - dow * DAY; };
  const byRes = new Map();
  for (const t of loadTasks(sched, onlyOpen)) for (const rn of t.resources) { const k = norm(rn); if (!byRes.has(k)) byRes.set(k, { resource: rn, tasks: [] }); byRes.get(k).tasks.push(t); }
  const out = [];
  for (const { resource, tasks } of byRes.values()) {
    const weeks = new Map();
    for (const t of tasks) for (let w = mondayOf(t.start); w < t.end; w += 7 * DAY) { const e = weeks.get(w) || { tasks: new Set(), projects: new Set(), peak: 0 }; e.tasks.add(t.uid); e.projects.add(t.project); weeks.set(w, e); }
    for (const e of weeks.values()) e.peak = e.tasks.size;
    out.push({ resource, weeks, worst: Math.max(0, ...[...weeks.values()].map((e) => e.peak)), total: tasks.length });
  }
  return out.sort((a, b) => b.worst - a.worst || b.total - a.total);
}

// ---------------------------------------------------------------- analiza: wskaźniki spójności każdego komisu
/**
 * Wskaźniki każdego komisu (do zestawienia „stan harmonogramów”): zadania, zależności, zadania bez powiązań, bez zasobów, bez terminów, bez planu bazowego, opóźnione,
 * zasoby wspólne z innymi komisami, kolizje, powiązania z innymi komisami. Wartości są faktami policzonymi z plików – bez ocen.
 */
export function projectMetrics(merged, conflicts = resourceConflicts(merged)) {
  const resUse = new Map();   // zasób → zbiór komisów
  for (const r of merged.rows) if (!r.isProject && !r.summary) for (const n of r.resources) { const k = norm(n); if (!resUse.has(k)) resUse.set(k, new Set()); resUse.get(k).add(r.project); }
  const crossBy = new Map(); for (const c of merged.cross || []) for (const p of [c.a.project, c.b.project]) crossBy.set(p, (crossBy.get(p) || 0) + 1);
  return merged.projects.map((p) => {
    const rows = merged.rows.filter((r) => r.project === p.komis && !r.isProject), leaf = rows.filter((r) => !r.summary);
    const inner = merged.links.filter((l) => !l.cross && l.project === p.komis).length;
    const linked = leaf.filter((r) => r.preds.length || r.succs.length).length, noPred = leaf.filter((r) => !r.preds.length && !r.milestone).length, noSucc = leaf.filter((r) => !r.succs.length).length;
    const shared = new Set(); for (const r of leaf) for (const n of r.resources) { const k = norm(n); if ((resUse.get(k) || new Set()).size > 1) shared.add(n); }
    const mine = conflicts.filter((c) => c.projects.includes(p.komis)), cross = mine.filter((c) => c.cross);
    const fin = p.sched.range.end, bfin = Math.max(0, ...leaf.map((r) => r.bEnd || 0)), start = p.sched.range.start;
    return { komis: p.komis, title: p.title, tasks: leaf.length, links: inner, linkedPct: leaf.length ? Math.round(linked / leaf.length * 100) : 0, noPred, noSucc, noResource: leaf.filter((r) => !r.resources.length && !r.milestone).length, noDates: leaf.filter((r) => r.start == null).length,
      noBaseline: leaf.filter((r) => r.bStart == null).length, late: leaf.filter((r) => r.late).length, done: leaf.filter((r) => r.pct >= 100).length, critical: leaf.filter((r) => r.critical).length, sharedResources: shared.size, conflicts: mine.length, crossConflicts: cross.length, conflictHours: Math.round(mine.reduce((s, c) => s + c.hours, 0)),
      crossLinks: crossBy.get(p.komis) || 0, start, finish: fin, slipDays: bfin ? Math.round((fin - bfin) / DAY) : null, statusDate: p.sched.statusDate };
  });
}
