import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import 'dayjs/locale/vi';
import 'dayjs/locale/en';
import vi_VN from 'antd/locale/vi_VN';
import en_US from 'antd/locale/en_US';
import type { Locale } from 'antd/es/locale';
import type { LocaleInput } from '@fullcalendar/core';
import viFullCalendarLocale from '@fullcalendar/core/locales/vi';

dayjs.extend(relativeTime);

export type AppLocale = 'vi' | 'en';

const FULLCALENDAR_LOCALES: LocaleInput[] = [viFullCalendarLocale];

export interface AppLocaleState {
  locale: AppLocale;
  dayjsLocale: AppLocale;
  intlLocale: 'vi-VN' | 'en-US';
  antdLocale: Locale;
  fullCalendarLocale: AppLocale;
  fullCalendarLocales: LocaleInput[];
}

export const normalizeAppLocale = (language?: string): AppLocale =>
  language?.toLowerCase().startsWith('en') ? 'en' : 'vi';

/**
 * Synchronizes i18next, dayjs, antd ConfigProvider, Intl formatting, and FullCalendar
 * from a single source of truth (I18N-04).
 */
export const useAppLocale = (): AppLocaleState => {
  const { i18n } = useTranslation();
  const locale = normalizeAppLocale(i18n.language);

  if (dayjs.locale() !== locale) {
    dayjs.locale(locale);
  }
  if (typeof document !== 'undefined' && document.documentElement.lang !== locale) {
    document.documentElement.lang = locale;
  }

  useEffect(() => {
    dayjs.locale(locale);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  return {
    locale,
    dayjsLocale: locale,
    intlLocale: locale === 'en' ? 'en-US' : 'vi-VN',
    antdLocale: locale === 'en' ? en_US : vi_VN,
    fullCalendarLocale: locale,
    fullCalendarLocales: FULLCALENDAR_LOCALES,
  };
};
