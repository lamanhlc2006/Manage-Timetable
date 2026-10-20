/**
 * SHR-01/SHR-02: password-protected share links must answer 403 with a code
 * (never 401, which the FE treats as an expired session), and the password is
 * only accepted in the body of POST /api/share/:token/access.
 */
jest.mock('../src/models/ShareLink', () => ({
  ShareLink: { findOne: jest.fn(), updateOne: jest.fn() },
}));
jest.mock('../src/models/Schedule', () => ({
  Schedule: { find: jest.fn() },
}));

import express from 'express';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { ShareLink } from '../src/models/ShareLink';
import { Schedule } from '../src/models/Schedule';
import { getSharedCalendar, accessSharedCalendar } from '../src/controllers/shareController';

const TOKEN = '11111111-2222-3333-4444-555555555555';

const buildApp = () => {
  const app = express();
  app.use(express.json());
  app.get('/api/share/:token', getSharedCalendar);
  app.post('/api/share/:token/access', accessSharedCalendar);
  return app;
};

const mockLink = (overrides: Record<string, unknown> = {}) => {
  (ShareLink.findOne as jest.Mock).mockResolvedValue({
    _id: 'link1',
    token: TOKEN,
    createdBy: 'owner1',
    permission: 'view',
    label: 'Lịch học',
    isActive: true,
    accessCount: 0,
    ...overrides,
  });
  (ShareLink.updateOne as jest.Mock).mockResolvedValue({});
  (Schedule.find as jest.Mock).mockReturnValue({
    select: () => ({ lean: () => Promise.resolve([]) }),
  });
};

describe('Shared calendar access', () => {
  const app = buildApp();

  it('serves a public link via GET and counts the access atomically', async () => {
    mockLink();
    const res = await request(app).get(`/api/share/${TOKEN}`);
    expect(res.status).toBe(200);
    expect(res.body.label).toBe('Lịch học');
    expect(ShareLink.updateOne).toHaveBeenCalledWith({ _id: 'link1' }, { $inc: { accessCount: 1 } });
  });

  it('answers 403 PASSWORD_REQUIRED (not 401) for a protected link', async () => {
    mockLink({ password: await bcrypt.hash('secret', 4) });
    const res = await request(app).get(`/api/share/${TOKEN}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PASSWORD_REQUIRED');
  });

  it('ignores a password passed in the query string', async () => {
    mockLink({ password: await bcrypt.hash('secret', 4) });
    const res = await request(app).get(`/api/share/${TOKEN}?password=secret`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PASSWORD_REQUIRED');
  });

  it('answers 403 PASSWORD_INVALID for a wrong password', async () => {
    mockLink({ password: await bcrypt.hash('secret', 4) });
    const res = await request(app).post(`/api/share/${TOKEN}/access`).send({ password: 'nope' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PASSWORD_INVALID');
    expect(ShareLink.updateOne).not.toHaveBeenCalled();
  });

  it('unlocks the calendar with the right password in the body', async () => {
    mockLink({ password: await bcrypt.hash('secret', 4) });
    const res = await request(app).post(`/api/share/${TOKEN}/access`).send({ password: 'secret' });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.events)).toBe(true);
  });

  it('answers 404 / 410 with codes for missing or expired links', async () => {
    (ShareLink.findOne as jest.Mock).mockResolvedValue(null);
    const missing = await request(app).get(`/api/share/${TOKEN}`);
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe('SHARE_NOT_FOUND');

    mockLink({ expiresAt: new Date(Date.now() - 1000) });
    const expired = await request(app).post(`/api/share/${TOKEN}/access`).send({ password: 'x' });
    expect(expired.status).toBe(410);
    expect(expired.body.code).toBe('SHARE_EXPIRED');
  });
});
