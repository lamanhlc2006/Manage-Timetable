/**
 * REC-03..08: editing one occurrence / from here on / the whole series.
 * Run with both TZ=UTC and TZ=Asia/Ho_Chi_Minh.
 */
jest.mock('../src/models/Schedule', () => ({
  Schedule: {
    findById: jest.fn(),
    find: jest.fn(),
    create: jest.fn(),
    updateMany: jest.fn(),
    findByIdAndDelete: jest.fn(),
    deleteMany: jest.fn(),
  },
}));
jest.mock('../src/models/User', () => ({
  User: { findById: jest.fn() },
}));
jest.mock('../src/models/Notification', () => ({
  Notification: { create: jest.fn(), insertMany: jest.fn(), deleteMany: jest.fn() },
}));
jest.mock('../src/models/FocusSession', () => ({
  __esModule: true,
  default: { updateMany: jest.fn() },
}));
jest.mock('../src/models/ReminderLog', () => ({
  ReminderLog: { deleteMany: jest.fn() },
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
import { User } from '../src/models/User';
import { Notification } from '../src/models/Notification';
import FocusSession from '../src/models/FocusSession';
import { ReminderLog } from '../src/models/ReminderLog';
import { checkScheduleConflicts, expandRecurringEvents } from '../src/config/recurrenceHelper';
import { updateSchedule, deleteSchedule } from '../src/controllers/scheduleController';
import {
  resolveOccurrenceTimes,
  shiftMasterTimes,
  countOccurrencesBefore,
  splitExceptions,
} from '../src/utils/recurrenceEdit';

const OWNER = '507f1f77bcf86cd799439011';
const ADMIN = '507f1f77bcf86cd799439099';
const MASTER_ID = '64b000000000000000000001';
const HOUR = 60 * 60 * 1000;

// Daily 09:00–10:00 VN from Thu 01/10/2026
const MASTER_START = new Date('2026-10-01T02:00:00.000Z');
const MASTER_END = new Date('2026-10-01T03:00:00.000Z');
const FIFTH = new Date('2026-10-05T02:00:00.000Z'); // 5th occurrence

const makeMaster = (recurrence: any = { type: 'daily', interval: 1, daysOfWeek: [], exceptions: [] }) => {
  const doc: any = {
    _id: MASTER_ID,
    title: 'Học Toán',
    startTime: MASTER_START,
    endTime: MASTER_END,
    createdBy: OWNER,
    status: 'pending',
    isAllDay: false,
    recurrence,
    save: jest.fn().mockResolvedValue(undefined),
    set: jest.fn((data: any) => Object.assign(doc, data)),
  };
  doc.toObject = () => ({ ...doc });
  return doc;
};

const setupMocks = (master: any) => {
  (Schedule.findById as jest.Mock).mockImplementation((id: string) => {
    const result = id === MASTER_ID ? master : { _id: id };
    const p: any = Promise.resolve(result);
    p.populate = () => Promise.resolve(result);
    return p;
  });
  (Schedule.create as jest.Mock).mockImplementation(async (data: any) => ({ _id: 'new1', ...data }));
  (Schedule.find as jest.Mock).mockReturnValue({ select: () => ({ lean: () => Promise.resolve([]) }) });
  (Schedule.updateMany as jest.Mock).mockResolvedValue({});
  (Schedule.findByIdAndDelete as jest.Mock).mockResolvedValue(master);
  (Schedule.deleteMany as jest.Mock).mockResolvedValue({});
  (Notification.deleteMany as jest.Mock).mockResolvedValue({});
  (FocusSession.updateMany as jest.Mock).mockResolvedValue({});
  (ReminderLog.deleteMany as jest.Mock).mockResolvedValue({});
  (User.findById as jest.Mock).mockReturnValue({ select: () => Promise.resolve({ bufferMinutes: 0 }) });
  (checkScheduleConflicts as jest.Mock).mockResolvedValue([]);
};

const buildApp = (userId = OWNER, role = 'user') => {
  const app = express();
  app.use(express.json());
  app.put('/api/schedules/:id', (req: any, _res, next) => {
    req.user = { _id: userId, role };
    next();
  }, updateSchedule);
  return app;
};

const virtualId = (d: Date) => `${MASTER_ID}_${d.getTime()}`;

describe('recurrenceEdit helpers', () => {
  it('resolveOccurrenceTimes defaults to the occurrence itself (REC-04)', () => {
    const r = resolveOccurrenceTimes(FIFTH, HOUR);
    expect(r.start.toISOString()).toBe(FIFTH.toISOString());
    expect(r.end.getTime() - r.start.getTime()).toBe(HOUR);
  });

  it('shiftMasterTimes keeps the first date and applies only the time shift (REC-03)', () => {
    const r = shiftMasterTimes(
      { start: MASTER_START, end: MASTER_END },
      FIFTH,
      new Date(FIFTH.getTime() + HOUR).toISOString(), // 10:00
      new Date(FIFTH.getTime() + 2.5 * HOUR).toISOString() // 11:30
    );
    expect(r.start.toISOString()).toBe('2026-10-01T03:00:00.000Z'); // 01/10 10:00 VN
    expect(r.end.toISOString()).toBe('2026-10-01T04:30:00.000Z'); // 01/10 11:30 VN
  });

  it('countOccurrencesBefore counts rule occurrences, exceptions included', () => {
    const master = makeMaster({ type: 'daily', interval: 1, exceptions: [new Date('2026-10-02T02:00:00Z')] });
    expect(countOccurrencesBefore(master, FIFTH)).toBe(4);
    expect(countOccurrencesBefore(master, MASTER_START)).toBe(0);
  });

  it('splitExceptions splits on the occurrence\'s local day', () => {
    const { before, fromOccurrence } = splitExceptions(
      [new Date('2026-10-02T02:00:00Z'), new Date('2026-10-05T02:00:00Z'), new Date('2026-10-07T02:00:00Z')],
      FIFTH
    );
    expect(before).toHaveLength(1);
    expect(fromOccurrence).toHaveLength(2);
  });
});

describe('PUT /schedules/:id on a recurring series', () => {
  it('rejects a virtual id without recurrenceEditMode (REC-07)', async () => {
    setupMocks(makeMaster());
    const res = await request(buildApp()).put(`/api/schedules/${virtualId(FIFTH)}`).send({ title: 'x' });
    expect(res.status).toBe(400);
  });

  it('"all" from the 5th occurrence keeps the series start date (REC-03)', async () => {
    const master = makeMaster();
    setupMocks(master);
    const res = await request(buildApp()).put(`/api/schedules/${virtualId(FIFTH)}`).send({
      recurrenceEditMode: 'all',
      startTime: new Date(FIFTH.getTime() + HOUR).toISOString(),
      endTime: new Date(FIFTH.getTime() + 2 * HOUR).toISOString(),
      recurrence: { type: 'daily', interval: 1 },
    });
    expect(res.status).toBe(200);
    expect(master.startTime.toISOString()).toBe('2026-10-01T03:00:00.000Z');
    expect(master.endTime.toISOString()).toBe('2026-10-01T04:00:00.000Z');
    expect(master.save).toHaveBeenCalled();
  });

  it('"all" with a new rule keeps existing exceptions (REC-08)', async () => {
    const exc = new Date('2026-10-03T02:00:00Z');
    const master = makeMaster({ type: 'daily', interval: 1, exceptions: [exc] });
    setupMocks(master);
    await request(buildApp()).put(`/api/schedules/${virtualId(FIFTH)}`).send({
      recurrenceEditMode: 'all',
      recurrence: { type: 'daily', interval: 2 },
    });
    expect(master.recurrence.interval).toBe(2);
    expect(master.recurrence.exceptions).toEqual([exc]);
  });

  it('status-only "current" edit lands on that occurrence, owned by the series owner (REC-04, REC-06)', async () => {
    const master = makeMaster();
    setupMocks(master);
    const res = await request(buildApp(ADMIN, 'admin')).put(`/api/schedules/${virtualId(FIFTH)}`).send({
      recurrenceEditMode: 'current',
      status: 'completed',
    });
    expect(res.status).toBe(200);
    const created = (Schedule.create as jest.Mock).mock.calls[0][0];
    expect(created.startTime.toISOString()).toBe(FIFTH.toISOString());
    expect(created.endTime.getTime() - created.startTime.getTime()).toBe(HOUR);
    expect(created.createdBy).toBe(OWNER);
    expect(created.status).toBe('completed');
    expect(master.recurrence.exceptions.map((d: Date) => d.toISOString())).toEqual([FIFTH.toISOString()]);
  });

  it('"future" from the 4th of a count=10 series keeps 10 occurrences in total (REC-05)', async () => {
    const fourth = new Date('2026-10-04T02:00:00.000Z');
    const master = makeMaster({ type: 'daily', interval: 1, count: 10, exceptions: [] });
    setupMocks(master);
    const res = await request(buildApp()).put(`/api/schedules/${virtualId(fourth)}`).send({
      recurrenceEditMode: 'future',
      title: 'Học Toán (phòng mới)',
    });
    expect(res.status).toBe(200);

    const created = (Schedule.create as jest.Mock).mock.calls[0][0];
    expect(created.startTime.toISOString()).toBe(fourth.toISOString());
    expect(created.recurrence.count).toBe(7);
    expect(master.recurrence.count).toBe(3);

    const range = [new Date('2026-09-01T00:00:00Z'), new Date('2026-12-31T00:00:00Z')] as const;
    const oldOcc = expandRecurringEvents([master.toObject()], ...range);
    const newOcc = expandRecurringEvents([{ _id: 'new1', ...created }], ...range);
    expect(oldOcc.length + newOcc.length).toBe(10);
    const starts = [...oldOcc, ...newOcc].map((e) => e.startTime);
    expect(new Set(starts).size).toBe(10); // no duplicates
  });

  it('"future" on a non-recurring event is rejected (REC-05c)', async () => {
    setupMocks(makeMaster({ type: 'none', interval: 1 }));
    const res = await request(buildApp()).put(`/api/schedules/${MASTER_ID}`).send({
      recurrenceEditMode: 'future',
      title: 'x',
    });
    expect(res.status).toBe(400);
    expect(Schedule.create).not.toHaveBeenCalled();
  });
});

describe('DELETE /schedules/:id on an occurrence (PWA-02)', () => {
  const buildDeleteApp = () => {
    const app = express();
    app.delete('/api/schedules/:id', (req: any, _res, next) => {
      req.user = { _id: OWNER, role: 'user' };
      next();
    }, deleteSchedule);
    return app;
  };

  it('rejects a virtual id without deleteMode instead of deleting the whole series', async () => {
    const master = makeMaster();
    setupMocks(master);
    const res = await request(buildDeleteApp()).delete(`/api/schedules/${virtualId(FIFTH)}`);
    expect(res.status).toBe(400);
    expect(master.save).not.toHaveBeenCalled();
  });

  it('deleteMode=current only skips that occurrence', async () => {
    const master = makeMaster();
    setupMocks(master);
    const res = await request(buildDeleteApp()).delete(`/api/schedules/${virtualId(FIFTH)}?deleteMode=current`);
    expect(res.status).toBe(200);
    expect(master.recurrence.exceptions.map((d: Date) => d.toISOString())).toEqual([FIFTH.toISOString()]);
  });

  it('deleteMode=future truncates the series before that occurrence and drops later exceptions', async () => {
    const master = makeMaster();
    setupMocks(master);
    const res = await request(buildDeleteApp()).delete(`/api/schedules/${virtualId(FIFTH)}?deleteMode=future`);
    expect(res.status).toBe(200);
    expect(master.recurrence.endDate).toBeInstanceOf(Date);
    expect(master.recurrence.endDate.getTime()).toBeLessThan(FIFTH.getTime());
    expect(Schedule.deleteMany).toHaveBeenCalledWith({
      parentEvent: MASTER_ID,
      startTime: { $gte: FIFTH },
    });

    const kept = expandRecurringEvents(
      [master.toObject()],
      new Date('2026-09-30T00:00:00Z'),
      new Date('2026-10-31T00:00:00Z')
    );
    expect(kept).toHaveLength(4);
    expect(kept.every((e) => new Date(e.startTime).getTime() < FIFTH.getTime())).toBe(true);
  });

  it('deleteMode=all deletes the master and any child exceptions', async () => {
    const master = makeMaster();
    setupMocks(master);
    const res = await request(buildDeleteApp()).delete(`/api/schedules/${virtualId(FIFTH)}?deleteMode=all`);
    expect(res.status).toBe(200);
    expect(Schedule.findByIdAndDelete).toHaveBeenCalledWith(MASTER_ID);
    expect(Schedule.deleteMany).toHaveBeenCalledWith({ parentEvent: MASTER_ID });
  });
});
