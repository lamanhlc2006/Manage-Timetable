/**
 * Pure helpers for editing one occurrence / the rest / the whole of a recurring series.
 * Kept free of DB access so the date math can be unit-tested.
 */
import { expandRecurringEvents } from '../config/recurrenceHelper';
import { getDefaultTimezone, toZonedDateKey } from './timezone';

export interface TimeRange {
  start: Date;
  end: Date;
}

const toDateOrUndefined = (value: unknown): Date | undefined =>
  value === undefined || value === null || value === '' ? undefined : new Date(value as any);

/**
 * Start/end for a single occurrence after an edit (modes `current` / `future`).
 * Missing fields default to the occurrence's own time, never to the series' first date (REC-04, REC-05a).
 */
export const resolveOccurrenceTimes = (
  occurrenceStart: Date,
  durationMs: number,
  startTime?: unknown,
  endTime?: unknown
): TimeRange => {
  const start = toDateOrUndefined(startTime) ?? occurrenceStart;
  const end = toDateOrUndefined(endTime) ?? new Date(start.getTime() + durationMs);
  return { start, end };
};

/**
 * New master start/end when editing the whole series from one occurrence (mode `all`, REC-03).
 * The client sends the edited occurrence's times; only the shift and new duration are applied
 * to the master, so the series keeps its original first date.
 */
export const shiftMasterTimes = (
  master: TimeRange,
  occurrenceStart: Date,
  startTime?: unknown,
  endTime?: unknown
): TimeRange => {
  const newStart = toDateOrUndefined(startTime);
  const newEnd = toDateOrUndefined(endTime);
  const masterDuration = master.end.getTime() - master.start.getTime();

  const offset = newStart ? newStart.getTime() - occurrenceStart.getTime() : 0;
  const start = new Date(master.start.getTime() + offset);

  let duration = masterDuration;
  if (newStart && newEnd) duration = newEnd.getTime() - newStart.getTime();
  else if (newEnd) duration = newEnd.getTime() - occurrenceStart.getTime();

  return { start, end: new Date(start.getTime() + duration) };
};

/**
 * Number of occurrences the series generates strictly before `before`
 * (exceptions included, matching how `count` is consumed by the expander).
 */
export const countOccurrencesBefore = (master: any, before: Date): number => {
  const obj = master.toObject ? master.toObject() : master;
  const withoutExceptions = {
    _id: obj._id,
    startTime: obj.startTime,
    endTime: obj.endTime,
    recurrence: { ...plainRecurrence(obj.recurrence), exceptions: [] },
  };
  return expandRecurringEvents([withoutExceptions as any], new Date(obj.startTime), before).length;
};

/** Splits exception dates at the occurrence's local day (old series keeps earlier ones). */
export const splitExceptions = (
  exceptions: Array<Date | string> | undefined,
  occurrenceStart: Date,
  timeZone: string = getDefaultTimezone()
): { before: Date[]; fromOccurrence: Date[] } => {
  const pivot = toZonedDateKey(occurrenceStart, timeZone);
  const before: Date[] = [];
  const fromOccurrence: Date[] = [];
  for (const raw of exceptions || []) {
    const d = new Date(raw);
    if (isNaN(d.getTime())) continue;
    (toZonedDateKey(d, timeZone) < pivot ? before : fromOccurrence).push(d);
  }
  return { before, fromOccurrence };
};

/** Plain recurrence rule fields (no mongoose wrappers). */
export const plainRecurrence = (rec: any): any => {
  if (!rec) return undefined;
  const obj = rec.toObject ? rec.toObject() : rec;
  return {
    type: obj.type,
    interval: obj.interval || 1,
    daysOfWeek: obj.daysOfWeek ? [...obj.daysOfWeek] : [],
    endDate: obj.endDate || undefined,
    count: obj.count || undefined,
    exceptions: obj.exceptions ? [...obj.exceptions] : [],
  };
};
