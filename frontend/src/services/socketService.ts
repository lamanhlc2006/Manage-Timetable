/// <reference types="vite/client" />
import { io, Socket } from 'socket.io-client';

let socket: Socket | null = null;
// Set after an auth failure until the API layer reports a fresh access token
let waitingForToken = false;

/** Signed in? The credential itself is the httpOnly cookie, which JS can't (and needn't) read (AUTH-05). */
const hasSession = (): boolean => !!localStorage.getItem('user');

/** Same origin by default (Vite proxies /socket.io in dev); VITE_API_BASE_URL overrides. */
const socketUrl = (): string | undefined =>
  import.meta.env.VITE_API_BASE_URL ? import.meta.env.VITE_API_BASE_URL.replace(/\/api\/?$/, '') : undefined;

const isAuthError = (msg: string) =>
  msg.includes('Authentication error') || msg.includes('Invalid token') || msg.includes('Token missing') || msg.includes('jwt expired');

/**
 * One shared connection for the whole app (RT-01): an existing socket is reused
 * even while it is still connecting, instead of opening a second one.
 */
export const connectSocket = (): Socket | null => {
  if (!hasSession()) return null;

  if (socket) {
    if (!socket.connected && !socket.active && !waitingForToken) socket.connect();
    return socket;
  }

  const options = {
    // The accessToken cookie travels with the handshake; every reconnect sends the
    // current (refreshed) cookie (RT-02, AUTH-05)
    withCredentials: true,
    transports: ['websocket', 'polling'],
    autoConnect: true,
  };
  const url = socketUrl();
  socket = url ? io(url, options) : io(options);

  socket.on('connect_error', (err: any) => {
    const msg = err?.message || '';
    console.warn('Socket connection error:', msg || err);
    if (!isAuthError(msg) || waitingForToken) return;
    // Expired token: stop retrying with it and let the API layer refresh it (it owns the
    // refresh lock — two parallel refreshes would trip refresh-token reuse detection).
    // Listeners stay attached; we reconnect on 'auth:token-refreshed'.
    waitingForToken = true;
    socket?.disconnect();
    window.dispatchEvent(new Event('socket:auth-expired'));
  });

  // The server ends sockets when the password changes (AUTH-04). socket.io doesn't
  // reconnect after a server-side disconnect, so get a fresh token and come back.
  socket.on('disconnect', (reason: string) => {
    if (reason !== 'io server disconnect' || waitingForToken) return;
    waitingForToken = true;
    window.dispatchEvent(new Event('socket:auth-expired'));
  });

  return socket;
};

if (typeof window !== 'undefined') {
  window.addEventListener('auth:token-refreshed', () => {
    waitingForToken = false;
    if (socket && !socket.connected) socket.connect();
  });
}

export const disconnectSocket = () => {
  waitingForToken = false;
  if (socket) {
    socket.disconnect();
    socket = null;
  }
};

export const getSocket = (): Socket | null => {
  return socket;
};

export const subscribeToScheduleEvents = (callbacks: {
  onCreated?: (schedule: any) => void;
  onUpdated?: (schedule: any) => void;
  onDeleted?: (data: { id: string }) => void;
  /** Bulk change (import, template, Google sync, series split): refetch (RT-05) */
  onChanged?: (data: { reason: string; count?: number }) => void;
  onNotificationNew?: (notification: any) => void;
  onConnect?: () => void;
  onDisconnect?: () => void;
}) => {
  const s = connectSocket();
  if (!s) return () => {};

  if (callbacks.onCreated) s.on('schedule:created', callbacks.onCreated);
  if (callbacks.onUpdated) s.on('schedule:updated', callbacks.onUpdated);
  if (callbacks.onDeleted) s.on('schedule:deleted', callbacks.onDeleted);
  if (callbacks.onChanged) s.on('schedule:changed', callbacks.onChanged);
  if (callbacks.onNotificationNew) s.on('notification:new', callbacks.onNotificationNew);
  if (callbacks.onConnect) s.on('connect', callbacks.onConnect);
  if (callbacks.onDisconnect) s.on('disconnect', callbacks.onDisconnect);

  return () => {
    if (callbacks.onCreated) s.off('schedule:created', callbacks.onCreated);
    if (callbacks.onUpdated) s.off('schedule:updated', callbacks.onUpdated);
    if (callbacks.onDeleted) s.off('schedule:deleted', callbacks.onDeleted);
    if (callbacks.onChanged) s.off('schedule:changed', callbacks.onChanged);
    if (callbacks.onNotificationNew) s.off('notification:new', callbacks.onNotificationNew);
    if (callbacks.onConnect) s.off('connect', callbacks.onConnect);
    if (callbacks.onDisconnect) s.off('disconnect', callbacks.onDisconnect);
  };
};
