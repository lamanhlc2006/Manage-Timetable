/**
 * AUTH-01: demo accounts only with SEED=true, outside production, passwords from env.
 * INT-02: Google tokens are never stored in plaintext.
 */
jest.mock('../src/models/User', () => ({
  User: { findOne: jest.fn(), create: jest.fn() },
}));

import { User } from '../src/models/User';
import { seedDatabase, shouldSeedDemoUsers } from '../src/config/seed';
import { encrypt, decrypt, assertTokenEncryptionConfig } from '../src/utils/crypto';

const ENV_KEYS = ['SEED', 'NODE_ENV', 'SEED_ADMIN_PASSWORD', 'SEED_USER_PASSWORD', 'TOKEN_ENCRYPTION_KEY', 'GOOGLE_CLIENT_ID'];
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  ENV_KEYS.forEach((k) => { saved[k] = process.env[k]; delete process.env[k]; });
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  ENV_KEYS.forEach((k) => {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  });
});

describe('demo seed (AUTH-01)', () => {
  it('is off by default, including when NODE_ENV is missing', () => {
    expect(shouldSeedDemoUsers()).toBe(false);
  });

  it('never runs in production, even with SEED=true', () => {
    process.env.SEED = 'true';
    process.env.NODE_ENV = 'production';
    expect(shouldSeedDemoUsers()).toBe(false);
  });

  it('runs with SEED=true outside production', () => {
    process.env.SEED = 'true';
    process.env.NODE_ENV = 'development';
    expect(shouldSeedDemoUsers()).toBe(true);
  });

  it('creates only accounts whose password is set, never a hardcoded one', async () => {
    process.env.SEED_ADMIN_PASSWORD = 'a-long-dev-password';
    (User.findOne as jest.Mock).mockResolvedValue(null);
    await seedDatabase();
    expect(User.create).toHaveBeenCalledTimes(1);
    expect((User.create as jest.Mock).mock.calls[0][0]).toMatchObject({
      email: 'admin@example.com',
      role: 'admin',
      password: 'a-long-dev-password',
    });
  });

  it('skips weak passwords', async () => {
    process.env.SEED_ADMIN_PASSWORD = 'abc123';
    (User.findOne as jest.Mock).mockResolvedValue(null);
    await seedDatabase();
    expect(User.create).not.toHaveBeenCalled();
  });
});

describe('Google token encryption (INT-02)', () => {
  it('refuses to encrypt without a key instead of storing plaintext', () => {
    expect(() => encrypt('ya29.secret')).toThrow(/TOKEN_ENCRYPTION_KEY/);
  });

  it('round-trips with a key and never stores the raw value', () => {
    process.env.TOKEN_ENCRYPTION_KEY = 'x'.repeat(32);
    const stored = encrypt('ya29.secret');
    expect(stored).not.toContain('ya29.secret');
    expect(decrypt(stored)).toBe('ya29.secret');
  });

  it('startup check: Google enabled requires a key of at least 32 chars', () => {
    expect(() => assertTokenEncryptionConfig()).not.toThrow(); // Google off, no key: fine

    process.env.GOOGLE_CLIENT_ID = 'client';
    expect(() => assertTokenEncryptionConfig()).toThrow(/required/);

    process.env.TOKEN_ENCRYPTION_KEY = 'short';
    expect(() => assertTokenEncryptionConfig()).toThrow(/at least 32/);

    process.env.TOKEN_ENCRYPTION_KEY = 'k'.repeat(32);
    expect(() => assertTokenEncryptionConfig()).not.toThrow();
  });
});
