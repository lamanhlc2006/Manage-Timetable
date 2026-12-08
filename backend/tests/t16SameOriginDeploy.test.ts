jest.mock('../src/services/googleCalendarService', () => ({
  getGoogleAuthUrl: jest.fn(() => 'https://accounts.google.com/o/oauth2/auth?state=mock'),
  handleGoogleOAuthCallback: jest.fn(),
  syncGoogleCalendar2Way: jest.fn(),
}));

import fs from 'fs';
import os from 'os';
import path from 'path';
import { IncomingMessage } from 'http';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app';
import { validateEnv } from '../src/config/env';
import { getCookieSecurityOptions } from '../src/utils/cookies';
import { isOriginAllowed } from '../src/utils/cors';
import { User } from '../src/models/User';
import { createOAuthState, OAUTH_NONCE_COOKIE } from '../src/utils/oauthState';

let memoryServer: MongoMemoryServer | null = null;
jest.setTimeout(120000);

describe('T16 Same-Origin Deploy & Hardening', () => {
  const savedEnv = { ...process.env };
  let tempDistDir: string;

  beforeAll(async () => {
    process.env.JWT_SECRET = 't16-test-jwt-secret-value';
    process.env.JWT_REFRESH_SECRET = 't16-test-refresh-secret-value';

    let uri = process.env.MONGO_TEST_URI;
    if (!uri) {
      memoryServer = await MongoMemoryServer.create();
      uri = memoryServer.getUri('manage-timetable-t16-test');
    }
    await mongoose.connect(uri);

    tempDistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'timetable-dist-'));
    fs.mkdirSync(path.join(tempDistDir, 'assets'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDistDir, 'index.html'),
      '<!doctype html><html><body><div id="root">SPA</div></body></html>'
    );
    fs.writeFileSync(path.join(tempDistDir, 'sw.js'), 'self.addEventListener("fetch", () => {});');
    fs.writeFileSync(path.join(tempDistDir, 'manifest.json'), '{"name":"Timetable"}');
    fs.writeFileSync(path.join(tempDistDir, 'assets', 'index-abc123.js'), 'console.log("ok");');
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    process.env.JWT_SECRET = 't16-test-jwt-secret-value';
    process.env.JWT_REFRESH_SECRET = 't16-test-refresh-secret-value';
  });

  afterAll(async () => {
    process.env = { ...savedEnv };
    await mongoose.connection.close();
    if (memoryServer) await memoryServer.stop();
    if (tempDistDir && fs.existsSync(tempDistDir)) {
      fs.rmSync(tempDistDir, { recursive: true, force: true });
    }
  });

  it('enables trust proxy = 1 and adjusts Helmet CSP for frontend, Google Fonts, Socket.IO, and sw.js', async () => {
    const app = createApp({ frontendDistPath: tempDistDir });
    expect(app.get('trust proxy')).toBe(1);

    const res = await request(app)
      .get('/')
      .set('X-Forwarded-Proto', 'https')
      .set('X-Forwarded-For', '203.0.113.9');

    expect(res.status).toBe(200);
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("style-src 'self' 'unsafe-inline' https://fonts.googleapis.com");
    expect(csp).toContain("font-src 'self' https://fonts.gstatic.com data:");
    expect(csp).toContain("connect-src 'self' ws: wss: https://fonts.googleapis.com https://fonts.gstatic.com");
    expect(csp).toContain("worker-src 'self'");
    expect(csp).toContain("manifest-src 'self'");
    expect(csp).toContain("img-src 'self' data: blob:");
    expect(csp).not.toContain('upgrade-insecure-requests');
  });

  it('serves built frontend/dist with proper caching, SPA fallback, and preserves /api 404 JSON', async () => {
    const app = createApp({ frontendDistPath: tempDistDir });

    const rootRes = await request(app).get('/');
    expect(rootRes.status).toBe(200);
    expect(rootRes.text).toContain('<div id="root">SPA</div>');
    expect(rootRes.headers['cache-control']).toContain('no-cache');

    const spaRouteRes = await request(app).get('/groups/team-alpha');
    expect(spaRouteRes.status).toBe(200);
    expect(spaRouteRes.text).toContain('<div id="root">SPA</div>');
    expect(spaRouteRes.headers['cache-control']).toContain('no-store');

    const swRes = await request(app).get('/sw.js');
    expect(swRes.status).toBe(200);
    expect(swRes.headers['cache-control']).toContain('no-cache');

    const assetRes = await request(app).get('/assets/index-abc123.js');
    expect(assetRes.status).toBe(200);
    expect(assetRes.headers['cache-control']).toContain('immutable');

    const missingAssetRes = await request(app).get('/assets/nonexistent.js');
    expect(missingAssetRes.status).toBe(404);

    const api404Res = await request(app).get('/api/unknown-route');
    expect(api404Res.status).toBe(404);
    expect(api404Res.body).toEqual({ message: 'API endpoint not found' });

    const apiOnlyApp = createApp({ frontendDistPath: path.join(tempDistDir, 'does-not-exist') });
    const apiBannerRes = await request(apiOnlyApp).get('/');
    expect(apiBannerRes.status).toBe(200);
    expect(apiBannerRes.text).toContain('Timetable Management API is running...');
  });

  it('allows same-origin HTTP & Socket.IO requests in production without ALLOWED_ORIGINS while blocking foreign origins', async () => {
    process.env.NODE_ENV = 'production';
    process.env.LOG_LEVEL = 'silent';
    delete process.env.ALLOWED_ORIGINS;
    delete process.env.FRONTEND_URL;

    const app = createApp({ frontendDistPath: tempDistDir });

    const sameOriginRes = await request(app)
      .get('/api/health')
      .set('Host', 'timetable.example.com')
      .set('X-Forwarded-Proto', 'https')
      .set('Origin', 'https://timetable.example.com');

    expect(sameOriginRes.status).toBe(200);
    expect(sameOriginRes.headers['access-control-allow-origin']).toBe('https://timetable.example.com');
    expect(sameOriginRes.headers['access-control-allow-credentials']).toBe('true');

    const crossOriginRes = await request(app)
      .get('/api/health')
      .set('Host', 'timetable.example.com')
      .set('X-Forwarded-Proto', 'https')
      .set('Origin', 'https://evil.example.com');

    expect(crossOriginRes.status).toBe(403);
    expect(crossOriginRes.body.message).toBe('Not allowed by CORS');

    const proxyReq = {
      headers: {
        host: 'timetable.example.com',
        'x-forwarded-proto': 'https',
      },
    } as unknown as IncomingMessage;

    expect(isOriginAllowed('https://timetable.example.com', proxyReq)).toBe(true);
    expect(isOriginAllowed('http://localhost:5173', proxyReq)).toBe(false);
    expect(isOriginAllowed('https://evil.example.com', proxyReq)).toBe(false);
  });

  it('sets Secure + SameSite=Lax cookies in production login/logout and redirects Google OAuth callback same-origin', async () => {
    process.env.NODE_ENV = 'production';
    process.env.LOG_LEVEL = 'silent';
    delete process.env.ALLOWED_ORIGINS;
    delete process.env.FRONTEND_URL;
    delete process.env.COOKIE_SECURE;
    delete process.env.COOKIE_SAMESITE;

    expect(getCookieSecurityOptions()).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
    });

    process.env.COOKIE_SECURE = 'false';
    expect(getCookieSecurityOptions().secure).toBe(false);

    process.env.COOKIE_SAMESITE = 'none';
    expect(getCookieSecurityOptions()).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'none',
    });

    delete process.env.COOKIE_SECURE;
    delete process.env.COOKIE_SAMESITE;

    await User.deleteMany({ email: 't16@example.com' });
    const createdUser = await User.create({
      username: 't16user',
      email: 't16@example.com',
      password: 'Password123!',
    });

    const app = createApp({ frontendDistPath: tempDistDir });
    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('Host', 'timetable.example.com')
      .set('X-Forwarded-Proto', 'https')
      .set('X-Forwarded-For', '203.0.113.9')
      .set('Origin', 'https://timetable.example.com')
      .send({ email: 't16@example.com', password: 'Password123!' });

    expect(loginRes.status).toBe(200);
    const setCookies = ([] as string[]).concat(loginRes.headers['set-cookie'] || []);
    const accessCookie = setCookies.find((c) => c.startsWith('accessToken='));
    const refreshCookie = setCookies.find((c) => c.startsWith('refreshToken='));
    expect(accessCookie).toMatch(/HttpOnly/i);
    expect(accessCookie).toMatch(/Secure/i);
    expect(accessCookie).toMatch(/SameSite=Lax/i);
    expect(refreshCookie).toMatch(/HttpOnly/i);
    expect(refreshCookie).toMatch(/Secure/i);
    expect(refreshCookie).toMatch(/SameSite=Lax/i);

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Host', 'timetable.example.com')
      .set('X-Forwarded-Proto', 'https')
      .set('Origin', 'https://timetable.example.com');
    expect(logoutRes.status).toBe(200);
    const clearedCookies = ([] as string[]).concat(logoutRes.headers['set-cookie'] || []);
    const clearedAccess = clearedCookies.find((c) => c.startsWith('accessToken='));
    expect(clearedAccess).toMatch(/Secure/i);
    expect(clearedAccess).toMatch(/SameSite=Lax/i);

    const { state, nonce } = createOAuthState(createdUser._id.toString());
    const oauthRes = await request(app)
      .get('/api/auth/google/callback')
      .query({ code: 'oauth-code', state })
      .set('Cookie', `${OAUTH_NONCE_COOKIE}=${nonce}`);

    expect(oauthRes.status).toBe(302);
    expect(oauthRes.headers.location).toBe('/settings?google_sync=success');
  });

  it('validates new env options and includes root scripts, .env.example keys, and README Triển khai guide', () => {
    const validBase = {
      NODE_ENV: 'production',
      MONGO_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/manage-timetable',
      JWT_SECRET: 'strong-production-access-secret',
      JWT_REFRESH_SECRET: 'strong-production-refresh-secret',
      LOG_LEVEL: 'info',
      FRONTEND_URL: 'https://timetable.example.com',
      COOKIE_SECURE: 'true',
      COOKIE_SAMESITE: 'lax',
    };
    const parsed = validateEnv(validBase);
    expect(parsed.COOKIE_SAMESITE).toBe('lax');
    expect(parsed.FRONTEND_URL).toBe('https://timetable.example.com');

    expect(() =>
      validateEnv({ ...validBase, COOKIE_SAMESITE: 'none', COOKIE_SECURE: 'false' })
    ).toThrow(/COOKIE_SECURE/);

    const rootPkg = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf-8')
    );
    expect(rootPkg.scripts.build).toContain('frontend');
    expect(rootPkg.scripts.build).toContain('backend');
    expect(rootPkg.scripts.start).toBeDefined();

    const backendEnvExample = fs.readFileSync(path.resolve(__dirname, '../.env.example'), 'utf-8');
    for (const key of ['PORT=', 'NODE_ENV=', 'MONGO_URI=', 'JWT_SECRET=', 'JWT_REFRESH_SECRET=', 'LOG_LEVEL=', 'COOKIE_SECURE=', 'COOKIE_SAMESITE=', 'FRONTEND_URL=']) {
      expect(backendEnvExample).toContain(key);
    }

    const readme = fs.readFileSync(path.resolve(__dirname, '../../README.md'), 'utf-8');
    expect(readme).toContain('## Triển khai');
    expect(readme).toContain('mongodump');
    expect(readme).toContain('mongorestore');
  });
});
