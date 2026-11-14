/**
 * AUTH-03: refresh tokens are stored hashed; a concurrent refresh from a second tab
 * within the grace window is not treated as token theft.
 * AUTH-04: changing the password ends every other session.
 */
jest.mock('../src/models/RefreshToken', () => ({
  RefreshToken: { create: jest.fn(), findOne: jest.fn(), updateOne: jest.fn(), updateMany: jest.fn() },
}));
jest.mock('../src/models/User', () => ({
  User: { findById: jest.fn(), findOne: jest.fn() },
}));
jest.mock('../src/config/socket', () => ({
  disconnectUserSockets: jest.fn(),
}));

import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { RefreshToken } from '../src/models/RefreshToken';
import { User } from '../src/models/User';
import { disconnectUserSockets } from '../src/config/socket';
import { refreshAccessToken, changePassword } from '../src/controllers/authController';
import { hashToken } from '../src/utils/refreshTokens';
import { isIssuedBeforePasswordChange } from '../src/middlewares/authMiddleware';

const USER_ID = '507f1f77bcf86cd799439011';

const buildApp = () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.post('/api/auth/refresh', refreshAccessToken);
  app.patch('/api/auth/change-password', (req: any, _res, next) => {
    req.user = { _id: USER_ID, role: 'user' };
    next();
  }, changePassword);
  return app;
};

const savedEnv = { ...process.env };
beforeEach(() => {
  process.env.JWT_SECRET = 'test-access-secret';
  process.env.JWT_REFRESH_SECRET = 'test-refresh-secret';
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  (User.findById as jest.Mock).mockResolvedValue({ _id: USER_ID, isActive: true });
  (RefreshToken.create as jest.Mock).mockResolvedValue({});
  (RefreshToken.updateMany as jest.Mock).mockResolvedValue({});
});
afterEach(() => { process.env = { ...savedEnv }; });

const signRefresh = () => jwt.sign({ id: USER_ID, jti: Math.random().toString() }, process.env.JWT_REFRESH_SECRET!, { expiresIn: '7d' });

describe('refresh token storage (AUTH-03)', () => {
  it('stores only the hash of a rotated-in refresh token', async () => {
    const raw = signRefresh();
    const existing: any = { user: USER_ID, isRevoked: false, save: jest.fn() };
    (RefreshToken.findOne as jest.Mock).mockResolvedValue(existing);

    const res = await request(buildApp()).post('/api/auth/refresh').set('Cookie', `refreshToken=${raw}`);
    expect(res.status).toBe(200);

    const stored = (RefreshToken.create as jest.Mock).mock.calls[0][0].token;
    const newCookie = ([] as string[]).concat(res.headers['set-cookie']).find((c) => c.startsWith('refreshToken='))!;
    const newRaw = newCookie.split(';')[0].slice('refreshToken='.length);
    expect(stored).toBe(hashToken(newRaw));
    expect(stored).not.toBe(newRaw);
    expect(existing.replacedByToken).toBe(hashToken(newRaw));
  });

  it('second tab refreshing with the just-rotated token gets an access token, nobody is logged out', async () => {
    const raw = signRefresh();
    const rotated: any = { user: USER_ID, isRevoked: true, revokedAt: new Date(), replacedByToken: 'h-new' };
    (RefreshToken.findOne as jest.Mock).mockImplementation(async (q: any) =>
      q.token === 'h-new' ? { isRevoked: false } : rotated);

    const res = await request(buildApp()).post('/api/auth/refresh').set('Cookie', `refreshToken=${raw}`);
    expect(res.status).toBe(200);
    // AUTH-05: the new access token only travels as an httpOnly cookie
    expect(res.body.token).toBeUndefined();
    expect(([] as string[]).concat(res.headers['set-cookie']).some((c) => c.startsWith('accessToken=') && /HttpOnly/i.test(c))).toBe(true);
    expect(RefreshToken.updateMany).not.toHaveBeenCalled();
  });

  it('a revoked token replayed after the grace window still revokes every session', async () => {
    const raw = signRefresh();
    const old: any = { user: USER_ID, isRevoked: true, revokedAt: new Date(Date.now() - 60_000), replacedByToken: 'h-new' };
    (RefreshToken.findOne as jest.Mock).mockImplementation(async (q: any) =>
      q.token === 'h-new' ? { isRevoked: false } : old);

    const res = await request(buildApp()).post('/api/auth/refresh').set('Cookie', `refreshToken=${raw}`);
    expect(res.status).toBe(401);
    expect(RefreshToken.updateMany).toHaveBeenCalledWith({ user: USER_ID, isRevoked: false }, expect.objectContaining({ isRevoked: true }));
  });
});

describe('password change ends other sessions (AUTH-04)', () => {
  it('revokes all refresh tokens, drops sockets and issues a new session for this device', async () => {
    const user: any = { _id: USER_ID, matchPassword: jest.fn().mockResolvedValue(true), save: jest.fn() };
    (User.findById as jest.Mock).mockResolvedValue(user);

    const res = await request(buildApp()).patch('/api/auth/change-password')
      .send({ currentPassword: 'old-password', newPassword: 'new-password' });
    expect(res.status).toBe(200);
    expect(RefreshToken.updateMany).toHaveBeenCalledWith({ user: USER_ID, isRevoked: false }, expect.objectContaining({ isRevoked: true }));
    expect(disconnectUserSockets).toHaveBeenCalledWith(USER_ID);
    expect(res.body.token).toBeUndefined();
    expect(([] as string[]).concat(res.headers['set-cookie']).some((c) => c.startsWith('accessToken='))).toBe(true);
    expect(RefreshToken.create).toHaveBeenCalled(); // fresh session for the current device
  });

  it('access tokens issued before the change are rejected, the new one is accepted', () => {
    const changedAt = new Date('2026-10-21T10:00:00.500Z');
    expect(isIssuedBeforePasswordChange(Date.parse('2026-10-21T09:50:00Z') / 1000, changedAt)).toBe(true);
    expect(isIssuedBeforePasswordChange(Date.parse('2026-10-21T10:00:00Z') / 1000, changedAt)).toBe(false); // same second
    expect(isIssuedBeforePasswordChange(Date.parse('2026-10-21T09:50:00Z') / 1000, undefined)).toBe(false);
  });
});
