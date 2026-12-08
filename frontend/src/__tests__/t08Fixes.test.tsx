import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import dayjs from 'dayjs';
import i18n, { changeLanguage } from '../i18n';
import { EventFormModal } from '../components/EventFormModal';
import { ScheduleCalendar } from '../components/ScheduleCalendar';
import type { ScheduleEvent } from '../services/scheduleService';

let latestCalendarProps: any = null;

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

vi.mock('../components/ShareCalendarModal', () => ({ default: () => null }));
vi.mock('../components/TemplateModal', () => ({ default: () => null }));

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
);

describe('T08 Recurrence Frontend Fixes (REC-10, REC-11)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    latestCalendarProps = null;
    localStorage.clear();
    localStorage.setItem('user', JSON.stringify({ _id: 'u1', username: 'alice', role: 'user' }));
    act(() => {
      changeLanguage('vi');
    });
  });

  it('REC-10: sends instanceDate when dragging a recurring virtual occurrence', async () => {
    const ownCreator = { _id: 'u1', username: 'alice', email: 'a@test.com', role: 'user' as const };
    const recurringOccurrence: ScheduleEvent = {
      _id: 'master1_1791187200000',
      title: 'Họp định kỳ',
      startTime: new Date(1791187200000).toISOString(),
      endTime: new Date(1791190800000).toISOString(),
      color: '#1890ff',
      category: 'Học tập',
      priority: 'medium',
      status: 'pending',
      recurrence: { type: 'daily', interval: 1 },
      createdBy: ownCreator,
      createdAt: '',
      updatedAt: '',
    };

    const onPatchTime = vi.fn().mockResolvedValue({ _id: 'exc-1' });
    render(
      <ScheduleCalendar
        schedules={[recurringOccurrence]}
        isAdmin={false}
        onCreate={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onPatchTime={onPatchTime}
        onFilterChange={vi.fn()}
      />,
      { wrapper }
    );

    await waitFor(() => expect(latestCalendarProps).not.toBeNull());

    await act(async () => {
      await latestCalendarProps.eventDrop({
        event: {
          id: 'master1_1791187200000',
          allDay: false,
          start: new Date(1791194400000),
          end: new Date(1791198000000),
          startStr: new Date(1791194400000).toISOString(),
          endStr: new Date(1791198000000).toISOString(),
          extendedProps: { createdBy: ownCreator },
        },
        oldEvent: {
          id: 'master1_1791187200000',
          allDay: false,
          start: new Date(1791187200000),
          end: new Date(1791190800000),
          startStr: new Date(1791187200000).toISOString(),
          endStr: new Date(1791190800000).toISOString(),
        },
        revert: vi.fn(),
      });
    });

    // Confirm default 'current' scope in RecurrenceChoiceModal
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }));

    await waitFor(() =>
      expect(onPatchTime).toHaveBeenCalledWith(
        'master1_1791187200000',
        new Date(1791194400000).toISOString(),
        new Date(1791198000000).toISOString(),
        'current',
        false,
        new Date(1791187200000).toISOString()
      )
    );
  });

  it('REC-11: requires at least one weekday when recurrence type is custom in EventFormModal', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <EventFormModal
        visible={true}
        mode="create"
        event={null}
        categoriesList={[{ name: 'Học tập', color: '#1890ff' }]}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        initialRange={{
          start: dayjs('2027-09-06T09:00:00'),
          end: dayjs('2027-09-06T10:00:00'),
          isAllDay: false,
        }}
      />,
      { wrapper }
    );

    fireEvent.change(await screen.findByPlaceholderText('Ví dụ: Lớp học ReactJS, Họp giao ban,...'), {
      target: { value: 'Lịch tùy chỉnh' },
    });

    // Switch recurrenceType select to "Tùy chỉnh (Custom)"
    const recurrenceLabel = screen.getByText('Lặp lại');
    const recurrenceSelect = recurrenceLabel.closest('.ant-form-item')!.querySelector('.ant-select-selector')!;
    fireEvent.mouseDown(recurrenceSelect);
    fireEvent.click(await screen.findByText('Tùy chỉnh (Custom)'));

    // Submit without selecting any weekdays
    fireEvent.click(screen.getByRole('button', { name: 'Tạo mới' }));

    expect(await screen.findByText('Vui lòng chọn ít nhất 1 ngày lặp trong tuần!')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
