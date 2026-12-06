// Zużycie Firebase (tylko GOD): odczyty / zapisy / usunięcia Firestore policzone przez programy (fb_usage, logic/fbCount.js) – czyste funkcje do widoku.
// To samo na Androidzie: ui/settings/FbUsageLogic.kt. Testy: test/fbUsage.test.js.

/** Darmowy limit dzienny Firestore (plan Spark). */
export const LIMITS = { r: 50000, w: 20000, x: 20000 };

export const KINDS = [
  { key: 'r', label: 'Odczyty' },
  { key: 'w', label: 'Zapisy' },
  { key: 'x', label: 'Usunięcia' },
];

/** Stopień wykorzystania limitu: ok (< 70%), warn (70–100%), over (> 100%). */
export function levelOf(v, limit) {
  if (!limit) return 'ok';
  const p = Number(v || 0) / limit;
  return p > 1 ? 'over' : p >= 0.7 ? 'warn' : 'ok';
}
export const LEVEL_COLOR = { ok: '#2e7d32', warn: '#ef6c00', over: '#c62828' };

/** Procent limitu (zaokrąglony). */
export const pct = (v, limit) => (limit ? Math.round((Number(v || 0) / limit) * 100) : 0);

/** 12345 → „12 345”. */
export const fmtNum = (n) => String(Math.round(Number(n || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** „rrrr-mm-dd” → „dd.mm”. */
export const shortDay = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(String(iso || '')) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}` : String(iso || ''));

/**
 * Podsumowanie odpowiedzi serwera: dziś (ostatnia doba), suma i średnia z okresu, najwięcej w dobie, liczba dób z przekroczonym limitem.
 * { today, total, avg, peak: { r: { day, v }, … }, overDays: { r, w, x } }
 */
export function summary(data) {
  const days = (data && data.days) || [], lim = (data && data.limits) || {};
  const today = days[days.length - 1] || { day: '', r: 0, w: 0, x: 0 };
  const total = {}, avg = {}, peak = {}, overDays = {};
  for (const { key } of KINDS) {
    total[key] = days.reduce((a, d) => a + Number(d[key] || 0), 0);
    avg[key] = days.length ? Math.round(total[key] / days.length) : 0;
    peak[key] = days.reduce((b, d) => (Number(d[key] || 0) > b.v ? { day: d.day, v: Number(d[key] || 0) } : b), { day: '', v: 0 });
    overDays[key] = days.filter((d) => lim[key] && Number(d[key] || 0) > lim[key]).length;
  }
  return { today, total, avg, peak, overDays };
}
