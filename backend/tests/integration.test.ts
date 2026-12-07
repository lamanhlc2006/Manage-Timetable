import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app';
import { User } from '../src/models/User';
import { RefreshToken } from '../src/models/RefreshToken';
import { Schedule } from '../src/models/Schedule';
import { Notification } from '../src/models/Notification';

// OPS-02: an in-memory MongoDB by default, so the suite runs anywhere (CI, no local DB).
// Set MONGO_TEST_URI to run against a real server instead (full URI incl. database name).
let memoryServer: MongoMemoryServer | null = null;

// First run downloads the mongod binary — give the hooks time
jest.setTimeout(120000);

const app = createApp();

// Shared state across tests
let accessTokenCookie: string;
let userId: string;
let scheduleId: string;

beforeAll(async () => {
  let uri = process.env.MONGO_TEST_URI;
  if (!uri) {
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri('manage-timetable-test');
  }
  await mongoose.connect(uri);
  // Clean test collections
  await User.deleteMany({});
  await RefreshToken.deleteMany({});
  await Schedule.deleteMany({});
  await Notification.deleteMany({});
});

afterAll(async () => {
  await User.deleteMany({});
  await RefreshToken.deleteMany({});
  await Schedule.deleteMany({});
  await Notification.deleteMany({});
  await mongoose.connection.close();
  if (memoryServer) await memoryServer.stop();
});

// Helper to extract a named cookie value from Set-Cookie header
const extractCookie = (res: request.Response, name: string): string | undefined => {
  const cookies = res.headers['set-cookie'];
  if (!cookies) return undefined;
  const arr = Array.isArray(cookies) ? cookies : [cookies];
  const match = arr.find((c: string) => c.startsWith(`${name}=`));
  if (!match) return undefined;
  return match.split(';')[0]; // e.g. "accessToken=eyJ..."
};

// ============================================================
// AUTH FLOW INTEGRATION TESTS
// ============================================================
describe('Auth API - /api/auth', () => {
  const testUser = {
    username: 'testuser',
    email: 'testuser@example.com',
    password: 'Test@12345',
  };

  describe('POST /api/auth/register', () => {
    it('should register a new user successfully', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send(testUser);

      expect(res.status).toBe(201);
      // AUTH-05: profile only — the access token is an httpOnly cookie, never in the body
      expect(res.body).not.toHaveProperty('token');
      expect(extractCookie(res, 'accessToken')).toBeDefined();
      expect(res.body).toHaveProperty('username', testUser.username);
      expect(res.body).toHaveProperty('email', testUser.email);
      expect(res.body.role).toBe('user');
      // Should NOT expose password
      expect(res.body).not.toHaveProperty('password');
      // Cookies should be set
      const cookie = extractCookie(res, 'accessToken');
      expect(cookie).toBeDefined();

      userId = res.body._id;
    });

    it('should reject duplicate email registration', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send(testUser);

      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('message');
    });

    it('should reject registration with missing fields', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ email: 'missing@fields.com' });

      expect(res.status).toBe(400);
    });
  });

  describe('POST /api/auth/login', () => {
    it('should login successfully with correct credentials', async () => {
      // Clear tokens to avoid E11000 duplicate key when JWT iat matches register's token
      await RefreshToken.deleteMany({});

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: testUser.email, password: testUser.password });

      expect(res.status).toBe(200);
      // AUTH-05: profile only — the access token is an httpOnly cookie, never in the body
      expect(res.body).not.toHaveProperty('token');
      expect(extractCookie(res, 'accessToken')).toBeDefined();
      expect(res.body).toHaveProperty('email', testUser.email);

      // Store cookie for subsequent authenticated requests
      const cookie = extractCookie(res, 'accessToken');
      expect(cookie).toBeDefined();
      accessTokenCookie = cookie!;
    });

    it('should reject login with wrong password', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: testUser.email, password: 'WrongPass123' });

      expect(res.status).toBe(401);
    });

    it('should reject login for non-existent user', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'noone@test.com', password: 'whatever' });

      // Controller returns 401 for both wrong email and wrong password
      expect(res.status).toBe(401);
    });
  });

  describe('GET /api/auth/me', () => {
    it('should return current user when authenticated', async () => {
      const res = await request(app)
        .get('/api/auth/me')
        .set('Cookie', [accessTokenCookie]);

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('email', testUser.email);
    });

    it('should return 401 without auth token', async () => {
      const res = await request(app).get('/api/auth/me');
      expect(res.status).toBe(401);
    });
  });
});

