import fs from 'fs';
import path from 'path';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app';
import { User } from '../src/models/User';
import { RefreshToken } from '../src/models/RefreshToken';
import { ShareLink, SHARE_EXPIRED_GRACE_SECONDS } from '../src/models/ShareLink';

let memoryServer: MongoMemoryServer | null = null;
jest.setTimeout(120000);

const app = createApp();

const extractCookie = (res: request.Response, name: string): string | undefined => {
  const cookies = res.headers['set-cookie'];
  if (!cookies) return undefined;
  const arr = Array.isArray(cookies) ? cookies : [cookies];
  const match = arr.find((c: string) => c.startsWith(`${name}=`));
  return match ? match.split(';')[0] : undefined;
};

describe('T11 backend fixes (SHR-04, INT-10, INT-11)', () => {
  let userCookie: string;
  let userId: string;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 't11-test-jwt-secret';
    process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 't11-test-refresh-secret';

    let uri = process.env.MONGO_TEST_URI;
    if (!uri) {
      memoryServer = await MongoMemoryServer.create();
      uri = memoryServer.getUri('manage-timetable-t11-test');
    }
    await mongoose.connect(uri);
    await Promise.all([User.deleteMany({}), RefreshToken.deleteMany({}), ShareLink.deleteMany({})]);

    const reg = await request(app).post('/api/auth/register').send({
      username: 't11user',
      email: 't11@example.com',
      password: 'Password@123',
    });
    expect(reg.status).toBe(201);
    userId = reg.body._id;
    userCookie = extractCookie(reg, 'accessToken')!;
  });

  afterAll(async () => {
    await Promise.all([User.deleteMany({}), RefreshToken.deleteMany({}), ShareLink.deleteMany({})]);
    await mongoose.connection.close();
    if (memoryServer) await memoryServer.stop();
  });

  describe('SHR-04: ShareLink 7-day TTL grace period for 410 SHARE_EXPIRED', () => {
    it('declares TTL index with 7-day grace period after expiresAt', () => {
      const ttlIndex = ShareLink.schema
        .indexes()
        .find(([spec, opts]) => spec.expiresAt === 1 && typeof opts?.expireAfterSeconds === 'number');
      expect(ttlIndex).toBeDefined();
      expect(ttlIndex![1].expireAfterSeconds).toBe(SHARE_EXPIRED_GRACE_SECONDS);
      expect(SHARE_EXPIRED_GRACE_SECONDS).toBe(7 * 24 * 60 * 60);
    });

    it('replaces legacy 0-second TTL index via syncIndexes and serves 410 SHARE_EXPIRED for expired links', async () => {
      // Wait for Mongoose's initial background autoIndex to settle before dropping & seeding legacy index
      await ShareLink.init();
      await ShareLink.collection.dropIndexes();
      await ShareLink.collection.createIndex(
        { expiresAt: 1 },
        { expireAfterSeconds: 0, partialFilterExpression: { expiresAt: { $exists: true } } }
      );

      await ShareLink.syncIndexes();
      const indexes = await ShareLink.collection.indexes();
      const ttl = indexes.find((idx) => idx.key?.expiresAt === 1);
      expect(ttl?.expireAfterSeconds).toBe(SHARE_EXPIRED_GRACE_SECONDS);

      const expiredToken = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
      await ShareLink.create({
        token: expiredToken,
        createdBy: new mongoose.Types.ObjectId(userId),
        permission: 'view',
        expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        isActive: true,
      });

      const res = await request(app).get(`/api/share/${expiredToken}`);
      expect(res.status).toBe(410);
      expect(res.body.code).toBe('SHARE_EXPIRED');
    });
  });

  describe('INT-10: /auth/me includes calendarFeedToken lifecycle', () => {
    it('returns empty string before generation, existing token after generation, and clears on revoke', async () => {
      const before = await request(app).get('/api/auth/me').set('Cookie', userCookie);
      expect(before.status).toBe(200);
      expect(before.body.calendarFeedToken).toBe('');

      const gen = await request(app).post('/api/auth/generate-feed-token').set('Cookie', userCookie);
      expect(gen.status).toBe(200);
      const token = gen.body.calendarFeedToken;
      expect(typeof token).toBe('string');
      expect(token.length).toBeGreaterThan(10);

      const afterGen = await request(app).get('/api/auth/me').set('Cookie', userCookie);
      expect(afterGen.status).toBe(200);
      expect(afterGen.body.calendarFeedToken).toBe(token);

      const rev = await request(app).delete('/api/auth/revoke-feed-token').set('Cookie', userCookie);
      expect(rev.status).toBe(200);

      const afterRev = await request(app).get('/api/auth/me').set('Cookie', userCookie);
      expect(afterRev.status).toBe(200);
      expect(afterRev.body.calendarFeedToken).toBe('');
    });
  });

  describe('INT-11: ical.js is not a production dependency in backend', () => {
    it('moves ical.js out of dependencies in backend/package.json', () => {
      const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf-8'));
      expect(pkg.dependencies['ical.js']).toBeUndefined();
      expect(pkg.devDependencies['ical.js']).toBeDefined();
    });
  });
});
