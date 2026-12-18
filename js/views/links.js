// Moduł „🔗 Linki” – wspólne i prywatne zakładki (jak menedżer zakładek: grupy, kafelki z ikoną strony, szukanie, ulubione).
// Link: Grupa, Nazwa, Adres (strona WWW, poczta albo katalog na dysku – otwierany w Eksploratorze w programie PC), Opis; 🌐 publiczny – widzą wszyscy, 🔒 prywatny – tylko twórca. Zmienia i usuwa twórca, GOD – wszystko.
// Ulubione (★) i zwinięte grupy – tylko na tym komputerze. Przeciągnięcie adresu z przeglądarki na okno – nowy link.
import { h, clear, toast, modal, confirmBox } from '../ui.js';
import * as L from '../logic/links.js';
import { watchLinks, saveLink, deleteLink, myLinkUid } from '../userLinksStore.js';
import { grafikLevelOf } from '../logic/grafikAccess.js';

const LS = { fav: 'zks.links.fav', fold: 'zks.links.fold', scope: 'zks.links.scope', view: 'zks.links.view' };
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* bez pamięci */ } };
const SCOPES = [['all', 'Wszystkie'], ['fav', '★ Ulubione'], ['mine', 'Moje'], ['pub', '🌐 Publiczne'], ['priv', '🔒 Prywatne']];

