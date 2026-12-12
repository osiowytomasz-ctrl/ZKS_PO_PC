// Pamięć sesji Symulatora: model 3D (STL / STEP) wraz z położeniem trzymany w oknie głównym programu, więc nie ginie po wyjściu z modułu
// (ramka symulatora jest niszczona przy zmianie modułu). Pamięć żyje do zamknięcia programu – modelu nie zapisujemy na dysk (jest duży i pochodzi z pliku użytkownika);
// przy zamykaniu programu rejestr „niezapisanych zmian” (logic/dirty.js) informuje, że w symulatorze jest model, który trzeba będzie wczytać ponownie.
// Bez DOM i bez bazy – test: test/sim-session.test.js.
import { registerDirty, notifyDirty } from './dirty.js';

const state = { model: null, transform: null, edges: true, changedAt: 0 };

/** Zapamiętuje stan z ramki: msg = { model?: { name, pos, nrm } | null, transform?: {…}, edges?: bool }; „model” obecny w komunikacie zastępuje (null = usunięty). */
export function saveSimState(msg) {
  if (!msg || typeof msg !== 'object') return;
  if ('model' in msg) {
    const m = msg.model;
    state.model = m && m.pos && m.nrm ? { name: String(m.name || 'model'), pos: m.pos, nrm: m.nrm } : null;
    if (!state.model) state.transform = null;
  }
  if (msg.transform && typeof msg.transform === 'object') state.transform = { ...msg.transform };
  if ('edges' in msg) state.edges = msg.edges !== false;
  state.changedAt = Date.now(); notifyDirty();
}
/** Stan do przywrócenia po ponownym otwarciu symulatora ({ model, transform, edges }; model null = brak). */
export const loadSimState = () => ({ model: state.model, transform: state.transform, edges: state.edges });
export const clearSimState = () => { state.model = null; state.transform = null; state.changedAt = 0; notifyDirty(); };
const moved = (t) => !!t && ['offX', 'offY', 'offZ', 'rotX', 'rotY', 'rotZ'].some((k) => Number(t[k]) !== 0 && String(t[k] ?? '').trim() !== '') || (!!t && t.scale != null && Number(t.scale) !== 100);

/** Pozycje do rejestru niezapisanych zmian (puste = brak modelu w pamięci). */
export function simDirtyItems() {
  const m = state.model; if (!m) return [];
  const tris = (m.pos.length / 9) | 0, t = state.transform;
  const lines = [`Model „${m.name}” – ${tris.toLocaleString('pl-PL')} trójkątów`];
  if (moved(t)) lines.push(`Ustawiono położenie / obrót / skalę modelu (X ${t.offX ?? 0}, Y ${t.offY ?? 0}, Z ${t.offZ ?? 0}; RX ${t.rotX ?? 0}°, RY ${t.rotY ?? 0}°, RZ ${t.rotZ ?? 0}°; skala ${t.scale ?? 100}%)`);
  return [{ module: 'symulator', severity: 'unsaved', title: 'Symulator: wczytany model 3D', lines,
    hint: 'Model jest pamiętany tylko do zamknięcia programu (wychodzenie z symulatora go nie kasuje). Po ponownym uruchomieniu programu wczytaj plik modelu (STL / STEP) jeszcze raz i ustaw jego położenie. Program NC w edytorze jest zapamiętywany automatycznie.' }];
}
registerDirty('sim', simDirtyItems);
