import dayjs from 'dayjs';

export interface StoredRange {
  startTime: string;
  endTime: string;
  isAllDay: boolean;
}

/**
 * FullCalendar event (or oldEvent) → the range we store (CAL-04).
 * - All-day: FC's end is exclusive midnight (or null for one day); we store the
 *   last day's 23:59:59.999 so the backend's all-day normalization keeps the same day.
 * - Timed: a missing end (dropped from the all-day row) defaults to 1 hour.
 */
export const toStoredRange = (ev: {
  start: Date | null;
  end: Date | null;
  allDay: boolean;
  startStr?: string;
}): StoredRange => {
  const start = dayjs(ev.start ?? ev.startStr);
  if (ev.allDay) {
    const day = start.startOf('day');
    const endExclusive = ev.end ? dayjs(ev.end) : day.add(1, 'day');
    return {
      startTime: day.toISOString(),
      endTime: endExclusive.subtract(1, 'millisecond').toISOString(),
      isAllDay: true,
    };
  }
  const end = ev.end ? dayjs(ev.end) : start.add(1, 'hour');
  return { startTime: start.toISOString(), endTime: end.toISOString(), isAllDay: false };
};
