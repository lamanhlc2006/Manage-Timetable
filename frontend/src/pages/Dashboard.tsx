import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { Card, message, Select, Space, Typography, Badge } from 'antd';
import { TeamOutlined, UserOutlined } from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  createSchedule,
  updateSchedule,
  patchScheduleTime,
  deleteSchedule,
  searchSchedules,
  fetchScheduleById,
  ScheduleEvent,
  CreateScheduleInput,
} from '../services/scheduleService';
import { subscribeToScheduleEvents } from '../services/socketService';
import { getMyGroups, getGroupSchedules, getMyGroupRole, GroupItem } from '../services/groupService';
import { ScheduleCalendar } from '../components/ScheduleCalendar';
import { useTranslation } from 'react-i18next';
import { mergeFilters } from '../utils/filters';
import { useAuth } from '../context/AuthContext';
import { useIsMobile } from '../utils/useIsMobile';

/** A socket echo of our own change arrives right after we already reloaded — skip it (CAL-09). */
const OWN_CHANGE_ECHO_MS = 1500;
const SOCKET_DEBOUNCE_MS = 300;

type Filters = {
  keyword?: string;
  categories?: string[];
  priority?: string[];
  status?: string[];
  tags?: string[];
  startTime?: string;
  endTime?: string;
  creator?: string;
};

export const Dashboard: React.FC = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isMobile = useIsMobile();
  const isAdmin = user?.role === 'admin';
  const [loading, setLoading] = useState(true);
  const [schedules, setSchedules] = useState<ScheduleEvent[]>([]);
  const [filters, setFilters] = useState<Filters>({});
  const [focusEvent, setFocusEvent] = useState<ScheduleEvent | null>(null);
  const [openCreateRequest, setOpenCreateRequest] = useState(0);

  // Group calendar state
  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string>('personal');
  const [viewMode, setViewMode] = useState<'personal' | 'group'>('personal');

  // Only the newest request may update the list — an older, slower answer (e.g. the
  // previous week) must not overwrite it (CAL-09)
  const requestSeq = useRef(0);
  const lastOwnReloadAt = useRef(0);

  useEffect(() => {
    getMyGroups().then(setGroups).catch(console.error);
  }, []);

  // The calendar reports its visible range right after mounting; fetching before that
  // only loaded a default window and was thrown away (CAL-09)
  const rangeKnown = !!filters.startTime && !!filters.endTime;

  // Loads whatever calendar is on screen: personal (with filters) or the selected group (GRP-05)
  const fetchCurrent = useCallback(async (): Promise<ScheduleEvent[]> => {
    if (viewMode === 'group' && activeGroupId !== 'personal') {
      return getGroupSchedules(activeGroupId, { startTime: filters.startTime, endTime: filters.endTime });
    }
    return searchSchedules(filters);
  }, [viewMode, activeGroupId, filters]);

  const load = useCallback(async (opts: { showSpinner?: boolean } = {}) => {
    if (!rangeKnown) return;
    const seq = ++requestSeq.current;
    if (opts.showSpinner) setLoading(true);
    try {
      const data = await fetchCurrent();
      if (seq === requestSeq.current) setSchedules(data);
    } catch (err) {
      console.error(err);
      if (seq === requestSeq.current) {
        message.error(viewMode === 'group' ? t('group.loadCalendarError') : t('calendar.loadError'));
      }
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [fetchCurrent, rangeKnown, viewMode, t]);

  useEffect(() => {
    load({ showSpinner: true });
  }, [load]);

  /** Reload after one of our own mutations. */
  const reloadOwn = useCallback(async () => {
    lastOwnReloadAt.current = Date.now();
    await load();
  }, [load]);

  // Realtime: one debounced reload for a burst of events, none for our own echo
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (Date.now() - lastOwnReloadAt.current < OWN_CHANGE_ECHO_MS) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => load(), SOCKET_DEBOUNCE_MS);
    };
    const unsubscribe = subscribeToScheduleEvents({
      onCreated: refresh,
      onUpdated: refresh,
      onDeleted: refresh,
      onChanged: refresh, // bulk changes: import, template, Google sync (RT-05)
    });
    // Events created offline become real once synced (PWA-03)
    window.addEventListener('offline-sync-complete', refresh);
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
      window.removeEventListener('offline-sync-complete', refresh);
    };
  }, [load]);

  // CAL-10 / PWA-10: open specific event (?event=) or create modal (/dashboard?new=1 shortcut)
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const fromState = (location.state as { scheduleId?: string } | null)?.scheduleId;
    const fromQuery = params.get('event');
    const wantsNew = params.get('new') === '1';

    if (wantsNew) {
      navigate(location.pathname, { replace: true, state: null });
      setOpenCreateRequest((n) => n + 1);
      return;
    }

    const id = fromState || fromQuery;
    if (!id) return;
    // Consume it so a reload / back navigation doesn't reopen the event
    navigate(location.pathname, { replace: true, state: null });
    fetchScheduleById(id)
      .then(setFocusEvent)
      .catch(() => message.warning(t('calendar.eventNotFound')));
  }, [location.state, location.search, location.pathname, navigate, t]);

  const handleCreate = async (inputData: CreateScheduleInput & { force?: boolean }) => {
    await createSchedule(inputData);
    await reloadOwn();
  };

  const handleUpdate = async (id: string, inputData: Partial<CreateScheduleInput> & { force?: boolean; recurrenceEditMode?: 'all' | 'current' | 'future'; instanceDate?: string }) => {
    await updateSchedule(id, inputData);
    await reloadOwn();
  };

  const handleDelete = async (id: string, deleteMode?: 'all' | 'current' | 'future') => {
    await deleteSchedule(id, deleteMode);
    await reloadOwn();
  };

  const handlePatchTime = async (
    id: string,
    startTime: string,
    endTime: string,
    recurrenceEditMode?: 'all' | 'current' | 'future',
    isAllDay?: boolean,
    instanceDate?: string
  ) => {
    const saved = await patchScheduleTime(id, {
      startTime,
      endTime,
      isAllDay,
      recurrenceEditMode,
      ...(instanceDate !== undefined ? { instanceDate } : {}),
    });
    await reloadOwn();
    return saved;
  };

  // Callers send only what they changed (e.g. the visible range); merge so switching
  // week/month keeps keyword/category/tag filters (FLT-01). `undefined` clears a key.
  const handleFilterChange = useCallback((changed: Partial<Filters>) => {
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

  const clearFocusEvent = useCallback(() => setFocusEvent(null), []);
  const clearCreateRequest = useCallback(() => setOpenCreateRequest(0), []);

  const currentUserId = String(user?._id || '');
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
      <Card
        variant="borderless"
        style={{ borderRadius: '12px', boxShadow: '0 4px 20px rgba(0,0,0,0.05)' }}
        styles={{ body: { padding: isMobile ? 10 : 24 } }}
      >
        {/* Group Selector */}
        {groups.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <Space size={8} align="center" wrap>
              <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                {t('group.viewCalendar', 'Xem lịch')}:
              </Typography.Text>
              <Select
                value={activeGroupId}
                onChange={handleGroupChange}
                style={{ minWidth: isMobile ? 160 : 200, maxWidth: '100%', borderRadius: 6 }}
                size={isMobile ? 'middle' : 'small'}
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
          focusEvent={focusEvent}
          onFocusEventHandled={clearFocusEvent}
          openCreateRequest={openCreateRequest}
          onCreateRequestHandled={clearCreateRequest}
        />
      </Card>
    </div>
  );
};
export default Dashboard;
