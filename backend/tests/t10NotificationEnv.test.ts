import fs from 'fs';
import path from 'path';
import { Notification } from '../src/models/Notification';
import { validateEnv } from '../src/config/env';

describe('T10 backend fixes (NOT-10, NOT-12, OPS-16)', () => {
  describe('Notification schema indexes & TTL (NOT-10)', () => {
    it('defines compound { recipient: 1, createdAt: -1 } index', () => {
      const indexes = Notification.schema.indexes();
      const hasRecipientCreatedAt = indexes.some(
        ([spec]) => spec.recipient === 1 && spec.createdAt === -1
      );
      expect(hasRecipientCreatedAt).toBe(true);
    });

    it('defines 90-day TTL index on createdAt', () => {
      const indexes = Notification.schema.indexes();
      const ttlIndex = indexes.find(
        ([spec, opts]) => spec.createdAt === 1 && typeof opts?.expireAfterSeconds === 'number'
      );
      expect(ttlIndex).toBeDefined();
      expect(ttlIndex![1].expireAfterSeconds).toBe(60 * 60 * 24 * 90);
    });
  });

  describe('Environment validation & .env.example alignment (OPS-16, NOT-12)', () => {
    const validBaseEnv = {
      NODE_ENV: 'development',
      PORT: '5000',
      MONGO_URI: 'mongodb://127.0.0.1:27017/manage-timetable',
      JWT_SECRET: 'dev-secret-value',
      JWT_REFRESH_SECRET: 'dev-refresh-secret',
    };

    it('accepts valid base development environment and applies numeric defaults', () => {
      const parsed = validateEnv(validBaseEnv);
      expect(parsed.NODE_ENV).toBe('development');
      expect(parsed.PORT).toBe(5000);
      expect(parsed.MONGO_CONNECT_RETRIES).toBe(5);
      expect(parsed.MONGO_CONNECT_RETRY_MS).toBe(2000);
    });

    it('rejects missing required secrets/MONGO_URI and invalid ports or timezones', () => {
      expect(() => validateEnv({})).toThrow(/MONGO_URI/);
      expect(() => validateEnv({ ...validBaseEnv, PORT: '70000' })).toThrow(/PORT/);
      expect(() => validateEnv({ ...validBaseEnv, MONGO_URI: 'http://localhost' })).toThrow(/MONGO_URI/);
      expect(() => validateEnv({ ...validBaseEnv, APP_TIMEZONE: 'Mars/Olympus' })).toThrow(/APP_TIMEZONE/);
    });

    it('requires strong non-placeholder JWT secrets in production', () => {
      expect(() =>
        validateEnv({
          ...validBaseEnv,
          NODE_ENV: 'production',
          JWT_SECRET: 'CHANGE_ME_TO_A_STRONG_RANDOM_SECRET',
          JWT_REFRESH_SECRET: 'a-strong-production-refresh-secret-value',
        })
      ).toThrow(/JWT_SECRET/);
    });

    it('validates conditional Google OAuth and VAPID_MAILTO configuration', () => {
      expect(() =>
        validateEnv({
          ...validBaseEnv,
          GOOGLE_CLIENT_ID: 'google-client-id',
        })
      ).toThrow(/TOKEN_ENCRYPTION_KEY/);

      expect(() =>
        validateEnv({
          ...validBaseEnv,
          VAPID_PUBLIC_KEY: 'pub-key',
        })
      ).toThrow(/VAPID_PRIVATE_KEY/);

      expect(() =>
        validateEnv({
          ...validBaseEnv,
          VAPID_MAILTO: 'admin@example.com',
        })
      ).toThrow(/VAPID_MAILTO/);

      const withPushAndGoogle = validateEnv({
        ...validBaseEnv,
        GOOGLE_CLIENT_ID: 'google-client-id',
        GOOGLE_CLIENT_SECRET: 'google-client-secret',
        TOKEN_ENCRYPTION_KEY: 'a'.repeat(32),
        VAPID_PUBLIC_KEY: 'pub-key',
        VAPID_PRIVATE_KEY: 'priv-key',
        VAPID_MAILTO: 'mailto:admin@example.com',
      });
      expect(withPushAndGoogle.VAPID_MAILTO).toBe('mailto:admin@example.com');
    });

    it('uses VAPID_MAILTO consistently in .env.example instead of VAPID_EMAIL (NOT-12)', () => {
      const exampleContent = fs.readFileSync(path.resolve(__dirname, '../.env.example'), 'utf-8');
      expect(exampleContent).toContain('VAPID_MAILTO=');
      expect(exampleContent).not.toContain('VAPID_EMAIL');
      expect(exampleContent).toContain('TOKEN_ENCRYPTION_KEY=');
      expect(exampleContent).toContain('SEED_ADMIN_PASSWORD=');
      expect(exampleContent).toContain('SEED_USER_PASSWORD=');
    });
  });
});
