import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../services/scheduleService', () => ({
  createSchedule: vi.fn(),
  updateSchedule: vi.fn(),
  deleteSchedule: vi.fn().mockResolvedValue({}),
}));
vi.mock('antd', () => ({ message: { success: vi.fn(), warning: vi.fn() } }));

import { deleteSchedule, createSchedule, updateSchedule } from '../services/scheduleService';
import {
  addOfflineAction, syncOfflineQueue, getOfflineQueue, queueCreate, queueUpdate, queueDelete,
  mergePendingChanges, getFailedOfflineActions, clearFailedOfflineActions,
} from '../services/offlineSync';

describe('offline delete keeps its scope (PWA-02)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(deleteSchedule).mockClear();
  });

  it('replays the deleteMode that was chosen offline', async () => {
    addOfflineAction({ type: 'delete', scheduleId: 'abc_1700000000000', payload: { deleteMode: 'current' } });
    await syncOfflineQueue();
    expect(deleteSchedule).toHaveBeenCalledWith('abc_1700000000000', 'current');
    expect(getOfflineQueue()).toHaveLength(0);
  });

  it('legacy entry for an occurrence without mode → only that occurrence, never the series', async () => {
    addOfflineAction({ type: 'delete', scheduleId: 'abc_1700000000000' });
    await syncOfflineQueue();
    expect(deleteSchedule).toHaveBeenCalledWith('abc_1700000000000', 'current');
  });

  it('plain event without mode is deleted as before', async () => {
    addOfflineAction({ type: 'delete', scheduleId: 'abc' });
    await syncOfflineQueue();
    expect(deleteSchedule).toHaveBeenCalledWith('abc', undefined);
  });
});

describe('events created offline (PWA-03)', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('user', JSON.stringify({ _id: 'u1', username: 'lan' }));
  });

  const payload = {
    title: 'Học nhóm', startTime: '2026-11-16T02:00:00.000Z', endTime: '2026-11-16T03:00:00.000Z',
    category: 'Học tập', tags: ['toán'], recurrence: { type: 'weekly' as const, interval: 1, daysOfWeek: [1] },
  };

  it('keeps the full payload and shows up in the calendar before syncing', () => {
    const ev = queueCreate(payload);
    expect(ev._id.startsWith('offline-')).toBe(true);
    expect(getOfflineQueue()[0].payload).toMatchObject({ category: 'Học tập', tags: ['toán'], recurrence: { type: 'weekly' } });
    const shown = mergePendingChanges([], { startTime: '2026-11-16T00:00:00.000Z', endTime: '2026-11-17T00:00:00.000Z' });
    expect(shown.map((e) => e.title)).toEqual(['Học nhóm']);
  });

  it('editing an unsynced event rewrites its queued create', () => {
    const ev = queueCreate(payload);
    queueUpdate(ev._id, { title: 'Học nhóm (dời)' });
    const queue = getOfflineQueue();
    expect(queue).toHaveLength(1);
    expect(queue[0].payload.title).toBe('Học nhóm (dời)');
  });

  it('deleting an unsynced event drops it from the queue', () => {
    const ev = queueCreate(payload);
    queueDelete(ev._id);
    expect(getOfflineQueue()).toHaveLength(0);
  });

  it('hides events deleted offline from the server list', () => {
    queueDelete('abc', 'all');
    const shown = mergePendingChanges([{ _id: 'abc', title: 'x', startTime: '', endTime: '' } as any]);
    expect(shown).toHaveLength(0);
  });
});

describe('sync robustness (PWA-04, PWA-05)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(createSchedule).mockReset();
  });

  it('runs once when online + SW message fire together, sending the idempotency key', async () => {
    vi.mocked(createSchedule).mockResolvedValue({} as any);
    queueCreate({ title: 'a', startTime: '2026-11-16T02:00:00.000Z', endTime: '2026-11-16T03:00:00.000Z' });
    await Promise.all([syncOfflineQueue(), syncOfflineQueue()]);
    expect(createSchedule).toHaveBeenCalledTimes(1);
    expect(vi.mocked(createSchedule).mock.calls[0][0]).toHaveProperty('clientId');
  });

  it('a 409 leaves the queue and is reported instead of retrying forever', async () => {
    vi.mocked(createSchedule).mockRejectedValue({ response: { status: 409, data: { message: 'trùng' } } });
    queueCreate({ title: 'Họp', startTime: '2026-11-16T02:00:00.000Z', endTime: '2026-11-16T03:00:00.000Z' });
    await syncOfflineQueue();
    expect(getOfflineQueue()).toHaveLength(0);
    expect(getFailedOfflineActions()).toHaveLength(1);
    expect(getFailedOfflineActions()[0].status).toBe(409);
  });

  it('network errors stay queued for the next try', async () => {
    vi.mocked(createSchedule).mockRejectedValue(new Error('Network Error'));
    queueCreate({ title: 'a', startTime: '2026-11-16T02:00:00.000Z', endTime: '2026-11-16T03:00:00.000Z' });
    await syncOfflineQueue();
    expect(getOfflineQueue()).toHaveLength(1);
  });

  it('merges and replays queued updates, treats 404 delete as synced, and retries 500 errors', async () => {
    vi.mocked(updateSchedule).mockResolvedValue({} as any);
    queueUpdate('srv-1', { title: 'Đã sửa offline', recurrenceEditMode: 'all' });

    const merged = mergePendingChanges([
      { _id: 'srv-1', title: 'Cũ', startTime: '2026-11-16T02:00:00.000Z', endTime: '2026-11-16T03:00:00.000Z' } as any,
    ]);
    expect(merged[0].title).toBe('Đã sửa offline');

    vi.mocked(deleteSchedule).mockRejectedValueOnce({ response: { status: 404 } });
    queueDelete('gone-1', 'all');

    vi.mocked(createSchedule).mockRejectedValueOnce({ response: { status: 500 } });
    queueCreate({ title: 'Retry me', startTime: '2026-11-16T04:00:00.000Z', endTime: '2026-11-16T05:00:00.000Z' });

    const synced = await syncOfflineQueue();
    expect(updateSchedule).toHaveBeenCalledWith('srv-1', { title: 'Đã sửa offline', recurrenceEditMode: 'all' });
    expect(synced).toBe(2);
    expect(getOfflineQueue()).toHaveLength(1);
    expect(getOfflineQueue()[0].payload.title).toBe('Retry me');

    vi.mocked(createSchedule).mockRejectedValueOnce({ response: { status: 400, data: { message: 'Bad' } } });
    await syncOfflineQueue();
    expect(getFailedOfflineActions()).toHaveLength(1);
    clearFailedOfflineActions();
    expect(getFailedOfflineActions()).toHaveLength(0);
  });
});
