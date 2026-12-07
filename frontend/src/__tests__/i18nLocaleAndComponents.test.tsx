import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, renderHook } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import dayjs from 'dayjs';
import vi_VN from 'antd/locale/vi_VN';
import en_US from 'antd/locale/en_US';
import i18n, { changeLanguage } from '../i18n';
import { useAppLocale } from '../utils/useAppLocale';
import { QuickAddModal } from '../components/QuickAddModal';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { EventDetailModal } from '../components/EventDetailModal';
import { CategoryManagementModal } from '../components/CategoryManagementModal';
import { ScheduleCalendar } from '../components/ScheduleCalendar';
import { changePassword } from '../services/userService';
import { parseIcsFallback } from '../utils/icsImport';

vi.mock('../services/categoryService', () => ({
  fetchCategories: vi.fn().mockResolvedValue([]),
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
  deleteCategory: vi.fn(),
}));

vi.mock('../services/tagService', () => ({
  fetchTags: vi.fn().mockResolvedValue([]),
}));

vi.mock('../services/userService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/userService')>();
  return {
    ...actual,
    fetchUsers: vi.fn().mockResolvedValue({ users: [], total: 0, page: 1, pages: 0 }),
  };
});

vi.mock('../components/ShareCalendarModal', () => ({
  default: () => null,
}));

vi.mock('../components/TemplateModal', () => ({
  default: () => null,
}));

vi.mock('../services/shareService', () => ({
  createShareLink: vi.fn(),
  getMyShareLinks: vi.fn().mockResolvedValue([
    {
      _id: 's1',
      token: 'tok1',
      permission: 'view',
      isActive: true,
      accessCount: 0,
      createdAt: '2026-12-01T00:00:00Z',
      expiresAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(),
    },
    {
      _id: 's2',
      token: 'tok2',
      permission: 'view',
      isActive: true,
      accessCount: 0,
      createdAt: '2026-12-01T00:00:00Z',
    },
  ]),
  deleteShareLink: vi.fn(),
  updateShareLink: vi.fn(),
}));

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
);

