jest.mock('../src/config/webPushConfig', () => ({
  sendWebPushNotificationToUser: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/config/socket', () => ({
  emitNotificationNew: jest.fn(),
  disconnectUserSockets: jest.fn(),
}));
jest.mock('../src/services/emailService', () => ({
  sendReminderEmail: jest.fn().mockResolvedValue(true),
  isEmailConfigured: jest.fn().mockReturnValue(false),
  sendEmailVerification: jest.fn().mockResolvedValue(true),
}));

import fs from 'fs';
import path from 'path';
import cron from 'node-cron';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app';
import { validateEnv } from '../src/config/env';
import { User } from '../src/models/User';
import { Schedule } from '../src/models/Schedule';
import { Notification } from '../src/models/Notification';
import { ReminderLog } from '../src/models/ReminderLog';
import { sendWebPushNotificationToUser } from '../src/config/webPushConfig';
import { sendReminderEmail } from '../src/services/emailService';
import * as reminderCron from '../src/services/reminderCron';

let memoryServer: MongoMemoryServer | null = null;
jest.setTimeout(120000);

describe('T17 External Cron Reminders Endpoint & Internal Cron Toggle', () => {
  const savedEnv = { ...process.env };

  beforeAll(async () => {
    process.env.JWT_SECRET = 't17-test-jwt-secret-value';
    process.env.JWT_REFRESH_SECRET = 't17-test-refresh-secret-value';

    let uri = process.env.MONGO_TEST_URI;
    if (!uri) {
      memoryServer = await MongoMemoryServer.create();
      uri = memoryServer.getUri('manage-timetable-t17-test');
    }
    await mongoose.connect(uri);
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await Promise.all([
      User.deleteMany({}),
      Schedule.deleteMany({}),
      Notification.deleteMany({}),
      ReminderLog.deleteMany({}),
    ]);
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    process.env.JWT_SECRET = 't17-test-jwt-secret-value';
    process.env.JWT_REFRESH_SECRET = 't17-test-refresh-secret-value';
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    process.env = { ...savedEnv };
    await mongoose.connection.close();
    if (memoryServer) await memoryServer.stop();
  });

  it('returns 503 when CRON_SECRET is not configured and 401 when secret header is missing or wrong', async () => {
    delete process.env.CRON_SECRET;
    const app = createApp();

    const unconfiguredRes = await request(app).post('/api/cron/reminders');
    expect(unconfiguredRes.status).toBe(503);

    process.env.CRON_SECRET = 'super-secret-cron-token-123';

    const missingHeader = await request(app).post('/api/cron/reminders');
    expect(missingHeader.status).toBe(401);

    const wrongHeader = await request(app)
      .post('/api/cron/reminders')
      .set('X-Cron-Secret', 'wrong-secret');
    expect(wrongHeader.status).toBe(401);

    const wrongBearer = await request(app)
      .post('/api/cron/reminders')
      .set('Authorization', 'Bearer wrong-secret');
    expect(wrongBearer.status).toBe(401);
  });

  it('runs reminderCron logic via POST /api/cron/reminders with X-Cron-Secret or Bearer and deduplicates repeats', async () => {
    process.env.CRON_SECRET = 'super-secret-cron-token-123';
    const app = createApp();

    const user = await User.create({
      username: 'cronuser',
      email: 'cron@example.com',
      password: 'Password123!',
      emailNotifications: true,
      language: 'vi',
      timezone: 'Asia/Ho_Chi_Minh',
    });

    const startTime = new Date(Date.now() + 10 * 60 * 1000);
    const endTime = new Date(startTime.getTime() + 60 * 60 * 1000);
    await Schedule.create({
      title: 'Nhắc lịch khi server thức dậy',
      startTime,
      endTime,
      reminderMinutes: 30,
      status: 'pending',
      createdBy: user._id,
    });

    const firstRes = await request(app)
      .post('/api/cron/reminders')
      .set('X-Cron-Secret', 'super-secret-cron-token-123');

    expect(firstRes.status).toBe(200);
    expect(firstRes.body).toEqual({ ok: true, sent: 1, skipped: false });
    expect(await Notification.countDocuments({ recipient: user._id })).toBe(1);
    expect(await ReminderLog.countDocuments({ recipient: user._id })).toBe(1);
    expect(sendWebPushNotificationToUser).toHaveBeenCalledTimes(1);
    expect(sendReminderEmail).toHaveBeenCalledTimes(1);

    // Second trigger via Authorization: Bearer must succeed without duplicating the reminder
    const secondRes = await request(app)
      .post('/api/cron/reminders')
      .set('Authorization', 'Bearer super-secret-cron-token-123');

    expect(secondRes.status).toBe(200);
    expect(secondRes.body).toEqual({ ok: true, sent: 0, skipped: false });
    expect(await Notification.countDocuments({ recipient: user._id })).toBe(1);
  });

  it('skips overlapping cron runs cleanly when a pass is already in progress', async () => {
    process.env.CRON_SECRET = 'super-secret-cron-token-123';
    const app = createApp();

    let releaseFind!: () => void;
    const findGate = new Promise<void>((resolve) => {
      releaseFind = resolve;
    });
    let markEntered!: () => void;
    const enteredGate = new Promise<void>((resolve) => {
      markEntered = resolve;
    });
    jest.spyOn(Schedule, 'find').mockImplementationOnce((() => ({
      populate: async () => {
        markEntered();
        await findGate;
        return [];
      },
    })) as any);

    const firstReq = request(app)
      .post('/api/cron/reminders')
      .set('X-Cron-Secret', 'super-secret-cron-token-123')
      .then((res) => res);

    await enteredGate;

    const overlappingRes = await request(app)
      .post('/api/cron/reminders')
      .set('X-Cron-Secret', 'super-secret-cron-token-123');

    expect(overlappingRes.status).toBe(200);
    expect(overlappingRes.body).toEqual({ ok: true, sent: 0, skipped: true });

    releaseFind();
    const firstRes = await firstReq;
    expect(firstRes.status).toBe(200);
    expect(firstRes.body).toEqual({ ok: true, sent: 0, skipped: false });
  });

  it('toggles internal reminder cron via ENABLE_INTERNAL_CRON and validates env / .env.example', () => {
    delete process.env.ENABLE_INTERNAL_CRON;
    expect(reminderCron.isInternalCronEnabled()).toBe(true);

    const stopMock = jest.fn();
    const scheduleSpy = jest.spyOn(cron, 'schedule').mockReturnValue({ stop: stopMock } as any);

    const startedDefault = reminderCron.startReminderCron();
    expect(startedDefault).not.toBeNull();
    expect(scheduleSpy).toHaveBeenCalledTimes(1);

    process.env.ENABLE_INTERNAL_CRON = 'false';
    expect(reminderCron.isInternalCronEnabled()).toBe(false);
    const disabled = reminderCron.startReminderCron();
    expect(disabled).toBeNull();
    expect(scheduleSpy).toHaveBeenCalledTimes(1);

    process.env.ENABLE_INTERNAL_CRON = 'true';
    expect(reminderCron.isInternalCronEnabled()).toBe(true);
    const enabled = reminderCron.startReminderCron();
    expect(enabled).not.toBeNull();
    expect(scheduleSpy).toHaveBeenCalledTimes(2);

    const parsed = validateEnv({
      MONGO_URI: 'mongodb://127.0.0.1:27017/test',
      JWT_SECRET: 'secret-1',
      JWT_REFRESH_SECRET: 'secret-2',
      CRON_SECRET: 'my-cron-secret',
      ENABLE_INTERNAL_CRON: 'false',
    });
    expect(parsed.CRON_SECRET).toBe('my-cron-secret');
    expect(parsed.ENABLE_INTERNAL_CRON).toBe('false');

    expect(() =>
      validateEnv({
        MONGO_URI: 'mongodb://127.0.0.1:27017/test',
        JWT_SECRET: 'secret-1',
        JWT_REFRESH_SECRET: 'secret-2',
        ENABLE_INTERNAL_CRON: 'maybe',
      })
    ).toThrow(/ENABLE_INTERNAL_CRON/);

    const envExample = fs.readFileSync(path.resolve(__dirname, '../.env.example'), 'utf-8');
    expect(envExample).toContain('CRON_SECRET=');
    expect(envExample).toContain('ENABLE_INTERNAL_CRON=');
  });
});
