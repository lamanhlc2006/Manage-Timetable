import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import i18n, { changeLanguage } from '../i18n';
import { GroupManagement, getGroupMemberCount } from '../pages/GroupManagement';
import { MobileBottomNav } from '../components/MobileBottomNav';
import { CommonLayout } from '../components/CommonLayout';
import { Settings } from '../pages/Settings';
import * as userService from '../services/userService';
import * as groupService from '../services/groupService';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u-owner', username: 'owneruser', email: 'owner@example.com', role: 'user' },
    loading: false,
    refreshProfile: vi.fn(),
  }),
}));

vi.mock('../context/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }),
}));

vi.mock('../services/groupService', () => ({
  getMyGroups: vi.fn(),
  createGroup: vi.fn(),
  updateGroup: vi.fn(),
  deleteGroup: vi.fn(),
  addGroupMember: vi.fn(),
  changeGroupMemberRole: vi.fn(),
  removeGroupMember: vi.fn(),
  getMyInvitations: vi.fn().mockResolvedValue([]),
  respondToInvitation: vi.fn(),
  cancelInvitation: vi.fn(),
}));

vi.mock('../services/userService', () => ({
  fetchMyProfile: vi.fn(),
  updateProfile: vi.fn(),
  changePassword: vi.fn(),
  generateFeedToken: vi.fn(),
  revokeFeedToken: vi.fn(),
}));

