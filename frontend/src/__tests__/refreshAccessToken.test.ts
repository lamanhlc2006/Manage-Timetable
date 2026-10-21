import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';
import { refreshAccessToken } from '../services/api';

describe('refreshAccessToken (AUTH-03 / RT-02)', () => {
  beforeEach(() => {
    localStorage.setItem('user', JSON.stringify({ _id: 'u1', token: 'old' }));
  });

  it('concurrent callers share ONE refresh request and get the same token', async () => {
    let resolve!: (v: any) => void;
    const post = vi.spyOn(axios, 'post').mockReturnValue(new Promise((r) => { resolve = r; }) as any);
    const announced = vi.fn();
    window.addEventListener('auth:token-refreshed', announced);

    const a = refreshAccessToken(); // e.g. a 401 retry
    const b = refreshAccessToken(); // e.g. the socket
    resolve({ data: { token: 'new' } });

    expect(await a).toBe('new');
    expect(await b).toBe('new');
    expect(post).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem('user')!).token).toBe('new');
    expect(announced).toHaveBeenCalledTimes(1);
    window.removeEventListener('auth:token-refreshed', announced);
    post.mockRestore();
  });

  it('a later call starts a new refresh once the previous one finished', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { token: 't' } } as any);
    await refreshAccessToken();
    await refreshAccessToken();
    expect(post).toHaveBeenCalledTimes(2);
    post.mockRestore();
  });
});