// ============================================================
// SCHEDULE CRUD INTEGRATION TESTS
// ============================================================
describe('Schedule API - /api/schedules', () => {
  const newSchedule = {
    title: 'Integration Test Event',
    description: 'Created during testing',
    startTime: new Date(Date.now() + 3600000).toISOString(),
    endTime: new Date(Date.now() + 7200000).toISOString(),
    color: '#1890ff',
    priority: 'medium',
  };

  describe('POST /api/schedules', () => {
    it('should create a new schedule', async () => {
      const res = await request(app)
        .post('/api/schedules')
        .set('Cookie', [accessTokenCookie])
        .send(newSchedule);

      expect(res.status).toBe(201);
      expect(res.body).toHaveProperty('title', newSchedule.title);
      expect(res.body).toHaveProperty('_id');
      scheduleId = res.body._id;
    });

    it('should reject creation without auth', async () => {
      const res = await request(app)
        .post('/api/schedules')
        .send(newSchedule);

      expect(res.status).toBe(401);
    });
  });

  describe('GET /api/schedules', () => {
    it('should return list of schedules', async () => {
      const res = await request(app)
        .get('/api/schedules')
        .set('Cookie', [accessTokenCookie]);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('GET /api/schedules/search', () => {
    it('should search schedules by keyword', async () => {
      const res = await request(app)
        .get('/api/schedules/search')
        .query({ keyword: 'Integration' })
        .set('Cookie', [accessTokenCookie]);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
    });
  });

  describe('PUT /api/schedules/:id', () => {
    it('should update an existing schedule', async () => {
      const res = await request(app)
        .put(`/api/schedules/${scheduleId}`)
        .set('Cookie', [accessTokenCookie])
        .send({ title: 'Updated Title', startTime: newSchedule.startTime, endTime: newSchedule.endTime });

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('title', 'Updated Title');
    });

    it('should return 400 for invalid ObjectId', async () => {
      const res = await request(app)
        .put('/api/schedules/invalid-id')
        .set('Cookie', [accessTokenCookie])
        .send({ title: 'Test', startTime: newSchedule.startTime, endTime: newSchedule.endTime });

      expect(res.status).toBe(400);
    });
  });

  describe('DELETE /api/schedules/:id', () => {
    it('should delete an existing schedule', async () => {
      const res = await request(app)
        .delete(`/api/schedules/${scheduleId}`)
        .set('Cookie', [accessTokenCookie]);

      expect(res.status).toBe(200);
    });

    it('should return 404 for already-deleted schedule', async () => {
      const res = await request(app)
        .delete(`/api/schedules/${scheduleId}`)
        .set('Cookie', [accessTokenCookie]);

      expect(res.status).toBe(404);
    });
  });
});

// ============================================================
// NOTIFICATION PAGINATION TEST
// ============================================================
describe('Notification API - /api/notifications', () => {
  describe('GET /api/notifications', () => {
    it('should return paginated response with metadata', async () => {
      const res = await request(app)
        .get('/api/notifications')
        .query({ page: 1, limit: 5 })
        .set('Cookie', [accessTokenCookie]);

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('data');
      expect(res.body).toHaveProperty('pagination');
      expect(res.body.pagination).toHaveProperty('page', 1);
      expect(res.body.pagination).toHaveProperty('limit', 5);
      expect(res.body.pagination).toHaveProperty('total');
      expect(res.body.pagination).toHaveProperty('totalPages');
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it('should default to page=1 limit=20 when not specified', async () => {
      const res = await request(app)
        .get('/api/notifications')
        .set('Cookie', [accessTokenCookie]);

      expect(res.status).toBe(200);
      expect(res.body.pagination.page).toBe(1);
      expect(res.body.pagination.limit).toBe(20);
    });

    it('should reject without auth', async () => {
      const res = await request(app).get('/api/notifications');
      expect(res.status).toBe(401);
    });
  });
});

// ============================================================
// Medium fixes — schedules (PWA-04, CAL-21, CAL-22, CAL-10, INT-08, CAL-23)
// ============================================================
describe('Schedule API — medium fixes', () => {
  const base = {
    title: 'Ôn thi',
    startTime: '2027-01-10T02:00:00.000Z',
    endTime: '2027-01-10T03:00:00.000Z',
  };

  it('replaying an offline create with the same clientId returns the first event (PWA-04)', async () => {
    const first = await request(app).post('/api/schedules').set('Cookie', [accessTokenCookie]).send({ ...base, clientId: 'client-key-0001' });
    expect(first.status).toBe(201);
    const again = await request(app).post('/api/schedules').set('Cookie', [accessTokenCookie]).send({ ...base, clientId: 'client-key-0001' });
    expect(again.status).toBe(200);
    expect(again.body._id).toBe(first.body._id);
  });

  it('rejects an overlap with 409, accepts it with force (CAL-22)', async () => {
    const overlap = { ...base, title: 'Chồng giờ', startTime: '2027-01-10T02:30:00.000Z', endTime: '2027-01-10T03:30:00.000Z' };
    const blocked = await request(app).post('/api/schedules').set('Cookie', [accessTokenCookie]).send(overlap);
    expect(blocked.status).toBe(409);
    const forced = await request(app).post('/api/schedules').set('Cookie', [accessTokenCookie]).send({ ...overlap, force: true });
    expect(forced.status).toBe(201);
  });

  it('a cancelled event no longer blocks its slot (CAL-23)', async () => {
    const slot = { title: 'Huỷ', startTime: '2027-02-01T02:00:00.000Z', endTime: '2027-02-01T03:00:00.000Z' };
    const created = await request(app).post('/api/schedules').set('Cookie', [accessTokenCookie]).send({ ...slot, status: 'cancelled' });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('cancelled'); // CAL-21: status is no longer stripped
    const res = await request(app).post('/api/schedules').set('Cookie', [accessTokenCookie]).send({ ...slot, title: 'Thay thế' });
    expect(res.status).toBe(201);
  });

  it('isPublic can be set on create (CAL-21)', async () => {
    const res = await request(app).post('/api/schedules').set('Cookie', [accessTokenCookie])
      .send({ ...base, title: 'Công khai', startTime: '2027-03-01T02:00:00.000Z', endTime: '2027-03-01T03:00:00.000Z', isPublic: true });
    expect(res.status).toBe(201);
    expect(res.body.isPublic).toBe(true);
  });

  it('GET /api/schedules/:id returns the owner’s event, 404 for an unknown id (CAL-10)', async () => {
    const created = await request(app).post('/api/schedules').set('Cookie', [accessTokenCookie])
      .send({ title: 'Mở từ thông báo', startTime: '2027-04-01T02:00:00.000Z', endTime: '2027-04-01T03:00:00.000Z' });
    const ok = await request(app).get(`/api/schedules/${created.body._id}`).set('Cookie', [accessTokenCookie]);
    expect(ok.status).toBe(200);
    expect(ok.body.title).toBe('Mở từ thông báo');
    const missing = await request(app).get('/api/schedules/507f1f77bcf86cd799439099').set('Cookie', [accessTokenCookie]);
    expect(missing.status).toBe(404);
  });

  it('ICS export honours the chosen range (INT-08)', async () => {
    const res = await request(app)
      .get('/api/schedules/export/ics?start=2027-04-01T00:00:00.000Z&end=2027-04-02T00:00:00.000Z')
      .set('Cookie', [accessTokenCookie]);
    expect(res.status).toBe(200);
    expect(res.text).toContain('Mở từ thông báo');
    expect(res.text).not.toContain('Ôn thi');
  });

  it('rejects a query parameter given as an object (OPS-12 / CAL-27)', async () => {
    const res = await request(app).get('/api/schedules/search?keyword[$ne]=x').set('Cookie', [accessTokenCookie]);
    expect(res.status).toBe(400);
  });

  it('prevents another user from reading, editing, or deleting a private schedule (IDOR)', async () => {
    const created = await request(app)
      .post('/api/schedules')
      .set('Cookie', [accessTokenCookie])
      .send({
        title: 'Lịch riêng tư',
        startTime: '2027-05-01T02:00:00.000Z',
        endTime: '2027-05-01T03:00:00.000Z',
      });
    expect(created.status).toBe(201);
    const privateId = created.body._id;

    const otherReg = await request(app).post('/api/auth/register').send({
      username: 'otheruser',
      email: 'otheruser@example.com',
      password: 'Other@12345',
    });
    expect(otherReg.status).toBe(201);
    const otherCookie = extractCookie(otherReg, 'accessToken')!;
    expect(otherCookie).toBeDefined();

    const getRes = await request(app).get(`/api/schedules/${privateId}`).set('Cookie', [otherCookie]);
    expect(getRes.status).toBe(404);

    const putRes = await request(app)
      .put(`/api/schedules/${privateId}`)
      .set('Cookie', [otherCookie])
      .send({ title: 'Sửa trộm' });
    expect(putRes.status).toBe(403);

    const delRes = await request(app).delete(`/api/schedules/${privateId}`).set('Cookie', [otherCookie]);
    expect(delRes.status).toBe(403);
  });
});
