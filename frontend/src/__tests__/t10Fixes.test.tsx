import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import i18n, { changeLanguage } from '../i18n';
import { CommonLayout } from '../components/CommonLayout';
import { getWebPushSubscriptionStatus } from '../utils/pwaHelper';
import { fetchNotifications } from '../services/notificationService';
import { getUpcomingSchedules, ScheduleEvent } from '../services/scheduleService';
import api from '../services/api';

const socketState = {
  connected: true,
  callbacks: {} as {
    onConnect?: () => void;
    onDisconnect?: () => void;
    onNotificationNew?: (notif: any) => void;
  },
};

vi.mock('../utils/useIsMobile', () => ({
  useIsMobile: () => false,
}));

vi.mock('../context/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }),
}));

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn().mockResolvedValue({ data: {} }),
  },
}));

vi.mock('../services/notificationService', () => ({
  fetchNotifications: vi.fn().mockResolvedValue([]),
  markNotificationAsRead: vi.fn(),
  markAllNotificationsAsRead: vi.fn(),
  deleteNotification: vi.fn(),
}));

vi.mock('../services/scheduleService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/scheduleService')>();
  return {
    ...actual,
    getUpcomingSchedules: vi.fn().mockResolvedValue([]),
  };
});

vi.mock('../services/socketService', () => ({
  subscribeToScheduleEvents: vi.fn((callbacks: any) => {
    socketState.callbacks = callbacks;
    return vi.fn(() => {
      socketState.callbacks = {};
    });
  }),
  disconnectSocket: vi.fn(),
  getSocket: vi.fn(() => ({ connected: socketState.connected })),
}));

vi.mock('../components/PomodoroModal', () => ({
  PomodoroModal: () => null,
}));

const sampleUpcomingEvent: ScheduleEvent = {
  _id: 'up-1',
  title: 'Họp nhóm sáng',
  description: 'Review sprint',
  startTime: '2026-12-10T09:00:00.000Z',
  endTime: '2026-12-10T10:00:00.000Z',
  color: '#1890ff',
  category: 'Công việc',
  tags: [],
  priority: 'high',
  status: 'pending',
  isAllDay: false,
  createdBy: { _id: 'u1', username: 'alice', email: 'a@test.com', role: 'user' },
  createdAt: '',
  updatedAt: '',
};

const renderLayout = () =>
  render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={['/dashboard']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <CommonLayout />
      </MemoryRouter>
    </I18nextProvider>
  );

