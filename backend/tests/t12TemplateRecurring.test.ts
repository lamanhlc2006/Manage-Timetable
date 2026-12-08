import express from 'express';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Template } from '../src/models/Template';
import { Schedule } from '../src/models/Schedule';
import '../src/models/User';
import { applyTemplate, resolveRepeatEndDate } from '../src/controllers/templateController';
import { expandRecurringEvents } from '../src/config/recurrenceHelper';
import { validate } from '../src/middlewares/validateMiddleware';
import { applyTemplateSchema, idParams } from '../src/validations';

jest.mock('../src/config/socket', () => ({
  emitSchedulesChanged: jest.fn(),
}));

let memoryServer: MongoMemoryServer | null = null;
jest.setTimeout(120000);

describe('T12 Template recurrence & empty guard (TPL-04, TPL-07)', () => {
  const userId = new mongoose.Types.ObjectId().toString();
  let templateId: string;
  let emptyTemplateId: string;

  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.user = { _id: new mongoose.Types.ObjectId(userId), role: 'user', timezone: 'Asia/Ho_Chi_Minh', bufferMinutes: 0 };
    next();
  });
  app.post('/api/templates/:id/apply', validate({ params: idParams, body: applyTemplateSchema }), applyTemplate);

  beforeAll(async () => {
    let uri = process.env.MONGO_TEST_URI;
    if (!uri) {
      memoryServer = await MongoMemoryServer.create();
      uri = memoryServer.getUri('manage-timetable-t12-test');
    }
    await mongoose.connect(uri);
    await Promise.all([Template.deleteMany({}), Schedule.deleteMany({})]);

    const tpl = await Template.create({
      name: 'Semester Week',
      category: 'Học tập',
      isSystem: true,
      events: [
        { title: 'Toán', dayOffset: 0, startHour: 7, startMinute: 30, endHour: 9, endMinute: 0 },
        { title: 'Lý', dayOffset: 2, startHour: 13, startMinute: 0, endHour: 14, endMinute: 30 },
      ],
    });
    templateId = tpl._id.toString();

    const emptyTpl = await Template.create({
      name: 'Empty Template',
      category: 'Học tập',
      isSystem: true,
      events: [],
    });
    emptyTemplateId = emptyTpl._id.toString();
  });

  beforeEach(async () => {
    await Schedule.deleteMany({});
  });

  afterAll(async () => {
    await Promise.all([Template.deleteMany({}), Schedule.deleteMany({})]);
    await mongoose.connection.close();
    if (memoryServer) await memoryServer.stop();
  });

  it('rejects repeatWeekly for templates longer than one week', async () => {
    const longTpl = await Template.create({
      name: 'Two Weeks',
      category: 'Học tập',
      isSystem: true,
      events: [
        { title: 'Tuần 1', dayOffset: 0, startHour: 8, startMinute: 0, endHour: 9, endMinute: 0 },
        { title: 'Tuần 2', dayOffset: 7, startHour: 8, startMinute: 0, endHour: 9, endMinute: 0 },
      ],
    });
    const res = await request(app).post(`/api/templates/${longTpl._id}/apply`).send({
      startDate: '2026-11-16',
      repeatWeekly: true,
      repeatUntil: '2026-12-31',
    });
    expect(res.status).toBe(400);
    expect(await Schedule.countDocuments()).toBe(0);

    const once = await request(app).post(`/api/templates/${longTpl._id}/apply`).send({ startDate: '2026-11-16' });
    expect(once.status).toBe(201);
  });

  it('rejects repeatWeekly without repeatUntil via zod validation', async () => {
    const res = await request(app).post(`/api/templates/${templateId}/apply`).send({
      startDate: '2026-11-16',
      repeatWeekly: true,
    });
    expect(res.status).toBe(400);
  });

  it('rejects repeatUntil earlier than startDate and rejects empty templates', async () => {
    const inverted = await request(app).post(`/api/templates/${templateId}/apply`).send({
      startDate: '2026-11-16',
      repeatWeekly: true,
      repeatUntil: '2026-11-10',
    });
    expect(inverted.status).toBe(400);

    const emptyRes = await request(app).post(`/api/templates/${emptyTemplateId}/apply`).send({
      startDate: '2026-11-16',
    });
    expect(emptyRes.status).toBe(400);
  });

  it('creates weekly recurring series through repeatUntil and expands them accurately in user timezone', async () => {
    const res = await request(app).post(`/api/templates/${templateId}/apply`).send({
      startDate: '2026-11-16', // Monday
      repeatWeekly: true,
      repeatUntil: '2026-12-02', // Wednesday 2 weeks later (Mon x3: 16/11, 23/11, 30/11; Wed x3: 18/11, 25/11, 02/12)
    });
    expect(res.status).toBe(201);
    expect(res.body.count).toBe(2);

    const created = await Schedule.find({ createdBy: userId }).sort({ startTime: 1 }).lean();
    expect(created).toHaveLength(2);
    expect(created[0].recurrence?.type).toBe('weekly');
    expect(created[0].recurrence?.interval).toBe(1);
    expect(created[0].recurrence?.daysOfWeek).toEqual([1]);
    expect(created[1].recurrence?.daysOfWeek).toEqual([3]);
    expect(new Date(created[0].recurrence!.endDate!).toISOString()).toBe(
      resolveRepeatEndDate('2026-12-02', 'Asia/Ho_Chi_Minh').toISOString()
    );

    const expanded = expandRecurringEvents(
      created as any,
      new Date('2026-11-01T00:00:00Z'),
      new Date('2026-12-31T23:59:59Z'),
      'Asia/Ho_Chi_Minh'
    );
    const mathStarts = expanded.filter((e) => e.title === 'Toán').map((e) => e.startTime);
    const physicsStarts = expanded.filter((e) => e.title === 'Lý').map((e) => e.startTime);
    expect(mathStarts).toEqual([
      '2026-11-16T00:30:00.000Z',
      '2026-11-23T00:30:00.000Z',
      '2026-11-30T00:30:00.000Z',
    ]);
    expect(physicsStarts).toEqual([
      '2026-11-18T06:00:00.000Z',
      '2026-11-25T06:00:00.000Z',
      '2026-12-02T06:00:00.000Z',
    ]);
  });

  it('detects conflicts in later recurring weeks before saving unless forced', async () => {
    // Existing event in week 2 on Monday 23/11 07:30-08:30 VN
    await Schedule.create({
      title: 'Thi giữa kỳ',
      startTime: new Date('2026-11-23T00:30:00.000Z'),
      endTime: new Date('2026-11-23T01:30:00.000Z'),
      createdBy: userId,
      status: 'pending',
    });

    const conflictRes = await request(app).post(`/api/templates/${templateId}/apply`).send({
      startDate: '2026-11-16',
      repeatWeekly: true,
      repeatUntil: '2026-12-02',
    });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.conflicts).toHaveLength(1);
    expect(conflictRes.body.conflicts[0].conflictsWith).toContain('Thi giữa kỳ');

    const forcedRes = await request(app).post(`/api/templates/${templateId}/apply`).send({
      startDate: '2026-11-16',
      repeatWeekly: true,
      repeatUntil: '2026-12-02',
      force: true,
    });
    expect(forcedRes.status).toBe(201);
  });
});
