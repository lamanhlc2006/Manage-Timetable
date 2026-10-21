/**
 * POM-03: a focus session can only link an event the user can see.
 * POM-04: bad input → 400, not 500.
 */
jest.mock('../src/models/FocusSession', () => ({
  __esModule: true,
  default: { create: jest.fn() },
}));
jest.mock('../src/models/Schedule', () => ({
  Schedule: { findById: jest.fn() },
}));
jest.mock('../src/models/Group', () => ({
  Group: { findById: jest.fn() },
}));

import express from 'express';
import request from 'supertest';
import FocusSession from '../src/models/FocusSession';
import { Schedule } from '../src/models/Schedule';
import { Group } from '../src/models/Group';
import { createFocusSession } from '../src/controllers/focusSessionController';

const ME = '507f1f77bcf86cd799439011';
const OTHER = '507f1f77bcf86cd799439022';
const EVENT = '64b0000000000000000000ee';

const app = express();
app.use(express.json());
app.use((req: any, _res, next) => { req.user = { _id: ME, role: 'user' }; next(); });
app.post('/api/focus-sessions', createFocusSession);

const mockEvent = (doc: any) =>
  (Schedule.findById as jest.Mock).mockReturnValue({ select: () => ({ lean: () => Promise.resolve(doc) }) });

beforeEach(() => {
  (FocusSession.create as jest.Mock).mockImplementation(async (d: any) => d);
  (Group.findById as jest.Mock).mockResolvedValue(null);
});

describe('createFocusSession', () => {
  it('rejects linking someone else\'s private event (POM-03)', async () => {
    mockEvent({ createdBy: OTHER });
    const res = await request(app).post('/api/focus-sessions').send({ scheduleId: EVENT, durationMinutes: 25 });
    expect(res.status).toBe(404);
    expect(FocusSession.create).not.toHaveBeenCalled();
  });

  it('accepts the user\'s own event, also via an occurrence id', async () => {
    mockEvent({ createdBy: ME });
    const res = await request(app).post('/api/focus-sessions')
      .send({ scheduleId: `${EVENT}_1760000000000`, durationMinutes: 25 });
    expect(res.status).toBe(201);
    expect((FocusSession.create as jest.Mock).mock.calls[0][0].scheduleId).toBe(EVENT);
  });

  it.each([
    [{ durationMinutes: 'abc' }],
    [{ durationMinutes: 25, sessionType: { $ne: 'focus' } }],
    [{ durationMinutes: 25, sessionType: 'nap' }],
  ])('invalid input %o → 400 (POM-04)', async (body) => {
    const res = await request(app).post('/api/focus-sessions').send(body);
    expect(res.status).toBe(400);
  });
});
