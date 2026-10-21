import React, { useState, useEffect } from 'react';
import { Card, Form, Input, Button, Radio, Tabs, message, Divider } from 'antd';
import { UserOutlined, LockOutlined, MailOutlined, ScheduleOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LanguageSelector } from '../components/LanguageSelector';
import api from '../services/api';

// Quick demo login: dev builds only, credentials from frontend/.env.local (AUTH-01/07).
// `import.meta.env.DEV` is false in production builds, so this is dropped entirely.
const DEMO_ACCOUNTS = import.meta.env.DEV && import.meta.env.VITE_DEMO_ADMIN_PASSWORD
  ? {
      admin: { email: 'admin@example.com', password: String(import.meta.env.VITE_DEMO_ADMIN_PASSWORD) },
      user: { email: 'user@example.com', password: String(import.meta.env.VITE_DEMO_USER_PASSWORD || '') },
    }
  : null;

const { TabPane } = Tabs;

export const Login: React.FC = () => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'login' | 'register'>('login');
  const navigate = useNavigate();

  // If user is already logged in, redirect to dashboard
  useEffect(() => {
    const user = localStorage.getItem('user');
    if (user) {
      navigate('/dashboard');
    }
  }, [navigate]);

  const handleQuickLogin = async (role: 'admin' | 'user') => {
    const account = DEMO_ACCOUNTS?.[role];
    if (!account) return;
    setLoading(true);

    try {
      // Demo accounts are created by the backend seed (SEED=true), never from here
      const response = await api.post('/auth/login', account);

      localStorage.setItem('user', JSON.stringify(response.data));
      localStorage.setItem('offlineMode', 'false');
      message.success(`Đăng nhập thành công với tài khoản ${response.data.username}!`);
      navigate('/dashboard');
    } catch (error: any) {
      console.error('Quick login failed:', error);
      let msg = 'Không thể kết nối đến máy chủ backend (Port 5000) hoặc MongoDB. Vui lòng đảm bảo backend đang chạy!';
      if (error.response?.status === 401 || error.response?.status === 400) {
        msg = 'Chưa có tài khoản demo. Bật SEED=true và đặt SEED_*_PASSWORD ở backend, mật khẩu trùng VITE_DEMO_*_PASSWORD.';
      } else if (error.response?.data?.message) {
        msg = error.response.data.message;
      }
      message.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const onFinishLogin = async (values: any) => {
    setLoading(true);
    try {
      // POST to backend login route via relative path (proxied)
      const response = await api.post('/auth/login', {
        email: values.email,
        password: values.password,
      });

      localStorage.setItem('user', JSON.stringify(response.data));
      localStorage.setItem('offlineMode', 'false');
      message.success(`Chào mừng ${response.data.username} trở lại!`);
      navigate('/dashboard');
    } catch (error: any) {
      console.error(error);
      let msg = 'Đăng nhập thất bại, vui lòng kiểm tra lại thông tin.';
      if (error.response?.data?.message) {
        msg = error.response.data.message;
      } else if (!error.response) {
        msg = 'Không thể kết nối đến máy chủ backend (Port 5000). Vui lòng kiểm tra dịch vụ backend.';
      }
      message.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const onFinishRegister = async (values: any) => {
    setLoading(true);
    try {
      const response = await api.post('/auth/register', {
        username: values.username,
        email: values.email,
        password: values.password,
        role: values.role,
      });

      localStorage.setItem('user', JSON.stringify(response.data));
      localStorage.setItem('offlineMode', 'false');
      message.success(`Đăng ký tài khoản ${response.data.username} thành công!`);
      navigate('/dashboard');
    } catch (error: any) {
      console.error(error);
      let msg = 'Đăng ký thất bại, vui lòng thử lại.';
      if (error.response?.data?.message) {
        msg = error.response.data.message;
      } else if (!error.response) {
        msg = 'Không thể kết nối đến máy chủ backend (Port 5000). Vui lòng kiểm tra dịch vụ backend.';
      }
      message.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        minHeight: '100vh',
        background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
        padding: '20px',
      }}
    >
      <Card
        style={{
          width: '100%',
          maxWidth: '440px',
          borderRadius: '16px',
          boxShadow: '0 8px 32px 0 rgba(31, 38, 135, 0.37)',
          backdropFilter: 'blur(4px)',
          border: '1px solid rgba(255, 255, 255, 0.18)',
        }}
        bodyStyle={{ padding: '32px 24px', position: 'relative' }}
      >
        <div style={{ position: 'absolute', top: 16, right: 16 }}>
          <LanguageSelector size="small" />
        </div>

        <div style={{ textAlign: 'center', marginBottom: '24px' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '56px',
              height: '56px',
              backgroundColor: '#f0f5ff',
              borderRadius: '12px',
              marginBottom: '12px',
              color: '#1890ff',
            }}
          >
            <ScheduleOutlined style={{ fontSize: '32px' }} />
          </div>
          <h2 style={{ fontSize: '24px', fontWeight: 'bold', margin: '0 0 8px 0', color: '#111' }}>
            {t('common.appTitle')}
          </h2>
          <p style={{ color: '#8c8c8c', margin: 0 }}>TIMETABLE</p>
        </div>

        <Tabs
          activeKey={activeTab}
          onChange={(key) => setActiveTab(key as any)}
          centered
          style={{ marginBottom: '16px' }}
        >
          <TabPane tab={t('auth.login')} key="login">
            <Form name="login_form" layout="vertical" onFinish={onFinishLogin} size="large">
              <Form.Item
                name="email"
                label={t('auth.email')}
                rules={[
                  { required: true, message: t('auth.emailRequired') },
                  { type: 'email', message: t('auth.emailRequired') },
                ]}
              >
                <Input prefix={<MailOutlined style={{ color: '#bfbfbf' }} />} placeholder="email@example.com" />
              </Form.Item>

              <Form.Item
                name="password"
                label={t('auth.password')}
                rules={[{ required: true, message: t('auth.passwordRequired') }]}
              >
                <Input.Password
                  prefix={<LockOutlined style={{ color: '#bfbfbf' }} />}
                  placeholder={t('auth.password')}
                />
              </Form.Item>

              <Form.Item style={{ marginTop: '24px' }}>
                <Button type="primary" htmlType="submit" block loading={loading} style={{ borderRadius: '6px' }}>
                  {t('auth.login')}
                </Button>
              </Form.Item>
            </Form>
          </TabPane>

          <TabPane tab={t('auth.register')} key="register">
            <Form name="register_form" layout="vertical" onFinish={onFinishRegister} size="large">
              <Form.Item
                name="username"
                label={t('auth.username')}
                rules={[{ required: true, message: t('auth.usernameRequired') }]}
              >
                <Input prefix={<UserOutlined style={{ color: '#bfbfbf' }} />} placeholder={t('auth.username')} />
              </Form.Item>

              <Form.Item
                name="email"
                label={t('auth.email')}
                rules={[
                  { required: true, message: t('auth.emailRequired') },
                  { type: 'email', message: t('auth.emailRequired') },
                ]}
              >
                <Input prefix={<MailOutlined style={{ color: '#bfbfbf' }} />} placeholder="email@example.com" />
              </Form.Item>

              <Form.Item
                name="password"
                label={t('auth.password')}
                rules={[
                  { required: true, message: t('auth.passwordRequired') },
                  { min: 6, message: t('auth.passwordRequired') },
                ]}
              >
                <Input.Password
                  prefix={<LockOutlined style={{ color: '#bfbfbf' }} />}
                  placeholder={t('auth.password')}
                />
              </Form.Item>

              <Form.Item
                name="role"
                label="Vai trò"
                initialValue="user"
                rules={[{ required: true, message: 'Vui lòng chọn vai trò!' }]}
              >
                <Radio.Group style={{ width: '100%', textAlign: 'center' }}>
                  <Radio.Button value="user" style={{ width: '50%', borderTopLeftRadius: '6px', borderBottomLeftRadius: '6px' }}>
                    Người dùng (Xem lịch)
                  </Radio.Button>
                  <Radio.Button value="admin" style={{ width: '50%', borderTopRightRadius: '6px', borderBottomRightRadius: '6px' }}>
                    Quản trị viên (Tạo lịch)
                  </Radio.Button>
                </Radio.Group>
              </Form.Item>

              <Form.Item style={{ marginTop: '24px' }}>
                <Button type="primary" htmlType="submit" block loading={loading} style={{ borderRadius: '6px' }}>
                  Đăng Ký
                </Button>
              </Form.Item>
            </Form>
          </TabPane>
        </Tabs>

        {DEMO_ACCOUNTS && (
          <>
            <Divider style={{ margin: '16px 0', borderColor: '#f0f0f0' }}>
              <span style={{ color: '#8c8c8c', fontSize: '13px', fontWeight: 'normal' }}>
                Hoặc Trải nghiệm nhanh (Demo)
              </span>
            </Divider>

            <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
              <Button
                onClick={() => handleQuickLogin('admin')}
                style={{
                  flex: 1,
                  borderRadius: '6px',
                  borderColor: '#ffccc7',
                  color: '#ff4d4f',
                  backgroundColor: '#fff1f0',
                  fontWeight: 500,
                  height: '40px'
                }}
              >
                Quyền Admin (Tạo/Sửa)
              </Button>
              <Button
                onClick={() => handleQuickLogin('user')}
                style={{
                  flex: 1,
                  borderRadius: '6px',
                  borderColor: '#adc6ff',
                  color: '#2f54eb',
                  backgroundColor: '#f0f5ff',
                  fontWeight: 500,
                  height: '40px'
                }}
              >
                Quyền User (Xem)
              </Button>
            </div>
          </>
        )}
      </Card>
    </div>
  );
};
