/**
 * OPS-10: connectDB retries, then throws (instead of swallowing the error).
 * OPS-15: /api/health reports DB state.
 */
jest.mock('../src/config/seed', () => ({
  seedDatabase: jest.fn(),
  shouldSeedDemoUsers: () => false,
}));

import mongoose from 'mongoose';
import request from 'supertest';
import { connectDB } from '../src/config/db';
import { createApp } from '../src/app';

describe('connectDB (OPS-10)', () => {
  const saved = { ...process.env };
  beforeEach(() => {
    process.env.MONGO_CONNECT_RETRIES = '3';
    process.env.MONGO_CONNECT_RETRY_MS = '0';
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => { process.env = { ...saved }; });

  it('retries and succeeds when MongoDB comes up', async () => {
    const connect = jest.spyOn(mongoose, 'connect')
      .mockRejectedValueOnce(new Error('ECONNREFUSED'))
      .mockResolvedValueOnce(mongoose as any);
    await expect(connectDB()).resolves.toBeUndefined();
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it('throws after the last attempt instead of swallowing the error', async () => {
    const connect = jest.spyOn(mongoose, 'connect').mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(connectDB()).rejects.toThrow('ECONNREFUSED');
    expect(connect).toHaveBeenCalledTimes(3);
  });
});

describe('GET /api/health (OPS-15)', () => {
  it('answers 503 while the DB is down', async () => {
    const res = await request(createApp()).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'degraded', db: 'down' });
  });
});
