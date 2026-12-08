import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Modal, Button, message, notification, Space, Tag, Tooltip, Spin, theme, Dropdown } from 'antd';
import { findConflictIds, withAlpha, normalizeHex } from '../utils/calendarEvents';
import { useIsMobile } from '../utils/useIsMobile';
import dayjs from 'dayjs';
import { useHotkeys } from 'react-hotkeys-hook';
import { ScheduleEvent, CreateScheduleInput, patchScheduleTime } from '../services/scheduleService';
import {
  fetchCategories,
  CategoryItem,
} from '../services/categoryService';
import { fetchTags, TagItem } from '../services/tagService';
import { fetchUsers } from '../services/userService';
import { DEFAULT_CATEGORY } from '../constants';
import {
  PlusOutlined,
  DownloadOutlined,
  BarChartOutlined,
  ShareAltOutlined,
  AppstoreOutlined,
  UploadOutlined,
  TagsOutlined,
  MoreOutlined,
} from '@ant-design/icons';
import { usePomodoro } from '../context/PomodoroContext';
import { TimelineView } from './TimelineView';
import { TagFilterBar } from './TagFilterBar';
import { IcsImportModal } from './IcsImportModal';
const ShareCalendarModal = React.lazy(() => import('./ShareCalendarModal'));
const TemplateModal = React.lazy(() => import('./TemplateModal'));
import { ExportModal } from './ExportModal';
import { useTranslation } from 'react-i18next';
import { useAppLocale } from '../utils/useAppLocale';

import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin from '@fullcalendar/interaction';
import listPlugin from '@fullcalendar/list';

// Extracted sub-components
import { CalendarFilterPopover } from './CalendarFilterPopover';
import { CategoryManagementModal } from './CategoryManagementModal';
import { EventDetailModal } from './EventDetailModal';
import { EventFormModal, CreateInitialRange } from './EventFormModal';
import { canModifyEvent } from '../utils/permissions';
import { QuickAddModal } from './QuickAddModal';
import { RecurrenceChoiceModal } from './RecurrenceChoiceModal';
import { ShortcutsHelpModal } from './ShortcutsHelpModal';
import { toStoredRange, StoredRange } from '../utils/calendarRange';

interface ScheduleCalendarProps {
  schedules: ScheduleEvent[];
  loading?: boolean;
  isAdmin: boolean;
  onCreate: (data: CreateScheduleInput & { force?: boolean }) => Promise<void>;
  onUpdate: (id: string, data: Partial<CreateScheduleInput> & { force?: boolean; recurrenceEditMode?: 'all' | 'current' | 'future'; instanceDate?: string }) => Promise<void>;
  onDelete: (id: string, deleteMode?: 'all' | 'current' | 'future') => Promise<void>;
  onPatchTime?: (id: string, startTime: string, endTime: string, recurrenceEditMode?: 'all' | 'current' | 'future', isAllDay?: boolean, instanceDate?: string) => Promise<ScheduleEvent | void>;
  onFilterChange: (filters: {
    keyword?: string;
    categories?: string[];
    priority?: string[];
    status?: string[];
    tags?: string[];
    startTime?: string;
    endTime?: string;
    creator?: string;
  }) => void;
  readOnly?: boolean;
  /** Groups the user can add events to (owner/editor) */
  groupOptions?: { _id: string; name: string; color: string }[];
  /** Group preselected for new events (the group calendar being viewed) */
  defaultGroupId?: string | null;
  /** Owner/editor viewing a group calendar may edit every event in it (GRP-02) */
  canEditGroupEvents?: boolean;
  /** Event to open in the detail view, e.g. from a notification (CAL-10) */
  focusEvent?: ScheduleEvent | null;
  onFocusEventHandled?: () => void;
  /** Incrementing trigger to open the create-event modal (e.g. PWA ?new=1 shortcut) */
  openCreateRequest?: number;
  onCreateRequestHandled?: () => void;
}

