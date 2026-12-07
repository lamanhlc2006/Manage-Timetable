import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, renderHook } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import dayjs from 'dayjs';
import isoWeek from 'dayjs/plugin/isoWeek';
import { message } from 'antd';
import i18n, { changeLanguage } from '../i18n';
import { useAppLocale } from '../utils/useAppLocale';
import { copyToClipboard } from '../utils/clipboard';
import TemplateModal from '../components/TemplateModal';
import ShareCalendarModal from '../components/ShareCalendarModal';
import { Settings } from '../pages/Settings';

dayjs.extend(isoWeek);

vi.mock('../services/templateService', () => ({
  getTemplates: vi.fn().mockResolvedValue([
    {
      _id: 'tpl-1',
      name: 'Study Week',
      description: 'Weekly study plan',
      icon: '📚',
      isSystem: true,
      events: [
        { title: 'Math', dayOffset: 0, startHour: 9, startMinute: 0, endHour: 10, endMinute: 0, category: 'Học tập', color: '#1890ff' },
      ],
    },
  ]),
  applyTemplate: vi.fn(),
  deleteTemplate: vi.fn(),
}));

vi.mock('../services/shareService', () => ({
  createShareLink: vi.fn(),
  getMyShareLinks: vi.fn().mockResolvedValue([
    {
      _id: 'share-1',
      token: 'share-token-abc',
      label: 'Public link',
      permission: 'view',
      isActive: true,
      accessCount: 0,
      createdAt: '2026-12-01T00:00:00Z',
    },
  ]),
  deleteShareLink: vi.fn(),
  updateShareLink: vi.fn(),
}));

vi.mock('../services/userService', () => ({
  fetchMyProfile: vi.fn().mockResolvedValue({
    username: 'tester',
    email: 'tester@example.com',
    bufferMinutes: 0,
    timezone: 'Asia/Ho_Chi_Minh',
    hasCustomTimezone: false,
    emailNotifications: false,
    notificationEmail: '',
    calendarFeedToken: 'feed-tok-xyz',
  }),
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
  getGoogleSyncStatus: vi.fn().mockResolvedValue({
    connected: false,
    syncEnabled: false,
    lastSyncAt: null,
  }),
  toggleGoogleSync: vi.fn(),
  disconnectGoogle: vi.fn(),
  syncGoogleNow: vi.fn(),
}));

vi.mock('../context/ThemeContext', () => ({
  useTheme: () => ({ theme: 'dark', toggleTheme: vi.fn() }),
}));

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
);

