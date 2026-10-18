/**
 * INT-01: the Google OAuth callback must only link the account of the user who
 * started the flow in this browser. A raw userId, a forged/expired state or a
 * state without the matching nonce cookie must be rejected.
 */
jest.mock('../src/services/googleCalendarService', () => ({
  getGoogleAuthUrl: jest.fn(),
  handleGoogleOAuthCallback: jest.fn(),
  syncGoogleCalendar2Way: jest.fn(),
}));

import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { getGoogleAuthUrl as buildAuthUrl, handleGoogleOAuthCallback } from '../src/services/googleCalendarService';
import { getGoogleAuthUrl, googleCallback } from '../src/controllers/googleAuthController';
import { createOAuthState, verifyOAuthState, OAUTH_NONCE_COOKIE } from '../src/utils/oauthState';

const VICTIM = '507f1f77bcf86cd799439011';
const ATTACKER = '507f1f77bcf86cd799439022';

const buildApp = (currentUserId: string) => {
  const app = express();
  app.use(cookieParser());
  app.get('/api/auth/google/url', (req: any, _res, next) => {
    req.user = { _id: currentUserId };
    next();
  }, getGoogleAuthUrl);
  app.get('/api/auth/google/callback', googleCallback);
  return app;
};

const nonceCookieFrom = (res: request.Response): string => {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] || []);
  const cookie = cookies.find((c) => c.startsWith(`${OAUTH_NONCE_COOKIE}=`));
  if (!cookie) throw new Error('nonce cookie not set');
  return cookie.split(';')[0];
};

const stateFrom = (res: request.Response): string => new URL(res.body.url).searchParams.get('state') as string;

describe('Google OAuth state (INT-01)', () => {
  const originalSecret = process.env.JWT_SECRET;
  beforeAll(() => {
    process.env.JWT_SECRET = 'test_access_secret';
  });
  afterAll(() => {
    process.env.JWT_SECRET = originalSecret;
  });
  beforeEach(() => {
    // jest.config resetMocks wipes implementations between tests
    (buildAuthUrl as jest.Mock).mockImplementation(
      (state: string) => `https://accounts.google.com/o/oauth2/auth?state=${state}`
    );
  });

  describe('verifyOAuthState', () => {
    it('round-trips the userId with the matching nonce', () => {
      const { state, nonce } = createOAuthState(VICTIM);
      expect(verifyOAuthState(state, nonce)).toBe(VICTIM);
    });

    it('rejects a missing or different nonce', () => {
      const { state } = createOAuthState(VICTIM);
      const other = createOAuthState(ATTACKER);
      expect(() => verifyOAuthState(state, undefined)).toThrow();
      expect(() => verifyOAuthState(state, other.nonce)).toThrow('OAuth nonce mismatch');
    });

    it('rejects a raw userId, a normal access token and an expired state', () => {
      const { nonce } = createOAuthState(VICTIM);
      expect(() => verifyOAuthState(VICTIM, nonce)).toThrow();

      const accessToken = jwt.sign({ id: VICTIM }, 'test_access_secret', { expiresIn: '15m' });
      expect(() => verifyOAuthState(accessToken, nonce)).toThrow();

      const expired = jwt.sign({ nh: 'x' }, 'test_access_secret', {
        subject: VICTIM,
        audience: 'google-oauth-state',
        expiresIn: -10,
      });
      expect(() => verifyOAuthState(expired, nonce)).toThrow();
    });
  });

  describe('callback', () => {
    it('links the account of the user who started the flow', async () => {
      const app = buildApp(VICTIM);
      const urlRes = await request(app).get('/api/auth/google/url');
      expect(urlRes.status).toBe(200);

      const cookie = nonceCookieFrom(urlRes);
      expect(urlRes.headers['set-cookie'][0]).toMatch(/HttpOnly/i);
      expect(urlRes.headers['set-cookie'][0]).toMatch(/SameSite=Lax/i);

      const res = await request(app)
        .get('/api/auth/google/callback')
        .query({ code: 'good-code', state: stateFrom(urlRes) })
        .set('Cookie', cookie);

      expect(res.status).toBe(302);
      expect(res.headers.location).toContain('google_sync=success');
      expect(handleGoogleOAuthCallback).toHaveBeenCalledWith('good-code', VICTIM);
    });

    it('rejects the old attack: state = victim userId', async () => {
      const app = buildApp(ATTACKER);
      const res = await request(app)
        .get('/api/auth/google/callback')
        .query({ code: 'attacker-code', state: VICTIM });

      expect(res.headers.location).toContain('google_sync=error');
      expect(handleGoogleOAuthCallback).not.toHaveBeenCalled();
    });

    it('rejects a valid state replayed in a browser without the nonce cookie', async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      const app = buildApp(VICTIM);
      const urlRes = await request(app).get('/api/auth/google/url');

      const res = await request(app)
        .get('/api/auth/google/callback')
        .query({ code: 'attacker-code', state: stateFrom(urlRes) });

      expect(res.headers.location).toContain('google_sync=error');
      expect(handleGoogleOAuthCallback).not.toHaveBeenCalled();
    });

    it('clears the nonce cookie and returns 400 on missing parameters', async () => {
      const app = buildApp(VICTIM);
      const res = await request(app).get('/api/auth/google/callback');
      expect(res.status).toBe(400);
      expect(String(res.headers['set-cookie'])).toContain(`${OAUTH_NONCE_COOKIE}=;`);
    });
  });
});
