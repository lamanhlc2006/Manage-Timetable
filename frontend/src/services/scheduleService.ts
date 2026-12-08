import api from './api';
import { queueCreate, queueUpdate, queueDelete, mergePendingChanges } from './offlineSync';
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

export const fetchSchedules = async (params?: { startTime?: string; endTime?: string }): Promise<ScheduleEvent[]> => {
  const response = await api.get<ScheduleEvent[]>('/schedules', { params });
  return mergePendingChanges(response.data, params);
};

/** One event by id (an occurrence id resolves to its series) (CAL-10). */
export const fetchScheduleById = async (id: string): Promise<ScheduleEvent> => {
  const response = await api.get<ScheduleEvent>(`/schedules/${id}`);
  return response.data;
};

export const createSchedule = async (data: CreateScheduleInput & { force?: boolean; clientId?: string }): Promise<ScheduleEvent> => {
  // No connection: queue the full payload; the event shows up until it is synced (PWA-03)
  if (!navigator.onLine) {
    return queueCreate(data);
  }
  const response = await api.post<ScheduleEvent>('/schedules', data);
  return response.data;
};

export const updateSchedule = async (
  id: string,
  data: Partial<CreateScheduleInput> & { force?: boolean; recurrenceEditMode?: 'all' | 'current' | 'future'; instanceDate?: string }
): Promise<ScheduleEvent> => {
  if (!navigator.onLine) {
    const pending = queueUpdate(id, data);
    return pending || ({ _id: id, ...data } as ScheduleEvent);
  }
  const response = await api.put<ScheduleEvent>(`/schedules/${id}`, data);
  return response.data;
};

export const patchScheduleTime = async (
  id: string,
  data: { startTime: string; endTime: string; isAllDay?: boolean; force?: boolean; recurrenceEditMode?: 'all' | 'current' | 'future'; instanceDate?: string }
): Promise<ScheduleEvent> => {
  if (!navigator.onLine) {
    const pending = queueUpdate(id, data);
    return pending || ({ _id: id, ...data } as unknown as ScheduleEvent);
  }
  const response = await api.patch<ScheduleEvent>(`/schedules/${id}`, data);
  return response.data;
};

export const deleteSchedule = async (id: string, deleteMode?: 'all' | 'current' | 'future'): Promise<{ message: string; id: string }> => {
  if (!navigator.onLine) {
    // Keeps the scope (PWA-02); deleting an unsynced event just drops it from the queue
    queueDelete(id, deleteMode);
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