export function mountLinks(el, ctx) {
  const god = () => grafikLevelOf(ctx.user) === 'god';
  const me = () => (ctx.user && (ctx.user.name || ctx.user.email)) || '';
  const st = { list: null, err: '', q: '', scope: lsGet(LS.scope, 'all'), view: lsGet(LS.view, 'tiles'), fav: new Set(lsGet(LS.fav, [])), fold: new Set(lsGet(LS.fold, [])) };
  let unwatch = null;

  const open = (x) => {
    if (L.isDirPath(x.u)) {   // katalog na dysku: program PC – Eksplorator; przeglądarka nie otwiera folderów – kopiujemy ścieżkę
      if (window.zks && window.zks.openDir) window.zks.openDir(x.u).then((r) => { if (!r || !r.ok) toast(`Nie otwarto katalogu ${x.u}: ${(r && r.error) || 'błąd'}`, true); }, () => toast('Nie otwarto katalogu.', true));
      else copy(x, 'Przeglądarka nie otwiera katalogów z dysku (otworzysz go w programie PC) – skopiowano ścieżkę: ');
      return;
    }
    if (window.zks && window.zks.openExternal) window.zks.openExternal(x.u).then((ok) => { if (ok === false) toast('Tego adresu nie da się otworzyć z programu.', true); }, () => toast('Nie otwarto linku.', true));
    else window.open(x.u, '_blank', 'noopener');
  };
  const copy = async (x, msg = L.isDirPath(x.u) ? 'Skopiowano ścieżkę: ' : 'Skopiowano adres: ') => { try { await (window.zks && window.zks.copyText ? window.zks.copyText(x.u) : navigator.clipboard.writeText(x.u)); toast(msg + x.u); } catch { toast('Nie skopiowano adresu.', true); } };
  const toggleFav = (x) => { if (st.fav.has(x.id)) st.fav.delete(x.id); else st.fav.add(x.id); lsSet(LS.fav, [...st.fav]); paint(); };

  // ---------- okno: nowy link / zmiana ----------
  function editDialog(old = null, preset = {}) {
    const src = old || { g: '', n: '', u: '', d: '', pub: false, ...preset };
    const listId = 'links-groups-' + Math.random().toString(36).slice(2);
    const g = h('input', { type: 'text', value: src.g, list: listId, maxlength: L.MAX.g, placeholder: 'np. Dostawcy, Normy, Kadry' });
    const n = h('input', { type: 'text', value: src.n, maxlength: L.MAX.n, placeholder: 'np. Katalog Sandvik' });
    const u = h('input', { type: 'text', value: src.u, maxlength: L.MAX.u, placeholder: 'https://… albo katalog, np. Z:\\Zlecenia lub \\\\serwer\\dane' });
    const d = h('textarea', { rows: 3, maxlength: L.MAX.d, placeholder: 'Do czego służy, login, uwagi…' }); d.value = src.d || '';
    const pub = h('input', { type: 'radio', name: listId, checked: !!src.pub }), priv = h('input', { type: 'radio', name: listId, checked: !src.pub });
    const err = h('div', { class: 'err', style: { minHeight: '18px' } });
    // nazwa z adresu, gdy pusta (jak „dodaj zakładkę” w przeglądarce)
    u.addEventListener('blur', () => { const v = L.normUrl(u.value); if (v) u.value = v; if (!n.value.trim() && v) n.value = L.hostOf(v); });
    const pickDir = window.zks && window.zks.pickDirPath ? h('button', { class: 'btn small', type: 'button', title: 'Wybierz katalog na dysku (także sieciowym) – link otworzy go w Eksploratorze', onclick: async () => {
      const p = await window.zks.pickDirPath('Katalog do linku'); if (!p) return;
      u.value = L.normUrl(p); if (!n.value.trim()) n.value = L.pathName(u.value);
    } }, '📁 Katalog na dysku…') : null;
    const ok = h('button', { class: 'btn primary', onclick: async () => {
      const x = { g: g.value, n: n.value, u: u.value, d: d.value, pub: pub.checked };
      const e = L.validate(x); err.textContent = e; if (e) return;
      ok.disabled = true;
      try { await saveLink(x, me(), old); m.close(); toast(old ? 'Zapisano zmiany linku.' : `Dodano link (${x.pub ? 'publiczny' : 'prywatny'}).`); }
      catch (ex) { ok.disabled = false; err.textContent = 'Nie zapisano: ' + (ex.code === 'permission-denied' ? 'brak uprawnień (reguły Firestore: user_links)' : ex.message || ex); }
    } }, old ? 'Zapisz' : 'Dodaj');
    const m = modal(old ? 'Zmiana linku' : 'Nowy link', h('div', { style: { minWidth: '460px' } },
      h('datalist', { id: listId }, ...L.groupNames(st.list || []).map((x) => h('option', { value: x }))),
      h('label', { class: 'f' }, h('span', {}, 'Grupa'), g),
      h('label', { class: 'f' }, h('span', {}, 'Nazwa *'), n),
      h('label', { class: 'f' }, h('span', {}, 'Adres *'), h('div', { class: 'row', style: { gap: '6px', alignItems: 'center' } }, h('div', { style: { flex: 1 } }, u), pickDir)),
      h('div', { class: 'muted', style: { fontSize: '11px', margin: '-4px 0 6px' } }, 'Strona WWW, e-mail (mailto:) albo katalog na dysku – np. Z:\\Zlecenia\\2026 lub \\\\serwer\\dane\\KT. Katalog otwiera program PC (Eksplorator); w przeglądarce kopiowana jest ścieżka.'),
      h('label', { class: 'f' }, h('span', {}, 'Opis'), d),
      h('div', { class: 'links-vis' },
        h('label', { title: 'Link widzisz tylko Ty' }, priv, ' 🔒 Prywatny – tylko dla mnie'),
        h('label', { title: 'Link widzą wszyscy użytkownicy programu' }, pub, ' 🌐 Publiczny – udostępniony wszystkim')),
      old && old.uid !== myLinkUid() ? h('div', { class: 'muted', style: { fontSize: '12px' } }, `Twórca: ${old.by || '—'} (zmieniasz jako GOD)`) : null,
      err,
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Anuluj'), ok)));
    (src.u ? n : u).focus();
  }
  async function remove(x) {
    if (!(await confirmBox('Usunąć link?', `„${x.n}” (${x.u})${x.pub ? ' – link publiczny zniknie u wszystkich.' : ''}`, 'Usuń'))) return;
    try { await deleteLink(x.id); toast('Usunięto link.'); } catch (e) { toast('Nie usunięto: ' + (e.code === 'permission-denied' ? 'brak uprawnień' : e.message || e), true); }
  }

  // ---------- kafelek / wiersz ----------
  function card(x) {
    const host = L.hostOf(x.u), mine = x.uid === myLinkUid(), can = L.canEdit(x, myLinkUid(), god());
    const stop = (fn) => (e) => { e.stopPropagation(); fn(); };
    const dir = L.isDirPath(x.u);
    const icon = h('span', { class: 'link-icon', style: { background: dir ? '#c98a1b' : L.hueOf(host || x.n) } }, dir ? '📁' : (x.u.startsWith('mailto:') ? '✉' : (host || x.n || '?')[0]).toUpperCase());
    return h('div', { class: 'link-card' + (st.view === 'list' ? ' row' : ''), title: `${x.n}\n${x.u}${x.d ? '\n\n' + x.d : ''}\n\n${dir ? 'Kliknij – otwórz katalog w Eksploratorze' : 'Kliknij – otwórz w przeglądarce'}`, onclick: () => open(x),
      oncontextmenu: (e) => { e.preventDefault(); copy(x); } },
      icon,
      h('div', { class: 'link-main' },
        h('div', { class: 'link-name' }, x.n),
        h('div', { class: 'link-host' }, dir ? x.u : x.u.startsWith('mailto:') ? x.u.slice(7) : host || x.u),
        x.d ? h('div', { class: 'link-desc' }, x.d) : null),
      h('div', { class: 'link-side' },
        h('div', { class: 'link-meta' },
          h('span', { class: 'link-vis ' + (x.pub ? 'pub' : 'priv'), title: x.pub ? 'Publiczny – widzą wszyscy' : 'Prywatny – widzi tylko twórca' }, x.pub ? '🌐' : '🔒'),
          h('span', { class: 'muted' }, mine ? 'Ty' : x.by || '')),
        h('div', { class: 'link-btns' },
          h('button', { class: 'icon-btn' + (st.fav.has(x.id) ? ' on' : ''), title: st.fav.has(x.id) ? 'Usuń z ulubionych (tylko u Ciebie)' : 'Dodaj do ulubionych (tylko u Ciebie)', onclick: stop(() => toggleFav(x)) }, st.fav.has(x.id) ? '★' : '☆'),
          h('button', { class: 'icon-btn', title: dir ? 'Kopiuj ścieżkę' : 'Kopiuj adres', onclick: stop(() => copy(x)) }, '⧉'),
          can ? h('button', { class: 'icon-btn', title: 'Zmień', onclick: stop(() => editDialog(x)) }, '✎') : null,
          can ? h('button', { class: 'icon-btn danger', title: 'Usuń', onclick: stop(() => remove(x)) }, '🗑') : null)));
  }

  // ---------- pasek i lista ----------
  const search = h('input', { type: 'search', class: 'filter-in', placeholder: '🔍 Szukaj… (Enter – otwórz pierwszy)', title: 'Szuka w nazwie, adresie, opisie, grupie i autorze; Enter otwiera pierwszy wynik, Esc czyści', style: { width: '300px' },
    oninput: () => { st.q = search.value; paint(); },
    onkeydown: (e) => { if (e.key === 'Enter') { const f = shown()[0]; if (f) open(f); } if (e.key === 'Escape') { search.value = ''; st.q = ''; paint(); } } });
  const scopeBox = h('div', { class: 'tb-group' });
  const viewBtn = h('button', { class: 'btn small', onclick: () => { st.view = st.view === 'tiles' ? 'list' : 'tiles'; lsSet(LS.view, st.view); paint(); } });
  const count = h('span', { class: 'muted' });
  const body = h('div', { class: 'links-body' });
  el.style.display = 'flex'; el.style.flexDirection = 'column'; el.style.gap = '6px';
  el.append(h('div', { class: 'row panel', style: { flexWrap: 'wrap', alignItems: 'center', gap: '6px' } },
    h('button', { class: 'btn primary', onclick: () => editDialog() }, '＋ Dodaj link'), search, scopeBox, h('span', { class: 'grow' }), count,
    h('button', { class: 'btn small', title: 'Zwiń / rozwiń wszystkie grupy', onclick: () => { const all = groups().map(([g]) => g); st.fold = st.fold.size ? new Set() : new Set(all); lsSet(LS.fold, [...st.fold]); paint(); } }, '⇕ Grupy'),
    viewBtn), body);

  const shown = () => L.filterLinks(st.list || [], { q: st.q, scope: st.scope, uid: myLinkUid(), fav: st.fav });
  const groups = () => L.groupLinks(shown());
  function paint() {
    clear(scopeBox);
    for (const [k, label] of SCOPES) scopeBox.append(h('button', { class: 'btn small' + (st.scope === k ? ' primary' : ''), onclick: () => { st.scope = k; lsSet(LS.scope, k); paint(); } }, label));
    viewBtn.textContent = st.view === 'tiles' ? '☰ Lista' : '▦ Kafelki';
    clear(body);
    if (st.err) { body.append(h('div', { class: 'err', style: { padding: '12px' } }, st.err)); return; }
    if (!st.list) { body.append(h('div', { style: { padding: '12px' } }, 'Wczytywanie linków…')); return; }
    const gs = groups(), n = gs.reduce((s, [, v]) => s + v.length, 0);
    count.textContent = `${n} z ${st.list.length}`;
    if (!st.list.length) {
      body.append(h('div', { class: 'links-empty' }, h('div', { style: { fontSize: '40px' } }, '🔗'), h('p', {}, 'Nie ma jeszcze linków.'),
        h('p', { class: 'muted' }, 'Dodaj stronę przyciskiem „＋ Dodaj link” albo przeciągnij adres z przeglądarki na to okno. Link prywatny widzisz tylko Ty, publiczny – wszyscy.')));
      return;
    }
    if (!n) { body.append(h('div', { class: 'muted', style: { padding: '12px' } }, 'Brak linków spełniających kryteria.')); return; }
    for (const [g, items] of gs) {
      const folded = st.fold.has(g) && !st.q;
      body.append(h('div', { class: 'links-group' },
        h('div', { class: 'links-ghead', onclick: () => { if (st.fold.has(g)) st.fold.delete(g); else st.fold.add(g); lsSet(LS.fold, [...st.fold]); paint(); } },
          h('span', {}, folded ? '▸' : '▾'), h('b', {}, g), h('span', { class: 'muted' }, String(items.length))),
        folded ? null : h('div', { class: st.view === 'tiles' ? 'links-grid' : 'links-list' }, ...items.map(card))));
    }
  }

  // przeciągnięcie adresu (z paska przeglądarki, z e-maila) – nowy link z wypełnionym adresem
  const onDragOver = (e) => { if ([...(e.dataTransfer.types || [])].some((t) => t === 'text/uri-list' || t === 'text/plain')) { e.preventDefault(); el.classList.add('links-drop'); } };
  const onDragLeave = () => el.classList.remove('links-drop');
  const onDrop = (e) => {
    el.classList.remove('links-drop');
    const t = (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain') || '').split(/\r?\n/).find((x) => x && !x.startsWith('#')) || '';
    if (!/^(https?:\/\/|mailto:)/i.test(t.trim())) return;
    e.preventDefault(); editDialog(null, { u: t.trim(), n: '' });
  };
  el.addEventListener('dragover', onDragOver); el.addEventListener('dragleave', onDragLeave); el.addEventListener('drop', onDrop);

  paint();
  (async () => {
    try { unwatch = await watchLinks(god(), (list) => { st.list = list; st.err = ''; paint(); }, (e) => { st.err = 'Błąd bazy linków: ' + (e.code === 'permission-denied' ? 'brak uprawnień – opublikuj reguły Firestore (user_links)' : e.message || e); paint(); }); }
    catch (e) { st.err = 'Linki niedostępne: ' + (e.message || e); paint(); }
  })();
  search.focus();
  return () => { if (unwatch) unwatch(); };
}
