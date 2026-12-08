import React from 'react';
import {
  CalendarOutlined,
  BarChartOutlined,
  SettingOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import { useNavigate, useLocation } from 'react-router-dom';

interface MobileBottomNavProps {
  isAdmin: boolean;
  theme: 'light' | 'dark';
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({ isAdmin, theme }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();

  // UI-02: Groups (and Users for admins) tabs for mobile navigation.
  const iconStyle = { fontSize: '19px', marginBottom: '2px' };
  const tabs = [
    { key: '/dashboard', icon: <CalendarOutlined style={iconStyle} />, label: t('nav.timetable') },
    { key: '/analytics', icon: <BarChartOutlined style={iconStyle} />, label: t('nav.analytics') },
    { key: '/groups', icon: <TeamOutlined style={iconStyle} />, label: t('nav.groups', 'Nhóm') },
    ...(isAdmin ? [{ key: '/users', icon: <UserOutlined style={iconStyle} />, label: t('nav.userManagement') }] : []),
    { key: '/settings', icon: <SettingOutlined style={iconStyle} />, label: t('nav.settings') },
  ];

  return (
    <nav
      aria-label={t('nav.mobileNav')}
      data-testid="mobile-bottom-nav"
      style={{
        position: 'fixed', bottom: 0, left: 0, right: 0, width: '100%',
        minHeight: '62px',
        height: 'auto',
        boxSizing: 'border-box',
        background: theme === 'dark' ? '#1f1f1f' : '#ffffff',
        borderTop: theme === 'dark' ? '1px solid #303030' : '1px solid #f0f0f0',
        display: 'grid',
        gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))`,
        alignItems: 'stretch', zIndex: 1000,
        boxShadow: '0 -2px 10px rgba(0,0,0,0.06)',
        paddingTop: '4px',
        paddingBottom: 'calc(6px + env(safe-area-inset-bottom, 0px))',
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
      }}
    >
      {tabs.map((tab) => {
        const isActive = location.pathname === tab.key;
        return (
          <button
            type="button"
            key={tab.key}
            aria-current={isActive ? 'page' : undefined}
            onClick={() => navigate(tab.key)}
            style={{
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
              minHeight: '48px', width: '100%', minWidth: 0,
              border: 'none', background: 'transparent', padding: '4px 2px', margin: 0,
              cursor: 'pointer',
              color: isActive ? '#1890ff' : (theme === 'dark' ? '#a0a0a0' : '#8c8c8c'),
              borderTop: isActive ? '2px solid #1890ff' : '2px solid transparent',
              transition: 'all 0.2s',
            }}
          >
            {tab.icon}
            <span style={{ fontSize: '11px', fontWeight: isActive ? 600 : 400, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '0 2px' }}>{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
};
