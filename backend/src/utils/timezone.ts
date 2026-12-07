/**
 * Timezone helpers built on Intl (no external deps).
 * Recurrence is computed on the wall clock of a single explicit timezone so results
 * no longer depend on the timezone the server process happens to run in.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const getDefaultTimezone = (): string => process.env.APP_TIMEZONE || 'Asia/Ho_Chi_Minh';

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

const getFormatter = (timeZone: string): Intl.DateTimeFormat => {
  let fmt = formatterCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatterCache.set(timeZone, fmt);
  }
  return fmt;
};

/** Wall-clock parts of an instant in the given timezone. */
export const getZonedParts = (date: Date, timeZone: string): ZonedParts => {
  const parts: Record<string, number> = {};
  for (const p of getFormatter(timeZone).formatToParts(date)) {
    if (p.type !== 'literal') parts[p.type] = parseInt(p.value, 10);
  }
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
    millisecond: date.getUTCMilliseconds(),
  };
};

/** Offset (ms) of the timezone from UTC at the given instant. */
const getOffsetMs = (timestamp: number, timeZone: string): number => {
  const p = getZonedParts(new Date(timestamp), timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, p.millisecond);
  return asUtc - timestamp;
};

/**
 * Converts a wall-clock time in the given timezone to a UTC Date.
 * Out-of-range fields (e.g. day 32) roll over like Date.UTC.
 */
export const zonedTimeToUtc = (p: ZonedParts, timeZone: string): Date => {
  const guess = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, p.millisecond);
  let result = guess - getOffsetMs(guess, timeZone);
  // Second pass corrects the guess when it sits across a DST transition
  const offsetAtResult = getOffsetMs(result, timeZone);
  if (guess - offsetAtResult !== result) {
    result = guess - offsetAtResult;
  }
  return new Date(result);
};

/** Calendar day index (days since 1970-01-01) of the wall-clock date. */
export const toDayIndex = (p: Pick<ZonedParts, 'year' | 'month' | 'day'>): number =>
  Math.floor(Date.UTC(p.year, p.month - 1, p.day) / MS_PER_DAY);

/** Year/month/day of a calendar day index. */
export const fromDayIndex = (dayIndex: number): { year: number; month: number; day: number } => {
  const d = new Date(dayIndex * MS_PER_DAY);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
};

/** Day of week (0=Sunday) of a calendar day index. 1970-01-01 was a Thursday. */
export const dayOfWeekFromIndex = (dayIndex: number): number => ((dayIndex % 7) + 7 + 4) % 7;

/** Number of days in a month (month 1-12). */
export const daysInMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

/** YYYY-MM-DD of an instant on the wall clock of the timezone. */
export const toZonedDateKey = (date: Date, timeZone: string): string => {
  const p = getZonedParts(date, timeZone);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
};

/** True when `tz` is an IANA timezone name the runtime understands. */
export const isValidTimezone = (tz: unknown): tz is string => {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** The user's own timezone, falling back to APP_TIMEZONE (NOT-04, ANL-02, TPL-02). */
export const getUserTimezone = (user: { timezone?: string | null } | null | undefined): string =>
  user && isValidTimezone(user.timezone) ? user.timezone : getDefaultTimezone();
