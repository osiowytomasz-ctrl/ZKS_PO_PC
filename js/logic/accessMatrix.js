// Katalog elementów modułów dla tabeli uprawnień (Ustawienia → Uprawnienia – tabela) i ich domyślne prawa.
// Domyślne prawa NIE są osobną tabelą: liczy je ten sam kod, który steruje programem bez nadpisań (funkcje dostępu z parametrem raw = true),
// więc tabela zawsze pokazuje faktyczne dotychczasowe zasady, a zapisane nadpisania zmieniają tylko to, co GOD zmienił.
import { grafikAccess } from './grafikAccess.js';
import { toolroomAccess, appAccess, TOOL_SUBMODULES } from './toolroomAccess.js';
import { harmAccess, ALL_LEVELS } from './harmAccess.js';
import { tablicaAccess } from './tablicaAccess.js';
import { kierownikAccess } from './kierownikAccess.js';
import { MATRIX_LEVELS, STATES, overrideState, registerHierarchy, effectiveState } from './accessOverlay.js';

export { MATRIX_LEVELS, STATES, STATE_LABELS, effectiveState } from './accessOverlay.js';
export const LEVEL_LABELS = { god: 'GOD', master: 'MASTER', clerik: 'CLERIK', tourist: 'TOURIST', peasant: 'PEASANT' };

const SUB_TITLES = { toolbuilder: 'ToolBuilder', assemtool: 'Assem.Tool', tooltrack: 'ToolTrack', czesci: 'Części', produkty: 'Produkty', pomiarowe: 'Pomiarowe', zniszczone: 'Zniszczone', zuzycie: 'Zużycie' };

/**
 * Sekcje (po jednej na moduł; każda ma przycisk w Ustawieniach): elementy { id, label, kind, off }.
 * kind: 'view' – widok / moduł / sekcja (dostępny w stanie ZAPIS i ODCZYT), 'edit' – przycisk lub opcja zmieniająca dane (tylko ZAPIS);
 * off – stan, który odpowiada „wyłączone” w dotychczasowych zasadach: 'read' (widać, bez zmian) albo 'hidden' (nie ma go wcale).
 */
