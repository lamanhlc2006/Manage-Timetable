/**
 * INT-05/06: offline .ics export uses UTC, escapes text, CRLF line endings.
 * INT-07: import keeps RRULE / all-day / CATEGORIES, local times aren't forced to UTC.
 */
import { describe, it, expect } from 'vitest';
import { buildOfflineIcs, escapeIcsText } from '../services/exportService';
import { parseIcsWithIcal, parseIcsFallback } from '../utils/icsImport';

const CRLF = '\r\n';
const ics = (...lines: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//test//EN', ...lines, 'END:VCALENDAR'].join(CRLF);

describe('offline ICS export', () => {
  it('writes instants in UTC with the Z suffix (no local-time shift)', () => {
    const out = buildOfflineIcs([
      { _id: 'a', title: 'Họp', startTime: '2026-11-16T02:00:00.000Z', endTime: '2026-11-16T03:30:00.000Z' } as any,
    ]);
    expect(out).toContain('DTSTART:20261116T020000Z');
    expect(out).toContain('DTEND:20261116T033000Z');
  });

  it('escapes text, uses CRLF and CATEGORIES instead of LOCATION', () => {
    const out = buildOfflineIcs([
      { _id: 'b', title: 'A, B; C', description: 'line1\nline2', category: 'Học tập', startTime: '2026-11-16T02:00:00.000Z', endTime: '2026-11-16T03:00:00.000Z' } as any,
    ]);
    expect(out).toContain('SUMMARY:A\\, B\\; C');
    expect(out).toContain('DESCRIPTION:line1\\nline2');
    expect(out).toContain('CATEGORIES:Học tập');
    expect(out).not.toContain('LOCATION');
    expect(out.split(CRLF).length).toBeGreaterThan(5);
    expect(out.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('escapes backslashes first', () => {
    expect(escapeIcsText('a\\b')).toBe('a\\\\b');
  });
});

describe('ICS import (ical.js)', () => {
  it('keeps a weekly RRULE with EXDATE as one recurring event', () => {
    const events = parseIcsWithIcal(ics(
      'BEGIN:VEVENT', 'UID:1', 'SUMMARY:Toán',
      'DTSTART:20261116T003000Z', 'DTEND:20261116T020000Z',
      'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=10',
      'EXDATE:20261118T003000Z',
      'CATEGORIES:Học tập',
      'END:VEVENT',
    ));
    expect(events).toHaveLength(1);
    expect(events[0].recurrence).toMatchObject({ type: 'weekly', daysOfWeek: [1, 3], count: 10 });
    expect(events[0].recurrence!.exceptions).toEqual(['2026-11-18T00:30:00.000Z']);
    expect(events[0].category).toBe('Học tập');
  });

  it('treats VALUE=DATE as all-day and undoes the exclusive end', () => {
    const [ev] = parseIcsWithIcal(ics(
      'BEGIN:VEVENT', 'UID:2', 'SUMMARY:Nghỉ lễ',
      'DTSTART;VALUE=DATE:20261120', 'DTEND;VALUE=DATE:20261121',
      'END:VEVENT',
    ));
    expect(ev.isAllDay).toBe(true);
    expect(new Date(ev.endTime).getTime()).toBeLessThan(new Date(2026, 10, 21).getTime());
    expect(new Date(ev.endTime).getDate()).toBe(20);
  });

  it('expands rules our model can\'t store into single events', () => {
    const events = parseIcsWithIcal(ics(
      'BEGIN:VEVENT', 'UID:3', 'SUMMARY:Họp tháng',
      'DTSTART:20261102T020000Z', 'DTEND:20261102T030000Z',
      'RRULE:FREQ=MONTHLY;BYDAY=1MO;COUNT=3',
      'END:VEVENT',
    ), new Date('2026-11-01T00:00:00Z'));
    expect(events).toHaveLength(3);
    expect(events.every((e) => !e.recurrence)).toBe(true);
  });

  it('puts LOCATION into the description, not the category', () => {
    const [ev] = parseIcsWithIcal(ics(
      'BEGIN:VEVENT', 'UID:4', 'SUMMARY:x', 'LOCATION:Phòng 101',
      'DTSTART:20261116T020000Z', 'DTEND:20261116T030000Z', 'END:VEVENT',
    ));
    expect(ev.category).toBe('Nhập từ .ics');
    expect(ev.description).toContain('Phòng 101');
  });
});

describe('ICS fallback parser', () => {
  it('reads times without Z as local wall-clock time', () => {
    const [ev] = parseIcsFallback('BEGIN:VEVENT\nSUMMARY:x\nDTSTART:20261116T090000\nDTEND:20261116T100000\nEND:VEVENT');
    const d = new Date(ev.startTime);
    expect(d.getHours()).toBe(9);
    expect(d.getDate()).toBe(16);
  });
});
