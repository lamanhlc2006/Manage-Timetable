import { message } from 'antd';
import type { ScheduleEvent, CreateScheduleInput } from './scheduleService';
import i18n from '../i18n';

/**
 * Offline queue for schedule changes made without a connection.
 *
 * - creates keep their full payload and a `clientId` idempotency key (PWA-03, PWA-04)
 * - an event created offline shows up in the calendar right away (merged into what the
 *   API / SW cache returns) and can be edited or deleted before it is synced — those
 *   changes are folded into the queued create instead of being dropped (PWA-03)
 * - one sync at a time (the `online` listener and the SW message may fire together) (PWA-04)
 * - a change the server rejects for good (409 conflict, other 4xx) leaves the queue and
 *   goes to a "needs attention" list the user is told about (PWA-05)
 */
export interface OfflineAction {
  id: string;
  type: 'create' | 'update' | 'delete';
  scheduleId?: string;
  payload?: any;
  /** Idempotency key sent with creates; the server ignores a second create with it */
  clientId?: string;
  timestamp: number;
}

export interface FailedOfflineAction extends OfflineAction {
  status?: number;
  reason: string;
  failedAt: number;
}

const QUEUE_KEY = 'offline_actions_queue';
const FAILED_KEY = 'offline_actions_failed';
export const OFFLINE_ID_PREFIX = 'offline-';

const readList = <T>(key: string): T[] => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error(`Error reading ${key}`, e);
    return [];
  }
};

