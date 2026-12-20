// Uprawnienia modułu Kierownik (poziom z kolumny „Poziom: Kierownik” w zakładce Uzytkownicy → moduleLevelOf(user, 'kierownik'); pusta komórka = jak „Grafik dostęp”).
// Moduł pokazuje godziny pracy wszystkich pracowników, więc domyślnie wchodzi MASTER i GOD; import historii, słowniki i poprawki w bazie – tylko GOD.
// Każda część ma własny wiersz w tabeli „Poziomy dostępu” (ZAPIS / ODCZYT / UKRYTY na każdym poziomie) – tabela steruje przyciskami i zakładkami programu;
// twarde blokady serwera to reguły Firestore (kier_* – claim `kr`: odczyt i zapis od MASTER).
import { HARM_LEVELS, normLevel, HARM_LABELS } from './harmAccess.js';
import { overlayFlags } from './accessOverlay.js';

/** Flagi do nadpisania w tabeli: id elementu to `kierownik.<flaga>`; rodzaj: view – widok (ZAPIS i ODCZYT), edit – tylko ZAPIS. */
export const KIEROWNIK_SPEC = { view: 'view', pracownicy: 'view', raport: 'view', dane: 'view', jakosc: 'view', export: 'view', settings: 'view', wyplaty: 'view', wyplatyEdit: 'edit', import: 'edit', dictionary: 'edit', fix: 'edit', archEdit: 'edit' };

/** [raw] – bez nadpisań z tabeli (tak liczy domyślne prawa katalog tabeli). */
export function kierownikAccess(level, raw = false) {
  const lv = normLevel(level) || 'none', r = HARM_LEVELS.indexOf(lv);
  const flags = {
    level: lv, label: HARM_LABELS[lv],
    view: r >= 3,          // moduł (przycisk, wejście, wszystkie analizy) – MASTER, GOD
    pracownicy: r >= 3,    // zakładka Pracownicy, nadgodziny, karty pracowników
    raport: r >= 3,        // raport zarządczy
    dane: r >= 3,          // surowa historia raportów
    jakosc: r >= 3,        // kontrola jakości danych
    export: r >= 3,        // kopiowanie i CSV
    settings: r >= 3,      // zakładka „Dane i import” (podgląd statusu bazy)
    wyplaty: r >= 4,       // zakładka Wypłaty i premie (stawki godzinowe, wypłaty, premie) – GOD
    wyplatyEdit: r >= 4,   // zmiana stawek, zasad premiowania i korekt miesięcznych
    import: r >= 4,        // import .xlsx i synchronizacja z Raportami (GOD)
    dictionary: r >= 4,    // słownik zleceń, nazwy maszyn, aliasy, stawka (GOD)
    fix: r >= 4,           // usuwanie duplikatów i miesięcy z bazy (GOD)
    archEdit: r >= 3,      // poprawianie wierszy archiwum raportów w zakładce Dane (MASTER, GOD)
  };
  return raw ? flags : overlayFlags(flags, 'kierownik', lv, KIEROWNIK_SPEC);
}
