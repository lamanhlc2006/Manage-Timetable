/**
 * NOT-01: each occurrence must be reminded exactly once, no matter how many
 * cron ticks fall inside the reminder window. Models are mocked; ReminderLog
 * mimics the unique index by throwing E11000 on a repeated key.
 * Run with both TZ=UTC and TZ=Asia/Ho_Chi_Minh.
 */
jest.mock('../src/models/Schedule', () => ({ Schedule: { find: jest.fn(), updateOne: jest.fn() } }));
jest.mock('../src/models/Notification', () => ({ Notification: { create: jest.fn() } }));
jest.mock('../src/models/ReminderLog', () => ({ ReminderLog: { create: jest.fn() } }));
jest.mock('../src/config/webPushConfig', () => ({ sendWebPushNotificationToUser: jest.fn() }));
jest.mock('../src/config/socket', () => ({ emitNotificationNew: jest.fn() }));
jest.mock('../src/services/emailService', () => ({ sendReminderEmail: jest.fn() }));

import { Schedule } from '../src/models/Schedule';
import { Notification } from '../src/models/Notification';
import { ReminderLog } from '../src/models/ReminderLog';
import { sendWebPushNotificationToUser } from '../src/config/webPushConfig';
import { sendReminderEmail } from '../src/services/emailService';
import { runReminderTick } from '../src/services/reminderCron';

const MINUTE = 60 * 1000;

const owner = (overrides: any = {}) => ({
  _id: 'user1',
  email: 'u@example.com',
  isActive: true,
  emailNotifications: true,
  ...overrides,
});

const dailyAt9 = (overrides: any = {}) => ({
  _id: 'daily9',
  title: 'Học tiếng Anh',
  status: 'pending',
  startTime: new Date('2026-07-06T02:00:00.000Z'), // 09:00 VN
  endTime: new Date('2026-07-06T03:00:00.000Z'),
  reminderMinutes: 30,
  createdBy: owner(),
  recurrence: { type: 'daily', interval: 1, daysOfWeek: [], exceptions: [] },
  ...overrides,
});

const meetingAt9 = () => ({
  _id: 'once',
  title: 'Họp',
  status: 'pending',
  startTime: new Date('2026-07-07T02:00:00.000Z'),
  endTime: new Date('2026-07-07T03:00:00.000Z'),
  reminderMinutes: 15,
  createdBy: owner(),
});

let staticSchedules: any[];
let recurringSchedules: any[];
let logKeys: Set<string>;

const setup = () => {
  logKeys = new Set();
  staticSchedules = [];
  recurringSchedules = [];

  // Schedule.find(query).populate(...) — only the static query filters on reminderSent
  (Schedule.find as jest.Mock).mockImplementation((query: any) => ({
    populate: jest.fn().mockResolvedValue(
      query.reminderSent ? staticSchedules.filter((s) => !s.reminderSent) : recurringSchedules
    ),
  }));
  (Schedule.updateOne as jest.Mock).mockImplementation(async (filter: any) => {
    const s = staticSchedules.find((x) => x._id === filter._id);
    if (s) s.reminderSent = true;
  });
  (ReminderLog.create as jest.Mock).mockImplementation(async (doc: any) => {
    const key = `${doc.schedule}|${new Date(doc.occurrenceStart).toISOString()}|${doc.recipient}|${doc.offsetMinutes}`;
    if (logKeys.has(key)) throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
    logKeys.add(key);
    return doc;
  });
  (Notification.create as jest.Mock).mockImplementation(async (doc: any) => doc);
};

/** Runs one tick per minute from `from` to `to` inclusive, returns total sent. */
const runTicks = async (from: Date, to: Date) => {
  let total = 0;
  for (let t = from.getTime(); t <= to.getTime(); t += MINUTE) {
    total += await runReminderTick(new Date(t));
  }
  return total;
};

describe('reminderCron - dedup (NOT-01)', () => {
  beforeEach(setup);

  it('daily recurring event with 30-minute reminder is reminded once per occurrence', async () => {
    recurringSchedules = [dailyAt9()];

    // Two days, one tick per minute from 08:20 to 09:05 VN
    let total = 0;
    for (const day of ['2026-07-07', '2026-07-08']) {
      total += await runTicks(new Date(`${day}T01:20:00.000Z`), new Date(`${day}T02:05:00.000Z`));
    }

    expect(total).toBe(2);
    expect(Notification.create).toHaveBeenCalledTimes(2);
    expect(sendWebPushNotificationToUser).toHaveBeenCalledTimes(2);
    expect(sendReminderEmail).toHaveBeenCalledTimes(2);
    const relatedIds = (Notification.create as jest.Mock).mock.calls.map((c) => c[0].relatedSchedule);
    expect(relatedIds).toEqual(['daily9', 'daily9']);
  });

  it('message shows the occurrence time on the VN wall clock', async () => {
    recurringSchedules = [dailyAt9()];
    await runReminderTick(new Date('2026-07-07T01:45:00.000Z'));
    expect((Notification.create as jest.Mock).mock.calls[0][0].message).toContain('09:00 ngày 07/07/2026');
  });

  it('static event is reminded once even if reminderSent is not persisted', async () => {
    staticSchedules = [meetingAt9()];
    // Simulate another process that never sees reminderSent=true
    (Schedule.updateOne as jest.Mock).mockResolvedValue(undefined);

    const total = await runTicks(new Date('2026-07-07T01:45:00.000Z'), new Date('2026-07-07T02:00:00.000Z'));
    expect(total).toBe(1);
    expect(Notification.create).toHaveBeenCalledTimes(1);
  });

  it('skips inactive owners and does not email when emailNotifications is off', async () => {
    recurringSchedules = [
      dailyAt9({ _id: 'a', createdBy: owner({ _id: 'locked', isActive: false }) }),
      dailyAt9({ _id: 'b', createdBy: owner({ _id: 'quiet', emailNotifications: false }) }),
    ];
    const total = await runTicks(new Date('2026-07-07T01:40:00.000Z'), new Date('2026-07-07T01:50:00.000Z'));
    expect(total).toBe(1);
    expect((Notification.create as jest.Mock).mock.calls[0][0].recipient).toBe('quiet');
    expect(sendReminderEmail).not.toHaveBeenCalled();
  });

  it('only queries pending schedules (NOT-02)', async () => {
    await runReminderTick(new Date('2026-07-07T01:45:00.000Z'));
    expect(Schedule.find).toHaveBeenCalledTimes(2);
    for (const call of (Schedule.find as jest.Mock).mock.calls) {
      expect(call[0].status).toBe('pending');
    }
  });

  it('a failing push channel does not block email', async () => {
    (sendWebPushNotificationToUser as jest.Mock).mockRejectedValue(new Error('push down'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    staticSchedules = [meetingAt9()];
    await runReminderTick(new Date('2026-07-07T01:50:00.000Z'));
    expect(sendReminderEmail).toHaveBeenCalledTimes(1);
  });
});