export const SECTIONS = [
  { key: 'skaner', title: 'Skaner', elements: [
    { id: 'skaner.enter', label: 'Moduł Skaner (przycisk i wejście)', kind: 'view', off: 'hidden' },
    { id: 'skaner.camera', label: 'Przycisk „Skanuj kamerą”', kind: 'view', off: 'hidden', parent: 'skaner.enter', inh: true },
    { id: 'skaner.part', label: 'Pobranie części (ZP) – zapis', kind: 'edit', off: 'read', parent: 'skaner.enter', inh: true },
    { id: 'skaner.detail', label: 'Rejestr detali – zapis detalu', kind: 'edit', off: 'read', parent: 'skaner.enter', inh: true },
    { id: 'skaner.operation', label: 'Rejestr operacji – zapis operacji', kind: 'edit', off: 'read', parent: 'skaner.enter', inh: true },
    { id: 'skaner.opStatus', label: 'Rejestr operacji: „Zmień status”', kind: 'edit', off: 'read', parent: 'skaner.operation', inh: true },
    { id: 'skaner.opDelete', label: 'Rejestr operacji: „Usuń operację”', kind: 'edit', off: 'read', parent: 'skaner.operation', inh: true },
    { id: 'skaner.document', label: 'Rejestr dokumentacji – zapis dokumentu', kind: 'edit', off: 'read', parent: 'skaner.enter', inh: true },
    { id: 'skaner.docsTab', label: 'Zakładka „Dokumentacja”', kind: 'view', off: 'hidden', parent: 'skaner.enter', inh: true },
    { id: 'skaner.toolsTab', label: 'Zakładka „Narzędzia” (lokalizacje)', kind: 'view', off: 'hidden', parent: 'skaner.enter', inh: true },
  ] },
  { key: 'grafik', title: 'Grafik', elements: [
    { id: 'grafik.view', label: 'Moduł Grafik – przeglądanie', kind: 'view', off: 'hidden' },
    { id: 'grafik.periods', label: 'Przyciski „Miesiące…” i „Tygodnie…”', kind: 'view', off: 'hidden', parent: 'grafik.view', inh: true },
    { id: 'grafik.cells', label: 'Wpisy zmian, komentarze, wklejanie, cofanie', kind: 'edit', off: 'read', parent: 'grafik.view' },
    { id: 'grafik.notes', label: 'Komentarze w komórkach (dodawanie, zmiana, usuwanie)', kind: 'edit', off: 'read', parent: 'grafik.cells', inh: true },
    { id: 'grafik.paste', label: 'Wklejanie (Ctrl+V)', kind: 'edit', off: 'read', parent: 'grafik.cells', inh: true },
    { id: 'grafik.undo', label: 'Cofnij / Ponów (↶ ↷, Ctrl+Z / Ctrl+Y)', kind: 'edit', off: 'read', parent: 'grafik.cells', inh: true },
    { id: 'grafik.summary', label: 'Podsumowanie pracownika i UT przy nazwisku', kind: 'view', off: 'hidden', parent: 'grafik.view' },
    { id: 'grafik.personCard', label: 'Podsumowanie pracownika (menu, dwuklik w nazwisko)', kind: 'view', off: 'hidden', parent: 'grafik.summary', inh: true },
    { id: 'grafik.groups', label: 'Kolumny Urlopy / Godziny / Absencje', kind: 'view', off: 'hidden', parent: 'grafik.view' },
    { id: 'grafik.manage', label: 'Dane pracowników (miejsce, urlopy, plan), święta', kind: 'edit', off: 'hidden', parent: 'grafik.view' },
    { id: 'grafik.sync', label: 'Wysyłka zmian do karty G arkusza („Do arkusza”)', kind: 'edit', off: 'read', parent: 'grafik.manage', inh: true },
    { id: 'grafik.importG', label: 'Import z karty G', kind: 'edit', off: 'hidden', parent: 'grafik.view' },
  ] },
  { key: 'plan', title: 'Plan', elements: [
    { id: 'plan.editPlan', label: 'Zmiany w Planie (edycja komórek, wysyłka)', kind: 'edit', off: 'read' },
    { id: 'plan.layout', label: 'Wspólny układ tabeli: czcionka, szerokości, „Dopasuj wszystko”', kind: 'edit', off: 'read', parent: 'plan.editPlan', inh: true },
    { id: 'plan.sync', label: 'Wysyłka zmian do karty PLAN arkusza', kind: 'edit', off: 'read', parent: 'plan.editPlan', inh: true },
    { id: 'plan.import', label: 'Import z karty PLAN arkusza', kind: 'edit', off: 'read', parent: 'plan.editPlan', inh: true },
  ] },
  { key: 'harmonogram', title: 'Harmonogram', elements: [
    { id: 'harmonogram.harmonogram', label: 'Moduł Harmonogram (przycisk i wejście)', kind: 'view', off: 'hidden' },
    { id: 'harmonogram.share', label: 'Udostępnij (JPG, schowek, Excel, PDF, wydruk)', kind: 'view', off: 'hidden', parent: 'harmonogram.harmonogram', inh: true },
    { id: 'harmonogram.issues', label: 'Konflikty i błędy (przycisk ⚠ / ✓ i lista)', kind: 'view', off: 'hidden', parent: 'harmonogram.harmonogram', inh: true },
    { id: 'harmonogram.komisSummary', label: 'Podsumowanie komisów (Σ)', kind: 'view', off: 'hidden', parent: 'harmonogram.harmonogram', inh: true },
    { id: 'harmonogram.columns', label: 'Ukrywanie danych / wybór kolumn (oko)', kind: 'view', off: 'hidden', parent: 'harmonogram.harmonogram', inh: true },
    { id: 'harmonogram.settingsWin', label: 'Okno ustawień ⚙ (wygląd tabeli i wykresu)', kind: 'view', off: 'hidden', parent: 'harmonogram.harmonogram', inh: true },
    { id: 'harmonogram.add', label: 'Dodawanie operacji', kind: 'edit', off: 'read', parent: 'harmonogram.harmonogram' },
    { id: 'harmonogram.tree', label: 'Edycja gałęzi / „Dodaj suboperacje…” (edytor drzewa)', kind: 'edit', off: 'read', parent: 'harmonogram.add', inh: true },
    { id: 'harmonogram.edit', label: 'Edycja istniejących operacji', kind: 'edit', off: 'read', parent: 'harmonogram.harmonogram' },
    { id: 'harmonogram.cleanDeps', label: 'Usuwanie zbędnych zależności (okno konfliktów)', kind: 'edit', off: 'read', parent: 'harmonogram.edit', inh: true },
    { id: 'harmonogram.del', label: 'Usuwanie operacji', kind: 'edit', off: 'hidden', parent: 'harmonogram.harmonogram' },
    { id: 'harmonogram.style', label: 'Kolory i czcionki operacji, stanowiska, komisy, święta', kind: 'edit', off: 'hidden', parent: 'harmonogram.harmonogram' },
    { id: 'harmonogram.backupExport', label: 'Kopia harmonogramu: eksport do pliku', kind: 'view', off: 'hidden', parent: 'harmonogram.style', inh: true },
    { id: 'harmonogram.backupImport', label: 'Kopia harmonogramu: import z pliku (zastępuje harmonogram)', kind: 'edit', off: 'read', parent: 'harmonogram.style', inh: true },
    { id: 'harmonogram.archiveMove', label: 'Archiwum: przenoszenie zakończonych', kind: 'edit', off: 'read', parent: 'harmonogram.style', inh: true },
    { id: 'harmonogram.archiveView', label: 'Archiwum: przeglądanie', kind: 'view', off: 'hidden', parent: 'harmonogram.style', inh: true },
    { id: 'harmonogram.sim', label: 'Symulacja (przesuwanie bez zapisu, udostępnianie)', kind: 'edit', off: 'hidden', parent: 'harmonogram.harmonogram' },
    { id: 'harmonogram.mpp', label: 'Przeglądarka plików MS Project (.mpp) – podgląd', kind: 'view', off: 'hidden', parent: 'harmonogram.harmonogram' },
  ] },
  { key: 'mistrz', title: 'Mistrz', elements: [
    { id: 'mistrz.cells', label: 'Moduł Mistrz (przycisk, wejście, rejestry)', kind: 'view', off: 'hidden' },
    { id: 'mistrz.tab.ops', label: 'Zakładka Rejestr operacji', kind: 'view', off: 'hidden', parent: 'mistrz.cells', inh: true },
    { id: 'mistrz.tab.docs', label: 'Zakładka Rejestr dokumentacji', kind: 'view', off: 'hidden', parent: 'mistrz.cells', inh: true },
    { id: 'mistrz.tab.dlist', label: 'Zakładka Lista detali', kind: 'view', off: 'hidden', parent: 'mistrz.cells', inh: true },
    { id: 'mistrz.tab.dreg', label: 'Zakładka Rejestr detali', kind: 'view', off: 'hidden', parent: 'mistrz.cells', inh: true },
    { id: 'mistrz.tab.opsArch', label: 'Zakładka Archiwum rejestru operacji', kind: 'view', off: 'hidden', parent: 'mistrz.cells', inh: true },
    { id: 'mistrz.tab.docsArch', label: 'Zakładka Archiwum rejestru dokumentacji', kind: 'view', off: 'hidden', parent: 'mistrz.cells', inh: true },
    { id: 'mistrz.tab.dlistArch', label: 'Zakładka Archiwum rejestru detali', kind: 'view', off: 'hidden', parent: 'mistrz.cells', inh: true },
    { id: 'mistrz.qr', label: 'Kody QR w Liście detali (obraz i powiększenie)', kind: 'view', off: 'hidden', parent: 'mistrz.cells', inh: true },
    { id: 'mistrz.print', label: 'Drukuj detale (A4) z Listy detali', kind: 'view', off: 'hidden', parent: 'mistrz.cells' },
    { id: 'mistrz.manage', label: 'Zarządzanie w Mistrzu (nadrzędne dla pozycji poniżej)', kind: 'edit', off: 'hidden', parent: 'mistrz.cells' },
    { id: 'mistrz.marks', label: 'Zatwierdzanie wypuszczenia dokumentu (Lista detali)', kind: 'edit', off: 'read', parent: 'mistrz.manage' },
    { id: 'mistrz.listEdit', label: 'Lista detali: dodawanie i edycja wierszy', kind: 'edit', off: 'read', parent: 'mistrz.manage' },
    { id: 'mistrz.addDetails', label: 'Lista detali: „+ Dodaj detale”', kind: 'edit', off: 'read', parent: 'mistrz.listEdit', inh: true },
    { id: 'mistrz.specBase', label: 'Dodaj detale › Szczegółospisy: okno „🗄 Baza szczegółospisów” (wejście, przeszukiwanie bazy, ostatnie przeszukanie)', kind: 'view', off: 'hidden', parent: 'mistrz.addDetails', inh: true },
    { id: 'mistrz.specBaseEdit', label: 'Baza szczegółospisów: aktualizacja bazy i ustawienia (folder zleceń, indeks, plik bazy)', kind: 'edit', off: 'read', parent: 'mistrz.specBase', inh: true },
    { id: 'mistrz.specFolder', label: 'Baza szczegółospisów: „📁 Wybierz folder ze zleceniami” (przeszukiwanie plików zamiast bazy)', kind: 'view', off: 'hidden', parent: 'mistrz.specBase', inh: true },
    { id: 'mistrz.specPublish', label: 'Szczegółospisy: „📤 Ustaw dla wszystkich” (wspólne warunki, kolumny, zapis do bazy)', kind: 'edit', off: 'hidden', parent: 'mistrz.addDetails' },
    { id: 'mistrz.archiveDocs', label: 'Rejestr dokumentacji: archiwizacja dokumentów i przywracanie z archiwum', kind: 'edit', off: 'read', parent: 'mistrz.manage', inh: true },
    { id: 'mistrz.recount', label: 'Przelicz sztuki', kind: 'edit', off: 'hidden', parent: 'mistrz.manage' },
    { id: 'mistrz.export', label: 'Eksport zakładek do arkusza', kind: 'edit', off: 'hidden', parent: 'mistrz.manage' },
    { id: 'mistrz.settings', label: 'Okno „⚙ Ustawienia” Mistrza', kind: 'edit', off: 'hidden', parent: 'mistrz.manage' },
    { id: 'mistrz.import', label: 'Import z arkusza i usuwanie wierszy', kind: 'edit', off: 'hidden', parent: 'mistrz.cells' },
    { id: 'mistrz.deleteRows', label: 'Usuwanie zaznaczonych wierszy z bazy', kind: 'edit', off: 'read', parent: 'mistrz.import', inh: true },
    { id: 'mistrz.raporty', label: 'Raporty (obstawa, karty pracy, zestawienie, zezwolenia) – wejście i odczyt', kind: 'view', off: 'hidden', parent: 'mistrz.cells' },
    { id: 'mistrz.rapTab.obst', label: 'Raporty: zakładka Obstawa', kind: 'view', off: 'hidden', parent: 'mistrz.raporty', inh: true },
    { id: 'mistrz.rapTab.karty', label: 'Raporty: zakładka Karty pracy', kind: 'view', off: 'hidden', parent: 'mistrz.raporty', inh: true },
    { id: 'mistrz.rapTab.zest', label: 'Raporty: zakładka Zestawienie', kind: 'view', off: 'hidden', parent: 'mistrz.raporty', inh: true },
    { id: 'mistrz.rapTab.zez', label: 'Raporty: zakładka Zezwolenia', kind: 'view', off: 'hidden', parent: 'mistrz.raporty', inh: true },
    { id: 'mistrz.rapExport', label: 'Raporty: Excel (ZT) i tabela do maila w Zestawieniu', kind: 'view', off: 'hidden', parent: 'mistrz.raporty', inh: true },
    { id: 'mistrz.raportyEdit', label: 'Raporty: wpisy w obstawie i kartach pracy', kind: 'edit', off: 'read', parent: 'mistrz.raporty' },
    { id: 'mistrz.rapSuggest', label: 'Raporty: „Podpowiedz z Grafiku” (obstawa)', kind: 'edit', off: 'read', parent: 'mistrz.raportyEdit', inh: true },
    { id: 'mistrz.rapCopyDay', label: 'Raporty: „Kopiuj z poprzedniego dnia” (karty pracy)', kind: 'edit', off: 'read', parent: 'mistrz.raportyEdit', inh: true },
    { id: 'mistrz.raportyZez', label: 'Raporty: numery i druk zezwoleń na nadgodziny', kind: 'edit', off: 'read', parent: 'mistrz.raporty' },
    { id: 'mistrz.raportyImport', label: 'Raporty: import z arkusza Google (.xlsx)', kind: 'edit', off: 'hidden', parent: 'mistrz.raporty' },
  ] },
  { key: 'kompetencje', title: 'Kompetencje', elements: [
    { id: 'kompetencje.competence', label: 'Moduł Kompetencje (widok i edycja)', kind: 'view', off: 'hidden' },
    { id: 'kompetencje.cells', label: 'Wpisy w tabeli (poziomy umiejętności, daty uprawnień, brygadzista)', kind: 'edit', off: 'read', parent: 'kompetencje.competence', inh: true },
    { id: 'kompetencje.addPerson', label: 'Dodawanie pracownika', kind: 'edit', off: 'read', parent: 'kompetencje.competence', inh: true },
    { id: 'kompetencje.removePerson', label: 'Usuwanie pracownika', kind: 'edit', off: 'read', parent: 'kompetencje.competence', inh: true },
    { id: 'kompetencje.grafikLink', label: 'Stanowisko, włączanie / wyłączanie z Grafiku', kind: 'edit', off: 'read', parent: 'kompetencje.competence', inh: true },
    { id: 'kompetencje.columns', label: 'Okno „Kolumny…” (umiejętności i uprawnienia)', kind: 'edit', off: 'read', parent: 'kompetencje.competence', inh: true },
    { id: 'kompetencje.importExcel', label: 'Import umiejętności i uprawnień z Excela', kind: 'edit', off: 'read', parent: 'kompetencje.columns', inh: true },
  ] },
  // Narzędziownia: moduł → podmoduły → ich przyciski i opcje (wiersz podrzędny dziedziczy / jest ograniczony prawem wiersza nadrzędnego)
  { key: 'narzedziownia', title: 'Narzędziownia', elements: [
    { id: 'narzedziownia.enter', label: 'Moduł Narzędziownia (przycisk i wejście)', kind: 'view', off: 'hidden' },
    { id: 'narzedziownia.sub.toolbuilder', label: 'ToolBuilder', kind: 'view', off: 'hidden', parent: 'narzedziownia.enter' },
    { id: 'narzedziownia.confirmContours', label: 'Zatwierdzanie i poprawianie konturów w ToolBuilderze', kind: 'edit', off: 'hidden', parent: 'narzedziownia.sub.toolbuilder' },
    { id: 'narzedziownia.sub.assemtool', label: 'Assem.Tool', kind: 'view', off: 'hidden', parent: 'narzedziownia.enter' },
    { id: 'narzedziownia.bnRefresh', label: 'Assem.Tool: „Odśwież BN” z arkusza', kind: 'edit', off: 'read', parent: 'narzedziownia.sub.assemtool', inh: true },
    { id: 'narzedziownia.storeBn', label: 'Zapis danych BN w bazie', kind: 'edit', off: 'read', parent: 'narzedziownia.sub.assemtool' },
    { id: 'narzedziownia.migrateBn', label: 'Migracja karty BN do bazy', kind: 'edit', off: 'hidden', parent: 'narzedziownia.sub.assemtool' },
    { id: 'narzedziownia.sub.tooltrack', label: 'ToolTrack', kind: 'view', off: 'hidden', parent: 'narzedziownia.enter' },
    { id: 'narzedziownia.ttSave', label: 'ToolTrack: zapis lokalizacji („ZAPISZ WYBRANE”)', kind: 'edit', off: 'read', parent: 'narzedziownia.sub.tooltrack', inh: true },
    { id: 'narzedziownia.migrateTooltrack', label: 'Migracja dziennika lokalizacji do bazy', kind: 'edit', off: 'hidden', parent: 'narzedziownia.sub.tooltrack' },
    { id: 'narzedziownia.sub.czesci', label: 'Części', kind: 'view', off: 'hidden', parent: 'narzedziownia.enter' },
    { id: 'narzedziownia.editPlates', label: 'Edycja płytek: układ i parametry', kind: 'edit', off: 'read', parent: 'narzedziownia.sub.czesci' },
    { id: 'narzedziownia.sub.kontury', label: 'Okno Kontury (otwierane z ToolBuildera)', kind: 'view', off: 'hidden', parent: 'narzedziownia.enter' },
    { id: 'narzedziownia.editContours', label: 'Edycja, zapis i zatwierdzanie konturów; generator konturów', kind: 'edit', off: 'read', parent: 'narzedziownia.sub.kontury' },
    { id: 'narzedziownia.editToolParts', label: 'Edytor części i typu narzędzia (przycisk „Części i typ…”)', kind: 'edit', off: 'hidden', parent: 'narzedziownia.sub.kontury' },
    { id: 'narzedziownia.sub.produkty', label: 'Produkty', kind: 'view', off: 'hidden', parent: 'narzedziownia.enter' },
    { id: 'narzedziownia.pswtRefresh', label: 'Produkty: „Odśwież z arkusza PSWT”', kind: 'edit', off: 'read', parent: 'narzedziownia.sub.produkty', inh: true },
    { id: 'narzedziownia.pswtMarks', label: 'Produkty: oznaczanie komórek „Sprawdzone”', kind: 'edit', off: 'read', parent: 'narzedziownia.sub.produkty', inh: true },
    { id: 'narzedziownia.storeProducts', label: 'Zapis i edycja komórek PSWT w bazie', kind: 'edit', off: 'read', parent: 'narzedziownia.sub.produkty' },
    { id: 'narzedziownia.pswtAdd', label: 'Produkty: dodawanie nowego produktu', kind: 'edit', off: 'read', parent: 'narzedziownia.storeProducts', inh: true },
    { id: 'narzedziownia.migrateProducts', label: 'Migracja PSWT do bazy', kind: 'edit', off: 'hidden', parent: 'narzedziownia.sub.produkty' },
    { id: 'narzedziownia.sub.pomiarowe', label: 'Pomiarowe', kind: 'view', off: 'hidden', parent: 'narzedziownia.enter' },
    { id: 'narzedziownia.pomRefresh', label: 'Pomiarowe: „Odśwież z arkusza”', kind: 'edit', off: 'read', parent: 'narzedziownia.sub.pomiarowe', inh: true },
    { id: 'narzedziownia.storeMeasuring', label: 'Zapis danych pomiarowych w bazie', kind: 'edit', off: 'read', parent: 'narzedziownia.sub.pomiarowe' },
    { id: 'narzedziownia.sub.zniszczone', label: 'Zniszczone', kind: 'view', off: 'hidden', parent: 'narzedziownia.enter' },
    { id: 'narzedziownia.znAdd', label: 'Zniszczone: „+ Dodaj zniszczone narzędzie”', kind: 'edit', off: 'read', parent: 'narzedziownia.sub.zniszczone', inh: true },
    { id: 'narzedziownia.znRefresh', label: 'Zniszczone: „Odśwież z karty ZN / z bazy”', kind: 'edit', off: 'read', parent: 'narzedziownia.sub.zniszczone', inh: true },
    { id: 'narzedziownia.sub.zuzycie', label: 'Zużycie', kind: 'view', off: 'hidden', parent: 'narzedziownia.enter' },
    { id: 'narzedziownia.addUsage', label: 'Dodawanie wpisów ZwG (wiertła, gwintowniki)', kind: 'edit', off: 'hidden', parent: 'narzedziownia.sub.zuzycie' },
    { id: 'narzedziownia.correctUsage', label: 'Korekty zużycia: wpis ręczny, usuwanie wpisów', kind: 'edit', off: 'hidden', parent: 'narzedziownia.sub.zuzycie' },
    { id: 'narzedziownia.migrateUsage', label: 'Migracja rejestrów zużycia do bazy', kind: 'edit', off: 'hidden', parent: 'narzedziownia.sub.zuzycie' },
    { id: 'narzedziownia.sub.kartoteka', label: 'Kartoteka pracownika', kind: 'view', off: 'hidden', parent: 'narzedziownia.enter' },
    { id: 'narzedziownia.editKartoteka', label: 'Kartoteka: przypisywanie, zwrot i edycja narzędzi pracownika', kind: 'edit', off: 'read', parent: 'narzedziownia.sub.kartoteka' },
  ] },
  { key: 'zakupy', title: 'Zakupy', elements: [
    { id: 'zakupy.zakupy', label: 'Zakupy – zamówienia i zatwierdzanie zakupów', kind: 'edit', off: 'hidden' },
    { id: 'zakupy.view.ordered', label: 'Zakładka Zamówione', kind: 'view', off: 'hidden', parent: 'zakupy.zakupy', inh: true },
    { id: 'zakupy.view.bought', label: 'Zakładka Zakupione', kind: 'view', off: 'hidden', parent: 'zakupy.zakupy', inh: true },
    { id: 'zakupy.view.nopz', label: 'Zakładka Odebrane bez PZ', kind: 'view', off: 'hidden', parent: 'zakupy.zakupy', inh: true },
    { id: 'zakupy.view.archive', label: 'Zakładka Archiwum', kind: 'view', off: 'hidden', parent: 'zakupy.zakupy', inh: true },
    { id: 'zakupy.add', label: '„+ Dodaj” – nowe zakupy', kind: 'edit', off: 'read', parent: 'zakupy.zakupy', inh: true },
    { id: 'zakupy.editCells', label: 'Edycja komórek tabeli', kind: 'edit', off: 'read', parent: 'zakupy.zakupy', inh: true },
    { id: 'zakupy.archiveItem', label: 'Przenoszenie pozycji do archiwum', kind: 'edit', off: 'read', parent: 'zakupy.zakupy', inh: true },
    { id: 'zakupy.share', label: '„Kopiuj tabelę”', kind: 'view', off: 'hidden', parent: 'zakupy.zakupy', inh: true },
  ] },
  // Tablica: osobna od Mistrza – każda część ma własny wiersz; Skrzynka donosów jest częścią Tablicy
  { key: 'tablica', title: 'Tablica', elements: [
    { id: 'tablica.view', label: 'Moduł Tablica (zakładka i wejście)', kind: 'view', off: 'hidden' },
    { id: 'tablica.info', label: 'Tablica ogłoszeń (informacje od mistrza) – podgląd', kind: 'view', off: 'hidden', parent: 'tablica.view' },
    { id: 'tablica.infoEdit', label: 'Tablica ogłoszeń – wpisywanie i zmiana tekstu', kind: 'edit', off: 'read', parent: 'tablica.info' },
    { id: 'tablica.infoFormat', label: 'Tablica ogłoszeń – pasek formatowania tekstu', kind: 'edit', off: 'read', parent: 'tablica.infoEdit', inh: true },
    { id: 'tablica.feed', label: 'Ostatnie zdarzenia z rejestrów – podgląd', kind: 'view', off: 'hidden', parent: 'tablica.view' },
    { id: 'tablica.feedRefresh', label: 'Ostatnie zdarzenia – odświeżanie', kind: 'edit', off: 'read', parent: 'tablica.feed' },
    { id: 'tablica.tasks', label: 'Zadania (Workflow) – lista, podgląd', kind: 'view', off: 'hidden', parent: 'tablica.view' },
    { id: 'tablica.taskAdd', label: 'Zadania: dodawanie nowych', kind: 'edit', off: 'read', parent: 'tablica.tasks' },
    { id: 'tablica.taskEdit', label: 'Zadania: zmiany w istniejących', kind: 'edit', off: 'read', parent: 'tablica.tasks' },
    { id: 'tablica.taskStatus', label: 'Zadania: zmiana statusu (Spacja / x)', kind: 'edit', off: 'read', parent: 'tablica.taskEdit', inh: true },
    { id: 'tablica.taskText', label: 'Zadania: zmiana treści komórek', kind: 'edit', off: 'read', parent: 'tablica.taskEdit', inh: true },
    { id: 'tablica.taskFormat', label: 'Zadania: pasek formatowania tekstu', kind: 'edit', off: 'read', parent: 'tablica.taskText', inh: true },
    { id: 'tablica.taskImport', label: 'Zadania: import z karty Z', kind: 'edit', off: 'hidden', parent: 'tablica.tasks' },
    { id: 'tablica.skrzynka', label: 'Skrzynka donosów – wejście (przycisk w Tablicy)', kind: 'view', off: 'hidden', parent: 'tablica.view' },
    { id: 'tablica.skrzynkaPost', label: 'Skrzynka: wrzucanie zgłoszeń', kind: 'edit', off: 'read', parent: 'tablica.skrzynka' },
    { id: 'tablica.skrzynkaRead', label: 'Skrzynka: czytanie zgłoszeń', kind: 'view', off: 'hidden', parent: 'tablica.skrzynka' },
    { id: 'tablica.skrzynkaRank', label: 'Skrzynka: ranking „Walka o donosiciela”', kind: 'view', off: 'hidden', parent: 'tablica.skrzynka' },
    { id: 'tablica.uwagi', label: 'Skrzynka uwag (pomysły, błędy, uwagi) – wejście i własne zgłoszenia', kind: 'view', off: 'hidden', parent: 'tablica.view' },
    { id: 'tablica.uwagiPost', label: 'Skrzynka uwag: wrzucanie zgłoszeń', kind: 'edit', off: 'read', parent: 'tablica.uwagi' },
    { id: 'tablica.uwagiRead', label: 'Skrzynka uwag: czytanie zgłoszeń wszystkich użytkowników', kind: 'view', off: 'hidden', parent: 'tablica.uwagi' },
    { id: 'tablica.uwagiManage', label: 'Skrzynka uwag: status, odpowiedzi i usuwanie zgłoszeń', kind: 'edit', off: 'hidden', parent: 'tablica.uwagiRead' },
  ] },
  // Kierownik: analiza historii raportów (maszyny, zlecenia, pracownicy, trendy) – własny poziom („Poziom: Kierownik”), domyślnie jak Grafik; każda część ma własny wiersz
  { key: 'kierownik', title: 'Kierownik', elements: [
    { id: 'kierownik.view', label: 'Moduł Kierownik (przycisk, wejście i odczyt analiz)', kind: 'view', off: 'hidden' },
    { id: 'kierownik.tab.przeglad', label: 'Zakładka Przegląd', kind: 'view', off: 'hidden', parent: 'kierownik.view', inh: true },
    { id: 'kierownik.tab.maszyny', label: 'Zakładka Maszyny', kind: 'view', off: 'hidden', parent: 'kierownik.view', inh: true },
    { id: 'kierownik.tab.zlecenia', label: 'Zakładka Zlecenia', kind: 'view', off: 'hidden', parent: 'kierownik.view', inh: true },
    { id: 'kierownik.tab.klienci', label: 'Zakładka Klienci', kind: 'view', off: 'hidden', parent: 'kierownik.view', inh: true },
    { id: 'kierownik.tab.operacje', label: 'Zakładka Operacje', kind: 'view', off: 'hidden', parent: 'kierownik.view', inh: true },
    { id: 'kierownik.tab.pivot', label: 'Zakładka Pivot', kind: 'view', off: 'hidden', parent: 'kierownik.view', inh: true },
    { id: 'kierownik.tab.kalendarz', label: 'Zakładka Kalendarz', kind: 'view', off: 'hidden', parent: 'kierownik.view', inh: true },
    { id: 'kierownik.tab.wizual', label: 'Zakładka Rok do roku 3D', kind: 'view', off: 'hidden', parent: 'kierownik.view', inh: true },
    { id: 'kierownik.tab.trendy', label: 'Zakładka Trendy', kind: 'view', off: 'hidden', parent: 'kierownik.view', inh: true },
    { id: 'kierownik.tab.porownanie', label: 'Zakładka Porównanie', kind: 'view', off: 'hidden', parent: 'kierownik.view', inh: true },
    { id: 'kierownik.pracownicy', label: 'Dane osobowe: zakładka Pracownicy, nadgodziny i karty pracowników', kind: 'view', off: 'hidden', parent: 'kierownik.view' },
    { id: 'kierownik.raport', label: 'Raport zarządczy (druk, kopiowanie do maila)', kind: 'view', off: 'hidden', parent: 'kierownik.view' },
    { id: 'kierownik.dane', label: 'Zakładka Dane (surowa historia raportów wiersz po wierszu)', kind: 'view', off: 'hidden', parent: 'kierownik.view' },
    { id: 'kierownik.archEdit', label: 'Dane: poprawianie wierszy archiwum raportów (edycja komórek jak w arkuszu)', kind: 'edit', off: 'read', parent: 'kierownik.dane' },
    { id: 'kierownik.jakosc', label: 'Zakładka Jakość danych (kontrola błędów i duplikatów)', kind: 'view', off: 'hidden', parent: 'kierownik.view' },
    { id: 'kierownik.export', label: 'Kopiowanie tabel i eksport do CSV', kind: 'view', off: 'hidden', parent: 'kierownik.view' },
    { id: 'kierownik.settings', label: 'Zakładka Dane i import (status bazy, słowniki, ustawienia) – podgląd', kind: 'view', off: 'hidden', parent: 'kierownik.view' },
    { id: 'kierownik.wyplaty', label: 'Zakładka Wypłaty i premie (stawki godzinowe, wypłaty brutto, premie)', kind: 'view', off: 'hidden', parent: 'kierownik.view' },
    { id: 'kierownik.wyplatyEdit', label: 'Wypłaty: zmiana stawek, zasad premiowania i korekt miesięcznych', kind: 'edit', off: 'hidden', parent: 'kierownik.wyplaty' },
    { id: 'kierownik.import', label: 'Import historii z plików .xlsx i synchronizacja z Raportami', kind: 'edit', off: 'hidden', parent: 'kierownik.settings' },
    { id: 'kierownik.dictionary', label: 'Edycja słownika zleceń, nazw maszyn, aliasów nazwisk i stawki', kind: 'edit', off: 'hidden', parent: 'kierownik.settings' },
    { id: 'kierownik.fix', label: 'Poprawki w bazie: usuwanie duplikatów i całych miesięcy', kind: 'edit', off: 'hidden', parent: 'kierownik.settings' },
  ] },
  // 🔎 Wyszukiwarka (KT i KTK w katalogach zleceń, views/searchModule.js) – poziom z kolumny Mistrz; domyślnie dostępna jak Mistrz (mistrz.cells)
  { key: 'wyszukiwarka', title: '🔎 Wyszukiwarka', elements: [
    { id: 'wyszukiwarka.enter', label: 'Moduł 🔎 Wyszukiwarka (przycisk i wejście)', kind: 'view', off: 'hidden' },
    { id: 'wyszukiwarka.kt', label: 'Zakładka KT – karty technologiczne (folder „06. KT” zleceń)', kind: 'view', off: 'hidden', parent: 'wyszukiwarka.enter', inh: true },
    { id: 'wyszukiwarka.ktRefresh', label: 'KT: „🔄 Odśwież bazę” i „📁 Komisy” – przeszukanie katalogów i zapis pliku Baza_KT.json', kind: 'edit', off: 'hidden', parent: 'wyszukiwarka.kt', inh: true },
    { id: 'wyszukiwarka.ktExport', label: 'KT: eksport do Excela i „💾 Pobierz bazę”', kind: 'view', off: 'hidden', parent: 'wyszukiwarka.kt', inh: true },
    { id: 'wyszukiwarka.aceFinder', label: 'Przycisk Ace Finder – uruchamia najnowszą wersję programu z Z:\\PO_Obróbka mechaniczna\\Oprogramowanie (program PC)', kind: 'view', off: 'hidden', parent: 'wyszukiwarka.enter', inh: true },
    { id: 'wyszukiwarka.ktk', label: 'Zakładka KTK i operacje („13. Obróbka mechaniczna” › „KTK”)', kind: 'view', off: 'hidden', parent: 'wyszukiwarka.enter', inh: true },
    { id: 'wyszukiwarka.ktkRefresh', label: 'KTK: „🔄 Odśwież bazę” i „📁 Komisy” – przeszukanie katalogów i zapis pliku Baza_KTK.json', kind: 'edit', off: 'hidden', parent: 'wyszukiwarka.ktk', inh: true },
    { id: 'wyszukiwarka.ktkExport', label: 'KTK: eksport do Excela i „💾 Pobierz bazę”', kind: 'view', off: 'hidden', parent: 'wyszukiwarka.ktk', inh: true },
    { id: 'wyszukiwarka.spec', label: 'Zakładka Szczegółospisy (jak w „+ Dodaj detale”, bez Listy detali)', kind: 'view', off: 'hidden', parent: 'wyszukiwarka.enter', inh: true },
    { id: 'wyszukiwarka.specBase', label: 'Szczegółospisy: okno „🗄 Baza szczegółospisów” (wejście, przeszukiwanie bazy, ostatnie przeszukanie)', kind: 'view', off: 'hidden', parent: 'wyszukiwarka.spec', inh: true },
    { id: 'wyszukiwarka.specBaseEdit', label: 'Szczegółospisy: aktualizacja bazy i ustawienia (folder zleceń, indeks, plik bazy)', kind: 'edit', off: 'read', parent: 'wyszukiwarka.specBase', inh: true },
    { id: 'wyszukiwarka.specFolder', label: 'Szczegółospisy: „📁 Wybierz folder ze zleceniami” (przeszukiwanie plików zamiast bazy)', kind: 'view', off: 'hidden', parent: 'wyszukiwarka.specBase', inh: true },
    { id: 'wyszukiwarka.specExport', label: 'Szczegółospisy: „Zapisz wyniki .xlsx”', kind: 'view', off: 'hidden', parent: 'wyszukiwarka.spec', inh: true },
    { id: 'wyszukiwarka.specPublish', label: 'Szczegółospisy: „📤 Ustaw dla wszystkich” (wspólne warunki i kolumny – te same co w „+ Dodaj detale”)', kind: 'edit', off: 'hidden', parent: 'wyszukiwarka.spec' },
  ] },
  // Status i Chat (okno w prawym dolnym rogu, karta Chat na stronie) – poziom z kolumny Tablica; domyślnie wszyscy mają wszystko
  { key: 'chat', title: 'Status i Chat', elements: [
    { id: 'chat.enter', label: 'Okno statusu i komunikatora', kind: 'view', off: 'hidden' },
    { id: 'chat.status', label: 'Mój status (ustawianie)', kind: 'edit', off: 'read', parent: 'chat.enter', inh: true },
    { id: 'chat.list', label: 'Lista statusów pracowników', kind: 'view', off: 'hidden', parent: 'chat.enter', inh: true },
    { id: 'chat.chat', label: 'Zakładka Rozmowy', kind: 'view', off: 'hidden', parent: 'chat.enter', inh: true },
    { id: 'chat.general', label: 'Pisanie w rozmowie ogólnej', kind: 'edit', off: 'read', parent: 'chat.chat', inh: true },
    { id: 'chat.dm', label: 'Rozmowy prywatne (lista i pisanie)', kind: 'edit', off: 'read', parent: 'chat.chat', inh: true },
    { id: 'chat.tasks', label: 'Zakładka Zadania (moja lista zadań)', kind: 'view', off: 'hidden', parent: 'chat.enter', inh: true },
  ] },
  { key: 'ustawienia', title: 'Ustawienia', elements: [
    { id: 'ustawienia.fullSettings', label: 'Pełne Ustawienia (bez tego tylko klucz i aktualizacja)', kind: 'view', off: 'hidden' },
    { id: 'ustawienia.apiLink', label: 'Adres API', kind: 'edit', off: 'hidden', parent: 'ustawienia.fullSettings' },
  ] },
];
export const ELEMENTS = Object.fromEntries(SECTIONS.flatMap((s) => s.elements.map((e) => [e.id, { ...e, section: s.key }])));
/** Głębokość w drzewie (0 – moduł, 1 – podmoduł albo przycisk, 2 – przycisk podmodułu) – do wcięć w tabeli. */
export const depthOf = (id) => { let d = 0; for (let x = ELEMENTS[id] && ELEMENTS[id].parent; x && d < 8; x = ELEMENTS[x] && ELEMENTS[x].parent) d++; return d; };

