import React from 'react';
import { Layout, Button, Avatar, Tag, Popconfirm, Popover, Tooltip, Typography } from 'antd';
import {
  LogoutOutlined,
  UserOutlined,
  ScheduleOutlined,
  BellOutlined,
  DisconnectOutlined,
  FireOutlined,
  CoffeeOutlined,
  SmileOutlined,
  SunOutlined,
  MoonOutlined,
} from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import { LanguageSelector } from './LanguageSelector';
import { NotificationPopover } from './NotificationPopover';
import { MobilePwaMenuAction } from './PwaInstallControl';
import { NotificationItem } from '../services/notificationService';
import { formatPomodoroTime, PomodoroMode } from '../context/PomodoroContext';

const { Header } = Layout;
const { Text } = Typography;

export interface HeaderPomodoroStatus {
  isActive: boolean;
  isRunning: boolean;
  timeLeft: number;
  mode: PomodoroMode;
  title: string;
}

interface AppHeaderProps {
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  isMobile: boolean;
  isScrolled: boolean;
  isOnline: boolean;
  user: any;
  // Notification props
  notifications: NotificationItem[];
  loadingNotifs: boolean;
  onLoadNotifications: () => void;
  onMarkRead: (id: string, e?: React.MouseEvent) => void;
  onMarkAllRead: () => void;
  onDeleteNotif: (id: string, e: React.MouseEvent) => void;
  onNotificationClick: (item: NotificationItem) => void;
  // Push notification props
  pushPermission: NotificationPermission;
  pushSubscribed?: boolean;
  onTogglePush: () => void;
  // Action props
  onPomodoroOpen: () => void;
  pomodoroStatus?: HeaderPomodoroStatus;
  onLogout: () => void;
  onNavigateHome: () => void;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  theme,
  toggleTheme,
  isMobile,
  isScrolled,
  isOnline,
  user,
  notifications,
  loadingNotifs,
  onLoadNotifications,
  onMarkRead,
  onMarkAllRead,
  onDeleteNotif,
  onNotificationClick,
  pushPermission,
  pushSubscribed,
  onTogglePush,
  onPomodoroOpen,
  pomodoroStatus,
  onLogout,
  onNavigateHome,
}) => {
  const { t } = useTranslation();
  const isPushEnabled = pushSubscribed ?? (pushPermission === 'granted');

  const renderPomodoroTrigger = () => {
    if (pomodoroStatus?.isActive) {
      const modeIcon =
        pomodoroStatus.mode === 'focus' ? (
          <FireOutlined />
        ) : pomodoroStatus.mode === 'shortBreak' ? (
          <CoffeeOutlined />
        ) : (
          <SmileOutlined />
        );
      const accentColor =
        pomodoroStatus.mode === 'focus'
          ? '#ff4d4f'
          : pomodoroStatus.mode === 'shortBreak'
          ? '#52c41a'
          : '#722ed1';

      return (
        <Tooltip title={t('pomodoro.miniTimerTooltip', { title: pomodoroStatus.title })}>
          <Button
            type="default"
            size="small"
            shape="round"
            onClick={onPomodoroOpen}
            icon={modeIcon}
            data-testid="pomodoro-mini-timer"
            aria-label={t('pomodoro.miniTimerTooltip', { title: pomodoroStatus.title })}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              height: isMobile ? 36 : 32,
              padding: isMobile ? '0 10px' : '0 12px',
              borderColor: accentColor,
              color: accentColor,
              fontFamily: 'monospace',
              fontWeight: 600,
              fontSize: isMobile ? '12px' : '13px',
              opacity: pomodoroStatus.isRunning ? 1 : 0.85,
            }}
          >
            <span>{formatPomodoroTime(pomodoroStatus.timeLeft)}</span>
            {!pomodoroStatus.isRunning && !isMobile && (
              <span style={{ fontFamily: 'sans-serif', fontSize: '11px', fontWeight: 500 }}>
                ({t('pomodoro.pausedShort')})
              </span>
            )}
          </Button>
        </Tooltip>
      );
    }

    return (
      <Tooltip title={t('nav.focusMode')}>
        <Button
          type="text"
          shape="circle"
          onClick={onPomodoroOpen}
          aria-label={t('nav.focusMode')}
          icon={<FireOutlined style={{ fontSize: '18px', color: '#ff4d4f' }} />}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            ...(isMobile ? { width: 40, height: 40 } : {}),
          }}
        />
      </Tooltip>
    );
  };

  const mobileUserPopoverContent = (
    <div style={{ width: 'min(240px, calc(100vw - 32px))', padding: '4px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', paddingBottom: '10px', borderBottom: '1px solid var(--app-border-secondary)', marginBottom: '10px' }}>
        <Avatar style={{ backgroundColor: '#1890ff' }} icon={<UserOutlined />} size="default" />
        <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <Text strong style={{ fontSize: '14px' }} ellipsis>{user ? user.username : t('common.guest')}</Text>
          {user && (
            <Tag color={user.role === 'admin' ? 'red' : 'blue'} style={{ textTransform: 'uppercase', margin: '2px 0 0 0', width: 'fit-content', fontSize: '10px' }}>
              {user.role}
            </Tag>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: '12px', color: 'var(--app-text-secondary)' }}>{t('nav.language')}:</Text>
          <LanguageSelector size="small" />
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: '12px', color: 'var(--app-text-secondary)' }}>{t('nav.theme')}:</Text>
          <Button type="text" size="small" onClick={toggleTheme}
            icon={theme === 'dark' ? <SunOutlined style={{ color: '#faad14' }} /> : <MoonOutlined style={{ color: '#555' }} />}
            style={{ fontSize: '12px' }}
          >
            {theme === 'dark' ? t('nav.lightMode') : t('nav.darkMode')}
          </Button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: '12px', color: 'var(--app-text-secondary)' }}>Web Push:</Text>
          <Button type="text" size="small" onClick={onTogglePush}
            icon={<BellOutlined style={{ color: isPushEnabled ? '#52c41a' : '#555' }} />}
            style={{ fontSize: '12px' }}
          >
            {isPushEnabled ? t('nav.webPushOn') : t('nav.webPushOff')}
          </Button>
        </div>

        <MobilePwaMenuAction />

        <div style={{ paddingTop: '10px', borderTop: '1px solid var(--app-border-secondary)', marginTop: '2px' }}>
          <Popconfirm title={t('nav.logoutConfirm')} onConfirm={onLogout} okText={t('nav.logout')} cancelText={t('common.cancel')} placement="bottomRight">
            <Button type="primary" danger ghost icon={<LogoutOutlined />} block size="small" style={{ borderRadius: '6px' }}>
              {t('nav.logout')}
            </Button>
          </Popconfirm>
        </div>
      </div>
    </div>
  );

  return (
    <Header
      style={{
        position: 'fixed', top: 0, left: 0, right: 0, width: '100%',
        height: 'calc(64px + env(safe-area-inset-top, 0px))',
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingLeft: isMobile ? 'max(12px, env(safe-area-inset-left, 0px))' : '24px',
        paddingRight: isMobile ? 'max(12px, env(safe-area-inset-right, 0px))' : '24px',
        zIndex: 1000,
        background: theme === 'dark' ? 'rgba(31, 31, 31, 0.75)' : 'rgba(255, 255, 255, 0.75)',
        backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        boxShadow: isScrolled ? '0 4px 20px rgba(0, 0, 0, 0.08)' : (theme === 'dark' ? 'none' : '0 1px 4px rgba(0,21,41,.05)'),
        borderBottom: theme === 'dark' ? '1px solid #303030' : '1px solid var(--app-border-secondary)',
        transition: 'all 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      {/* Logo */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 'bold', fontSize: '18px', color: '#1890ff', cursor: 'pointer' }} onClick={onNavigateHome}>
        <ScheduleOutlined style={{ fontSize: '24px' }} />
        <span>TIMETABLE</span>
      </div>

      {/* Right Actions */}
      <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '6px' : '16px' }}>
        {!isOnline && (
          <Tag color="warning" icon={<DisconnectOutlined />} style={{ margin: 0, padding: '0 6px', fontSize: '11px' }}>
            {isMobile ? t('common.offlineShort') : t('common.offline')}
          </Tag>
        )}

        {isMobile ? (
          <>
            {renderPomodoroTrigger()}

            <NotificationPopover
              notifications={notifications} loading={loadingNotifs}
              onMarkRead={onMarkRead} onMarkAllRead={onMarkAllRead}
              onDelete={onDeleteNotif} onNotificationClick={onNotificationClick}
              onOpen={onLoadNotifications} theme={theme}
            />

            <Popover content={mobileUserPopoverContent} trigger="click" placement="bottomRight">
              <Button
                type="text"
                shape="circle"
                aria-label={t('nav.userMenu')}
                style={{ width: 40, height: 40, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <Avatar style={{ backgroundColor: '#1890ff' }} icon={<UserOutlined />} size="small" />
              </Button>
            </Popover>
          </>
        ) : (
          <>
            <Tooltip title={isPushEnabled ? t('nav.webPushEnabled') : t('nav.enableWebPush')}>
              <Button type="text" shape="circle" onClick={onTogglePush}
                icon={<BellOutlined style={{ fontSize: '18px', color: isPushEnabled ? '#52c41a' : (theme === 'dark' ? 'rgba(255, 255, 255, 0.65)' : '#555') }} />}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              />
            </Tooltip>

            <LanguageSelector size="small" />

            {renderPomodoroTrigger()}

            <Tooltip title={theme === 'dark' ? t('nav.lightMode') : t('nav.darkMode')}>
              <Button type="text" shape="circle" onClick={toggleTheme}
                icon={theme === 'dark' ? <SunOutlined style={{ fontSize: '18px', color: '#faad14' }} /> : <MoonOutlined style={{ fontSize: '18px', color: '#555' }} />}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              />
            </Tooltip>

            <NotificationPopover
              notifications={notifications} loading={loadingNotifs}
              onMarkRead={onMarkRead} onMarkAllRead={onMarkAllRead}
              onDelete={onDeleteNotif} onNotificationClick={onNotificationClick}
              onOpen={onLoadNotifications} theme={theme}
            />

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Avatar style={{ backgroundColor: '#1890ff' }} icon={<UserOutlined />} size="default" />
              <span style={{ fontWeight: 500, color: theme === 'dark' ? 'rgba(255, 255, 255, 0.85)' : '#333' }}>
                {user ? user.username : t('common.guest')}
              </span>
              {user && (
                <Tag color={user.role === 'admin' ? 'red' : 'blue'} style={{ textTransform: 'uppercase', margin: 0 }}>
                  {user.role}
                </Tag>
              )}
            </div>

            <Popconfirm title={t('nav.logoutConfirm')} onConfirm={onLogout} okText={t('nav.logout')} cancelText={t('common.cancel')} placement="bottomRight">
              <Button type="primary" danger ghost icon={<LogoutOutlined />} size="middle" style={{ borderRadius: '6px' }}>
                {t('nav.logout')}
              </Button>
            </Popconfirm>
          </>
        )}
      </div>
    </Header>
  );
};
