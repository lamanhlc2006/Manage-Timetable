import { describe, it, expect } from 'vitest';
import { toStoredRange } from '../utils/calendarRange';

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
