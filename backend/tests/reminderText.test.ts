/** NOT-04: reminder text uses the recipient's timezone and language. */
import { formatEventTime, formatRemainingTime, reminderNotificationText } from '../src/utils/reminderText';

describe('reminderText', () => {
  const at = new Date('2026-07-07T02:00:00Z');

  it('formats in the user timezone, not the server timezone', () => {
    expect(formatEventTime(at, 'Asia/Ho_Chi_Minh', 'vi')).toBe('09:00 ngày 07/07/2026');
    expect(formatEventTime(at, 'Europe/London', 'en')).toBe('03:00 on 07/07/2026');
  });

  it('formats remaining time in both languages', () => {
    expect(formatRemainingTime(135, 'vi')).toBe('2 giờ 15 phút');
    expect(formatRemainingTime(61, 'en')).toBe('1 hour 1 minute');
    expect(formatRemainingTime(1500, 'en')).toBe('1 day 1 hour');
  });

  it('builds an English notification', () => {
    const t = reminderNotificationText('Math', '09:00 on 07/07/2026', '15 minutes', 'en');
    expect(t.title).toBe('⏰ Event reminder: Math');
    expect(t.message).toContain('in 15 minutes');
  });
});
