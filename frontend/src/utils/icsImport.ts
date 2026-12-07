import ICAL from 'ical.js';
import type { RecurrenceSettings } from '../services/scheduleService';
import i18n from '../i18n';

/**
 * .ics → events ready for POST /schedules/import-ics (INT-07).
 * - recurring events keep their rule when it fits our model (daily / weekly + days /
 *   monthly by start day), with EXDATEs as exceptions; other rules are expanded into
 *   single events within a horizon
 * - all-day events (VALUE=DATE) stay all-day; the exclusive DTEND is undone
 * - TZID times are resolved through the file's VTIMEZONE blocks
 * - category comes from CATEGORIES, LOCATION goes into the description
 */
export interface ParsedIcsEvent {
  key: string;
  title: string;
  description?: string;
  startTime: string;
  endTime: string;
  isAllDay: boolean;
  category?: string;
  priority: 'low' | 'medium' | 'high';
  color: string;
  recurrence?: RecurrenceSettings;
  /** Human-readable rule for the preview table */
  recurrenceLabel?: string;
}

export const MAX_IMPORT_EVENTS = 1000;
const EXPAND_HORIZON_DAYS = 366;
const EXPAND_MAX_INSTANCES = 200;
const DAY_MS = 24 * 3600 * 1000;
const WEEKDAYS: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

/** Our recurrence model for an RRULE, or null when it can't be represented exactly. */
export const mapRecur = (recur: any, start: Date): Omit<RecurrenceSettings, 'exceptions'> | null => {
  if (!recur) return null;
  const parts = recur.parts || {};
  const supported = new Set(['BYDAY', 'BYMONTHDAY', 'WKST']);
  if (Object.keys(parts).some((k) => !supported.has(k))) return null;
  const interval = recur.interval || 1;
  const until = recur.until ? recur.until.toJSDate().toISOString() : undefined;
  const base = { interval, ...(recur.count ? { count: recur.count } : {}), ...(until ? { endDate: until } : {}) };

  switch (recur.freq) {
    case 'DAILY':
      return parts.BYDAY || parts.BYMONTHDAY ? null : { type: 'daily', ...base };
    case 'WEEKLY': {
      if (parts.BYMONTHDAY) return null;
      const byDay: string[] = parts.BYDAY || [];
      // "1MO" style (nth weekday) is monthly-only and not supported
      if (byDay.some((d) => !(d in WEEKDAYS))) return null;
      const days = byDay.length ? byDay.map((d) => WEEKDAYS[d]) : [start.getDay()];
      return { type: 'weekly', daysOfWeek: [...new Set(days)].sort(), ...base };
    }
    case 'MONTHLY': {
      if (parts.BYDAY) return null;
      const byMonthDay: number[] = parts.BYMONTHDAY || [];
      if (byMonthDay.length > 1 || (byMonthDay.length === 1 && byMonthDay[0] !== start.getDate())) return null;
      return { type: 'monthly', ...base };
    }
    default:
      return null;
  }
};

const describeRecurrence = (r: Omit<RecurrenceSettings, 'exceptions'>): string => {
  const every = r.interval > 1 ? `/${r.interval}` : '';
  if (r.type === 'weekly') return `weekly${every} (${(r.daysOfWeek || []).join(',')})`;
  return `${r.type}${every}`;
};

const icsTimeToDate = (t: any): Date => t.toJSDate();

