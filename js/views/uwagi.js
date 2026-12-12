// Skrzynka uwag (tylko PC): pomysły, błędy i uwagi użytkowników do programu.
// Każdy wrzuca zgłoszenia i widzi własne (z odpowiedzią administratora); GOD w Tablicy czyta wszystkie, zmienia status, odpowiada i usuwa.
import { h, clear, toast, confirmBox } from '../ui.js';
import { firebase, fbUid } from '../fb.js';
import * as U from '../logic/uwagi.js';
import { tablicaAccess } from '../logic/tablicaAccess.js';
import { moduleLevelOf } from '../logic/moduleLevels.js';

export function mountUwagi(el, ctx) {
  const me = () => ({ name: (ctx.user && (ctx.user.name || ctx.user.email)) || '' });
  const acc = () => tablicaAccess(moduleLevelOf(ctx.user, 'tablica'));
  const st = { type: 'pomysl', mine: [], all: null, filter: { type: '', status: '', q: '' }, busy: false };

  // ---------- formularz ----------
  const typeBtns = Object.entries(U.TYPES).map(([k, v]) => h('button', { class: 'btn', onclick: () => { st.type = k; paintForm(); } }, `${v.icon} ${v.label}`));
  const hint = h('p', { class: 'muted', style: { margin: '6px 0' } });
  const areaSel = h('select', { style: { padding: '6px' } }, h('option', { value: '' }, '— którego miejsca dotyczy —'), ...U.AREAS.map((a) => h('option', { value: a }, a)));
  const subSel = h('select', { style: { padding: '6px', display: 'none' }, title: 'Podmoduł, tabela albo funkcja (opcjonalnie)' });
  const paintSub = () => {
    const list = U.SUBS[areaSel.value] || [];
    clear(subSel).append(h('option', { value: '' }, '— podmoduł / tabela / funkcja —'), ...list.map((a) => h('option', { value: a }, a)));
    subSel.style.display = list.length ? '' : 'none'; subSel.value = '';
  };
  areaSel.addEventListener('change', paintSub);
  const title = h('input', { type: 'text', maxlength: U.LIMITS.title, placeholder: 'Krótki tytuł', style: { padding: '6px', width: '100%', boxSizing: 'border-box' } });
  const text = h('textarea', { rows: 6, maxlength: U.LIMITS.text, placeholder: 'Opisz sprawę. Przy błędzie: co kliknąłeś, czego się spodziewałeś i co się stało.', style: { padding: '6px', width: '100%', boxSizing: 'border-box', fontFamily: 'inherit' } });
  const counter = h('span', { class: 'muted', style: { fontSize: '11px' } });
  const sendBtn = h('button', { class: 'btn primary', onclick: () => send() }, '📮 Wyślij do skrzynki');
  const paintCount = () => { counter.textContent = `${text.value.length}/${U.LIMITS.text}`; };
  text.addEventListener('input', paintCount);
  function paintForm() {
    typeBtns.forEach((b, i) => b.classList.toggle('primary', Object.keys(U.TYPES)[i] === st.type));
    hint.textContent = U.TYPES[st.type].hint; paintCount();
  }

  async function send() {
    if (st.busy) return;
    const r = U.makeEntry({ type: st.type, area: areaSel.value, sub: subSel.value, title: title.value, text: text.value, by: me().name, uid: fbUid(), version: ctx.version || '' });
    if (r.error) { toast(r.error, true); return; }
    if (st.mine.length >= U.LIMITS.perAuthor) { toast(`Limit ${U.LIMITS.perAuthor} zgłoszeń na osobę – wycofaj stare, zanim dodasz nowe.`, true); return; }
    st.busy = true; sendBtn.disabled = true;
    try {
      const { sdk, db } = await firebase();
      const uid = fbUid();
      await sdk.setDoc(sdk.doc(db, 'uwagi', uid), { name: me().name, e: { [r.entry.id]: r.entry } }, { merge: true });
      toast('Dziękujemy! Zgłoszenie trafiło do skrzynki.');
      title.value = ''; text.value = ''; areaSel.value = ''; paintSub(); paintCount();
      await load();
    } catch (e) { toast('Nie wysłano: ' + (e.code === 'permission-denied' ? 'brak uprawnień (opublikuj reguły Firestore: uwagi)' : e.message || e), true); }
    st.busy = false; sendBtn.disabled = false;
  }

  // ---------- odczyt ----------
  const mineBox = h('div', {});
  const allBox = h('div', {});
  async function load() {
    try {
      const { sdk, db } = await firebase();
      const uid = fbUid();
      const [e, s] = await Promise.all([sdk.getDoc(sdk.doc(db, 'uwagi', uid)), sdk.getDoc(sdk.doc(db, 'uwagi_stan', uid))]);
      st.mine = U.mergeAll(e.exists() ? [{ uid, data: e.data() }] : [], s.exists() ? [{ uid, data: s.data() }] : []);
      if (acc().uwagiRead) {
        const [ea, sa] = await Promise.all([sdk.getDocs(sdk.collection(db, 'uwagi')), sdk.getDocs(sdk.collection(db, 'uwagi_stan'))]);
        const ed = [], sd = []; ea.forEach((d) => ed.push({ uid: d.id, data: d.data() })); sa.forEach((d) => sd.push({ uid: d.id, data: d.data() }));
        st.all = U.mergeAll(ed, sd);
      }
    } catch (e) {
      const msg = e.code === 'permission-denied' ? 'Brak uprawnień – opublikuj reguły Firestore (uwagi, uwagi_stan).' : 'Nie wczytano: ' + (e.message || e);
      clear(mineBox).append(h('p', { class: 'err' }, msg)); return;
    }
    paintMine(); paintAll();
  }

  const badge = (x) => h('span', { style: { background: (U.STATUSES[x.status] || U.STATUSES.nowe).color, color: '#222', borderRadius: '10px', padding: '1px 8px', fontSize: '11px', fontWeight: 600 } }, (U.STATUSES[x.status] || U.STATUSES.nowe).label);
  const when = (x) => new Date(x.at).toLocaleString('pl-PL');

  function paintMine() {
    clear(mineBox);
    if (!st.mine.length) { mineBox.append(h('p', { class: 'muted' }, 'Nie wysłałeś jeszcze żadnego zgłoszenia.')); return; }
    mineBox.append(...st.mine.map((x) => h('div', { style: { borderBottom: '1px solid #eee', padding: '6px 0' } },
      h('div', { class: 'row', style: { gap: '8px', alignItems: 'center' } },
        h('b', {}, `${(U.TYPES[x.type] || {}).icon || ''} ${x.title}`), badge(x), h('span', { class: 'grow' }),
        x.status === 'nowe' ? h('button', { class: 'btn small', title: 'Usuń zgłoszenie, zanim ktoś się nim zajął', onclick: () => withdraw(x) }, 'Wycofaj') : null),
      h('div', { class: 'muted', style: { fontSize: '11px' } }, `${when(x)}${x.area ? ' · ' + x.area + (x.sub ? ' › ' + x.sub : '') : ''}`),
      h('div', { style: { whiteSpace: 'pre-wrap', margin: '2px 0' } }, x.text),
      x.reply ? h('div', { style: { background: '#e8f5e9', borderLeft: '3px solid #43a047', padding: '4px 8px', margin: '4px 0', color: '#1b1b1b' } }, h('b', {}, 'Odpowiedź' + (x.decidedBy ? ` (${x.decidedBy})` : '') + ': '), x.reply) : null,
      askBox(x))));
  }

  // ---------- pytanie „czy zmiana działa?” – odpowiada autor ----------
  function askBox(x) {
    const s = U.askState(x);
    if (s === 'none') return null;
    if (s !== 'pending') return h('div', { class: 'muted', style: { fontSize: '12px', margin: '2px 0' } }, `Twoja odpowiedź na pytanie „czy działa?”: ${s === 'ok' ? '✔ działa' : '✖ nie działa'}${x.fb.note ? ' – ' + x.fb.note : ''} (${new Date(x.fb.at).toLocaleString('pl-PL')})`);
    const note = h('textarea', { rows: 2, maxlength: U.FB_NOTE, placeholder: 'Uwagi (przy „nie działa” – co nadal jest nie tak)…', style: { padding: '4px', width: '100%', boxSizing: 'border-box', fontFamily: 'inherit' } });
    return h('div', { style: { background: '#fff4b0', borderLeft: '3px solid #f9a825', padding: '6px 8px', margin: '4px 0', color: '#1b1b1b' } },
      h('b', {}, `❓ ${x.ask.by || 'Administrator'} pyta: czy zmiana działa?`), note,
      h('div', { class: 'row', style: { gap: '6px', marginTop: '4px' } },
        h('button', { class: 'btn small primary', onclick: () => answer(x, true, note.value) }, '✔ Działa'),
        h('button', { class: 'btn small', onclick: () => answer(x, false, note.value) }, '✖ Nie działa')));
  }
  async function answer(x, ok, note) {
    const r = U.makeFeedback({ ok, note });
    if (r.error) { toast(r.error, true); return; }
    try {
      const { sdk, db } = await firebase();
      await sdk.updateDoc(sdk.doc(db, 'uwagi', fbUid()), { ['e.' + x.id + '.fb']: r.fb });
      toast('Dziękujemy za odpowiedź.'); await load();
    } catch (e) { toast('Nie zapisano: ' + (e.message || e), true); }
  }
  async function ask(x) {
    if (U.askState(x) === 'pending') { toast('Pytanie już czeka na odpowiedź autora.'); return; }
    if (!(await confirmBox('Zapytać autora, czy działa?', `„${x.title}” (${x.by || '?'})\nAutor zobaczy pytanie w swojej skrzynce uwag (i powiadomienie po uruchomieniu programu).`, 'Zapytaj'))) return;
    try {
      const { sdk, db } = await firebase();
      await sdk.setDoc(sdk.doc(db, 'uwagi_stan', x.uid), { s: { [x.id]: { ask: U.makeAsk({ by: me().name }) } } }, { merge: true });
      toast('Pytanie wysłane do ' + (x.by || 'autora') + '.'); await load();
    } catch (e) { toast('Nie wysłano: ' + (e.code === 'permission-denied' ? 'brak uprawnień (reguły Firestore: uwagi_stan)' : e.message || e), true); }
  }
  const ASK_LABEL = { pending: '❓ czeka na odpowiedź autora', ok: '✔ autor: działa', nok: '✖ autor: nie działa' };
  const askChip = (x) => { const s = U.askState(x); return s === 'none' ? null : h('span', { style: { background: s === 'ok' ? '#d4efb9' : s === 'nok' ? '#f0d9d9' : '#fff4b0', color: '#222', borderRadius: '10px', padding: '1px 8px', fontSize: '11px' } }, ASK_LABEL[s]); };

  async function withdraw(x) {
    if (!(await confirmBox('Wycofać zgłoszenie?', `„${x.title}”`, 'Wycofaj'))) return;
    try {
      const { sdk, db } = await firebase();
      await sdk.updateDoc(sdk.doc(db, 'uwagi', fbUid()), { ['e.' + x.id]: sdk.deleteField() });
      toast('Zgłoszenie wycofane.'); await load();
    } catch (e) { toast('Nie wycofano: ' + (e.message || e), true); }
  }

  // ---------- administrator (GOD): wszystkie zgłoszenia ----------
  const fType = h('select', {}, h('option', { value: '' }, 'Wszystkie rodzaje'), ...Object.entries(U.TYPES).map(([k, v]) => h('option', { value: k }, `${v.icon} ${v.label}`)));
  const fStatus = h('select', {}, h('option', { value: '' }, 'Wszystkie statusy'), ...Object.entries(U.STATUSES).map(([k, v]) => h('option', { value: k }, v.label)));
  const fAsk = h('select', { title: 'Pytanie do autora „czy działa?”' }, h('option', { value: '' }, 'Pytanie „czy działa?”: wszystkie'), h('option', { value: 'none' }, 'nie pytano'), ...Object.entries({ pending: 'czeka na odpowiedź', ok: 'działa', nok: 'nie działa' }).map(([k, v]) => h('option', { value: k }, v)));
  const fQ = h('input', { type: 'search', placeholder: 'Szukaj…', style: { padding: '5px', minWidth: '160px' } });
  const sum = h('span', { class: 'muted' });
  for (const c of [fType, fStatus, fAsk]) c.addEventListener('change', () => { st.filter.type = fType.value; st.filter.status = fStatus.value; st.filter.ask = fAsk.value; paintAll(); });
  fQ.addEventListener('input', () => { st.filter.q = fQ.value; paintAll(); });
  const shown = () => U.filterEntries(st.all || [], st.filter);

  function paintAll() {
    if (!acc().uwagiRead) return;
    clear(allBox);
    const c = U.counts(st.all || []), list = shown();
    sum.textContent = `Razem ${c.total}: nowe ${c.nowe}, w toku ${c.wtoku}, zrobione ${c.zrobione}, odrzucone ${c.odrzucone} · 🐞 ${c.blad} · 💡 ${c.pomysl} · 📝 ${c.uwaga} · pokazano ${list.length}`;
    if (!list.length) { allBox.append(h('p', { class: 'muted' }, st.all && st.all.length ? 'Nic nie pasuje do filtra.' : 'Skrzynka pusta.')); return; }
    allBox.append(...list.map((x) => {
      const status = h('select', {}, ...Object.entries(U.STATUSES).map(([k, v]) => h('option', { value: k, selected: k === x.status }, v.label)));
      const reply = h('input', { type: 'text', maxlength: U.LIMITS.reply, value: x.reply || '', placeholder: 'Odpowiedź dla autora…', style: { padding: '4px', flex: '1', minWidth: '200px' } });
      const manage = acc().uwagiManage ? h('div', { class: 'row', style: { gap: '6px', marginTop: '4px', flexWrap: 'wrap' } }, status, reply,
        h('button', { class: 'btn small primary', onclick: () => decide(x, status.value, reply.value) }, 'Zapisz'),
        h('button', { class: 'btn small', title: 'Wyślij autorowi pytanie, czy zmiana działa (odpowiedź wróci tutaj)', onclick: () => ask(x) }, '❓ Zapytaj, czy działa'),
        h('button', { class: 'btn small', title: 'Usuń zgłoszenie na stałe', onclick: () => remove(x) }, '🗑')) : null;
      return h('div', { style: { borderBottom: '1px solid #eee', padding: '6px 0' } },
        h('div', { class: 'row', style: { gap: '8px', alignItems: 'center' } }, h('b', {}, `${(U.TYPES[x.type] || {}).icon || ''} ${x.title}`), badge(x), askChip(x)),
        h('div', { class: 'muted', style: { fontSize: '11px' } }, `${when(x)} · od: ${x.by || '?'}${x.area ? ' · ' + x.area + (x.sub ? ' › ' + x.sub : '') : ''}${x.ver ? ' · wersja ' + x.ver : ''}`),
        h('div', { style: { whiteSpace: 'pre-wrap', margin: '2px 0' } }, x.text),
        x.fb && x.fb.note && U.askState(x) !== 'pending' ? h('div', { class: 'muted', style: { fontSize: '12px' } }, `Autor (${new Date(x.fb.at).toLocaleString('pl-PL')}): ${x.fb.note}`) : null, manage);
    }));
  }
  async function decide(x, status, reply) {
    const r = U.makeDecision({ status, reply, by: me().name });
    if (r.error) { toast(r.error, true); return; }
    try {
      const { sdk, db } = await firebase();
      await sdk.setDoc(sdk.doc(db, 'uwagi_stan', x.uid), { s: { [x.id]: r.decision } }, { merge: true });
      toast('Zapisano.'); await load();
    } catch (e) { toast('Nie zapisano: ' + (e.code === 'permission-denied' ? 'brak uprawnień (reguły Firestore: uwagi_stan)' : e.message || e), true); }
  }
  async function remove(x) {
    if (!(await confirmBox('Usunąć zgłoszenie?', `„${x.title}” (${x.by})\nTego nie można cofnąć.`, 'Usuń'))) return;
    try {
      const { sdk, db } = await firebase();
      await sdk.updateDoc(sdk.doc(db, 'uwagi', x.uid), { ['e.' + x.id]: sdk.deleteField() });
      try { await sdk.updateDoc(sdk.doc(db, 'uwagi_stan', x.uid), { ['s.' + x.id]: sdk.deleteField() }); } catch { /* brak decyzji */ }
      toast('Usunięte.'); await load();
    } catch (e) { toast('Nie usunięto: ' + (e.message || e), true); }
  }
  async function copyList() {
    const t = U.toText(shown());
    try { await navigator.clipboard.writeText(t); toast(`Skopiowano ${shown().length} zgłoszeń do schowka.`); } catch { toast('Schowek niedostępny.', true); }
  }

  el.append(h('div', { style: { maxWidth: '900px', margin: '0 auto' } },
    acc().uwagiPost ? h('div', { class: 'panel' },
      h('h2', {}, '💡 Skrzynka uwag'),
      h('p', { class: 'muted' }, 'Masz pomysł, znalazłeś błąd albo coś Ci przeszkadza w programie? Napisz tutaj – zgłoszenia czyta administrator i odpowiada w tym miejscu.'),
      h('div', { class: 'row', style: { gap: '6px' } }, ...typeBtns), hint,
      h('div', { class: 'row', style: { gap: '6px', marginBottom: '6px', flexWrap: 'wrap' } }, areaSel, subSel), title, h('div', { style: { height: '6px' } }), text,
      h('div', { class: 'row', style: { gap: '10px', marginTop: '6px', alignItems: 'center' } }, sendBtn, counter)) : h('div', { class: 'panel' }, h('h2', {}, '💡 Skrzynka uwag'), h('p', { class: 'muted' }, 'Wysyłanie zgłoszeń jest wyłączone dla Twojego poziomu (Tablica → Poziomy dostępu).')),
    h('div', { class: 'panel', style: { marginTop: '12px' } }, h('h2', {}, 'Moje zgłoszenia'), mineBox),
    acc().uwagiRead ? h('div', { class: 'panel', style: { marginTop: '12px' } }, h('h2', {}, '🔐 Wszystkie zgłoszenia (administrator)'),
      h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '6px' } }, fType, fStatus, fAsk, fQ, h('button', { class: 'btn small', onclick: load }, 'Odśwież'), h('button', { class: 'btn small', title: 'Skopiuj widoczne zgłoszenia jako tekst', onclick: copyList }, '📋 Kopiuj')),
      h('div', { style: { margin: '0 0 6px' } }, sum), allBox) : null));
  paintForm(); load();
}

/** Po uruchomieniu: przypomnienie autorowi o pytaniach „czy zmiana działa?” (bez Tablicy – tylko odczyt własnych dokumentów). */
export async function checkUwagiAsks(ctx) {
  try {
    const { sdk, db } = await firebase();
    const uid = fbUid(); if (!uid) return;
    const [e, s] = await Promise.all([sdk.getDoc(sdk.doc(db, 'uwagi', uid)), sdk.getDoc(sdk.doc(db, 'uwagi_stan', uid))]);
    if (!e.exists() || !s.exists()) return;
    const n = U.pendingAsks(U.mergeAll([{ uid, data: e.data() }], [{ uid, data: s.data() }])).length;
    if (n) toast(`❓ Administrator pyta, czy zmiana działa (${n === 1 ? '1 zgłoszenie' : n + ' zgłoszenia'}) – odpowiedz w 💡 Uwagi.`);
  } catch { /* brak dostępu albo połączenia – bez przypomnienia */ }
}
