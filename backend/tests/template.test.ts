/**
 * TPL-01: a private template of another user can't be applied.
 * TPL-02: occurrences are computed on the user's wall clock, independent of server TZ.
 * TPL-03: overlaps are reported (409) unless forced; zod rejects end <= start.
 */
jest.mock('../src/models/Template', () => ({
  Template: { findOne: jest.fn() },
}));
jest.mock('../src/models/Schedule', () => ({
  Schedule: { insertMany: jest.fn() },
}));
jest.mock('../src/config/recurrenceHelper', () => ({
  checkScheduleConflicts: jest.fn(),
}));
jest.mock('../src/config/socket', () => ({
  emitSchedulesChanged: jest.fn(),
}));

import express from 'express';
import request from 'supertest';
import { Template } from '../src/models/Template';
import { Schedule } from '../src/models/Schedule';
import { checkScheduleConflicts } from '../src/config/recurrenceHelper';
import { emitSchedulesChanged } from '../src/config/socket';
import { applyTemplate, buildTemplateOccurrences } from '../src/controllers/templateController';
import { validate } from '../src/middlewares/validateMiddleware';
import { applyTemplateSchema, createTemplateSchema, idParams } from '../src/validations';

const ME = '507f1f77bcf86cd799439011';
const TPL = '64b0000000000000000000aa';

const app = express();
app.use(express.json());
app.use((req: any, _res, next) => { req.user = { _id: ME, role: 'user', timezone: 'Asia/Ho_Chi_Minh' }; next(); });
app.post('/api/templates/:id/apply', validate({ params: idParams, body: applyTemplateSchema }), applyTemplate);

const template = {
  category: 'Học tập',
  events: [
    { title: 'Toán', dayOffset: 0, startHour: 7, startMinute: 30, endHour: 9, endMinute: 0 },
    { title: 'Văn', dayOffset: 2, startHour: 13, startMinute: 0, endHour: 14, endMinute: 30 },
  ],
};

beforeEach(() => {
  (Schedule.insertMany as jest.Mock).mockImplementation(async (docs: any[]) => docs);
  (checkScheduleConflicts as jest.Mock).mockResolvedValue([]);
});

describe('buildTemplateOccurrences (TPL-02)', () => {
  it('places events on the picked day in the given timezone', () => {
    const occ = buildTemplateOccurrences(template.events as any, '2026-11-16', 'Asia/Ho_Chi_Minh');
    // 07:30 in UTC+7 on Monday 16/11 = 00:30Z the same day
    expect(occ[0].start.toISOString()).toBe('2026-11-16T00:30:00.000Z');
    expect(occ[0].end.toISOString()).toBe('2026-11-16T02:00:00.000Z');
    // dayOffset 2 → Wednesday 18/11 13:00 local
    expect(occ[1].start.toISOString()).toBe('2026-11-18T06:00:00.000Z');
  });

  it('rolls dayOffset across month ends', () => {
    const occ = buildTemplateOccurrences([{ title: 'x', dayOffset: 2, startHour: 8, startMinute: 0, endHour: 9, endMinute: 0 }] as any, '2026-11-30', 'UTC');
    expect(occ[0].start.toISOString()).toBe('2026-12-02T08:00:00.000Z');
  });
});

describe('POST /api/templates/:id/apply', () => {
  it('only looks up system templates or the caller\'s own (TPL-01)', async () => {
    (Template.findOne as jest.Mock).mockResolvedValue(null);
    const res = await request(app).post(`/api/templates/${TPL}/apply`).send({ startDate: '2026-11-16' });
    expect(res.status).toBe(404);
    const query = (Template.findOne as jest.Mock).mock.calls[0][0];
    expect(query.$or).toEqual([{ isSystem: true }, { createdBy: ME }]);
  });

  it('reads an ISO start instant as the user\'s local day (TPL-02)', async () => {
    (Template.findOne as jest.Mock).mockResolvedValue(template);
    // What dayjs().startOf('isoWeek').toISOString() sends from UTC+7 for Monday 16/11
    const res = await request(app).post(`/api/templates/${TPL}/apply`).send({ startDate: '2026-11-15T17:00:00.000Z' });
    expect(res.status).toBe(201);
    const docs = (Schedule.insertMany as jest.Mock).mock.calls[0][0];
    expect(docs[0].startTime.toISOString()).toBe('2026-11-16T00:30:00.000Z');
    expect(emitSchedulesChanged).toHaveBeenCalledWith(ME, expect.objectContaining({ reason: 'template', count: 2 }));
  });

  it('returns 409 with the overlapping events, creates nothing (TPL-03)', async () => {
    (Template.findOne as jest.Mock).mockResolvedValue(template);
    (checkScheduleConflicts as jest.Mock).mockResolvedValueOnce([{ title: 'Họp' }]).mockResolvedValue([]);
    const res = await request(app).post(`/api/templates/${TPL}/apply`).send({ startDate: '2026-11-16' });
    expect(res.status).toBe(409);
    expect(res.body.conflicts).toHaveLength(1);
    expect(res.body.conflicts[0].conflictsWith).toEqual(['Họp']);
    expect(Schedule.insertMany).not.toHaveBeenCalled();
  });

  it('creates anyway when forced', async () => {
    (Template.findOne as jest.Mock).mockResolvedValue(template);
    (checkScheduleConflicts as jest.Mock).mockResolvedValue([{ title: 'Họp' }]);
    const res = await request(app).post(`/api/templates/${TPL}/apply`).send({ startDate: '2026-11-16', force: true });
    expect(res.status).toBe(201);
    expect(checkScheduleConflicts).not.toHaveBeenCalled();
  });
});

describe('createTemplateSchema (TPL-03)', () => {
  it('rejects an event that ends before it starts', () => {
    const result = createTemplateSchema.safeParse({
      name: 'x',
      events: [{ title: 'a', startHour: 10, endHour: 9 }],
    });
    expect(result.success).toBe(false);
  });
});
