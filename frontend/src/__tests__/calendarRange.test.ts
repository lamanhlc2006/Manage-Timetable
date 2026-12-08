import { describe, it, expect, vi } from 'vitest';
import dayjs from 'dayjs';
import { toStoredRange, fetchRangeInChunks, MAX_RANGE_CHUNK_DAYS } from '../utils/calendarRange';

// Local dates, so the test holds in any TZ
const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);

describe('toStoredRange (CAL-04)', () => {
  it('one-day all-day event without end → that whole day, still all-day', () => {
    const r = toStoredRange({ start: local(2026, 10, 21), end: null, allDay: true });
    expect(r.isAllDay).toBe(true);
    expect(new Date(r.startTime).getTime()).toBe(local(2026, 10, 21).getTime());
    expect(new Date(r.endTime).getTime()).toBe(local(2026, 10, 22).getTime() - 1);
  });

  it('multi-day all-day: FC exclusive end becomes the last day, not the day after', () => {
    const r = toStoredRange({ start: local(2026, 10, 21), end: local(2026, 10, 24), allDay: true });
    expect(new Date(r.endTime).getDate()).toBe(23);
  });

  it('dropped from the all-day row onto the time grid → timed, 1h default', () => {
    const r = toStoredRange({ start: local(2026, 10, 21, 14), end: null, allDay: false });
    expect(r.isAllDay).toBe(false);
    expect(new Date(r.endTime).getTime() - new Date(r.startTime).getTime()).toBe(60 * 60 * 1000);
  });

  it('timed event keeps its exact range', () => {
    const r = toStoredRange({ start: local(2026, 10, 21, 14), end: local(2026, 10, 21, 15, 30), allDay: false });
    expect(new Date(r.endTime).getTime()).toBe(local(2026, 10, 21, 15, 30).getTime());
  });
});

describe('fetchRangeInChunks (CAL-31)', () => {
  it('splits multi-year range into <= 365-day chunks and deduplicates by _id', async () => {
    const fetcher = vi.fn().mockResolvedValue([{ _id: 'shared-1', title: 'Event' }]);
    const start = dayjs('2024-12-08T00:00:00Z');
    const end = dayjs('2028-12-08T00:00:00Z');

    const result = await fetchRangeInChunks(start, end, fetcher);

    expect(fetcher.mock.calls.length).toBeGreaterThanOrEqual(4);
    for (const [params] of fetcher.mock.calls) {
      const spanDays =
        (new Date(params.endTime).getTime() - new Date(params.startTime).getTime()) / (24 * 60 * 60 * 1000);
      expect(spanDays).toBeLessThanOrEqual(MAX_RANGE_CHUNK_DAYS);
      expect(spanDays).toBeGreaterThan(0);
    }
    expect(result).toHaveLength(1);
    expect(result[0]._id).toBe('shared-1');
  });
});
