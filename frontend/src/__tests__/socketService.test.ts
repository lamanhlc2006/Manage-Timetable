import { describe, it, expect, vi, beforeEach } from 'vitest';

const handlers: Record<string, (arg: any) => void> = {};
const fakeSocket = {
  connected: false,
  active: true,
  on: vi.fn((event: string, fn: any) => { handlers[event] = fn; }),
  off: vi.fn(),
  connect: vi.fn(),
  disconnect: vi.fn(),
};
const ioMock = vi.fn((..._args: any[]) => fakeSocket);
vi.mock('socket.io-client', () => ({ io: (...args: any[]) => ioMock(...args) }));

import { connectSocket, disconnectSocket, subscribeToScheduleEvents } from '../services/socketService';

const authOptions = () => {
  const call = ioMock.mock.calls[0];
  return (typeof call[0] === 'string' ? call[1] : call[0]) as any;
};

describe('socketService (RT-01, RT-02, AUTH-05)', () => {
  beforeEach(() => {
    disconnectSocket();
    ioMock.mockClear();
    fakeSocket.connect.mockClear();
    fakeSocket.disconnect.mockClear();
    localStorage.setItem('user', JSON.stringify({ _id: 'u1' }));
  });

  it('two subscribers in the same tick share one connection', () => {
    subscribeToScheduleEvents({ onCreated: () => {} }); // CommonLayout
    subscribeToScheduleEvents({ onUpdated: () => {} }); // Dashboard
    expect(ioMock).toHaveBeenCalledTimes(1);
  });

  it('authenticates with the httpOnly cookie, never a JS-held token (AUTH-05)', () => {
    connectSocket();
    expect(authOptions().withCredentials).toBe(true);
    expect(authOptions().auth).toBeUndefined();
  });

  it('does not connect without a session', () => {
    localStorage.removeItem('user');
    expect(connectSocket()).toBeNull();
    expect(ioMock).not.toHaveBeenCalled();
  });

  it('on an expired token: pauses, asks the API layer to refresh, reconnects afterwards', () => {
    const expired = vi.fn();
    window.addEventListener('socket:auth-expired', expired);
    connectSocket();

    handlers.connect_error({ message: 'Authentication error: Invalid token' });
    expect(fakeSocket.disconnect).toHaveBeenCalled();
    expect(expired).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event('auth:token-refreshed'));
    expect(fakeSocket.connect).toHaveBeenCalled();
    window.removeEventListener('socket:auth-expired', expired);
  });

  it('connects to the same origin unless VITE_API_BASE_URL is set', () => {
    connectSocket();
    expect(typeof ioMock.mock.calls[0][0]).not.toBe('string');
  });
});
