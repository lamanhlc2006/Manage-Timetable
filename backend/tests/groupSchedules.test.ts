/**
 * GRP-01/02/03: events can be attached to a group, owner/editors can manage them,
 * viewers and outsiders cannot, and the group calendar expands recurring events.
 */
jest.mock('../src/models/Schedule', () => ({
  Schedule: { findById: jest.fn(), create: jest.fn(), find: jest.fn(), findByIdAndDelete: jest.fn(), deleteMany: jest.fn() },
}));
jest.mock('../src/models/Group', () => ({
  Group: { findById: jest.fn() },
}));
jest.mock('../src/models/User', () => ({
  User: { findById: jest.fn(), find: jest.fn() },
}));
jest.mock('../src/models/Notification', () => ({
  Notification: { create: jest.fn(), insertMany: jest.fn(), deleteMany: jest.fn().mockResolvedValue({}) },
}));
jest.mock('../src/models/FocusSession', () => ({
  __esModule: true,
  default: { updateMany: jest.fn().mockResolvedValue({}) },
}));
jest.mock('../src/models/ReminderLog', () => ({
  ReminderLog: { deleteMany: jest.fn().mockResolvedValue({}) },
}));
jest.mock('../src/services/googleCalendarService', () => ({
  queueGoogleDeletes: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/config/socket', () => ({
  emitScheduleCreated: jest.fn(),
  emitScheduleUpdated: jest.fn(),
  emitScheduleDeleted: jest.fn(),
  emitSchedulesChanged: jest.fn(),
}));
jest.mock('../src/config/recurrenceHelper', () => {
  const actual = jest.requireActual('../src/config/recurrenceHelper');
  return { ...actual, checkScheduleConflicts: jest.fn(), suggestNextAvailableSlot: jest.fn() };
});

import express from 'express';
import request from 'supertest';
import { Schedule } from '../src/models/Schedule';
import { Group } from '../src/models/Group';
import { User } from '../src/models/User';
import { checkScheduleConflicts } from '../src/config/recurrenceHelper';
import { emitScheduleCreated } from '../src/config/socket';
import { createSchedule, updateSchedule, deleteSchedule } from '../src/controllers/scheduleController';
import { getGroupSchedules } from '../src/controllers/groupController';
import { getGroupRole } from '../src/utils/groupAccess';

const OWNER = '507f1f77bcf86cd799439001';
const EDITOR = '507f1f77bcf86cd799439002';
const VIEWER = '507f1f77bcf86cd799439003';
const OUTSIDER = '507f1f77bcf86cd799439004';
const GROUP_ID = '64b0000000000000000000aa';
const EVENT_ID = '64b0000000000000000000ee';

const group: any = {
  _id: GROUP_ID,
  owner: OWNER,
  members: [
    { user: EDITOR, role: 'editor' },
    { user: VIEWER, role: 'viewer' },
  ],
};

const buildApp = (userId: string) => {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.user = { _id: userId, role: 'user' };
    next();
  });
  app.post('/api/schedules', createSchedule);
  app.put('/api/schedules/:id', updateSchedule);
  app.delete('/api/schedules/:id', deleteSchedule);
  app.get('/api/groups/:id/schedules', getGroupSchedules);
  return app;
};

const groupEvent = () => {
  const doc: any = {
    _id: EVENT_ID,
    title: 'Họp nhóm',
    startTime: new Date('2026-10-21T02:00:00Z'),
    endTime: new Date('2026-10-21T03:00:00Z'),
    createdBy: OWNER,
    group: GROUP_ID,
    isAllDay: false,
    recurrence: { type: 'none', interval: 1 },
    save: jest.fn().mockResolvedValue(undefined),
    set: jest.fn((data: any) => Object.assign(doc, data)),
  };
  return doc;
};

const thenable = (value: any) => {
  const p: any = Promise.resolve(value);
  p.populate = () => thenable(value);
  p.lean = () => Promise.resolve(value);
  p.select = () => thenable(value);
  return p;
};

beforeEach(() => {
  (Group.findById as jest.Mock).mockResolvedValue(group);
  (User.findById as jest.Mock).mockReturnValue({ select: () => Promise.resolve({ bufferMinutes: 0 }) });
  (checkScheduleConflicts as jest.Mock).mockResolvedValue([]);
  (Schedule.find as jest.Mock).mockReturnValue(thenable([]));
  (Schedule.create as jest.Mock).mockImplementation(async (data: any) => ({ _id: 'new1', ...data }));
});

