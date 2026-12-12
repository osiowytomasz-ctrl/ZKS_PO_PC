// Licznik operacji na bazie Firestore w programie (Zużycie Firebase bez Cloud Monitoring – plan Spark): odczyty (r), zapisy (w), usunięcia (x)
// według kolekcji. Odczyty z pamięci lokalnej (fromCache) się nie liczą – jak w rozliczeniu Google. Czyste funkcje – testy: test/fbCount.test.js.
// Zapis: fb_usage/{doba czasu polskiego} = { u: { "<uid>": { "<pc|and>_<sesja>": { uid, n, p, s, at, r: {kolekcja: n}, w: {…}, x: {…} } } } } – sumy od początku sesji w tej dobie.

/** Doba licznika (od północy czasu polskiego) jako „rrrr-mm-dd”. Darmowy limit Google liczy się od północy czasu pacyficznego – godzina w Polsce: resetHourPl. */
export function ptDay(ts = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** „rrrr-mm-dd” przesunięte o [n] dni. */
export function addDays(iso, n) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

/** Godzina (czas polski) początku doby [day] czasu pacyficznego, np. „09:00” – reset darmowego limitu Google. */
export function resetHourPl(day) {
  for (const h of [7, 8]) {
    const t = new Date(`${day}T0${h}:00:00Z`);
    const pt = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t);
    if (pt === '00:00') return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t);
  }
  return '09:00';
}

/** Liczba odczytów rozliczanych za migawkę: z pamięci lokalnej 0, zapytanie – zmienione dokumenty (pierwsza migawka – wszystkie), dokument – 1. */
export function snapReads(snap) {
  if (!snap) return 0;
  if (snap.metadata && snap.metadata.fromCache) return 0;
  if (typeof snap.docChanges === 'function') return snap.docChanges().length;
  return 1;
}

/** Kolekcja (pierwszy człon ścieżki) referencji / zapytania / migawki. */
export function tagOf(x) {
  const path = x && (x.path || (x.ref && x.ref.path) || (x.query && x.query.path));
  if (!path && x && x._query && x._query.path && Array.isArray(x._query.path.segments)) return x._query.path.segments[0] || '?';   // zapytanie query(…, where(…))
  return String(path || '?').split('/')[0] || '?';
}

/** Licznik: add(rodzaj, kolekcja, n), totals() – kopia sum, dirty – są zmiany od ostatniego zapisu, reset(). */
export function createCounter() {
  let c = { r: {}, w: {}, x: {} }, dirty = false;
  return {
    add(kind, tag, n = 1) { if (!n || !c[kind]) return; c[kind][tag] = (c[kind][tag] || 0) + n; dirty = true; },
    totals: () => ({ r: { ...c.r }, w: { ...c.w }, x: { ...c.x } }),
    get dirty() { return dirty; },
    clean() { dirty = false; },
    reset() { c = { r: {}, w: {}, x: {} }; dirty = false; },
  };
}

/** Owinięcie modułu Firestore: każda funkcja odczytu / zapisu dolicza się do [counter]; reszta bez zmian. */
export function countedSdk(s, counter) {
  const R = (tag, n) => counter.add('r', tag, n), W = (tag) => counter.add('w', tag, 1), X = (tag) => counter.add('x', tag, 1);
  const wrapBatch = (b) => {
    const o = {
      set: (ref, ...a) => { W(tagOf(ref)); b.set(ref, ...a); return o; },
      update: (ref, ...a) => { W(tagOf(ref)); b.update(ref, ...a); return o; },
      delete: (ref) => { X(tagOf(ref)); b.delete(ref); return o; },
      commit: () => b.commit(),
    };
    return o;
  };
  const wrapTx = (tx) => {
    const o = {
      get: async (ref) => { const r = await tx.get(ref); R(tagOf(ref), 1); return r; },
      set: (ref, ...a) => { W(tagOf(ref)); tx.set(ref, ...a); return o; },
      update: (ref, ...a) => { W(tagOf(ref)); tx.update(ref, ...a); return o; },
      delete: (ref) => { X(tagOf(ref)); tx.delete(ref); return o; },
    };
    return o;
  };
  return {
    ...s,
    getDoc: async (ref) => { const r = await s.getDoc(ref); R(tagOf(ref), snapReads(r)); return r; },
    getDocFromServer: async (ref) => { const r = await s.getDocFromServer(ref); R(tagOf(ref), 1); return r; },
    getDocs: async (q) => { const r = await s.getDocs(q); R(tagOf(q), snapReads(r)); return r; },
    onSnapshot: (ref, ...a) => {
      const tag = tagOf(ref), i = a.findIndex((x) => typeof x === 'function' || (x && typeof x.next === 'function'));
      if (i >= 0) {
        const f = a[i];
        a[i] = typeof f === 'function' ? (snap) => { R(tag, snapReads(snap)); return f(snap); } : { ...f, next: (snap) => { R(tag, snapReads(snap)); return f.next(snap); } };
      }
      return s.onSnapshot(ref, ...a);
    },
    setDoc: (ref, ...a) => { W(tagOf(ref)); return s.setDoc(ref, ...a); },
    updateDoc: (ref, ...a) => { W(tagOf(ref)); return s.updateDoc(ref, ...a); },
    deleteDoc: (ref) => { X(tagOf(ref)); return s.deleteDoc(ref); },
    writeBatch: (db) => wrapBatch(s.writeBatch(db)),
    runTransaction: (db, fn, ...a) => s.runTransaction(db, (tx) => fn(wrapTx(tx)), ...a),
  };
}

