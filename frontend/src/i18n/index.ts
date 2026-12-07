import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import 'dayjs/locale/vi';
import 'dayjs/locale/en';

import viTranslation from './locales/vi.json';
import enTranslation from './locales/en.json';

dayjs.extend(relativeTime);

const savedLanguage =
  typeof window !== 'undefined' && (localStorage.getItem('language') || '').toLowerCase().startsWith('en')
    ? 'en'
    : 'vi';

const syncDocumentLang = (lng: 'vi' | 'en') => {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lng;
  }
};

// Set dayjs locale and <html lang> initially
dayjs.locale(savedLanguage);
syncDocumentLang(savedLanguage);

i18n
  .use(initReactI18next)
  .init({
    resources: {
      vi: { translation: viTranslation },
      en: { translation: enTranslation },
    },
    lng: savedLanguage,
    fallbackLng: 'vi',
    interpolation: {
      escapeValue: false, // React already protects against XSS
    },
  });

export const changeLanguage = (lng: 'vi' | 'en') => {
  const normalized = lng === 'en' ? 'en' : 'vi';
  i18n.changeLanguage(normalized);
  if (typeof window !== 'undefined') {
    localStorage.setItem('language', normalized);
  }
  dayjs.locale(normalized);
  syncDocumentLang(normalized);
};

export default i18n;