/** Czy element jest włączony w dotychczasowych zasadach (kod bez nadpisań) dla poziomu [level] (god … peasant). */
export function baseOn(id, level) {
  if (ELEMENTS[id] && ELEMENTS[id].inh) return baseOn(ELEMENTS[id].parent, level);   // drobny element – jak nadrzędny
  const [mod, ...rest] = id.split('.');
  const flag = rest.join('.');
  if (id === 'skaner.enter') return ALL_LEVELS.indexOf(level) >= 1;
  if (id === 'chat.enter') return true;   // okno statusu i Chat – wszyscy   // od PEASANT w górę; „---” – niedostępny
  if (id === 'mistrz.specPublish') return level === 'god';   // dotąd tylko GOD
  if (mod === 'grafik' || mod === 'mistrz' || mod === 'kompetencje') return !!grafikAccess(level, mod, true)[flag];
  if (id === 'wyszukiwarka.specPublish') return level === 'god';   // jak mistrz.specPublish
  if (mod === 'wyszukiwarka') return !!grafikAccess(level, 'mistrz', true).cells;   // poziom z kolumny Mistrz
  if (mod === 'tablica') return !!tablicaAccess(level, true)[flag];
  if (mod === 'kierownik') return !!kierownikAccess(level, true)[flag];
  if (mod === 'plan' || mod === 'ustawienia') return !!appAccess(level, mod, true)[flag];
  if (id === 'harmonogram.harmonogram') return !!appAccess(level, 'harmonogram', true).harmonogram;
  if (mod === 'harmonogram') return !!harmAccess(level, true)[flag];
  if (mod === 'zakupy') return !!toolroomAccess(level, 'zakupy', true).zakupy;
  if (mod === 'narzedziownia') {
    if (flag.startsWith('sub.')) return !!toolroomAccess(level, 'narzedziownia', true).moduleVisible(flag.slice(4));
    return !!toolroomAccess(level, 'narzedziownia', true)[flag];
  }
  return false;
}

