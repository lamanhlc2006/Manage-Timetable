import React, { useState, useEffect, useCallback } from 'react';
import { Card, Tabs, Typography } from 'antd';
import {
  UserOutlined,
  LockOutlined,
  FolderOpenOutlined,
  GlobalOutlined,
  CloudSyncOutlined,
  TagsOutlined,
  BellOutlined,
} from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import { fetchMyProfile } from '../services/userService';
import { useAuth } from '../context/AuthContext';
import { ProfileTab } from './settings/ProfileTab';
import { AppearanceTab } from './settings/AppearanceTab';
import { SecurityTab } from './settings/SecurityTab';
import { CategoriesTab } from './settings/CategoriesTab';
import { TagsTab } from './settings/TagsTab';
import { NotificationsTab } from './settings/NotificationsTab';
import { GoogleSyncTab } from './settings/GoogleSyncTab';
import { EmailVerificationNotice } from '../components/EmailVerificationNotice';
import { useIsMobile } from '../utils/useIsMobile';

const { Title, Paragraph } = Typography;

export const Settings: React.FC = () => {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [profile, setProfile] = useState<Record<string, any> | null>(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || 'null');
    } catch (err) {
      console.error('Error parsing user details:', err);
      return null;
    }
  });
  // True once the real profile came from the server; until then unchanged fields aren't sent
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [feedChecking, setFeedChecking] = useState(true);

  const initialTab = new URLSearchParams(window.location.search).get('google_sync')
    ? 'google_sync'
    : 'profile';

  // SET-01: load the real profile from /auth/me once so ProfileTab & NotificationsTab stay in sync
  useEffect(() => {
    let cancelled = false;
    fetchMyProfile()
      .then((serverProfile) => {
        if (cancelled) return;
        setProfile(serverProfile);
        setProfileLoaded(true);
        try {
          const cached = JSON.parse(localStorage.getItem('user') || '{}');
          const nextUser = { ...cached, ...serverProfile };
          if (!serverProfile.pendingEmail) {
            delete nextUser.pendingEmail;
          }
          localStorage.setItem('user', JSON.stringify(nextUser));
          window.dispatchEvent(new CustomEvent('auth:profile-updated', { detail: nextUser }));
        } catch {
          // ignore cache write errors
        }
      })
      .catch((err) => console.error('Error loading profile:', err))
      .finally(() => {
        if (!cancelled) setFeedChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleProfileUpdated = useCallback((patch: Record<string, any>) => {
    setProfile((prev) => ({ ...(prev || {}), ...patch }));
  }, []);

  const tabsItems = [
    {
      key: 'profile',
      label: (
        <span>
          <UserOutlined />
          {t('settings.profileInfo')}
        </span>
      ),
      children: (
        <ProfileTab
          profile={profile}
          profileLoaded={profileLoaded}
          onProfileUpdated={handleProfileUpdated}
        />
      ),
    },
    {
      key: 'appearance',
      label: (
        <span>
          <GlobalOutlined />
          {t('settings.appearance')}
        </span>
      ),
      children: <AppearanceTab />,
    },
    {
      key: 'security',
      label: (
        <span>
          <LockOutlined />
          {t('settings.securityTab')}
        </span>
      ),
      children: <SecurityTab />,
    },
    {
      key: 'categories',
      label: (
        <span>
          <FolderOpenOutlined />
          {t('settings.categoryManagement')}
        </span>
      ),
      children: <CategoriesTab isAdmin={isAdmin} />,
    },
    {
      key: 'tags',
      label: (
        <span>
          <TagsOutlined />
          {t('settings.tagManagement')}
        </span>
      ),
      children: <TagsTab />,
    },
    {
      key: 'notifications',
      label: (
        <span>
          <BellOutlined />
          {t('settings.notificationsTab', 'Thông báo')}
        </span>
      ),
      children: (
        <NotificationsTab
          profile={profile}
          feedChecking={feedChecking}
          onProfileUpdated={handleProfileUpdated}
        />
      ),
    },
    {
      key: 'google_sync',
      label: (
        <span>
          <CloudSyncOutlined />
          Google Calendar
        </span>
      ),
      children: <GoogleSyncTab />,
    },
  ];

  return (
    <div style={{ maxWidth: '640px', margin: '0 auto', padding: '12px 0' }}>
      <EmailVerificationNotice />
      <div style={{ marginBottom: '20px' }}>
        <Title level={3} style={{ margin: 0 }}>
          {t('settings.title')}
        </Title>
        <Paragraph type="secondary">
          {t('settings.subtitle')}
        </Paragraph>
      </div>

      <Card
        variant="borderless"
        style={{
          borderRadius: '12px',
          boxShadow: '0 4px 20px rgba(0,0,0,0.05)',
        }}
        styles={{ body: { padding: isMobile ? 12 : 24 } }}
      >
        <Tabs defaultActiveKey={initialTab} items={tabsItems} />
      </Card>
    </div>
  );
};