/** Parses .ics text with ical.js. Throws when the text isn't valid iCalendar. */
export const parseIcsWithIcal = (text: string, now: Date = new Date()): ParsedIcsEvent[] => {
  const comp = new ICAL.Component(ICAL.parse(text));
  // TZID support: register the calendar's own VTIMEZONE definitions
  for (const tz of comp.getAllSubcomponents('vtimezone')) {
    try {
      ICAL.TimezoneService.register(tz);
    } catch {
      // ignore malformed timezone blocks; times then fall back to floating
    }
  }

  const out: ParsedIcsEvent[] = [];
  const stamp = Date.now();
  const vevents = comp.getAllSubcomponents('vevent');

  // A moved/edited occurrence (RECURRENCE-ID) is imported as its own event, and its
  // original slot is added to the series' exceptions so it doesn't appear twice
  const overriddenByUid = new Map<string, string[]>();
  for (const v of vevents) {
    const rid = v.getFirstPropertyValue('recurrence-id');
    const uid = v.getFirstPropertyValue('uid');
    if (rid && uid) {
      const list = overriddenByUid.get(String(uid)) || [];
      list.push(icsTimeToDate(rid).toISOString());
      overriddenByUid.set(String(uid), list);
    }
  }

  vevents.forEach((v: any, index: number) => {
    const event = new ICAL.Event(v);

    const isAllDay = !!event.startDate?.isDate;
    const start = event.startDate ? icsTimeToDate(event.startDate) : now;
    let end = event.endDate ? icsTimeToDate(event.endDate) : new Date(start.getTime() + (isAllDay ? DAY_MS : 3600000));
    // DTEND of an all-day event is exclusive → last day is the day before
    if (isAllDay) end = new Date(Math.max(start.getTime(), end.getTime() - 1));
    const duration = end.getTime() - start.getTime();

    const categories = v.getFirstPropertyValue('categories');
    const location = event.location ? String(event.location) : '';
    const descriptionParts = [event.description || '', location ? `📍 ${location}` : ''].filter(Boolean);

    const common = {
      title: event.summary || i18n.t('icsImport.defaultEventTitle'),
      description: descriptionParts.join('\n'),
      isAllDay,
      category: categories ? String(categories) : i18n.t('icsImport.defaultCategory'),
      priority: 'medium' as const,
      color: '#1890ff',
    };

    if (event.isRecurring() && !event.isRecurrenceException()) {
      const recur = v.getFirstPropertyValue('rrule');
      const mapped = mapRecur(recur, start);
      if (mapped) {
        const exdates: string[] = v
          .getAllProperties('exdate')
          .flatMap((p: any) => p.getValues())
          .map((t: any) => icsTimeToDate(t).toISOString())
          .concat(overriddenByUid.get(String(event.uid)) || []);
        out.push({
          ...common,
          key: `ics-${index}-${stamp}`,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          recurrence: { ...mapped, exceptions: exdates },
          recurrenceLabel: describeRecurrence(mapped),
        });
        return;
      }

      // Rule we can't store: import its occurrences as single events
      const horizon = now.getTime() + EXPAND_HORIZON_DAYS * DAY_MS;
      const skipped = new Set(overriddenByUid.get(String(event.uid)) || []);
      const it = event.iterator();
      let next: any;
      let n = 0;
      while ((next = it.next()) && n < EXPAND_MAX_INSTANCES) {
        const occStart = icsTimeToDate(next);
        if (occStart.getTime() > horizon) break;
        if (skipped.has(occStart.toISOString())) continue;
        out.push({
          ...common,
          key: `ics-${index}-${n}-${stamp}`,
          startTime: occStart.toISOString(),
          endTime: new Date(occStart.getTime() + duration).toISOString(),
        });
        n++;
      }
      return;
    }

    out.push({ ...common, key: `ics-${index}-${stamp}`, startTime: start.toISOString(), endTime: end.toISOString() });
  });

  return out;
};

/**
 * Last-resort line parser for files ical.js rejects. Times without "Z" are read as
 * local wall-clock time (no longer forced to UTC); VALUE=DATE means all-day.
 */
export const parseIcsFallback = (text: string): ParsedIcsEvent[] => {
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1);
  const stamp = Date.now();

  const parseDate = (raw?: string): { date: Date; allDay: boolean } | null => {
    if (!raw) return null;
    const allDay = /VALUE=DATE(?!-)/i.test(raw);
    const value = raw.replace(/^.*:/, '').trim();
    const m = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
    if (!m) return null;
    const [, y, mo, d, hh = '00', mi = '00', ss = '00', z] = m;
    const date = z
      ? new Date(Date.UTC(+y, +mo - 1, +d, +hh, +mi, +ss))
      : new Date(+y, +mo - 1, +d, +hh, +mi, +ss);
    return isNaN(date.getTime()) ? null : { date, allDay: allDay || !value.includes('T') };
  };
  const unescape = (s: string) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();

  const out: ParsedIcsEvent[] = [];
  blocks.forEach((block, index) => {
    const field = (name: string) => block.match(new RegExp(`^${name}(?:;[^:\\r\\n]*)?:(.*)$`, 'im'));
    const startRaw = block.match(/^DTSTART([^\r\n]*)$/im)?.[1];
    const endRaw = block.match(/^DTEND([^\r\n]*)$/im)?.[1];
    const start = parseDate(startRaw);
    if (!start) return;
    const endParsed = parseDate(endRaw);
    let end = endParsed ? endParsed.date : new Date(start.date.getTime() + (start.allDay ? DAY_MS : 3600000));
    if (start.allDay) end = new Date(Math.max(start.date.getTime(), end.getTime() - 1));

    out.push({
      key: `regex-${index}-${stamp}`,
      title: field('SUMMARY') ? unescape(field('SUMMARY')![1]) : i18n.t('icsImport.defaultEventTitle'),
      description: field('DESCRIPTION') ? unescape(field('DESCRIPTION')![1]) : '',
      startTime: start.date.toISOString(),
      endTime: end.toISOString(),
      isAllDay: start.allDay,
      category: field('CATEGORIES') ? unescape(field('CATEGORIES')![1]).split(',')[0] : i18n.t('icsImport.defaultCategory'),
      priority: 'medium',
      color: '#1890ff',
    });
  });
  return out;
};

export const parseIcsText = (text: string): ParsedIcsEvent[] => {
  try {
    return parseIcsWithIcal(text);
  } catch (err) {
    console.warn('ICAL.parse failed, using the fallback line parser:', err);
    return parseIcsFallback(text);
  }
};