/** Wpisy sesji z dokumentu fb_usage: u.<uid>.<pc|and>_<sesja> = {uid, n, p, …} (oraz stary układ u.<uid>_<p>_<sesja> = {…}). */
export function usageEntries(data) {
  const out = [];
  for (const v of Object.values((data && data.u) || {})) {
    if (!v || typeof v !== 'object') continue;
    if ('uid' in v || 'p' in v || 'r' in v) out.push(v);
    else for (const e of Object.values(v)) if (e && typeof e === 'object') out.push(e);
  }
  return out;
}

const sum = (m) => Object.values(m || {}).reduce((a, v) => a + (Number(v) || 0), 0);

/**
 * Doba z dokumentu fb_usage: { day, r, w, x, users: [{ uid, n, p, r, w, x }] (sesje zsumowane na osobę i urządzenie, od największej liczby odczytów),
 * tags: { r: {kolekcja: n}, w, x } }.
 */
export function aggregateDay(day, data) {
  const users = new Map(), tags = { r: {}, w: {}, x: {} }, tot = { r: 0, w: 0, x: 0 };
  for (const e of usageEntries(data)) {
    const k = `${e.uid || '?'}|${e.p || '?'}`;
    const u = users.get(k) || { uid: e.uid || '?', n: e.n || '', p: e.p || '?', r: 0, w: 0, x: 0 };
    if (!u.n && e.n) u.n = e.n;
    for (const kind of ['r', 'w', 'x']) {
      const v = sum(e[kind]); u[kind] += v; tot[kind] += v;
      for (const [t, n] of Object.entries(e[kind] || {})) tags[kind][t] = (tags[kind][t] || 0) + (Number(n) || 0);
    }
    users.set(k, u);
  }
  return { day, ...tot, users: [...users.values()].sort((a, b) => b.r + b.w - (a.r + a.w)), tags };
}

/** Okres z wielu dób: osoby i kolekcje zsumowane. */
export function aggregatePeriod(dayAggs) {
  const users = new Map(), tags = { r: {}, w: {}, x: {} };
  for (const d of dayAggs) {
    for (const u of d.users) { const k = `${u.uid}|${u.p}`; const c = users.get(k) || { ...u, r: 0, w: 0, x: 0 }; c.r += u.r; c.w += u.w; c.x += u.x; users.set(k, c); }
    for (const kind of ['r', 'w', 'x']) for (const [t, n] of Object.entries(d.tags[kind])) tags[kind][t] = (tags[kind][t] || 0) + n;
  }
  return { users: [...users.values()].sort((a, b) => b.r + b.w - (a.r + a.w)), tags };
}

/** Kolekcje od największej liczby operacji: [{ tag, r, w, x }]. */
export function tagRows(tags) {
  const all = new Set([...Object.keys(tags.r), ...Object.keys(tags.w), ...Object.keys(tags.x)]);
  return [...all].map((t) => ({ tag: t, r: tags.r[t] || 0, w: tags.w[t] || 0, x: tags.x[t] || 0 })).sort((a, b) => b.r + b.w + b.x - (a.r + a.w + a.x));
}
