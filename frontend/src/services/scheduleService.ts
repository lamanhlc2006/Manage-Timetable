import api from './api';
import { queueCreate, queueUpdate, queueDelete, mergePendingChanges } from './offlineSync';
import { DEFAULT_CATEGORY } from '../constants';
import i18n from '../i18n';

export interface UserRef {
  _id: string;
  username: string;
  email: string;
  role: 'admin' | 'user';
}

export interface RecurrenceSettings {
  type: 'none' | 'daily' | 'weekly' | 'monthly' | 'custom';
  interval: number;
  daysOfWeek?: number[];
  endDate?: string;
  count?: number;
  exceptions?: string[];
}

export interface ScheduleEvent {
  _id: string;
  title: string;
  description?: string;
  startTime: string; // ISO Date String
  endTime: string; // ISO Date String
  color: string;
  category?: string;
  tags?: string[];
  priority?: 'low' | 'medium' | 'high';
  status?: 'pending' | 'completed' | 'cancelled';
  createdBy: UserRef;
  recurrence?: RecurrenceSettings;
  isException?: boolean;
  parentEvent?: string;
  isAllDay?: boolean;
  reminderMinutes?: number | null;
  group?: string | { _id: string; name?: string } | null;
  createdAt: string;
  updatedAt: string;
  /** Created offline, not on the server yet (PWA-03) */
  pendingSync?: boolean;
}

export interface CreateScheduleInput {
  title: string;
  description?: string;
  startTime: string; // ISO Date String
  endTime: string; // ISO Date String
  color?: string;
  category?: string;
  tags?: string[];
  priority?: 'low' | 'medium' | 'high';
  recurrence?: RecurrenceSettings;
  isAllDay?: boolean;
  reminderMinutes?: number | null;
  /** Group the event belongs to; null = personal */
  group?: string | null;
}

const isOffline = (): boolean => {
  return localStorage.getItem('offlineMode') === 'true';
};

