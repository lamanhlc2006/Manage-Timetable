import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';
import { refreshAccessToken } from '../services/api';

describe('refreshAccessToken (AUTH-03 / RT-02 / AUTH-05)', () => {
  beforeEach(() => {
    localStorage.setItem('user', JSON.stringify({ _id: 'u1' }));
  });

  it('concurrent callers share ONE refresh request', async () => {
    let resolve!: (v: any) => void;
    const post = vi.spyOn(axios, 'post').mockReturnValue(new Promise((r) => { resolve = r; }) as any);
    const announced = vi.fn();
    window.addEventListener('auth:token-refreshed', announced);

    const a = refreshAccessToken(); // e.g. a 401 retry
    const b = refreshAccessToken(); // e.g. the socket
    resolve({ data: { refreshed: true } });
    await Promise.all([a, b]);

    expect(post).toHaveBeenCalledTimes(1);
    expect(announced).toHaveBeenCalledTimes(1);
    window.removeEventListener('auth:token-refreshed', announced);
    post.mockRestore();
  });

  it('never stores an access token in localStorage (AUTH-05)', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { refreshed: true } } as any);
    await refreshAccessToken();
    expect(JSON.parse(localStorage.getItem('user')!).token).toBeUndefined();
    post.mockRestore();
  });

  it('a later call starts a new refresh once the previous one finished', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} } as any);
    await refreshAccessToken();
    await refreshAccessToken();
    expect(post).toHaveBeenCalledTimes(2);
    post.mockRestore();
  });
});
