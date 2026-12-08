import React, { useState, useEffect, useCallback } from 'react';
import { Card, Space, Typography, Tag, Switch, Button, Popconfirm, message } from 'antd';
import { CloudSyncOutlined, CheckCircleOutlined, SyncOutlined, DisconnectOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import {
  getGoogleAuthUrl,
  getGoogleSyncStatus,
  toggleGoogleSync,
  disconnectGoogle,
  syncGoogleNow,
  GoogleSyncStatus,
} from '../../services/googleSyncService';
import { useAppLocale } from '../../utils/useAppLocale';

const { Text, Paragraph } = Typography;

export const GoogleSyncTab: React.FC = () => {
  const { t } = useTranslation();
  const { intlLocale } = useAppLocale();
  const [googleStatus, setGoogleStatus] = useState<GoogleSyncStatus>({
    connected: false,
    syncEnabled: false,
    lastSyncAt: null,
  });
  const [googleLoading, setGoogleLoading] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);

  const loadGoogleStatus = useCallback(async () => {
    setGoogleLoading(true);
    try {
      const status = await getGoogleSyncStatus();
      setGoogleStatus(status);
    } catch (err) {
      console.error('Error loading Google sync status:', err);
    } finally {
      setGoogleLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGoogleStatus();

    const urlParams = new URLSearchParams(window.location.search);
    const syncResult = urlParams.get('google_sync');
    if (syncResult === 'success') {
      message.success(t('settings.googleConnectSuccess'));
      window.history.replaceState({}, document.title, window.location.pathname);
      loadGoogleStatus();
    } else if (syncResult === 'error') {
      message.error(t('settings.googleConnectError'));
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, [loadGoogleStatus, t]);

  const handleConnectGoogle = async () => {
    setGoogleLoading(true);
    try {
      const url = await getGoogleAuthUrl();
      window.location.href = url;
    } catch (err: any) {
      message.error(err.response?.data?.message || t('settings.googleAuthUrlError'));
      setGoogleLoading(false);
    }
  };

  const handleToggleGoogleSync = async (checked: boolean) => {
    try {
      const res = await toggleGoogleSync(checked);
      message.success(res.message);
      setGoogleStatus((prev) => ({ ...prev, syncEnabled: res.syncEnabled }));
    } catch (err: any) {
      message.error(err.response?.data?.message || t('settings.googleToggleError'));
    }
  };

  const handleDisconnectGoogle = async () => {
    setGoogleLoading(true);
    try {
      const res = await disconnectGoogle();
      message.success(res.message);
      setGoogleStatus({ connected: false, syncEnabled: false, lastSyncAt: null });
    } catch (err: any) {
      message.error(err.response?.data?.message || t('settings.googleDisconnectError'));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSyncGoogleNow = async () => {
    setSyncingNow(true);
    try {
      const res = await syncGoogleNow();
      message.success(res.message || t('settings.googleSyncSuccess'));
      loadGoogleStatus();
    } catch (err: any) {
      message.error(err.response?.data?.message || t('settings.googleSyncError'));
    } finally {
      setSyncingNow(false);
    }
  };

  return (
    <div style={{ marginTop: '16px' }}>
      <Card
        type="inner"
        title={
          <Space>
            <CloudSyncOutlined style={{ color: '#4285F4' }} />
            <span>{t('settings.googleSyncTitle')}</span>
          </Space>
        }
        style={{ borderRadius: '8px' }}
      >
        {googleStatus.connected ? (
          <Space direction="vertical" style={{ width: '100%' }} size="middle">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <Space>
                <CheckCircleOutlined style={{ color: '#52c41a', fontSize: '18px' }} />
                <Text strong style={{ color: '#52c41a' }}>{t('settings.googleConnected')}</Text>
              </Space>
              <Tag color="success">{t('settings.googleActiveTag')}</Tag>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, background: 'var(--app-fill-alter, #fafafa)', padding: '12px 16px', borderRadius: '6px' }}>
              <div>
                <Text strong style={{ display: 'block' }}>{t('settings.googleAutoSync')}</Text>
                <Text type="secondary" style={{ fontSize: '12px' }}>
                  {t('settings.googleAutoSyncDesc')}
                </Text>
              </div>
              <Switch checked={googleStatus.syncEnabled} onChange={handleToggleGoogleSync} />
            </div>

            {googleStatus.lastSyncAt && (
              <Text type="secondary" style={{ fontSize: '12px', display: 'block' }}>
                {t('settings.googleLastSync')}: {new Date(googleStatus.lastSyncAt).toLocaleString(intlLocale)}
              </Text>
            )}

            <Space wrap style={{ marginTop: '8px' }}>
              <Button
                type="primary"
                icon={<SyncOutlined spin={syncingNow} />}
                loading={syncingNow}
                onClick={handleSyncGoogleNow}
              >
                {t('settings.googleSyncNow')}
              </Button>
              <Popconfirm
                title={t('settings.googleDisconnectConfirm')}
                description={t('settings.googleDisconnectDesc')}
                onConfirm={handleDisconnectGoogle}
                okText={t('settings.googleDisconnect')}
                cancelText={t('common.cancel')}
                okButtonProps={{ danger: true }}
              >
                <Button danger icon={<DisconnectOutlined />}>
                  {t('settings.googleDisconnect')}
                </Button>
              </Popconfirm>
            </Space>
          </Space>
        ) : (
          <Space direction="vertical" style={{ width: '100%' }} size="middle">
            <Paragraph type="secondary" style={{ marginBottom: 0 }}>
              {t('settings.googleIntro')}
            </Paragraph>
            <Button
              type="primary"
              icon={<CloudSyncOutlined />}
              loading={googleLoading}
              onClick={handleConnectGoogle}
              style={{ background: '#4285F4', borderColor: '#4285F4', borderRadius: '6px' }}
              size="large"
            >
              {t('settings.googleConnectBtn')}
            </Button>
          </Space>
        )}
      </Card>
    </div>
  );
};
