import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Table,
  Card,
  Input,
  Button,
  Tag,
  Badge,
  Popconfirm,
  message,
  Space,
  Tooltip,
  Modal,
} from 'antd';
import {
  SearchOutlined,
  UnlockOutlined,
  LockOutlined,
  UserSwitchOutlined,
  UserOutlined,
  KeyOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import {
  fetchUsers,
  updateUserRole,
  toggleUserStatus,
  resetPassword,
  UserDetail,
} from '../services/userService';
import { useTranslation } from 'react-i18next';

export const UserManagement: React.FC = () => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<UserDetail[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(10);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Retrieve current logged-in user to disable self-modifications
  const currentUserString = localStorage.getItem('user');
  let currentUserId = '';
  if (currentUserString) {
    try {
      const parsed = JSON.parse(currentUserString);
      currentUserId = parsed._id || '';
    } catch (e) {
      console.error(e);
    }
  }

  // Debounce the search input keyword changes
  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setSearch(val);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      setDebouncedSearch(val);
      setPage(1); // Reset to page 1 on search
    }, 500);
  };

  // Clean up debounce timer on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  // Fetch users list from backend or local storage
  const loadUsersList = useCallback(async () => {
    try {
      setLoading(true);
      const data = await fetchUsers({
        page,
        limit: pageSize,
        search: debouncedSearch || undefined,
      });
      setUsers(data.users);
      setTotal(data.total);
    } catch (err: any) {
      console.error(err);
      message.error(err.response?.data?.message || t('userMgmt.loadError'));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, debouncedSearch, t]);

  useEffect(() => {
    loadUsersList();
  }, [loadUsersList]);

  // Handle changing user role (Admin <=> User)
  const handleChangeRole = async (record: UserDetail) => {
    const newRole = record.role === 'admin' ? 'user' : 'admin';
    try {
      setLoading(true);
      const updatedUser = await updateUserRole(record._id, newRole);
      message.success(t('userMgmt.roleUpdated', { username: updatedUser.username, role: updatedUser.role.toUpperCase() }));
      // Update local state
      setUsers((prev) => prev.map((u) => (u._id === record._id ? updatedUser : u)));
    } catch (err: any) {
      console.error(err);
      message.error(err.response?.data?.message || err.message || t('userMgmt.roleUpdateError'));
    } finally {
      setLoading(false);
    }
  };

  // Handle locking/unlocking user status
  const handleToggleStatus = async (record: UserDetail) => {
    const newStatus = !record.isActive;
    try {
      setLoading(true);
      const updatedUser = await toggleUserStatus(record._id, newStatus);
      if (updatedUser.isActive) {
        message.success(t('userMgmt.unlockedSuccess', { username: updatedUser.username }));
      } else {
        message.warning(t('userMgmt.lockedSuccess', { username: updatedUser.username }));
      }
      // Update local state
      setUsers((prev) => prev.map((u) => (u._id === record._id ? updatedUser : u)));
    } catch (err: any) {
      console.error(err);
      message.error(err.response?.data?.message || err.message || t('userMgmt.statusUpdateError'));
    } finally {
      setLoading(false);
    }
  };

  // Handle resetting user password
  const handleResetPassword = async (record: UserDetail) => {
    try {
      setLoading(true);
      const res = await resetPassword(record._id);
      // The temporary password is random and shown only once — keep it on screen until dismissed
      Modal.success({
        title: t('userMgmt.resetSuccessTitle', { username: record.username }),
        content: res.message,
      });
    } catch (err: any) {
      console.error(err);
      message.error(err.response?.data?.message || err.message || t('userMgmt.resetError'));
    } finally {
      setLoading(false);
    }
  };

  // Ant Design Table Columns configuration
  const columns = [
    {
      title: t('userMgmt.columnUsername'),
      dataIndex: 'username',
      key: 'username',
      render: (text: string, record: UserDetail) => (
        <Space>
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '50%',
              backgroundColor: record.role === 'admin' ? '#fff1f0' : '#f0f5ff',
              color: record.role === 'admin' ? '#ff4d4f' : '#1890ff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 'bold',
            }}
          >
            {text.charAt(0).toUpperCase()}
          </div>
          <span style={{ fontWeight: 500 }}>{text}</span>
          {record._id === currentUserId && (
            <Tag color="cyan" style={{ marginLeft: 4 }}>{t('userMgmt.youTag')}</Tag>
          )}
        </Space>
      ),
    },
    {
      title: t('userMgmt.columnEmail'),
      dataIndex: 'email',
      key: 'email',
    },
    {
      title: t('userMgmt.columnRole'),
      dataIndex: 'role',
      key: 'role',
      render: (role: string) => (
        <Tag color={role === 'admin' ? 'red' : 'blue'} style={{ textTransform: 'uppercase', fontWeight: 600 }}>
          {role}
        </Tag>
      ),
    },
    {
      title: t('common.status'),
      dataIndex: 'isActive',
      key: 'isActive',
      render: (isActive: boolean) => (
        <Badge
          status={isActive ? 'success' : 'error'}
          text={
            <span style={{ fontWeight: 500, color: isActive ? '#52c41a' : '#f5222d' }}>
              {isActive ? t('userMgmt.statusActive') : t('userMgmt.statusLocked')}
            </span>
          }
        />
      ),
    },
    {
      title: t('userMgmt.columnEvents'),
      dataIndex: 'scheduleCount',
      key: 'scheduleCount',
      align: 'center' as const,
      render: (count?: number) => (
        <Tag color={count && count > 0 ? 'green' : 'default'} style={{ borderRadius: '4px', fontWeight: 600 }}>
          {count || 0}
        </Tag>
      ),
    },
    {
      title: t('userMgmt.columnLastLogin'),
      dataIndex: 'lastLoginAt',
      key: 'lastLoginAt',
      render: (date?: string) => (date ? dayjs(date).format('HH:mm DD/MM/YYYY') : <span style={{ color: '#bfbfbf', fontStyle: 'italic' }}>-</span>),
    },
    {
      title: t('userMgmt.columnCreatedAt'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (date: string) => dayjs(date).format('HH:mm DD/MM/YYYY'),
    },
    {
      title: t('userMgmt.columnAction'),
      key: 'actions',
      render: (_: any, record: UserDetail) => {
        const isSelf = record._id === currentUserId;
        return (
          <Space size="middle">
            <Popconfirm
              title={record.role === 'admin' ? t('userMgmt.confirmDemote') : t('userMgmt.confirmPromote')}
              onConfirm={() => handleChangeRole(record)}
              disabled={isSelf}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
            >
              <Tooltip title={isSelf ? t('userMgmt.cannotChangeSelfRole') : ''}>
                <Button
                  size="small"
                  type="text"
                  icon={<UserSwitchOutlined />}
                  style={{
                    color: isSelf ? '#bfbfbf' : '#1890ff',
                    fontWeight: 500,
                  }}
                  disabled={isSelf}
                >
                  {record.role === 'admin' ? t('userMgmt.demoteToUser') : t('userMgmt.promoteToAdmin')}
                </Button>
              </Tooltip>
            </Popconfirm>

            <Popconfirm
              title={record.isActive ? t('userMgmt.confirmLock') : t('userMgmt.confirmUnlock')}
              onConfirm={() => handleToggleStatus(record)}
              disabled={isSelf}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              okButtonProps={{ danger: record.isActive }}
            >
              <Tooltip title={isSelf ? t('userMgmt.cannotLockSelf') : ''}>
                <Button
                  size="small"
                  danger={record.isActive}
                  type="text"
                  icon={record.isActive ? <LockOutlined /> : <UnlockOutlined />}
                  style={{
                    color: isSelf ? '#bfbfbf' : record.isActive ? '#f5222d' : '#52c41a',
                    fontWeight: 500,
                  }}
                  disabled={isSelf}
                >
                  {record.isActive ? t('userMgmt.lockAccount') : t('userMgmt.unlockAccount')}
                </Button>
              </Tooltip>
            </Popconfirm>

            <Popconfirm
              title={t('userMgmt.confirmResetRandom', { username: record.username })}
              onConfirm={() => handleResetPassword(record)}
              disabled={isSelf}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              okButtonProps={{ danger: true }}
            >
              <Tooltip title={isSelf ? t('userMgmt.cannotResetSelfPassword') : ''}>
                <Button
                  size="small"
                  type="text"
                  icon={<KeyOutlined />}
                  style={{
                    color: isSelf ? '#bfbfbf' : '#faad14',
                    fontWeight: 500,
                  }}
                  disabled={isSelf}
                >
                  {t('userMgmt.resetPassword')}
                </Button>
              </Tooltip>
            </Popconfirm>
          </Space>
        );
      },
    },
  ];

  return (
    <div>
      <div style={{ marginBottom: '24px' }}>
        <h2 style={{ margin: 0, fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}>
          <UserOutlined style={{ color: '#1890ff' }} />
          {t('userMgmt.title')}
        </h2>
        <p style={{ margin: 0, color: '#8c8c8c' }}>
          {t('userMgmt.subtitle')}
        </p>
      </div>

      <Card
        variant="borderless"
        style={{
          borderRadius: '12px',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.02)',
        }}
      >
        <div style={{ marginBottom: '16px' }}>
          <Input
            placeholder={t('userMgmt.searchPlaceholder')}
            value={search}
            onChange={handleSearchChange}
            prefix={<SearchOutlined style={{ color: '#bfbfbf' }} />}
            style={{ maxWidth: '360px', borderRadius: '6px' }}
            allowClear
          />
        </div>

        <Table
          columns={columns}
          dataSource={users}
          rowKey="_id"
          scroll={{ x: 'max-content' }}
          loading={loading}
          pagination={{
            current: page,
            pageSize: pageSize,
            total: total,
            onChange: (p) => setPage(p),
            showTotal: (totalCount) => t('userMgmt.userCount', { count: totalCount }),
          }}
        />
      </Card>
    </div>
  );
};

export default UserManagement;
