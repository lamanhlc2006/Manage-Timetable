import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n, { changeLanguage } from '../i18n';
import { ScheduleCalendar } from '../components/ScheduleCalendar';
import { CategoryManagementModal } from '../components/CategoryManagementModal';
import { CalendarFilterPopover } from '../components/CalendarFilterPopover';
import { Settings } from '../pages/Settings';

let mockUserRole: 'user' | 'admin' = 'user';

vi.mock('@fullcalendar/react', () => ({
  default: React.forwardRef((_props: any, ref: any) => {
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

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u1', username: 'tester', email: 't@example.com', role: mockUserRole },
    loading: false,
    refreshProfile: vi.fn(),
  }),
}));

vi.mock('../context/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }),
}));

vi.mock('../services/categoryService', () => ({
  fetchCategories: vi.fn().mockResolvedValue([
    { _id: 'c-sys', name: 'Học tập', color: '#1890ff', icon: '📚', isSystem: true },
    { _id: 'c-own', name: 'Gym', color: '#52c41a', icon: '🏃', isSystem: false },
  ]),
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
  deleteCategory: vi.fn(),
}));

vi.mock('../services/tagService', () => ({
  fetchTags: vi.fn().mockResolvedValue([]),
  createTagApi: vi.fn(),
  updateTag: vi.fn(),
  deleteTag: vi.fn(),
}));

vi.mock('../services/userService', () => ({
  fetchUsers: vi.fn().mockResolvedValue({ users: [], total: 0, page: 1, pages: 0 }),
  fetchMyProfile: vi.fn().mockResolvedValue({
    username: 'tester',
    email: 't@example.com',
    bufferMinutes: 0,
    timezone: 'Asia/Ho_Chi_Minh',
    hasCustomTimezone: false,
    emailNotifications: false,
    notificationEmail: '',
    calendarFeedToken: '',
  }),
  updateProfile: vi.fn(),
  changePassword: vi.fn(),
  generateFeedToken: vi.fn(),
  revokeFeedToken: vi.fn(),
}));

vi.mock('../services/googleSyncService', () => ({
  getGoogleAuthUrl: vi.fn(),
  getGoogleSyncStatus: vi.fn().mockResolvedValue({ connected: false, syncEnabled: false, lastSyncAt: null }),
  toggleGoogleSync: vi.fn(),
  disconnectGoogle: vi.fn(),
  syncGoogleNow: vi.fn(),
}));

vi.mock('../components/ShareCalendarModal', () => ({ default: () => null }));
vi.mock('../components/TemplateModal', () => ({ default: () => null }));

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
);

describe('T09 Category permissions & Filter debounce cleanup (CAT-04, FLT-02)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUserRole = 'user';
    localStorage.clear();
    localStorage.setItem('user', JSON.stringify({ _id: 'u1', username: 'tester', role: 'user' }));
    act(() => {
      changeLanguage('vi');
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('CAT-04: lets regular users open CategoryManagementModal from ScheduleCalendar and manage only personal categories', async () => {
    render(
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

    const manageBtn = await screen.findByRole('button', { name: /Quản lý danh mục/ });
    fireEvent.click(manageBtn);

    expect(await screen.findByText('Gym')).toBeInTheDocument();
    // Regular user gets Edit + Delete only on personal category ("Gym"), while system ("Học tập") has System tag only
    expect(screen.getAllByRole('button', { name: 'Chỉnh sửa' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Xóa' })).toHaveLength(1);
    expect(screen.getByText('Hệ thống')).toBeInTheDocument();
  });

  it('CAT-04: lets admins edit (but not delete) system categories in both CategoryManagementModal and Settings', async () => {
    const sampleCategories = [
      { _id: 'c-sys', name: 'Học tập', color: '#1890ff', icon: '📚', isSystem: true },
      { _id: 'c-own', name: 'Gym', color: '#52c41a', icon: '🏃', isSystem: false },
    ];

    const { unmount } = render(
      <CategoryManagementModal
        visible={true}
        onClose={vi.fn()}
        categories={sampleCategories}
        onCategoryChange={vi.fn()}
        isAdmin={true}
      />,
      { wrapper }
    );

    expect(await screen.findByText('Học tập')).toBeInTheDocument();
    // Both system and personal have Edit, only personal has Delete
    expect(screen.getAllByRole('button', { name: 'Chỉnh sửa' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Xóa' })).toHaveLength(1);
    unmount();

    mockUserRole = 'admin';
    render(<Settings />, { wrapper });
    fireEvent.click(await screen.findByText('Quản lý danh mục sự kiện'));
    await screen.findByText('Gym');
    expect(screen.getAllByRole('button', { name: 'Chỉnh sửa' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Xóa' })).toHaveLength(1);
  });

  it('FLT-02: clears pending keyword debounce timer on unmount and when clearing filters', async () => {
    const onFilterChange = vi.fn();

    const { unmount } = render(
      <CalendarFilterPopover
        isAdmin={false}
        categoriesList={[]}
        tagsList={[]}
        usersList={[]}
        onFilterChange={onFilterChange}
        currentRange={{ start: '2026-12-01T00:00:00.000Z', end: '2026-12-31T23:59:59.999Z' }}
        selectedTags={[]}
        onSelectedTagsChange={vi.fn()}
      />,
      { wrapper }
    );

    fireEvent.click(screen.getByRole('button', { name: /Bộ lọc tìm kiếm/ }));
    const keywordInput = await screen.findByPlaceholderText('Tìm tiêu đề, mô tả...');

    vi.useFakeTimers();
    fireEvent.change(keywordInput, { target: { value: 'Toan' } });

    // Unmount before 500ms debounce expires → timer must be cleared
    unmount();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onFilterChange).not.toHaveBeenCalled();

    // Also verify clearing filters cancels a pending keyword debounce
    vi.useRealTimers();
    render(
      <CalendarFilterPopover
        isAdmin={false}
        categoriesList={[]}
        tagsList={[]}
        usersList={[]}
        onFilterChange={onFilterChange}
        currentRange={{ start: '2026-12-01T00:00:00.000Z', end: '2026-12-31T23:59:59.999Z' }}
        selectedTags={[]}
        onSelectedTagsChange={vi.fn()}
      />,
      { wrapper }
    );

    fireEvent.click(screen.getByRole('button', { name: /Bộ lọc tìm kiếm/ }));
    const secondInput = await screen.findByPlaceholderText('Tìm tiêu đề, mô tả...');

    vi.useFakeTimers();
    fireEvent.change(secondInput, { target: { value: 'StaleQuery' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
    expect(onFilterChange).toHaveBeenCalledTimes(1);
    expect(onFilterChange).toHaveBeenLastCalledWith(expect.objectContaining({ keyword: undefined }));

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onFilterChange).toHaveBeenCalledTimes(1);
  });
});
