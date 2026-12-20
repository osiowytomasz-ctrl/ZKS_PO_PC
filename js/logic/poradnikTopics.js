/**
 * Poradnik CNC na ekranie Pomoc: grupy (kolor przycisku i tło) i zagadnienia – każde ma własny przycisk,
 * który otwiera web/poradnik-cnc.html#t=<id> (tylko ta karta). id = slug tytułu karty w HTML (test: poradnik-topics.test.js).
 * Ta sama lista na Androidzie: ui/help/PoradnikTopics.kt.
 */
export const PORADNIK_GROUPS = [
  { id: 'par', label: 'Parametry skrawania', color: '#1565c0', bg: '#e3f0fc' },
  { id: 'nar', label: 'Narzędzia i obróbka', color: '#00838f', bg: '#e0f5f7' },
  { id: 'geo', label: 'Geometria', color: '#2e7d32', bg: '#e6f4e7' },
  { id: 'gw', label: 'Gwinty', color: '#6a1b9a', bg: '#f2e7f6' },
  { id: 'tol', label: 'Tolerancje i chropowatość', color: '#ad1457', bg: '#fbe7ef' },
  { id: 'mat', label: 'Materiały', color: '#c62828', bg: '#fdeaea' },
  { id: 'prz', label: 'Przeliczniki', color: '#455a64', bg: '#eceff1' },
];

export const PORADNIK_TOPICS = [
  { id: 'predkosc-skrawania-obroty', cat: 'par', short: 'vc ↔ obroty' },
  { id: 'posuw-przy-frezowaniu', cat: 'par', short: 'Posuw frezowania fz / vf' },
  { id: 'toczenie-posuw-minutowy-i-czas', cat: 'par', short: 'Toczenie: posuw i czas' },
  { id: 'chropowatosc-z-posuwu-i-promienia-plytki', cat: 'par', short: 'Ra z posuwu i rε' },
  { id: 'pocienienie-wiora-frezowanie-bokiem-ae-d-2', cat: 'par', short: 'Pocienienie wióra' },
  { id: 'frez-kulisty-srednica-efektywna-i-grzbiety', cat: 'par', short: 'Frez kulisty – Deff' },
  { id: 'posuw-na-luku-interpolacja-kolowa', cat: 'par', short: 'Posuw na łuku' },
  { id: 'wydajnosc-i-moc-skrawania', cat: 'par', short: 'Moc i wydajność' },
  { id: 'wiercenie-posuw-czas-moc', cat: 'par', short: 'Wiercenie: posuw, moc' },
  { id: 'stala-predkosc-skrawania-g96-obroty-i-limit', cat: 'par', short: 'G96 – stała vc' },
  { id: 'kolejnosc-doboru-parametrow', cat: 'par', short: 'Kolejność doboru' },
  { id: 'problemy-przy-obrobce-przyczyny-i-rady', cat: 'nar', short: 'Problemy przy obróbce' },
  { id: 'frezowanie-wspolbiezne-i-przeciwbiezne', cat: 'nar', short: 'Współbieżne / przeciwbieżne' },
  { id: 'plytki-tokarskie-oznaczenie-iso-dekoder', cat: 'nar', short: 'Płytki ISO – dekoder' },
  { id: 'kat-przystawienia-i-grubosc-wiora', cat: 'nar', short: 'Kąt przystawienia' },
  { id: 'chlodzenie-i-smarowanie', cat: 'nar', short: 'Chłodzenie i smarowanie' },
  { id: 'stozki-morse-a-i-7-24', cat: 'nar', short: 'Stożki Morse / 7:24' },
  { id: 'trojkat-prostokatny', cat: 'geo', short: 'Trójkąt prostokątny' },
  { id: 'luk-cieciwa-strzalka-dlugosc', cat: 'geo', short: 'Łuk: cięciwa, strzałka' },
  { id: 'stozek-kat-zbieznosc-dlugosc', cat: 'geo', short: 'Stożek: kąt, zbieżność' },
  { id: 'promien-plytki-na-fazie-stozku-bez-g41-g42', cat: 'geo', short: 'rε na fazie / stożku' },
  { id: 'jaskolczy-ogon-pomiar-waleczkami', cat: 'geo', short: 'Jaskółczy ogon' },
  { id: 'punkty-na-okregu-bez-cyklu', cat: 'geo', short: 'Punkty na okręgu' },
  { id: 'okrag-przez-3-punkty', cat: 'geo', short: 'Okrąg z 3 punktów' },
  { id: 'gwintowanie-gwintownikiem', cat: 'gw', short: 'Gwintownik' },
  { id: 'toczenie-gwintu-metrycznego-glebokosci-przejsc', cat: 'gw', short: 'Toczenie gwintu – przejścia' },
  { id: 'pomiar-gwintu-metoda-trzech-waleczkow', cat: 'gw', short: 'Pomiar 3 wałeczkami' },
  { id: 'gwinty-metryczne-otwory-pod-gwint', cat: 'gw', short: 'Otwory pod gwint M' },
  { id: 'gwinty-rurowe-g-bsp-55', cat: 'gw', short: 'Gwinty rurowe G' },
  { id: 'pasowanie-iso-286-odchylki', cat: 'tol', short: 'Pasowanie ISO 286' },
  { id: 'klasy-tolerancji-it-m', cat: 'tol', short: 'Klasy IT' },
  { id: 'typowe-pasowania', cat: 'tol', short: 'Typowe pasowania' },
  { id: 'chropowatosc-porownanie', cat: 'tol', short: 'Chropowatość Ra / Rz' },
  { id: 'grupy-materialowe-iso-start-parametrow', cat: 'mat', short: 'Grupy ISO P M K N S H' },
  { id: 'twardosc-orientacyjne-przeliczenie', cat: 'mat', short: 'Twardość HRC / HB / HV' },
  { id: 'przeliczniki-jednostek', cat: 'prz', short: 'Jednostki mm / cal' },
  { id: 'f-na-fmm-os-obrotowa', cat: 'prz', short: 'F° na Fmm' },
];

/** Zagadnienia pogrupowane w kolejności grup. */
export const topicsByGroup = () => PORADNIK_GROUPS.map((g) => ({ ...g, topics: PORADNIK_TOPICS.filter((t) => t.cat === g.id) }));
