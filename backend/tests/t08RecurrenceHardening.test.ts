import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app';
import { User } from '../src/models/User';
import { RefreshToken } from '../src/models/RefreshToken';
import { Schedule } from '../src/models/Schedule';
import { expandRecurringEvents } from '../src/config/recurrenceHelper';
import { splitExceptions } from '../src/utils/recurrenceEdit';
import { buildRRule } from '../src/utils/icsExport';

let memoryServer: MongoMemoryServer | null = null;
jest.setTimeout(120000);

const app = createApp();

let accessTokenCookie: string;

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
    uri = memoryServer.getUri('manage-timetable-t08-test');
  }
  await mongoose.connect(uri);
  await Promise.all([User.deleteMany({}), RefreshToken.deleteMany({}), Schedule.deleteMany({})]);

  const reg = await request(app).post('/api/auth/register').send({
    username: 't08user',
    email: 't08user@example.com',
    password: 'Password@123',
  });
  expect(reg.status).toBe(201);
  accessTokenCookie = extractCookie(reg, 'accessToken')!;
});

afterAll(async () => {
  await Promise.all([User.deleteMany({}), RefreshToken.deleteMany({}), Schedule.deleteMany({})]);
  await mongoose.connection.close();
  if (memoryServer) await memoryServer.stop();
});

