import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { message, notification, Modal } from 'antd';
import i18n, { changeLanguage } from '../i18n';
import { ScheduleCalendar } from '../components/ScheduleCalendar';
import type { ScheduleEvent } from '../services/scheduleService';

let latestCalendarProps: any = null;
const gotoDateSpy = vi.fn();
const unselectSpy = vi.fn();

vi.mock('@fullcalendar/react', () => ({
  default: React.forwardRef((props: any, ref: any) => {
    latestCalendarProps = props;
    React.useImperativeHandle(ref, () => ({
      getApi: () => ({
        today: vi.fn(),
        changeView: vi.fn(),
        prev: vi.fn(),
        next: vi.fn(),
        gotoDate: gotoDateSpy,
        unselect: unselectSpy,
      }),
    }));
    return <div data-testid="fullcalendar-mock" data-event-count={props.events?.length ?? 0} />;
  }),
}));

vi.mock('../services/categoryService', () => ({
  fetchCategories: vi.fn().mockResolvedValue([
    { _id: 'c1', name: 'Học tập', color: '#1890ff', isSystem: true },
  ]),
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
  deleteCategory: vi.fn(),
}));

vi.mock('../services/tagService', () => ({
  fetchTags: vi.fn().mockResolvedValue([
    { _id: 't1', name: 'toan', color: '#1890ff' },
  ]),
}));

vi.mock('../services/userService', () => ({
  fetchUsers: vi.fn().mockResolvedValue({ users: [], total: 0, page: 1, pages: 0 }),
}));

vi.mock('../utils/useIsMobile', () => ({
  useIsMobile: () => false,
}));

vi.mock('../components/ShareCalendarModal', () => ({
  default: () => null,
}));

vi.mock('../components/TemplateModal', () => ({
  default: () => null,
}));

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
);

const ownEvent: ScheduleEvent = {
  _id: 'ev-own',
  title: 'Học Toán',
  description: 'Ôn tập',
  startTime: '2026-10-21T09:00:00.000Z',
  endTime: '2026-10-21T10:00:00.000Z',
  color: '#1890ff',
  category: 'Học tập',
  tags: ['toan'],
  priority: 'medium',
  status: 'pending',
  isAllDay: false,
  createdBy: { _id: 'u1', username: 'alice', email: 'a@test.com', role: 'user' },
  createdAt: '',
  updatedAt: '',
};

const otherUsersEvent: ScheduleEvent = {
  ...ownEvent,
  _id: 'ev-other',
  title: 'Lịch người khác',
  createdBy: { _id: 'u2', username: 'bob', email: 'b@test.com', role: 'user' },
};

const baseProps = () => ({
  schedules: [ownEvent, otherUsersEvent],
  isAdmin: false,
  onCreate: vi.fn().mockResolvedValue(undefined),
  onUpdate: vi.fn().mockResolvedValue(undefined),
  onDelete: vi.fn().mockResolvedValue(undefined),
  onPatchTime: vi.fn().mockResolvedValue(undefined),
  onFilterChange: vi.fn(),
});

