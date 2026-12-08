import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import dayjs from 'dayjs';
import { message } from 'antd';
import i18n, { changeLanguage } from '../i18n';
import { ScheduleCalendar } from '../components/ScheduleCalendar';
import { TimelineView } from '../components/TimelineView';
import { AppHeader } from '../components/AppHeader';
import { PomodoroModal } from '../components/PomodoroModal';
import { PomodoroProvider, usePomodoro } from '../context/PomodoroContext';
import { CommonLayout } from '../components/CommonLayout';
import type { ScheduleEvent } from '../services/scheduleService';

let mockIsMobile = false;
let latestCalendarProps: any = null;

vi.mock('../utils/useIsMobile', () => ({
  useIsMobile: () => mockIsMobile,
}));

vi.mock('@fullcalendar/react', () => ({
  default: React.forwardRef((props: any, ref: any) => {
    latestCalendarProps = props;
    React.useImperativeHandle(ref, () => ({
      getApi: () => ({
        today: vi.fn(),
        changeView: vi.fn(),
        prev: vi.fn(),
        next: vi.fn(),
        gotoDate: vi.fn(),
        unselect: vi.fn(),
      }),
    }));
    return <div data-testid="fullcalendar-mock" />;
  }),
}));

vi.mock('../services/categoryService', () => ({
  fetchCategories: vi.fn().mockResolvedValue([{ _id: 'c1', name: 'Học tập', color: '#1890ff', isSystem: true }]),
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
  deleteCategory: vi.fn(),
}));

vi.mock('../services/tagService', () => ({
  fetchTags: vi.fn().mockResolvedValue([]),
}));

vi.mock('../services/userService', () => ({
  fetchUsers: vi.fn().mockResolvedValue({ users: [], total: 0, page: 1, pages: 0 }),
}));

vi.mock('../services/scheduleService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/scheduleService')>();
  return {
    ...actual,
    fetchSchedules: vi.fn().mockResolvedValue([]),
    getUpcomingSchedules: vi.fn().mockResolvedValue([]),
  };
});

vi.mock('../services/notificationService', () => ({
  fetchNotifications: vi.fn().mockResolvedValue([]),
  markNotificationAsRead: vi.fn(),
  markAllNotificationsAsRead: vi.fn(),
  deleteNotification: vi.fn(),
}));

vi.mock('../services/socketService', () => ({
  subscribeToScheduleEvents: vi.fn(() => vi.fn()),
  disconnectSocket: vi.fn(),
  getSocket: vi.fn(() => ({ connected: true })),
}));

vi.mock('../services/focusService', () => ({
  logFocusSession: vi.fn().mockResolvedValue({ _id: 'fs-1' }),
}));

vi.mock('../components/ShareCalendarModal', () => ({ default: () => null }));
vi.mock('../components/TemplateModal', () => ({ default: () => null }));

vi.mock('../context/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }),
}));

const sampleEvent: ScheduleEvent = {
  _id: 'ev-1',
  title: 'Học Giải Tích',
  description: 'Chương 3',
  startTime: '2026-12-10T09:00:00.000Z',
  endTime: '2026-12-10T10:30:00.000Z',
  color: '#1890ff',
  category: 'Học tập',
  tags: [],
  priority: 'medium',
  status: 'pending',
  isAllDay: false,
  createdBy: { _id: 'u1', username: 'alice', email: 'a@test.com', role: 'admin' },
  createdAt: '',
  updatedAt: '',
};

const baseCalendarProps = () => ({
  schedules: [sampleEvent],
  isAdmin: true,
  onCreate: vi.fn().mockResolvedValue(undefined),
  onUpdate: vi.fn().mockResolvedValue(undefined),
  onDelete: vi.fn().mockResolvedValue(undefined),
  onPatchTime: vi.fn().mockResolvedValue(undefined),
  onFilterChange: vi.fn(),
});

const HeaderWithGlobalPomodoro: React.FC = () => {
  const { openPomodoro, isActive, isRunning, timeLeft, mode, customTitle } = usePomodoro();
  return (
    <AppHeader
      theme="light"
      toggleTheme={vi.fn()}
      isMobile={false}
      isScrolled={false}
      isOnline={true}
      user={{ _id: 'u1', username: 'alice', role: 'admin' }}
      notifications={[]}
      loadingNotifs={false}
      onLoadNotifications={vi.fn()}
      onMarkRead={vi.fn()}
      onMarkAllRead={vi.fn()}
      onDeleteNotif={vi.fn()}
      onNotificationClick={vi.fn()}
      pushPermission="default"
      onTogglePush={vi.fn()}
      onPomodoroOpen={() => openPomodoro()}
      pomodoroStatus={{ isActive, isRunning, timeLeft, mode, title: customTitle }}
      onLogout={vi.fn()}
      onNavigateHome={vi.fn()}
    />
  );
};

