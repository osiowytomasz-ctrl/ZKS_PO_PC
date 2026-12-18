// Karta pracownika – wspólna dla całego programu (Grafik, Kompetencje, Plan): dane z Grafiku (stanowisko, urlopy, godziny, absencje)
// i z matrycy kompetencji (badania i BHP, uprawnienia z terminami, umiejętności, punkty). Otwierana wszędzie, gdzie jest nazwisko.
// Dane czytane z bazy przy otwarciu (gr_meta, gr_days roku, kp/main, config/main); część niedostępna dla poziomu użytkownika jest pomijana.
import { h, clear, modal } from '../ui.js';
import { firebase } from '../fb.js';
import * as F from '../logic/grafikFb.js';
import * as K from '../logic/competence.js';
import { stationList } from '../logic/harmModel.js';
import { api } from '../ui.js';
import { getMode } from '../migrationStore.js';
import { loadReg } from '../regStore.js';
import { loadZnEntries } from '../znStore.js';
import { getSnapshot } from '../snapStore.js';
import { pswtSnapshot } from '../pswtSnap.js';
import { REGISTERS, entriesFromSheet as zpFromSheet } from '../logic/regDb.js';
import { pswtLookup, computeZnValues } from '../logic/znDb.js';
import { parseZn, money } from '../logic/destroyed.js';
import { platesOf, plateYears, destroyedOf, usageTotals } from '../logic/personUsage.js';

const isoToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Osoba z listy Grafiku po identyfikatorze albo nazwisku (także skróconym „Nazwisko Imi” z Planu). */
export function findPerson(people, { id, name }) {
  const list = (people || []).filter((p) => p && !p.sep);
  if (id) { const p = list.find((x) => x.id === id); if (p) return p; }
  const n = norm(name); if (!n) return null;
  return list.find((x) => norm(x.name) === n) || list.find((x) => norm(x.name).startsWith(n)) || list.find((x) => n.startsWith(norm(x.name).split(' ')[0] + ' ') && norm(x.name).startsWith(n.slice(0, Math.max(4, n.length - 1)))) || null;
}

/** Sekcja kompetencji (badania i BHP, uprawnienia; umiejętności – skillsBlock) – do wstawienia w dowolne okno. [kp] – dokument kp/main. */
export function competenceBlock(kp, id) {
  const p = (kp && kp.people || {})[id];
  if (!kp) return h('p', { class: 'muted' }, 'Kompetencje: brak dostępu (MASTER lub GOD) albo brak danych.');
  if (!p) return h('p', { class: 'muted' }, 'Brak danych w matrycy kompetencji.');
  const t = isoToday(), defs = K.isNewPermDefs(kp.perms) ? kp.perms : K.PERM_TYPES;
  const row = (d) => {
    const pv = K.permOf(p, d.key), v = K.permValid(pv, d), lv = K.validLevel(v.iso, t, !!d.med), [bg, fg] = K.LEVEL_STYLE[lv] || ['', ''];
    return h('tr', {}, h('td', { class: 'left' }, d.name), h('td', { class: 'left' }, pv.nr || ''), h('td', {}, K.fmtPerm(pv.issued || '')),
      h('td', { style: { background: bg, color: fg, fontWeight: lv && lv !== 'green' ? 700 : 400, fontStyle: v.computed ? 'italic' : 'normal' } }, K.fmtPerm(v.iso) + (lv && lv !== 'green' ? ` – ${K.levelText(lv, !!d.med)}` : '')));
  };
  const types = [...K.MED_TYPES, ...defs.filter((d) => !K.isMedKey(d.key))].filter((d) => Object.keys(K.permOf(p, d.key)).length);
  return h('div', {},
    h('div', { class: 'row', style: { gap: '16px', flexWrap: 'wrap' } },
      ...[['Data zatrudnienia', K.fmtPerm(p.hired || '')]]
        .filter(([, v]) => v).map(([k, v]) => h('span', {}, h('span', { class: 'muted' }, k + ': '), h('b', {}, v)))),
    types.length ? h('table', { class: 't', style: { marginTop: '2px' } }, h('thead', {}, h('tr', {}, ...['Badania / uprawnienie', 'Nr', 'Wydano', 'Ważne do'].map((x) => h('th', {}, x)))), h('tbody', {}, ...types.map(row)))
      : h('p', { class: 'muted' }, 'Brak wpisanych badań i uprawnień.'),
    null);
}

