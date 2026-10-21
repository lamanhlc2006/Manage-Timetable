import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Card, message, Select, Space, Typography, Badge } from 'antd';
import { TeamOutlined, UserOutlined } from '@ant-design/icons';
import {
  createSchedule,
  updateSchedule,
  patchScheduleTime,
  deleteSchedule,
  searchSchedules,
  ScheduleEvent,
  CreateScheduleInput,
} from '../services/scheduleService';
import { subscribeToScheduleEvents } from '../services/socketService';
import { getMyGroups, getGroupSchedules, getMyGroupRole, GroupItem } from '../services/groupService';
import { ScheduleCalendar } from '../components/ScheduleCalendar';
import { useTranslation } from 'react-i18next';
import { mergeFilters } from '../utils/filters';

export const Dashboard: React.FC = () => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(true);
  const [schedules, setSchedules] = useState<ScheduleEvent[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [filters, setFilters] = useState<{
    keyword?: string;
    categories?: string[];
    priority?: string[];
    status?: string[];
    tags?: string[];
    startTime?: string;
    endTime?: string;
    creator?: string;
  }>({});

  // Group calendar state
  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string>('personal');
  const [viewMode, setViewMode] = useState<'personal' | 'group'>('personal');

  // Retrieve user and check role on mount
  useEffect(() => {
    const userString = localStorage.getItem('user');
    if (userString) {
      try {
        const user = JSON.parse(userString);
        setIsAdmin(user.role === 'admin');
      } catch (err) {
        console.error('Error parsing user role', err);
      }
    }
    // Load groups
    getMyGroups().then(setGroups).catch(console.error);
  }, []);

  // Loads whatever calendar is on screen: personal (with filters) or the selected group.
  // Used by the initial fetch, after every mutation and on socket events (GRP-05).
  const fetchCurrent = useCallback(async (): Promise<ScheduleEvent[]> => {
    if (viewMode === 'group' && activeGroupId !== 'personal') {
      return getGroupSchedules(activeGroupId, { startTime: filters.startTime, endTime: filters.endTime });
    }
    return searchSchedules(filters);
  }, [viewMode, activeGroupId, filters]);

  const reload = useCallback(async () => {
    setSchedules(await fetchCurrent());
  }, [fetchCurrent]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchCurrent()
      .then((data) => { if (!cancelled) setSchedules(data); })
      .catch((err) => {
        console.error(err);
        if (!cancelled) {
          message.error(viewMode === 'group' ? 'Không thể tải lịch nhóm.' : 'Không thể tải danh sách thời gian biểu.');
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [fetchCurrent, viewMode]);

  // Subscribe to Socket.IO real-time schedule events
  useEffect(() => {
    const refresh = () => { reload().catch(console.error); };
    const unsubscribe = subscribeToScheduleEvents({
      onCreated: refresh,
      onUpdated: refresh,
      onDeleted: refresh,
    });

    return () => {
      unsubscribe();
    };
  }, [reload]);

  const handleCreate = async (inputData: CreateScheduleInput & { force?: boolean }) => {
    try {
      await createSchedule(inputData);
      await reload();
    } catch (err: any) {
      console.error(err);
      throw err; // Propagate error to calendar modal to show user error notifications
    }
  };

  const handleUpdate = async (id: string, inputData: Partial<CreateScheduleInput> & { force?: boolean; recurrenceEditMode?: 'all' | 'current' | 'future'; instanceDate?: string }) => {
    try {
      await updateSchedule(id, inputData);
      await reload();
    } catch (err: any) {
      console.error(err);
      throw err;
    }
  };

  const handleDelete = async (id: string, deleteMode?: 'all' | 'current' | 'future') => {
    try {
      await deleteSchedule(id, deleteMode);
      await reload();
    } catch (err: any) {
      console.error(err);
      throw err;
    }
  };

  const handlePatchTime = async (id: string, startTime: string, endTime: string, recurrenceEditMode?: 'all' | 'current' | 'future', isAllDay?: boolean) => {
    try {
      const saved = await patchScheduleTime(id, { startTime, endTime, isAllDay, recurrenceEditMode });
      await reload();
      return saved;
    } catch (err: any) {
      console.error(err);
      throw err;
    }
  };

  // Callers send only what they changed (e.g. the visible range); merge so switching
  // week/month keeps keyword/category/tag filters (FLT-01). `undefined` clears a key.
  const handleFilterChange = useCallback((changed: Partial<typeof filters>) => {
    setFilters((prev) => mergeFilters(prev, changed));
  }, []);

  const handleGroupChange = (value: string) => {
    if (value === 'personal') {
      setActiveGroupId('personal');
      setViewMode('personal');
    } else {
      setActiveGroupId(value);
      setViewMode('group');
    }
  };

  const currentUserId = useMemo(() => {
    try { return String(JSON.parse(localStorage.getItem('user') || '{}')._id || ''); } catch { return ''; }
  }, []);
  const activeGroup = groups.find((g) => g._id === activeGroupId);
  const activeGroupRole = viewMode === 'group' && activeGroup ? getMyGroupRole(activeGroup, currentUserId) : null;
  const isGroupViewer = viewMode === 'group' && activeGroupRole !== 'owner' && activeGroupRole !== 'editor';
  // Groups this user may put events in (owner/editor)
  const editableGroups = useMemo(
    () => groups.filter((g) => {
      const role = getMyGroupRole(g, currentUserId);
      return role === 'owner' || role === 'editor';
    }),
    [groups, currentUserId]
  );

  return (
    <div>
      <Card variant="borderless" style={{ borderRadius: '12px', boxShadow: '0 4px 20px rgba(0,0,0,0.05)' }}>
        {/* Group Selector */}
        {groups.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <Space size={8} align="center">
              <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                {t('group.viewCalendar', 'Xem lịch')}:
              </Typography.Text>
              <Select
                value={activeGroupId}
                onChange={handleGroupChange}
                style={{ minWidth: 200, borderRadius: 6 }}
                size="small"
              >
                <Select.Option value="personal">
                  <Space><UserOutlined /> {t('group.personalCalendar', 'Lịch cá nhân')}</Space>
                </Select.Option>
                {groups.map((g) => (
                  <Select.Option key={g._id} value={g._id}>
                    <Space><Badge color={g.color} /><TeamOutlined /> {g.name}</Space>
                  </Select.Option>
                ))}
              </Select>
            </Space>
          </div>
        )}

        <ScheduleCalendar
          schedules={schedules}
          loading={loading}
          isAdmin={isAdmin}
          onCreate={handleCreate}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
          onPatchTime={handlePatchTime}
          onFilterChange={handleFilterChange}
          readOnly={isGroupViewer || false}
          groupOptions={editableGroups}
          defaultGroupId={viewMode === 'group' && !isGroupViewer ? activeGroupId : null}
          canEditGroupEvents={viewMode === 'group' && !isGroupViewer}
        />
      </Card>
    </div>
  );
};
export default Dashboard;