describe('T07 fixes (CAL-11, CAL-12, CAL-13, CAL-14, POM-06)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsMobile = false;
    latestCalendarProps = null;
    localStorage.clear();
    localStorage.setItem('user', JSON.stringify({ _id: 'u1', username: 'alice', role: 'admin' }));
    act(() => {
      changeLanguage('vi');
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('CAL-11: collapses toolbar actions and FullCalendar header/footer on mobile (< 768px)', async () => {
    mockIsMobile = true;
    render(
      <I18nextProvider i18n={i18n}>
        <ScheduleCalendar {...baseCalendarProps()} />
      </I18nextProvider>
    );

    await waitFor(() => expect(latestCalendarProps).not.toBeNull());

    expect(screen.getByRole('button', { name: /Tạo sự kiện/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thêm thao tác' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Timeline/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Xuất dữ liệu/ })).not.toBeInTheDocument();

    expect(latestCalendarProps.headerToolbar).toEqual({
      left: 'prev,next',
      center: 'title',
      right: 'today',
    });
    expect(latestCalendarProps.footerToolbar).toEqual({
      center: 'dayGridMonth,timeGridDay,listWeek',
    });
  });

  it('CAL-12: passes isAdmin to ShortcutsHelpModal so admin sees N shortcut and regular user does not', async () => {
    const props = baseCalendarProps();
    const { rerender } = render(
      <I18nextProvider i18n={i18n}>
        <ScheduleCalendar {...props} isAdmin={true} />
      </I18nextProvider>
    );

    await waitFor(() => expect(latestCalendarProps).not.toBeNull());
    fireEvent.click(screen.getByText('Phím tắt'));
    expect(await screen.findByText('Tạo nhanh sự kiện mới (Quick Add)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));

    rerender(
      <I18nextProvider i18n={i18n}>
        <ScheduleCalendar {...props} isAdmin={false} />
      </I18nextProvider>
    );
    fireEvent.click(screen.getByText('Phím tắt'));
    expect(await screen.findByText('Phím tắt hệ thống')).toBeInTheDocument();
    expect(screen.queryByText('Tạo nhanh sự kiện mới (Quick Add)')).not.toBeInTheDocument();
  });

  it('CAL-12 & POM-06: shares one global Pomodoro timer across Header and Calendar with a live header mini-timer', async () => {
    const infoSpy = vi.spyOn(message, 'info').mockImplementation((() => {}) as any);

    render(
      <I18nextProvider i18n={i18n}>
        <PomodoroProvider>
          <HeaderWithGlobalPomodoro />
          <ScheduleCalendar {...baseCalendarProps()} />
          <PomodoroModal />
        </PomodoroProvider>
      </I18nextProvider>
    );

    await waitFor(() => expect(latestCalendarProps).not.toBeNull());

    // Initially no mini-timer is shown in the header
    expect(screen.queryByTestId('pomodoro-mini-timer')).not.toBeInTheDocument();

    // Start Pomodoro from the Header
    fireEvent.click(screen.getByRole('button', { name: 'Chế độ tập trung (Pomodoro)' }));
    expect(await screen.findByText('25:00')).toBeInTheDocument();

    vi.useFakeTimers();
    fireEvent.click(screen.getByTestId('pomodoro-start-pause'));

    // Advance 2 seconds so countdown updates in both modal and header mini-timer
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    const miniTimer = screen.getByTestId('pomodoro-mini-timer');
    expect(miniTimer).toHaveTextContent('24:58');

    // Close modal -> mini-timer remains visible in header
    const closeIcon = document.querySelector('.ant-modal-close') as HTMLElement;
    fireEvent.click(closeIcon);
    expect(screen.getByTestId('pomodoro-mini-timer')).toHaveTextContent('24:58');

    // Click Focus (Pomodoro) from EventDetailModal while timer is already running ->
    // opens the SAME global timer instead of launching a second independent instance
    vi.useRealTimers();
    act(() => {
      latestCalendarProps.eventClick({
        event: {
          id: sampleEvent._id,
          title: sampleEvent.title,
          allDay: false,
          start: new Date(sampleEvent.startTime),
          end: new Date(sampleEvent.endTime),
          startStr: sampleEvent.startTime,
          endStr: sampleEvent.endTime,
          extendedProps: { ...sampleEvent },
        },
      });
    });

    fireEvent.click(await screen.findByRole('button', { name: /Tập trung \(Pomodoro\)/ }));
    expect(infoSpy).toHaveBeenCalledWith('Bộ đếm Pomodoro đang chạy. Đã mở bộ đếm hiện tại.');
    // Only a single Pomodoro modal is mounted alongside EventDetailModal
    expect(screen.getAllByText('Chu kỳ Pomodoro (0/4 sessions):')).toHaveLength(1);

    // Pause timer -> mini-timer shows paused indicator
    fireEvent.click(screen.getByTestId('pomodoro-start-pause'));
    expect(screen.getByTestId('pomodoro-mini-timer')).toHaveTextContent('Tạm dừng');
  });

  it('CAL-13: TimelineView week mode covers days 29-31 and emits range updates when date or zoom changes', async () => {
    const onRangeChange = vi.fn();
    const monthEndStart = dayjs().endOf('month').hour(9).minute(0).second(0).millisecond(0);
    const monthEndEnd = monthEndStart.add(2, 'hour');
    const monthEndEvent: ScheduleEvent = {
      ...sampleEvent,
      _id: 'ev-month-end',
      title: 'Họp cuối tháng',
      startTime: monthEndStart.toISOString(),
      endTime: monthEndEnd.toISOString(),
    };

    const { container } = render(
      <I18nextProvider i18n={i18n}>
        <TimelineView schedules={[monthEndEvent]} onRangeChange={onRangeChange} />
      </I18nextProvider>
    );

    // Initial mount fetches the day window
    expect(onRangeChange).toHaveBeenCalledTimes(1);
    const [dayStartIso, dayEndIso] = onRangeChange.mock.calls[0];
    expect(dayjs(dayEndIso).diff(dayjs(dayStartIso), 'hour')).toBe(24);

    // Switch to "week" zoom: covers the entire month (4 or 5 weeks depending on daysInMonth)
    fireEvent.click(screen.getByText('Tuần'));

    await waitFor(() => expect(onRangeChange).toHaveBeenCalledTimes(2));
    const [weekStartIso, weekEndIso] = onRangeChange.mock.calls[1];
    const expectedWeeks = Math.ceil(dayjs().daysInMonth() / 7);
    expect(dayjs(weekEndIso).diff(dayjs(weekStartIso), 'week')).toBe(expectedWeeks);
    expect(dayjs(weekEndIso).valueOf()).toBeGreaterThanOrEqual(dayjs().endOf('month').valueOf());

    // Event on the last day of the month (e.g. day 30/31) is rendered, not cut off at day 28
    expect(screen.getByText('Họp cuối tháng')).toBeInTheDocument();

    // Change date via DatePicker -> triggers onRangeChange for the selected month
    const pickerInput = container.querySelector('.ant-picker-input input') as HTMLInputElement;
    fireEvent.mouseDown(pickerInput);
    fireEvent.click(pickerInput);
    const nextMonthBtn = await waitFor(() => {
      const btn = document.querySelector('.ant-picker-header-next-btn') as HTMLElement | null;
      expect(btn).not.toBeNull();
      return btn!;
    });
    fireEvent.click(nextMonthBtn);
    const cell15 = Array.from(document.querySelectorAll('.ant-picker-cell-in-view')).find(
      (el) => el.textContent?.trim() === '15'
    ) as HTMLElement;
    expect(cell15).toBeDefined();
    fireEvent.click(cell15);

    await waitFor(() => expect(onRangeChange).toHaveBeenCalledTimes(3));
    const [nextMonthStartIso, nextMonthEndIso] = onRangeChange.mock.calls[2];
    expect(dayjs(nextMonthStartIso).month()).toBe(dayjs().add(1, 'month').month());
    expect(dayjs(nextMonthEndIso).valueOf()).toBeGreaterThanOrEqual(
      dayjs().add(1, 'month').endOf('month').valueOf()
    );
  });

  it('CAL-13: ScheduleCalendar syncs TimelineView range changes via onFilterChange', async () => {
    const props = baseCalendarProps();
    render(
      <I18nextProvider i18n={i18n}>
        <ScheduleCalendar {...props} />
      </I18nextProvider>
    );

    await waitFor(() => expect(latestCalendarProps).not.toBeNull());
    fireEvent.click(screen.getByRole('button', { name: /Timeline/ }));

    await waitFor(() =>
      expect(props.onFilterChange).toHaveBeenCalledWith(
        expect.objectContaining({
          startTime: dayjs().startOf('day').toISOString(),
          endTime: dayjs().startOf('day').add(24, 'hour').toISOString(),
        })
      )
    );

    fireEvent.click(screen.getByText('Tuần'));
    const monthStart = dayjs().startOf('month');
    const monthWeeks = Math.ceil(dayjs().daysInMonth() / 7);
    await waitFor(() =>
      expect(props.onFilterChange).toHaveBeenCalledWith({
        startTime: monthStart.toISOString(),
        endTime: monthStart.add(monthWeeks, 'week').toISOString(),
      })
    );
  });

  it('CAL-14: removes legacy CreateSchedule page, route, sidebar item, and unused locale keys', async () => {
    const legacyPagePath = resolve(__dirname, '../pages/CreateSchedule.tsx');
    expect(existsSync(legacyPagePath)).toBe(false);

    const appSource = readFileSync(resolve(__dirname, '../App.tsx'), 'utf-8');
    expect(appSource).not.toContain('CreateSchedule');
    expect(appSource).not.toContain('create-schedule');

    render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={['/dashboard']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <CommonLayout />
        </MemoryRouter>
      </I18nextProvider>
    );

    await waitFor(() => expect(screen.getByText('TIMETABLE')).toBeInTheDocument());
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByText('Tạo lịch trình')).not.toBeInTheDocument();
  });
});
