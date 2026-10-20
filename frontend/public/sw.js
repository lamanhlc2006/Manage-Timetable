// v2: API responses moved out of this cache into per-user caches (PWA-01);
// bumping the name makes `activate` drop the old shared cache.
const CACHE_NAME = 'timetable-v2';
const API_CACHE_PREFIX = 'timetable-api-';

// Only these read endpoints are kept for offline viewing. Never auth, share links, feeds.
const CACHEABLE_API = [/^\/api\/schedules(\/search|\/upcoming)?$/, /^\/api\/categories$/, /^\/api\/tags$/, /^\/api\/notifications$/];

/** User id from the request's Bearer JWT (payload `{ id }`), or null when anonymous. */
const getUserIdFromRequest = (request) => {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    return json && json.id ? String(json.id) : null;
  } catch (e) {
    return null;
  }
};

const offlineResponse = () =>
  new Response(JSON.stringify({ message: 'Bạn đang ngoại tuyến' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' },
  });
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/favicon.svg',
];

// Install Event - Pre-cache essential static assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS);
    })
  );
  self.skipWaiting();
});

// Activate Event - Clean old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((name) => {
          if (name !== CACHE_NAME && !name.startsWith(API_CACHE_PREFIX)) {
            return caches.delete(name);
          }
          return null;
        })
      );
    })
  );
  self.clients.claim();
});

// Fetch Event - Caching strategies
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
        .then((response) => {
          if (response.status === 200) {
            const responseClone = response.clone();
            caches.open(userCache).then((cache) => cache.put(request, responseClone));
          }
          return response;
        })
        .catch(() =>
          caches.open(userCache)
            .then((cache) => cache.match(request))
            .then((cachedResponse) => cachedResponse || offlineResponse())
        )
    );
    return;
  }

  // Static Assets & Navigation Strategy: Stale-While-Revalidate
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (networkResponse.status === 200) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, responseClone));
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      return cachedResponse || fetchPromise;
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
    icon: '/favicon.svg',
    badge: '/favicon.svg',
    vibrate: [100, 50, 100],
    data: data.url || '/',
  };

  event.waitUntil(self.registration.showNotification(data.title, options));
});

// Notification Click Listener
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const urlToOpen = event.notification.data || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url === urlToOpen && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(urlToOpen);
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
