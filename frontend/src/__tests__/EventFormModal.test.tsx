import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import dayjs from 'dayjs';
import { EventFormModal } from '../components/EventFormModal';

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: vi.fn() },
  useTranslation: () => ({
    i18n: { language: 'vi', changeLanguage: vi.fn() },
    t: (key: string, fallback?: string) => fallback || key,
  }),
}));

const baseProps = {
  visible: true,
  mode: 'create' as const,
  event: null,
  categoriesList: [{ name: 'Work', color: '#1890ff' }],
  onClose: vi.fn(),
  onSubmit: vi.fn(),
};

describe('EventFormModal create range (CAL-02)', () => {
  it('pre-fills the slot selected on the calendar', async () => {
    render(
      <EventFormModal
        {...baseProps}
        initialRange={{
          start: dayjs('2026-10-21T14:00:00'),
          end: dayjs('2026-10-21T15:30:00'),
          isAllDay: false,
        }}
      />
    );
    expect(await screen.findByDisplayValue('14:00 2026-10-21')).toBeInTheDocument();
    expect(screen.getByDisplayValue('15:30 2026-10-21')).toBeInTheDocument();
  });

  it('opens a multi-day selection as an all-day date range', async () => {
    render(
      <EventFormModal
        {...baseProps}
        initialRange={{
          start: dayjs('2026-10-21').startOf('day'),
          end: dayjs('2026-10-23').endOf('day'),
          isAllDay: true,
        }}
      />
    );
    expect(await screen.findByDisplayValue('2026-10-21')).toBeInTheDocument();
    expect(screen.getByDisplayValue('2026-10-23')).toBeInTheDocument();
  });
});
