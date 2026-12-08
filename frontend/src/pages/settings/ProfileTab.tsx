import React, { useState, useEffect } from 'react';
import { Form, Input, Button, Space, Slider, Select, message } from 'antd';
import { UserOutlined, SaveOutlined, ClockCircleOutlined, GlobalOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import { updateProfile } from '../../services/userService';

/** IANA zones the browser knows, with a short fallback list for older browsers. */
const timezoneOptions: string[] = (() => {
  try {
    const list = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone');
    if (Array.isArray(list) && list.length) return list;
  } catch {
    // fall through
  }
  return [
    'Asia/Ho_Chi_Minh',
    'Asia/Bangkok',
    'Asia/Singapore',
    'Asia/Tokyo',
    'Europe/London',
    'Europe/Paris',
    'America/New_York',
    'America/Los_Angeles',
    'Australia/Sydney',
    'UTC',
  ];
})();

interface ProfileTabProps {
  profile: Record<string, any> | null;
  profileLoaded: boolean;
  onProfileUpdated: (patch: Record<string, any>) => void;
}

export const ProfileTab: React.FC<ProfileTabProps> = ({ profile, profileLoaded, onProfileUpdated }) => {
  const { t } = useTranslation();
  const [profileForm] = Form.useForm();
  const [profileLoading, setProfileLoading] = useState(false);
  const [serverTimezone, setServerTimezone] = useState('');
  const [pendingEmail, setPendingEmail] = useState('');

  useEffect(() => {
    if (!profile) return;
    profileForm.setFieldsValue({
      username: profile.username,
      email: profile.email,
      bufferMinutes: profile.bufferMinutes ?? 0,
      timezone: profile.hasCustomTimezone ? profile.timezone : '',
    });
    setServerTimezone(profile.timezone || '');
    setPendingEmail(profile.pendingEmail || '');
  }, [profile, profileForm]);

  const handleUpdateProfile = async (values: any) => {
    setProfileLoading(true);
    try {
      const result = await updateProfile({
        username: values.username,
        email: values.email,
        // Never send a placeholder value the user didn't set
        ...(profileLoaded || profileForm.isFieldTouched('bufferMinutes')
          ? { bufferMinutes: values.bufferMinutes }
          : {}),
        // Reminders, analytics and templates use this zone ('' = app default)
        ...(profileLoaded || profileForm.isFieldTouched('timezone')
          ? { timezone: values.timezone || '' }
          : {}),
      });
      setPendingEmail(result.pendingEmail || '');
      if (result.emailVerificationSent) {
        profileForm.setFieldValue('email', result.email);
      }

      const patch = {
        bufferMinutes: result.bufferMinutes ?? values.bufferMinutes ?? 0,
        username: result.username ?? values.username,
        email: result.email ?? profile?.email,
        pendingEmail: result.pendingEmail,
        timezone: (result as any).timezone ?? profile?.timezone,
        hasCustomTimezone: (result as any).hasCustomTimezone ?? !!values.timezone,
      };
      onProfileUpdated(patch);

      const userString = localStorage.getItem('user');
      if (userString) {
        const user = JSON.parse(userString);
        Object.assign(user, patch);
        localStorage.setItem('user', JSON.stringify(user));
      }

      if (result.emailVerificationSent) {
        message.info(t('settings.emailVerificationSent', { email: result.pendingEmail }));
      } else {
        message.success(t('common.success'));
      }
    } catch (err: any) {
      console.error(err);
      const msg = err.response?.data?.message || t('common.error');
      message.error(msg);
    } finally {
      setProfileLoading(false);
    }
  };

  return (
    <Form
      form={profileForm}
      layout="vertical"
      onFinish={handleUpdateProfile}
      size="large"
      style={{ marginTop: '16px' }}
    >
      <Form.Item
        name="username"
        label={t('auth.username')}
        rules={[
          { required: true, message: t('auth.usernameRequired') },
          { min: 3, message: t('settings.usernameMinLength') },
        ]}
      >
        <Input prefix={<UserOutlined style={{ color: 'rgba(0,0,0,0.25)' }} />} placeholder={t('auth.username')} style={{ borderRadius: '6px' }} />
      </Form.Item>

      <Form.Item
        name="email"
        label={t('auth.email')}
        extra={pendingEmail ? t('settings.pendingEmailNotice', { email: pendingEmail }) : undefined}
        rules={[
          { required: true, message: t('auth.emailRequired') },
          { type: 'email', message: t('auth.emailRequired') },
        ]}
      >
        <Input prefix={<UserOutlined style={{ color: 'rgba(0,0,0,0.25)' }} />} placeholder={t('auth.email')} style={{ borderRadius: '6px' }} />
      </Form.Item>

      <Form.Item
        name="bufferMinutes"
        label={
          <Space>
            <ClockCircleOutlined />
            {t('settings.bufferTimeLabel', 'Thời gian nghỉ giữa các sự kiện')}
          </Space>
        }
        tooltip={t('settings.bufferTimeTooltip', 'Khoảng cách tối thiểu (phút) giữa 2 sự kiện liên tiếp. Nếu > 0, hệ thống sẽ cảnh báo khi tạo sự kiện quá sát nhau.')}
      >
        <Slider
          min={0}
          max={60}
          step={5}
          marks={{ 0: '0', 5: '5', 10: '10', 15: '15', 30: '30', 60: '60' }}
          tooltip={{ formatter: (val) => `${val} ${t('settings.minutes', 'phút')}` }}
        />
      </Form.Item>

      <Form.Item
        name="timezone"
        label={
          <Space>
            <GlobalOutlined />
            {t('settings.timezoneLabel')}
          </Space>
        }
        tooltip={t('settings.timezoneTooltip')}
      >
        <Select
          showSearch
          allowClear
          placeholder={t('settings.timezoneDefault', { zone: serverTimezone })}
          options={[
            { value: '', label: t('settings.timezoneDefault', { zone: serverTimezone }) },
            ...timezoneOptions.map((tz) => ({ value: tz, label: tz })),
          ]}
          style={{ width: '100%', maxWidth: 360 }}
        />
      </Form.Item>

      <Form.Item style={{ marginBottom: 0, marginTop: '24px' }}>
        <Button
          type="primary"
          htmlType="submit"
          loading={profileLoading}
          icon={<SaveOutlined />}
          style={{ borderRadius: '6px' }}
        >
          {t('common.save')}
        </Button>
      </Form.Item>
    </Form>
  );
};
