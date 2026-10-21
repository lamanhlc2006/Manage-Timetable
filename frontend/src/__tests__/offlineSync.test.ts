import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../services/scheduleService', () => ({
  createSchedule: vi.fn(),
  updateSchedule: vi.fn(),
  deleteSchedule: vi.fn().mockResolvedValue({}),
}));
vi.mock('antd', () => ({ message: { success: vi.fn() } }));

import { deleteSchedule } from '../services/scheduleService';
import { addOfflineAction, syncOfflineQueue, getOfflineQueue } from '../services/offlineSync';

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
