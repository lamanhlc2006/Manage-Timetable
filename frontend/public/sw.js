// SW_VERSION and PRECACHE_ASSETS are filled in by the build (vite.config.ts swManifestPlugin):
// every deploy gets its own static cache, the previous one is deleted on activate (PWA-06).
const SW_VERSION = '__SW_VERSION__';
const PRECACHE_ASSETS = /*__PRECACHE_ASSETS__*/ [];

const STATIC_CACHE = `timetable-static-${SW_VERSION}`;
const API_CACHE_PREFIX = 'timetable-api-';

// Only these read endpoints are kept for offline viewing. Never auth, share links, feeds.
const CACHEABLE_API = [/^\/api\/schedules(\/search|\/upcoming)?$/, /^\/api\/categories$/, /^\/api\/tags$/, /^\/api\/notifications$/];

const APP_SHELL = ['/', '/index.html', '/manifest.json', '/favicon.svg', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png'];

/**
 * Whose cache an API response belongs to (PWA-01). The page sends its user id in
 * X-Client-User (the access token is an httpOnly cookie the SW can't read, AUTH-05).
 */
const getUserIdFromRequest = (request) => {
  const id = request.headers.get('X-Client-User');
  return id && /^[a-zA-Z0-9_-]{1,64}$/.test(id) ? id : null;
};

const offlineResponse = () =>
  new Response(JSON.stringify({ message: 'Bạn đang ngoại tuyến' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' },
  });

// Install: precache the app shell and this build's hashed assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll([...APP_SHELL, ...PRECACHE_ASSETS]))
  );
  self.skipWaiting();
});

// Activate: drop static caches of older builds (they grew with every deploy, PWA-06)
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) =>
      Promise.all(
        cacheNames.map((name) =>
          name !== STATIC_CACHE && !name.startsWith(API_CACHE_PREFIX) ? caches.delete(name) : null
        )
      )
    )
  );
  self.clients.claim();
});

const putInCache = (cacheName, request, response) => {
  if (response && response.status === 200) {
    const copy = response.clone();
    caches.open(cacheName).then((cache) => cache.put(request, copy));
  }
  return response;
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  let url;
  try {
    url = new URL(request.url);
  } catch (e) {
    return;
  }

  // Skip non-GET requests and unsupported protocols (e.g. chrome-extension://, devtools://)
  if (request.method !== 'GET' || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
    return;
  }

  // API Requests: network first. Only allow-listed reads of a logged-in user are cached,
  // each user in their own cache, so another account on this device never sees them (PWA-01).
  if (url.pathname.startsWith('/api/')) {
    const userId = getUserIdFromRequest(request);
    const cacheable = userId && CACHEABLE_API.some((re) => re.test(url.pathname));
    if (!cacheable) {
      event.respondWith(fetch(request).catch(offlineResponse));
      return;
    }
    const userCache = API_CACHE_PREFIX + userId;
    event.respondWith(
      fetch(request)
        .then((response) => putInCache(userCache, request, response))
        .catch(() =>
          caches.open(userCache)
            .then((cache) => cache.match(request))
            .then((cachedResponse) => cachedResponse || offlineResponse())
        )
    );
    return;
  }

  // Page navigations: network first so a deploy shows up immediately; offline, any
  // route (/dashboard, /groups…) falls back to the cached app shell (PWA-06, PWA-07)
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => putInCache(STATIC_CACHE, '/index.html', response))
        .catch(() =>
          caches.open(STATIC_CACHE)
            .then((cache) => cache.match('/index.html'))
            .then((cached) => cached || offlineResponse())
        )
    );
    return;
  }

  // Hashed build assets never change: cache first
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(STATIC_CACHE)
        .then((cache) => cache.match(request))
        .then((cached) => cached || fetch(request).then((response) => putInCache(STATIC_CACHE, request, response)))
        .catch(offlineResponse)
    );
    return;
  }

  // Other static files: stale-while-revalidate, always resolving to a Response (PWA-07)
  event.respondWith(
    caches.open(STATIC_CACHE)
      .then((cache) => cache.match(request))
      .then((cached) => {
        const network = fetch(request)
          .then((response) => putInCache(STATIC_CACHE, request, response))
          .catch(() => cached || offlineResponse());
        return cached || network;
      })
  );
});

// Page → SW messages
self.addEventListener('message', (event) => {
  // Sent on logout / session expiry: drop every user's cached API data
  if (event.data && event.data.type === 'CLEAR_API_CACHE') {
    event.waitUntil(
      caches.keys().then((names) =>
        Promise.all(names.filter((n) => n.startsWith(API_CACHE_PREFIX)).map((n) => caches.delete(n)))
      )
    );
  }
});

// Web Push Notification Listener
self.addEventListener('push', (event) => {
  let data = { title: 'Timetable Notification', body: 'Bạn có lịch trình mới!' };
  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      data.body = event.data.text();
    }
  }

  const options = {
    body: data.body || 'Nhắc nhở sự kiện thời gian biểu',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    vibrate: [100, 50, 100],
    data: data.url || '/',
  };

  event.waitUntil(self.registration.showNotification(data.title, options));
});

// Notification Click Listener: reuse an open tab of the app and navigate it
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data || '/', self.location.origin);

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (new URL(client.url).origin === target.origin && 'focus' in client) {
          return client.focus().then((c) => (c && 'navigate' in c ? c.navigate(target.href) : c));
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(target.href);
      }
    })
  );
});

// Background Sync Listener
self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-schedules') {
    event.waitUntil(
      self.clients.matchAll().then((clients) => {
        clients.forEach((client) => {
          client.postMessage({ type: 'TRIGGER_OFFLINE_SYNC' });
        });
      })
    );
  }
});