describe('useAppLocale & i18n fixes (I18N-02, I18N-03, I18N-04)', () => {
  beforeEach(() => {
    localStorage.clear();
    act(() => {
      changeLanguage('vi');
    });
  });

  afterEach(() => {
    act(() => {
      changeLanguage('vi');
    });
  });

  it('useAppLocale keeps i18next, dayjs, antd, Intl, and FullCalendar in sync (I18N-04)', () => {
    const { result } = renderHook(() => useAppLocale(), { wrapper });

    expect(result.current.locale).toBe('vi');
    expect(result.current.dayjsLocale).toBe('vi');
    expect(result.current.intlLocale).toBe('vi-VN');
    expect(result.current.antdLocale).toBe(vi_VN);
    expect(result.current.fullCalendarLocale).toBe('vi');
    expect(result.current.fullCalendarLocales.some((l) => l.code === 'vi')).toBe(true);
    expect(dayjs.locale()).toBe('vi');

    act(() => {
      changeLanguage('en');
    });

    expect(result.current.locale).toBe('en');
    expect(result.current.dayjsLocale).toBe('en');
    expect(result.current.intlLocale).toBe('en-US');
    expect(result.current.antdLocale).toBe(en_US);
    expect(result.current.fullCalendarLocale).toBe('en');
    expect(dayjs.locale()).toBe('en');
  });

  it('QuickAddModal shows translated strings without raw keys or Vietnamese in EN (I18N-02/03)', () => {
    act(() => {
      changeLanguage('en');
    });

    render(
      <QuickAddModal visible={true} onCancel={vi.fn()} onSubmit={vi.fn()} />,
      { wrapper }
    );

    expect(screen.getByText('Quick Add Schedule')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Event title (e.g. Math class)')).toBeInTheDocument();
    expect(screen.getByText(/uses the "Study" category and Medium priority/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('Học tập');
    expect(document.body.textContent).not.toContain('calendar.');
  });

  it('ErrorBoundary renders translated fallback UI in EN (I18N-03)', () => {
    act(() => {
      changeLanguage('en');
    });

    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const Boom = () => {
      throw new Error('boom');
    };

    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
      { wrapper }
    );

    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByText('Sign in again')).toBeInTheDocument();
    expect(screen.getByText('Reload page')).toBeInTheDocument();
    spy.mockRestore();
  });

  it('EventDetailModal translates all fields and labels in EN (I18N-03)', () => {
    act(() => {
      changeLanguage('en');
    });

    render(
      <EventDetailModal
        visible={true}
        event={{
          _id: 'e1',
          title: 'Team Sync',
          description: 'Discuss milestones',
          startTime: '2026-12-08T09:00:00.000Z',
          endTime: '2026-12-08T10:00:00.000Z',
          color: '#1890ff',
          category: 'Work',
          tags: ['urgent'],
          priority: 'high',
          status: 'pending',
          isAllDay: true,
          isException: true,
          reminderMinutes: 10,
          recurrence: { type: 'weekly', interval: 2, endDate: '2026-12-31T00:00:00.000Z' },
          createdBy: { _id: 'u1', username: 'alice', email: 'a@b.com', role: 'admin' },
          createdAt: '',
          updatedAt: '',
        }}
        onClose={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onStartPomodoro={vi.fn()}
        categoriesList={[]}
        isAdmin={true}
      />,
      { wrapper }
    );

    expect(screen.getByText('Time:')).toBeInTheDocument();
    expect(screen.getByText('All day')).toBeInTheDocument();
    expect(screen.getByText('Notes:')).toBeInTheDocument();
    expect(screen.getByText('Category:')).toBeInTheDocument();
    expect(screen.getByText('High')).toBeInTheDocument();
    expect(screen.getByText(/Repeats every 2 week\(s\)/)).toBeInTheDocument();
    expect(screen.getByText(/until 31\/12\/2026/)).toBeInTheDocument();
    expect(screen.getByText('10 min')).toBeInTheDocument();
    expect(screen.getByText('Individual exception')).toBeInTheDocument();
    expect(screen.getByText('Delete')).toBeInTheDocument();
    expect(screen.getByText('Edit')).toBeInTheDocument();
  });

  it('CategoryManagementModal renders EN labels and placeholders (I18N-03)', () => {
    act(() => {
      changeLanguage('en');
    });

    render(
      <CategoryManagementModal
        visible={true}
        onClose={vi.fn()}
        categories={[
          { _id: 'c1', name: 'Work', color: '#1890ff', icon: '💼', isSystem: true },
          { _id: 'c2', name: 'Side', color: '#52c41a', icon: '🚀', isSystem: false },
        ]}
        onCategoryChange={vi.fn()}
      />,
      { wrapper }
    );

    expect(screen.getByPlaceholderText('Category name...')).toBeInTheDocument();
    expect(screen.getByText('Add')).toBeInTheDocument();
    expect(screen.getByText('System')).toBeInTheDocument();
    expect(screen.getByText('Edit')).toBeInTheDocument();
    expect(screen.getByText('Delete')).toBeInTheDocument();
  });

  it('ScheduleCalendar switches FullCalendar locale headers between vi and en (I18N-04)', async () => {
    const { container } = render(
      <ScheduleCalendar
        schedules={[]}
        isAdmin={false}
        onCreate={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onFilterChange={vi.fn()}
      />,
      { wrapper }
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText('Phím tắt')).toBeInTheDocument();
    expect(container.querySelector('.fc-col-header-cell-cushion')?.textContent).toMatch(/Thứ 2|Th 2|T2/);

    await act(async () => {
      changeLanguage('en');
    });

    expect(screen.getByText('Shortcuts')).toBeInTheDocument();
    expect(container.querySelector('.fc-col-header-cell-cushion')?.textContent).toBe('Mon');
  });

  it('ShareCalendarModal uses active locale for relative expiration and no-expiry text (I18N-04)', async () => {
    act(() => {
      changeLanguage('en');
    });

    const actualShareModal = await vi.importActual<{ default: React.ComponentType<{ open: boolean; onClose: () => void }> }>('../components/ShareCalendarModal');
    const RealShareModal = actualShareModal.default;

    render(<RealShareModal open={true} onClose={vi.fn()} />, { wrapper });

    expect(await screen.findByText('No expiration')).toBeInTheDocument();
    expect(screen.getByText(/in \d+ days/)).toBeInTheDocument();
  });

  it('services follow active i18n language in offline mode and ICS import (I18N-03)', async () => {
    localStorage.setItem('offlineMode', 'true');
    act(() => {
      changeLanguage('en');
    });

    const pwdRes = await changePassword({ currentPassword: 'a', newPassword: 'b' });
    expect(pwdRes.message).toBe('Password changed successfully (Offline Mode)');

    const [ev] = parseIcsFallback('BEGIN:VEVENT\nDTSTART:20261116T090000\nDTEND:20261116T100000\nEND:VEVENT');
    expect(ev.title).toBe('Imported event');
    expect(ev.category).toBe('Imported from .ics');
  });
});
