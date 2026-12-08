import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import i18n, { changeLanguage } from '../i18n';
import { playChimeSound, closeSharedAudioContext } from '../utils/soundHelper';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { Login } from '../pages/Login';
import { Settings } from '../pages/Settings';
import * as userService from '../services/userService';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u1', username: 'tester', email: 't@example.com', role: 'user' },
    loading: false,
    refreshProfile: vi.fn(),
  }),
}));

vi.mock('../context/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }),
}));

vi.mock('../services/userService', () => ({
  fetchMyProfile: vi.fn().mockResolvedValue({
    _id: 'u1',
    username: 'tester',
    email: 't@example.com',
    bufferMinutes: 10,
    timezone: 'Asia/Ho_Chi_Minh',
    hasCustomTimezone: false,
    emailNotifications: false,
    notificationEmail: '',
    calendarFeedToken: 'feed-tok-t13',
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
  getGoogleSyncStatus: vi.fn().mockResolvedValue({ connected: false, syncEnabled: false, lastSyncAt: null }),
  toggleGoogleSync: vi.fn(),
  disconnectGoogle: vi.fn(),
  syncGoogleNow: vi.fn(),
}));

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <I18nextProvider i18n={i18n}>
    <MemoryRouter>{children}</MemoryRouter>
  </I18nextProvider>
);

describe('T13 fixes (POM-07, UI-04, SET-05, SET-06)', () => {
  const originalAudioContext = window.AudioContext;
  const originalLocation = window.location;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    act(() => {
      changeLanguage('vi');
    });
  });

  afterEach(async () => {
    await closeSharedAudioContext();
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: originalAudioContext,
    });
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: originalLocation,
    });
    vi.restoreAllMocks();
  });

  describe('POM-07: shared AudioContext singleton', () => {
    it('reuses a single AudioContext across multiple chimes and resumes if suspended', async () => {
      const resumeMock = vi.fn().mockResolvedValue(undefined);
      const closeMock = vi.fn().mockResolvedValue(undefined);
      const makeNode = () => ({
        type: 'sine',
        frequency: { setValueAtTime: vi.fn() },
        gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null as null | (() => void),
      });

      const createdInstances: any[] = [];
      const MockAudioContext = vi.fn().mockImplementation(function (this: any) {
        const inst = {
          state: createdInstances.length === 0 ? 'suspended' : 'running',
          currentTime: 0,
          destination: {},
          resume: resumeMock,
          close: closeMock,
          createOscillator: vi.fn(makeNode),
          createGain: vi.fn(makeNode),
        };
        createdInstances.push(inst);
        return inst;
      });

      Object.defineProperty(window, 'AudioContext', {
        configurable: true,
        writable: true,
        value: MockAudioContext,
      });

      playChimeSound('focusComplete');
      playChimeSound('breakComplete');
      playChimeSound('tick');
      playChimeSound('reminder');

      expect(MockAudioContext).toHaveBeenCalledTimes(1);
      expect(resumeMock).toHaveBeenCalledTimes(4);

      await closeSharedAudioContext();
      expect(closeMock).toHaveBeenCalledTimes(1);

      playChimeSound('tick');
      expect(MockAudioContext).toHaveBeenCalledTimes(2);
    });
  });

  describe('UI-04: ErrorBoundary reload preserves session', () => {
    it('reloads without clearing session on primary reload button and only clears session on relogin', () => {
      localStorage.setItem('user', JSON.stringify({ _id: 'u1', username: 'tester' }));

      const reloadMock = vi.fn();
      let assignedHref = '';
      Object.defineProperty(window, 'location', {
        configurable: true,
        writable: true,
        value: {
          ...originalLocation,
          reload: reloadMock,
          get href() {
            return assignedHref;
          },
          set href(val: string) {
            assignedHref = val;
          },
        },
      });

      vi.spyOn(console, 'error').mockImplementation(() => {});
      const Boom = () => {
        throw new Error('render failure');
      };

      render(
        <ErrorBoundary>
          <Boom />
        </ErrorBoundary>,
        { wrapper }
      );

      fireEvent.click(screen.getByRole('button', { name: 'Tải lại trang' }));
      expect(reloadMock).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem('user')).not.toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập lại' }));
      expect(localStorage.getItem('user')).toBeNull();
      expect(assignedHref).toBe('/login');
    });
  });

  describe('SET-05 & SET-06: modular Settings tabs and non-deprecated antd APIs', () => {
    it('renders Login without deprecated TabPane or Card bodyStyle warnings', () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      render(<Login />, { wrapper });

      expect(screen.getByRole('tab', { name: 'Đăng nhập' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Đăng ký' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('tab', { name: 'Đăng ký' }));
      expect(screen.getByPlaceholderText('Tên đăng nhập')).toBeInTheDocument();

      const allWarnings = [...errorSpy.mock.calls, ...warnSpy.mock.calls].flat().join(' ');
      expect(allWarnings).not.toMatch(/TabPane|bodyStyle/i);
    });

    it('renders modular Settings tabs and displays feed URL via Space.Compact without Input.Group deprecation warnings', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      render(<Settings />, { wrapper });

      expect(await screen.findByText('Thông tin cá nhân')).toBeInTheDocument();
      expect(screen.getByText('Giao diện & Ngôn ngữ')).toBeInTheDocument();
      expect(screen.getByText('Bảo mật')).toBeInTheDocument();
      expect(screen.getByText('Quản lý danh mục sự kiện')).toBeInTheDocument();
      expect(screen.getByText('Quản lý thẻ Tag')).toBeInTheDocument();
      expect(screen.getByText('Thông báo')).toBeInTheDocument();
      expect(screen.getByText('Google Calendar')).toBeInTheDocument();

      fireEvent.click(screen.getByText('Thông báo'));
      expect(await screen.findByDisplayValue(/\/api\/schedules\/feed\/feed-tok-t13/)).toBeInTheDocument();

      fireEvent.click(screen.getByText('Giao diện & Ngôn ngữ'));
      expect(await screen.findByText('Chế độ giao diện:')).toBeInTheDocument();

      fireEvent.click(screen.getByText('Bảo mật'));
      expect(await screen.findByPlaceholderText('Mật khẩu hiện tại')).toBeInTheDocument();

      await waitFor(() => {
        expect(userService.fetchMyProfile).toHaveBeenCalledTimes(1);
      });

      const allWarnings = [...errorSpy.mock.calls, ...warnSpy.mock.calls].flat().join(' ');
      expect(allWarnings).not.toMatch(/Input\.Group|TabPane|bodyStyle/i);
    });
  });
});
