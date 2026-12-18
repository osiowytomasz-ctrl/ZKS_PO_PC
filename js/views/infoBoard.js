// Tablica (zakładka „Tablica” na ekranie głównym i w aplikacji na iPhone'a): u góry dwie zwarte karty, pod spodem lista zadań (Workflow). Karty:
//  - „Tablica ogłoszeń”: informacje od mistrza dla całego wydziału – tekst sformatowany jak w Wordzie (wklejanie z Worda i stron, pogrubienie, kolory, listy…); wpisuje GOD i MASTER (wf_meta/info),
//    u pozostałych użytkowników wyświetla się sformatowany, na żywo,
//  - „Ostatnie zdarzenia”: po 3 najnowsze wpisy z rejestrów operacji, dokumentacji, detali i płytek, jedna linia tekstu „data godzina: wydarzenie: kto” (operacje w kolorach tabeli, detale z procentem
//    wykonania w skali czerwony → żółty → zielony, płytki na szaro). Czytane z jednego dokumentu bazy (wf_meta/feed), odświeżanego co godzinę i po każdym zdarzeniu (boardFeedStore.js).
import { h, clear, toast, confirmBox } from '../ui.js';
import { firebase, harmLevel } from '../fb.js';
import { tablicaAccess } from '../logic/tablicaAccess.js';
import { fine } from '../logic/accessOverlay.js';
import { moduleLevelOf } from '../logic/moduleLevels.js';
import { mergeFeed, eventText, feedStale, FEED_SOURCES, FEED_DAYS, blinkFor } from '../logic/boardFeed.js';
import { sanitizeHtml, plainText, textToHtml } from '../logic/richText.js';
import { watchFeed, refreshFeed } from '../boardFeedStore.js';
import { warnIcon, skipBar } from './marks.js';
import { openEventDialog } from './boardEvent.js';
import { searchAccess } from './searchModule.js';
import { inSeason, seasonKey, rankRows } from '../logic/swietaRank.js';
import { watchSwietaRank, resetSwietaRank } from '../swietaRankStore.js';

const ASC_KEY = 'zks.board.feedAsc';
const feedAsc = () => { try { return localStorage.getItem(ASC_KEY) === '1'; } catch { return false; } };
const CHECK_MS = 5 * 60000;   // jak często Tablica sprawdza, czy zdarzenia są starsze niż godzina (odczyt lokalny – bez bazy)
const fmtAt = (ms) => { if (!ms) return ''; const d = new Date(ms); return d.toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };

