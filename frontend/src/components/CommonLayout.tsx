import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Layout, notification as antdNotification, Button } from 'antd';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import {
  CalendarOutlined,
  UserOutlined,
  BarChartOutlined,
  SettingOutlined,
  BellOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import { PomodoroModal } from './PomodoroModal';
import { PomodoroProvider, usePomodoro } from '../context/PomodoroContext';
import { UpcomingEventsModal } from './UpcomingEventsModal';
import { AppHeader } from './AppHeader';
import { AppSidebar } from './AppSidebar';
import { MobileBottomNav } from './MobileBottomNav';
import { MobilePwaInstallBanner } from './PwaInstallControl';
import {
  getWebPushSubscriptionStatus,
  requestNotificationPermission,
  subscribeUserToWebPush,
  unsubscribeUserFromWebPush,
} from '../utils/pwaHelper';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useTheme } from '../context/ThemeContext';
import { playChimeSound } from '../utils/soundHelper';
import api from '../services/api';
import {
  fetchNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotification,
  NotificationItem,
} from '../services/notificationService';
import { getUpcomingSchedules, ScheduleEvent } from '../services/scheduleService';
import { subscribeToScheduleEvents, disconnectSocket, getSocket } from '../services/socketService';
import { clearUserSessionData } from '../utils/sessionCleanup';
import { useAppLocale } from '../utils/useAppLocale';

dayjs.extend(utc);
dayjs.extend(timezone);

const { Content } = Layout;

const getUpcomingLastShownKey = (userId: string) => `upcomingModalLastShown:${userId}`;
const getUpcomingDisabledKey = (userId: string) => `upcomingModalDisabled:${userId}`;

const getTodayDateKey = (userTimezone?: string): string => {
  if (userTimezone) {
    try {
      return dayjs().tz(userTimezone).format('YYYY-MM-DD');
    } catch {
      // Fallback to browser local date if user timezone string is invalid
    }
  }
  return dayjs().format('YYYY-MM-DD');
};

