// Świąteczne efekty (vendor/swieta.js – gotowa biblioteka, nie zmieniać): tylko pogoda ze śniegiem (zaspy na przyciskach i na dole okna,
// zawieje, wiry), zamarzanie przycisków (szron i sople, gdy długo nikt ich nie rusza – najechanie / kliknięcie rozmraża) i postacie chodzące
// po ekranie (Mikołaje, renifery, zaprzęg – także po komórkach tabel). Bez lampek – wygląd i działanie
// programu bez zmian. Poziom wybiera użytkownik przyciskiem ❄ (zapamiętany w localStorage „swieta.poziom”).
// Sezon: od 1 grudnia do 6 stycznia; poza nim biblioteka się nie uruchamia.
// Wygaszacz: śnieg, szron, sople i zaspy (rosnące bez końca) po 10 s bezczynności – czas zmienia użytkownik w panelu ❄ (localStorage „swieta.wygaszacz”).
// Kliknięcie (przycisk, tabela), przewinięcie albo klawisz: lód, szron i śnieg znikają ze wszystkich tabel i przycisków, śnieg przestaje padać; postacie zostają.
// Polowanie: kliknięcie Mikołaja (10 pkt – rzuca prezentami przez 5 s), renifera (5 pkt – odlatuje z dymem), renifera w locie (15 pkt) – ranking na Tablicy (swietaRankStore.js).
(function () {
  var d = new Date(), m = d.getMonth() + 1, day = d.getDate();
  var season = m === 12 || (m === 1 && day <= 6);
  window.SWIETA_CONFIG = season ? {
    level: 'szlachcic',
    // przyciski w tabelach (dużo małych przycisków w siatkach), okna dialogowe i komunikator bez śniegu
    exclude: '.swieta-off, table, .overlay, .presence-panel, .bell-menu',
    ui: { position: 'bottom-left' },
    // komórki wszystkich tabel (także w okienkach), siatki Harmonogramu ([data-ckey]) i pól Tablicy (.swieta-cells: ogłoszenia, zdarzenia – pole i każdy wiersz): Mikołaje i renifery chodzą po nich i wychylają się
    // zza nich (każdy poziom); śnieg na każdej poziomej linii (zasypuje litery), szron przy krawędziach i drobne sople – poziom Bóg
    cells: { selector: 'td, th, [data-ckey], .swieta-cells, .swieta-cells > *', exclude: '.swieta-off, .presence-panel, .bell-menu' },
    // override wygrywa z poziomem użytkownika: lampki zawsze wyłączone (lód wg poziomu – od Mieszczanina)
    override: { lights: { enabled: false } }
  } : false;
})();
