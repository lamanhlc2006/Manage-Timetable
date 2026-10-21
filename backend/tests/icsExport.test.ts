/**
 * INT-03: exported ICS keeps recurrence (RRULE/EXDATE) in the app timezone and
 * correct all-day ranges. Run with TZ=UTC and TZ=Asia/Ho_Chi_Minh.
 */
import { buildIcsCalendar, buildRRule, buildExdates } from '../src/utils/icsExport';

const VN = 'Asia/Ho_Chi_Minh';
const lines = (ics: string) => ics.split(/\r?\n/);

describe('ICS export (INT-03)', () => {
  it('weekly Monday 06:00 VN keeps DTSTART in VN time, BYDAY=MO and the skipped week', () => {
    const ics = buildIcsCalendar([{
      _id: 'w1',
      title: 'Học Toán',
      startTime: new Date('2026-10-04T23:00:00Z'), // Mon 05/10 06:00 VN (Sunday in UTC!)
      endTime: new Date('2026-10-05T00:30:00Z'),
      recurrence: {
        type: 'weekly', interval: 1, daysOfWeek: [1],
        endDate: new Date('2026-12-31T16:59:59Z'),
        exceptions: [new Date('2026-10-12T23:00:00Z')],
      },
    }], { name: 'x' }, VN);
    const l = lines(ics);
    expect(l).toContain(`DTSTART;TZID=${VN}:20261005T060000`);
    expect(l).toContain('RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO;WKST=SU;UNTIL=20261231T165959Z');
    expect(l).toContain(`EXDATE;TZID=${VN}:20261013T060000`);
  });

  it('a series is ONE event, not just its first occurrence without rule', () => {
    const ics = buildIcsCalendar([{
      _id: 'd1', title: 'Chạy bộ',
      startTime: new Date('2026-10-01T23:00:00Z'), endTime: new Date('2026-10-02T00:00:00Z'),
      recurrence: { type: 'daily', interval: 2, count: 10 },
    }], { name: 'x' }, VN);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(lines(ics)).toContain('RRULE:FREQ=DAILY;INTERVAL=2;COUNT=10');
  });

  it('monthly on the 29th-31st clamps to the last day like our engine', () => {
    expect(buildRRule({ type: 'monthly', interval: 1 }, new Date('2026-01-31T02:00:00Z'), VN))
      .toBe('FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=-1');
    expect(buildRRule({ type: 'monthly', interval: 1 }, new Date('2026-01-30T02:00:00Z'), VN))
      .toBe('FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=28,29,30;BYSETPOS=-1');
    expect(buildRRule({ type: 'monthly', interval: 1 }, new Date('2026-01-15T02:00:00Z'), VN))
      .toBe('FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=15');
  });

  it('EXDATE is re-anchored to the series time on the skipped day', () => {
    // exception saved at 00:00 VN (legacy data) still removes the 06:00 occurrence of that day
    expect(buildExdates([new Date('2026-10-11T17:00:00Z')], new Date('2026-10-04T23:00:00Z'), VN))
      .toEqual(['20261012T060000']);
  });

  it('all-day event: DTEND is the day after the last day (exclusive)', () => {
    const ics = buildIcsCalendar([{
      _id: 'a1', title: 'Hội trại', isAllDay: true,
      startTime: new Date('2026-10-20T17:00:00Z'), // 21/10 00:00 VN
      endTime: new Date('2026-10-22T16:59:59.999Z'), // 22/10 23:59:59.999 VN
    }], { name: 'x' }, VN);
    const l = lines(ics);
    expect(l).toContain('DTSTART;VALUE=DATE:20261021');
    expect(l).toContain('DTEND;VALUE=DATE:20261023');
  });

  it('cancelled events are marked CANCELLED', () => {
    const ics = buildIcsCalendar([{
      _id: 'c1', title: 'Huỷ', status: 'cancelled',
      startTime: new Date('2026-10-20T02:00:00Z'), endTime: new Date('2026-10-20T03:00:00Z'),
    }], { name: 'x' }, VN);
    expect(lines(ics)).toContain('STATUS:CANCELLED');
  });
});

// Cross-check: a real ICS parser expands our RRULE into exactly the occurrences our engine shows
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ICAL = require('ical.js');
import { expandRecurringEvents } from '../src/config/recurrenceHelper';
import { getZonedParts } from '../src/utils/timezone';

const wallClock = (d: Date) => {
  const p = getZonedParts(d, VN);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
};

const expandWithIcalJs = (ics: string, limit: number): string[] => {
  const vevent = new ICAL.Component(ICAL.parse(ics)).getFirstSubcomponent('vevent');
  const event = new ICAL.Event(vevent);
  const it = event.iterator();
  const out: string[] = [];
  for (let next = it.next(); next && out.length < limit; next = it.next()) {
    out.push(`${next.year}-${next.month}-${next.day} ${next.hour}:${next.minute}`);
  }
  return out;
};

describe('ICS matches our recurrence engine', () => {
  const cases: Array<[string, any]> = [
    ['weekly Mon+Wed 06:00 VN, one skipped, count 8', {
      startTime: new Date('2026-10-04T23:00:00Z'), endTime: new Date('2026-10-05T00:00:00Z'),
      recurrence: { type: 'weekly', interval: 1, daysOfWeek: [1, 3], count: 8, exceptions: [new Date('2026-10-06T23:00:00Z')] },
    }],
    ['every 2 weeks on Friday', {
      startTime: new Date('2026-10-09T02:00:00Z'), endTime: new Date('2026-10-09T03:00:00Z'),
      recurrence: { type: 'weekly', interval: 2, daysOfWeek: [5], count: 5 },
    }],
    ['monthly on the 31st (clamped)', {
      startTime: new Date('2026-01-31T02:00:00Z'), endTime: new Date('2026-01-31T03:00:00Z'),
      recurrence: { type: 'monthly', interval: 1, count: 6 },
    }],
    ['daily until a date', {
      startTime: new Date('2026-10-01T23:30:00Z'), endTime: new Date('2026-10-02T00:30:00Z'),
      recurrence: { type: 'daily', interval: 3, endDate: new Date('2026-10-20T16:59:59Z') },
    }],
  ];

  it.each(cases)('%s', (_name, schedule) => {
    const doc = { _id: 's1', title: 't', ...schedule };
    const ours = expandRecurringEvents([doc], new Date('2026-01-01T00:00:00Z'), new Date('2027-12-31T00:00:00Z'))
      .map((e) => wallClock(new Date(e.startTime)));
    const theirs = expandWithIcalJs(buildIcsCalendar([doc], { name: 'x' }, VN), 50);
    expect(theirs).toEqual(ours);
  });
});
