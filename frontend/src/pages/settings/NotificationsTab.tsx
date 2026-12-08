import React, { useState, useEffect } from 'react';
import { Typography, Switch, Input, Button, Space, Popconfirm, message } from 'antd';
import { MailOutlined, SaveOutlined, LinkOutlined, CopyOutlined, SyncOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import { updateProfile, generateFeedToken, revokeFeedToken } from '../../services/userService';
import { copyToClipboard } from '../../utils/clipboard';

interface NotificationsTabProps {
  profile: Record<string, any> | null;
  feedChecking: boolean;
  onProfileUpdated: (patch: Record<string, any>) => void;
}

export const NotificationsTab: React.FC<NotificationsTabProps> = ({ profile, feedChecking, onProfileUpdated }) => {
  const { t } = useTranslation();
  const [emailNotifEnabled, setEmailNotifEnabled] = useState(false);
  const [notifEmail, setNotifEmail] = useState('');
  const [notifSaving, setNotifSaving] = useState(false);
  const [calendarFeedToken, setCalendarFeedToken] = useState('');
  const [feedLoading, setFeedLoading] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setEmailNotifEnabled(!!profile.emailNotifications);
    setNotifEmail(profile.notificationEmail || profile.email || '');
    setCalendarFeedToken(profile.calendarFeedToken || '');
  }, [profile]);

  const syncFeedTokenCache = (token: string) => {
    const u = localStorage.getItem('user');
    if (!u) return;
    try {
      const p = JSON.parse(u);
      if (token) p.calendarFeedToken = token;
      else delete p.calendarFeedToken;
      localStorage.setItem('user', JSON.stringify(p));
    } catch {
      // ignore cache errors
    }
  };

  const handleGenerateFeed = async () => {
    setFeedLoading(true);
    try {
      const result = await generateFeedToken();
      setCalendarFeedToken(result.calendarFeedToken);
      syncFeedTokenCache(result.calendarFeedToken);
      onProfileUpdated({ calendarFeedToken: result.calendarFeedToken });
      message.success(t('settings.feedGenerated'));
    } catch (err: any) {
      message.error(err.response?.data?.message || t('common.error'));
    } finally {
      setFeedLoading(false);
    }
  };

  const handleRevokeFeed = async () => {
    setFeedLoading(true);
    try {
      await revokeFeedToken();
      setCalendarFeedToken('');
      syncFeedTokenCache('');
      onProfileUpdated({ calendarFeedToken: '' });
      message.success(t('settings.feedRevoked'));
    } catch (err: any) {
      message.error(err.response?.data?.message || t('common.error'));
    } finally {
      setFeedLoading(false);
    }
  };

  const handleSaveEmailNotif = async () => {
    setNotifSaving(true);
    try {
      const userString = localStorage.getItem('user');
      const user = userString ? JSON.parse(userString) : {};
      // Only the notification fields — don't touch the rest of the profile
      const result = await updateProfile({
        emailNotifications: emailNotifEnabled,
        notificationEmail: notifEmail,
      });
      user.emailNotifications = emailNotifEnabled;
      user.notificationEmail = notifEmail;
      if (result.bufferMinutes !== undefined) user.bufferMinutes = result.bufferMinutes;
      localStorage.setItem('user', JSON.stringify(user));
      onProfileUpdated({ emailNotifications: emailNotifEnabled, notificationEmail: notifEmail });
      message.success(t('common.success'));
    } catch (err: any) {
      const msg = err.response?.data?.message || t('common.error');
      message.error(msg);
    } finally {
      setNotifSaving(false);
    }
  };

  const feedUrl = `${window.location.origin}/api/schedules/feed/${calendarFeedToken}`;

  return (
    <div style={{ maxWidth: 520 }}>
      <Typography.Title level={5} style={{ marginBottom: '16px' }}>
        <MailOutlined /> {t('settings.emailNotifTitle', 'Thông báo qua Email')}
      </Typography.Title>
      <Typography.Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 20 }}>
        {t('settings.emailNotifDesc', 'Nhận email nhắc nhở trước khi sự kiện diễn ra. Yêu cầu server cấu hình SMTP.')}
      </Typography.Paragraph>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 500 }}>{t('settings.enableEmailNotif', 'Bật thông báo email')}</span>
          <Switch checked={emailNotifEnabled} onChange={setEmailNotifEnabled} />
        </div>

        {emailNotifEnabled && (
          <div>
            <div style={{ fontSize: 12, fontWeight: 500, color: '#595959', marginBottom: 4 }}>
              {t('settings.notifEmailLabel', 'Email nhận thông báo')}
            </div>
            <Input
              prefix={<MailOutlined style={{ color: '#bfbfbf' }} />}
              placeholder={t('settings.notifEmailPlaceholder', 'Để trống sẽ dùng email tài khoản')}
              value={notifEmail}
              onChange={(e) => setNotifEmail(e.target.value)}
              style={{ borderRadius: 6 }}
            />
            <Typography.Text type="secondary" style={{ fontSize: 11, marginTop: 4, display: 'block' }}>
              {t('settings.notifEmailHint', 'Để trống sẽ gửi đến email đăng ký tài khoản của bạn.')}
            </Typography.Text>
          </div>
        )}

        <Button
          type="primary"
          icon={<SaveOutlined />}
          loading={notifSaving}
          style={{ borderRadius: 6, alignSelf: 'flex-start' }}
          onClick={handleSaveEmailNotif}
        >
          {t('common.save')}
        </Button>
      </div>

      {/* Webcal Feed Section */}
      <div style={{ marginTop: 32, borderTop: '1px solid #f0f0f0', paddingTop: 24 }}>
        <Typography.Title level={5} style={{ marginBottom: '8px' }}>
          <LinkOutlined /> {t('settings.calendarFeedTitle', 'Đăng ký lịch (webcal)')}
        </Typography.Title>
        <Typography.Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 16 }}>
          {t('settings.calendarFeedDesc', 'Tạo link để đăng ký lịch trình vào Google Calendar, Apple Calendar hoặc Outlook. Lịch sẽ tự động cập nhật.')}
        </Typography.Paragraph>

        {calendarFeedToken ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Space.Compact style={{ width: '100%' }}>
              <Input readOnly value={feedUrl} style={{ fontFamily: 'monospace', fontSize: 12 }} />
              <Button
                icon={<CopyOutlined />}
                onClick={async () => {
                  const ok = await copyToClipboard(feedUrl);
                  if (ok) {
                    message.success(t('settings.feedCopied'));
                  } else {
                    message.error(t('common.copyFailed'));
                  }
                }}
              >
                {t('settings.copyButton')}
              </Button>
            </Space.Compact>
            <Typography.Paragraph type="secondary" style={{ fontSize: 11, marginBottom: 0 }}>
              {'💡 '}<strong>{t('settings.feedHowTo', 'Cách dùng')}:</strong><br />
              {t('settings.feedGuideGoogle')}<br />
              {t('settings.feedGuideApple')}<br />
              {t('settings.feedGuideOutlook')}
            </Typography.Paragraph>
            <Space wrap>
              <Popconfirm
                title={t('settings.regenerateFeedConfirmTitle')}
                description={t('settings.regenerateFeedConfirmDesc')}
                okText={t('settings.regenerateFeed')}
                cancelText={t('common.cancel')}
                okButtonProps={{ danger: true }}
                onConfirm={handleGenerateFeed}
              >
                <Button size="small" icon={<SyncOutlined />} loading={feedLoading} style={{ borderRadius: 6 }}>
                  {t('settings.regenerateFeed')}
                </Button>
              </Popconfirm>
              <Popconfirm
                title={t('settings.revokeFeedConfirmTitle')}
                description={t('settings.revokeFeedConfirmDesc')}
                okText={t('settings.revokeFeed')}
                cancelText={t('common.cancel')}
                okButtonProps={{ danger: true }}
                onConfirm={handleRevokeFeed}
              >
                <Button danger size="small" loading={feedLoading} style={{ borderRadius: 6 }}>
                  {t('settings.revokeFeed')}
                </Button>
              </Popconfirm>
            </Space>
          </div>
        ) : (
          <Button
            type="primary"
            icon={<LinkOutlined />}
            loading={feedLoading || feedChecking}
            disabled={feedChecking}
            style={{ borderRadius: 6 }}
            onClick={handleGenerateFeed}
          >
            {t('settings.generateFeed')}
          </Button>
        )}
      </div>
    </div>
  );
};
