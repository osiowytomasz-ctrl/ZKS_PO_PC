// Poziomy dostępu do Grafiku i Kompetencji (kolumna „Grafik dostęp” w zakładce Uzytkownicy → api_whoami.grafikLevel i claim `grl`).
// GOD – wszystko; MASTER – wszystko poza importem z karty G; CLERIK – Grafik: wpisy zmian i komentarze, bez kolumn Urlopy / Godziny /
// Absencje, importu i widoku z arkusza, bez Kompetencji; TOURIST – Grafik tylko do przeglądania, bez podsumowań, bez Kompetencji.
// Te same zasady pilnują reguły Firestore (gr_days – od CLERIK, gr_meta i kp – od MASTER) i Api.gs (import z G – GOD).
import { normLevel, HARM_LEVELS, HARM_LABELS } from './harmAccess.js';
import { overlayFlags } from './accessOverlay.js';

/** Flagi, które można nadpisać w tabeli uprawnień, wg modułu (rodzaj: view – widok / edit – zmiana danych). */
export const GRAFIK_SPEC = {
  grafik: { view: 'view', cells: 'edit', summary: 'view', groups: 'view', manage: 'edit', importG: 'edit' },
  mistrz: { cells: 'view', print: 'view', manage: 'edit', marks: 'edit', listEdit: 'edit', recount: 'edit', export: 'edit', settings: 'edit', import: 'edit', raporty: 'view', raportyEdit: 'edit', raportyZez: 'edit', raportyImport: 'edit' },
  kompetencje: { competence: 'view' },
};

/** Poziom z danych użytkownika (whoami); stary serwer bez `grafikLevel`: zapis w Grafiku = MASTER, odczyt = TOURIST. */
export function grafikLevelOf(user) {
  if (!user) return 'none';
  const lv = normLevel(user.grafikLevel);
  if (lv) return lv;
  const p = (user.permissions || {}).grafik;
  return p === 'write' ? 'master' : p === 'read' ? 'tourist' : 'none';
}

/** [mod] – moduł, którego dotyczy poziom (tabela uprawnień ma osobne wiersze dla Grafiku, Mistrza i Kompetencji); [raw] – bez nadpisań z tabeli. */
export function grafikAccess(level, mod = 'grafik', raw = false) {
  const lv = normLevel(level) || 'none', r = HARM_LEVELS.indexOf(lv);
  const flags = {
    level: lv, label: HARM_LABELS[lv],
    view: r >= 1,            // przeglądanie Grafiku
    cells: r >= 2,           // wpisy zmian, komentarze, wklejanie, cofanie
    groups: r >= 3,          // kolumny Urlopy / Godziny / Absencje
    summary: r >= 2,         // podsumowanie pracownika i „UT=” przy nazwisku (TOURIST – bez podsumowań)
    manage: r >= 3,          // dane pracowników (miejsce, urlopy, plan), święta
    sheet: r >= 4,           // dawny widok z arkusza (pobieranie z arkusza – tylko GOD)
    importG: r >= 4,         // import z karty G
    competence: r >= 3,      // moduł Kompetencje (widoczny i edytowalny)
    // Mistrz (każdy z własnym wierszem w tabeli; nadrzędne: cells – moduł, manage – zarządzanie)
    print: r >= 2,           // „Drukuj detale (A4)”
    marks: r >= 3,           // zatwierdzanie wypuszczenia dokumentu w Liście detali
    listEdit: r >= 3,        // Lista detali: dodawanie i edycja wierszy (poza tym uprawnienie „details” z serwera)
    recount: r >= 3,         // „Przelicz sztuki”
    export: r >= 3,          // eksport zakładki do arkusza
    settings: r >= 3,        // okno „⚙ Ustawienia” Mistrza
    import: r >= 4,          // import z arkusza i usuwanie wierszy (GOD)
    // Raporty (zakładka w Mistrzu): wejście i odczyt (od CLERIK), wpisy w obstawie i kartach (od MASTER), numery i druk zezwoleń (od MASTER), import z arkusza (GOD)
    raporty: r >= 2, raportyEdit: r >= 3, raportyZez: r >= 3, raportyImport: r >= 4,
  };
  return raw ? flags : overlayFlags(flags, mod, lv, GRAFIK_SPEC[mod]);
}
