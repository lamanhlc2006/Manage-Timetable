import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import i18n, { changeLanguage } from '../i18n';
import SharedCalendarView from '../pages/SharedCalendarView';
import * as shareService from '../services/shareService';

let latestFcProps: any = null;

vi.mock('@fullcalendar/react', () => ({
  default: (props: any) => {
    latestFcProps = props;
    return <div data-testid="shared-fc" data-locale={props.locale} />;
  },
}));

vi.mock('../services/shareService', () => ({
  getSharedCalendar: vi.fn(),
  accessSharedCalendar: vi.fn(),
}));

const renderShared = (token = 'tok-123') =>
  render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[`/shared/${token}`]}>
        <Routes>
          <Route path="/shared/:token" element={<SharedCalendarView />} />
        </Routes>
      </MemoryRouter>
    </I18nextProvider>
  );

describe('SharedCalendarView (SHR-05)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    latestFcProps = null;
    localStorage.clear();
    act(() => {
      changeLanguage('vi');
    });
  });

  it('opens a read-only detail Modal instead of alert() and formats all-day events without Invalid Date', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    vi.mocked(shareService.getSharedCalendar).mockResolvedValue({
      label: 'Lịch nhóm A',
      permission: 'view',
      events: [
        {
          _id: 'ev1',
          title: 'Ôn thi Toán',
          description: 'Phòng 204',
          startTime: '2026-10-21T00:00:00.000Z',
          endTime: '2026-10-21T23:59:59.000Z',
          color: '#1890ff',
          category: 'Học tập',
          tags: ['toan'],
          priority: 'high',
          status: 'pending',
          isAllDay: true,
        },
      ],
    });

    renderShared();

    expect(await screen.findByText('Lịch nhóm A')).toBeInTheDocument();
    expect(latestFcProps.locale).toBe('vi');

    act(() => {
      latestFcProps.eventClick({
        event: {
          id: 'ev1',
          title: 'Ôn thi Toán',
          allDay: true,
          start: new Date('2026-10-21T00:00:00.000Z'),
          end: null,
          startStr: '2026-10-21',
          endStr: '',
          backgroundColor: '#1890ff',
          extendedProps: {
            description: 'Phòng 204',
            category: 'Học tập',
            tags: ['toan'],
            priority: 'high',
            status: 'pending',
          },
        },
      });
    });

    expect(alertSpy).not.toHaveBeenCalled();
    expect(await screen.findByText('Chi tiết sự kiện')).toBeInTheDocument();
    expect(screen.getByText('Ôn thi Toán')).toBeInTheDocument();
    expect(screen.getByText('Phòng 204')).toBeInTheDocument();
    expect(screen.getByText('#toan')).toBeInTheDocument();
    expect(screen.getByText('Cao')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('Invalid Date');

    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    await waitFor(() => {
      const dialog = screen.queryByRole('dialog');
      expect(!dialog || dialog.className.includes('ant-zoom-leave')).toBe(true);
    });
    alertSpy.mockRestore();
  });

  it('uses CSS theme variables instead of forcing light mode and renders EN password prompt cleanly', async () => {
    act(() => {
      changeLanguage('en');
    });

    vi.mocked(shareService.getSharedCalendar).mockRejectedValue({
      response: { status: 403, data: { code: 'PASSWORD_REQUIRED' } },
    });

    const { container } = renderShared();

    expect(await screen.findByText('Password-protected calendar')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Enter a password')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View calendar' })).toBeInTheDocument();

    const wrapperStyle = (container.firstChild as HTMLElement)?.getAttribute('style') || '';
    expect(wrapperStyle).toContain('var(--app-bg-layout');
  });
});
