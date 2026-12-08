import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, waitFor, act } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { message } from 'antd';
import i18n, { changeLanguage } from '../i18n';
import { Settings } from '../pages/Settings';
import { Login } from '../pages/Login';
import * as userService from '../services/userService';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u1', username: 'tester', email: 'new@example.com', role: 'user' },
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
    email: 'new@example.com',
    role: 'user',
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

const LocationProbe: React.FC<{ onChange: (search: string) => void }> = ({ onChange }) => {
  const location = useLocation();
  React.useEffect(() => {
    onChange(location.search);
  }, [location.search, onChange]);
  return null;
};

describe('T16b Email Verification Redirect Feedback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    window.history.replaceState({}, '', '/');
    act(() => {
      changeLanguage('vi');
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  it('shows localized success toast on /settings?email_verified=success, removes query param, and clears stale pendingEmail', async () => {
    localStorage.setItem(
      'user',
      JSON.stringify({ _id: 'u1', username: 'tester', email: 'old@example.com', pendingEmail: 'new@example.com' })
    );
    const successSpy = vi.spyOn(message, 'success').mockImplementation((() => {}) as any);
    let latestSearch = '?email_verified=success';

    render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={['/settings?email_verified=success&keep=1']}>
          <LocationProbe onChange={(s) => { latestSearch = s; }} />
          <Routes>
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </MemoryRouter>
      </I18nextProvider>
    );

    await waitFor(() => {
      expect(successSpy).toHaveBeenCalledWith('Xác minh email mới thành công!');
    });
    await waitFor(() => {
      expect(latestSearch).toBe('?keep=1');
    });
    await waitFor(() => {
      expect(userService.fetchMyProfile).toHaveBeenCalledTimes(1);
      const cached = JSON.parse(localStorage.getItem('user') || '{}');
      expect(cached.email).toBe('new@example.com');
      expect(cached.pendingEmail).toBeUndefined();
    });
  });

  it('shows English error toasts for invalid and taken statuses and cleans window.location.search', async () => {
    act(() => {
      changeLanguage('en');
    });
    const errorSpy = vi.spyOn(message, 'error').mockImplementation((() => {}) as any);

    window.history.replaceState({}, '', '/settings?email_verified=invalid');
    const first = render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <Settings />
        </MemoryRouter>
      </I18nextProvider>
    );

    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith('Email verification link is invalid or has expired.');
    });
    expect(window.location.search).toBe('');
    first.unmount();

    errorSpy.mockClear();
    window.history.replaceState({}, '', '/settings?email_verified=taken');
    render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <Settings />
        </MemoryRouter>
      </I18nextProvider>
    );

    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith('This email address is already in use by another account.');
    });
    expect(window.location.search).toBe('');
  });

  it('shows verification notice on /login when user is logged out and strips query param', async () => {
    const successSpy = vi.spyOn(message, 'success').mockImplementation((() => {}) as any);
    let latestSearch = '?email_verified=success';

    render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={['/login?email_verified=success']}>
          <LocationProbe onChange={(s) => { latestSearch = s; }} />
          <Routes>
            <Route path="/login" element={<Login />} />
          </Routes>
        </MemoryRouter>
      </I18nextProvider>
    );

    await waitFor(() => {
      expect(successSpy).toHaveBeenCalledWith('Xác minh email mới thành công!');
    });
    await waitFor(() => {
      expect(latestSearch).toBe('');
    });
  });
});
