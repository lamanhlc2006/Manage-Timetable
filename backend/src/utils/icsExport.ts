/**
 * ICS export shared by GET /schedules/export/ics and the webcal feed (INT-03).
 *
 * Recurring series are written as ONE event with RRULE + EXDATE, in the app timezone,
 * so Google/Apple/Outlook expand every occurrence exactly like our own engine:
 * - DTSTART;TZID=<APP_TIMEZONE> (BYDAY is evaluated in DTSTART's timezone)
 * - weeks start on Sunday (WKST=SU), like expandRecurringEvents
 * - monthly on day 31 → BYMONTHDAY=-1; on 29/30 → BYMONTHDAY=28..d;BYSETPOS=-1 (clamp, like ours)
 * - COUNT counts skipped occurrences too, as in RFC 5545
 * Single edited occurrences (isException children) are exported as their own events.
 */
import ical, { ICalCalendarMethod, ICalEventStatus } from 'ical-generator';
import { getDefaultTimezone, getZonedParts, toZonedDateKey } from './timezone';

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const pad = (n: number, len = 2) => String(n).padStart(len, '0');

/** 20261005T060000 — wall clock in `timeZone` (for DTSTART/EXDATE with TZID) */
const formatLocal = (d: Date, timeZone: string) => {
  const p = getZonedParts(d, timeZone);
  return `${p.year}${pad(p.month)}${pad(p.day)}T${pad(p.hour)}${pad(p.minute)}${pad(p.second)}`;
};

/** 20261231T165959Z — UNTIL must be UTC when DTSTART has a TZID */
const formatUtc = (d: Date) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

/** RRULE body (without "RRULE:") for our recurrence model, or null when not recurring. */
export const buildRRule = (recurrence: any, startTime: Date, timeZone: string): string | null => {
  if (!recurrence || !recurrence.type || recurrence.type === 'none') return null;
  const interval = Math.max(1, recurrence.interval || 1);
  const days: number[] = (recurrence.daysOfWeek || []).filter((d: number) => d >= 0 && d <= 6);
  const parts: string[] = [];

  switch (recurrence.type) {
    case 'daily':
      parts.push('FREQ=DAILY', `INTERVAL=${interval}`);
      break;
    case 'weekly':
    case 'custom':
      if (days.length > 0) {
        parts.push('FREQ=WEEKLY', `INTERVAL=${interval}`, `BYDAY=${[...new Set(days)].sort().map((d) => WEEKDAYS[d]).join(',')}`, 'WKST=SU');
      } else if (recurrence.type === 'weekly') {
        parts.push('FREQ=WEEKLY', `INTERVAL=${interval}`);
      } else {
        parts.push('FREQ=DAILY', 'INTERVAL=1'); // custom without days behaves as every day
      }
      break;
    case 'monthly': {
      const day = getZonedParts(startTime, timeZone).day;
      parts.push('FREQ=MONTHLY', `INTERVAL=${interval}`);
      if (day <= 28) {
        parts.push(`BYMONTHDAY=${day}`);
      } else if (day === 31) {
        // "last day of the month" — understood by every client
        parts.push('BYMONTHDAY=-1');
      } else {
        // 29/30: the latest existing of 28..day. RFC-valid; only February is affected in
        // clients that ignore BYSETPOS with BYMONTHDAY (e.g. ical.js)
        const candidates = Array.from({ length: day - 27 }, (_, i) => 28 + i).join(',');
        parts.push(`BYMONTHDAY=${candidates}`, 'BYSETPOS=-1');
      }
      break;
    }
    default:
      return null;
  }

  if (recurrence.count) parts.push(`COUNT=${recurrence.count}`);
  else if (recurrence.endDate) parts.push(`UNTIL=${formatUtc(new Date(recurrence.endDate))}`);
  return parts.join(';');
};

/**
 * EXDATE values. Exceptions are matched by local day (like the expander), so each one is
 * re-anchored to the series' wall-clock time on that day — EXDATE must equal an occurrence exactly.
 */
export const buildExdates = (exceptions: Array<Date | string> | undefined, startTime: Date, timeZone: string): string[] => {
  if (!exceptions?.length) return [];
  const time = formatLocal(startTime, timeZone).slice(8); // "T060000"
  const days = new Set(
    exceptions
      .map((e) => new Date(e))
      .filter((d) => !isNaN(d.getTime()))
      .map((d) => toZonedDateKey(d, timeZone).replace(/-/g, ''))
  );
  return [...days].sort().map((day) => `${day}${time}`);
};

/**
 * Date that ical-generator formats in `timeZone` regardless of the server's TZ.
 * ical-generator treats a Date carrying `internal`, `withTimeZone()` and `tzComponents()`
 * as a TZDate: it calls `withTimeZone(tz)` and reads local getters (getHours…) from the
 * result — so we answer those from the zoned wall clock instead of the process TZ.
 */
class ZonedDate extends Date {
  internal: Date;
  timeZone?: string;

  constructor(time: number) {
    super(time);
    this.internal = new Date(time);
  }

  tzComponents() {
    return getZonedParts(this.internal, this.timeZone || 'UTC');
  }

  withTimeZone(timeZone?: string | null): ZonedDate {
    const zoned = new ZonedDate(this.getTime());
    if (!timeZone) return zoned;
    zoned.timeZone = timeZone;
    const p = getZonedParts(this.internal, timeZone);
    return Object.assign(zoned, {
      getFullYear: () => p.year,
      getMonth: () => p.month - 1,
      getDate: () => p.day,
      getHours: () => p.hour,
      getMinutes: () => p.minute,
      getSeconds: () => p.second,
    });
  }
}

export const buildIcsCalendar = (
  schedules: any[],
  options: { name: string; ttl?: number; prodId?: { company: string; product: string } },
  timeZone: string = getDefaultTimezone()
): string => {
  const calendar = ical({
    name: options.name,
    method: ICalCalendarMethod.PUBLISH,
    timezone: timeZone,
    ...(options.ttl ? { ttl: options.ttl } : {}),
    ...(options.prodId ? { prodId: options.prodId } : {}),
  });

  for (const raw of schedules) {
    const sch = raw.toObject ? raw.toObject() : raw;
    const start = new Date(sch.startTime);
    let end = new Date(sch.endTime);
    // All-day: we store the last day's 23:59:59; DTEND;VALUE=DATE is exclusive (next day)
    if (sch.isAllDay) end = new Date(end.getTime() + 1000);

    const rrule = buildRRule(sch.recurrence, start, timeZone);
    const exdates = rrule ? buildExdates(sch.recurrence?.exceptions, start, timeZone) : [];
    const repeating = rrule
      ? `RRULE:${rrule}${exdates.length ? `\nEXDATE;TZID=${timeZone}:${exdates.join(',')}` : ''}`
      : null;

    const description = [sch.description, sch.category ? `Danh mục: ${sch.category}` : '']
      .filter(Boolean)
      .join('\n');

    calendar.createEvent({
      id: String(sch._id),
      start: new ZonedDate(start.getTime()),
      end: new ZonedDate(end.getTime()),
      allDay: !!sch.isAllDay,
      timezone: timeZone,
      summary: sch.title,
      description,
      location: sch.category || '',
      repeating,
      status: sch.status === 'cancelled' ? ICalEventStatus.CANCELLED : ICalEventStatus.CONFIRMED,
    });
  }

  return calendar.toString();
};
