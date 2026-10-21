import { User } from '../models/User';

/**
 * Demo accounts are opt-in (AUTH-01): only with SEED=true, never in production,
 * and passwords come from the environment — nothing hardcoded that could end up
 * as a known admin login on a real server.
 *
 *   SEED=true
 *   SEED_ADMIN_PASSWORD=...   (admin@example.com, skipped when unset)
 *   SEED_USER_PASSWORD=...    (user@example.com, skipped when unset)
 */
export const shouldSeedDemoUsers = (): boolean =>
  process.env.SEED === 'true' && process.env.NODE_ENV !== 'production';

const MIN_PASSWORD_LENGTH = 8;

const DEMO_ACCOUNTS = [
  { username: 'admin', email: 'admin@example.com', role: 'admin' as const, passwordEnv: 'SEED_ADMIN_PASSWORD' },
  { username: 'user', email: 'user@example.com', role: 'user' as const, passwordEnv: 'SEED_USER_PASSWORD' },
];

export const seedDatabase = async (): Promise<void> => {
  try {
    for (const account of DEMO_ACCOUNTS) {
      const password = process.env[account.passwordEnv];
      if (!password || password.length < MIN_PASSWORD_LENGTH) {
        console.warn(`Seed: skipping ${account.email} — set ${account.passwordEnv} (>= ${MIN_PASSWORD_LENGTH} chars)`);
        continue;
      }
      const exists = await User.findOne({ email: account.email });
      if (!exists) {
        await User.create({
          username: account.username,
          email: account.email,
          password,
          role: account.role,
        });
        console.log(`Seeded demo ${account.role} account ${account.email}`);
      }
    }
  } catch (error) {
    console.error('Error seeding database:', error);
  }
};
