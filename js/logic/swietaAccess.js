// Dostęp do świątecznego wygaszacza ekranu i do wojny (tryb walki – polowanie) – vendor/swieta.js, Swieta.allow({ saver, war }).
// Zasada: pracownicy z listy (Grafik → gr_meta/main.people, bez separatorów i osób wyłączonych; kopię nazwisk trzyma app_config/access.l – zapisuje program GOD)
// mają dostęp; pozostali – według wyboru GOD w profilu osobistym (app_config/access.p[e-mail].sw = { saver, war }: true / false). Wybór w profilu wygrywa też z listą.
// Brak listy w bazie (jeszcze nie zapisana) – dostęp jak dotąd (wszyscy). Czyste funkcje – testy: test/swieta-access.test.js.

/** Nazwisko do porównań: małe litery, pojedyncze spacje. */
export const normName = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Lista nazwisk pracowników z osób Grafiku (bez separatorów, wyłączonych i pustych), posortowana, bez powtórzeń. */
export function staffNames(people) {
  return [...new Set((people || []).filter((g) => g && !g.sep && !g.off).map((g) => normName(g.name)).filter(Boolean))].sort();
}

/** Czy osoba jest na liście pracowników; [list] null / pusta – lista nieznana (true). */
export function onStaffList(list, name) {
  if (!Array.isArray(list) || !list.length) return true;
  return list.includes(normName(name));
}

/** Wybór w profilu: true / false albo null (domyślnie – według listy). */
export const swChoice = (profile, key) => (profile && profile.sw && typeof profile.sw[key] === 'boolean' ? profile.sw[key] : null);

/** Obowiązujący dostęp { saver, war, onList } osoby [name] z profilem [profile] przy liście [list]. */
export function swietaAccess(list, profile, name) {
  const onList = onStaffList(list, name);
  const pick = (k) => { const c = swChoice(profile, k); return c == null ? onList : c; };
  return { saver: pick('saver'), war: pick('war'), onList };
}
