/**
 * ANL-01/02: analytics count every occurrence of a series, skip cancelled events,
 * and bucket by APP_TIMEZONE (not UTC). Run with TZ=UTC and TZ=Asia/Ho_Chi_Minh.
 */
import { computeAdvancedAnalytics, isoWeekOf } from '../src/utils/analytics';
import { expandRecurringEvents } from '../src/config/recurrenceHelper';

const VN = 'Asia/Ho_Chi_Minh';

describe('isoWeekOf', () => {
  it('matches ISO 8601 at year boundaries', () => {
    expect(isoWeekOf(2026, 1, 1)).toEqual({ year: 2026, week: 1 }); // Thursday
    expect(isoWeekOf(2027, 1, 1)).toEqual({ year: 2026, week: 53 }); // Friday → last week of 2026
    expect(isoWeekOf(2026, 10, 19)).toEqual({ year: 2026, week: 43 });
  });
});

describe('computeAdvancedAnalytics (ANL-01, ANL-02)', () => {
  it('a daily series counts once per day, not once in total', () => {
    const series: any = {
      _id: 's', category: 'Học tập', status: 'pending',
      startTime: new Date('2026-10-19T02:00:00Z'), endTime: new Date('2026-10-19T03:00:00Z'), // 09:00-10:00 VN
      recurrence: { type: 'daily', interval: 1, count: 7 },
    };
    const occ = expandRecurringEvents([series], new Date('2026-10-01T00:00:00Z'), new Date('2026-11-01T00:00:00Z'));
    const r = computeAdvancedAnalytics(occ, VN);
    expect(r.completionTrend).toHaveLength(1); // Mon 19 .. Sun 25 = ISO week 43
    expect(r.completionTrend[0]).toMatchObject({ week: 43, totalCount: 7, totalHours: 7 });
    expect(r.categoryDistribution).toEqual([{ _id: { year: 2026, week: 43, category: 'Học tập' }, hours: 7 }]);
  });

  it('cancelled events add no hours; completion rate uses the rest', () => {
    const base = { category: 'Làm việc', startTime: '2026-10-20T02:00:00Z', endTime: '2026-10-20T04:00:00Z' };
    const r = computeAdvancedAnalytics([
      { ...base, status: 'completed' },
      { ...base, status: 'pending' },
      { ...base, status: 'cancelled' },
    ], VN);
    expect(r.completionTrend[0]).toMatchObject({ totalCount: 2, completedCount: 1, completionRate: 50, totalHours: 4 });
  });

  it('heatmap uses Vietnam weekday/hour, not UTC', () => {
    // Monday 06:00 VN = Sunday 23:00 UTC
    const r = computeAdvancedAnalytics([
      { startTime: '2026-10-18T23:00:00Z', endTime: '2026-10-19T00:00:00Z', status: 'pending' },
    ], VN);
    expect(r.heatmapData).toEqual([{ _id: { dayOfWeek: 2, hour: 6 }, count: 1, totalHours: 1 }]); // 2 = Monday
    expect(r.completionTrend[0].week).toBe(43); // VN Monday is in week 43, UTC Sunday would be 42
  });
});
