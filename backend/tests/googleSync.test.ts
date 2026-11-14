/** INT-04: mapping and conflict rules of the Google two-way sync. */
import { toGoogleEvent, fromGoogleEvent, shouldApplyRemote } from '../src/services/googleCalendarService';

const TZ = 'Asia/Ho_Chi_Minh';

describe('toGoogleEvent', () => {
  it('sends a recurring series with RRULE and EXDATE instead of skipping it', () => {
    const body = toGoogleEvent({
      title: 'Toán',
      startTime: new Date('2026-11-16T00:30:00Z'), // Mon 07:30 local
      endTime: new Date('2026-11-16T02:00:00Z'),
      recurrence: { type: 'weekly', interval: 1, daysOfWeek: [1, 3], exceptions: [new Date('2026-11-18T00:30:00Z')] },
    }, TZ);
    expect(body.start).toEqual({ dateTime: '2026-11-16T00:30:00.000Z', timeZone: TZ });
    expect(body.recurrence![0]).toContain('FREQ=WEEKLY');
    expect(body.recurrence![0]).toContain('BYDAY=MO,WE');
    expect(body.recurrence![1]).toBe(`EXDATE;TZID=${TZ}:20261118T073000`);
  });

  it('sends all-day events as dates with an exclusive end', () => {
    const body = toGoogleEvent({
      title: 'Nghỉ',
      isAllDay: true,
      startTime: new Date('2026-11-19T17:00:00Z'), // 20/11 00:00 local
      endTime: new Date('2026-11-20T16:59:59Z'), // 20/11 23:59 local
    }, TZ);
    expect(body.start).toEqual({ date: '2026-11-20' });
    expect(body.end).toEqual({ date: '2026-11-21' });
  });
});

describe('fromGoogleEvent', () => {
  it('marks Google all-day events as all-day in the user timezone', () => {
    const f = fromGoogleEvent({ summary: 'Holiday', start: { date: '2026-11-20' }, end: { date: '2026-11-21' } }, TZ)!;
    expect(f.isAllDay).toBe(true);
    expect(f.startTime.toISOString()).toBe('2026-11-19T17:00:00.000Z');
    expect(f.endTime.toISOString()).toBe('2026-11-20T16:59:59.999Z');
  });

  it('keeps timed events as is', () => {
    const f = fromGoogleEvent({ start: { dateTime: '2026-11-20T09:00:00+07:00' }, end: { dateTime: '2026-11-20T10:00:00+07:00' } }, TZ)!;
    expect(f.isAllDay).toBe(false);
    expect(f.startTime.toISOString()).toBe('2026-11-20T02:00:00.000Z');
    expect(f.title).toBe('Google Event');
  });
});

describe('shouldApplyRemote', () => {
  it('never overwrites unpushed local edits', () => {
    expect(shouldApplyRemote({ syncedWithGoogle: false }, '2030-01-01T00:00:00Z')).toBe(false);
  });
  it('applies only remote versions newer than the one we last saw', () => {
    const local = { syncedWithGoogle: true, googleUpdatedAt: new Date('2026-11-14T10:00:00Z') };
    expect(shouldApplyRemote(local, '2026-11-14T09:00:00Z')).toBe(false);
    expect(shouldApplyRemote(local, '2026-11-14T11:00:00Z')).toBe(true);
  });
});
