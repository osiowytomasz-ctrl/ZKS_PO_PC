// Skrzynka uwag (tylko PC): pomysły, błędy i uwagi użytkowników do programu. Czyste funkcje – testy: test/uwagi.test.js.
// Dane w Firestore:
//   uwagi/{uid}       = { name, e: { id: zgłoszenie } }   – zgłoszenia jednego autora (zapisuje autor; czyta autor i GOD w Tablicy),
//   uwagi_stan/{uid}  = { s: { id: { status, reply, by, at, ask: { at, by } } } } – decyzje administratora (ask – pytanie do autora „czy zmiana działa?”) (status, odpowiedź): zapisuje i czyta GOD w Tablicy, autor czyta swoje.
//   Odpowiedź autora na pytanie: uwagi/{uid}.e[id].fb = { ok, note, at } (autor zapisuje swój dokument; reguły bez zmian).
// Zgłoszenie i decyzja są w osobnych dokumentach, żeby autor nie mógł sam zmienić statusu ani odpowiedzi.

export const TYPES = {
  pomysl: { label: 'Pomysł', icon: '💡', hint: 'Co by się przydało albo co można ulepszyć?' },
  blad: { label: 'Błąd', icon: '🐞', hint: 'Co nie działa? Napisz, co kliknąłeś i co się stało.' },
  uwaga: { label: 'Uwaga', icon: '📝', hint: 'Inna uwaga, pytanie albo sugestia.' },
};
export const STATUSES = {
  nowe: { label: 'Nowe', color: '#e3f2fd' },
  wtoku: { label: 'W toku', color: '#fff4b0' },
  zrobione: { label: 'Zrobione', color: '#d4efb9' },
  odrzucone: { label: 'Odrzucone', color: '#f0d9d9' },
};
/** Moduły do wyboru w formularzu („Którego miejsca dotyczy”). */
export const AREAS = ['Skaner', 'Grafik', 'Plan', 'Harmonogram', 'Mistrz', 'Kompetencje', 'Narzędziownia', 'Zakupy', 'Tablica', 'Braki', 'Help', 'Symulator', 'Ustawienia', 'Cały program / inne'];
/** Podmoduły, tabele i funkcje do wyboru po wskazaniu miejsca (drugie pole listy; opcjonalne). */
export const SUBS = {
  Skaner: ['Skanowanie kodów', 'Wybór lokalizacji zapisu', 'Lista zeskanowanych'],
  Grafik: ['Tabela grafiku', 'Podsumowanie pracownika (urlopy)', 'Absencje i kody', 'Godziny przepracowane', 'Wybór miesięcy / tygodni', 'Wydruk', 'Import / ustawienia grafiku'],
  Plan: ['Tabela planu', 'Zmiany i zapis', 'Filtry i sortowanie', 'Kalendarz / daty'],
  Harmonogram: ['Tabela operacji', 'Edytor drzewa operacji', 'Filtry i sortowanie (lp)', 'Podsumowanie komisu', 'Zapis zmian', 'Import', 'Wykres / widok czasu'],
  Mistrz: ['Lista detali', 'Rejestr detali', 'Dane pracowników', 'Ustawienia, importy i eksporty', 'Wydruk A4', 'Zatwierdzanie wypuszczenia'],
  Kompetencje: ['Tabela kompetencji', 'Edycja kompetencji'],
  Narzędziownia: ['ToolBuilder', 'Assem.Tool', 'ToolTrack', 'Kontury', 'Części', 'Produkty', 'Pomiarowe', 'Zniszczone', 'Zużycie – ZP (płytki)', 'Zużycie – ZwG (wiertła, gwintowniki)', 'Zakupy'],
  Zakupy: ['Bieżące zakupy', 'Archiwum', 'Kody produktów'],
  Tablica: ['Ogłoszenia', 'Informacje od mistrza', 'Rejestry (płytki, detale, operacje)', 'Skrzynka donosów', 'Poziomy dostępu'],
  Braki: ['Lista braków', 'Dodawanie braku'],
  Help: ['Posuw dla Rply i Ra', 'Cięciwy na podziale', 'Współrzędne otworów', 'F° na Fmm', 'Pomiary (karta pomiaru)'],
  Symulator: ['Edytor kodu', 'Wizualizacja 2D', 'Widok 3D', 'Teach-In', 'Rysowanie ścieżki', 'Siatka użytkownika', 'Zdjęcie / tło (PDF)', 'Pliki MPF/SPF i podprogramy', 'Szata Sinumerik 840D', 'SymulatorNUM'],
  Ustawienia: ['Połączenie i klucz', 'Użytkownicy', 'Dostęp i poziomy', 'Migracja danych', 'Aktualizacja'],
};
export const LIMITS = { title: 80, text: 2000, reply: 1000, perAuthor: 300 };

const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);