const writeList = (key: string, list: unknown[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch (e) {
    console.error(`Error saving ${key}`, e);
  }
};

export const getOfflineQueue = (): OfflineAction[] => readList<OfflineAction>(QUEUE_KEY);
const saveOfflineQueue = (queue: OfflineAction[]) => writeList(QUEUE_KEY, queue);

/** Changes the server refused during sync, waiting for the user to look at them. */
export const getFailedOfflineActions = (): FailedOfflineAction[] => readList<FailedOfflineAction>(FAILED_KEY);
export const clearFailedOfflineActions = () => localStorage.removeItem(FAILED_KEY);

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const registerBackgroundSync = () => {
  if ('serviceWorker' in navigator && 'SyncManager' in window) {
    navigator.serviceWorker.ready.then((swRegistration: any) => {
      swRegistration.sync.register('sync-schedules').catch((err: any) => {
        console.warn('Background sync registration failed:', err);
      });
    });
  }
};

export const addOfflineAction = (action: { type: 'create' | 'update' | 'delete'; scheduleId?: string; payload?: any }): OfflineAction => {
  const queue = getOfflineQueue();
  const newAction: OfflineAction = {
    id: `action_${newId()}`,
    ...action,
    ...(action.type === 'create' ? { clientId: newId() } : {}),
    timestamp: Date.now(),
  };
  queue.push(newAction);
  saveOfflineQueue(queue);
  registerBackgroundSync();
  return newAction;
};

const currentUser = () => {
  try {
    return JSON.parse(localStorage.getItem('user') || 'null');
  } catch {
    return null;
  }
};

/** The event a queued create will become, for showing it before it is synced. */
const pendingEventFrom = (action: OfflineAction): ScheduleEvent => {
  const p = action.payload || {};
  const user = currentUser() || {};
  const now = new Date(action.timestamp).toISOString();
  return {
    ...p,
    _id: `${OFFLINE_ID_PREFIX}${action.clientId}`,
    color: p.color || '#1890ff',
    tags: p.tags || [],
    status: p.status || 'pending',
    createdBy: { _id: user._id, username: user.username, email: user.email, role: user.role },
    createdAt: now,
    updatedAt: now,
    pendingSync: true,
  } as ScheduleEvent;
};

const findQueuedCreate = (queue: OfflineAction[], offlineId: string) =>
  queue.findIndex((a) => a.type === 'create' && `${OFFLINE_ID_PREFIX}${a.clientId}` === offlineId);

/** Queues a create and returns the placeholder event shown until it is synced. */
export const queueCreate = (payload: CreateScheduleInput & Record<string, any>): ScheduleEvent => {
  const { force: _force, ...data } = payload;
  return pendingEventFrom(addOfflineAction({ type: 'create', payload: data }));
};

/**
 * Queues an update. Editing an event that only exists in the queue rewrites its queued
 * create instead (it has no server id yet) (PWA-03).
 */
export const queueUpdate = (id: string, payload: Record<string, any>): ScheduleEvent | null => {
  if (id.startsWith(OFFLINE_ID_PREFIX)) {
    const queue = getOfflineQueue();
    const idx = findQueuedCreate(queue, id);
    if (idx === -1) return null;
    const { recurrenceEditMode: _m, instanceDate: _d, force: _f, ...changes } = payload;
    queue[idx] = { ...queue[idx], payload: { ...queue[idx].payload, ...changes } };
    saveOfflineQueue(queue);
    return pendingEventFrom(queue[idx]);
  }
  addOfflineAction({ type: 'update', scheduleId: id, payload });
  return null;
};

/** Queues a delete; deleting a not-yet-synced event just drops its queued create. */
export const queueDelete = (id: string, deleteMode?: 'all' | 'current' | 'future') => {
  if (id.startsWith(OFFLINE_ID_PREFIX)) {
    const queue = getOfflineQueue();
    const idx = findQueuedCreate(queue, id);
    if (idx !== -1) {
      queue.splice(idx, 1);
      saveOfflineQueue(queue);
    }
    return;
  }
  // Keep the scope: replaying without it would delete the whole series (PWA-02)
  addOfflineAction({ type: 'delete', scheduleId: id, payload: { deleteMode } });
};

/**
 * What the calendar should show while changes are queued: the server / cached list
 * plus events created offline, minus events deleted offline, with offline time
 * changes applied.
 */
export const mergePendingChanges = (
  list: ScheduleEvent[],
  range?: { startTime?: string; endTime?: string }
): ScheduleEvent[] => {
  const queue = getOfflineQueue();
  if (queue.length === 0) return list;

  const deleted = new Set(
    queue.filter((a) => a.type === 'delete' && (a.payload?.deleteMode ?? 'all') === 'all').map((a) => a.scheduleId)
  );
  const updates = new Map<string, any>();
  queue
    .filter((a) => a.type === 'update' && a.scheduleId)
    .forEach((a) => updates.set(a.scheduleId!, { ...(updates.get(a.scheduleId!) || {}), ...a.payload }));

  const inRange = (e: ScheduleEvent) =>
    (!range?.startTime || e.endTime > range.startTime) && (!range?.endTime || e.startTime < range.endTime);

  const merged = list
    .filter((e) => !deleted.has(e._id))
    .map((e) => {
      const u = updates.get(e._id);
      if (!u) return e;
      const { recurrenceEditMode: _m, instanceDate: _d, force: _f, ...changes } = u;
      return { ...e, ...changes } as ScheduleEvent;
    });

  const pending = queue.filter((a) => a.type === 'create').map(pendingEventFrom).filter(inRange);
  return [...merged, ...pending];
};

let syncInFlight: Promise<number> | null = null;

/** HTTP statuses worth retrying later (network errors have no status). */
const isRetryable = (status?: number) => !status || status === 408 || status === 429 || status >= 500;

const runSync = async (): Promise<number> => {
  // Imported lazily: scheduleService imports this module too
  const { createSchedule, updateSchedule, deleteSchedule } = await import('./scheduleService');
  const queue = getOfflineQueue();
  if (queue.length === 0) return 0;

  let syncedCount = 0;
  const remainingQueue: OfflineAction[] = [];
  const failed: FailedOfflineAction[] = [];

  for (const item of queue) {
    try {
      if (item.type === 'create' && item.payload) {
        await createSchedule({ ...item.payload, clientId: item.clientId });
      } else if (item.type === 'update' && item.scheduleId && item.payload) {
        await updateSchedule(item.scheduleId, item.payload);
      } else if (item.type === 'delete' && item.scheduleId) {
        // Older queue entries have no deleteMode: for an occurrence id fall back to
        // the narrowest scope instead of letting the server delete the whole series
        const deleteMode = item.payload?.deleteMode ?? (item.scheduleId.includes('_') ? 'current' : undefined);
        await deleteSchedule(item.scheduleId, deleteMode);
      }
      syncedCount++;
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 404 && item.type === 'delete') {
        syncedCount++; // already gone on the server: nothing left to do
      } else if (isRetryable(status)) {
        remainingQueue.push(item);
      } else {
        // 409 conflict, 400 invalid, 403 no longer allowed… — retrying won't help (PWA-05)
        failed.push({ ...item, status, reason: err?.response?.data?.message || err?.message || 'Error', failedAt: Date.now() });
      }
    }
  }

  saveOfflineQueue(remainingQueue);
  if (failed.length > 0) {
    writeList(FAILED_KEY, [...getFailedOfflineActions(), ...failed]);
    message.warning(
      i18n.t('offline.syncFailed', {
        count: failed.length,
        items: failed.map((f) => f.payload?.title || f.scheduleId).join(', '),
      }),
      8
    );
    window.dispatchEvent(new CustomEvent('offline-sync-failed', { detail: failed }));
  }

  if (syncedCount > 0) {
    message.success(i18n.t('offline.syncSuccess', { count: syncedCount }));
  }
  if (syncedCount > 0 || failed.length > 0) {
    window.dispatchEvent(new Event('offline-sync-complete'));
  }

  return syncedCount;
};

/** Replays the queue. Concurrent callers share one run (PWA-04). */
export const syncOfflineQueue = (): Promise<number> => {
  if (!syncInFlight) {
    syncInFlight = runSync().finally(() => {
      syncInFlight = null;
    });
  }
  return syncInFlight;
};

// Automatically listen to online event
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    syncOfflineQueue();
  });
}
