/**
 * SHR-01/SHR-02: password-protected share links must answer 403 with a code
 * (never 401, which the FE treats as an expired session), and the password is
 * only accepted in the body of POST /api/share/:token/access.
 */
jest.mock('../src/models/ShareLink', () => ({
  ShareLink: { findOne: jest.fn(), updateOne: jest.fn(), findOneAndUpdate: jest.fn(), findOneAndDelete: jest.fn() },
}));
jest.mock('../src/models/Schedule', () => ({
  Schedule: { find: jest.fn() },
}));

import express from 'express';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { ShareLink } from '../src/models/ShareLink';
import { Schedule } from '../src/models/Schedule';
import { getSharedCalendar, accessSharedCalendar, updateShareLink, deleteShareLink, resolveShareRange } from '../src/controllers/shareController';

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

describe('SHR-03: range, cancelled events, enable/disable', () => {
  const app = buildApp();

  it('excludes cancelled events from what the link shows', async () => {
    mockLink();
    await request(app).get(`/api/share/${TOKEN}`);
    expect((Schedule.find as jest.Mock).mock.calls[0][0]).toMatchObject({ status: { $ne: 'cancelled' } });
  });

  it('uses the requested range, capped at one year', () => {
    const r = resolveShareRange({ start: '2026-10-01T00:00:00Z', end: '2026-11-01T00:00:00Z' });
    expect(r.rangeStart.toISOString()).toBe('2026-10-01T00:00:00.000Z');
    expect(r.rangeEnd.toISOString()).toBe('2026-11-01T00:00:00.000Z');
    const capped = resolveShareRange({ start: '2026-01-01T00:00:00Z', end: '2030-01-01T00:00:00Z' });
    expect(capped.rangeEnd.getTime() - capped.rangeStart.getTime()).toBe(366 * 24 * 3600 * 1000);
  });

  it('owner can turn a link off without deleting it; the hash never leaves the server', async () => {
    const patchApp = express();
    patchApp.use(express.json());
    patchApp.patch('/api/share/:id', (req: any, _res, next) => { req.user = { _id: 'owner1' }; next(); }, updateShareLink);
    (ShareLink.findOneAndUpdate as jest.Mock).mockResolvedValue({
      toObject: () => ({ _id: 'link1', isActive: false, password: '$2a$hash' }),
    });

    const res = await request(patchApp).patch('/api/share/link1').send({ isActive: false });
    expect(res.status).toBe(200);
    expect(ShareLink.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'link1', createdBy: 'owner1' }, { $set: { isActive: false } }, { new: true });
    expect(res.body).toEqual({ _id: 'link1', isActive: false, hasPassword: true });

    expect((await request(patchApp).patch('/api/share/link1').send({ isActive: 'no' })).status).toBe(400);
  });

  it('blocks non-owners from updating or deleting someone else’s share link (IDOR)', async () => {
    const ownerScopedApp = express();
    ownerScopedApp.use(express.json());
    ownerScopedApp.use((req: any, _res, next) => { req.user = { _id: 'stranger' }; next(); });
    ownerScopedApp.patch('/api/share/:id', updateShareLink);
    ownerScopedApp.delete('/api/share/:id', deleteShareLink);

    (ShareLink.findOneAndUpdate as jest.Mock).mockResolvedValueOnce(null);
    const patchRes = await request(ownerScopedApp).patch('/api/share/link1').send({ isActive: false });
    expect(patchRes.status).toBe(404);
    expect(ShareLink.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'link1', createdBy: 'stranger' },
      { $set: { isActive: false } },
      { new: true }
    );

    (ShareLink.findOneAndDelete as jest.Mock).mockResolvedValueOnce(null);
    const delRes = await request(ownerScopedApp).delete('/api/share/link1');
    expect(delRes.status).toBe(404);
    expect(ShareLink.findOneAndDelete).toHaveBeenCalledWith({ _id: 'link1', createdBy: 'stranger' });
  });
});