describe('T08 Recurrence Hardening (REC-10, REC-11)', () => {
  describe('REC-10: instanceDate validated by zod and prioritized over virtual id', () => {
    it('accepts instanceDate on plain masterId for current/future edits and stores originalStartTime', async () => {
      const created = await request(app)
        .post('/api/schedules')
        .set('Cookie', [accessTokenCookie])
        .send({
          title: 'Daily Standup',
          startTime: '2027-07-01T02:00:00.000Z', // 09:00 VN
          endTime: '2027-07-01T02:30:00.000Z',
          recurrence: { type: 'daily', interval: 1, count: 10 },
        });
      expect(created.status).toBe(201);
      const masterId = created.body._id;

      const fifthOccurrence = '2027-07-05T02:00:00.000Z';
      const editCurrent = await request(app)
        .put(`/api/schedules/${masterId}`)
        .set('Cookie', [accessTokenCookie])
        .send({
          recurrenceEditMode: 'current',
          instanceDate: fifthOccurrence,
          status: 'completed',
        });

      expect(editCurrent.status).toBe(200);
      expect(editCurrent.body.isException).toBe(true);
      expect(editCurrent.body.parentEvent).toBe(masterId);
      expect(editCurrent.body.startTime).toBe(fifthOccurrence);
      expect(editCurrent.body.originalStartTime).toBe(fifthOccurrence);

      const masterAfterCurrent = await Schedule.findById(masterId).lean();
      expect(masterAfterCurrent?.recurrence?.exceptions?.map((d: Date) => d.toISOString())).toContain(
        fifthOccurrence
      );

      // Explicit instanceDate overrides a mismatched virtual suffix timestamp
      const thirdOccurrence = new Date('2027-07-03T02:00:00.000Z');
      const sixthOccurrence = '2027-07-06T02:00:00.000Z';
      const overrideRes = await request(app)
        .patch(`/api/schedules/${masterId}_${thirdOccurrence.getTime()}`)
        .set('Cookie', [accessTokenCookie])
        .send({
          recurrenceEditMode: 'current',
          instanceDate: sixthOccurrence,
          startTime: '2027-07-06T04:00:00.000Z',
          endTime: '2027-07-06T04:30:00.000Z',
        });

      expect(overrideRes.status).toBe(200);
      expect(overrideRes.body.originalStartTime).toBe(sixthOccurrence);
      expect(overrideRes.body.startTime).toBe('2027-07-06T04:00:00.000Z');

      const masterAfterOverride = await Schedule.findById(masterId).lean();
      const excs = masterAfterOverride?.recurrence?.exceptions?.map((d: Date) => d.toISOString()) ?? [];
      expect(excs).toContain(sixthOccurrence);
      expect(excs).not.toContain(thirdOccurrence.toISOString());

      // DELETE ?deleteMode=current&instanceDate=... works on plain masterId too
      const fourthOccurrence = '2027-07-04T02:00:00.000Z';
      const delCurrent = await request(app)
        .delete(`/api/schedules/${masterId}?deleteMode=current&instanceDate=${encodeURIComponent(fourthOccurrence)}`)
        .set('Cookie', [accessTokenCookie]);
      expect(delCurrent.status).toBe(200);

      const masterAfterDelete = await Schedule.findById(masterId).lean();
      expect(masterAfterDelete).not.toBeNull();
      expect(masterAfterDelete?.recurrence?.exceptions?.map((d: Date) => d.toISOString())).toContain(
        fourthOccurrence
      );
    });

    it('rejects invalid instanceDate and missing instance target for mode current', async () => {
      const created = await request(app)
        .post('/api/schedules')
        .set('Cookie', [accessTokenCookie])
        .send({
          title: 'Rec Guard',
          startTime: '2027-08-01T02:00:00.000Z',
          endTime: '2027-08-01T03:00:00.000Z',
          recurrence: { type: 'daily', interval: 1, count: 5 },
        });
      expect(created.status).toBe(201);
      const masterId = created.body._id;

      const badDate = await request(app)
        .put(`/api/schedules/${masterId}`)
        .set('Cookie', [accessTokenCookie])
        .send({ recurrenceEditMode: 'current', instanceDate: 'not-a-date' });
      expect(badDate.status).toBe(400);

      const missingTarget = await request(app)
        .put(`/api/schedules/${masterId}`)
        .set('Cookie', [accessTokenCookie])
        .send({ recurrenceEditMode: 'current', title: 'Should fail' });
      expect(missingTarget.status).toBe(400);
    });
  });

  describe('REC-11: custom recurrence requires daysOfWeek and exceptions match exact instant', () => {
    it('rejects custom recurrence without daysOfWeek on create, update, and ICS import', async () => {
      const createNoDays = await request(app)
        .post('/api/schedules')
        .set('Cookie', [accessTokenCookie])
        .send({
          title: 'Invalid Custom',
          startTime: '2027-09-01T02:00:00.000Z',
          endTime: '2027-09-01T03:00:00.000Z',
          recurrence: { type: 'custom', interval: 1 },
        });
      expect(createNoDays.status).toBe(400);

      const createEmptyDays = await request(app)
        .post('/api/schedules')
        .set('Cookie', [accessTokenCookie])
        .send({
          title: 'Invalid Custom Empty',
          startTime: '2027-09-01T02:00:00.000Z',
          endTime: '2027-09-01T03:00:00.000Z',
          recurrence: { type: 'custom', interval: 1, daysOfWeek: [] },
        });
      expect(createEmptyDays.status).toBe(400);

      const importNoDays = await request(app)
        .post('/api/schedules/import-ics')
        .set('Cookie', [accessTokenCookie])
        .send({
          events: [
            {
              title: 'Imported Custom',
              startTime: '2027-09-01T02:00:00.000Z',
              endTime: '2027-09-01T03:00:00.000Z',
              recurrence: { type: 'custom', interval: 1, daysOfWeek: [] },
            },
          ],
        });
      expect(importNoDays.status).toBe(400);

      const validCustom = await request(app)
        .post('/api/schedules')
        .set('Cookie', [accessTokenCookie])
        .send({
          title: 'Valid Custom MW',
          startTime: '2027-09-06T02:00:00.000Z',
          endTime: '2027-09-06T03:00:00.000Z',
          recurrence: { type: 'custom', interval: 1, daysOfWeek: [1, 3], count: 4 },
        });
      expect(validCustom.status).toBe(201);

      const updateToInvalidCustom = await request(app)
        .put(`/api/schedules/${validCustom.body._id}`)
        .set('Cookie', [accessTokenCookie])
        .send({
          recurrenceEditMode: 'all',
          recurrence: { type: 'custom', interval: 2, daysOfWeek: [] },
        });
      expect(updateToInvalidCustom.status).toBe(400);
    });

    it('never expands custom recurrence without daysOfWeek as daily and exports null RRULE', () => {
      const legacyBrokenCustom: any = {
        _id: 'custom-no-days',
        startTime: '2027-09-01T02:00:00.000Z',
        endTime: '2027-09-01T03:00:00.000Z',
        recurrence: { type: 'custom', interval: 1, daysOfWeek: [] },
      };
      const expanded = expandRecurringEvents(
        [legacyBrokenCustom],
        new Date('2027-09-01T00:00:00.000Z'),
        new Date('2027-09-10T00:00:00.000Z')
      );
      expect(expanded).toEqual([]);
      expect(
        buildRRule({ type: 'custom', interval: 1, daysOfWeek: [] }, new Date('2027-09-01T02:00:00.000Z'), 'Asia/Ho_Chi_Minh')
      ).toBeNull();
    });

    it('matches exceptions by exact timestamp rather than day-only and splits same-day exceptions accurately', () => {
      // Morning 09:00 VN (02:00Z) daily series; an exception at 14:00 VN (07:00Z) on the SAME day must NOT hide 09:00 VN
      const morningSeries: any = {
        _id: 'morning',
        startTime: '2027-10-01T02:00:00.000Z',
        endTime: '2027-10-01T03:00:00.000Z',
        recurrence: {
          type: 'daily',
          interval: 1,
          count: 4,
          exceptions: ['2027-10-02T07:00:00.000Z'], // 14:00 VN on 02/10, NOT 09:00 VN
        },
      };

      const expandedMorning = expandRecurringEvents(
        [morningSeries],
        new Date('2027-10-01T00:00:00.000Z'),
        new Date('2027-10-05T00:00:00.000Z'),
        'Asia/Ho_Chi_Minh'
      );
      expect(expandedMorning.map((e) => e.startTime)).toEqual([
        '2027-10-01T02:00:00.000Z',
        '2027-10-02T02:00:00.000Z',
        '2027-10-03T02:00:00.000Z',
        '2027-10-04T02:00:00.000Z',
      ]);

      // Exact-instant exception hides only that exact occurrence
      const afternoonSeries: any = {
        _id: 'afternoon',
        startTime: '2027-10-01T07:00:00.000Z',
        endTime: '2027-10-01T08:00:00.000Z',
        recurrence: {
          type: 'daily',
          interval: 1,
          count: 4,
          exceptions: ['2027-10-02T07:00:00.000Z'],
        },
      };
      const expandedAfternoon = expandRecurringEvents(
        [afternoonSeries],
        new Date('2027-10-01T00:00:00.000Z'),
        new Date('2027-10-05T00:00:00.000Z'),
        'Asia/Ho_Chi_Minh'
      );
      expect(expandedAfternoon.map((e) => e.startTime)).toEqual([
        '2027-10-01T07:00:00.000Z',
        '2027-10-03T07:00:00.000Z',
        '2027-10-04T07:00:00.000Z',
      ]);

      // splitExceptions differentiates instants on the same day
      const { before, fromOccurrence } = splitExceptions(
        ['2027-10-02T02:00:00.000Z', '2027-10-02T07:00:00.000Z'],
        new Date('2027-10-02T07:00:00.000Z')
      );
      expect(before.map((d) => d.toISOString())).toEqual(['2027-10-02T02:00:00.000Z']);
      expect(fromOccurrence.map((d) => d.toISOString())).toEqual(['2027-10-02T07:00:00.000Z']);
    });

    it('keeps skipped occurrences excluded when shifting a series time in mode all', async () => {
      const created = await request(app)
        .post('/api/schedules')
        .set('Cookie', [accessTokenCookie])
        .send({
          title: 'Shiftable Series',
          startTime: '2027-11-01T02:00:00.000Z', // 09:00 VN
          endTime: '2027-11-01T03:00:00.000Z',
          recurrence: { type: 'daily', interval: 1, count: 3 },
        });
      expect(created.status).toBe(201);
      const masterId = created.body._id;

      // Skip 2nd occurrence (2027-11-02T02:00:00.000Z)
      const secondOcc = '2027-11-02T02:00:00.000Z';
      const delRes = await request(app)
        .delete(`/api/schedules/${masterId}?deleteMode=current&instanceDate=${encodeURIComponent(secondOcc)}`)
        .set('Cookie', [accessTokenCookie]);
      expect(delRes.status).toBe(200);

      // Shift entire series +2h (09:00 VN -> 11:00 VN)
      const shiftRes = await request(app)
        .put(`/api/schedules/${masterId}`)
        .set('Cookie', [accessTokenCookie])
        .send({
          recurrenceEditMode: 'all',
          startTime: '2027-11-01T04:00:00.000Z',
          endTime: '2027-11-01T05:00:00.000Z',
        });
      expect(shiftRes.status).toBe(200);

      const listRes = await request(app)
        .get('/api/schedules?startTime=2027-10-31T00:00:00.000Z&endTime=2027-11-05T00:00:00.000Z')
        .set('Cookie', [accessTokenCookie]);
      expect(listRes.status).toBe(200);
      const titles = listRes.body.filter((e: any) => e.title === 'Shiftable Series');
      expect(titles.map((e: any) => e.startTime)).toEqual([
        '2027-11-01T04:00:00.000Z',
        '2027-11-03T04:00:00.000Z',
      ]);
    });
  });
});
