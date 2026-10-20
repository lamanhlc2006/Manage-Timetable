import { describe, it, expect, vi } from 'vitest';
import { clearUserSessionData } from '../utils/sessionCleanup';

describe('clearUserSessionData (PWA-01)', () => {
  it('removes account data but keeps device preferences', () => {
    ['user', 'schedules_data', 'tags_data', 'offline_actions_queue'].forEach((k) => localStorage.setItem(k, 'x'));
    localStorage.setItem('theme', 'dark');
    localStorage.setItem('language', 'en');

    const postMessage = vi.fn();
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { controller: { postMessage } } });

    clearUserSessionData();

    expect(localStorage.getItem('user')).toBeNull();
    expect(localStorage.getItem('schedules_data')).toBeNull();
    expect(localStorage.getItem('offline_actions_queue')).toBeNull();
    expect(localStorage.getItem('theme')).toBe('dark');
    expect(localStorage.getItem('language')).toBe('en');
    expect(postMessage).toHaveBeenCalledWith({ type: 'CLEAR_API_CACHE' });
  });
});
