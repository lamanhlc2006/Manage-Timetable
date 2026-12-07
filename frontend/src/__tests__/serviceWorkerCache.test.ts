/**
 * PWA-01: the service worker must keep each user's API data apart, never cache
 * anonymous/share/auth responses, and drop everything on CLEAR_API_CACHE.
 * PWA-06/07: per-build static cache, old builds dropped, deep links work offline.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const swSource = readFileSync(resolve(__dirname, '../../public/sw.js'), 'utf-8');


class FakeCache {
  store = new Map<string, Response>();
  async put(req: Request, res: Response) { this.store.set(req.url, res); }
  async match(req: Request) { return this.store.get(req.url)?.clone(); }
  async addAll() {}
}

const setup = () => {
  const handlers: Record<string, (e: any) => void> = {};
  const cacheMap = new Map<string, FakeCache>();
  const caches = {
    open: async (name: string) => {
      if (!cacheMap.has(name)) cacheMap.set(name, new FakeCache());
      return cacheMap.get(name)!;
    },
    keys: async () => [...cacheMap.keys()],
    delete: async (name: string) => cacheMap.delete(name),
    match: async () => undefined,
  };
  let online = true;
  const fetchStub = async (req: Request) => {
    if (!online) throw new TypeError('offline');
    return new Response(JSON.stringify({ url: req.url }), { status: 200 });
  };
  const self = {
    addEventListener: (type: string, fn: any) => { handlers[type] = fn; },
    skipWaiting: () => {},
    clients: { claim: () => {} },
  };
  // eslint-disable-next-line no-new-func
  new Function('self', 'caches', 'fetch', 'clients', swSource)(self, caches, fetchStub, {});

  const request = async (path: string, userId?: string) => {
    const headers: Record<string, string> = userId ? { 'X-Client-User': userId } : {};
    const req = new Request(`http://localhost${path}`, { headers });
    let responded: Promise<Response> | undefined;
    handlers.fetch({ request: req, respondWith: (p: Promise<Response>) => { responded = p; } });
    const res = await responded!;
    await new Promise((r) => setTimeout(r, 0)); // let cache.put settle
    return res;
  };
  const message = async (data: any) => {
    let pending: Promise<unknown> | undefined;
    handlers.message({ data, waitUntil: (p: Promise<unknown>) => { pending = p; } });
    await pending;
  };
  const navigate = async (path: string) => {
    const req = new Request(`http://localhost${path}`);
    Object.defineProperty(req, 'mode', { value: 'navigate' });
    let responded: Promise<Response> | undefined;
    handlers.fetch({ request: req, respondWith: (p: Promise<Response>) => { responded = p; } });
    const res = await responded!;
    await new Promise((r) => setTimeout(r, 0));
    return res;
  };
  const activate = async () => {
    let pending: Promise<unknown> | undefined;
    handlers.activate({ waitUntil: (p: Promise<unknown>) => { pending = p; } });
    await pending;
  };
  return { request, message, navigate, activate, cacheMap, goOffline: () => { online = false; } };
};

describe('service worker API cache (PWA-01)', () => {
  let sw: ReturnType<typeof setup>;
  beforeEach(() => { sw = setup(); });

  it('caches a user\'s schedules in that user\'s own cache', async () => {
    await sw.request('/api/schedules/search?x=1', 'userA');
    expect([...sw.cacheMap.keys()]).toEqual(['timetable-api-userA']);
  });

  it('another user offline never gets the previous user\'s data', async () => {
    await sw.request('/api/schedules/search?x=1', 'userA');
    sw.goOffline();
    const resB = await sw.request('/api/schedules/search?x=1', 'userB');
    expect(resB.status).toBe(503);
    const resA = await sw.request('/api/schedules/search?x=1', 'userA');
    expect(resA.status).toBe(200);
  });

  it('does not cache anonymous, share or auth responses', async () => {
    await sw.request('/api/share/abc');
    await sw.request('/api/auth/me', 'userA');
    await sw.request('/api/schedules', undefined);
    expect(sw.cacheMap.size).toBe(0);
  });

  it('CLEAR_API_CACHE drops every user\'s cache', async () => {
    await sw.request('/api/tags', 'userA');
    await sw.request('/api/tags', 'userB');
    await sw.message({ type: 'CLEAR_API_CACHE' });
    expect([...sw.cacheMap.keys()].filter((k) => k.startsWith('timetable-api-'))).toEqual([]);
  });
});

describe('service worker static caching (PWA-06, PWA-07)', () => {
  it('serves the cached app shell for any route while offline', async () => {
    const sw = setup();
    await sw.navigate('/dashboard'); // online: stored as /index.html
    sw.goOffline();
    const res = await sw.navigate('/groups');
    expect(res).toBeInstanceOf(Response);
    expect(res.status).toBe(200);
  });

  it('drops static caches of previous builds on activate, keeps API caches', async () => {
    const sw = setup();
    await sw.request('/api/tags', 'userA');
    sw.cacheMap.set('timetable-v2', {} as any);
    sw.cacheMap.set('timetable-static-old', {} as any);
    await sw.activate();
    const keys = [...sw.cacheMap.keys()];
    expect(keys).not.toContain('timetable-v2');
    expect(keys).not.toContain('timetable-static-old');
    expect(keys).toContain('timetable-api-userA');
  });
});