/** Sekcja „Umiejętności”: punkty całościowe (suma poziom × waga) i umiejętności z poziomem > 0 (od największych punktów). [kp] – dokument kp/main. */
export function skillsBlock(kp, id) {
  if (!kp) return h('p', { class: 'muted' }, 'Umiejętności: brak dostępu (MASTER lub GOD) albo brak danych.');
  const p = (kp.people || {})[id], skills = kp.skills || [];
  if (!p) return h('p', { class: 'muted' }, 'Brak danych w matrycy kompetencji.');
  const sk = skills.map((s) => ({ s, v: Number((p.skills || {})[s.key]) || 0 })).filter((x) => x.v > 0).sort((a, b) => b.v * b.s.weight - a.v * a.s.weight);
  return h('div', {},
    h('div', {}, h('span', { class: 'muted' }, 'Punkty umiejętności (całościowe): '), h('b', {}, String(K.points(p, skills))), h('span', { class: 'muted' }, `  · umiejętności: ${sk.length} z ${skills.length}`)),
    sk.length ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '2px 4px', marginTop: '2px' } }, ...sk.map(({ s, v }) => h('span', { title: `waga ${s.weight} · punkty ${Math.round(v * s.weight * 100) / 100}`,
      style: { border: '1px solid #999', borderLeft: `8px solid ${s.color}`, padding: '0 6px', background: K.levelColor(v) || '#fff' } }, `${s.name}: ${v}%`)))
      : h('p', { class: 'muted' }, 'Brak wpisanych umiejętności.'));
}

/** Sekcja Grafiku (rok [year]): urlopy, godziny w miesiącach, absencje. [codes] – iso → kod. */
export function grafikBlock(p, codes, year) {
  const s = F.personSummary(p, codes || {}, year, isoToday()), ut = (p.ut || {})[year] || {};
  const red = (v) => (v < 0 ? { color: '#c00000' } : {});
  return h('div', {},
    h('div', { class: 'row', style: { gap: '14px', flexWrap: 'wrap' } },
      ...[['UT z ' + (Number(year) - 1), ut.prev || 0], ['UT ' + year, ut.cur || 0], ['Wykorzystane', s.used], ['w tym NŻ', s.nzByMonth.reduce((a, b) => a + b, 0)], ['Zaplanowane', s.future], ['Dostępny', s.available], ['Pozostało', s.remaining]]
        .map(([k, v]) => h('span', {}, h('span', { class: 'muted' }, k + ': '), h('b', { style: red(Number(v)) }, String(v))))),
    h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '14px', marginTop: '2px', flexWrap: 'wrap' } },
      h('table', { class: 't' }, h('thead', {}, h('tr', {}, ...['Miesiąc', 'UT', 'NŻ', 'Plan', 'Godziny', 'Narast.'].map((x) => h('th', {}, x)))),
        h('tbody', {}, ...F.MONTHS.map((mn, i) => h('tr', {}, h('td', { class: 'left' }, mn), h('td', { style: { background: s.monthPlanMet[i] ? '#ff9900' : '' } }, s.utByMonth[i] || ''), h('td', { title: 'Urlop na żądanie – dni w miesiącu' }, s.nzByMonth[i] || ''), h('td', {}, s.plan[i] || ''), h('td', {}, s.hoursByMonth[i] || ''), h('td', {}, s.hoursToMonth[i] || ''))))),
      absenceTable(s.absences)));
}

/**
 * Nagłówek karty: nazwisko (w kolorze stanowiska) i numer; pod nim miejsce · maszyna · komis (bez etykiet);
 * niżej „Stanowisko wg umowy” – opis najwyżej w 2 liniach (pełny w podpowiedzi).
 */
