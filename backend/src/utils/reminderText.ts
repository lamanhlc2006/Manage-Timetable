/**
 * Localised reminder texts (NOT-04): time is shown on the recipient's own wall clock
 * and in their language, never in the server's timezone.
 */
import { getZonedParts } from './timezone';

export type ReminderLang = 'vi' | 'en';

export const normalizeLang = (lang: unknown): ReminderLang => (lang === 'en' ? 'en' : 'vi');

const pad = (n: number) => n.toString().padStart(2, '0');

/** "5 phút" / "2 giờ 15 phút" / "1 ngày" — or the English equivalent. */
export const formatRemainingTime = (minutes: number, lang: ReminderLang = 'vi'): string => {
  const en = lang === 'en';
  const unit = (n: number, vi: string, enOne: string, enMany: string) =>
    en ? `${n} ${n === 1 ? enOne : enMany}` : `${n} ${vi}`;

  if (minutes < 1) return en ? 'a few seconds' : 'vài giây';
  if (minutes < 60) return unit(Math.round(minutes), 'phút', 'minute', 'minutes');
  if (minutes < 1440) {
    const hours = Math.floor(minutes / 60);
    const mins = Math.round(minutes % 60);
    const h = unit(hours, 'giờ', 'hour', 'hours');
    return mins === 0 ? h : `${h} ${unit(mins, 'phút', 'minute', 'minutes')}`;
  }
  const days = Math.floor(minutes / 1440);
  const remainingHours = Math.floor((minutes % 1440) / 60);
  const d = unit(days, 'ngày', 'day', 'days');
  return remainingHours === 0 ? d : `${d} ${unit(remainingHours, 'giờ', 'hour', 'hours')}`;
};

/** "07:30 ngày 16/11/2026" (vi) or "07:30 on 16/11/2026" (en), in `timeZone`. */
export const formatEventTime = (date: Date, timeZone: string, lang: ReminderLang = 'vi'): string => {
  const p = getZonedParts(date, timeZone);
  const day = `${pad(p.day)}/${pad(p.month)}/${p.year}`;
  return `${pad(p.hour)}:${pad(p.minute)} ${lang === 'en' ? 'on' : 'ngày'} ${day}`;
};

export const reminderNotificationText = (
  title: string,
  eventTime: string,
  remaining: string,
  lang: ReminderLang = 'vi'
) =>
  lang === 'en'
    ? {
        title: `⏰ Event reminder: ${title}`,
        message: `"${title}" starts at ${eventTime} (in ${remaining}).`,
      }
    : {
        title: `⏰ Nhắc nhở sự kiện: ${title}`,
        message: `Sự kiện "${title}" sẽ diễn ra lúc ${eventTime} (còn ${remaining}).`,
      };