describe('T10 fixes (NOT-07, NOT-08, NOT-09)', () => {
  let mockSubscription: { endpoint: string; unsubscribe: ReturnType<typeof vi.fn>; toJSON: () => any } | null;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('user', JSON.stringify({ _id: 'u1', username: 'alice', role: 'user' }));
    socketState.connected = true;
    socketState.callbacks = {};
    mockSubscription = null;

    act(() => {
      changeLanguage('vi');
    });

    Object.defineProperty(window, 'Notification', {
      configurable: true,
      writable: true,
      value: {
        permission: 'granted',
        requestPermission: vi.fn().mockResolvedValue('granted'),
      },
    });

    Object.defineProperty(window, 'PushManager', {
      configurable: true,
      writable: true,
      value: function PushManager() {},
    });

    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      writable: true,
      value: {
        getRegistration: vi.fn(async () => ({
          pushManager: {
            getSubscription: vi.fn(async () => mockSubscription),
          },
        })),
        getRegistrations: vi.fn(async () => []),
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('NOT-07: reads real pushManager.getSubscription() status instead of inferring from Notification.permission', async () => {
    // Permission is 'granted', but no PushManager subscription exists -> must report false/off
    expect(await getWebPushSubscriptionStatus()).toBe(false);

    const view1 = renderLayout();
    await waitFor(() => expect(navigator.serviceWorker.getRegistration).toHaveBeenCalled());
    await waitFor(() => {
      const bellIcon = document.querySelector('[aria-label="bell"]')?.closest('button');
      expect(bellIcon).not.toBeNull();
    });
    // Icon should NOT be green (#52c41a) when unsubscribed despite Notification.permission === 'granted'
    const getBellColor = () => {
      const icons = Array.from(document.querySelectorAll('.anticon-bell'));
      return icons.map((el) => (el as HTMLElement).style.color);
    };
    expect(getBellColor()).not.toContain('rgb(82, 196, 26)');
    view1.unmount();

    // Now simulate an active subscription -> reloading must reflect enabled state
    mockSubscription = {
      endpoint: 'https://push.example/sub-1',
      unsubscribe: vi.fn(async () => {
        mockSubscription = null;
        return true;
      }),
      toJSON: () => ({ endpoint: 'https://push.example/sub-1' }),
    };
    expect(await getWebPushSubscriptionStatus()).toBe(true);

    const view2 = renderLayout();
    await waitFor(() => {
      expect(getBellColor()).toContain('rgb(82, 196, 26)');
    });

    // Click toggle button to unsubscribe -> stays off even after reload
    const toggleBtn = document
      .querySelector('.anticon-bell')!
      .closest('button') as HTMLButtonElement;
    await act(async () => {
      fireEvent.click(toggleBtn);
    });
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/notifications/unsubscribe', {
        endpoint: 'https://push.example/sub-1',
      });
    });
    expect(mockSubscription).toBeNull();
    view2.unmount();

    renderLayout();
    await waitFor(() => expect(getBellColor()).not.toContain('rgb(82, 196, 26)'));
  });

  it('NOT-08: shows UpcomingEventsModal at most once per day and persists opt-out toggle', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T09:00:00+07:00'));
    (getUpcomingSchedules as ReturnType<typeof vi.fn>).mockResolvedValue([sampleUpcomingEvent]);

    // First load today -> modal opens
    const view1 = renderLayout();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(screen.getByText('Sự kiện sắp diễn ra trong 24h tới')).toBeInTheDocument();
    expect(getUpcomingSchedules).toHaveBeenCalledTimes(1);
    view1.unmount();

    // Second load same day -> suppressed (does not open or re-fetch)
    const view2 = renderLayout();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(screen.queryByText('Sự kiện sắp diễn ra trong 24h tới')).not.toBeInTheDocument();
    expect(getUpcomingSchedules).toHaveBeenCalledTimes(1);
    view2.unmount();

    // Next day -> opens once again, and user opts out via checkbox
    vi.setSystemTime(new Date('2026-12-09T09:00:00+07:00'));
    const view3 = renderLayout();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(screen.getByText('Sự kiện sắp diễn ra trong 24h tới')).toBeInTheDocument();
    expect(getUpcomingSchedules).toHaveBeenCalledTimes(2);

    const optOutCheckbox = screen.getByRole('checkbox', { name: 'Không tự động hiển thị lại' });
    fireEvent.click(optOutCheckbox);
    expect(localStorage.getItem('upcomingModalDisabled:u1')).toBe('true');
    view3.unmount();

    // Another day later -> suppressed permanently due to opt-out
    vi.setSystemTime(new Date('2026-12-10T09:00:00+07:00'));
    renderLayout();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(screen.queryByText('Sự kiện sắp diễn ra trong 24h tới')).not.toBeInTheDocument();
    expect(getUpcomingSchedules).toHaveBeenCalledTimes(2);
  });

  it('NOT-09: skips 30s notification polling while socket is connected and polls only while disconnected', async () => {
    vi.useFakeTimers();
    socketState.connected = true;

    renderLayout();
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchNotifications).toHaveBeenCalledTimes(1);

    // Advance 90s while socket is connected -> zero fallback polling calls
    await act(async () => {
      await vi.advanceTimersByTimeAsync(90000);
    });
    expect(fetchNotifications).toHaveBeenCalledTimes(1);

    // Socket drops -> polling resumes every 30s while disconnected
    socketState.connected = false;
    act(() => {
      socketState.callbacks.onDisconnect?.();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(65000);
    });
    expect(fetchNotifications).toHaveBeenCalledTimes(3);

    // Socket reconnects -> one catch-up fetch runs, then polling stops again
    socketState.connected = true;
    await act(async () => {
      socketState.callbacks.onConnect?.();
      await Promise.resolve();
    });
    expect(fetchNotifications).toHaveBeenCalledTimes(4);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(90000);
    });
    expect(fetchNotifications).toHaveBeenCalledTimes(4);
  });
});