function headerBlock(p, kpp, stn, who) {
  const name = h('div', { class: 'row', style: { gap: '10px', alignItems: 'center' } },
    h('b', { style: { fontSize: '16px', padding: '0 8px', background: stn ? stn.bg : '', color: stn ? stn.color : '' } }, p ? p.name : (who.name || who.id || '?')),
    p ? (p.nr ? h('b', {}, p.nr) : null) : h('span', { class: 'err' }, 'nie znaleziono w Grafiku'));
  const info = [p && p.place, kpp && kpp.machine, kpp && kpp.komis].filter(Boolean);
  return h('div', { style: { marginBottom: '2px' } }, name,
    info.length ? h('div', {}, ...info.flatMap((v, i) => [i ? h('span', { class: 'muted' }, ' · ') : '', h('b', {}, v)])) : null,
    kpp && kpp.position ? h('div', {}, h('div', { class: 'muted' }, 'Stanowisko wg umowy:'),
      h('b', { title: kpp.position, style: { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', maxWidth: '520px' } }, kpp.position)) : null);
}

/** Tylko absencje wykorzystane przez pracownika (liczba > 0), w kolorach Grafiku. */
function absenceTable(abs) {
  const used = F.ABSENCES.filter(([k]) => k !== 'NŻ' && (abs || {})[k] > 0);   // NŻ jest przy urlopach
  if (!used.length) return h('p', { class: 'muted' }, 'Brak absencji.');
  return h('table', { class: 't' }, h('thead', {}, h('tr', {}, h('th', {}, 'Absencja'), h('th', {}, 'Dni'))),
    h('tbody', {}, ...used.map(([k, label]) => { const st = F.absenceStyle(k); return h('tr', {}, h('td', { class: 'left', style: { background: st.bg, color: st.color } }, `${label} (${k})`), h('td', {}, abs[k])); })));
}

/** Dane narzędziowni do karty: wpisy ZP, wiersze karty ZN (parseZn) i wyszukiwanie w PSWT – wg trybu rejestru (arkusz / baza). Błąd części – pusta lista i uwaga. */
async function loadToolUsage() {
  const notes = [];
  let lookup = () => null;
  try { const snap = await pswtSnapshot(); lookup = pswtLookup(snap && snap.data); } catch { notes.push('PSWT niedostępne – bez firmy i opisu płytek'); }
  const zpP = (async () => {
    try {
      if ((await getMode('zp')) === 'sheet') { const d = await api('baseSheet', ['ZP'], { timeoutMs: 300000 }); return zpFromSheet(REGISTERS.zp, d.values || []); }
      return await loadReg('zp');
    } catch (e) { notes.push('ZP: ' + (e.code === 'permission-denied' ? 'brak uprawnień' : e.message || e)); return []; }
  })();
  const znP = (async () => {
    try {
      if ((await getMode('zn')) === 'sheet') { const snap = await getSnapshot('zn'); return parseZn((snap && snap.data && snap.data.values) || []); }
      return parseZn(computeZnValues(await loadZnEntries(), lookup));
    } catch (e) { notes.push('ZN: ' + (e.code === 'permission-denied' ? 'brak uprawnień' : e.message || e)); return []; }
  })();
  const [zp, zn] = await Promise.all([zpP, znP]);
  return { zp, zn, lookup, notes };
}

const plDay = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(iso || '') ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
const numPl = (n) => String(Math.round((Number(n) || 0) * 1000) / 1000).replace('.', ',');

/** Sekcja „Narzędzia”: zużycie płytek i części (ZP, wybór roku) oraz narzędzia zniszczone (ZN) pracownika [name]. */
export function toolUsageBlock(name) {
  const box = h('div', {}, h('p', { class: 'muted' }, 'Wczytywanie zużycia płytek i zniszczeń…'));
  loadToolUsage().then(({ zp, zn, lookup, notes }) => {
    const years = plateYears(zp, name), destroyed = destroyedOf(zn, name);
    let year = '';
    const plBox = h('div', {});
    const paint = () => {
      const pl = platesOf(zp, name, lookup, year), t = usageTotals(pl, destroyed);
      clear(plBox).append(pl.length ? h('table', { class: 't' },
        h('thead', {}, h('tr', {}, ...['Symbol płytki / części', 'Firma', 'Opis', 'Pobrano [szt.]', 'Pobrań', 'Pierwsze', 'Ostatnie'].map((x) => h('th', {}, x)))),
        h('tbody', {}, ...pl.map((g) => h('tr', {}, h('td', { class: 'left', style: { fontWeight: 600 } }, g.code), h('td', { class: 'left' }, g.firma), h('td', { class: 'left', style: { maxWidth: '260px', whiteSpace: 'normal' } }, g.opis),
          h('td', {}, numPl(g.qty)), h('td', {}, String(g.n)), h('td', {}, plDay(g.first)), h('td', {}, plDay(g.last))))),
        h('tfoot', {}, h('tr', {}, h('td', { class: 'left', style: { fontWeight: 700 } }, `Razem (${t.kinds} symb.)`), h('td', {}), h('td', {}), h('td', { style: { fontWeight: 700 } }, numPl(t.plates)), h('td', { style: { fontWeight: 700 } }, String(pl.reduce((a, g) => a + g.n, 0))), h('td', {}), h('td', {}))))
        : h('p', { class: 'muted' }, year ? `Brak pobrań płytek i części w ${year}.` : 'Brak pobrań płytek i części (rejestr ZP).'));
    };
    const yearSel = h('select', { style: { padding: '2px' }, onchange: () => { year = yearSel.value; paint(); } }, h('option', { value: '' }, 'wszystkie lata'), ...years.map((y) => h('option', { value: y }, y)));
    paint();
    const tz = usageTotals([], destroyed);
    clear(box).append(
      h('div', { class: 'row', style: { gap: '8px', alignItems: 'center' } }, h('b', {}, 'Zużycie płytek i części (ZP)'), years.length ? yearSel : null), plBox,
      h('div', { style: { marginTop: '6px' } }, h('b', {}, 'Zniszczone narzędzia (ZN)'), destroyed.length ? h('span', { class: 'muted' }, `  · wpisów: ${tz.destroyed}, straty: ${money(tz.loss)}`) : null),
      destroyed.length ? h('table', { class: 't' },
        h('thead', {}, h('tr', {}, ...['Nr narz.', 'Opis narzędzia', 'Firma', '% zniszcz.', 'Data', 'Kwota strat', 'Opis zniszczeń', 'Przyczyna'].map((x) => h('th', {}, x)))),
        h('tbody', {}, ...destroyed.map((r) => h('tr', {}, h('td', { class: 'left', style: { fontWeight: 600 } }, r.code), h('td', { class: 'left', style: { maxWidth: '220px', whiteSpace: 'normal' } }, r.opis), h('td', { class: 'left' }, r.firma),
          h('td', {}, r.pct == null ? '' : Math.round(r.pct * 10) / 10 + '%'), h('td', {}, r.date), h('td', { style: { textAlign: 'right' } }, money(r.loss)),
          h('td', { class: 'left', style: { maxWidth: '220px', whiteSpace: 'normal' } }, r.damage), h('td', { class: 'left', style: { maxWidth: '200px', whiteSpace: 'normal' } }, r.cause))))) : h('p', { class: 'muted' }, 'Brak wpisów w karcie ZN.'),
      notes.length ? h('p', { class: 'muted', style: { fontSize: '11px' } }, notes.join(' · ')) : null);
  }).catch((e) => { clear(box).append(h('p', { class: 'err' }, 'Nie wczytano danych narzędziowni: ' + (e.message || e))); });
  return box;
}

/**
 * Karta pracownika z bazy: [who] = {id} albo {name}; [access] – poziom Grafiku (summary – urlopy i godziny). [extra] – przyciski dodatkowe.
 */
export async function openPersonCard(who, { access = { summary: true }, extra = [] } = {}) {
  const body = h('div', { class: 'pcard' }, h('p', { class: 'muted' }, 'Wczytywanie karty pracownika…'));
  const m = modal('Karta pracownika', h('div', {}, body, h('div', { class: 'actions' }, ...extra.map(([label, fn]) => h('button', { class: 'btn', onclick: () => { m.close(); fn(); } }, label)),
    h('button', { class: 'btn primary', onclick: () => m.close() }, 'Zamknij'))), { wide: true });
  try {
    const { sdk, db } = await firebase();
    const one = async (c, d) => { try { const s = await sdk.getDoc(sdk.doc(db, c, d)); return s.exists() ? s.data() : null; } catch { return null; } };
    const [meta, kp, cfg] = await Promise.all([one('gr_meta', 'main'), one('kp', 'main'), one('config', 'main')]);
    const p = findPerson(meta && meta.people, who);
    const id = p ? p.id : who.id;
    const year = String(new Date().getFullYear());
    clear(body);
    const stn = p ? F.placeStation(p.place, stationList(cfg)) : null;
    body.append(headerBlock(p, (kp && kp.people || {})[id], stn, who));
    if (p && access.summary) {
      const months = F.monthsBetween(`${year}-01-01`, `${year}-12-31`);
      const docs = await Promise.all(months.map((mk) => one('gr_days', mk)));
      const codes = {};
      months.forEach((mk, i) => { const d = docs[i]; for (const [dd, v] of Object.entries(((d && d.c) || {})[p.id] || {})) codes[`${mk}-${dd}`] = v; });
      body.append(h('h4', { style: { margin: '4px 0 2px' } }, `Grafik ${year}`), grafikBlock(p, codes, year));
    }
    body.append(h('h4', { style: { margin: '4px 0 2px' } }, 'Kompetencje'), competenceBlock(kp, id));
    body.append(h('h4', { style: { margin: '6px 0 2px' } }, 'Umiejętności'), skillsBlock(kp, id));
    if (p) body.append(h('h4', { style: { margin: '6px 0 2px' } }, 'Narzędzia: zużycie i zniszczenia'), toolUsageBlock(p.name));
  } catch (e) { clear(body); body.append(h('p', { class: 'err' }, 'Nie wczytano karty: ' + (e.message || e))); }
  return m;
}