/** Domyślny stan elementu na poziomie (z dotychczasowych zasad). */
export function defaultState(id, level) {
  const el = ELEMENTS[id];
  if (el.inh) return 'inherit';   // drobny element: domyślnie DZIEDZICZ (bez zmian w tabeli działa jak element nadrzędny)
  return baseOn(id, level) ? 'write' : el.off;
}

/** Własny stan elementu: nadpisany z tabeli (write / read / hidden / inherit) albo domyślny z kodu. */
export function ownState(id, level) { return overrideState(id, level) || defaultState(id, level); }

/** Obowiązujący stan: własny ograniczony stanem elementu nadrzędnego (DZIEDZICZ – stan nadrzędnego). */
export function stateOf(id, level) { return effectiveState(id, level, ownState); }

// rejestracja hierarchii i domyślnych praw w warstwie nakładki (ona nie ma zależności od katalogu)
registerHierarchy(Object.fromEntries(Object.values(ELEMENTS).filter((e) => e.parent).map((e) => [e.id, e.parent])), (id, level) => (ELEMENTS[id] ? defaultState(id, level) : 'write'));

/** Cały wiersz (5 poziomów) – własne stany (do edycji w tabeli). */
export function rowOf(id) { return Object.fromEntries(MATRIX_LEVELS.map((lv) => [lv, ownState(id, lv)])); }

