// Panel „Narzędzie scalone (trwale złączone)” w Konturach (pod parametrami D:N) – te same pola co w „Części i typ…”: scalone na wejściu (Ms) i na wyjściu (Mk),
// z własnym przyciskiem zapisu. Zapis w bazie PSWT (pola fi / fo wpisu; druga strona zapisuje się sama – logic/fused.js). Wymaga PSWT w trybie „równolegle” albo „tylko baza”.
import { h, clear, toast } from '../ui.js';
import { getMode } from '../migrationStore.js';
import { loadPartsData, saveFusedDb } from '../pswtStore.js';
import { toolCatalog, invalidateCatalog } from '../catalog.js';
import * as FU from '../logic/fused.js';
import * as P from '../logic/toolParts.js';

const low = (t) => String(t ?? '').trim().toLowerCase();

/** Panel dla narzędzia [tool] (pozycja katalogu); [canEdit] – czy wolno zapisywać (GOD: edytor części). Zwraca element (wypełnia się po wczytaniu). */
export function fusedPanel({ tool, canEdit = false }) {
  const box = h('div', { style: { border: '1px solid #b39ddb', background: '#fbf8ff', padding: '6px 8px', margin: '6px 0', fontSize: '12px' } },
    h('b', {}, '🔗 Narzędzie scalone (trwale złączone)'), h('div', { class: 'muted' }, 'Wczytywanie…'));
  (async () => {
    const head = h('b', {}, '🔗 Narzędzie scalone (trwale złączone)');
    const note = h('div', { class: 'muted', style: { fontSize: '11px', margin: '2px 0 4px' } }, 'Narzędzia zapieczone, których nie da się rozdzielić: ToolBuilder i ToolTrack biorą cały komplet. Frez – scalenie na wejściu, stożek – na wyjściu, redukcja – po obu stronach. Druga strona zapisuje się sama.');
    let mode = 'sheet'; try { mode = await getMode('pswt', true); } catch { /* jak arkusz */ }
    if (mode === 'sheet') { clear(box).append(head, note, h('div', { class: 'muted' }, 'Scalanie działa, gdy PSWT jest w trybie „równolegle” albo „tylko baza” (GOD: ⇄ Migracja w Produktach).')); return; }
    let data, catTools = [];
    try { data = await loadPartsData(); } catch (e) { clear(box).append(head, h('div', { class: 'err' }, 'Nie wczytano PSWT z bazy: ' + (e.message || e))); return; }
    try { catTools = (await toolCatalog()).tools || []; } catch { /* bez podpowiedzi i kontroli mocowań */ }
    const entryByCode = new Map(data.entries.map((e) => [low((e.v || {}).B), e]));
    const entry = entryByCode.get(low(tool.productCode));
    if (!entry) { clear(box).append(head, h('div', { class: 'muted' }, `Narzędzia „${tool.productCode}” nie ma w PSWT w bazie.`)); return; }
    const toolByCode = new Map(catTools.map((t) => [low(t.productCode), t]));
    const st = { fi: String(entry.fi || ''), fo: String(entry.fo || '') };
    const sides = FU.fusedSides(tool, P.toolTypeOf(tool, String(entry.tt || '')), catTools);
    const msg = h('div', { style: { minHeight: '16px' } });
    const check = () => {
      const c = FU.checkFused(tool, sides.input ? st.fi : '', sides.output ? st.fo : '', toolByCode);
      msg.textContent = [...c.errors.map((x) => '✖ ' + x), ...c.warnings.map((x) => '⚠ ' + x)].join('  '); msg.style.color = c.errors.length ? '#c62828' : '#8a5a00';
      return c;
    };
    const listId = 'fused-codes-' + low(tool.productCode).replace(/[^a-z0-9]/g, '');
    const inp = (key, label, tip) => h('label', { style: { display: 'grid', gridTemplateColumns: '150px 1fr', gap: '6px', alignItems: 'center', margin: '2px 0' }, title: tip }, h('span', {}, label),
      h('input', { type: 'text', list: listId, value: st[key].toUpperCase(), disabled: !canEdit, placeholder: 'kod narzędzia (puste – brak)', autocomplete: 'off', style: { padding: '1px 4px' }, oninput: (e) => { st[key] = low(e.target.value); check(); } }));
    const save = h('button', { class: 'btn small primary', disabled: !canEdit, title: canEdit ? 'Zapisz scalenie w bazie PSWT' : 'Zmiana scalenia – prawo edytora części (GOD)', onclick: async () => {
      const fi = sides.input ? st.fi : '', fo = sides.output ? st.fo : '';
      if (check().errors.length) return;
      const cur = new Map(data.entries.map((e) => [low((e.v || {}).B), { fi: low(e.fi), fo: low(e.fo) }]));
      const writes = [...FU.fusedWrites(tool.productCode, fi, fo, cur)].filter(([c, p]) => { const was = cur.get(c) || {}; return Object.entries(p).some(([k, v]) => low(v) !== low(was[k])); });
      const missing = writes.filter(([c]) => !entryByCode.get(c)).map(([c]) => c.toUpperCase());
      if (missing.length) { msg.textContent = '✖ Narzędzia nie ma w PSWT w bazie: ' + missing.join(', '); msg.style.color = '#c62828'; return; }
      if (!writes.length) { toast('Bez zmian.'); return; }
      save.disabled = true;
      try {
        for (const [c, p] of writes) { const e0 = entryByCode.get(c), saved = await saveFusedDb(e0.n, p); if (saved) { e0.fi = saved.fi; e0.fo = saved.fo; } }
        invalidateCatalog();
        toast(fi || fo ? `Scalenie zapisane: ${[fi, tool.productCode, fo].filter(Boolean).map((x) => String(x).toUpperCase()).join(' / ')}` : 'Scalenie usunięte.');
        window.dispatchEvent(new CustomEvent('zks:toolparts', { detail: { code: tool.productCode, fused: Object.fromEntries(writes) } }));   // ToolBuilder przelicza komplety
      } catch (e) { toast('Nie zapisano scalenia: ' + (e.message || e), true); }
      save.disabled = !canEdit;
    } }, 'Zapisz scalenie');
    clear(box).append(head, note,
      h('datalist', { id: listId }, ...catTools.slice(0, 5000).map((t) => h('option', { value: String(t.productCode).toUpperCase() }, [t.columnD, t.columnE, t.columnF].filter(Boolean).join(' ')))),
      sides.input ? inp('fi', 'Scalone na wejściu (Ms):', 'Narzędzie po stronie wrzeciona, z którym to narzędzie jest trwale złączone (np. frez → oprawka)') : null,
      sides.output ? inp('fo', 'Scalone na wyjściu (Mk):', 'Narzędzie po stronie skrawającej trwale złączone z tym (np. stożek → redukcja)') : null,
      h('div', { class: 'row', style: { gap: '8px', alignItems: 'center', marginTop: '4px' } }, save, canEdit ? null : h('span', { class: 'muted' }, 'Zmiana: GOD (edytor części).')), msg);
    check();
  })();
  return box;
}
