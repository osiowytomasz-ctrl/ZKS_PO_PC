// Uprawnienia Tablicy (poziom z kolumny „Tablica” w zakładce Uzytkownicy → moduleLevelOf(user, 'tablica')) – OSOBNE od Mistrza.
// Każda część Tablicy ma własny wiersz w tabeli „Poziomy dostępu” (ZAPIS / ODCZYT / UKRYTY na każdym poziomie): ogłoszenia, ostatnie zdarzenia z rejestrów,
// zadania (Workflow) i Skrzynka donosów. Domyślne prawa (bez nadpisań) odtwarzają dotychczasowe zasady:
//  – ogłoszenia: wszyscy czytają, wpisuje MASTER i GOD,   – ostatnie zdarzenia: od CLERIK (dawniej: kto miał rejestry Mistrza), odświeża od CLERIK,
//  – zadania: wszyscy czytają, dodaje i zmienia MASTER i GOD, importuje z karty Z tylko GOD,
//  – Skrzynka donosów: wszyscy wrzucają zgłoszenia i widzą ranking, zgłoszenia czyta MASTER i GOD,
//  – Skrzynka uwag (pomysły, błędy, uwagi – tylko PC): wszyscy wrzucają i widzą własne zgłoszenia, wszystkie czyta i obsługuje GOD.
// Twarde blokady serwera (reguły Firestore) zostają bez zmian; tabela steruje przyciskami i widokami programu.
import { HARM_LEVELS, normLevel, HARM_LABELS } from './harmAccess.js';
import { overlayFlags } from './accessOverlay.js';

/** Flagi do nadpisania w tabeli: id elementu to `tablica.<flaga>`; rodzaj: view – widok (ZAPIS i ODCZYT), edit – tylko ZAPIS. */
export const TABLICA_SPEC = {
  view: 'view', info: 'view', infoEdit: 'edit', feed: 'view', feedRefresh: 'edit',
  tasks: 'view', taskAdd: 'edit', taskEdit: 'edit', taskImport: 'edit',
  skrzynka: 'view', skrzynkaPost: 'edit', skrzynkaRead: 'view', skrzynkaRank: 'view',
  uwagi: 'view', uwagiPost: 'edit', uwagiRead: 'view', uwagiManage: 'edit',
};

/** [raw] – bez nadpisań z tabeli (tak liczy domyślne prawa katalog tabeli). */
export function tablicaAccess(level, raw = false) {
  const lv = normLevel(level) || 'none', r = HARM_LEVELS.indexOf(lv);
  const all = lv !== 'peasant';   // PEASANT nie ma dostępu do żadnego modułu poza Skanerem (prawa może nadać administrator w tabeli)
  const flags = {
    level: lv, label: HARM_LABELS[lv],
    view: all,                // zakładka Tablica
    info: all,                // tablica ogłoszeń – podgląd
    infoEdit: r >= 3,          // tablica ogłoszeń – wpisywanie (MASTER, GOD)
    feed: r >= 2,              // ostatnie zdarzenia z rejestrów – podgląd (od CLERIK)
    feedRefresh: r >= 2,       // ostatnie zdarzenia – odświeżanie
    tasks: all,               // lista zadań (Workflow) – podgląd
    taskAdd: r >= 3,           // nowe zadanie
    taskEdit: r >= 3,          // zmiany w zadaniach
    taskImport: r >= 4,        // import zadań z karty Z (GOD)
    skrzynka: all,            // Skrzynka donosów – wejście
    skrzynkaPost: all,        // wrzucanie zgłoszeń
    skrzynkaRead: r >= 3,      // czytanie zgłoszeń (MASTER, GOD)
    skrzynkaRank: all,        // ranking „Walka o donosiciela”
    uwagi: all,               // Skrzynka uwag (pomysły, błędy, uwagi) – wejście i podgląd własnych zgłoszeń
    uwagiPost: all,           // wrzucanie zgłoszeń
    uwagiRead: r >= 4,         // czytanie zgłoszeń wszystkich użytkowników (GOD)
    uwagiManage: r >= 4,       // zmiana statusu, odpowiedzi, usuwanie (GOD)
  };
  return raw ? flags : overlayFlags(flags, 'tablica', lv, TABLICA_SPEC);
}