describe('T05 fixes (TPL-06, SET-04, I18N-05)', () => {
  const originalClipboard = navigator.clipboard;
  const originalExecCommand = document.execCommand;

  beforeEach(() => {
    localStorage.clear();
    act(() => {
      changeLanguage('vi');
    });
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      writable: true,
      value: originalClipboard,
    });
    document.execCommand = originalExecCommand;
    vi.restoreAllMocks();
  });

  describe('I18N-05: <html lang> synchronization', () => {
    it('sets Vietnamese default lang in index.html instead of hardcoded en', () => {
      const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf-8');
      expect(html).toContain('<html lang="vi">');
    });

    it('updates document.documentElement.lang via changeLanguage and useAppLocale', () => {
      expect(document.documentElement.lang).toBe('vi');

      act(() => {
        changeLanguage('en');
      });
      expect(document.documentElement.lang).toBe('en');

      const { result } = renderHook(() => useAppLocale(), { wrapper });
      expect(result.current.locale).toBe('en');

      act(() => {
        i18n.changeLanguage('vi');
      });
      expect(document.documentElement.lang).toBe('vi');
    });
  });

  describe('SET-04: safe clipboard helper and UI error handling', () => {
    it('copies via navigator.clipboard.writeText when available', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        writable: true,
        value: { writeText },
      });

      await expect(copyToClipboard('https://example.com/test')).resolves.toBe(true);
      expect(writeText).toHaveBeenCalledWith('https://example.com/test');
    });

    it('falls back to document.execCommand when navigator.clipboard rejects and removes temp textarea', async () => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        writable: true,
        value: { writeText: vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')) },
      });
      const execSpy = vi.fn().mockReturnValue(true);
      document.execCommand = execSpy;

      const beforeCount = document.querySelectorAll('textarea').length;
      await expect(copyToClipboard('fallback-text')).resolves.toBe(true);
      expect(execSpy).toHaveBeenCalledWith('copy');
      expect(document.querySelectorAll('textarea').length).toBe(beforeCount);
    });

    it('returns false gracefully when both clipboard API and execCommand fail', async () => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        writable: true,
        value: { writeText: vi.fn().mockRejectedValue(new Error('Clipboard unavailable')) },
      });
      document.execCommand = vi.fn().mockReturnValue(false);

      await expect(copyToClipboard('fail-text')).resolves.toBe(false);
    });

    it('ShareCalendarModal displays error feedback when copy fails and success when copy works', async () => {
      const successSpy = vi.spyOn(message, 'success').mockImplementation((() => {}) as any);
      const errorSpy = vi.spyOn(message, 'error').mockImplementation((() => {}) as any);

      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        writable: true,
        value: { writeText: vi.fn().mockRejectedValue(new Error('Denied')) },
      });
      document.execCommand = vi.fn().mockReturnValue(false);

      render(<ShareCalendarModal open={true} onClose={vi.fn()} />, { wrapper });
      const copyBtn = await screen.findByRole('button', { name: /copy/i });

      fireEvent.click(copyBtn);
      await waitFor(() => {
        expect(errorSpy).toHaveBeenCalledWith('Không thể sao chép liên kết. Vui lòng sao chép thủ công.');
      });
      expect(successSpy).not.toHaveBeenCalled();

      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        writable: true,
        value: { writeText: vi.fn().mockResolvedValue(undefined) },
      });
      fireEvent.click(copyBtn);
      await waitFor(() => {
        expect(successSpy).toHaveBeenCalledWith('Đã sao chép link!');
      });
    });

    it('Settings calendar feed copy button handles clipboard failure without unhandled rejection', async () => {
      const successSpy = vi.spyOn(message, 'success').mockImplementation((() => {}) as any);
      const errorSpy = vi.spyOn(message, 'error').mockImplementation((() => {}) as any);

      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        writable: true,
        value: { writeText: vi.fn().mockRejectedValue(new Error('Blocked')) },
      });
      document.execCommand = vi.fn().mockReturnValue(false);

      render(<Settings />, { wrapper });
      const notifTab = await screen.findByText('Thông báo');
      fireEvent.click(notifTab);

      const copyBtn = await screen.findByRole('button', { name: /Sao chép/i });
      fireEvent.click(copyBtn);

      await waitFor(() => {
        expect(errorSpy).toHaveBeenCalledWith('Không thể sao chép liên kết. Vui lòng sao chép thủ công.');
      });
      expect(successSpy).not.toHaveBeenCalled();
    });
  });

  describe('TPL-06: dark-mode safe CSS variables on TemplateModal cards', () => {
    it('uses theme CSS variables instead of hardcoded light hex backgrounds', async () => {
      render(<TemplateModal open={true} onClose={vi.fn()} />, { wrapper });

      const title = await screen.findByText('Study Week');
      const card = title.closest('.ant-card') as HTMLElement;
      expect(card).not.toBeNull();
      expect(card.style.background).toBe('var(--app-bg-container)');
      expect(card.style.border).toContain('var(--app-border-secondary)');
      expect(card.style.background).not.toMatch(/#fff|#e6f7ff/i);

      fireEvent.click(card);
      expect(card.style.background).toBe('var(--app-primary-bg)');
      expect(card.style.border).toContain('var(--app-primary)');
    });
  });
});