const getOfflineSchedules = (): ScheduleEvent[] => {
  const data = localStorage.getItem('schedules_data');
  if (!data) {
    const defaultSchedules: ScheduleEvent[] = [
      {
        _id: 'offline-event-1',
        title: i18n.t('calendar.demoEvent1Title'),
        description: i18n.t('calendar.demoEvent1Desc'),
        startTime: new Date(new Date().setHours(9, 0, 0, 0)).toISOString(),
        endTime: new Date(new Date().setHours(11, 0, 0, 0)).toISOString(),
        color: '#1890ff',
        category: 'Công việc',
        priority: 'high',
        createdBy: {
          _id: 'mock-admin-id-123',
          username: 'Demo Admin',
          email: 'admin@example.com',
          role: 'admin',
        },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        _id: 'offline-event-2',
        title: i18n.t('calendar.demoEvent2Title'),
        description: i18n.t('calendar.demoEvent2Desc'),
        startTime: new Date(new Date().setDate(new Date().getDate() + 1)).toISOString(),
        endTime: new Date(new Date().setDate(new Date().getDate() + 1)).toISOString(),
        color: '#52c41a',
        category: DEFAULT_CATEGORY,
        priority: 'medium',
        createdBy: {
          _id: 'mock-admin-id-123',
          username: 'Demo Admin',
          email: 'admin@example.com',
          role: 'admin',
        },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
    ];
    defaultSchedules[1].startTime = new Date(new Date(defaultSchedules[1].startTime).setHours(14, 0, 0, 0)).toISOString();
    defaultSchedules[1].endTime = new Date(new Date(defaultSchedules[1].endTime).setHours(16, 0, 0, 0)).toISOString();

    localStorage.setItem('schedules_data', JSON.stringify(defaultSchedules));
    return defaultSchedules;
  }
  return JSON.parse(data);
};

const saveOfflineSchedules = (schedules: ScheduleEvent[]) => {
  localStorage.setItem('schedules_data', JSON.stringify(schedules));
};

export const fetchSchedules = async (params?: { startTime?: string; endTime?: string }): Promise<ScheduleEvent[]> => {
  if (isOffline()) {
    let list = getOfflineSchedules();
    if (params?.startTime) {
      list = list.filter((s) => new Date(s.endTime) >= new Date(params.startTime!));
    }
    if (params?.endTime) {
      list = list.filter((s) => new Date(s.startTime) <= new Date(params.endTime!));
    }
    return list;
  }
  const response = await api.get<ScheduleEvent[]>('/schedules', { params });
  return mergePendingChanges(response.data, params);
};

/** One event by id (an occurrence id resolves to its series) (CAL-10). */
export const fetchScheduleById = async (id: string): Promise<ScheduleEvent> => {
  if (isOffline()) {
    const found = getOfflineSchedules().find((s) => s._id === id || s._id === id.split('_')[0]);
    if (!found) throw new Error('Not found');
    return found;
  }
  const response = await api.get<ScheduleEvent>(`/schedules/${id}`);
  return response.data;
};

export const createSchedule = async (data: CreateScheduleInput & { force?: boolean; clientId?: string }): Promise<ScheduleEvent> => {
  // No connection: queue the full payload; the event shows up until it is synced (PWA-03)
  if (!isOffline() && !navigator.onLine) {
    return queueCreate(data);
  }
  if (isOffline()) {
    const userString = localStorage.getItem('user');
    const user = userString ? JSON.parse(userString) : { _id: 'mock-user', username: 'Guest', email: 'guest@example.com', role: 'user' };
    
    const newEvent: ScheduleEvent = {
      _id: `offline-event-${Date.now()}`,
      title: data.title,
      description: data.description,
      startTime: data.startTime,
      endTime: data.endTime,
      color: data.color || '#1890ff',
      createdBy: {
        _id: user._id,
        username: user.username,
        email: user.email,
        role: user.role,
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    
    const schedules = getOfflineSchedules();
    schedules.push(newEvent);
    saveOfflineSchedules(schedules);
    return newEvent;
  }
  const response = await api.post<ScheduleEvent>('/schedules', data);
  return response.data;
};

export const updateSchedule = async (
  id: string,
  data: Partial<CreateScheduleInput> & { force?: boolean; recurrenceEditMode?: 'all' | 'current' | 'future'; instanceDate?: string }
): Promise<ScheduleEvent> => {
  if (!isOffline() && !navigator.onLine) {
    const pending = queueUpdate(id, data);
    return pending || ({ _id: id, ...data } as ScheduleEvent);
  }
  if (isOffline()) {
    const schedules = getOfflineSchedules();
    const index = schedules.findIndex(item => item._id === id);
    if (index === -1) {
      throw new Error(i18n.t('calendar.scheduleNotFoundError'));
    }
    
    const updatedEvent: ScheduleEvent = {
      ...schedules[index],
      ...data,
      updatedAt: new Date().toISOString(),
    } as ScheduleEvent;
    
    schedules[index] = updatedEvent;
    saveOfflineSchedules(schedules);
    return updatedEvent;
  }
  const response = await api.put<ScheduleEvent>(`/schedules/${id}`, data);
  return response.data;
};

export const patchScheduleTime = async (
  id: string,
  data: { startTime: string; endTime: string; isAllDay?: boolean; force?: boolean; recurrenceEditMode?: 'all' | 'current' | 'future'; instanceDate?: string }
): Promise<ScheduleEvent> => {
  if (!isOffline() && !navigator.onLine) {
    const pending = queueUpdate(id, data);
    return pending || ({ _id: id, ...data } as unknown as ScheduleEvent);
  }
  if (isOffline()) {
    const schedules = getOfflineSchedules();
    const index = schedules.findIndex((item) => item._id === id);
    if (index === -1) {
      throw new Error(i18n.t('calendar.scheduleNotFoundError'));
    }

    const updatedEvent: ScheduleEvent = {
      ...schedules[index],
      startTime: data.startTime,
      endTime: data.endTime,
      updatedAt: new Date().toISOString(),
    };

    schedules[index] = updatedEvent;
    saveOfflineSchedules(schedules);
    return updatedEvent;
  }
  const response = await api.patch<ScheduleEvent>(`/schedules/${id}`, data);
  return response.data;
};

export const deleteSchedule = async (id: string, deleteMode?: 'all' | 'current' | 'future'): Promise<{ message: string; id: string }> => {
  if (!isOffline() && !navigator.onLine) {
    // Keeps the scope (PWA-02); deleting an unsynced event just drops it from the queue
    queueDelete(id, deleteMode);
    return { message: i18n.t('common.deleteSuccess'), id };
  }
  if (isOffline()) {
    const schedules = getOfflineSchedules();
    const filtered = schedules.filter(item => item._id !== id);
    saveOfflineSchedules(filtered);
    return { message: i18n.t('common.deleteSuccess'), id };
  }
  const query = deleteMode ? `?deleteMode=${deleteMode}` : '';
  const response = await api.delete<{ message: string; id: string }>(`/schedules/${id}${query}`);
  return response.data;
};

export const searchSchedules = async (params: {
  keyword?: string;
  categories?: string[];
  priority?: string[];
  status?: string[];
  tags?: string[];
  startTime?: string;
  endTime?: string;
  creator?: string;
}): Promise<ScheduleEvent[]> => {
  if (isOffline()) {
    let data = getOfflineSchedules();
    if (params.keyword) {
      const kw = params.keyword.toLowerCase();
      data = data.filter(
        (item) =>
          item.title.toLowerCase().includes(kw) ||
          (item.description && item.description.toLowerCase().includes(kw))
      );
    }
    if (params.categories && params.categories.length > 0) {
      data = data.filter((item) => item.category && params.categories!.includes(item.category));
    }
    if (params.priority && params.priority.length > 0) {
      data = data.filter((item) => item.priority && params.priority!.includes(item.priority));
    }
    if (params.status && params.status.length > 0) {
      data = data.filter((item) => item.status && params.status!.includes(item.status));
    }
    if (params.tags && params.tags.length > 0) {
      data = data.filter((item) => item.tags && params.tags!.every((t) => item.tags!.includes(t)));
    }
    if (params.creator) {
      data = data.filter((item) => item.createdBy?._id === params.creator);
    }
    if (params.startTime) {
      const start = new Date(params.startTime).getTime();
      data = data.filter((item) => new Date(item.startTime).getTime() >= start);
    }
    if (params.endTime) {
      const end = new Date(params.endTime).getTime();
      data = data.filter((item) => new Date(item.startTime).getTime() <= end);
    }
    return data;
  }

  const queryParams = new URLSearchParams();
  if (params.keyword) queryParams.append('keyword', params.keyword);
  if (params.categories && params.categories.length > 0) {
    queryParams.append('categories', params.categories.join(','));
  }
  if (params.priority && params.priority.length > 0) {
    queryParams.append('priority', params.priority.join(','));
  }
  if (params.status && params.status.length > 0) {
    queryParams.append('status', params.status.join(','));
  }
  if (params.tags && params.tags.length > 0) {
    queryParams.append('tags', params.tags.join(','));
  }
  if (params.startTime) queryParams.append('startTime', params.startTime);
  if (params.endTime) queryParams.append('endTime', params.endTime);
  if (params.creator) queryParams.append('creator', params.creator);

  try {
    const response = await api.get<ScheduleEvent[]>(`/schedules/search?${queryParams.toString()}`);
    // Changes queued while offline are shown on top of the (possibly cached) answer (PWA-03)
    return mergePendingChanges(response.data, params);
  } catch (err: any) {
    // Offline with nothing cached: still show what was created offline
    if (!navigator.onLine && (!err?.response || err.response.status === 503)) {
      return mergePendingChanges([], params);
    }
    throw err;
  }
};

export const getUpcomingSchedules = async (): Promise<ScheduleEvent[]> => {
  if (isOffline()) {
    const data = getOfflineSchedules();
    const now = new Date().getTime();
    const next24h = now + 24 * 60 * 60 * 1000;
    return data.filter((item) => {
      const t = new Date(item.startTime).getTime();
      return t >= now && t <= next24h;
    });
  }
  const response = await api.get<ScheduleEvent[]>('/schedules/upcoming');
  return response.data;
};

export const importIcsSchedules = async (
  events: Array<{
    title: string;
    description?: string;
    startTime: string;
    endTime: string;
    color?: string;
    category?: string;
    priority?: string;
    isAllDay?: boolean;
    recurrence?: RecurrenceSettings;
  }>,
  options: { skipConflicts?: boolean } = {}
): Promise<ImportIcsResult> => {
  if (isOffline()) {
    const userString = localStorage.getItem('user');
    const user = userString ? JSON.parse(userString) : { _id: 'mock-user', username: 'Guest', email: 'guest@example.com', role: 'user' };

    const newSchedules: ScheduleEvent[] = events.map((item, idx) => ({
      _id: `offline-import-${Date.now()}-${idx}`,
      title: item.title,
      description: item.description,
      startTime: item.startTime,
      endTime: item.endTime,
      color: item.color || '#1890ff',
      category: item.category || i18n.t('icsImport.defaultCategory'),
      priority: (item.priority as any) || 'medium',
      isAllDay: item.isAllDay,
      recurrence: item.recurrence,
      createdBy: user,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));

    const existing = getOfflineSchedules();
    const updated = [...existing, ...newSchedules];
    saveOfflineSchedules(updated);

    return {
      message: i18n.t('icsImport.offlineImported', { count: newSchedules.length }),
      count: newSchedules.length,
      schedules: newSchedules,
    };
  }

  const response = await api.post<ImportIcsResult>('/schedules/import-ics', { events, skipConflicts: !!options.skipConflicts });
  return response.data;
};

export interface ImportIcsResult {
  message: string;
  count: number;
  schedules: ScheduleEvent[];
  /** Already in the calendar (same title + start) — never imported twice */
  skippedDuplicates?: number;
  /** Overlapping events left out because skipConflicts was set */
  skippedConflicts?: number;
  /** Overlapping events that were imported anyway */
  conflicts?: number;
  invalid?: number;
}
