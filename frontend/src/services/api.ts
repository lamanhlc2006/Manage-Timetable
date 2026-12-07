import axios from 'axios';
import { message } from 'antd';
import { disconnectSocket } from './socketService';
import { clearUserSessionData } from '../utils/sessionCleanup';
import i18n from '../i18n';

axios.defaults.withCredentials = true;

// Create axios instance pointing to proxy path /api
const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
});

// AUTH-05: the access token lives only in the httpOnly cookie (sent automatically with
// withCredentials). Older sessions may still have a token cached in localStorage — drop it.
try {
  const cached = JSON.parse(localStorage.getItem('user') || 'null');
  if (cached && 'token' in cached) {
    delete cached.token;
    localStorage.setItem('user', JSON.stringify(cached));
  }
} catch {
  // ignore malformed cache
}

// Tells the service worker whose cache an API response belongs to (PWA-01). Not a
// credential — the server authenticates with the cookie; this only keeps one account's
// offline copy away from another account on the same device.
api.interceptors.request.use((config) => {
  try {
    const id = JSON.parse(localStorage.getItem('user') || 'null')?._id;
    if (id) config.headers['X-Client-User'] = String(id);
  } catch {
    // ignore malformed cache
  }
  return config;
});

let isRedirecting = false;

let isAuthCleared = false;

/**
 * Clears authentication state from localStorage, disconnects socket,
 * notifies app listeners and redirects user to /login page.
 */
export const clearAuthAndRedirect = () => {
  // Prevent multiple simultaneous auth clears (race condition from parallel 401s)
  if (isAuthCleared) return;
  isAuthCleared = true;

  clearUserSessionData();

  try {
    disconnectSocket();
  } catch (e) {
    // Ignore socket error during logout cleanup
  }

  window.dispatchEvent(new CustomEvent('auth:unauthorized'));

  if (!isRedirecting && window.location.pathname !== '/login') {
    isRedirecting = true;
    // Small delay to let pending promises settle before hard redirect
    setTimeout(() => {
      window.location.href = '/login';
    }, 100);
  }

  // Reset flag after redirect completes
  setTimeout(() => {
    isAuthCleared = false;
    isRedirecting = false;
  }, 2000);
};

let refreshInFlight: Promise<void> | null = null;

/**
 * Gets a new access-token cookie from the refresh cookie. Concurrent callers (parallel
 * 401s, the socket) share ONE request: two refreshes with the same token look like token
 * reuse to the server. Announced so the socket can reconnect with the new cookie.
 */
export const refreshAccessToken = (): Promise<void> => {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const user = JSON.parse(localStorage.getItem('user') || 'null');
    if (!user) throw new Error('No user session available');
    // refreshToken is sent automatically via httpOnly cookie (withCredentials: true)
    await axios.post('/api/auth/refresh', {}, { withCredentials: true });
    window.dispatchEvent(new Event('auth:token-refreshed'));
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
};

// Response interceptor to gracefully catch 401 & 429 errors and handle Refresh Token Rotation
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (error.response && error.response.status === 401) {
      // 1. Skip redirect for login & register endpoints (user entering wrong credentials)
      if (
        originalRequest?.url?.includes('/auth/login') ||
        originalRequest?.url?.includes('/auth/register')
      ) {
        return Promise.reject(error);
      }

      // 2. If refresh endpoint failed with 401 or retry already failed, clear auth & redirect
      if (originalRequest?.url?.includes('/auth/refresh') || originalRequest?._retry) {
        clearAuthAndRedirect();
        return Promise.reject(error);
      }

      if (!originalRequest) {
        clearAuthAndRedirect();
        return Promise.reject(error);
      }

      originalRequest._retry = true;

      try {
        await refreshAccessToken();
        return api(originalRequest);
      } catch (refreshErr) {
        if ((refreshErr as any)?.response?.status === 403 && (refreshErr as any)?.response?.data?.code === 'ACCOUNT_LOCKED') {
          message.error(i18n.t('auth.accountLocked'));
        }
        clearAuthAndRedirect();
        return Promise.reject(refreshErr);
      }
    } else if (error.response && error.response.status === 403 && error.response.data?.code === 'ACCOUNT_LOCKED') {
      if (!originalRequest?.url?.includes('/auth/login')) {
        message.error(i18n.t('auth.accountLocked'));
        clearAuthAndRedirect();
      }
    } else if (error.response && error.response.status === 429) {
      message.warning(error.response.data?.message || i18n.t('common.rateLimited'));
    }
    return Promise.reject(error);
  }
);

// The socket can't refresh by itself (it would race the interceptor); it asks us and
// reconnects on 'auth:token-refreshed'. A failed refresh means the session is over.
if (typeof window !== 'undefined') {
  window.addEventListener('socket:auth-expired', () => {
    refreshAccessToken().catch(() => clearAuthAndRedirect());
  });
}

export default api;