vi.mock('../services/categoryService', () => ({
  fetchCategories: vi.fn().mockResolvedValue([]),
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

vi.mock('../services/googleSyncService', () => ({
  getGoogleAuthUrl: vi.fn(),
  getGoogleSyncStatus: vi.fn().mockResolvedValue({ connected: false, syncEnabled: false, lastSyncAt: null }),
  toggleGoogleSync: vi.fn(),
  disconnectGoogle: vi.fn(),
  syncGoogleNow: vi.fn(),
}));

vi.mock('../services/notificationService', () => ({
  fetchNotifications: vi.fn().mockResolvedValue([]),
  markNotificationAsRead: vi.fn(),
  markAllNotificationsAsRead: vi.fn(),
  deleteNotification: vi.fn(),
}));

vi.mock('../services/scheduleService', () => ({
  getUpcomingSchedules: vi.fn().mockResolvedValue([]),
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

const renderWithProviders = (ui: React.ReactElement, initialEntries: string[] = ['/']) =>
  render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </I18nextProvider>
  );

describe('T11 fixes (GRP-07, INT-10)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('user', JSON.stringify({ _id: 'u-owner', username: 'owneruser', role: 'user' }));
    act(() => {
      changeLanguage('vi');
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('GRP-07: member count deduplication, i18n owner/role labels, and group navigation highlight', () => {
    it('deduplicates owner if also listed in members and ignores missing owner', () => {
      expect(getGroupMemberCount({ owner: 'u1', members: [] })).toBe(1);
      expect(
        getGroupMemberCount({
          owner: { _id: 'u1', username: 'a', email: '' },
          members: [
            { user: { _id: 'u1', username: 'a', email: '' }, role: 'editor', joinedAt: '' },
            { user: { _id: 'u2', username: 'b', email: '' }, role: 'viewer', joinedAt: '' },
          ],
        })
      ).toBe(2);
      expect(getGroupMemberCount({ owner: '' as any, members: [{ user: 'u2', role: 'viewer', joinedAt: '' }] })).toBe(1);
    });

    it('renders localized owner tag instead of hardcoded English and shows unique member count', async () => {
      (groupService.getMyGroups as any).mockResolvedValue([
        {
          _id: 'g1',
          name: 'Nhóm Đồ Án',
          description: '',
          color: '#1890ff',
          owner: { _id: 'u-owner', username: 'owneruser', email: 'o@example.com' },
          members: [
            { user: { _id: 'u-owner', username: 'owneruser', email: 'o@example.com' }, role: 'editor', joinedAt: '' },
            { user: { _id: 'u2', username: 'member2', email: '' }, role: 'viewer', joinedAt: '' },
          ],
          createdAt: '',
        },
      ]);

      renderWithProviders(<GroupManagement />);
      expect(await screen.findByText('Nhóm Đồ Án')).toBeInTheDocument();
      expect(screen.getByText('Chủ nhóm')).toBeInTheDocument();
      expect(screen.queryByText('Owner')).not.toBeInTheDocument();
      // Deduplicated count: owner + member2 = 2 (not 3)
      expect(screen.getByText('2')).toBeInTheDocument();

      act(() => {
        changeLanguage('en');
      });
      await waitFor(() => {
        expect(screen.getByText('Owner')).toBeInTheDocument();
      });
    });

    it('highlights Groups tab in MobileBottomNav and CommonLayout sidebar when on /groups', async () => {
      const mobile = renderWithProviders(<MobileBottomNav isAdmin={false} theme="light" />, ['/groups']);
      const groupsTab = screen.getByText('Nhóm cộng tác').parentElement as HTMLElement;
      expect(groupsTab.style.fontWeight === '600' || groupsTab.innerHTML.includes('font-weight: 600')).toBe(true);
      mobile.unmount();

      renderWithProviders(<CommonLayout />, ['/groups']);
      await waitFor(() => {
        const selectedItem = document.querySelector('.ant-menu-item-selected');
        expect(selectedItem?.textContent).toContain('Nhóm cộng tác');
      });
    });
  });

  describe('INT-10: webcal feed token loaded from /auth/me and warns before regenerating/revoking', () => {
    it('shows existing feed token from /auth/me and requires confirmation before regenerating or revoking', async () => {
      (userService.fetchMyProfile as any).mockResolvedValue({
        _id: 'u-owner',
        username: 'owneruser',
        email: 'owner@example.com',
        bufferMinutes: 0,
        timezone: 'Asia/Ho_Chi_Minh',
        hasCustomTimezone: false,
        emailNotifications: false,
        notificationEmail: '',
        calendarFeedToken: 'existing-feed-token',
      });
      (userService.generateFeedToken as any).mockResolvedValue({ calendarFeedToken: 'new-feed-token' });
      (userService.revokeFeedToken as any).mockResolvedValue(undefined);

      renderWithProviders(<Settings />);
      fireEvent.click(await screen.findByText('Thông báo'));

      const input = (await screen.findByDisplayValue(/\/api\/schedules\/feed\/existing-feed-token/)) as HTMLInputElement;
      expect(input.value).toContain('existing-feed-token');

      // Clicking Regenerate shows Popconfirm warning without calling generateFeedToken yet
      fireEvent.click(screen.getByRole('button', { name: /Tạo lại link/i }));
      expect(await screen.findByText('Tạo lại link đăng ký lịch?')).toBeInTheDocument();
      expect(screen.getByText(/Link cũ sẽ ngừng hoạt động ngay lập tức/)).toBeInTheDocument();
      expect(userService.generateFeedToken).not.toHaveBeenCalled();

      // Confirm regeneration
      const popconfirmButtons = document.querySelectorAll('.ant-popconfirm-buttons button');
      const confirmRegenBtn = popconfirmButtons[popconfirmButtons.length - 1] as HTMLButtonElement;
      fireEvent.click(confirmRegenBtn);

      await waitFor(() => {
        expect(userService.generateFeedToken).toHaveBeenCalledTimes(1);
      });
      expect(await screen.findByDisplayValue(/\/api\/schedules\/feed\/new-feed-token/)).toBeInTheDocument();

      // Clicking Revoke shows Popconfirm warning without calling revokeFeedToken yet
      fireEvent.click(screen.getByRole('button', { name: /Thu hồi link/i }));
      expect(await screen.findByText('Thu hồi link đăng ký lịch?')).toBeInTheDocument();
      expect(userService.revokeFeedToken).not.toHaveBeenCalled();
    });

    it('disables creating a new feed token while /auth/me check is still in flight', async () => {
      let resolveProfile!: (val: any) => void;
      (userService.fetchMyProfile as any).mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveProfile = resolve;
          })
      );

      renderWithProviders(<Settings />);
      fireEvent.click(await screen.findByText('Thông báo'));

      const createBtn = await screen.findByRole('button', { name: /Tạo link đăng ký lịch/i });
      expect(createBtn).toBeDisabled();

      await act(async () => {
        resolveProfile({
          _id: 'u-owner',
          username: 'owneruser',
          email: 'owner@example.com',
          bufferMinutes: 0,
          timezone: 'Asia/Ho_Chi_Minh',
          hasCustomTimezone: false,
          emailNotifications: false,
          notificationEmail: '',
          calendarFeedToken: '',
        });
      });

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Tạo link đăng ký lịch/i })).not.toBeDisabled();
      });
    });
  });
});
