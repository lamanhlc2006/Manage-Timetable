import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app';
import { User } from '../src/models/User';
import { RefreshToken } from '../src/models/RefreshToken';
import { Schedule } from '../src/models/Schedule';
import { Notification } from '../src/models/Notification';
import FocusSession from '../src/models/FocusSession';
import { ReminderLog } from '../src/models/ReminderLog';
import { withUserLock } from '../src/utils/userLock';

let memoryServer: MongoMemoryServer | null = null;
jest.setTimeout(120000);

const app = createApp();

let accessTokenCookie: string;
let userId: string;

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
    uri = memoryServer.getUri('manage-timetable-t06-test');
  }
  await mongoose.connect(uri);
  await Promise.all([
    User.deleteMany({}),
    RefreshToken.deleteMany({}),
    Schedule.deleteMany({}),
    Notification.deleteMany({}),
    FocusSession.deleteMany({}),
    ReminderLog.deleteMany({}),
  ]);

  const reg = await request(app).post('/api/auth/register').send({
    username: 't06user',
    email: 't06user@example.com',
    password: 'Password@123',
  });
  expect(reg.status).toBe(201);
  accessTokenCookie = extractCookie(reg, 'accessToken')!;
  userId = reg.body._id;
});

afterAll(async () => {
  await Promise.all([
    User.deleteMany({}),
    RefreshToken.deleteMany({}),
    Schedule.deleteMany({}),
    Notification.deleteMany({}),
    FocusSession.deleteMany({}),
    ReminderLog.deleteMany({}),
  ]);
  await mongoose.connection.close();
  if (memoryServer) await memoryServer.stop();
});