describe('ScheduleCalendar component flows (OPS-03 / CAL-02 / CAL-04 / CAL-07 / CAL-10 / FLT-01)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    latestCalendarProps = null;
    localStorage.clear();
    localStorage.setItem('user', JSON.stringify({ _id: 'u1', username: 'alice', role: 'user' }));
    act(() => {
      changeLanguage('vi');
    });
  });

  it('opens EventFormModal pre-filled with the selected time slot on week view (CAL-02)', async () => {
    render(<ScheduleCalendar {...baseProps()} />, { wrapper });

    await waitFor(() => expect(latestCalendarProps).not.toBeNull());

    act(() => {
      latestCalendarProps.select({
        start: new Date(2026, 9, 21, 14, 0, 0),
        end: new Date(2026, 9, 21, 15, 30, 0),
        allDay: false,
        view: { calendar: { unselect: unselectSpy } },
      });
    });

    expect(await screen.findByDisplayValue('14:00 2026-10-21')).toBeInTheDocument();
    expect(screen.getByDisplayValue('15:30 2026-10-21')).toBeInTheDocument();
    expect(unselectSpy).toHaveBeenCalledTimes(1);
  });

  it('reverts drag-and-drop by a regular user on another user’s event and warns', async () => {
    const props = baseProps();
    const warnSpy = vi.spyOn(message, 'warning').mockImplementation((() => {}) as any);
    const revert = vi.fn();

    render(<ScheduleCalendar {...props} />, { wrapper });
    await waitFor(() => expect(latestCalendarProps).not.toBeNull());

    await act(async () => {
      await latestCalendarProps.eventDrop({
        event: {
          id: 'ev-other',
          allDay: false,
          start: new Date('2026-10-21T11:00:00.000Z'),
          end: new Date('2026-10-21T12:00:00.000Z'),
          startStr: '2026-10-21T11:00:00.000Z',
          endStr: '2026-10-21T12:00:00.000Z',
          extendedProps: { createdBy: otherUsersEvent.createdBy },
        },
        revert,
      });
    });

    expect(revert).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith('Bạn không có quyền di chuyển sự kiện này.');
    expect(props.onPatchTime).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('switches isAllDay to false when dragging an all-day event onto timed slots and offers undo (CAL-04)', async () => {
    const props = baseProps();
    const notifSpy = vi.spyOn(notification, 'info').mockImplementation((() => {}) as any);

    render(<ScheduleCalendar {...props} />, { wrapper });
    await waitFor(() => expect(latestCalendarProps).not.toBeNull());

    await act(async () => {
      await latestCalendarProps.eventDrop({
        event: {
          id: 'ev-own',
          allDay: false,
          start: new Date('2026-10-21T10:00:00.000Z'),
          end: new Date('2026-10-21T11:00:00.000Z'),
          startStr: '2026-10-21T10:00:00.000Z',
          endStr: '2026-10-21T11:00:00.000Z',
          extendedProps: { createdBy: ownEvent.createdBy },
        },
        oldEvent: {
          id: 'ev-own',
          allDay: true,
          start: new Date(2026, 9, 21, 0, 0, 0),
          end: null,
          startStr: '2026-10-21',
          endStr: '',
        },
        revert: vi.fn(),
      });
    });

    expect(props.onPatchTime).toHaveBeenCalledWith(
      'ev-own',
      '2026-10-21T10:00:00.000Z',
      '2026-10-21T11:00:00.000Z',
      undefined,
      false
    );
    expect(notifSpy).toHaveBeenCalledTimes(1);
    notifSpy.mockRestore();
  });

  it('asks for confirmation before deleting via Delete key and scopes recurring deletes (CAL-07)', async () => {
    const props = baseProps();
    const confirmSpy = vi.spyOn(Modal, 'confirm').mockImplementation((() => ({ destroy: vi.fn(), update: vi.fn() })) as any);

    render(<ScheduleCalendar {...props} />, { wrapper });
    await waitFor(() => expect(latestCalendarProps).not.toBeNull());

    // Open single event detail then press Delete → Modal.confirm opens
    act(() => {
      latestCalendarProps.eventClick({
        event: {
          id: 'ev-own',
          title: 'Học Toán',
          allDay: false,
          start: new Date('2026-10-21T09:00:00.000Z'),
          end: new Date('2026-10-21T10:00:00.000Z'),
          startStr: '2026-10-21T09:00:00.000Z',
          endStr: '2026-10-21T10:00:00.000Z',
          extendedProps: { ...ownEvent },
        },
      });
    });

    expect(await screen.findByText('Chi tiết sự kiện')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Delete', code: 'Delete' });
    expect(confirmSpy).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Học Toán' })
    );
    confirmSpy.mockRestore();

    // Open recurring virtual occurrence → click Delete → confirm Popconfirm → RecurrenceChoiceModal defaults to 'current'
    act(() => {
      latestCalendarProps.eventClick({
        event: {
          id: 'master_1700000000000',
          title: 'Lặp tuần',
          allDay: false,
          start: new Date('2026-10-21T09:00:00.000Z'),
          end: new Date('2026-10-21T10:00:00.000Z'),
          startStr: '2026-10-21T09:00:00.000Z',
          endStr: '2026-10-21T10:00:00.000Z',
          extendedProps: {
            ...ownEvent,
            recurrence: { type: 'weekly', interval: 1 },
          },
        },
      });
    });

    fireEvent.click(await screen.findByRole('button', { name: /Xóa/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Có' }));
    expect(await screen.findByText('Tác vụ lịch trình lặp lại')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() =>
      expect(props.onDelete).toHaveBeenCalledWith('master_1700000000000', 'current')
    );
  });

  it('switches to Timeline view, opens event details without crashing, and keeps tag filters across date navigation (FLT-01 / CAL-10)', async () => {
    const props = baseProps();
    const todayStart = new Date();
    todayStart.setHours(10, 0, 0, 0);
    const todayEnd = new Date();
    todayEnd.setHours(11, 0, 0, 0);
    const todayEvent: ScheduleEvent = {
      ...ownEvent,
      _id: 'ev-today',
      title: 'Sự kiện Timeline',
      startTime: todayStart.toISOString(),
      endTime: todayEnd.toISOString(),
    };

    const { rerender } = render(
      <ScheduleCalendar {...props} schedules={[todayEvent]} />,
      { wrapper }
    );

    // Wait for tags to load in TagFilterBar, toggle #toan, then trigger datesSet
    const tagChip = await screen.findByText('#toan');
    fireEvent.click(tagChip);
    expect(props.onFilterChange).toHaveBeenCalledWith({ tags: ['toan'] });

    await waitFor(() => expect(latestCalendarProps).not.toBeNull());
    act(() => {
      latestCalendarProps.datesSet({
        start: new Date('2026-11-01T00:00:00.000Z'),
        end: new Date('2026-12-01T00:00:00.000Z'),
      });
    });
    await waitFor(() =>
      expect(props.onFilterChange).toHaveBeenCalledWith({
        startTime: '2026-11-01T00:00:00.000Z',
        endTime: '2026-12-01T00:00:00.000Z',
      })
    );
    // Tag stays selected after navigation
    expect(screen.getByText('✓ #toan')).toBeInTheDocument();

    // focusEvent jumps calendar and fires onFocusEventHandled (CAL-10)
    const onFocusEventHandled = vi.fn();
    rerender(
      <ScheduleCalendar
        {...props}
        schedules={[todayEvent]}
        focusEvent={ownEvent}
        onFocusEventHandled={onFocusEventHandled}
      />
    );
    expect(gotoDateSpy).toHaveBeenCalledWith(ownEvent.startTime);
    expect(onFocusEventHandled).toHaveBeenCalledTimes(1);

    // Toggle Timeline view and click an event
    fireEvent.click(screen.getByRole('button', { name: /Timeline/ }));
    const timelineItem = await screen.findByText('Sự kiện Timeline');
    fireEvent.click(timelineItem);
    expect(await screen.findByText('Chi tiết sự kiện')).toBeInTheDocument();
  });
});