/** Obowiązujące stany wszystkich elementów dla roboczej tabeli [rows] (id → poziom → stan): wynik zapisywany w bazie jako `eff` – z niego korzysta telefon. */
export function effectiveTable(rows) {
  const own = (id, lv) => (rows[id] && rows[id][lv]) || defaultState(id, lv);
  const out = {};
  for (const id of Object.keys(ELEMENTS)) out[id] = Object.fromEntries(MATRIX_LEVELS.map((lv) => [lv, effectiveState(id, lv, own)]));
  return out;
}

/** Nadpisania do zapisu: tylko wiersze różniące się od domyślnych (wiersz zapisywany w całości). */
export function diffFromDefaults(rows) {
  const out = {};
  for (const [id, row] of Object.entries(rows)) {
    if (!ELEMENTS[id]) continue;
    if (MATRIX_LEVELS.some((lv) => row[lv] !== defaultState(id, lv))) out[id] = Object.fromEntries(MATRIX_LEVELS.map((lv) => [lv, STATES.includes(row[lv]) ? row[lv] : defaultState(id, lv)]));
  }
  return out;
}

// Profile osobiste (Ustawienia → Profile osobiste): wzór dla kierownictwa (np. Dyrektor spoza listy pracowników).
/** Wzór: Harmonogram (z przeglądarką MPP), Tablica – tylko zdarzenia z ostatnich 7 dni, Raporty – wszystko tylko do odczytu. */
export const BOARD_PRESET = {
  'harmonogram.harmonogram': 'read', 'harmonogram.mpp': 'read', 'harmonogram.style': 'hidden',
  'tablica.view': 'read', 'tablica.feed': 'read', 'tablica.info': 'hidden', 'tablica.tasks': 'hidden', 'tablica.skrzynka': 'hidden', 'tablica.uwagi': 'hidden',
  'mistrz.cells': 'read', 'mistrz.print': 'hidden', 'mistrz.manage': 'hidden', 'mistrz.import': 'hidden', 'mistrz.raporty': 'read',
};
/** Poziomy modułów potrzebne do wzoru (serwer wpuszcza do danych wg poziomów): Harmonogram – przeglądanie, Mistrz CLERIK – odczyt raportów, Tablica CLERIK – zdarzenia. */
export const BOARD_LEVELS = { harmonogram: 'tourist', mistrz: 'clerik', tablica: 'clerik' };