describe('T06 Schedule Hardening (CAL-28, CAL-29, CAL-30, CAL-31)', () => {
  describe('CAL-28: schedule validation bounds', () => {
    const validBase = {
      title: 'Valid Task',
      startTime: '2027-06-10T02:00:00.000Z',
      endTime: '2027-06-10T03:00:00.000Z',
    };

    it('rejects overly long title/description, non-hex color, and invalid recurrence bounds', async () => {
      const longTitle = await request(app)
        .post('/api/schedules')
        .set('Cookie', [accessTokenCookie])
        .send({ ...validBase, title: 'a'.repeat(301) });
      expect(longTitle.status).toBe(400);

      const longDesc = await request(app)
        .post('/api/schedules')
        .set('Cookie', [accessTokenCookie])
        .send({ ...validBase, description: 'd'.repeat(5001) });
      expect(longDesc.status).toBe(400);

      const badColor = await request(app)
        .post('/api/schedules')
        .set('Cookie', [accessTokenCookie])
        .send({ ...validBase, color: 'not-a-hex' });
      expect(badColor.status).toBe(400);

      const badDays = await request(app)
        .post('/api/schedules')
        .set('Cookie', [accessTokenCookie])
        .send({
          ...validBase,
          recurrence: { type: 'weekly', interval: 1, daysOfWeek: [7] },
        });
      expect(badDays.status).toBe(400);

      const negReminder = await request(app)
        .post('/api/schedules')
        .set('Cookie', [accessTokenCookie])
        .send({ ...validBase, reminderMinutes: -5 });
      expect(negReminder.status).toBe(400);

      const hugeCount = await request(app)
        .post('/api/schedules')
        .set('Cookie', [accessTokenCookie])
        .send({
          ...validBase,
          recurrence: { type: 'daily', interval: 1, count: 1001 },
        });
      expect(hugeCount.status).toBe(400);
    });

    it('rejects recurrence.endDate before startTime on create and partial update', async () => {
      const badCreate = await request(app)
        .post('/api/schedules')
        .set('Cookie', [accessTokenCookie])
        .send({
          ...validBase,
          recurrence: { type: 'daily', interval: 1, endDate: '2027-06-09T23:59:59.000Z' },
        });
      expect(badCreate.status).toBe(400);

      const created = await request(app)
        .post('/api/schedules')
        .set('Cookie', [accessTokenCookie])
        .send({
          ...validBase,
          title: 'Series CAL-28',
          startTime: '2027-06-11T02:00:00.000Z',
          endTime: '2027-06-11T03:00:00.000Z',
          color: '#0af',
          recurrence: { type: 'daily', interval: 1, endDate: '2027-06-15T02:00:00.000Z' },
        });
      expect(created.status).toBe(201);

      const badPartialUpdate = await request(app)
        .put(`/api/schedules/${created.body._id}`)
        .set('Cookie', [accessTokenCookie])
        .send({
          recurrence: { type: 'daily', interval: 1, endDate: '2027-06-10T00:00:00.000Z' },
        });
      expect(badPartialUpdate.status).toBe(400);
    });
  });

  describe('CAL-29: per-user lock prevents TOCTOU overlap race', () => {
    it('withUserLock serializes same-user tasks, releases on error, and isolates distinct users', async () => {
      const trace: string[] = [];
      const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

      await Promise.all([
        withUserLock('user-a', async () => {
          trace.push('a1:start');
          await delay(25);
          trace.push('a1:end');
        }),
        withUserLock('user-a', async () => {
          trace.push('a2:start');
          await delay(5);
          trace.push('a2:end');
        }).catch(() => undefined),
        withUserLock('user-b', async () => {
          trace.push('b1:start');
          await delay(5);
          trace.push('b1:end');
        }),
      ]);

      expect(trace.indexOf('a1:end')).toBeLessThan(trace.indexOf('a2:start'));
      expect(trace.indexOf('b1:end')).toBeLessThan(trace.indexOf('a1:end'));

      await expect(
        withUserLock('user-err', async () => {
          throw new Error('boom');
        })
      ).rejects.toThrow('boom');

      const recovered = await withUserLock('user-err', async () => 'ok');
      expect(recovered).toBe('ok');
    });

    it('concurrent POST /api/schedules for overlapping slots creates one and rejects the second with 409', async () => {
      const slot = {
        title: 'Concurrent Race Slot',
        startTime: '2027-07-01T09:00:00.000Z',
        endTime: '2027-07-01T10:00:00.000Z',
      };

      const [res1, res2] = await Promise.all([
        request(app).post('/api/schedules').set('Cookie', [accessTokenCookie]).send(slot),
        request(app).post('/api/schedules').set('Cookie', [accessTokenCookie]).send(slot),
      ]);

      const statuses = [res1.status, res2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);

      const countInDb = await Schedule.countDocuments({
        createdBy: userId,
        title: 'Concurrent Race Slot',
      });
      expect(countInDb).toBe(1);
    });
  });

  describe('CAL-30: cascade cleanup on deleteSchedule', () => {
    it('deletes linked notifications and reminder logs and unlinks focus sessions while keeping focus history', async () => {
      const master = await Schedule.create({
        title: 'Series To Delete',
        startTime: new Date('2027-08-01T02:00:00.000Z'),
        endTime: new Date('2027-08-01T03:00:00.000Z'),
        createdBy: userId,
        recurrence: { type: 'daily', interval: 1 },
      });
      const futureChild = await Schedule.create({
        title: 'Future Child Exception',
        startTime: new Date('2027-08-05T02:00:00.000Z'),
        endTime: new Date('2027-08-05T03:00:00.000Z'),
        createdBy: userId,
        isException: true,
        parentEvent: master._id,
      });

      const notifMaster = await Notification.create({
        recipient: userId,
        type: 'reminder',
        title: 'Upcoming master',
        message: 'Starts soon',
        relatedSchedule: master._id,
      });
      const notifChild = await Notification.create({
        recipient: userId,
        type: 'update',
        title: 'Updated child',
        message: 'Edited',
        relatedSchedule: futureChild._id,
      });
      const notifUnrelated = await Notification.create({
        recipient: userId,
        type: 'system',
        title: 'System Notice',
        message: 'General notice',
      });

      const focusMaster = await FocusSession.create({
        userId,
        scheduleId: master._id,
        title: 'Focus on master',
        durationMinutes: 25,
        sessionType: 'focus',
      });
      const focusChild = await FocusSession.create({
        userId,
        scheduleId: futureChild._id,
        title: 'Focus on child',
        durationMinutes: 30,
        sessionType: 'focus',
      });

      await ReminderLog.create({
        schedule: master._id,
        occurrenceStart: new Date('2027-08-01T02:00:00.000Z'),
        recipient: userId,
        offsetMinutes: 15,
      });
      await ReminderLog.create({
        schedule: futureChild._id,
        occurrenceStart: new Date('2027-08-05T02:00:00.000Z'),
        recipient: userId,
        offsetMinutes: 15,
      });

      // 1. deleteMode=future cleans up future child refs
      const futureDelRes = await request(app)
        .delete(`/api/schedules/${master._id}_${new Date('2027-08-05T02:00:00.000Z').getTime()}?deleteMode=future`)
        .set('Cookie', [accessTokenCookie]);
      expect(futureDelRes.status).toBe(200);
      expect(await Notification.findById(notifChild._id)).toBeNull();
      expect(await ReminderLog.countDocuments({ schedule: futureChild._id })).toBe(0);
      const updatedChildFocus = await FocusSession.findById(focusChild._id);
      expect(updatedChildFocus).not.toBeNull();
      expect(updatedChildFocus?.scheduleId).toBeUndefined();

      // 2. deleteMode=all cleans up master refs without wiping FocusSession or unrelated notifications
      const fullDelRes = await request(app)
        .delete(`/api/schedules/${master._id}?deleteMode=all`)
        .set('Cookie', [accessTokenCookie]);
      expect(fullDelRes.status).toBe(200);
      expect(await Notification.findById(notifMaster._id)).toBeNull();
      expect(await ReminderLog.countDocuments({ schedule: master._id })).toBe(0);
      expect(await Notification.findById(notifUnrelated._id)).not.toBeNull();

      const updatedMasterFocus = await FocusSession.findById(focusMaster._id);
      expect(updatedMasterFocus).not.toBeNull();
      expect(updatedMasterFocus?.durationMinutes).toBe(25);
      expect(updatedMasterFocus?.scheduleId).toBeUndefined();
    });
  });

  describe('CAL-31: bounded range and pagination on /api/schedules & /search', () => {
    it('rejects inverted ranges and ranges wider than 366 days', async () => {
      const inverted = await request(app)
        .get('/api/schedules')
        .query({ startTime: '2027-10-10T00:00:00.000Z', endTime: '2027-10-09T00:00:00.000Z' })
        .set('Cookie', [accessTokenCookie]);
      expect(inverted.status).toBe(400);

      const tooWide = await request(app)
        .get('/api/schedules')
        .query({ startTime: '2027-01-01T00:00:00.000Z', endTime: '2028-01-03T00:00:00.000Z' })
        .set('Cookie', [accessTokenCookie]);
      expect(tooWide.status).toBe(400);

      const wideSearch = await request(app)
        .get('/api/schedules/search')
        .query({ startTime: '2027-01-01T00:00:00.000Z', endTime: '2028-06-01T00:00:00.000Z' })
        .set('Cookie', [accessTokenCookie]);
      expect(wideSearch.status).toBe(400);
    });

    it('returns paginated payload when page/limit are provided and bounded arrays otherwise', async () => {
      await Schedule.create({
        title: 'Paginated Daily',
        startTime: new Date('2027-09-01T02:00:00.000Z'),
        endTime: new Date('2027-09-01T03:00:00.000Z'),
        createdBy: userId,
        recurrence: { type: 'daily', interval: 1, count: 5 },
      });

      const page1 = await request(app)
        .get('/api/schedules')
        .query({
          startTime: '2027-09-01T00:00:00.000Z',
          endTime: '2027-09-10T00:00:00.000Z',
          page: 1,
          limit: 2,
        })
        .set('Cookie', [accessTokenCookie]);

      expect(page1.status).toBe(200);
      expect(page1.body.data).toHaveLength(2);
      expect(page1.body.pagination).toEqual({ page: 1, limit: 2, total: 5, totalPages: 3 });

      const page3 = await request(app)
        .get('/api/schedules/search')
        .query({
          keyword: 'Paginated',
          startTime: '2027-09-01T00:00:00.000Z',
          endTime: '2027-09-10T00:00:00.000Z',
          page: 3,
          limit: 2,
        })
        .set('Cookie', [accessTokenCookie]);

      expect(page3.status).toBe(200);
      expect(page3.body.data).toHaveLength(1);
      expect(page3.body.pagination).toEqual({ page: 3, limit: 2, total: 5, totalPages: 3 });

      const legacyArray = await request(app)
        .get('/api/schedules')
        .query({ startTime: '2027-09-01T00:00:00.000Z' })
        .set('Cookie', [accessTokenCookie]);
      expect(legacyArray.status).toBe(200);
      expect(Array.isArray(legacyArray.body)).toBe(true);
      expect(legacyArray.headers['x-total-count']).toBe('5');
    });
  });
});
