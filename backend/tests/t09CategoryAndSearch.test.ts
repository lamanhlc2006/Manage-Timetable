import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app';
import { User } from '../src/models/User';
import { RefreshToken } from '../src/models/RefreshToken';
import { Category } from '../src/models/Category';
import { Schedule } from '../src/models/Schedule';
import { seedCategories, DEFAULT_CATEGORIES } from '../src/seeds/categorySeeds';

let memoryServer: MongoMemoryServer | null = null;
jest.setTimeout(120000);

const app = createApp();

let cookieA: string;
let cookieB: string;

const extractCookie = (res: request.Response, name: string): string | undefined => {
  const cookies = res.headers['set-cookie'];
  if (!cookies) return undefined;
  const arr = Array.isArray(cookies) ? cookies : [cookies];
  const match = arr.find((c: string) => c.startsWith(`${name}=`));
  return match ? match.split(';')[0] : undefined;
};

beforeAll(async () => {
  let uri = process.env.MONGO_TEST_URI;
  if (!uri) {
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri('manage-timetable-t09-test');
  }
  await mongoose.connect(uri);
  await Promise.all([
    User.deleteMany({}),
    RefreshToken.deleteMany({}),
    Category.deleteMany({}),
    Schedule.deleteMany({}),
  ]);
  await Category.syncIndexes();

  const regA = await request(app).post('/api/auth/register').send({
    username: 't09userA',
    email: 't09a@example.com',
    password: 'Password@123',
  });
  expect(regA.status).toBe(201);
  cookieA = extractCookie(regA, 'accessToken')!;

  const regB = await request(app).post('/api/auth/register').send({
    username: 't09userB',
    email: 't09b@example.com',
    password: 'Password@123',
  });
  expect(regB.status).toBe(201);
  cookieB = extractCookie(regB, 'accessToken')!;
});

afterAll(async () => {
  await Promise.all([
    User.deleteMany({}),
    RefreshToken.deleteMany({}),
    Category.deleteMany({}),
    Schedule.deleteMany({}),
  ]);
  await mongoose.connection.close();
  if (memoryServer) await memoryServer.stop();
});

describe('T09 Category & Filter Hardening (CAT-03, FLT-03)', () => {
  describe('CAT-03: race-safe category seeding & unique (name, createdBy) index', () => {
    it('declares unique index on { name: 1, createdBy: 1 }', () => {
      const idx = Category.schema.indexes().find(
        ([fields]) => JSON.stringify(fields) === JSON.stringify({ name: 1, createdBy: 1 })
      );
      expect(idx).toBeDefined();
      expect(idx![1]).toMatchObject({ unique: true });
    });

    it('seedCategories and concurrent GET /api/categories do not duplicate system categories', async () => {
      await Category.deleteMany({});

      await Promise.all([
        seedCategories(),
        seedCategories(),
        seedCategories(),
        seedCategories(),
      ]);
      expect(await Category.countDocuments({ isSystem: true })).toBe(DEFAULT_CATEGORIES.length);

      await Category.deleteMany({});
      const [resA, resB] = await Promise.all([
        request(app).get('/api/categories').set('Cookie', [cookieA]),
        request(app).get('/api/categories').set('Cookie', [cookieB]),
      ]);
      expect(resA.status).toBe(200);
      expect(resB.status).toBe(200);
      expect(await Category.countDocuments({ isSystem: true })).toBe(DEFAULT_CATEGORIES.length);
    });

    it('blocks duplicate category name for the same user (409) while allowing another user to use it', async () => {
      const first = await request(app)
        .post('/api/categories')
        .set('Cookie', [cookieA])
        .send({ name: 'Gym', color: '#52c41a' });
      expect(first.status).toBe(201);

      const dupSameUser = await request(app)
        .post('/api/categories')
        .set('Cookie', [cookieA])
        .send({ name: 'Gym', color: '#fa8c16' });
      expect(dupSameUser.status).toBe(409);

      const otherUser = await request(app)
        .post('/api/categories')
        .set('Cookie', [cookieB])
        .send({ name: 'Gym', color: '#722ed1' });
      expect(otherUser.status).toBe(201);
    });
  });

  describe('FLT-03: drops unused text index while keeping substring regex search working', () => {
    it('does not declare an unused text index on Schedule schema', () => {
      const hasTextIndex = Schedule.schema
        .indexes()
        .some(([fields]) => Object.values(fields).includes('text'));
      expect(hasTextIndex).toBe(false);
    });

    it('GET /api/schedules/search matches partial keywords case-insensitively', async () => {
      const created = await request(app)
        .post('/api/schedules')
        .set('Cookie', [cookieA])
        .send({
          title: 'ReactJS Advanced Workshop',
          description: 'State hooks',
          startTime: '2027-06-15T02:00:00.000Z',
          endTime: '2027-06-15T04:00:00.000Z',
        });
      expect(created.status).toBe(201);

      const searchRes = await request(app)
        .get(
          '/api/schedules/search?keyword=reactjs&startTime=2027-06-14T00:00:00.000Z&endTime=2027-06-16T00:00:00.000Z'
        )
        .set('Cookie', [cookieA]);
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.some((e: any) => e.title === 'ReactJS Advanced Workshop')).toBe(true);
    });
  });
});
