import { expandRecurringEvents } from '../src/config/recurrenceHelper';
import { toZonedDateKey, getZonedParts } from '../src/utils/timezone';

/**
 * Results must not depend on the server's TZ. Run with both:
 *   TZ=UTC npx jest recurrenceTimezone
 *   TZ=Asia/Ho_Chi_Minh npx jest recurrenceTimezone
 */
const VN = 'Asia/Ho_Chi_Minh';

const localKeys = (events: any[], tz = VN) => events.map((e) => toZonedDateKey(new Date(e.startTime), tz));
const localWeekday = (iso: string, tz = VN) => new Date(`${toZonedDateKey(new Date(iso), tz)}T00:00:00Z`).getUTCDay();
const localHourMinute = (iso: string, tz = VN) => {
  const p = getZonedParts(new Date(iso), tz);
  return `${p.hour}:${p.minute}`;
};

describe('recurrenceHelper - timezone correctness (REC-01)', () => {
  const rangeStart = new Date('2026-06-30T17:00:00.000Z'); // 01/07/2026 00:00 VN
  const rangeEnd = new Date('2026-07-31T16:59:59.999Z'); // 31/07/2026 23:59 VN

  it('weekly Monday 09:00 VN stays on Monday 09:00 VN', () => {
    const event: any = {
      _id: 'mon9',
      startTime: '2026-07-06T02:00:00.000Z', // Mon 06/07/2026 09:00 VN
      endTime: '2026-07-06T03:30:00.000Z',
      recurrence: { type: 'weekly', interval: 1, daysOfWeek: [1] },
    };
    const expanded = expandRecurringEvents([event], rangeStart, rangeEnd);
    expect(localKeys(expanded)).toEqual(['2026-07-06', '2026-07-13', '2026-07-20', '2026-07-27']);
    expanded.forEach((e) => {
      expect(localWeekday(e.startTime)).toBe(1);
      expect(localHourMinute(e.startTime)).toBe('9:0');
      expect(new Date(e.endTime).getTime() - new Date(e.startTime).getTime()).toBe(90 * 60 * 1000);
    });
  });

  it('weekly Monday 06:00 VN (Sunday in UTC) stays on Monday VN', () => {
    const event: any = {
      _id: 'mon6',
      startTime: '2026-07-05T23:00:00.000Z', // Mon 06/07/2026 06:00 VN = Sun 23:00 UTC
      endTime: '2026-07-06T00:00:00.000Z',
      recurrence: { type: 'weekly', interval: 1, daysOfWeek: [1] },
    };
    const expanded = expandRecurringEvents([event], rangeStart, rangeEnd);
    expect(localKeys(expanded)).toEqual(['2026-07-06', '2026-07-13', '2026-07-20', '2026-07-27']);
    expanded.forEach((e) => expect(localHourMinute(e.startTime)).toBe('6:0'));
  });

  it('weekly Mon/Wed/Fri every 2 weeks picks the right local days', () => {
    const event: any = {
      _id: 'mwf2',
      startTime: '2026-07-01T01:00:00.000Z', // Wed 01/07/2026 08:00 VN
      endTime: '2026-07-01T02:00:00.000Z',
      recurrence: { type: 'weekly', interval: 2, daysOfWeek: [1, 3, 5] },
    };
    const expanded = expandRecurringEvents([event], rangeStart, rangeEnd);
    // Active weeks: 28/06–04/07, 12/07–18/07, 26/07–01/08
    expect(localKeys(expanded)).toEqual([
      '2026-07-01', '2026-07-03',
      '2026-07-13', '2026-07-15', '2026-07-17',
      '2026-07-27', '2026-07-29', '2026-07-31',
    ]);
  });

  it('weekly with count started long ago still honours count after fast-forward', () => {
    const event: any = {
      _id: 'oldCount',
      startTime: '2026-05-04T02:00:00.000Z', // Mon 04/05/2026 09:00 VN
      endTime: '2026-05-04T03:00:00.000Z',
      recurrence: { type: 'weekly', interval: 1, daysOfWeek: [1, 4], count: 20 },
    };
    // 20 occurrences Mon+Thu from 04/05 → last one is Thu 09/07/2026
    const expanded = expandRecurringEvents([event], rangeStart, rangeEnd);
    expect(localKeys(expanded)).toEqual(['2026-07-02', '2026-07-06', '2026-07-09']);
  });

  it('skips an exception stored as the occurrence instant', () => {
    const event: any = {
      _id: 'exc',
      startTime: '2026-07-05T23:00:00.000Z', // Mon 06:00 VN
      endTime: '2026-07-06T00:00:00.000Z',
      recurrence: { type: 'weekly', interval: 1, daysOfWeek: [1], exceptions: ['2026-07-12T23:00:00.000Z'] },
    };
    const expanded = expandRecurringEvents([event], rangeStart, rangeEnd);
    expect(localKeys(expanded)).toEqual(['2026-07-06', '2026-07-20', '2026-07-27']);
  });

  it('daily 23:30 VN keeps its local time and one instance per local day', () => {
    const event: any = {
      _id: 'late',
      startTime: '2026-07-01T16:30:00.000Z', // 01/07 23:30 VN
      endTime: '2026-07-01T17:00:00.000Z',
      recurrence: { type: 'daily', interval: 1, count: 3 },
    };
    const expanded = expandRecurringEvents([event], rangeStart, rangeEnd);
    expect(localKeys(expanded)).toEqual(['2026-07-01', '2026-07-02', '2026-07-03']);
    expanded.forEach((e) => expect(localHourMinute(e.startTime)).toBe('23:30'));
  });

  it('uses the explicit timezone argument when given', () => {
    const event: any = {
      _id: 'utc',
      startTime: '2026-07-05T23:00:00.000Z', // Sun 23:00 UTC
      endTime: '2026-07-06T00:00:00.000Z',
      recurrence: { type: 'weekly', interval: 1, daysOfWeek: [0] },
    };
    const expanded = expandRecurringEvents([event], rangeStart, rangeEnd, 'UTC');
    expanded.forEach((e) => expect(localWeekday(e.startTime, 'UTC')).toBe(0));
    expect(expanded.length).toBe(4);
  });
});

describe('recurrenceHelper - monthly (REC-02)', () => {
  it('clamps day 31 to the last day of shorter months without drifting', () => {
    const event: any = {
      _id: 'm31',
      startTime: '2026-01-31T02:00:00.000Z', // 31/01/2026 09:00 VN
      endTime: '2026-01-31T03:00:00.000Z',
      recurrence: { type: 'monthly', interval: 1 },
    };
    const expanded = expandRecurringEvents(
      [event],
      new Date('2026-01-01T00:00:00.000Z'),
      new Date('2026-06-30T23:59:59.999Z')
    );
    expect(localKeys(expanded)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31', '2026-06-30']);
    expanded.forEach((e) => expect(localHourMinute(e.startTime)).toBe('9:0'));
  });

  it('fast-forwards monthly events from the past and honours count', () => {
    const event: any = {
      _id: 'mOld',
      startTime: '2025-01-15T02:00:00.000Z',
      endTime: '2025-01-15T03:00:00.000Z',
      recurrence: { type: 'monthly', interval: 1, count: 19 }, // Jan 2025 … Jul 2026
    };
    const expanded = expandRecurringEvents(
      [event],
      new Date('2026-06-01T00:00:00.000Z'),
      new Date('2026-09-30T00:00:00.000Z')
    );
    expect(localKeys(expanded)).toEqual(['2026-06-15', '2026-07-15']);
  });
});
