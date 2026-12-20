// Instrukcja modułu Harmonogram – treść okna „i” (niebieskie kółko na pasku narzędzi Harmonogramu, views/harmHelp.js).
// Stała treść HTML (bez danych z zewnątrz). Rozdziały: [id, tytuł, HTML]; spis treści i wydruk składa widok.

export const HARM_HELP_TITLE = 'Harmonogram – instrukcja';

export const HARM_HELP = [
  ['cel', 'Do czego służy Harmonogram', `
<p>Harmonogram to wspólny plan pracy wydziału: lista operacji (po lewej, tabela jak w Excelu) i oś czasu z paskami (po prawej, w tych samych wierszach).
Dane są w bazie – każda zapisana zmiana jest od razu widoczna u wszystkich na komputerach, telefonach z Androidem i na iPhonie.</p>
<p>Program sam liczy <b>start</b> i <b>koniec</b> każdej operacji: z czasu pracy [h], z zależności (Z1–Z4), z kolejności na stanowisku i z obsady stanowisk w Grafiku (zmiany, urlopy, święta).
Wystarczy wpisać to, co wiesz (czas, stanowisko, poprzedników) – terminy przeliczą się same.</p>`],

  ['dostep', 'Poziomy dostępu', `
<p>Twój poziom widać na pasku narzędzi (mała ramka, np. <b>MASTER</b>). Ustawia go administrator w Ustawieniach (Użytkownicy i klucze, kolumna „Harmonogram”).</p>
<table>
<tr><th>Poziom</th><th>Co możesz</th></tr>
<tr><td><b>GOD</b></td><td>wszystko: przeglądanie, dodawanie, edycja, usuwanie, ustawienia (stanowiska, kolory komisów, święta), archiwum i kopia całego harmonogramu</td></tr>
<tr><td><b>MASTER</b></td><td>przeglądanie, dodawanie, edycja, symulacja</td></tr>
<tr><td><b>CLERIK</b></td><td>przeglądanie, dodawanie nowych operacji, symulacja (przesuwanie i przeliczanie bez zapisu, udostępnianie)</td></tr>
<tr><td><b>TOURIST</b></td><td>tylko przeglądanie</td></tr>
</table>
<p>Część przycisków może być dodatkowo ukryta w tabeli „Poziomy dostępu” albo w profilu osobistym.</p>`],

  ['numery', 'Numer operacji, suboperacje i poziomy I–III', `
<p>Numer ma postać <b>RR/KKK.N</b> – komis, kropka i numer operacji, np. <code>25/803.1</code>. Komis jest częścią numeru (nie ma osobnej kolumny).</p>
<ul>
<li><code>25/803.2</code> – <b>operacja</b>,</li>
<li><code>25/803.2a</code>, <code>25/803.2b</code> – <b>suboperacje</b> (np. detale zespołu),</li>
<li><code>25/803.2ba</code> – <b>subsuboperacja</b> (np. operacja na detalu w gnieździe). Dwie litery to najwięcej.</li>
</ul>
<p>Rodzicem jest numer bez ostatniej litery. Dzieci wykonują się <b>po kolei</b> od startu rodzica.
Rodzic <b>bez daty startu i bez zależności</b> bierze start od pierwszego dziecka – razem z zależnościami tego dziecka (warunki rodzica – np. koniec poprzedniej w kolejności – przechodzą na pierwsze dziecko).
Tak samo rodzic <b>z zależnością</b>, jeśli potomek z łańcucha pierwszych dzieci (na dowolnym poziomie, np. 8 → 8a → 8aa) ma własną zależność albo datę: start wynika z potomka, a zależności rodzica są pomijane (okno „Skąd ten start” to pokazuje). Ręczna data startu rodzica zawsze obowiązuje.
Rodzic <b>zawsze kończy się z ostatnim dzieckiem</b> (także gdy ma wpisany własny czas); jego czas to suma (Σ).
Puste stanowisko, komis i klient dziedziczą się z rodzica.</p>
<p>Poziomy liczone są od dołu drzewa: <b>I</b> – operacje bez dzieci (praca na stanowiskach, najważniejszy poziom), <b>II</b> – węzły zbierające poziom I, <b>III</b> – węzły zbierające poziomy II i I.
Przyciski <b>III</b>, <b>II</b>, <b>I</b> na pasku chowają i pokazują całe poziomy (wciśnięty = widoczny). Strzałka ▾/▸ w kolumnie lp. zwija dzieci jednej operacji.</p>`],

  ['kolumny', 'Kolumny tabeli', `
<table>
<tr><th>Kolumna</th><th>Znaczenie</th></tr>
<tr><td>lp.</td><td>numer operacji (zmiana numeru przenosi operację razem z suboperacjami i poprawia powiązania)</td></tr>
<tr><td>Z1–Z4</td><td>poprzednicy – operacje, na których koniec ta czeka (pełne numery, także z innych komisów). Program nie pozwoli wpisać zależności, która tworzy pętlę.</td></tr>
<tr><td>Klient</td><td>klient (puste – jak u rodzica)</td></tr>
<tr><td>Opis operacji</td><td>nazwa operacji / elementu</td></tr>
<tr><td>Start zlec.</td><td><i>liczy program</i> – ręczny start albo koniec najpóźniejszego poprzednika</td></tr>
<tr><td>Start ręcznie</td><td>wpisz, gdy operacja ma się zacząć w konkretnym terminie – ale nie wcześniej niż koniec poprzedniej w kolejności liter (a, b, …) i start rodzica: chronologia liter jest stała, zmienia ją tylko zmiana litery (Konfigurator drzewa / Edycja gałęzi) albo przeciągnięcie na inny wiersz. Operacja bez czasu [h] przekazuje następnej swój start. Wpisz <b>=dziś()</b> (albo przycisk „=dziś()” w kalendarzu), a start będzie zawsze dzisiejszą datą – przelicza się sam każdego dnia (w komórce znak ƒ); wpisanie daty albo przesunięcie na wykresie kasuje formułę</td></tr>
<tr><td>Czas [h]</td><td>godziny pracy na stanowisku (np. 46 albo 7,5)</td></tr>
<tr><td>Koniec ręcznie</td><td>rzeczywisty koniec (wpisz po zakończeniu albo gdy termin jest stały)</td></tr>
<tr><td>Koniec zlec.</td><td><i>liczy program</i> – z godzin dostępnych na stanowisku dzień po dniu (doba od 6:00, zmiany z Grafiku)</td></tr>
<tr><td>Wysyłka pocz. (Q)</td><td>pierwotna data wysyłki – wpisywana raz i zostaje stała; zmienia się tylko „Wysyłka” (R), więc widać przesunięcie terminu. Nie jest dziedziczona</td></tr>
<tr><td>Wysyłka, Dostawa</td><td>terminy wysyłki i dostawy (znaczniki na wykresie). Puste – <b>dziedziczone po rodzicu</b> (najbliższym przodku z datą; na komputerze szarą kursywą); data wpisana u potomka obowiązuje jego potomków</td></tr>
<tr><td>Stat. (klucz)</td><td><i>liczy program</i> – klucz kolejności (zakończone, w horyzoncie, bez terminu)</td></tr>
<tr><td>Status</td><td><code>zak.</code> – operacja zakończona (pasek zielony)</td></tr>
<tr><td>Stan.</td><td>stanowisko (kolor paska); bez stanowiska operacja nie ma godzin pracy</td></tr>
</table>
<p>Kolumny „liczy program” są tylko do odczytu. Gdy start albo koniec się nie liczy (brak poprzednika, brak godzin w Grafiku, pętla) – komórka jest pusta, a przycisk błędów pokazuje przyczynę.</p>`],

  ['pasek', 'Pasek narzędzi', `
<table>
<tr><th>Przycisk</th><th>Działanie</th></tr>
<tr><td>III · II · I</td><td>pokaż / ukryj poziom drzewa</td></tr>
<tr><td>Σ</td><td>paski podsumowania komisów (tylko informacja – terminy, godziny, postęp; nie wpływają na liczenie)</td></tr>
<tr><td>pole z liczbą</td><td>przesunięcie początku osi względem dziś w dniach (np. −3 = trzy dni wstecz); kliknięcie otwiera suwak ±365 dni, pole daty z kalendarzem i przyciski −7 / −3 / Dziś / +7</td></tr>
<tr><td>☑ do + pole z liczbą</td><td><b>przedział od – do</b>: koniec przedziału w dniach od dziś (kliknięcie – dni, data z kalendarzem, +7 / +14 / +30 / +90 od początku). Zaznaczony checkbox ukrywa operacje spoza przedziału (od = początek osi) i kolumny osi po końcu; operacje bez żadnego terminu zostają widoczne. Odznaczony – harmonogram jak dotąd</td></tr>
<tr><td>☑ faktyczne h</td><td><b>faktyczne godziny pracy wg raportów</b> (karty pracy z modułu Raporty): pasek operacji ma kolor tylko tam, gdzie pracownicy pracowali na maszynie nad tym komisem, a w przerwach jest pusty (sama ramka). Wpisy z karty leżą od początku zmiany (I 6:00, II 14:00, III 22:00), kolejne operacje pracownika jedna po drugiej; zlecenie z karty = komis, maszyna = K_Wew pracownika albo kod ## (nazwy maszyn z ustawień Kierownika) → stanowisko. Praca poza planem operacji – odcinek wystający za ramkę. Dane do ostatniego dnia z kartą (najwyżej 92 dni wstecz), dalej pasek jak w planie; dymek paska podaje sumę godzin. Odznaczony – wygląd bez zmian</td></tr>
<tr><td>☑ wg grafiku</td><td><b>co będzie robione</b>: w dniach bez wpisów w raportach i archiwum pasek operacji pokazuje w kolorze zlecenia okna zmian miejsc pracy stanowiska z Grafiku (a od 6:00, b od 14:00, c od 22:00, tyle godzin, ile w kodzie) w terminie operacji; operatorzy z Grafiku. Dni z raportami – rzeczywista praca. Włącza też „faktyczne h”; to samo pole jest w oknie operacji (tabela: wykonane + plan)</td></tr>
<tr><td>📦 archiwum</td><td>faktyczne godziny także z <b>archiwum operacji</b> (Kierownik: miesiące przeniesione z Raportów i starsza historia; maszyna z kolumny K_Wew, kolejność w zmianie wg poz). Czytane tylko z <b>pamięci podręcznej</b> tego komputera (włącza też ☑ faktyczne h); pobranie z bazy – na żądanie użytkownika <b>GOD albo MASTER</b> modułu Kierownik (Kierownik → ⬇ Pobierz dane z bazy albo pytanie przy braku kopii). Kopia starsza niż tydzień – komunikat o aktualizacji (program sam nie pobiera). Dni z kartą w Raportach biorą się z Raportów</td></tr>
<tr><td>Widoki: kafelki, ＋ widok</td><td><b>moje widoki</b>: zapisane zestawy filtrów kolumn (kilka filtrów razem), sortowania i kolumn widocznych (podgląd – tryb oka). Klik w kafelek – zastosuj (aktywny na niebiesko), przeciąganie – kolejność kafelków, prawy przycisk – edycja: nazwa i kafelki „Kolumny: widok, filtr, sort” – klik lewy pokazuje / ukrywa kolumnę (podświetlona z 👁 = widoczna), klik prawy otwiera filtr i sortowanie kolumny (▲▼ sortowanie, lejek – filtr; Z1–Z4 osobno). Pod spodem „Kolejność filtrów i sortowania” – kafelki kolumn z filtrem / sortowaniem przesuwane myszą w poziomie (kolejność = pierwszeństwo sortowania); Kopiuj, Usuń. Ukrywanie operacji bez startu / zakończonych jest na pasku – widok go nie zmienia. „＋ widok” zapisuje bieżący stan tabeli. Zapisywane na tym komputerze</td></tr>
<tr><td>Ctrl+F</td><td>szukaj tekstu w tabeli (wszystkie kolumny): pasujące komórki na żółto, bieżąca na pomarańczowo; Enter – następna, Shift+Enter – poprzednia, Esc – zamknij. „ukryte: n” – pasujące operacje ukryte filtrem, poziomem, zwinięciem albo przedziałem</td></tr>
<tr><td>interwał</td><td>długość jednej kolumny osi: 1 h … miesiąc – działa jak powiększenie</td></tr>
<tr><td>✓ / ⚠ n / m</td><td>konflikty i błędy: zielony – brak, żółty – uwagi, czerwony – błędy (pętle, brak poprzednika, brak terminu…). Kliknięcie – lista z przejściem do operacji.</td></tr>
<tr><td>Symulacja</td><td>przesuwanie i zmiany na kopii danych – nic nie trafia do bazy (rozdział „Symulacja”)</td></tr>
<tr><td>↶</td><td>cofnij ostatnią zmianę (Ctrl+Z)</td></tr>
<tr><td>👁 oko</td><td>ukryj dane – zostają tylko wybrane kolumny i wykres; <b>prawy przycisk</b> na oku: co pokazywać</td></tr>
<tr><td>miotełka</td><td>wyczyść wszystkie filtry i sortowanie</td></tr>
<tr><td>＋</td><td>dodaj operację (tabela na kilka wierszy naraz)</td></tr>
<tr><td>Udostępnij</td><td>JPG, obraz do schowka, Excel, PDF albo wydruk – z wyborem tytułu, wierszy i poziomów</td></tr>
<tr><td>📂 MPP</td><td>przeglądarka plików MS Project (.mpp, .xml) – tylko podgląd, nic nie zapisuje w bazie</td></tr>
<tr><td>⚙</td><td>ustawienia (rozdział „Ustawienia”)</td></tr>
<tr><td>⟳</td><td>odśwież dane z bazy (w symulacji – wczytaj od nowa)</td></tr>
<tr><td style="white-space:nowrap"><span class="hh-i">i</span></td><td>ta instrukcja</td></tr>
</table>`],

  ['mysz', 'Mysz i klawiatura', `
<ul>
<li><b>Lewy przycisk</b> na wierszu (tabela albo wykres) – zaznacza linię: zielona ramka, suboperacje na pomarańczowo, subsuboperacje na żółto. Kliknięcie paska komisu podświetla wszystkie jego operacje.</li>
<li><b>Prawy przycisk</b> na wierszu albo pasku – okno <b>Operacja</b> (właściwości, „Edycja gałęzi…”, usuwanie).</li>
<li><b>Dwuklik</b> na pasku albo wierszu wykresu – <b>edytor gałęzi</b>: operacja z suboperacjami jako drzewo (numery, opisy, stanowiska, czasy, zależności, kolejność ↑ ↓ i przeciąganie, dodawanie i usuwanie dzieci).</li>
<li><b>Prawy przycisk na dniu osi</b> (nagłówek) – <b>informacje o dniu</b>: komisy z pracą w tym dniu, stanowiska z obsadą z Grafiku (zmiany a = I od 6:00, b = II od 14:00, c = III od 22:00) i zadania w dobie 6:00–6:00.</li>
<li>W tabeli jak w Excelu: strzałki, Enter, Tab, Home/End, PageUp/PageDown. <b>Pisanie</b> albo <b>F2</b> zaczyna edycję; dwuklik albo Alt+↓ – kalendarz albo lista poprzedników; <b>Delete</b> czyści komórkę; <b>Ctrl+C / Ctrl+V</b> kopiuje i wkleja wartość.</li>
</ul>`],

  ['filtry', 'Filtry i sortowanie', `
<p>Każdy nagłówek kolumny ma filtr jak w Excelu: lista wartości z wyszukiwaniem, sortowanie rosnąco/malejąco, a dla dat – zakres od–do. Filtry kilku kolumn się sumują, sortowanie może mieć kilka poziomów.</p>
<p>Kolumna <b>lp.</b> ma trzy sposoby filtrowania: po pełnym numerze, <b>po komisach</b> (RR/KKK) i <b>po numerach po kropce</b> (np. 2ba).</p>
<p>Miotełka na pasku czyści wszystkie filtry i sortowanie naraz. Ustawienia filtrów są zapamiętywane na tym komputerze.</p>`],

  ['edycja', 'Edycja i zapis zmian', `
<ol>
<li>Kliknij komórkę i wpisz wartość (daty np. <code>14.11.2026 14:00</code>, czas np. <code>7,5</code>).</li>
<li>Zmiany trafiają najpierw do <b>szkicu</b> – nad tabelą pojawia się niebieski pasek „✎ Niezapisane zmiany: n” (nowe, zmienione, usunięte). Terminy przeliczają się od razu, ale <b>baza jest nietknięta</b>.</li>
<li><b>💾 Zapisz zmiany…</b> pokazuje listę zmian i zapisuje je jednym zapisem – wtedy widzą je wszyscy. <b>Odrzuć</b> wraca do danych z bazy.</li>
</ol>
<p>Niezapisane zmiany oznacza też ⚠ przy przycisku Harmonogram w górnym pasku, a przy zamykaniu programu pojawi się przypomnienie.
Ostatnie zmiany cofa ↶ albo Ctrl+Z.</p>
<p><b>Dodawanie</b> (＋): kilka wierszy naraz – numer, klient, opis, stanowisko z kolorowej listy, czas, terminy. Powtórzone numery są blokowane.
<b>Zmiana numeru</b>: operacja bez dzieci może stać się suboperacją istniejącej (np. <code>25/803.5</code> → <code>25/803.4a</code>) i odwrotnie; program sprawdza, czy nie powstanie pętla.</p>`],

  ['przeciaganie', 'Przesuwanie operacji na wykresie', `
<ul>
<li>Przeciągnij pasek <b>w poziomie</b> – operacja wchodzi w kolejkę swojego stanowiska w nowym miejscu czasu.</li>
<li>Upuść na <b>wierszu innej operacji</b> – wstawia się przed nią (górna połowa wiersza) albo za nią (dolna); inne stanowisko = zmiana stanowiska.</li>
<li>Zależności Z1–Z4 przepinają się same (na niebiesko w podglądzie), a terminy wszystkich operacji przelicza program.</li>
<li>Operacje <b>zależne od przesuwanej</b> zachowują zależność i przesuwają się razem z nią. Wyjątek: przesunięcie za własną operację zależną (dałoby pętlę) – wtedy zależne czekają na poprzedników przesuniętej (komunikat po upuszczeniu).</li>
<li>Operacje z ręcznym startem i końcem stoją w miejscu (znak zakazu). Czerwona ramka z powodem – tam nie można upuścić. <b>Esc</b> – anuluj.</li>
<li>Kolejność dzieci zmienia się przeciąganiem w obrębie jednego rodzica (litery się zamieniają, powiązania poprawiają się same).</li>
<li><b>Strzałkami:</b> kliknij (na telefonie stuknij) pasek – zielona poświata i panel ze strzałkami. <b>← →</b> (albo <b>A D</b>, przyciski ◀ ▶) – co operację w kolejce stanowiska: przed poprzednią / za następną (miejsca, w które nie można wstawić, są pomijane), <b>↑ ↓</b> (<b>W S</b>, ▲ ▼) – przed operację w wierszu wyżej / za operację w wierszu niżej, jak upuszczenie na jej wierszu. Harmonogram przelicza się na żywo; <b>Enter</b> / ✓ Zapisz – zapis (zaznaczenie zostaje, można przesuwać dalej), <b>Esc</b> / Cofnij – powrót, drugi Esc albo ✕ – koniec zaznaczenia.</li>
</ul>`],

  ['bledy', 'Konflikty, pętle i ścieżki', `
<p>Program na bieżąco sprawdza harmonogram. Przycisk ✓ / ⚠ pokazuje liczbę błędów i uwag; lista prowadzi do komórki z problemem.</p>
<p>Kliknięcie konfliktu (albo operacji z konfliktem) rysuje <b>ścieżkę</b> na wykresie i wypisuje jej ogniwa na czerwonym pasku nad tabelą – np. pętlę zależności A → B → A. Kliknięcie ogniwa przenosi do operacji. Ścieżka znika, gdy problem zostanie rozwiązany.</p>
<p><b>Skąd ten start?</b> Prawy przycisk na operacji → okno „Operacja”, sekcja „Skąd ten start”: wszystkie warunki startu z datami (start ręczny, start rodzica, koniec poprzedniej w kolejności, końce zależności Z1–Z4), decydujący pogrubiony. Uwaga: suboperacja nie zaczyna się przed startem rodzica – jeśli rodzic (albo jego przodek) ma datę startu albo zależność późniejszą niż zależność dziecka, przykrywa ją; okno to pokazuje na czerwono. Rodzic bez ręcznej daty niczego nie przykrywa, gdy potomek ma własną zależność – start wynika z potomka.</p>
<p>Najczęstsze przyczyny braku terminu: poprzednik nie istnieje albo nie ma terminu, pętla zależności, brak stanowiska albo godzin, brak obsady stanowiska w Grafiku w danym okresie.</p>`],

  ['symulacja', 'Symulacja', `
<p><b>Symulacja</b> (od CLERIK) to praca na kopii danych z bazy: możesz przesuwać, zmieniać, dodawać i usuwać operacje, a terminy liczą się jak zwykle – ale <b>nic nie zapisuje się w bazie</b>.
Żółty pasek „⚠ SYMULACJA” przypomina o tym trybie; informuje też, gdy w bazie pojawiły się nowsze zmiany („Wczytaj od nowa z bazy”).</p>
<p>Wynik symulacji można wysłać przez <b>Udostępnij</b> (JPG, PDF, Excel). <b>Zakończ symulację</b> porzuca zmiany. Symulację można zacząć dopiero po zapisaniu albo odrzuceniu szkicu.</p>`],

  ['udostepnij', 'Udostępnianie i wydruk', `
<p><b>Udostępnij</b>: najpierw wybór tytułu, wierszy (jak na ekranie, wszystkie albo zaznaczona operacja z gałęzią) i poziomów, potem format:
JPG (skala 1–3×), obraz do schowka, Excel, PDF albo wydruk. Wygląd jest taki jak na ekranie (kolory stanowisk i komisów, paski).</p>`],

  ['ustawienia', 'Ustawienia (⚙)', `
<ul>
<li><b>Ukrywanie operacji</b>: „Ukryj operacje z pustą kolumną Start zlec.” i „Ukryj operacje zakończone (zak.)” – niezależnie od filtrów kolumn; lista ukrytych ustala się w chwili zaznaczenia (oraz przy ⟳ Odśwież i otwarciu modułu), więc zmiana dat czy statusu w trakcie pracy nie chowa ani nie pokazuje operacji; zapamiętywane na tym komputerze. Gdy coś jest ukryte, przycisk ⚙ ma pomarańczową ramkę.</li>
<li><b>Wygląd tabeli</b>: wysokość wiersza, szerokość kolumn dat, czcionka napisów na wykresie, napisy na paskach (zapamiętywane na tym komputerze).</li>
<li><b>Linie pod paskiem</b> (wykres PC, grubość 1–10 px w ustawieniach): <span style="color:#c90">żółta</span> – od dostawy do wysyłki; <span style="color:#00b050">zielona</span> – zapas od końca operacji do dostawy (gdy brak dostawy – do wysyłki); <span style="color:#f00">czerwona</span> – koniec operacji po wysyłce.</li>
<li><b>Potwierdzanie zmian</b>: okno z informacją przed zapisem komórki (można wyłączyć).</li>
<li><b>Podsumowanie komisów</b>: pokazywanie pasków Σ, ich położenie (na górze albo przy pierwszym wystąpieniu komisu), filtrowanie i sortowanie razem z operacjami.</li>
<li><b>Stanowiska</b> (GOD): kolory stanowisk, nowe stanowiska, „Domyślne” kolory.</li>
<li><b>Kolory komisów</b> (GOD): kolor, pogrubienie, kursywa, podkreślenie dla komisu (np. 25/803); pasek może mieć kolor komisu z wąskim paskiem koloru maszyny.</li>
<li><b>Święta</b>: wspólne z Grafikiem i Planem – w święta nie liczy się czas pracy.</li>
<li><b>Archiwum zakończonych</b> (GOD): przeniesienie zakończonych operacji do archiwum, przeglądanie i przywracanie.</li>
<li><b>Kopia całego harmonogramu</b> (GOD): eksport do pliku i import z pliku.</li>
</ul>`],

  ['telefon', 'Na telefonie (Android, iPhone)', `
<ul>
<li>Te same dane na żywo. Stuknięcie komórki – zaznaczenie i edycja w oknie; <b>długie przytrzymanie</b> – właściwości operacji; <b>dwukrotne stuknięcie</b> – edytor gałęzi; długie przytrzymanie nagłówka dnia – informacje o dniu.</li>
<li>Udostępnianie: JPG, Excel, PDF, wydruk – plik trafia do poczty, komunikatora albo Dysku.</li>
<li>Na telefonie nie ma linii zależności i odcinków dostawy na wykresie.</li>
</ul>`],

  ['porady', 'Dobre praktyki', `
<ul>
<li>Wpisuj <b>czas [h]</b> i <b>stanowisko</b> – bez nich program nie policzy końca.</li>
<li>Kolejność wyrażaj <b>zależnościami Z1–Z4</b> albo przeciąganiem, a nie ręcznym startem – ręczny start „zamraża” operację (przesunie się tylko, gdy poprzednia w kolejności liter skończy się później).</li>
<li><b>Koniec ręcznie</b> wpisuj po faktycznym zakończeniu, a w <b>Status</b> – <code>zak.</code>.</li>
<li>Większe zmiany planu sprawdź najpierw w <b>Symulacji</b>, a wynik wyślij przez Udostępnij.</li>
<li>Po serii zmian kliknij <b>💾 Zapisz zmiany…</b> – dopiero wtedy widzą je inni.</li>
<li>Gdy coś się nie zgadza – spójrz na przycisk ✓ / ⚠ i informacje o dniu (prawy przycisk na dniu osi).</li>
</ul>`],
];
