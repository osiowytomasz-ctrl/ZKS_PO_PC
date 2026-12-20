import { h, clear } from '../ui.js';
import { MENU } from '../logic/mistrz.js';
import { fine } from '../logic/accessOverlay.js';
import { contrastColor } from '../logic/common.js';

/** Styl przycisku w kolorze grupy menu Mistrza: tło, kontrastowy tekst (czarny/biały), ciemniejsza ramka. */
export const groupBtnStyle = (color) => (color ? { background: color, color: contrastColor(color), borderColor: 'rgba(0,0,0,.45)' } : {});

/** Zakładka rejestru Mistrza [key] widoczna (tabela uprawnień: „mistrz.tab.<key>” – domyślnie DZIEDZICZ jak moduł Mistrz). */
export function mistrzTabOn(ctx, key) {
  const a = ctx.acc ? ctx.acc('mistrz') : (ctx.grafikAcc ? ctx.grafikAcc() : { cells: false });
  return fine('mistrz.tab.' + key, a.level, a.cells, 'view');
}

const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* bez pamięci przeglądarki */ } };

/**
 * Przyciski główne modułu Mistrz w drugim rzędzie nagłówka (ctx.nav2): Raporty | Dane Pracowników | Rejestr KTK | Rejestr Detali | Archiwa.
 * [active] – klucz wybranej grupy ('dane' w module Kompetencje); wybrana ma zieloną poświatę. [onGroup](g, tab) – wybór grupy z zakładkami
 * (w Mistrzu: odświeżenie widoku; w Kompetencjach: przejście do Mistrza). Dane Pracowników otwierają moduł Kompetencje (tylko przy prawie).
 */
export function drawMistrzNav(ctx, active, onGroup) {
  const nav = ctx.nav2; if (!nav) return;
  clear(nav);
  const canDane = ctx.acc ? !!ctx.acc('kompetencje').competence : (ctx.grafikAcc ? !!ctx.grafikAcc().competence : false);
  for (const g of MENU) {
    if (g.module === 'kompetencje' && !canDane) continue;
    if (g.module === 'raporty' && !(ctx.acc ? ctx.acc('mistrz').raporty : false)) continue;
    if (g.tabs && !g.tabs.some(([k]) => mistrzTabOn(ctx, k))) continue;   // grupa bez żadnej dostępnej zakładki
    nav.append(h('button', { class: 'btn small' + (g.key === active ? ' glow' : ''), style: groupBtnStyle(g.color), title: g.module === 'raporty' ? 'Raporty: obstawa, karty pracy, zestawienie, zezwolenia' : g.module ? 'Dane pracowników, kompetencje i uprawnienia' : g.label,
      onclick: () => {
        if (g.module) return g.key === active ? null : ctx.go(g.module);
        const last = lsGet('mp.tab.' + g.key, g.tabs[0][0]);
        const ok = g.tabs.filter(([k]) => mistrzTabOn(ctx, k));
        const tab = ok.some(([k]) => k === last) ? last : ok[0][0];
        lsSet('mp.tab', tab);
        onGroup(g, tab);
      } }, g.label));
  }
}
