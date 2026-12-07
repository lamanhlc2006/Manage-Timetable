jest.mock('../src/models/User', () => ({
  User: {
    findById: jest.fn(),
    findOne: jest.fn(),
    findByIdAndUpdate: jest.fn(),
  },
}));
jest.mock('../src/models/RefreshToken', () => ({
  RefreshToken: { create: jest.fn(), findOne: jest.fn(), updateOne: jest.fn(), updateMany: jest.fn() },
}));
jest.mock('../src/services/emailService', () => ({
  isEmailConfigured: jest.fn(),
  sendEmailVerification: jest.fn(),
}));

import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { User } from '../src/models/User';
import { protect } from '../src/middlewares/authMiddleware';
import authRoutes from '../src/routes/authRoutes';
import { isEmailConfigured, sendEmailVerification } from '../src/services/emailService';
import { hashToken } from '../src/utils/refreshTokens';

const USER_ID = '507f1f77bcf86cd799439011';

const buildAuthApp = () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/auth', authRoutes);
  app.get('/api/protected', protect, (req: any, res) => {
    res.json({ userId: req.user._id });
  });
  return app;
};

const savedEnv = { ...process.env };

beforeEach(() => {
  jest.clearAllMocks();
  process.env.JWT_SECRET = 'test-access-secret';
  process.env.JWT_REFRESH_SECRET = 'test-refresh-secret';
  (isEmailConfigured as jest.Mock).mockReturnValue(false);
  (sendEmailVerification as jest.Mock).mockResolvedValue(true);
});

afterEach(() => {
  process.env = { ...savedEnv };
});

describe('AUTH-10: protect cookie vs Bearer fallback', () => {
  it('accepts a valid Bearer token even when the accessToken cookie is expired', async () => {
    const expiredCookie = jwt.sign({ id: USER_ID }, process.env.JWT_SECRET!, { expiresIn: -10 });
    const validBearer = jwt.sign({ id: USER_ID }, process.env.JWT_SECRET!, { expiresIn: '15m' });
    (User.findById as jest.Mock).mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: USER_ID, isActive: true }),
    });
    const warnSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const res = await request(buildAuthApp())
      .get('/api/protected')
      .set('Cookie', `accessToken=${expiredCookie}`)
      .set('Authorization', `Bearer ${validBearer}`);

    expect(res.status).toBe(200);
    expect(res.body.userId).toBe(USER_ID);
    warnSpy.mockRestore();
  });

  it('rejects with 401 when only an expired accessToken cookie is sent', async () => {
    const expiredCookie = jwt.sign({ id: USER_ID }, process.env.JWT_SECRET!, { expiresIn: -10 });
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const res = await request(buildAuthApp())
      .get('/api/protected')
      .set('Cookie', `accessToken=${expiredCookie}`);

    expect(res.status).toBe(401);
    errSpy.mockRestore();
  });

  it('returns 403 ACCOUNT_LOCKED when the authenticated user is inactive (AUTH-12)', async () => {
    const validToken = jwt.sign({ id: USER_ID }, process.env.JWT_SECRET!, { expiresIn: '15m' });
    (User.findById as jest.Mock).mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: USER_ID, isActive: false }),
    });

    const res = await request(buildAuthApp())
      .get('/api/protected')
      .set('Cookie', `accessToken=${validToken}`);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ACCOUNT_LOCKED');
  });
});

