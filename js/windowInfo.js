// Okna programu na PC: główne (pierwsze) i dodatkowe (⧉ Nowe okno – main.cjs dopisuje ?win=n do adresu).
// Dodatkowe okno trzyma pamięć bazy Firestore w RAM (pamięć w IndexedDB może mieć tylko jedno okno naraz) i nie odświeża w tle pamięci podręcznej (robi to okno główne).
const params = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(''); } })();
/** Numer okna: 1 – główne, 2… – dodatkowe. */
export const windowNo = () => Math.max(1, parseInt(params.get('win') || '1', 10) || 1);
export const isExtraWindow = () => windowNo() > 1;
/** Moduł, od którego ma zacząć dodatkowe okno (ten sam, co w oknie, z którego je otwarto). */
export const startModule = () => String(params.get('start') || '');