/** Zgłoszenie do zapisu albo { error }: typ, tytuł (min. 3 znaki) i opis (min. 10 znaków) są wymagane. */
export function makeEntry({ type, area = '', sub = '', title, text, by, uid, version = '', now = Date.now() }) {
  if (!TYPES[type]) return { error: 'Wybierz rodzaj zgłoszenia: pomysł, błąd albo uwaga.' };
  const t = clip(title, LIMITS.title), d = clip(text, LIMITS.text);
  if (t.length < 3) return { error: 'Wpisz krótki tytuł (co najmniej 3 znaki).' };
  if (d.length < 10) return { error: 'Opisz sprawę dokładniej (co najmniej 10 znaków).' };
  return { entry: { id: `${now.toString(36)}_${String(uid || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 6)}`, type, area: AREAS.includes(area) ? area : '', sub: AREAS.includes(area) && (SUBS[area] || []).includes(sub) ? sub : '', title: t, text: d, by: String(by || ''), uid: String(uid || ''), ver: String(version || ''), at: now } };
}

/** Decyzja administratora o zgłoszeniu albo { error }. */
export function makeDecision({ status, reply = '', by, now = Date.now() }) {
  if (!STATUSES[status]) return { error: 'Nieznany status.' };
  return { decision: { status, reply: clip(reply, LIMITS.reply), by: String(by || ''), at: now } };
}

/** Zgłoszenia z dokumentów autorów [entryDocs] ({ uid, data }) połączone z decyzjami [stateDocs] ({ uid, data }). Najnowsze pierwsze. */
export function mergeAll(entryDocs, stateDocs) {
  const st = {};
  for (const d of stateDocs || []) st[d.uid] = (d.data && d.data.s) || {};
  const out = [];
  for (const d of entryDocs || []) {
    const e = (d.data && d.data.e) || {};
    for (const [id, x] of Object.entries(e)) {
      if (!x || typeof x !== 'object') continue;
      const dec = (st[d.uid] || {})[id] || null;
      out.push({ ...x, id: x.id || id, uid: x.uid || d.uid, status: dec && dec.status && STATUSES[dec.status] ? dec.status : 'nowe', reply: dec ? dec.reply || '' : '', decidedBy: dec ? dec.by || '' : '', decidedAt: dec ? dec.at || 0 : 0,
        ask: dec && dec.ask && dec.ask.at ? { at: Number(dec.ask.at) || 0, by: String(dec.ask.by || '') } : null });
    }
  }
  out.sort((a, b) => (b.at || 0) - (a.at || 0));
  return out;
}

/** Filtr listy: [f] = { type, status, q } (puste = wszystko); q – fragment tytułu, opisu, autora, obszaru albo odpowiedzi. */
export function filterEntries(list, f = {}) {
  const q = String(f.q || '').trim().toLowerCase();
  return (list || []).filter((x) => (!f.type || x.type === f.type) && (!f.status || x.status === f.status)
    && (!f.ask || askState(x) === f.ask)
    && (!q || [x.title, x.text, x.by, x.area, x.sub, x.reply, x.fb && x.fb.note].some((s) => String(s || '').toLowerCase().includes(q))));
}

/** Liczniki: { total, nowe, wtoku, zrobione, odrzucone, pomysl, blad, uwaga }. */
export function counts(list) {
  const c = { total: 0, nowe: 0, wtoku: 0, zrobione: 0, odrzucone: 0, pomysl: 0, blad: 0, uwaga: 0 };
  for (const x of list || []) { c.total++; if (c[x.status] !== undefined) c[x.status]++; if (c[x.type] !== undefined) c[x.type]++; }
  return c;
}

/** Tekst listy (do schowka): zgłoszenia jedno pod drugim, z autorem, datą i statusem. */
export function toText(list) {
  return (list || []).map((x, i) => {
    const t = TYPES[x.type] || { icon: '', label: x.type }, s = STATUSES[x.status] || STATUSES.nowe;
    return `${i + 1}. ${t.icon} [${t.label}] ${x.title}${x.area ? ` (${x.area}${x.sub ? ' › ' + x.sub : ''})` : ''}\n   ${String(x.text).replace(/\n+/g, ' ')}\n   — ${x.by || '?'}, ${new Date(x.at).toLocaleDateString('pl-PL')}${x.ver ? `, wersja ${x.ver}` : ''} · ${s.label}${x.reply ? `\n   Odpowiedź: ${x.reply}` : ''}`;
  }).join('\n\n');
}

// ---------- pytanie do autora: „czy zmiana działa?” ----------
export const FB_NOTE = 500;
/** Pytanie administratora do autora (zapis w decyzji: s[id].ask). */
export function makeAsk({ by, now = Date.now() }) { return { at: now, by: String(by || '') }; }
/** Odpowiedź autora (zapis w zgłoszeniu: e[id].fb) albo { error }: przy „nie działa” wymagany krótki opis. */
export function makeFeedback({ ok, note = '', now = Date.now() }) {
  const n = clip(note, FB_NOTE);
  if (!ok && n.length < 3) return { error: 'Napisz krótko, co nadal nie działa.' };
  return { fb: { ok: !!ok, note: n, at: now } };
}
/** Stan pytania: 'none' (nie pytano), 'pending' (czeka na odpowiedź autora), 'ok' / 'nok' (odpowiedź na ostatnie pytanie). */
export function askState(x) {
  if (!x || !x.ask || !x.ask.at) return 'none';
  if (!x.fb || !x.fb.at || x.fb.at < x.ask.at) return 'pending';
  return x.fb.ok ? 'ok' : 'nok';
}
/** Zgłoszenia, na które autor ma odpowiedzieć. */
export const pendingAsks = (list) => (list || []).filter((x) => askState(x) === 'pending');