describe('AUTH-09: profile partial validation & email verification', () => {
  it('rejects invalid notificationEmail and accepts partial profile updates', async () => {
    const validToken = jwt.sign({ id: USER_ID }, process.env.JWT_SECRET!, { expiresIn: '15m' });
    const userDoc: any = {
      _id: USER_ID,
      username: 'lan',
      email: 'lan@example.com',
      role: 'user',
      isActive: true,
      language: 'vi',
      save: jest.fn().mockResolvedValue(undefined),
    };
    (User.findById as jest.Mock).mockImplementation(() => ({
      select: jest.fn().mockResolvedValue(userDoc),
      then: (resolve: any) => Promise.resolve(userDoc).then(resolve),
    }));

    const app = buildAuthApp();
    const bad = await request(app)
      .patch('/api/auth/profile')
      .set('Cookie', `accessToken=${validToken}`)
      .send({ notificationEmail: 'not-an-email' });
    expect(bad.status).toBe(400);

    const ok = await request(app)
      .patch('/api/auth/profile')
      .set('Cookie', `accessToken=${validToken}`)
      .send({ timezone: 'UTC' });
    expect(ok.status).toBe(200);
    expect(ok.body.timezone).toBe('UTC');
  });

  it('requires verification before switching email when SMTP is configured, then verifies via GET /verify-email', async () => {
    (isEmailConfigured as jest.Mock).mockReturnValue(true);
    const validToken = jwt.sign({ id: USER_ID }, process.env.JWT_SECRET!, { expiresIn: '15m' });
    const userDoc: any = {
      _id: USER_ID,
      username: 'lan',
      email: 'old@example.com',
      role: 'user',
      isActive: true,
      language: 'en',
      save: jest.fn().mockResolvedValue(undefined),
    };
    (User.findById as jest.Mock).mockImplementation(() => ({
      select: jest.fn().mockResolvedValue(userDoc),
      then: (resolve: any) => Promise.resolve(userDoc).then(resolve),
    }));
    (User.findOne as jest.Mock).mockResolvedValue(null);

    const app = buildAuthApp();
    const patchRes = await request(app)
      .patch('/api/auth/profile')
      .set('Cookie', `accessToken=${validToken}`)
      .send({ email: 'new@example.com' });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.email).toBe('old@example.com');
    expect(patchRes.body.pendingEmail).toBe('new@example.com');
    expect(patchRes.body.emailVerificationSent).toBe(true);
    expect(sendEmailVerification).toHaveBeenCalledTimes(1);

    const verifyUrl = (sendEmailVerification as jest.Mock).mock.calls[0][1] as string;
    const rawToken = decodeURIComponent(verifyUrl.split('token=')[1]);
    expect(userDoc.emailVerificationToken).toBe(hashToken(rawToken));
    expect(userDoc.emailVerificationToken).not.toBe(rawToken);

    (User.findOne as jest.Mock)
      .mockResolvedValueOnce(userDoc) // token lookup
      .mockResolvedValueOnce(null); // duplicate check

    const verifyRes = await request(app).get(`/api/auth/verify-email?token=${encodeURIComponent(rawToken)}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.email).toBe('new@example.com');
    expect(userDoc.email).toBe('new@example.com');
    expect(userDoc.pendingEmail).toBeUndefined();
    expect(userDoc.emailVerificationToken).toBeUndefined();
  });

  it('rejects an invalid or expired verification token with 400', async () => {
    (User.findOne as jest.Mock).mockResolvedValueOnce(null);
    const res = await request(buildAuthApp()).get('/api/auth/verify-email?token=bad-token');
    expect(res.status).toBe(400);
  });
});

describe('AUTH-11 & AUTH-12: loginLimiter isolation, /me exemption, and locked login 403', () => {
  it('returns 403 ACCOUNT_LOCKED on login for a locked user', async () => {
    const hash = await bcrypt.hash('Password123', 4);
    (User.findOne as jest.Mock).mockResolvedValueOnce({
      _id: USER_ID,
      email: 'locked@example.com',
      isActive: false,
      matchPassword: (pwd: string) => bcrypt.compare(pwd, hash),
    });

    const res = await request(buildAuthApp())
      .post('/api/auth/login')
      .send({ email: 'locked@example.com', password: 'Password123' });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ACCOUNT_LOCKED');
  });

  it('throttles repeated failed logins per IP+email without blocking /me or other emails', async () => {
    const app = buildAuthApp();
    (User.findOne as jest.Mock).mockResolvedValue(null);
    const validToken = jwt.sign({ id: USER_ID }, process.env.JWT_SECRET!, { expiresIn: '15m' });
    (User.findById as jest.Mock).mockReturnValue({
      select: jest.fn().mockResolvedValue({ _id: USER_ID, username: 'lan', email: 'lan@example.com', role: 'user', isActive: true }),
    });

    for (let i = 0; i < 10; i++) {
      const attempt = await request(app)
        .post('/api/auth/login')
        .send({ email: 'victim@example.com', password: 'wrong' });
      expect(attempt.status).toBe(401);
    }

    const blocked = await request(app)
      .post('/api/auth/login')
      .send({ email: 'victim@example.com', password: 'wrong' });
    expect(blocked.status).toBe(429);

    // Different email from same IP still reaches controller (401, not 429)
    const otherUser = await request(app)
      .post('/api/auth/login')
      .send({ email: 'other@example.com', password: 'wrong' });
    expect(otherUser.status).toBe(401);

    // /me is not throttled by auth/login limiters
    for (let i = 0; i < 15; i++) {
      const meRes = await request(app).get('/api/auth/me').set('Cookie', `accessToken=${validToken}`);
      expect(meRes.status).toBe(200);
    }
  });
});
