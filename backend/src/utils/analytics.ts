/**
 * Advanced analytics computed from expanded occurrences (ANL-01, ANL-02).
 * Mongo date operators work in UTC and see a recurring series as one document, so
 * the numbers are computed here instead: every occurrence counts, cancelled ones
 * don't, and weeks / weekdays / hours are those of APP_TIMEZONE.
 * Output keeps the shape of the previous aggregation pipeline.
 */
import { getDefaultTimezone, getZonedParts } from './timezone';

const HOUR_MS = 3600000;
const round1 = (n: number) => Math.round(n * 10) / 10;

/** ISO 8601 week number + week-year of a calendar date. */
export const isoWeekOf = (year: number, month: number, day: number) => {
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayNum = date.getUTCDay() || 7; // Mon=1..Sun=7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum); // Thursday of this week
  const isoYear = date.getUTCFullYear();
  const week = Math.ceil(((date.getTime() - Date.UTC(isoYear, 0, 1)) / 86400000 + 1) / 7);
  return { year: isoYear, week };
};

interface Occurrence {
  startTime: Date | string;
  endTime: Date | string;
  category?: string;
  status?: string;
}

export const computeAdvancedAnalytics = (occurrences: Occurrence[], timeZone: string = getDefaultTimezone()) => {
  const byCategory = new Map<string, { _id: { year: number; week: number; category: string }; hours: number }>();
  const byWeek = new Map<string, { year: number; week: number; totalHours: number; totalCount: number; completedCount: number }>();
  const heat = new Map<string, { _id: { dayOfWeek: number; hour: number }; count: number; totalHours: number }>();

  for (const occ of occurrences) {
    if (occ.status === 'cancelled') continue;
    const start = new Date(occ.startTime);
    const hours = Math.max(0, (new Date(occ.endTime).getTime() - start.getTime()) / HOUR_MS);
    const p = getZonedParts(start, timeZone);
    const { year, week } = isoWeekOf(p.year, p.month, p.day);
    const category = occ.category || 'Khác';

    const catKey = `${year}-${week}-${category}`;
    const cat = byCategory.get(catKey) || { _id: { year, week, category }, hours: 0 };
    cat.hours += hours;
    byCategory.set(catKey, cat);

    const weekKey = `${year}-${week}`;
    const w = byWeek.get(weekKey) || { year, week, totalHours: 0, totalCount: 0, completedCount: 0 };
    w.totalHours += hours;
    w.totalCount += 1;
    if (occ.status === 'completed') w.completedCount += 1;
    byWeek.set(weekKey, w);

    const dayOfWeek = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay() + 1; // 1=Sun..7=Sat (as $dayOfWeek)
    const heatKey = `${dayOfWeek}-${p.hour}`;
    const h = heat.get(heatKey) || { _id: { dayOfWeek, hour: p.hour }, count: 0, totalHours: 0 };
    h.count += 1;
    h.totalHours += hours;
    heat.set(heatKey, h);
  }

  const byYearWeek = (a: { year: number; week: number }, b: { year: number; week: number }) =>
    a.year - b.year || a.week - b.week;

  return {
    categoryDistribution: [...byCategory.values()]
      .sort((a, b) => byYearWeek(a._id, b._id))
      .map((c) => ({ ...c, hours: round1(c.hours) })),
    completionTrend: [...byWeek.values()].sort(byYearWeek).map((w) => ({
      _id: { year: w.year, week: w.week },
      week: w.week,
      year: w.year,
      totalHours: round1(w.totalHours),
      totalCount: w.totalCount,
      completedCount: w.completedCount,
      completionRate: w.totalCount === 0 ? 0 : round1((w.completedCount / w.totalCount) * 100),
    })),
    heatmapData: [...heat.values()]
      .sort((a, b) => a._id.dayOfWeek - b._id.dayOfWeek || a._id.hour - b._id.hour)
      .map((h) => ({ ...h, totalHours: round1(h.totalHours) })),
  };
};
