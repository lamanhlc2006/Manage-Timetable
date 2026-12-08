import fs from 'fs';
import path from 'path';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app';
import FocusSession from '../src/models/FocusSession';
import { Category } from '../src/models/Category';
import { Template } from '../src/models/Template';
import { ShareLink } from '../src/models/ShareLink';
import { Schedule } from '../src/models/Schedule';
import { Notification } from '../src/models/Notification';
import * as socketModule from '../src/config/socket';

let memoryServer: MongoMemoryServer | null = null;
jest.setTimeout(120000);

describe('T15 Backend Ops & Hardening (OPS-13, OPS-14, OPS-17, OPS-18)', () => {
  const app = createApp();

  beforeAll(async () => {
    let uri = process.env.MONGO_TEST_URI;
    if (!uri) {
      memoryServer = await MongoMemoryServer.create();
      uri = memoryServer.getUri('manage-timetable-t15-test');
    }
    await mongoose.connect(uri);
  });

  afterAll(async () => {
    await mongoose.connection.close();
    if (memoryServer) await memoryServer.stop();
  });

  it('OPS-13: returns 403 (not 500) when CORS rejects an unknown origin and allows configured origin', async () => {
    const blocked = await request(app).get('/api/health').set('Origin', 'https://evil.example.com');
    expect(blocked.status).toBe(403);
    expect(blocked.body.message).toBe('Not allowed by CORS');

    const allowed = await request(app).get('/api/health').set('Origin', 'http://localhost:5173');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  it('OPS-14: attaches helmet security headers, X-Request-Id, and returns JSON 404 for unknown /api routes', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: 'API endpoint not found' });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{8,}$/i);

    const echoed = await request(app).get('/api/health').set('X-Request-Id', 'req-trace-123');
    expect(echoed.status).toBe(200);
    expect(echoed.headers['x-request-id']).toBe('req-trace-123');
  });

  it('OPS-17: declares required query indexes on FocusSession, Category, Template, ShareLink, Schedule, and Notification', () => {
    const hasIndex = (indexes: Array<[Record<string, unknown>, unknown]>, expected: Record<string, unknown>) =>
      indexes.some(([fields]) => JSON.stringify(fields) === JSON.stringify(expected));

    expect(hasIndex(FocusSession.schema.indexes(), { userId: 1, completedAt: -1 })).toBe(true);
    expect(hasIndex(Category.schema.indexes(), { createdBy: 1 })).toBe(true);
    expect(hasIndex(Template.schema.indexes(), { createdBy: 1 })).toBe(true);
    expect(hasIndex(ShareLink.schema.indexes(), { createdBy: 1 })).toBe(true);
    expect(hasIndex(Schedule.schema.indexes(), { createdBy: 1, startTime: 1 })).toBe(true);
    expect(hasIndex(Notification.schema.indexes(), { recipient: 1, createdAt: -1 })).toBe(true);
  });

  it('OPS-18: removes unused getIO export and unused imports in controllers/routes', () => {
    expect((socketModule as Record<string, unknown>).getIO).toBeUndefined();

    const focusSrc = fs.readFileSync(path.resolve(__dirname, '../src/controllers/focusSessionController.ts'), 'utf-8');
    expect(focusSrc).not.toMatch(/import\s*\{[^}]*\bRequest\b[^}]*\}\s*from\s*'express'/);

    const scheduleRoutesSrc = fs.readFileSync(path.resolve(__dirname, '../src/routes/scheduleRoutes.ts'), 'utf-8');
    expect(scheduleRoutesSrc).not.toMatch(/\bisAdmin\b/);
  });
});
