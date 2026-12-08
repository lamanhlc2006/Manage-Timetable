import React, { useState, useEffect, useCallback } from 'react';
import {
  Card, Typography, Button, Table, Space, Tag, Modal, Form, Input, ColorPicker,
  Select, message, Popconfirm, Empty, Tooltip, Badge, List, theme,
} from 'antd';
import {
  TeamOutlined, PlusOutlined, EditOutlined, DeleteOutlined,
  UserAddOutlined, CrownOutlined, EyeOutlined, FormOutlined,
  MailOutlined, CheckOutlined, CloseOutlined,
} from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import {
  getMyGroups, createGroup, updateGroup, deleteGroup,
  addGroupMember, changeGroupMemberRole, removeGroupMember,
  getMyInvitations, respondToInvitation, cancelInvitation,
  GroupItem, GroupMember, GroupInvitation,
} from '../services/groupService';
import { useAuth } from '../context/AuthContext';
import { useIsMobile } from '../utils/useIsMobile';

const { Title, Text } = Typography;

/** Total distinct participants in a group (owner + non-owner members, avoiding double-counting). */
export const getGroupMemberCount = (group: Pick<GroupItem, 'owner' | 'members'>): number => {
  const ids = new Set<string>();
  const ownerId = typeof group.owner === 'string' ? group.owner : group.owner?._id;
  if (ownerId) ids.add(ownerId);
  for (const member of group.members || []) {
    const memberId = typeof member.user === 'string' ? member.user : member.user?._id;
    if (memberId) ids.add(memberId);
  }
  return ids.size;
};