describe('getGroupRole', () => {
  it('maps owner / editor / viewer / outsider', () => {
    expect(getGroupRole(group, OWNER)).toBe('owner');
    expect(getGroupRole(group, EDITOR)).toBe('editor');
    expect(getGroupRole(group, VIEWER)).toBe('viewer');
    expect(getGroupRole(group, OUTSIDER)).toBeNull();
  });
});

describe('create a group event (GRP-01)', () => {
  const body = {
    title: 'Họp nhóm',
    startTime: '2026-10-21T02:00:00Z',
    endTime: '2026-10-21T03:00:00Z',
    group: GROUP_ID,
  };

  beforeEach(() => {
    (Schedule.findById as jest.Mock).mockImplementation((id: string) => thenable({ _id: id, group: GROUP_ID }));
  });

  it('editor can add an event to the group; members get it in realtime', async () => {
    const res = await request(buildApp(EDITOR)).post('/api/schedules').send(body);
    expect(res.status).toBe(201);
    expect((Schedule.create as jest.Mock).mock.calls[0][0].group).toBe(GROUP_ID);
    const notified = (emitScheduleCreated as jest.Mock).mock.calls.map((c) => c[0]);
    expect(notified).toEqual(expect.arrayContaining([EDITOR, OWNER, VIEWER]));
  });

  it('viewer and outsider cannot', async () => {
    expect((await request(buildApp(VIEWER)).post('/api/schedules').send(body)).status).toBe(403);
    expect((await request(buildApp(OUTSIDER)).post('/api/schedules').send(body)).status).toBe(403);
    expect(Schedule.create).not.toHaveBeenCalled();
  });
});

describe('edit/delete a group event created by someone else (GRP-02)', () => {
  let doc: any;
  beforeEach(() => {
    doc = groupEvent();
    (Schedule.findById as jest.Mock).mockImplementation(() => thenable(doc));
  });

  it('editor can edit, and conflicts are checked on the owner\'s calendar (CAL-20)', async () => {
    const res = await request(buildApp(EDITOR)).put(`/api/schedules/${EVENT_ID}`).send({ title: 'Họp nhóm (dời phòng)' });
    expect(res.status).toBe(200);
    expect(doc.title).toBe('Họp nhóm (dời phòng)');
    expect((checkScheduleConflicts as jest.Mock).mock.calls[0][0]).toBe(OWNER);
  });

  it('viewer and outsider cannot edit or delete', async () => {
    for (const user of [VIEWER, OUTSIDER]) {
      expect((await request(buildApp(user)).put(`/api/schedules/${EVENT_ID}`).send({ title: 'x' })).status).toBe(403);
      expect((await request(buildApp(user)).delete(`/api/schedules/${EVENT_ID}`)).status).toBe(403);
    }
    expect(doc.save).not.toHaveBeenCalled();
    expect(Schedule.findByIdAndDelete).not.toHaveBeenCalled();
  });

  it('editor can delete', async () => {
    const res = await request(buildApp(EDITOR)).delete(`/api/schedules/${EVENT_ID}`);
    expect(res.status).toBe(200);
    expect(Schedule.findByIdAndDelete).toHaveBeenCalledWith(EVENT_ID);
  });
});

describe('group calendar (GRP-03)', () => {
  it('expands recurring group events and is members-only', async () => {
    const weekly = {
      _id: 'w1',
      title: 'Sinh hoạt lớp',
      startTime: new Date('2026-10-05T02:00:00Z'), // Mon 09:00 VN
      endTime: new Date('2026-10-05T03:00:00Z'),
      group: GROUP_ID,
      recurrence: { type: 'weekly', interval: 1, daysOfWeek: [1] },
    };
    (Schedule.find as jest.Mock).mockReturnValue(thenable([weekly]));

    const res = await request(buildApp(VIEWER))
      .get(`/api/groups/${GROUP_ID}/schedules`)
      .query({ startTime: '2026-10-01T00:00:00Z', endTime: '2026-10-31T23:59:59Z' });
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(4); // 05, 12, 19, 26 Oct

    expect((await request(buildApp(OUTSIDER)).get(`/api/groups/${GROUP_ID}/schedules`)).status).toBe(403);
  });
});