export const ScheduleCalendar: React.FC<ScheduleCalendarProps> = ({
  schedules,
  loading = false,
  isAdmin,
  onCreate,
  onUpdate,
  onDelete,
  onPatchTime,
  onFilterChange,
  readOnly = false,
  groupOptions = [],
  defaultGroupId = null,
  canEditGroupEvents = false,
  focusEvent = null,
  onFocusEventHandled,
  openCreateRequest = 0,
  onCreateRequestHandled,
}) => {
  const { t } = useTranslation();
  const { fullCalendarLocale, fullCalendarLocales } = useAppLocale();
  const { token } = theme.useToken();
  const isMobile = useIsMobile();
  const { openPomodoro } = usePomodoro();
  const calendarRef = useRef<FullCalendar>(null);
  const searchInputRef = useRef<any>(null);

  // Modal visibility states
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [modalMode, setModalMode] = useState<'view' | 'create' | 'edit'>('view');
  const [selectedEvent, setSelectedEvent] = useState<ScheduleEvent | null>(null);
  // Time range pre-filled into the create form (from a clicked day / dragged slot)
  const [createInitialRange, setCreateInitialRange] = useState<CreateInitialRange | null>(null);
  const [isQuickAddModalVisible, setIsQuickAddModalVisible] = useState(false);
  const [isHelpModalVisible, setIsHelpModalVisible] = useState(false);
  const [isCategoryModalVisible, setIsCategoryModalVisible] = useState(false);
  const [isImportModalVisible, setIsImportModalVisible] = useState(false);
  const [isExportModalVisible, setIsExportModalVisible] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [activeTagFilters, setActiveTagFilters] = useState<string[]>([]);

  // Recurrence action dialog states
  const [isRecurrenceChoiceVisible, setIsRecurrenceChoiceVisible] = useState(false);
  const [recurrenceActionType, setRecurrenceActionType] = useState<'edit' | 'delete' | 'move'>('edit');
  // Drag/resize of a recurring occurrence waiting for the user to pick a scope (REC-09)
  const pendingMoveRef = useRef<any>(null);
  const [recurrenceEditMode, setRecurrenceEditMode] = useState<'all' | 'current' | 'future'>('all');

  // Data states
  const [categoriesList, setCategoriesList] = useState<CategoryItem[]>([]);
  const [tagsList, setTagsList] = useState<TagItem[]>([]);
  const [usersList, setUsersList] = useState<{ _id: string; username: string }[]>([]);
  const [currentRange, setCurrentRange] = useState<{ start: string; end: string } | null>(null);
  const currentRangeRef = useRef<{ start: string; end: string } | null>(null);
  currentRangeRef.current = currentRange;

  // Load users for admin filter
  useEffect(() => {
    if (isAdmin) {
      const loadUsers = async () => {
        try {
          const response = await fetchUsers({ page: 1, limit: 100 });
          setUsersList(response.users);
        } catch (err) {
          console.error('Error fetching users for filter:', err);
        }
      };
      loadUsers();
    }
  }, [isAdmin]);

  // Load categories
  const loadCategories = useCallback(async () => {
    try {
      const cats = await fetchCategories();
      setCategoriesList(cats);
    } catch (err) {
      console.error('Error fetching categories:', err);
    }
  }, []);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  // Load tags
  const loadTags = useCallback(async () => {
    try {
      const tagsData = await fetchTags();
      setTagsList(tagsData);
    } catch (err) {
      console.error('Error fetching tags:', err);
    }
  }, []);

  useEffect(() => {
    loadTags();
  }, [loadTags]);

  // ============ Keyboard Shortcuts ============
  useHotkeys('n', (e) => {
    e.preventDefault();
    if (!isModalVisible && !isQuickAddModalVisible && !isCategoryModalVisible && !isHelpModalVisible) {
      handleOpenQuickAddModal();
    }
  }, { enableOnFormTags: false });

  useHotkeys('t', () => { calendarRef.current?.getApi().today(); }, { enableOnFormTags: false });
  useHotkeys('d', () => { calendarRef.current?.getApi().changeView('timeGridDay'); }, { enableOnFormTags: false });
  useHotkeys('w', () => { calendarRef.current?.getApi().changeView('timeGridWeek'); }, { enableOnFormTags: false });
  useHotkeys('m', () => { calendarRef.current?.getApi().changeView('dayGridMonth'); }, { enableOnFormTags: false });

  useHotkeys('/', (e) => {
    e.preventDefault();
    searchInputRef.current?.focus();
  }, { enableOnFormTags: false });

  useHotkeys('escape', () => {
    setIsModalVisible(false);
    setIsQuickAddModalVisible(false);
    setIsCategoryModalVisible(false);
    setIsHelpModalVisible(false);
  }, { enableOnFormTags: true });

  useHotkeys('shift+?, ?', (e) => {
    e.preventDefault();
    setIsHelpModalVisible(true);
  }, { enableOnFormTags: false });

  // --- New shortcuts (Task 2.4) ---
  // Once every event dialog is closed (after save, delete or cancel) forget the selection,
  // so Enter can't reopen a stale or already-deleted event (CAL-07)
  useEffect(() => {
    if (!isModalVisible && !isRecurrenceChoiceVisible) setSelectedEvent(null);
  }, [isModalVisible, isRecurrenceChoiceVisible]);

  // Shortcuts act only on an event the user may change (CAL-07)
  const canChangeSelected = () =>
    !readOnly && !!selectedEvent && canModifyEvent(selectedEvent.createdBy, isAdmin || canEditGroupEvents);

  useHotkeys('e', (e) => {
    e.preventDefault();
    if (selectedEvent && isModalVisible && modalMode === 'view' && canChangeSelected()) {
      handleEditInitiate();
    }
  }, { enableOnFormTags: false });

  useHotkeys('delete, backspace', (e) => {
    e.preventDefault();
    if (!selectedEvent || !isModalVisible || modalMode !== 'view' || !canChangeSelected()) return;
    // The delete button asks first (Popconfirm); the shortcut must too
    const isRecurringEvent =
      selectedEvent._id.includes('_') || (selectedEvent.recurrence && selectedEvent.recurrence.type !== 'none');
    if (isRecurringEvent) {
      handleDeleteInitiate(); // opens the "which occurrences?" dialog
      return;
    }
    Modal.confirm({
      title: t('calendar.confirmDeleteTitle', 'Xoá sự kiện này?'),
      content: selectedEvent.title,
      okText: t('common.delete'),
      okButtonProps: { danger: true },
      cancelText: t('common.cancel'),
      onOk: () => handleDeleteAction('all'),
    });
  }, { enableOnFormTags: false });

  useHotkeys('enter', (e) => {
    // Only trigger when no modal is open (to avoid interfering with form submit)
    if (!isModalVisible && !isQuickAddModalVisible && selectedEvent) {
      e.preventDefault();
      setModalMode('view');
      setIsModalVisible(true);
    }
  }, { enableOnFormTags: false });

  useHotkeys('left', (e) => {
    if (!isModalVisible && !isQuickAddModalVisible) {
      e.preventDefault();
      calendarRef.current?.getApi().prev();
    }
  }, { enableOnFormTags: false });

  useHotkeys('right', (e) => {
    if (!isModalVisible && !isQuickAddModalVisible) {
      e.preventDefault();
      calendarRef.current?.getApi().next();
    }
  }, { enableOnFormTags: false });

  useHotkeys('ctrl+f, meta+f', (e) => {
    e.preventDefault();
    searchInputRef.current?.focus();
  }, { enableOnFormTags: true });

  useHotkeys('l', () => {
    if (!isModalVisible && !isQuickAddModalVisible) {
      calendarRef.current?.getApi().changeView('listWeek');
    }
  }, { enableOnFormTags: false });

  // ============ Map Schedules to FullCalendar Events ============
  // Memoized so FullCalendar only re-renders when the data or theme actually change (CAL-08)
  const conflictIds = useMemo(() => findConflictIds(schedules), [schedules]);

  const events = useMemo(() => schedules.map((schedule) => ({
    id: schedule._id,
    title: schedule.status === 'completed' ? `✅ ${schedule.title}` : schedule.title,
    start: schedule.startTime,
    end: schedule.endTime,
    backgroundColor: withAlpha(schedule.color, schedule.isException ? 0.27 : 0.13),
    borderColor: conflictIds.has(schedule._id) ? token.colorError : normalizeHex(schedule.color),
    // Theme text colour so events stay readable in dark mode (UI-01)
    textColor: token.colorText,
    classNames: conflictIds.has(schedule._id) ? ['fc-event-conflict'] : [],
    allDay: schedule.isAllDay || false,
    extendedProps: {
      description: schedule.description,
      category: schedule.category,
      tags: schedule.tags || [],
      priority: schedule.priority,
      status: schedule.status,
      createdBy: schedule.createdBy,
      color: schedule.color,
      recurrence: schedule.recurrence,
      isException: schedule.isException,
      parentEvent: schedule.parentEvent,
      reminderMinutes: schedule.reminderMinutes,
      group: schedule.group,
      hasConflict: conflictIds.has(schedule._id),
    },
  })), [schedules, conflictIds, token.colorError, token.colorText]);

  // ============ Event Handlers ============
  const handleOpenQuickAddModal = () => {
    setIsQuickAddModalVisible(true);
  };

  const handleQuickAddSubmit = async (values: { title: string; rangeTime: [dayjs.Dayjs, dayjs.Dayjs] }) => {
    const [start, end] = values.rangeTime;
    const inputData: CreateScheduleInput & { force?: boolean } = {
      title: values.title.trim(),
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      color: '#1890ff',
      category: categoriesList[0]?.name || DEFAULT_CATEGORY,
      tags: [],
      priority: 'medium',
    };

    const executeSave = async (force = false) => {
      await onCreate({ ...inputData, force });
      message.success(force ? t('calendar.createSuccessForce') : t('calendar.createSuccess'));
      setIsQuickAddModalVisible(false);
    };

    try {
      await executeSave(false);
    } catch (err: any) {
      if (err.response?.status === 409 && err.response.data?.conflicts) {
        Modal.warning({
          title: t('calendar.conflictWarningTitle'),
          content: (
            <div>
              <p>{t('calendar.conflictBlockedMsg', 'Không thể tạo sự kiện vì bị trùng lịch với:')}</p>
              <ul style={{ paddingLeft: '16px', listStyleType: 'disc', maxHeight: '180px', overflowY: 'auto' }}>
                {err.response.data.conflicts.map((conflict: any) => (
                  <li key={conflict._id} style={{ marginBottom: '8px' }}>
                    <strong style={{ color: conflict.color }}>{conflict.title}</strong>
                    <div style={{ fontSize: '11px', color: 'var(--app-text-secondary)' }}>
                      {dayjs(conflict.startTime).format('HH:mm DD/MM/YYYY')} - {dayjs(conflict.endTime).format('HH:mm DD/MM/YYYY')}
                    </div>
                  </li>
                ))}
              </ul>
              <p style={{ marginTop: '12px', color: 'var(--app-text-secondary)' }}>
                {t('calendar.conflictBlockedHint', 'Vui lòng chọn khung giờ khác để tránh trùng lịch.')}
              </p>
            </div>
          ),
          okText: t('common.understood', 'Đã hiểu'),
        });
      } else {
        message.error(err.response?.data?.message || t('common.error'));
      }
    }
  };

  const handleOpenViewModal = (event: ScheduleEvent) => {
    setSelectedEvent(event);
    setModalMode('view');
    setIsModalVisible(true);
  };

  // CAL-10: jump to the event's date and open its details
  useEffect(() => {
    if (!focusEvent) return;
    calendarRef.current?.getApi().gotoDate(focusEvent.startTime);
    setSelectedEvent(focusEvent);
    setModalMode('view');
    setIsModalVisible(true);
    onFocusEventHandled?.();
  }, [focusEvent, onFocusEventHandled]);

  const handleOpenCreateModal = (date?: dayjs.Dayjs) => {
    const day = date || dayjs();
    setCreateInitialRange({
      start: day.hour(9).minute(0).second(0).millisecond(0),
      end: day.hour(10).minute(0).second(0).millisecond(0),
      isAllDay: false,
    });
    setModalMode('create');
    setSelectedEvent(null);
    setIsModalVisible(true);
  };

  useEffect(() => {
    if (!openCreateRequest || readOnly) return;
    handleOpenCreateModal();
    onCreateRequestHandled?.();
  }, [openCreateRequest, readOnly, onCreateRequestHandled]);

  const handleSwitchToEdit = (mode: 'all' | 'current' | 'future') => {
    if (!selectedEvent) return;
    // EventFormModal fills its own fields from `event` in edit mode
    setModalMode('edit');
    setRecurrenceEditMode(mode);
  };

  // Form submit for Create/Edit
  const handleFormSubmit = async (values: any, mode: 'create' | 'edit', options?: { force?: boolean }) => {
    const [startDayjs, endDayjs] = values.range;
    if (startDayjs.isAfter(endDayjs) || startDayjs.isSame(endDayjs)) {
      message.error(t('calendar.startTimeBeforeEndTime'));
      return;
    }

    const recurrenceType = values.recurrenceType;
    const recurrenceEndType = values.recurrenceEndType || 'never';
    const recurrence =
      recurrenceType && recurrenceType !== 'none'
        ? {
            type: recurrenceType,
            interval: values.recurrenceInterval || 1,
            daysOfWeek: (recurrenceType === 'weekly' || recurrenceType === 'custom') ? values.recurrenceDaysOfWeek : undefined,
            endDate: recurrenceEndType === 'endDate' && values.recurrenceEndDate ? values.recurrenceEndDate.toISOString() : undefined,
            count: recurrenceEndType === 'count' && values.recurrenceCount ? values.recurrenceCount : undefined,
          }
        : undefined;

    const inputData: CreateScheduleInput & { recurrence?: any; recurrenceEditMode?: string; instanceDate?: string } = {
      title: values.title.trim(),
      description: values.description ? values.description.trim() : '',
      startTime: startDayjs.toISOString(),
      endTime: endDayjs.toISOString(),
      color: values.color,
      category: values.category,
      tags: values.tags,
      priority: values.priority,
      recurrence,
      isAllDay: values.isAllDay || false,
      reminderMinutes: values.reminderMinutes !== undefined ? values.reminderMinutes : null,
      // Only send when the picker exists, so editing never detaches an event by accident
      ...(groupOptions.length > 0 ? { group: values.group || null } : {}),
    };

    const executeSave = async (force = false) => {
      if (mode === 'create') {
        await onCreate({ ...inputData, force });
        message.success(force ? t('calendar.createSuccessForce') : t('calendar.createSuccess'));
      } else if (selectedEvent) {
        const payload = {
          ...inputData, force,
          recurrenceEditMode,
          instanceDate: (recurrenceEditMode === 'current' || recurrenceEditMode === 'future') ? selectedEvent.startTime : undefined,
        };
        await onUpdate(selectedEvent._id, payload);
        message.success(force ? t('calendar.updateSuccessForce') : t('calendar.updateSuccess'));
      }
      setIsModalVisible(false);
    };

    // A 409 is not handled here: it propagates to EventFormModal, which lists the
    // conflicts, offers the suggested free slot and a "save anyway" (CAL-06, CAL-22)
    await executeSave(!!options?.force);
  };

  // Recurrence action handlers
  const handleEditInitiate = () => {
    if (!selectedEvent) return;
    const isVirtual = selectedEvent._id.includes('_');
    const isRecurring = selectedEvent.recurrence && selectedEvent.recurrence.type !== 'none';
    if (isVirtual || isRecurring) {
      setRecurrenceActionType('edit');
      setRecurrenceEditMode('current');
      setIsRecurrenceChoiceVisible(true);
    } else {
      handleSwitchToEdit('all');
    }
  };

  const handleDeleteInitiate = () => {
    if (!selectedEvent) return;
    const isVirtual = selectedEvent._id.includes('_');
    const isRecurring = selectedEvent.recurrence && selectedEvent.recurrence.type !== 'none';
    if (isVirtual || isRecurring) {
      setRecurrenceActionType('delete');
      // Start on the narrowest scope, never on a leftover "whole series"
      setRecurrenceEditMode('current');
      setIsRecurrenceChoiceVisible(true);
    } else {
      handleDeleteAction('all');
    }
  };

  const handleToggleStatus = async (eventId: string, newStatus: 'pending' | 'completed') => {
    try {
      const isVirtual = eventId.includes('_');
      const event = selectedEvent;
      const isRecurring = event?.recurrence && event.recurrence.type !== 'none';

      if (isVirtual || isRecurring) {
        // Recurring event: only update the current instance, not all
        await onUpdate(eventId, {
          status: newStatus,
          recurrenceEditMode: 'current',
          instanceDate: event?.startTime,
          force: true,
        } as any);
      } else {
        // Non-recurring event: update directly
        await onUpdate(eventId, { status: newStatus, force: true } as any);
      }

      message.success(
        newStatus === 'completed' ? t('calendar.statusCompleted') : t('calendar.statusPending')
      );
      setIsModalVisible(false);
    } catch (err) {
      console.error('Toggle status error:', err);
      message.error(t('common.error'));
    }
  };

  const handleRecurrenceChoiceAction = async (mode: 'all' | 'current' | 'future') => {
    setIsRecurrenceChoiceVisible(false);
    if (recurrenceActionType === 'move') {
      const changeInfo = pendingMoveRef.current;
      pendingMoveRef.current = null;
      if (changeInfo) await performMove(changeInfo, mode);
    } else if (recurrenceActionType === 'edit') {
      handleSwitchToEdit(mode);
    } else {
      await handleDeleteAction(mode);
    }
  };

  const handleDeleteAction = async (mode: 'all' | 'current' | 'future') => {
    if (!selectedEvent) return;
    try {
      await onDelete(selectedEvent._id, mode);
      message.success(
        mode === 'current' ? t('calendar.deleteSuccessCurrent')
          : mode === 'future' ? t('calendar.deleteSuccessFuture')
          : t('calendar.deleteSuccessAll')
      );
      setIsModalVisible(false);
    } catch {
      message.error(t('calendar.deleteError'));
    }
  };

  // ============ FullCalendar Event Handlers ============
  const handleEventClick = (clickInfo: any) => {
    const extended = clickInfo.event.extendedProps;
    const rawTitle = clickInfo.event.title;
    // endStr is empty for one-day all-day events → "Invalid Date"; derive a real range (CAL-04)
    const range = toStoredRange(clickInfo.event);
    const schedule: ScheduleEvent = {
      _id: clickInfo.event.id,
      title: rawTitle.startsWith('✅ ') ? rawTitle.slice(2).trim() : rawTitle,
      startTime: range.startTime,
      endTime: range.endTime,
      isAllDay: range.isAllDay,
      color: extended.color,
      description: extended.description,
      category: extended.category,
      tags: extended.tags || [],
      priority: extended.priority,
      status: extended.status,
      createdBy: extended.createdBy,
      recurrence: extended.recurrence,
      isException: extended.isException,
      parentEvent: extended.parentEvent,
      reminderMinutes: extended.reminderMinutes,
      group: extended.group,
      createdAt: '', updatedAt: '',
    };
    handleOpenViewModal(schedule);
  };

  const handleDateSelect = (selectInfo: any) => {
    const start = dayjs(selectInfo.start);
    const end = dayjs(selectInfo.end); // exclusive
    let range: CreateInitialRange;
    if (!selectInfo.allDay) {
      // Dragged slot in week/day view → exactly that time range
      range = { start, end, isAllDay: false };
    } else if (end.diff(start, 'day') <= 1) {
      // Single day in month view → default 9:00–10:00 on that day
      range = {
        start: start.hour(9).minute(0).second(0),
        end: start.hour(10).minute(0).second(0),
        isAllDay: false,
      };
    } else {
      // Several days → all-day event over that span (FC end date is exclusive)
      range = { start: start.startOf('day'), end: end.subtract(1, 'day').endOf('day'), isAllDay: true };
    }
    setCreateInitialRange(range);
    setModalMode('create');
    setSelectedEvent(null);
    setIsModalVisible(true);
    selectInfo.view.calendar.unselect();
  };

  const applyVisibleRange = useCallback(
    (startIso: string, endIso: string, deferFilterUpdate = false) => {
      const prev = currentRangeRef.current;
      if (!prev || prev.start !== startIso || prev.end !== endIso) {
        const range = { start: startIso, end: endIso };
        currentRangeRef.current = range;
        setCurrentRange(range);
        if (deferFilterUpdate) {
          setTimeout(() => {
            onFilterChange({ startTime: range.start, endTime: range.end });
          }, 0);
        } else {
          onFilterChange({ startTime: range.start, endTime: range.end });
        }
      }
    },
    [onFilterChange]
  );

  const handleDatesSet = (dateInfo: any) => {
    applyVisibleRange(dateInfo.start.toISOString(), dateInfo.end.toISOString(), true);
  };

  const handleTimelineRangeChange = useCallback(
    (startIso: string, endIso: string) => {
      applyVisibleRange(startIso, endIso, false);
    },
    [applyVisibleRange]
  );

  const savePatch = async (id: string, range: StoredRange, mode?: 'all' | 'current' | 'future', instanceDate?: string) => {
    const { startTime, endTime, isAllDay } = range;
    if (onPatchTime) {
      return (
        (instanceDate !== undefined
          ? await onPatchTime(id, startTime, endTime, mode, isAllDay, instanceDate)
          : await onPatchTime(id, startTime, endTime, mode, isAllDay)) || undefined
      );
    }
    return patchScheduleTime(id, {
      startTime,
      endTime,
      isAllDay,
      recurrenceEditMode: mode,
      ...(instanceDate !== undefined ? { instanceDate } : {}),
    });
  };

  const handleEventChange = async (changeInfo: any) => {
    const { event, revert } = changeInfo;
    if (!canModifyEvent(event.extendedProps?.createdBy, isAdmin || canEditGroupEvents)) {
      revert();
      message.warning(t('calendar.noPermissionToMove', 'Bạn không có quyền di chuyển sự kiện này.'));
      return;
    }
    if (event.id.includes('_')) {
      // Occurrence of a recurring series: ask which occurrences the move applies to
      pendingMoveRef.current = changeInfo;
      setRecurrenceActionType('move');
      setRecurrenceEditMode('current');
      setIsRecurrenceChoiceVisible(true);
      return;
    }
    await performMove(changeInfo);
  };

  const performMove = async (changeInfo: any, mode?: 'all' | 'current' | 'future') => {
    const { event, revert, oldEvent } = changeInfo;
    const eventId: string = event.id;
    // Dragging between the all-day row and the time grid switches isAllDay (CAL-04)
    const next = toStoredRange(event);
    const prev = oldEvent ? toStoredRange(oldEvent) : null;
    const startIso = next.startTime;
    const virtualTs = eventId.includes('_') ? Number(eventId.split('_')[1]) : NaN;
    const occurrenceIso = !isNaN(virtualTs) ? new Date(virtualTs).toISOString() : prev?.startTime;
    const instanceDate = mode && eventId.includes('_') ? occurrenceIso : undefined;

    try {
      const saved = await savePatch(eventId, next, mode, instanceDate);

      // Undo must target what the move produced, never replay the virtual id (that would add
      // another exception and duplicate the occurrence):
      //  - current: the new exception record → move it back
      //  - all: the series' occurrence now sits at the new time → shift it back from there
      //  - future: split series can't be merged back automatically → no undo
      let undo: (() => Promise<unknown>) | null = null;
      if (prev) {
        if (!mode) {
          undo = () => savePatch(eventId, prev);
        } else if (mode === 'current' && saved?._id) {
          undo = () => savePatch(saved._id, prev);
        } else if (mode === 'all') {
          const seriesId = eventId.split('_')[0];
          undo = () => savePatch(`${seriesId}_${new Date(startIso).getTime()}`, prev, 'all', startIso);
        }
      }

      if (!undo) {
        message.success(t('calendar.movedSuccess', 'Đã di chuyển lịch trình'));
        return;
      }

      const notifKey = `undo_drag_${eventId}_${Date.now()}`;
      notification.info({
        key: notifKey,
        message: t('calendar.movedSuccess', 'Đã di chuyển lịch trình'),
        description: t('calendar.movedSuccessDesc', 'Thời gian sự kiện đã được cập nhật thành công.'),
        duration: 5,
        btn: (
          <Button type="primary" size="small" onClick={async () => {
            notification.destroy(notifKey);
            try {
              await undo!();
              message.success(t('calendar.moveUndone', 'Đã hoàn tác di chuyển lịch trình!'));
            } catch {
              message.error(t('calendar.moveUndoFailed', 'Không thể hoàn tác.'));
            }
          }}>{t('calendar.undo', 'Hoàn tác')}</Button>
        ),
      });
    } catch (err: any) {
      revert();
      if (err.response?.status === 409) { message.error(t('calendar.moveConflictReverted')); }
      else if (err.response?.data?.message) { message.error(t('calendar.moveUpdateFailed', { message: err.response.data.message })); }
      else { message.error(t('calendar.moveFailedReverted')); }
    }
  };

  // Toolbar actions besides "create": buttons on desktop, a menu on phones (UI-02)
  const secondaryActions: { key: string; icon: React.ReactNode; label: string; onClick: () => void; active?: boolean }[] = [
    { key: 'quick', icon: <PlusOutlined />, label: t('calendar.quickAdd'), onClick: handleOpenQuickAddModal },
    { key: 'import', icon: <UploadOutlined />, label: t('calendar.importIcs'), onClick: () => setIsImportModalVisible(true) },
    { key: 'export', icon: <DownloadOutlined />, label: t('calendar.exportData'), onClick: () => setIsExportModalVisible(true) },
    { key: 'categories', icon: <TagsOutlined />, label: t('calendar.manageCategories'), onClick: () => setIsCategoryModalVisible(true) },
    { key: 'timeline', icon: <BarChartOutlined />, label: t('calendar.timeline'), onClick: () => setShowTimeline((v) => !v), active: showTimeline },
    { key: 'share', icon: <ShareAltOutlined />, label: t('share.shareButton', 'Chia sẻ'), onClick: () => setShowShareModal(true) },
    { key: 'templates', icon: <AppstoreOutlined />, label: t('template.button', 'Templates'), onClick: () => setShowTemplateModal(true) },
  ];

  // ============ Custom CSS ============
  const customStyles = `
    .fc { font-family: 'Outfit', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif !important; font-size: 13.5px !important; }
    .fc .fc-toolbar { margin-bottom: 20px !important; }
    .fc .fc-toolbar-title { font-size: 1.25rem !important; font-weight: 700 !important; color: var(--app-text) !important; }
    .fc .fc-button-primary { background-color: var(--app-bg-container) !important; border: 1px solid var(--app-border) !important; color: var(--app-text) !important; font-weight: 500 !important; border-radius: 6px !important; transition: all 0.2s !important; }
    .fc .fc-button-primary:hover { border-color: #1890ff !important; color: #1890ff !important; }
    .fc .fc-button-primary.fc-button-active, .fc .fc-button-primary:active { background-color: #1890ff !important; border-color: #1890ff !important; color: white !important; }
    .fc .fc-daygrid-day:hover { background: var(--app-fill-alter) !important; }
    .fc .fc-event { border-radius: 4px !important; border-left-width: 3px !important; padding: 2px 4px !important; cursor: pointer !important; transition: transform 0.1s ease, box-shadow 0.1s ease !important; }
    .fc .fc-event:hover { transform: scale(1.02); box-shadow: 0 2px 8px rgba(0,0,0,0.12) !important; }
    .fc .fc-now-indicator { border: none !important; background: linear-gradient(90deg, #ff4d4f 0%, transparent 100%) !important; height: 2px !important; }
    .fc .fc-list-event:hover td { background-color: var(--app-primary-bg) !important; }
    .fc .fc-day-today { background-color: var(--app-primary-bg) !important; }
    .fc .fc-list-day-cushion, .fc .fc-col-header-cell { background: var(--app-fill-alter) !important; }
    .fc .fc-scrollgrid, .fc td, .fc th { border-color: var(--app-border-secondary) !important; }
    @media (max-width: 767px) {
      .fc .fc-toolbar { flex-wrap: wrap !important; gap: 8px !important; margin-bottom: 12px !important; }
      .fc .fc-toolbar-title { font-size: 1rem !important; }
      .fc .fc-button { padding: 6px 10px !important; font-size: 12px !important; min-height: 38px !important; }
    }
  `;

  // Tag filter bar handlers
  const handleToggleTagFilter = useCallback((tagName: string) => {
    setActiveTagFilters((prev) => {
      const next = prev.includes(tagName)
        ? prev.filter((t) => t !== tagName)
        : [...prev, tagName];
      // Partial update: the parent merges it into the other active filters (FLT-01)
      onFilterChange({ tags: next.length > 0 ? next : undefined });
      return next;
    });
  }, [onFilterChange]);

  const handleClearTagFilters = useCallback(() => {
    setActiveTagFilters([]);
    onFilterChange({ tags: undefined });
  }, [onFilterChange]);

  // ============ Render ============
  return (
    <div>
      <style>{customStyles}</style>

      {/* Consolidated Toolbar */}
      <div style={{ marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontWeight: 700, fontSize: '20px', lineHeight: 1.2 }}>{t('calendar.title')}</h2>

          <CalendarFilterPopover
            isAdmin={isAdmin}
            categoriesList={categoriesList}
            tagsList={tagsList}
            usersList={usersList}
            onFilterChange={onFilterChange}
            currentRange={currentRange}
            searchInputRef={searchInputRef}
            selectedTags={activeTagFilters}
            onSelectedTagsChange={setActiveTagFilters}
          />

          {!isMobile && (
            <Tooltip title={t('calendar.shortcutsTooltip')}>
              <Tag
                color="blue"
                style={{ cursor: 'pointer', padding: '2px 8px', borderRadius: '6px', margin: 0, fontSize: '12px' }}
                onClick={() => setIsHelpModalVisible(true)}
              >
                <kbd>?</kbd> {t('calendar.shortcutsBtn')}
              </Tag>
            </Tooltip>
          )}
        </div>

        {isMobile ? (
          // UI-02: on phones only "create" stays visible, everything else goes into a menu
          <Space size="small">
            <Button type="primary" icon={<PlusOutlined />} onClick={() => handleOpenCreateModal()} style={{ borderRadius: '6px', minHeight: 40 }}>
              {t('calendar.createEvent')}
            </Button>
            <Dropdown
              trigger={['click']}
              menu={{
                items: secondaryActions.map((a) => ({ key: a.key, icon: a.icon, label: a.label })),
                onClick: ({ key }) => secondaryActions.find((a) => a.key === key)?.onClick(),
              }}
            >
              <Button icon={<MoreOutlined />} aria-label={t('calendar.moreActions')} style={{ borderRadius: '6px', minWidth: 40, minHeight: 40 }} />
            </Dropdown>
          </Space>
        ) : (
          <Space wrap size="small">
            <Button type="primary" icon={<PlusOutlined />} onClick={() => handleOpenCreateModal()} style={{ borderRadius: '6px' }}>
              {t('calendar.createEvent')}
            </Button>
            {secondaryActions.map((a) => (
              <Button key={a.key} icon={a.icon} type={a.active ? 'primary' : 'default'} onClick={a.onClick} style={{ borderRadius: '6px' }}>
                {a.label}
              </Button>
            ))}
          </Space>
        )}
      </div>

      {/* Tag Filter Bar */}
      <TagFilterBar
        tagsList={tagsList}
        activeTags={activeTagFilters}
        onToggleTag={handleToggleTagFilter}
        onClearAll={handleClearTagFilters}
      />

      {/* Calendar / Timeline */}
      {showTimeline ? (
        <Spin spinning={loading} tip={t('common.loading')}>
          <TimelineView
            schedules={schedules}
            onRangeChange={handleTimelineRangeChange}
            onEventClick={(evt) => {
              setSelectedEvent(evt);
              setModalMode('view');
              setIsModalVisible(true);
            }}
          />
        </Spin>
      ) : (
      <div style={{ background: 'var(--app-bg-container)', padding: isMobile ? '8px' : '16px', borderRadius: '12px', border: '1px solid var(--app-border-secondary)', position: 'relative', minHeight: isMobile ? 'auto' : '650px' }}>
        <Spin spinning={loading} tip={t('common.loading')}>
          <FullCalendar
            ref={calendarRef}
            plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin, listPlugin]}
            locales={fullCalendarLocales}
            locale={fullCalendarLocale}
            initialView="dayGridMonth"
            headerToolbar={
              isMobile
                ? { left: 'prev,next', center: 'title', right: 'today' }
                : { left: 'prev,next today', center: 'title', right: 'dayGridMonth,timeGridWeek,timeGridDay,listWeek' }
            }
            // UI-02: view switcher on its own row on phones instead of overflowing
            footerToolbar={isMobile ? { center: 'dayGridMonth,timeGridDay,listWeek' } : false}
            buttonText={{ today: t('calendar.today'), month: t('calendar.monthView'), week: t('calendar.weekView'), day: t('calendar.dayView'), list: t('common.all') }}
            allDaySlot={true}
            allDayText={t('calendar.allDayLabel')}
            firstDay={1}
            editable={!readOnly}
            eventStartEditable={!readOnly}
            eventDurationEditable={!readOnly}
            selectable={!readOnly}
            selectMirror={!readOnly}
            dayMaxEvents={3}
            nowIndicator={true}
            events={events}
            eventClick={handleEventClick}
            eventDrop={handleEventChange}
            eventResize={handleEventChange}
            select={handleDateSelect}
            datesSet={handleDatesSet}
            eventDidMount={(info) => {
              if (info.event.extendedProps?.hasConflict) {
                info.el.style.borderStyle = 'dashed';
                info.el.style.borderWidth = '2px';
                info.el.style.borderColor = '#f5222d';
                info.el.style.boxShadow = '0 0 4px rgba(245, 34, 45, 0.3)';
              }
            }}
            height="auto"
          />
        </Spin>
      </div>
      )}

      {/* Sub-component Modals */}
      <RecurrenceChoiceModal
        visible={isRecurrenceChoiceVisible}
        actionType={recurrenceActionType}
        editMode={recurrenceEditMode}
        onModeChange={setRecurrenceEditMode}
        onConfirm={() => handleRecurrenceChoiceAction(recurrenceEditMode)}
        onCancel={() => {
          setIsRecurrenceChoiceVisible(false);
          // Cancelled a drag of a recurring occurrence → put it back
          if (pendingMoveRef.current) {
            pendingMoveRef.current.revert();
            pendingMoveRef.current = null;
          }
        }}
      />

      <CategoryManagementModal
        visible={isCategoryModalVisible}
        onClose={() => setIsCategoryModalVisible(false)}
        categories={categoriesList}
        onCategoryChange={loadCategories}
        isAdmin={isAdmin}
      />

      {modalMode === 'view' ? (
        <EventDetailModal
          visible={isModalVisible && modalMode === 'view'}
          event={selectedEvent}
          onClose={() => setIsModalVisible(false)}
          onEdit={handleEditInitiate}
          onDelete={handleDeleteInitiate}
          onToggleStatus={handleToggleStatus}
          onStartPomodoro={(ev) => openPomodoro(ev)}
          categoriesList={categoriesList}
          isAdmin={isAdmin || canEditGroupEvents}
        />
      ) : (
        <EventFormModal
          visible={isModalVisible && (modalMode === 'create' || modalMode === 'edit')}
          mode={modalMode as 'create' | 'edit'}
          event={selectedEvent}
          categoriesList={categoriesList}
          tagsList={tagsList}
          onClose={() => setIsModalVisible(false)}
          onSubmit={handleFormSubmit}
          recurrenceEditMode={recurrenceEditMode}
          instanceDate={selectedEvent?.startTime}
          onManageCategories={!readOnly ? () => setIsCategoryModalVisible(true) : undefined}
          initialRange={createInitialRange}
          groupOptions={groupOptions}
          defaultGroupId={defaultGroupId}
        />
      )}

      <QuickAddModal
        visible={isQuickAddModalVisible}
        onCancel={() => setIsQuickAddModalVisible(false)}
        onSubmit={handleQuickAddSubmit}
      />

      <ShortcutsHelpModal
        visible={isHelpModalVisible}
        onClose={() => setIsHelpModalVisible(false)}
        isAdmin={isAdmin}
      />

      <IcsImportModal
        visible={isImportModalVisible}
        onClose={() => setIsImportModalVisible(false)}
        onSuccess={() => onFilterChange({ startTime: currentRange?.start, endTime: currentRange?.end })}
      />

      <ExportModal
        visible={isExportModalVisible}
        onClose={() => setIsExportModalVisible(false)}
      />

      <React.Suspense fallback={null}>
        <ShareCalendarModal
          open={showShareModal}
          onClose={() => setShowShareModal(false)}
        />
      </React.Suspense>

      <React.Suspense fallback={null}>
        <TemplateModal
          open={showTemplateModal}
          onClose={() => setShowTemplateModal(false)}
          onApplied={() => onFilterChange({ startTime: currentRange?.start, endTime: currentRange?.end })}
        />
      </React.Suspense>
    </div>
  );
};
export default ScheduleCalendar;
