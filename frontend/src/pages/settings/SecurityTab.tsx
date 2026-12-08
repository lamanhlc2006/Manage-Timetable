import React, { useState } from 'react';
import { Form, Input, Button, message } from 'antd';
import { LockOutlined, KeyOutlined, SaveOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import { changePassword } from '../../services/userService';

export const SecurityTab: React.FC = () => {
  const { t } = useTranslation();
  const [passwordForm] = Form.useForm();
  const [passwordLoading, setPasswordLoading] = useState(false);

  const handleChangePassword = async (values: any) => {
    if (values.newPassword !== values.confirmPassword) {
      message.error(t('settings.passwordMismatch'));
      return;
    }
    setPasswordLoading(true);
    try {
      await changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      message.success(t('common.success'));
      passwordForm.resetFields();
    } catch (err: any) {
      console.error(err);
      const msg = err.response?.data?.message || t('common.error');
      message.error(msg);
    } finally {
      setPasswordLoading(false);
    }
  };

  return (
    <Form
      form={passwordForm}
      layout="vertical"
      onFinish={handleChangePassword}
      size="large"
      style={{ marginTop: '16px' }}
    >
      <Form.Item
        name="currentPassword"
        label={t('settings.currentPassword')}
        rules={[{ required: true, message: t('settings.currentPasswordRequired') }]}
      >
        <Input.Password
          prefix={<LockOutlined style={{ color: 'rgba(0,0,0,0.25)' }} />}
          placeholder={t('settings.currentPassword')}
          style={{ borderRadius: '6px' }}
        />
      </Form.Item>

      <Form.Item
        name="newPassword"
        label={t('settings.newPassword')}
        rules={[
          { required: true, message: t('settings.newPasswordRequired') },
          { min: 6, message: t('settings.newPasswordMinLength') },
        ]}
      >
        <Input.Password
          prefix={<KeyOutlined style={{ color: 'rgba(0,0,0,0.25)' }} />}
          placeholder={t('settings.newPassword')}
          style={{ borderRadius: '6px' }}
        />
      </Form.Item>

      <Form.Item
        name="confirmPassword"
        label={t('auth.confirmPassword')}
        rules={[{ required: true, message: t('settings.confirmPasswordRequired') }]}
      >
        <Input.Password
          prefix={<KeyOutlined style={{ color: 'rgba(0,0,0,0.25)' }} />}
          placeholder={t('auth.confirmPassword')}
          style={{ borderRadius: '6px' }}
        />
      </Form.Item>

      <Form.Item style={{ marginBottom: 0, marginTop: '24px' }}>
        <Button
          type="primary"
          htmlType="submit"
          loading={passwordLoading}
          icon={<SaveOutlined />}
          style={{ borderRadius: '6px' }}
        >
          {t('common.save')}
        </Button>
      </Form.Item>
    </Form>
  );
};
