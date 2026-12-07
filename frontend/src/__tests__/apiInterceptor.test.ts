import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import axios from 'axios';
import { message } from 'antd';
import api from '../services/api';
import * as socketService from '../services/socketService';

describe('api interceptors (AUTH-03 / AUTH-05 / PWA-01)', () => {
  const originalAdapter = api.defaults.adapter;
  const originalLocation = window.location;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    localStorage.setItem('user', JSON.stringify({ _id: 'user-42', username: 'lan' }));
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { pathname: '/dashboard', href: 'http://localhost/dashboard' },
    });
  });

  afterEach(() => {
    api.defaults.adapter = originalAdapter;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    });
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('attaches X-Client-User header from cached user and ignores malformed JSON', async () => {
    const capturedHeaders: Record<string, unknown>[] = [];
    api.defaults.adapter = vi.fn(async (config) => {
      capturedHeaders.push({ ...(config.headers as Record<string, unknown>) });
      return { data: { ok: true }, status: 200, statusText: 'OK', headers: {}, config };
    });

    await api.get('/schedules');
    expect(capturedHeaders[0]['X-Client-User']).toBe('user-42');

    localStorage.setItem('user', '{broken-json');
    await api.get('/schedules');
    expect(capturedHeaders[1]['X-Client-User']).toBeUndefined();
  });

  it('refreshes once and retries the original request on 401', async () => {
    const refreshSpy = vi.spyOn(axios, 'post').mockResolvedValue({ data: { refreshed: true } } as any);
    let callCount = 0;

    api.defaults.adapter = vi.fn(async (config) => {
      callCount++;
      if (callCount === 1) {
        throw Object.assign(new Error('Unauthorized'), {
          isAxiosError: true,
          response: { status: 401, data: { message: 'Expired' } },
          config,
        });
      }
      return { data: { items: ['ok'] }, status: 200, statusText: 'OK', headers: {}, config };
    });

    const res = await api.get('/schedules');
    expect(res.data).toEqual({ items: ['ok'] });
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(refreshSpy).toHaveBeenCalledWith('/api/auth/refresh', {}, { withCredentials: true });
    expect(callCount).toBe(2);
  });

  it('does not refresh or clear session on 401 from /auth/login or /auth/register', async () => {
    const refreshSpy = vi.spyOn(axios, 'post');
    const disconnectSpy = vi.spyOn(socketService, 'disconnectSocket');

    api.defaults.adapter = vi.fn(async (config) => {
      throw Object.assign(new Error('Invalid credentials'), {
        isAxiosError: true,
        response: { status: 401, data: { message: 'Wrong password' } },
        config,
      });
    });

    await expect(api.post('/auth/login', {})).rejects.toThrow('Invalid credentials');
    await expect(api.post('/auth/register', {})).rejects.toThrow('Invalid credentials');

    expect(refreshSpy).not.toHaveBeenCalled();
    expect(disconnectSpy).not.toHaveBeenCalled();
    expect(localStorage.getItem('user')).not.toBeNull();
  });

  it('clears session, disconnects socket, notifies app, and redirects to /login when refresh fails', async () => {
    vi.spyOn(axios, 'post').mockRejectedValue(new Error('Refresh expired'));
    const disconnectSpy = vi.spyOn(socketService, 'disconnectSocket').mockImplementation(() => {});
    const unauthorizedListener = vi.fn();
    window.addEventListener('auth:unauthorized', unauthorizedListener);

    api.defaults.adapter = vi.fn(async (config) => {
      throw Object.assign(new Error('Unauthorized'), {
        isAxiosError: true,
        response: { status: 401, data: {} },
        config,
      });
    });

    await expect(api.get('/schedules')).rejects.toThrow('Refresh expired');

    expect(localStorage.getItem('user')).toBeNull();
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
    expect(unauthorizedListener).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(150);
    expect(window.location.href).toBe('/login');

    // Allow the internal 2000ms reset guard to clear before subsequent tests
    vi.advanceTimersByTime(2000);
    window.removeEventListener('auth:unauthorized', unauthorizedListener);
  });

  it('shows rate limit warning on 429 responses', async () => {
    const warnSpy = vi.spyOn(message, 'warning').mockImplementation((() => {}) as any);

    api.defaults.adapter = vi.fn(async (config) => {
      throw Object.assign(new Error('Too Many Requests'), {
        isAxiosError: true,
        response: { status: 429, data: { message: 'Quá nhiều yêu cầu' } },
        config,
      });
    });

    await expect(api.get('/schedules')).rejects.toThrow('Too Many Requests');
    expect(warnSpy).toHaveBeenCalledWith('Quá nhiều yêu cầu');
  });

  it('logs out with accountLocked message on 403 ACCOUNT_LOCKED outside /auth/login (AUTH-12)', async () => {
    const errSpy = vi.spyOn(message, 'error').mockImplementation((() => {}) as any);
    const disconnectSpy = vi.spyOn(socketService, 'disconnectSocket').mockImplementation(() => {});
    const unauthorizedListener = vi.fn();
    window.addEventListener('auth:unauthorized', unauthorizedListener);

    api.defaults.adapter = vi.fn(async (config) => {
      throw Object.assign(new Error('Forbidden'), {
        isAxiosError: true,
        response: { status: 403, data: { code: 'ACCOUNT_LOCKED', message: 'Locked' } },
        config,
      });
    });

    await expect(api.get('/schedules')).rejects.toThrow('Forbidden');

    expect(errSpy).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('user')).toBeNull();
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
    expect(unauthorizedListener).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(150);
    expect(window.location.href).toBe('/login');
    vi.advanceTimersByTime(2000);
    window.removeEventListener('auth:unauthorized', unauthorizedListener);
  });

  it('does not redirect on 403 ACCOUNT_LOCKED from /auth/login or non-lock 403s (AUTH-12)', async () => {
    const errSpy = vi.spyOn(message, 'error').mockImplementation((() => {}) as any);
    const disconnectSpy = vi.spyOn(socketService, 'disconnectSocket').mockImplementation(() => {});

    api.defaults.adapter = vi.fn(async (config) => {
      const code = config.url?.includes('/auth/login') ? 'ACCOUNT_LOCKED' : 'PASSWORD_REQUIRED';
      throw Object.assign(new Error('Forbidden'), {
        isAxiosError: true,
        response: { status: 403, data: { code } },
        config,
      });
    });

    await expect(api.post('/auth/login', {})).rejects.toThrow('Forbidden');
    await expect(api.get('/share/tok1')).rejects.toThrow('Forbidden');

    expect(errSpy).not.toHaveBeenCalled();
    expect(disconnectSpy).not.toHaveBeenCalled();
    expect(localStorage.getItem('user')).not.toBeNull();
  });
});
