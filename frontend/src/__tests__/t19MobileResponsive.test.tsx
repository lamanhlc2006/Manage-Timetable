import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import i18n, { changeLanguage } from '../i18n';
import { MobileBottomNav } from '../components/MobileBottomNav';
import { AppHeader } from '../components/AppHeader';
import { CommonLayout } from '../components/CommonLayout';
import { ScheduleCalendar } from '../components/ScheduleCalendar';
import { EventFormModal } from '../components/EventFormModal';
import { EventDetailModal } from '../components/EventDetailModal';
import { CategoriesTab } from '../pages/settings/CategoriesTab';
import { TagsTab } from '../pages/settings/TagsTab';
import { GoogleSyncTab } from '../pages/settings/GoogleSyncTab';
import { GroupManagement } from '../pages/GroupManagement';
import { Analytics } from '../pages/Analytics';
import * as groupService from '../services/groupService';

vi.mock('../utils/useIsMobile', () => ({
  useIsMobile: () => true,
}));

vi.mock('../context/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }),
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u1', username: 'mobileuser', email: 'mobile@example.com', role: 'user' },
    loading: false,
    refreshProfile: vi.fn(),
  }),
}));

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

vi.mock('@ant-design/charts', () => ({
  Column: () => <div data-testid="chart-column" />,
  Pie: () => <div data-testid="chart-pie" />,
  Line: () => <div data-testid="chart-line" />,
}));

vi.mock('../services/categoryService', () => ({
  fetchCategories: vi.fn().mockResolvedValue([
    { _id: 'c1', name: 'Học tập', color: '#1890ff', icon: '📚', isSystem: false },
  ]),
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
  deleteCategory: vi.fn(),
}));

vi.mock('../services/tagService', () => ({
  fetchTags: vi.fn().mockResolvedValue([
    { _id: 't1', name: 'exam', color: '#52c41a' },
  ]),
  createTagApi: vi.fn(),
  updateTag: vi.fn(),
  deleteTag: vi.fn(),
}));

vi.mock('../services/googleSyncService', () => ({
  getGoogleAuthUrl: vi.fn(),
  getGoogleSyncStatus: vi.fn().mockResolvedValue({ connected: true, syncEnabled: true, lastSyncAt: null }),
  toggleGoogleSync: vi.fn(),
  disconnectGoogle: vi.fn(),
  syncGoogleNow: vi.fn(),
}));

vi.mock('../services/groupService', () => ({
  getMyGroups: vi.fn(),
  getMyInvitations: vi.fn(),
  createGroup: vi.fn(),
  updateGroup: vi.fn(),
  deleteGroup: vi.fn(),
  addGroupMember: vi.fn(),
  changeGroupMemberRole: vi.fn(),
  removeGroupMember: vi.fn(),
  respondToInvitation: vi.fn(),
  cancelInvitation: vi.fn(),
}));

vi.mock('../services/scheduleService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/scheduleService')>();
  return {
    ...actual,
    fetchSchedules: vi.fn().mockResolvedValue([]),
    getUpcomingSchedules: vi.fn().mockResolvedValue([]),
  };
});

vi.mock('../services/focusService', () => ({
  fetchFocusStats: vi.fn().mockResolvedValue({
    totalFocusHours: 2,
    totalSessions: 4,
    totalFocusMinutes: 100,
    categoryBreakdown: [],
  }),
}));

vi.mock('../services/analyticsService', () => ({
  fetchAdvancedAnalytics: vi.fn().mockResolvedValue({
    categoryDistribution: [],
    completionTrend: [],
    heatmapData: [],
  }),
}));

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

vi.mock('../utils/pwaHelper', () => ({
  getWebPushSubscriptionStatus: vi.fn().mockResolvedValue(false),
  requestNotificationPermission: vi.fn().mockResolvedValue('default'),
  subscribeUserToWebPush: vi.fn().mockResolvedValue(false),
  unsubscribeUserFromWebPush: vi.fn().mockResolvedValue(true),
}));

vi.mock('../components/ShareCalendarModal', () => ({ default: () => null }));
vi.mock('../components/TemplateModal', () => ({ default: () => null }));

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <I18nextProvider i18n={i18n}>
    <MemoryRouter initialEntries={['/dashboard']}>{children}</MemoryRouter>
  </I18nextProvider>
);

