/**
 * Removes everything tied to the signed-in account from this device (PWA-01):
 * cached API responses in the service worker and per-user localStorage data.
 * Device preferences (theme, language) are kept.
 *
 * No imports on purpose: used by services/api.ts, which must not pull in other services.
 */
const USER_SCOPED_KEYS = [
  'user',
  'token',
  'offlineMode',
  'schedules_data',
  'categories_data',
  'tags_data',
  'notifications_data',
  'users_data',
  // Pending offline changes would otherwise be replayed with the next user's session
  'offline_actions_queue',
];

export const clearUserSessionData = (): void => {
  USER_SCOPED_KEYS.forEach((key) => {
    try {
      localStorage.removeItem(key);
    } catch {
      // storage unavailable — nothing to clear
    }
  });

  try {
    navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_API_CACHE' });
  } catch {
    // no service worker
  }
};
