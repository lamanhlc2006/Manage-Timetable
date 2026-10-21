import axios from 'axios';
import { message } from 'antd';
import { disconnectSocket } from './socketService';
import { clearUserSessionData } from '../utils/sessionCleanup';

axios.defaults.withCredentials = true;

// Create axios instance pointing to proxy path /api
const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
});

// Add interceptor to automatically insert JWT token into headers if logged in
api.interceptors.request.use(
  (config) => {
    const userString = localStorage.getItem('user');
    if (userString) {
      try {
        const user = JSON.parse(userString);
        if (user && user.token) {
          config.headers.Authorization = `Bearer ${user.token}`;
        }
      } catch (error) {
        console.error('Error parsing user token', error);
      }
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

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

let refreshInFlight: Promise<string> | null = null;

/**
 * Gets a new access token from the refresh cookie. Concurrent callers (parallel 401s,
 * the socket) share ONE request: two refreshes with the same token look like token reuse
 * to the server. The new token is stored and announced so the socket can reconnect.
 */
export const refreshAccessToken = (): Promise<string> => {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const user = JSON.parse(localStorage.getItem('user') || 'null');
    if (!user) throw new Error('No user session available');
    // refreshToken is sent automatically via httpOnly cookie (withCredentials: true)
    const res = await axios.post('/api/auth/refresh', {}, { withCredentials: true });
    const newToken: string = res.data.token;
    user.token = newToken;
    localStorage.setItem('user', JSON.stringify(user));
    api.defaults.headers.common.Authorization = `Bearer ${newToken}`;
    window.dispatchEvent(new Event('auth:token-refreshed'));
    return newToken;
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
        const newToken = await refreshAccessToken();
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return api(originalRequest);
      } catch (refreshErr) {
        clearAuthAndRedirect();
        return Promise.reject(refreshErr);
      }
    } else if (error.response && error.response.status === 429) {
      message.warning(error.response.data?.message || 'Quá nhiều yêu cầu đến hệ thống. Vui lòng chờ giây lát!');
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