export const GroupManagement: React.FC = () => {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const { token } = theme.useToken();
  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<GroupItem | null>(null);
  const [form] = Form.useForm();
  const [formLoading, setFormLoading] = useState(false);

  // Member management
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState<GroupItem | null>(null);
  const [newMemberUsername, setNewMemberUsername] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<string>('viewer');
  const [addingMember, setAddingMember] = useState(false);

  const { user: authUser } = useAuth();
  const currentUserId = authUser?._id || (() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('user') || '{}');
      return parsed._id || parsed.id || '';
    } catch {
      return '';
    }
  })();

  const [invitations, setInvitations] = useState<GroupInvitation[]>([]);

  const loadGroups = useCallback(async () => {
    setLoading(true);
    try {
      const [data, invites] = await Promise.all([getMyGroups(), getMyInvitations().catch(() => [])]);
      setGroups(data);
      setInvitations(invites);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  // GRP-04: joining a group needs the invitee's consent
  const handleRespond = async (groupId: string, accept: boolean) => {
    try {
      await respondToInvitation(groupId, accept);
      message.success(accept ? t('group.inviteAccepted') : t('group.inviteDeclined'));
      loadGroups();
    } catch (err: any) {
      message.error(err.response?.data?.message || t('common.error'));
    }
  };

  const handleCancelInvite = async (groupId: string, userId: string) => {
    try {
      const updated = await cancelInvitation(groupId, userId);
      setSelectedGroup(updated);
      setGroups((prev) => prev.map((g) => (g._id === updated._id ? updated : g)));
    } catch (err: any) {
      message.error(err.response?.data?.message || t('common.error'));
    }
  };

  useEffect(() => { loadGroups(); }, [loadGroups]);

  const handleCreateOrUpdate = async (values: any) => {
    setFormLoading(true);
    try {
      const color = typeof values.color === 'string' ? values.color : values.color?.toHexString?.() || '#1890ff';
      if (editingGroup) {
        await updateGroup(editingGroup._id, { ...values, color });
        message.success(t('group.updated', 'Đã cập nhật nhóm'));
      } else {
        await createGroup({ ...values, color });
        message.success(t('group.created', 'Đã tạo nhóm'));
      }
      setModalOpen(false);
      setEditingGroup(null);
      form.resetFields();
      loadGroups();
    } catch (err: any) {
      message.error(err.response?.data?.message || t('common.error'));
    } finally {
      setFormLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteGroup(id);
      message.success(t('group.deleted', 'Đã xoá nhóm'));
      loadGroups();
    } catch (err: any) {
      message.error(err.response?.data?.message || t('common.error'));
    }
  };

  const handleAddMember = async () => {
    if (!selectedGroup || !newMemberUsername.trim()) return;
    setAddingMember(true);
    try {
      const updated = await addGroupMember(selectedGroup._id, newMemberUsername.trim(), newMemberRole);
      setSelectedGroup(updated);
      setGroups((prev) => prev.map((g) => (g._id === updated._id ? updated : g)));
      setNewMemberUsername('');
      message.success(t('group.inviteSent'));
    } catch (err: any) {
      message.error(err.response?.data?.message || t('common.error'));
    } finally {
      setAddingMember(false);
    }
  };

  const handleChangeRole = async (groupId: string, userId: string, role: string) => {
    try {
      const updated = await changeGroupMemberRole(groupId, userId, role);
      setSelectedGroup(updated);
      setGroups((prev) => prev.map((g) => (g._id === updated._id ? updated : g)));
      message.success(t('group.roleChanged', 'Đã đổi quyền'));
    } catch (err: any) {
      message.error(err.response?.data?.message || t('common.error'));
    }
  };

  const handleRemoveMember = async (groupId: string, userId: string) => {
    try {
      const updated = await removeGroupMember(groupId, userId);
      setSelectedGroup(updated);
      setGroups((prev) => prev.map((g) => (g._id === updated._id ? updated : g)));
      message.success(t('group.memberRemoved', 'Đã xoá thành viên'));
    } catch (err: any) {
      message.error(err.response?.data?.message || t('common.error'));
    }
  };

  const isOwner = (group: GroupItem) => {
    const ownerId = typeof group.owner === 'string' ? group.owner : group.owner._id;
    return ownerId === currentUserId;
  };

  const columns = [
    {
      title: t('group.name', 'Tên nhóm'),
      key: 'name',
      render: (_: any, g: GroupItem) => (
        <Space>
          <Badge color={g.color} />
          <Text strong>{g.name}</Text>
          {isOwner(g) && <Tag icon={<CrownOutlined />} color="gold" style={{ fontSize: 11 }}>{t('group.owner')}</Tag>}
        </Space>
      ),
    },
    {
      title: t('group.members', 'Thành viên'),
      key: 'members',
      render: (_: any, g: GroupItem) => {
        const total = getGroupMemberCount(g);
        const memberCount = Math.max(0, total - (g.owner ? 1 : 0));
        return (
          <Tooltip title={t('group.memberCountTooltip', { total, members: memberCount })}>
            <Space>
              <TeamOutlined />
              <Text>{total}</Text>
            </Space>
          </Tooltip>
        );
      },
    },
    {
      title: t('group.description', 'Mô tả'),
      dataIndex: 'description',
      key: 'description',
      render: (v: string) => v || <Text type="secondary">—</Text>,
      responsive: ['md'] as any,
    },
    {
      title: '',
      key: 'actions',
      width: 160,
      render: (_: any, g: GroupItem) => (
        <Space size="small">
          <Tooltip title={t('group.manageMembers', 'Quản lý thành viên')}>
            <Button
              size={isMobile ? 'middle' : 'small'}
              aria-label={t('group.manageMembers')}
              icon={<TeamOutlined />}
              onClick={() => { setSelectedGroup(g); setMemberModalOpen(true); }}
            />
          </Tooltip>
          {isOwner(g) && (
            <>
              <Tooltip title={t('common.edit', 'Sửa')}>
                <Button
                  size={isMobile ? 'middle' : 'small'}
                  aria-label={t('common.edit')}
                  icon={<EditOutlined />}
                  onClick={() => {
                    setEditingGroup(g);
                    form.setFieldsValue({ name: g.name, description: g.description, color: g.color });
                    setModalOpen(true);
                  }}
                />
              </Tooltip>
              <Popconfirm title={t('group.deleteConfirm', 'Xoá nhóm này?')} onConfirm={() => handleDelete(g._id)}>
                <Button size={isMobile ? 'middle' : 'small'} danger aria-label={t('common.delete')} icon={<DeleteOutlined />} />
              </Popconfirm>
            </>
          )}
        </Space>
      ),
    },
  ];

  const memberColumns = [
    {
      title: t('group.username', 'Tên người dùng'),
      key: 'username',
      render: (_: any, m: GroupMember) => {
        const u = typeof m.user === 'string' ? { username: m.user, email: '' } : m.user;
        return <Text>{u.username}</Text>;
      },
    },
    {
      title: t('group.role', 'Quyền'),
      key: 'role',
      render: (_: any, m: GroupMember) => {
        const userId = typeof m.user === 'string' ? m.user : m.user._id;
        const canEdit = selectedGroup && isOwner(selectedGroup);
        if (canEdit) {
          return (
            <Select
              size="small"
              value={m.role}
              style={{ width: 100 }}
              onChange={(role) => handleChangeRole(selectedGroup!._id, userId, role)}
              options={[
                { value: 'viewer', label: <><EyeOutlined /> {t('group.roleViewer')}</> },
                { value: 'editor', label: <><FormOutlined /> {t('group.roleEditor')}</> },
              ]}
            />
          );
        }
        return <Tag color={m.role === 'editor' ? 'blue' : 'default'}>{m.role === 'editor' ? t('group.roleEditor') : t('group.roleViewer')}</Tag>;
      },
    },
    {
      title: '',
      key: 'actions',
      width: 60,
      render: (_: any, m: GroupMember) => {
        const userId = typeof m.user === 'string' ? m.user : m.user._id;
        const canRemove = selectedGroup && (isOwner(selectedGroup) || userId === currentUserId);
        return canRemove ? (
          <Popconfirm title={t('group.removeMemberConfirm', 'Xoá thành viên?')} onConfirm={() => handleRemoveMember(selectedGroup!._id, userId)}>
            <Button size={isMobile ? 'middle' : 'small'} danger aria-label={t('common.delete')} icon={<DeleteOutlined />} />
          </Popconfirm>
        ) : null;
      },
    },
  ];

  return (
    <div style={{ padding: isMobile ? '4px' : '24px', maxWidth: 900, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
        <Title level={3} style={{ margin: 0 }}>
          <TeamOutlined /> {t('group.title', 'Nhóm cộng tác')}
        </Title>
        <Button
          type="primary"
          size={isMobile ? 'large' : 'middle'}
          icon={<PlusOutlined />}
          style={{ borderRadius: 6 }}
          onClick={() => {
            setEditingGroup(null);
            form.resetFields();
            setModalOpen(true);
          }}
        >
          {t('group.create', 'Tạo nhóm')}
        </Button>
      </div>

      {invitations.length > 0 && (
        <Card title={<><MailOutlined /> {t('group.pendingInvites')}</>} style={{ borderRadius: 12, marginBottom: 16 }} styles={{ body: { padding: isMobile ? 12 : 24 } }}>
          <List
            itemLayout={isMobile ? 'vertical' : 'horizontal'}
            dataSource={invitations}
            renderItem={(inv) => (
              <List.Item
                actions={[
                  <Button key="accept" type="primary" size={isMobile ? 'middle' : 'small'} icon={<CheckOutlined />} onClick={() => handleRespond(inv.groupId, true)}>
                    {t('group.accept')}
                  </Button>,
                  <Button key="decline" size={isMobile ? 'middle' : 'small'} icon={<CloseOutlined />} onClick={() => handleRespond(inv.groupId, false)}>
                    {t('group.decline')}
                  </Button>,
                ]}
              >
                <List.Item.Meta
                  avatar={<Badge color={inv.color} />}
                  title={inv.name}
                  description={t('group.invitedBy', { owner: inv.owner?.username || '?', role: inv.role === 'editor' ? t('group.roleEditor') : t('group.roleViewer') })}
                />
              </List.Item>
            )}
          />
        </Card>
      )}

      <Card style={{ borderRadius: 12 }} styles={{ body: { padding: isMobile ? 8 : 24 } }}>
        <Table
          scroll={{ x: 'max-content' }}
          dataSource={groups}
          columns={columns}
          rowKey="_id"
          loading={loading}
          pagination={false}
          locale={{ emptyText: <Empty description={t('group.empty', 'Chưa có nhóm nào')} /> }}
        />
      </Card>

      {/* Create / Edit Group Modal */}
      <Modal
        title={editingGroup ? t('group.edit', 'Sửa nhóm') : t('group.create', 'Tạo nhóm')}
        open={modalOpen}
        onCancel={() => { setModalOpen(false); setEditingGroup(null); }}
        footer={null}
      >
        <Form form={form} layout="vertical" onFinish={handleCreateOrUpdate}>
          <Form.Item name="name" label={t('group.name', 'Tên nhóm')} rules={[{ required: true, message: t('group.nameRequired', 'Vui lòng nhập tên nhóm') }]}>
            <Input placeholder={t('group.namePlaceholder', 'VD: Nhóm học tập')} />
          </Form.Item>
          <Form.Item name="description" label={t('group.description', 'Mô tả')}>
            <Input.TextArea rows={2} placeholder={t('group.descPlaceholder', 'Mô tả ngắn về nhóm (tuỳ chọn)')} />
          </Form.Item>
          <Form.Item name="color" label={t('settings.color', 'Màu')}>
            <ColorPicker showText />
          </Form.Item>
          <div style={{ textAlign: 'right' }}>
            <Space>
              <Button onClick={() => { setModalOpen(false); setEditingGroup(null); }}>{t('common.cancel', 'Huỷ')}</Button>
              <Button type="primary" htmlType="submit" loading={formLoading}>{t('common.save', 'Lưu')}</Button>
            </Space>
          </div>
        </Form>
      </Modal>

      {/* Member Management Modal */}
      <Modal
        title={<><TeamOutlined /> {selectedGroup?.name} — {t('group.members', 'Thành viên')}</>}
        open={memberModalOpen}
        onCancel={() => { setMemberModalOpen(false); setSelectedGroup(null); }}
        footer={null}
        width={520}
      >
        {selectedGroup && (
          <>
            {/* Owner */}
            <div style={{ marginBottom: 12, padding: '8px 12px', background: token.colorWarningBg, borderRadius: 8 }}>
              <CrownOutlined style={{ color: '#faad14', marginRight: 8 }} />
              <Text strong>{typeof selectedGroup.owner === 'string' ? selectedGroup.owner : selectedGroup.owner.username}</Text>
              <Tag color="gold" style={{ marginLeft: 8 }}>{t('group.owner')}</Tag>
            </div>

            {/* Members table */}
            <Table
              scroll={{ x: 'max-content' }}
              dataSource={selectedGroup.members}
              columns={memberColumns}
              rowKey={(m) => typeof m.user === 'string' ? m.user : m.user._id}
              size="small"
              pagination={false}
              locale={{ emptyText: t('group.noMembers', 'Chưa có thành viên') }}
            />

            {/* Pending invitations (owner only) */}
            {isOwner(selectedGroup) && (selectedGroup.invitations || []).length > 0 && (
              <div style={{ marginTop: 12 }}>
                <Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>{t('group.waitingForAnswer')}</Text>
                <Space wrap>
                  {(selectedGroup.invitations || []).map((inv) => {
                    const u = typeof inv.user === 'string' ? { _id: inv.user, username: inv.user } : inv.user;
                    return (
                      <Tag key={u._id} closable onClose={(e) => { e.preventDefault(); handleCancelInvite(selectedGroup._id, u._id); }}>
                        {u.username} · {inv.role === 'editor' ? t('group.roleEditor') : t('group.roleViewer')}
                      </Tag>
                    );
                  })}
                </Space>
              </div>
            )}

            {/* Invite form (owner only) */}
            {isOwner(selectedGroup) && (
              <div style={{ marginTop: 16, padding: 12, background: token.colorFillAlter, borderRadius: 8 }}>
                <Text strong style={{ display: 'block', marginBottom: 8 }}>
                  <UserAddOutlined /> {t('group.inviteMember')}
                </Text>
                {isMobile ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <Input
                      placeholder={t('group.usernamePlaceholder', 'Nhập username')}
                      value={newMemberUsername}
                      onChange={(e) => setNewMemberUsername(e.target.value)}
                      onPressEnter={handleAddMember}
                      size="large"
                    />
                    <div style={{ display: 'flex', gap: 8 }}>
                      <Select
                        value={newMemberRole}
                        onChange={setNewMemberRole}
                        size="large"
                        style={{ flex: 1, minWidth: 110 }}
                        options={[
                          { value: 'viewer', label: t('group.roleViewer') },
                          { value: 'editor', label: t('group.roleEditor') },
                        ]}
                      />
                      <Button type="primary" size="large" icon={<UserAddOutlined />} loading={addingMember} onClick={handleAddMember}>
                        {t('group.invite')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Space.Compact style={{ width: '100%' }}>
                    <Input
                      placeholder={t('group.usernamePlaceholder', 'Nhập username')}
                      value={newMemberUsername}
                      onChange={(e) => setNewMemberUsername(e.target.value)}
                      onPressEnter={handleAddMember}
                      style={{ flex: 1 }}
                    />
                    <Select value={newMemberRole} onChange={setNewMemberRole} style={{ width: 110 }}
                      options={[
                        { value: 'viewer', label: t('group.roleViewer') },
                        { value: 'editor', label: t('group.roleEditor') },
                      ]}
                    />
                    <Button type="primary" icon={<UserAddOutlined />} loading={addingMember} onClick={handleAddMember}>
                      {t('group.invite')}
                    </Button>
                  </Space.Compact>
                )}
              </div>
            )}
          </>
        )}
      </Modal>
    </div>
  );
};

export default GroupManagement;