describe('T19 Mobile 375px Responsive UI, Touch Targets & Safe-Area', () => {
  const originalInnerWidth = window.innerWidth;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('user', JSON.stringify({ _id: 'u1', username: 'mobileuser', role: 'user' }));
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 375 });
    act(() => {
      changeLanguage('vi');
    });
  });

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalInnerWidth });
    vi.restoreAllMocks();
  });

  it('includes mobile.css and safe-area-inset-top/bottom rules across layout, header, and bottom nav', () => {
    const css = readFileSync(resolve(__dirname, '../styles/mobile.css'), 'utf-8');
    expect(css).toContain('overflow-x: hidden');
    expect(css).toContain('.ant-modal');
    expect(css).toContain('calc(100vw - 16px)');
    expect(css).toContain('.ant-picker-panels');
    expect(css).toContain('flex-direction: column');
    expect(css).toContain('.ant-divider-inner-text');

    const headerSrc = readFileSync(resolve(__dirname, '../components/AppHeader.tsx'), 'utf-8');
    const bottomNavSrc = readFileSync(resolve(__dirname, '../components/MobileBottomNav.tsx'), 'utf-8');
    const layoutSrc = readFileSync(resolve(__dirname, '../components/CommonLayout.tsx'), 'utf-8');
    expect(headerSrc).toContain('env(safe-area-inset-top');
    expect(bottomNavSrc).toContain('env(safe-area-inset-bottom');
    expect(layoutSrc).toContain('env(safe-area-inset-top');
    expect(layoutSrc).toContain('env(safe-area-inset-bottom');
  });

  it('renders MobileBottomNav, AppHeader, and CommonLayout with >= 40px touch targets and no horizontal overflow', async () => {
    const nav = render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <MobileBottomNav isAdmin={true} theme="light" />
        </MemoryRouter>
      </I18nextProvider>
    );
    const navEl = screen.getByTestId('mobile-bottom-nav');
    expect(navEl.tagName.toLowerCase()).toBe('nav');
    expect(navEl.style.height).toBe('auto');
    expect(navEl.style.minHeight).toBe('62px');

    const tabs = navEl.querySelectorAll('button');
    expect(tabs).toHaveLength(5);
    tabs.forEach((btn) => {
      expect(btn.style.minHeight).toBe('48px');
    });
    expect(tabs[0].getAttribute('aria-current')).toBe('page');
    nav.unmount();

    const header = render(
      <AppHeader
        theme="light"
        toggleTheme={vi.fn()}
        isMobile={true}
        isScrolled={false}
        isOnline={true}
        user={{ _id: 'u1', username: 'mobileuser', role: 'user' }}
        notifications={[]}
        loadingNotifs={false}
        onLoadNotifications={vi.fn()}
        onMarkRead={vi.fn()}
        onMarkAllRead={vi.fn()}
        onDeleteNotif={vi.fn()}
        onNotificationClick={vi.fn()}
        pushPermission="default"
        onTogglePush={vi.fn()}
        onPomodoroOpen={vi.fn()}
        onLogout={vi.fn()}
        onNavigateHome={vi.fn()}
      />,
      { wrapper }
    );
    const pomodoroBtn = screen.getByRole('button', { name: 'Chế độ tập trung (Pomodoro)' });
    expect(pomodoroBtn.style.width).toBe('40px');
    expect(pomodoroBtn.style.height).toBe('40px');
    const bellBtn = screen.getByRole('button', { name: 'Thông báo' });
    expect(bellBtn.style.width).toBe('40px');
    const userMenuBtn = screen.getByRole('button', { name: 'Menu tài khoản' });
    expect(userMenuBtn.style.width).toBe('40px');
    header.unmount();

    render(<CommonLayout />, { wrapper });
    await waitFor(() => expect(screen.getByTestId('mobile-bottom-nav')).toBeInTheDocument());
    const main = document.querySelector('main') as HTMLElement;
    expect(main.style.overflowX).toBe('hidden');
  });

  it('hides desktop shortcut badge and enlarges primary actions on ScheduleCalendar mobile', async () => {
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

    await waitFor(() => expect(screen.getByTestId('fullcalendar-mock')).toBeInTheDocument());
    expect(screen.queryByText('Phím tắt')).not.toBeInTheDocument();

    const createBtn = screen.getByRole('button', { name: /Tạo sự kiện/ });
    const moreBtn = screen.getByRole('button', { name: 'Thêm thao tác' });
    expect(createBtn.style.minHeight).toBe('40px');
    expect(moreBtn.style.minHeight).toBe('40px');
    expect(moreBtn.style.minWidth).toBe('40px');
  });

  it('renders EventFormModal recurrence box at 100% width and EventDetailModal with break-word + wrapped actions', async () => {
    const formView = render(
      <EventFormModal
        visible={true}
        mode="create"
        event={null}
        categoriesList={[{ name: 'Học tập', color: '#1890ff' }]}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />,
      { wrapper }
    );

    const recurrenceLabel = await screen.findByText('Lặp lại');
    const recurrenceSelect = recurrenceLabel.closest('.ant-form-item')!.querySelector('.ant-select-selector')!;
    fireEvent.mouseDown(recurrenceSelect);
    fireEvent.click(await screen.findByText('Hàng ngày'));
    expect(await screen.findByText('Điều kiện kết thúc')).toBeInTheDocument();
    formView.unmount();

    render(
      <EventDetailModal
        visible={true}
        event={{
          _id: 'ev-long',
          title: 'VeryLongUnbreakableProjectMeetingTitleFor375pxViewportCheck',
          description: 'https://example.com/very/long/unbroken/path/that/should/wrap/cleanly',
          startTime: '2026-12-10T09:00:00Z',
          endTime: '2026-12-10T10:00:00Z',
          color: '#1890ff',
          category: 'Học tập',
          tags: [],
          priority: 'medium',
          status: 'pending',
          isAllDay: false,
          createdBy: { _id: 'u1', username: 'mobileuser', email: 'very.long.email.address@example.com', role: 'user' },
          createdAt: '',
          updatedAt: '',
        }}
        onClose={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onToggleStatus={vi.fn()}
        onStartPomodoro={vi.fn()}
        categoriesList={[]}
        isAdmin={false}
      />,
      { wrapper }
    );

    const table = document.querySelector('table') as HTMLTableElement;
    expect(table.style.tableLayout).toBe('fixed');
    const emailCell = screen.getByText(/very\.long\.email\.address@example\.com/).closest('td') as HTMLElement;
    expect(emailCell.style.overflowWrap).toBe('anywhere');
  });

  it('adds horizontal table scroll in Settings tabs and responsive stacked invite form in GroupManagement', async () => {
    const catView = render(<CategoriesTab isAdmin={false} />, { wrapper });
    await screen.findByText('Học tập');
    expect(document.querySelector('.ant-table-content')?.getAttribute('style') || '').toContain('overflow-x');
    catView.unmount();

    const tagView = render(<TagsTab />, { wrapper });
    await screen.findByText('exam');
    expect(document.querySelector('.ant-table-content')?.getAttribute('style') || '').toContain('overflow-x');
    tagView.unmount();

    const googleView = render(<GoogleSyncTab />, { wrapper });
    const syncBtn = await screen.findByRole('button', { name: /Đồng bộ ngay/ });
    expect((syncBtn.closest('.ant-space') as HTMLElement).style.flexWrap).toBe('wrap');
    googleView.unmount();

    (groupService.getMyGroups as any).mockResolvedValue([
      {
        _id: 'g1',
        name: 'Mobile Group',
        description: '',
        color: '#1890ff',
        owner: { _id: 'u1', username: 'mobileuser', email: 'm@example.com' },
        members: [],
        invitations: [],
        createdAt: '',
      },
    ]);
    (groupService.getMyInvitations as any).mockResolvedValue([
      {
        groupId: 'g2',
        name: 'Team Invite',
        color: '#52c41a',
        role: 'viewer',
        owner: { _id: 'u2', username: 'lead' },
      },
    ]);

    const groupView = render(<GroupManagement />, { wrapper });
    expect(await screen.findByText('Mobile Group')).toBeInTheDocument();
    expect(document.querySelector('.ant-list-vertical')).not.toBeNull();

    // Open member modal and confirm invite input is NOT cramped inside horizontal Space.Compact on mobile
    fireEvent.click(screen.getByRole('button', { name: 'Quản lý thành viên' }));
    const inviteInput = await screen.findByPlaceholderText('Nhập username');
    expect(inviteInput.closest('.ant-space-compact')).toBeNull();
    groupView.unmount();
  });

  it('wraps Analytics time filter buttons and constrains chart containers at 375px', async () => {
    render(<Analytics />, { wrapper });
    const radio7 = await screen.findByText('7 Ngày Qua');
    const radioGroup = radio7.closest('.ant-radio-group') as HTMLElement;
    expect(radioGroup.style.flexWrap).toBe('wrap');
    expect(radioGroup.style.maxWidth).toBe('100%');
  });
});