const CommonLayoutContent: React.FC = () => {
  const { t } = useTranslation();
  useAppLocale();
  const { theme, toggleTheme } = useTheme();
  const {
    openPomodoro,
    isActive: pomodoroActive,
    isRunning: pomodoroRunning,
    timeLeft: pomodoroTimeLeft,
    mode: pomodoroMode,
    customTitle: pomodoroTitle,
  } = usePomodoro();
  const [collapsed, setCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth < 768 : false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loadingNotifs, setLoadingNotifs] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [pushPermission, setPushPermission] = useState<NotificationPermission>(
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default'
  );
  const [pushSubscribed, setPushSubscribed] = useState<boolean>(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [upcomingEvents, setUpcomingEvents] = useState<ScheduleEvent[]>([]);
  const [isUpcomingModalVisible, setIsUpcomingModalVisible] = useState<boolean>(false);
  const [dontAutoShowUpcoming, setDontAutoShowUpcoming] = useState<boolean>(false);
  const pathnameRef = useRef(location.pathname);
  pathnameRef.current = location.pathname;

  // ============ Side Effects ============
  useEffect(() => {
    const handleResize = () => {
      const width = window.innerWidth;
      setIsMobile(width < 768);
      if (width < 1024) setCollapsed(true);
    };
    handleResize();
    window.addEventListener('resize', handleResize);

    const handleScroll = () => setIsScrolled(window.scrollY > 10);
    window.addEventListener('scroll', handleScroll);

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // ============ User Data ============
  const userString = localStorage.getItem('user');
  const user = useMemo(() => {
    if (!userString) return null;
    try {
      return JSON.parse(userString);
    } catch (e) {
      console.error('Error parsing user from localStorage', e);
      localStorage.removeItem('user');
      return null;
    }
  }, [userString]);

  const userId = user?._id || user?.id;

  // ============ Notifications ============
  const loadNotifications = useCallback(async () => {
    if (!userId) return;
    try {
      setLoadingNotifs(true);
      const data = await fetchNotifications();
      setNotifications(data);
    } catch (err: any) {
      if (err?.response?.status !== 401) {
        console.error('Error fetching notifications:', err);
      }
    } finally {
      setLoadingNotifs(false);
    }
  }, [userId]);

  useEffect(() => {
    let cancelled = false;
    getWebPushSubscriptionStatus().then((subscribed) => {
      if (!cancelled) {
        setPushSubscribed(subscribed);
        if (typeof window !== 'undefined' && 'Notification' in window) {
          setPushPermission(Notification.permission);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!userId) return;
    loadNotifications();
  }, [loadNotifications, userId]);

  useEffect(() => {
    if (!userId) return;
    let fallbackInterval: ReturnType<typeof setInterval> | null = null;
    let wasDisconnected = false;

    const stopFallbackPolling = () => {
      if (fallbackInterval) {
        clearInterval(fallbackInterval);
        fallbackInterval = null;
      }
    };

    const startFallbackPolling = () => {
      if (fallbackInterval) return;
      fallbackInterval = setInterval(() => {
        if (!getSocket()?.connected) {
          void loadNotifications();
        } else {
          stopFallbackPolling();
        }
      }, 30000);
    };

    const unsubscribe = subscribeToScheduleEvents({
      onConnect: () => {
        stopFallbackPolling();
        if (wasDisconnected) {
          wasDisconnected = false;
          void loadNotifications();
        }
      },
      onDisconnect: () => {
        wasDisconnected = true;
        startFallbackPolling();
      },
      onNotificationNew: (newNotif) => {
        setNotifications((prev) => [newNotif, ...prev.filter((item) => item._id !== newNotif._id)]);

        // Show toast + play sound for reminder notifications
        if (newNotif.type === 'reminder') {
          playChimeSound('reminder');
          const notifKey = `reminder_${newNotif._id || Date.now()}`;
          antdNotification.info({
            key: notifKey,
            message: newNotif.title || t('nav.reminder', '⏰ Nhắc nhở'),
            description: (
              <div>
                <div style={{ marginBottom: '8px' }}>{newNotif.message}</div>
                <Button
                  type="primary"
                  size="small"
                  icon={<BellOutlined />}
                  onClick={() => {
                    antdNotification.destroy(notifKey);
                    if (pathnameRef.current !== '/dashboard') {
                      navigate('/dashboard');
                    }
                  }}
                >
                  {t('nav.viewDetails', 'Xem chi tiết')}
                </Button>
              </div>
            ),
            icon: <BellOutlined style={{ color: '#faad14' }} />,
            placement: 'topRight',
            duration: 10,
          });
        }
      },
    });

    if (!getSocket()?.connected) {
      startFallbackPolling();
    }

    return () => {
      stopFallbackPolling();
      unsubscribe();
    };
  }, [userId, t, navigate, loadNotifications]);

  // Upcoming events check (once per day unless disabled)
  useEffect(() => {
    if (!userId) return;
    if (localStorage.getItem(getUpcomingDisabledKey(userId)) === 'true') {
      setDontAutoShowUpcoming(true);
      return;
    }
    setDontAutoShowUpcoming(false);
    const today = getTodayDateKey(user?.timezone);
    if (localStorage.getItem(getUpcomingLastShownKey(userId)) === today) {
      return;
    }

    let cancelled = false;
    const checkUpcoming = async () => {
      try {
        const upcoming = await getUpcomingSchedules();
        if (!cancelled && upcoming && upcoming.length > 0) {
          localStorage.setItem(getUpcomingLastShownKey(userId), today);
          setUpcomingEvents(upcoming);
          setIsUpcomingModalVisible(true);
        }
      } catch (err) {
        console.error('Error fetching upcoming events summary:', err);
      }
    };
    checkUpcoming();
    return () => {
      cancelled = true;
    };
  }, [userId, user?.timezone]);

  // ============ Handlers ============
  const handleMarkRead = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    try {
      await markNotificationAsRead(id);
      setNotifications((prev) =>
        prev.map((item) => (item._id === id ? { ...item, isRead: true, readAt: new Date().toISOString() } : item))
      );
    } catch (err) {
      console.error('Error marking notification read:', err);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsAsRead();
      const now = new Date().toISOString();
      setNotifications((prev) => prev.map((item) => ({ ...item, isRead: true, readAt: now })));
    } catch (err) {
      console.error('Error marking all notifications read:', err);
    }
  };

  const handleDeleteNotif = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await deleteNotification(id);
      setNotifications((prev) => prev.filter((item) => item._id !== id));
    } catch (err) {
      console.error('Error deleting notification:', err);
    }
  };

  const handleNotificationClick = async (item: NotificationItem) => {
    if (!item.isRead) await handleMarkRead(item._id);
    const scheduleId = typeof item.relatedSchedule === 'object' ? item.relatedSchedule?._id : item.relatedSchedule;
    if (location.pathname !== '/dashboard') {
      navigate('/dashboard', { state: { scheduleId } });
    }
  };

  const handleTogglePushNotifications = async () => {
    if (pushSubscribed) {
      const unsubscribed = await unsubscribeUserFromWebPush();
      if (unsubscribed) {
        setPushSubscribed(false);
      }
    } else {
      const success = await subscribeUserToWebPush();
      setPushSubscribed(success);
      if (!success) {
        const permission = await requestNotificationPermission();
        setPushPermission(permission);
      } else if (typeof window !== 'undefined' && 'Notification' in window) {
        setPushPermission(Notification.permission);
      }
    }
  };

  const handleToggleDontAutoShowUpcoming = (disabled: boolean) => {
    setDontAutoShowUpcoming(disabled);
    if (!userId) return;
    const key = getUpcomingDisabledKey(userId);
    if (disabled) {
      localStorage.setItem(key, 'true');
    } else {
      localStorage.removeItem(key);
    }
  };

  const handleLogout = async () => {
    try {
      if (localStorage.getItem('offlineMode') !== 'true') {
        await api.post('/auth/logout');
      }
    } catch (err) {
      console.error('Logout error', err);
    }
    clearUserSessionData();
    try {
      disconnectSocket();
    } catch {
      // ignore socket errors during logout
    }
    navigate('/login');
  };

  // ============ Navigation ============
  const getActiveKey = () => {
    if (location.pathname === '/dashboard') return ['dashboard'];
    if (location.pathname === '/analytics') return ['analytics'];
    if (location.pathname === '/settings') return ['settings'];
    if (location.pathname === '/users') return ['users'];
    if (location.pathname === '/groups') return ['groups'];
    return [];
  };

  const menuItems = useMemo(() => {
    const items = [
      { key: 'dashboard', icon: <CalendarOutlined />, label: t('nav.timetable'), onClick: () => navigate('/dashboard') },
      { key: 'analytics', icon: <BarChartOutlined />, label: t('nav.analytics'), onClick: () => navigate('/analytics') },
      { key: 'settings', icon: <SettingOutlined />, label: t('nav.settings'), onClick: () => navigate('/settings') },
      { key: 'groups', icon: <TeamOutlined />, label: t('nav.groups', 'Nhóm'), onClick: () => navigate('/groups') },
    ];
    if (user && user.role === 'admin') {
      items.push(
        { key: 'users', icon: <UserOutlined />, label: t('nav.userManagement'), onClick: () => navigate('/users') }
      );
    }
    return items;
  }, [user, navigate, t]);

  // ============ Render ============
  return (
    <Layout style={{ minHeight: '100vh', background: theme === 'dark' ? '#141414' : '#f4f6fc' }}>
      <style>{`
        .ant-layout-sider-children {
          display: flex !important; flex-direction: column !important;
          height: calc(100vh - 64px) !important; overflow-y: auto !important; overflow-x: hidden !important;
        }
        .ant-layout-sider-children::-webkit-scrollbar { width: 4px; }
        .ant-layout-sider-children::-webkit-scrollbar-track { background: transparent; }
        .ant-layout-sider-children::-webkit-scrollbar-thumb { background: ${theme === 'dark' ? '#424242' : '#d9d9d9'}; border-radius: 4px; }
        @media (max-width: 767px) {
          .ant-layout-sider, .ant-layout-sider-children {
            display: none !important; width: 0 !important; min-width: 0 !important;
            max-width: 0 !important; flex: 0 0 0 !important;
          }
        }
      `}</style>

      <AppHeader
        theme={theme} toggleTheme={toggleTheme}
        isMobile={isMobile} isScrolled={isScrolled} isOnline={isOnline} user={user}
        notifications={notifications} loadingNotifs={loadingNotifs}
        onLoadNotifications={loadNotifications}
        onMarkRead={handleMarkRead} onMarkAllRead={handleMarkAllRead}
        onDeleteNotif={handleDeleteNotif} onNotificationClick={handleNotificationClick}
        pushPermission={pushPermission} pushSubscribed={pushSubscribed} onTogglePush={handleTogglePushNotifications}
        onPomodoroOpen={() => openPomodoro()}
        pomodoroStatus={{
          isActive: pomodoroActive,
          isRunning: pomodoroRunning,
          timeLeft: pomodoroTimeLeft,
          mode: pomodoroMode,
          title: pomodoroTitle,
        }}
        onLogout={handleLogout}
        onNavigateHome={() => navigate('/dashboard')}
      />

      {!isMobile && (
        <AppSidebar
          collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)}
          menuItems={menuItems} activeKeys={getActiveKey()} theme={theme}
        />
      )}

      <Layout
        style={{
          marginLeft: isMobile ? 0 : (collapsed ? 80 : 200),
          paddingTop: 'calc(64px + env(safe-area-inset-top, 0px))', minHeight: '100vh',
          transition: 'margin-left 0.2s cubic-bezier(0.16, 1, 0.3, 1)', overflowX: 'hidden',
        }}
      >
        <Content
          style={{
            margin: isMobile ? '8px 6px' : '24px',
            padding: isMobile ? '10px' : '24px',
            marginBottom: isMobile ? 'calc(76px + env(safe-area-inset-bottom, 0px))' : '24px',
            background: theme === 'dark' ? '#1f1f1f' : '#fff',
            borderRadius: '12px',
            boxShadow: theme === 'dark' ? 'none' : '0 4px 12px rgba(0, 0, 0, 0.05)',
            border: theme === 'dark' ? '1px solid #303030' : 'none',
            minHeight: 280, overflowY: 'auto', overflowX: 'hidden',
          }}
        >
          <MobilePwaInstallBanner isMobile={isMobile} />
          <Outlet />
        </Content>
      </Layout>

      {isMobile && <MobileBottomNav isAdmin={user?.role === 'admin'} theme={theme} />}

      <PomodoroModal />

      <UpcomingEventsModal
        visible={isUpcomingModalVisible} events={upcomingEvents}
        onClose={() => setIsUpcomingModalVisible(false)}
        dontAutoShow={dontAutoShowUpcoming}
        onToggleDontAutoShow={handleToggleDontAutoShowUpcoming}
        onSelectEvent={(evt) => {
          if (location.pathname !== '/dashboard') {
            navigate('/dashboard', { state: { scheduleId: evt._id } });
          }
        }}
      />
    </Layout>
  );
};

export const CommonLayout: React.FC = () => (
  <PomodoroProvider>
    <CommonLayoutContent />
  </PomodoroProvider>
);
