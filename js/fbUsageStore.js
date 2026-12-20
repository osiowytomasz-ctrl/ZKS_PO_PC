// Zużycie Firebase (GOD): sumy operacji zapisane przez programy w fb_usage/{doba} (logic/fbCount.js) – odczyt ostatnich dób.
import { firebase, flushUsage } from './fb.js';
import { ptDay, addDays, aggregateDay, aggregatePeriod, resetHourPl } from './logic/fbCount.js';
import { LIMITS } from './logic/fbUsage.js';

/** Ostatnie [n] dób (od najstarszej): { days: [aggregateDay], period: aggregatePeriod, limits, resetPl }. Najpierw zapisuje sumy tej sesji. */
export async function loadUsage(n) {
  await flushUsage();
  const { sdk, db } = await firebase();
  const today = ptDay(), keys = Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));
  const snaps = await Promise.all(keys.map((k) => sdk.getDoc(sdk.doc(db, 'fb_usage', k))));
  const days = keys.map((k, i) => aggregateDay(k, snaps[i].exists() ? snaps[i].data() : null));
  return { days, period: aggregatePeriod(days), limits: LIMITS, resetPl: resetHourPl(addDays(today, 1)) };
}
