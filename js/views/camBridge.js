// CAM w Symulatorze: dane narzędzi z Assem.Tool (narzędzia złożone / zespoły BN) dla ramki symulatora przez postMessage 'cam-call' → 'cam-done' (views/web.js).
// tools – lekka lista zespołów (kody, grupa, rodzaj, Φ, L) i źródło danych; profile(i) – bryła obrotowa zespołu TAK SAMA jak w podglądzie 3D Assem.Tool
// (G.buildMesh: profil każdego narzędzia składowego + przesunięcia osiowe, płytki z G.insertsForMesh). Tylko odczyt.
// UWAGA: w narzędziowni oś Z rośnie w stronę CZUBKA – pierwsze narzędzie zespołu jest tnące (u góry siatki), ostatnie to oprawka; symulator CAM ma czubek w punkcie ścieżki,
// więc profil przechodzi do niego z odwróconym kierunkiem (CAM.profileFromMesh: a = (zmax − z) / 10).
import { api } from '../ui.js';
import { getSnapshot } from '../snapStore.js';
import { getMode } from '../migrationStore.js';
import { loadBnRowsDb } from '../bnStore.js';
import { toolCatalog, confirmedContoursQuick } from '../catalog.js';
import * as B from '../logic/builder.js';
import * as G from '../logic/toolGeometry.js';

let cache = null;   // { rows, index, source }
/** Zespoły BN jak w Assem.Tool: tryb „baza” – z bazy; inaczej migawka BN w Firebase; gdy jej brak – baza, a na końcu arkusz BN (wolno, do kilku minut). */
async function load() {
  if (cache) return cache;
  let rows = [], source = '', mode = 'sheet';
  try { mode = await getMode('bn'); } catch { /* domyślnie arkusz */ }
  if (mode === 'db') { try { rows = await loadBnRowsDb(); source = 'baza (tryb „tylko baza”)'; } catch { /* dalej */ } }
  if (!rows.length) { try { const snap = await getSnapshot('bn'); rows = (snap && snap.data && Array.isArray(snap.data.rows) && snap.data.rows) || []; if (rows.length) source = 'migawka BN w bazie Firebase'; } catch { /* dalej */ } }
  if (!rows.length && mode !== 'db') { try { rows = await loadBnRowsDb(); if (rows.length) source = 'zespoły BN w bazie'; } catch { /* dalej */ } }
  if (!rows.length) { const d = await api('getBNbaseData', [], { timeoutMs: 300000 }); rows = (d && d.rows) || []; if (rows.length) source = 'arkusz BN'; }
  if (!rows.length) throw new Error('Nie znaleziono zespołów BN (Assem.Tool): brak danych w bazie i w arkuszu.');
  const index = G.toolIndex(await toolCatalog(), await confirmedContoursQuick());
  cache = { rows, index, source };
  return cache;
}
const r2 = (v) => Math.round(v * 100) / 100;

/** Lista zespołów: { source, list: [{ i, codes, group, type, d, l, extra }] }. */
export async function camTools() {
  const { rows, source } = await load();
  return { source, list: rows.map((row, i) => ({ i, codes: B.bnTeamCodes(row).join('; '), group: String(B.bnValue(row, 'group') || ''), type: String(B.bnValue(row, 'type') || ''), d: String(B.bnValue(row, 'diameter') || ''), l: String(B.bnValue(row, 'length') || ''), extra: String(B.bnExtraText(row) || '') })).filter((t) => t.codes) };
}
/**
 * Bryła obrotowa zespołu o indeksie i (jednostka 0,1 mm, oś Z do góry, czubek = najmniejsze z):
 * { name, tools: [{ code, pts: [[z, r]] }], inserts: [[[x, z]]], cut: [z0, z1] (zakres narzędzia tnącego – pierwszej pozycji zespołu) }. Czubek = największe z.
 */
export async function camProfile(i) {
  const { rows, index } = await load(), row = rows[Number(i)];
  if (!row) throw new Error('Nie ma takiego zespołu.');
  const codes = B.bnTeamCodes(row), stts = codes.map((c) => index.stackTool(c)).filter(Boolean);
  if (!stts.length) throw new Error('Brak konturu narzędzia (kolumna T arkusza ND_CACHE) dla ' + codes.join('; '));
  const mesh = G.buildMesh(stts.map((s) => s.contour), 36, [], stts.map((s) => G.fitSeat(s)));
  if (!mesh) throw new Error('Nie udało się zbudować bryły narzędzia ' + codes.join('; '));
  const tools = mesh.profiles.map((p, k) => (p ? { code: stts[k].code || codes[k] || '', pts: p.map((q) => [r2(q.y + mesh.offsets[k]), r2(q.x)]) } : null)).filter(Boolean);
  let inserts = [];
  try { inserts = G.insertsForMesh(stts, mesh.offsets).map((q) => (q.poly || []).map((p) => [r2(p.x), r2(p.y)])).filter((q) => q.length > 2); } catch { /* bez płytek – sam kontur */ }
  const cutTool = tools[0], zs = cutTool ? cutTool.pts.map((q) => q[0]) : [0, 0];
  return { name: codes.join('; '), tools, inserts, cut: [Math.min(...zs), Math.max(...zs)] };
}