export function createInfoBoard(ctx) {
  // uprawnienia Tablicy – osobne od Mistrza (tabela „Poziomy dostępu”, wiersze Tablicy): ogłoszenia, ostatnie zdarzenia i ich odświeżanie
  const tab = () => tablicaAccess(moduleLevelOf(ctx.user, 'tablica'));
  const showInfo = () => tab().info, canEdit = () => tab().infoEdit, canRead = () => tab().feed, canRefresh = () => tab().feedRefresh;
  const who = () => (ctx.user && (ctx.user.name || ctx.user.email)) || '';
  const card = (title, ...kids) => h('div', { style: { background: '#fff', border: '1px solid var(--border)', padding: '4px 8px', minWidth: 0 } },
    h('div', { style: { fontWeight: 700, marginBottom: '2px', display: 'flex', gap: '6px', alignItems: 'baseline' } }, title), ...kids);

  // ---------- tablica ogłoszeń (tekst sformatowany) ----------
  // klasa „swieta-cells” (bez stylu): świąteczny klimat traktuje pole i jego wiersze jak komórki tabeli (śnieg, szron, postacie)
  const infoMeta = h('span', { class: 'muted', style: { fontSize: '11px', fontWeight: 400 } });
  const editor = h('div', { class: 'swieta-cells', contenteditable: 'true', spellcheck: 'true', style: { minHeight: '11em', maxHeight: '320px', overflow: 'auto', border: '1px solid #bbb', padding: '4px 6px', fontSize: '14px', background: '#fff', outline: 'none' } });
  const infoView = h('div', { class: 'rich swieta-cells', style: { fontSize: '14px', minHeight: '11em', maxHeight: '320px', overflow: 'auto' } });
  let infoDirty = false, infoStop = null;
  const setView = (html, text) => { const x = html ? sanitizeHtml(html) : textToHtml(text || ''); infoView.innerHTML = x; if (!infoDirty) editor.innerHTML = x; };
  const saveBtn = h('button', { class: 'btn small primary', disabled: true, onclick: async () => {
    const html = sanitizeHtml(editor.innerHTML);
    try {
      const { sdk, db } = await firebase();
      await sdk.setDoc(sdk.doc(db, 'wf_meta', 'info'), { text: plainText(html), html, by: who(), at: Date.now() });
      infoDirty = false; saveBtn.disabled = true; toast('Zapisano tablicę ogłoszeń');
    } catch (e) { toast('Nie zapisano: ' + (e.code === 'permission-denied' ? 'brak uprawnień (reguły Firestore: wf_meta)' : e.message || e), true); }
  } }, 'Zapisz');
  editor.addEventListener('input', () => { infoDirty = true; saveBtn.disabled = false; });
  editor.addEventListener('paste', (e) => {   // wklejanie z Worda / stron: zostaje formatowanie dozwolone przez sanitizeHtml
    const cd = e.clipboardData; if (!cd) return;
    e.preventDefault();
    const html = cd.getData('text/html'), text = cd.getData('text/plain');
    document.execCommand('insertHTML', false, html ? sanitizeHtml(html) : textToHtml(text));
  });
  // pasek formatowania: przyciski nie zabierają zaznaczenia (mousedown), polecenia execCommand
  const cmd = (name, value = null) => () => { editor.focus(); document.execCommand(name, false, value); infoDirty = true; saveBtn.disabled = false; };
  const tb = (label, title, fn, style = {}) => h('button', { class: 'btn small', title, style: { minWidth: '26px', padding: '1px 5px', ...style }, onmousedown: (e) => e.preventDefault(), onclick: fn }, label);
  const color = (title, name, init) => h('input', { type: 'color', value: init, title, style: { width: '26px', height: '24px', padding: 0, border: '1px solid #aaa' }, onmousedown: (e) => e.stopPropagation(), oninput: (e) => { editor.focus(); document.execCommand(name, false, e.target.value); infoDirty = true; saveBtn.disabled = false; } });
  const sizeSel = h('select', { title: 'Rozmiar tekstu', onchange: () => { if (sizeSel.value) { editor.focus(); document.execCommand('fontSize', false, sizeSel.value); infoDirty = true; saveBtn.disabled = false; } sizeSel.value = ''; } },
    h('option', { value: '' }, 'Rozmiar'), ...[['2', 'mały'], ['3', 'normalny'], ['4', 'średni'], ['5', 'duży'], ['6', 'bardzo duży']].map(([v, l]) => h('option', { value: v }, l)));
  const toolbar = h('div', { class: 'row', style: { gap: '3px', flexWrap: 'wrap', marginBottom: '3px', alignItems: 'center' } },
    tb('B', 'Pogrubienie', cmd('bold'), { fontWeight: 700 }), tb('I', 'Kursywa', cmd('italic'), { fontStyle: 'italic' }), tb('U', 'Podkreślenie', cmd('underline'), { textDecoration: 'underline' }), tb('S', 'Przekreślenie', cmd('strikeThrough'), { textDecoration: 'line-through' }),
    color('Kolor tekstu', 'foreColor', '#c00000'), color('Kolor tła (zakreślacz)', 'hiliteColor', '#ffff00'), sizeSel,
    tb('• lista', 'Lista punktowana', cmd('insertUnorderedList')), tb('1. lista', 'Lista numerowana', cmd('insertOrderedList')),
    tb('⇤', 'Do lewej', cmd('justifyLeft')), tb('↔', 'Wyśrodkuj', cmd('justifyCenter')), tb('✕ format', 'Usuń formatowanie zaznaczenia', cmd('removeFormat')));
  async function watchInfo() {
    try {
      const { sdk, db } = await firebase();
      infoStop = sdk.onSnapshot(sdk.doc(db, 'wf_meta', 'info'), (snap) => {
        const d = snap.exists() ? snap.data() : {};
        setView(d.html || '', d.text || '');
        infoMeta.textContent = d.at ? `${d.by || ''} · ${fmtAt(d.at)}` : '';
      }, () => { infoMeta.textContent = 'brak dostępu'; });
    } catch { /* bez bazy – pole zostaje puste */ }
  }
  const infoCard = card(h('span', {}, 'Tablica ogłoszeń'), infoMeta);
  infoCard.style.background = '#fffbe6';

  // ---------- ostatnie zdarzenia (jedna lista – linie tekstu, jeden dokument w bazie) ----------
  const feedBody = h('div', { class: 'swieta-cells', style: { height: '320px', overflowY: 'scroll', overflowX: 'auto', overscrollBehavior: 'contain', fontSize: '12.5px', lineHeight: '1.3' } });   // stała wysokość + przewijanie; długie zdarzenia w całości – przewijanie w poziomie
  let feedState = { updated: 0, src: {} }, feedStop = null, refreshing = false;
  const paintFeed = () => {
    clear(feedBody);
    if (!canRead()) { feedBody.append(h('div', { class: 'muted' }, 'Ostatnie zdarzenia są ukryte dla Twojego poziomu.')); return; }
    const list = mergeFeed(feedState.src, 1000, FEED_DAYS, Date.now(), feedAsc());   // tylko ostatnie 7 dni – data zdarzenia z bazy vs. dzisiejsza data
    if (!list.length) { feedBody.append(h('div', { class: 'muted' }, refreshing ? 'Wczytywanie…' : `Brak zdarzeń z ostatnich ${FEED_DAYS} dni.`)); return; }
    for (const e of list) {
      // kliknięcie – okno ze szczegółami zdarzenia (boardEvent.js); fioletowy pasek (pominięta operacja) na całą wysokość wiersza, znak ostrzegawczy – brak operacji startowej
      // operacja bez zarejestrowanej dokumentacji – miga (klasa nodoc-blink w app.css), tylko dla CLERIK, MASTER i GOD
      feedBody.append(h('div', { class: e.noDoc && blinkFor(tab().level) ? 'nodoc-blink' : '', style: { padding: '1px 4px', borderBottom: '1px solid #eee', whiteSpace: 'pre', width: 'max-content', minWidth: '100%', boxSizing: 'border-box', background: e.bg || '', color: e.fg || '', display: 'flex', alignItems: 'center', cursor: 'pointer' },
        title: eventText(e) + (e.pct != null ? ` · wykonano ${e.pct}%` : '') + '\nKliknij – szczegóły', onclick: () => openEventDialog(e, { guide: searchAccess(ctx.user).ktk }) },
        e.skip && e.skip.length ? skipBar('Pominięto operację: ' + e.skip.join(', ')) : null,
        h('span', { style: { opacity: 0.7 } }, e.at + ': '),
        e.noStart ? warnIcon(13, 'Brak operacji startowej (10) w tym przewodniku') : null,
        e.what, e.pct != null ? h('span', { style: { background: e.pctBg, color: '#000', padding: '0 4px', margin: '0 3px', fontWeight: 700 } }, e.pct + '%') : null, e.who ? h('span', { style: { opacity: 0.7 } }, ': ' + e.who) : null));
    }
  };
  async function refresh(force = false) {
    if (!canRead() || !canRefresh() || refreshing || (!force && !feedStale(feedState.updated))) return;
    refreshing = true; paintFeed();
    try { await refreshFeed(FEED_SOURCES, who()); } catch (e) { if (force) toast('Nie odświeżono zdarzeń: ' + (e.code === 'permission-denied' ? 'brak uprawnień' : e.message || e), true); }
    refreshing = false; paintFeed();
  }
  const orderBtn = h('button', { class: 'btn small', title: 'Kolejność: najnowsze na górze / najstarsze na górze', style: { marginLeft: 'auto' }, onclick: () => { try { localStorage.setItem(ASC_KEY, feedAsc() ? '0' : '1'); } catch { /* bez pamięci */ } orderBtn.textContent = feedAsc() ? '↑ od najstarszych' : '↓ od najnowszych'; paintFeed(); } }, feedAsc() ? '↑ od najstarszych' : '↓ od najnowszych');
  const refreshBtn = h('button', { class: 'btn small', title: 'Odśwież zdarzenia z tabel', style: { marginLeft: '4px' }, onclick: () => refresh(true) }, '↻');
  const feedCard = card(h('span', {}, `Zdarzenia z ostatnich ${FEED_DAYS} dni`));
  feedCard.firstChild.append(orderBtn, refreshBtn); feedCard.append(feedBody);
  // ---------- ranking polowania na Mikołaje i renifery (sezon świąteczny 1.12–6.01; swieta_rank) ----------
  const rankBody = h('div', { style: { maxHeight: '320px', overflow: 'auto', fontSize: '12.5px' } }, h('div', { class: 'muted' }, 'Wczytywanie…'));
  // reset statystyk – tylko GOD; dwa ostrzeżenia z zatwierdzeniem (czynność i jej skutki)
  const rankReset = h('button', { class: 'btn', style: { marginLeft: 'auto', fontSize: '11px', padding: '1px 8px', display: harmLevel() === 'god' ? '' : 'none' }, title: 'Usuwa cały ranking polowania (tylko GOD)', onclick: async () => {
    if (!await confirmBox('Reset statystyk polowania (1/2)', 'Zamierzasz usunąć CAŁY ranking polowania na Mikołaje i renifery.\n\nSkutki:\n• znikną punkty i liczby trafień WSZYSTKICH użytkowników,\n• także z poprzednich sezonów,\n• na PC i na telefonach ranking zacznie się od zera.\n\nCzy na pewno chcesz kontynuować?', 'Tak, dalej')) return;
    if (!await confirmBox('Reset statystyk polowania (2/2) – ostatnie ostrzeżenie', 'Tej operacji NIE DA SIĘ COFNĄĆ – usuniętych wyników nie można odzyskać.\n\nPotwierdź ostatecznie: usunąć cały ranking polowania?', 'Usuń ranking')) return;
    rankReset.disabled = true;
    try { const n = await resetSwietaRank(); toast(`Ranking polowania wyzerowany (usunięto wyniki: ${n}).`); }
    catch (e) { toast('Nie wyzerowano rankingu: ' + (e.code === 'permission-denied' ? 'brak uprawnień (tylko GOD, reguły Firestore)' : e.message || e), true); }
    rankReset.disabled = false;
  } }, '⟲ Reset statystyk');
  const rankCard = card(h('span', { title: 'Kliknij postać na ekranie – punkty w podpowiedziach kolumn' }, '🎯 Polowanie na Mikołaje i renifery'), rankBody);
  rankCard.firstChild.append(rankReset);
  let rankStop = null;
  // ikony 1:1 jak postacie na ekranie (obrazki z biblioteki świątecznej): w locie – przechylony jak przy odlocie, w biegu – pochylony,
  // schowany – widać tylko górę postaci wystającą zza krawędzi przycisku
  const sprite = (v) => {
    const ic = window.Swieta && window.Swieta.icon ? window.Swieta.icon(v.k) : null;
    if (!ic) return h('span', {}, v.k === 'santa' ? '🎅' : v.k === 'renifer' ? '🦌' : v.k === 'choinka' ? '🎄' : v.k === 'elf' ? '🧝' : v.k === 'balwan' ? '⛄' : v.k === 'rakieta' ? '🚀' : v.k === 'minigun' ? '🔫' : v.k === 'shotgun' ? '💥' : v.k === 'szef' ? '🧔' : '🍪');
    const img = h('img', { src: ic.src, srcset: `${ic.src} 1x, ${ic.src2} 2x`, alt: '', style: { verticalAlign: 'middle', height: '22px', width: 'auto', transform: v.fly ? 'rotate(-26deg)' : v.run ? 'rotate(14deg)' : null } });
    if (!v.hide) return img;
    img.style.verticalAlign = 'top';
    return h('span', { style: { display: 'inline-block', height: '12px', overflow: 'hidden', borderBottom: '3px solid #9aa4b2', verticalAlign: 'middle', lineHeight: 0 } }, img);
  };
  // kolumny rankingu: pole w bazie, ikona, opis
  const RANK_COLS = [
    ['santa', { k: 'santa' }, 'Mikołaje – 10 pkt'], ['renifer', { k: 'renifer' }, 'Renifery – 5 pkt'], ['lot', { k: 'renifer', fly: true }, 'Renifery i zaprzęgi w locie – 15 pkt'],
    ['choinka', { k: 'choinka' }, 'Choinki – 1 pkt'], ['elf', { k: 'elf' }, 'Elfy – 2 pkt'], ['elfUkryty', { k: 'elf', hide: true }, 'Elfy schowane za przyciskiem – 10 pkt'], ['elfBieg', { k: 'elf', run: true }, 'Elfy trafione w biegu – 20 pkt'],
    ['ciastek', { k: 'piernik' }, 'Ciastki – 2 pkt'], ['ciastekUkryty', { k: 'piernik', hide: true }, 'Ciastki schowane – 8 pkt'], ['balwan', { k: 'balwan' }, 'Bałwany – 2 pkt'], ['balwanUkryty', { k: 'balwan', hide: true }, 'Bałwany schowane – 8 pkt'],
    ['rakieta', { k: 'rakieta' }, 'Rakiety przeciwlotnicze – −5 pkt za każdą'], ['minigun', { k: 'minigun' }, 'Serie z minigunu (1 s) – −10 pkt za każdą'], ['shotgun', { k: 'shotgun' }, 'Strzały z shotguna (Alt) – −3 pkt za każdy'], ['szef', { k: 'szef' }, 'Szef zestrzelony, zanim schował się za krawędź – 150 pkt'],
  ];
  const cnt = (v, n) => (n ? h('span', { style: { whiteSpace: 'nowrap' } }, sprite(v), `×${n}`) : '–');
  // błąd nasłuchu (brak sieci, limit bazy, reguły) nie kasuje tabeli: zostaje ostatni ranking, pod nim krótka informacja, a nasłuch wznawia się sam po 30 s
  // (wcześniej tabela z pamięci pokazywała się na chwilę i znikała, zastąpiona komunikatem błędu)
  const rankNote = h('div', { class: 'err', style: { fontSize: '11px', display: 'none' } });
  rankCard.append(rankNote);
  // odmowa odczytu przy regule „każdy zalogowany” = chwila odnawiania logowania (nowy token zrywa nasłuch) – szybkie ponowienia 2 / 5 / 10 / 20 s, dalej co 30 s
  let rankShown = false, rankRetry = null, rankAlive = true, rankFails = 0;
  const rankErrText = (e, sec) => 'Ranking niedostępny' + (rankShown ? ' – pokazany ostatni wczytany' : '') + ': ' +
    (e && e.code === 'permission-denied' ? 'baza odmówiła odczytu (zwykle chwilowo – odnowienie logowania).' : e && e.code === 'resource-exhausted' ? 'wyczerpany dzienny limit odczytów bazy.' : (e && (e.code || e.message)) || String(e)) + ` Ponowna próba za ${sec} s.`;
  async function watchRank() {
    clearTimeout(rankRetry); rankRetry = null;
    if (rankStop) { try { rankStop(); } catch { /* już zatrzymany */ } rankStop = null; }
    if (!rankAlive) return;
    const fail = (e) => {
      console.warn('Ranking świąteczny – błąd nasłuchu:', e);
      const sec = [2, 5, 10, 20][rankFails++] || 30;
      rankNote.textContent = rankErrText(e, sec); rankNote.style.display = '';
      if (rankAlive && !rankRetry) rankRetry = setTimeout(watchRank, sec * 1000);
    };
    try {
      rankStop = await watchSwietaRank((docs) => { rankFails = 0; rankNote.style.display = 'none'; paintRank(docs); }, (e) => { if (!rankShown) clear(rankBody); fail(e); });
    } catch (e) { fail(e); }
  }
  function paintRank(docs) {
    const rows = rankRows(docs, seasonKey()), me = who();
    rankShown = true;
    clear(rankBody);
    if (!rows.length) { rankBody.append(h('div', { class: 'muted' }, 'Nikt jeszcze niczego nie upolował. Kliknij postać na ekranie: Mikołaj 10, renifer 5 (w locie 15), choinka 1, elf 2 (schowany 10, w biegu 20), ciastek 2 (schowany 8), bałwan 2 (schowany 8); rakieta przeciwlotnicza (spacja albo radar, gdy coś leci) −5, minigun (Ctrl) −10 za serię, shotgun (Alt) −3. Strzela się w trybie walki – przycisk pod ❄.')); return; }
    rankBody.append(h('table', { class: 't swieta-off', style: { width: '100%', whiteSpace: 'nowrap' } },
      h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, 'Użytkownik'), h('th', { title: RANK_COLS.map((c) => c[2]).join('\n') }, 'Punkty'), ...RANK_COLS.map(([, v, ti]) => h('th', { title: ti }, sprite(v))))),
      h('tbody', {}, ...rows.map((r) => h('tr', { style: r.name === me ? { background: '#e8f5e9' } : null },
        h('td', {}, r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : String(r.rank)),
        h('td', { class: 'left', style: { fontWeight: 600 } }, r.name), h('td', { style: { fontWeight: 700 } }, String(r.pts)),
        ...RANK_COLS.map(([k, v, ti]) => h('td', { title: ti }, cnt(v, r[k]))))))));
  }
  rankCard.style.gridColumn = '1 / -1';   // cała szerokość – dużo kolumn
  if (!inSeason()) rankCard.style.display = 'none';
  const grid = h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '6px', marginBottom: '6px' } }, infoCard, feedCard, rankCard);
  // gdy ogłoszenia i zdarzenia są ukryte – wyjaśnienie zamiast pustego pola (np. profil pozwala na zdarzenia, a poziom w Tablicy jest za niski)
  const hiddenNote = h('div', { class: 'muted', style: { padding: '8px', display: 'none' } });
  const node = h('div', {}, grid, hiddenNote);
  const applyVisible = () => {
    const none = !showInfo() && !canRead();
    hiddenNote.style.display = none ? '' : 'none';
    if (none) hiddenNote.textContent = `Ogłoszenia i ostatnie zdarzenia są ukryte dla Twojego poziomu w Tablicy (${tab().label}). Zdarzenia z ostatnich 7 dni widać od poziomu CLERIK – poziom ustawia administrator (Ustawienia → Uprawnienia użytkowników, kolumna „Tablica”).`; infoCard.style.display = showInfo() ? '' : 'none'; feedCard.style.display = canRead() ? '' : 'none'; refreshBtn.style.display = canRefresh() ? '' : 'none'; grid.style.display = showInfo() || canRead() || inSeason() ? 'grid' : 'none'; };

  let timer = null, started = false;
  async function start() {
    if (started) return; started = true;
    // GOD i MASTER wpisują ogłoszenia (pasek formatowania + edytor), reszta widzi sformatowany tekst
    infoCard.append(canEdit() ? h('div', {}, fine('tablica.infoFormat', tab().level, true, 'edit') ? toolbar : null, editor, h('div', { class: 'row', style: { marginTop: '2px' } }, saveBtn)) : infoView);
    applyVisible();
    if (showInfo()) watchInfo();
    paintFeed();
    if (inSeason()) watchRank();
    if (canRead()) {
      try { feedStop = await watchFeed((s) => { feedState = s; paintFeed(); refresh(false); }); } catch { /* bez bazy */ }   // pierwszy odczyt odświeża dokument, gdy jest starszy niż godzina
      timer = setInterval(() => { if (node.isConnected && node.offsetParent !== null) { paintFeed(); if (canRefresh()) refresh(false); } }, CHECK_MS);   // przerysowanie przesuwa okno 7 dni (północ) bez odczytu bazy
    }
  }
  return { node, start, refresh: () => { start(); applyVisible(); refresh(false); }, stop: () => { clearInterval(timer); if (infoStop) infoStop(); if (feedStop) feedStop(); rankAlive = false; clearTimeout(rankRetry); if (rankStop) rankStop(); } };
}
