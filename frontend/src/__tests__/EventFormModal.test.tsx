import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import dayjs from 'dayjs';
import { message } from 'antd';
import { EventFormModal } from '../components/EventFormModal';

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: vi.fn() },
  useTranslation: () => ({
    i18n: { language: 'vi', changeLanguage: vi.fn() },
    t: (key: string, fallback?: string | Record<string, unknown>) =>
      typeof fallback === 'string' ? fallback : key,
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
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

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

const renderOpenedCreateModal = (
  props: Partial<React.ComponentProps<typeof EventFormModal>> = {}
) => {
  const merged = { ...baseProps, ...props };
  const result = render(<EventFormModal {...merged} visible={false} />);
  result.rerender(<EventFormModal {...merged} visible={true} />);
  return result;
};

describe('EventFormModal submit, validation, edit & 409 conflict (OPS-03 / CAL-06 / CAL-22)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('submits a valid new event with prefilled range', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    renderOpenedCreateModal({
      onSubmit,
      initialRange: {
        start: dayjs('2026-10-21T14:00:00'),
        end: dayjs('2026-10-21T15:30:00'),
        isAllDay: false,
      },
    });

    await screen.findByDisplayValue('14:00 2026-10-21');
    fireEvent.change(screen.getByPlaceholderText('calendar.eventTitlePlaceholder'), {
      target: { value: 'Học nhóm' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'calendar.createNew' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Học nhóm',
        category: 'Work',
        priority: 'medium',
      }),
      'create',
      undefined
    );
  });

  it('blocks submit when title is empty or when startTime >= endTime', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const errSpy = vi.spyOn(message, 'error').mockImplementation((() => {}) as any);

    const { rerender } = renderOpenedCreateModal({
      onSubmit,
      initialRange: {
        start: dayjs('2026-10-21T16:00:00'),
        end: dayjs('2026-10-21T15:00:00'),
        isAllDay: false,
      },
    });

    // Missing title → antd validation blocks submit
    await screen.findByDisplayValue('16:00 2026-10-21');
    fireEvent.click(screen.getByRole('button', { name: 'calendar.createNew' }));
    await waitFor(() => {
      expect(screen.getByText('calendar.titleRequired')).toBeInTheDocument();
    });
    expect(onSubmit).not.toHaveBeenCalled();

    // Start after end → custom validation shows error and skips onSubmit
    fireEvent.change(screen.getByPlaceholderText('calendar.eventTitlePlaceholder'), {
      target: { value: 'Sai giờ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'calendar.createNew' }));
    await waitFor(() => expect(errSpy).toHaveBeenCalledWith('calendar.startTimeBeforeEndTime'));
    expect(onSubmit).not.toHaveBeenCalled();

    rerender(<EventFormModal {...baseProps} visible={false} onSubmit={onSubmit} />);
    errSpy.mockRestore();
  });

  it('loads existing event data in edit mode including custom reminder and submits edits', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <EventFormModal
        {...baseProps}
        mode="edit"
        onSubmit={onSubmit}
        event={{
          _id: 'ev1',
          title: 'Ôn thi',
          description: 'Chương 1-3',
          startTime: '2026-10-22T09:00:00',
          endTime: '2026-10-22T10:30:00',
          color: '#1890ff',
          category: 'Work',
          tags: ['toan'],
          priority: 'high',
          reminderMinutes: 45,
          status: 'pending',
          createdBy: { _id: 'u1', username: 'alice', email: 'a@test.com', role: 'user' as const },
          createdAt: '',
          updatedAt: '',
        }}
      />
    );

    const titleInput = await screen.findByDisplayValue('Ôn thi');
    expect(screen.getByDisplayValue('45')).toBeInTheDocument();
    fireEvent.change(titleInput, { target: { value: 'Ôn thi cuối kỳ' } });
    fireEvent.click(screen.getByRole('button', { name: 'calendar.saveChanges' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Ôn thi cuối kỳ',
        reminderMinutes: 45,
        tags: ['toan'],
      }),
      'edit',
      undefined
    );
  });

  it('displays 409 conflicts, lets user apply suggested slot or save anyway with force=true', async () => {
    const conflictErr = {
      response: {
        status: 409,
        data: {
          conflicts: [
            {
              _id: 'c1',
              title: 'Họp lớp',
              startTime: '2026-10-21T14:00:00.000Z',
              endTime: '2026-10-21T15:00:00.000Z',
            },
          ],
          suggestedSlot: {
            suggestedStart: '2026-10-21T16:00:00',
            suggestedEnd: '2026-10-21T17:30:00',
          },
        },
      },
    };
    const onSubmit = vi
      .fn()
      .mockRejectedValueOnce(conflictErr)
      .mockResolvedValueOnce(undefined);
    const consoleErr = vi.spyOn(console, 'error').mockImplementation(() => {});

    renderOpenedCreateModal({
      onSubmit,
      initialRange: {
        start: dayjs('2026-10-21T14:00:00'),
        end: dayjs('2026-10-21T15:30:00'),
        isAllDay: false,
      },
    });

    await screen.findByDisplayValue('14:00 2026-10-21');
    fireEvent.change(screen.getByPlaceholderText('calendar.eventTitlePlaceholder'), {
      target: { value: 'Trùng giờ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'calendar.createNew' }));

    expect(await screen.findByText('Họp lớp')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'calendar.saveAnyway' })).toBeInTheDocument();

    // Force save retries with { force: true }
    fireEvent.click(screen.getByRole('button', { name: 'calendar.saveAnyway' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));
    expect(onSubmit).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'Trùng giờ' }),
      'create',
      { force: true }
    );

    // Re-trigger conflict to verify applying suggested slot updates the range
    onSubmit.mockRejectedValueOnce(conflictErr);
    fireEvent.click(screen.getByRole('button', { name: 'calendar.createNew' }));
    const moveBtn = await screen.findByRole('button', { name: /Dời sang/ });
    fireEvent.click(moveBtn);

    expect(await screen.findByDisplayValue('16:00 2026-10-21')).toBeInTheDocument();
    expect(screen.getByDisplayValue('17:30 2026-10-21')).toBeInTheDocument();
    expect(screen.queryByText('Họp lớp')).not.toBeInTheDocument();
    consoleErr.mockRestore();
  });
});
