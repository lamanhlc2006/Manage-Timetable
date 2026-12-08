import dotenv from 'dotenv';
import http from 'http';
import path from 'path';
import mongoose from 'mongoose';

// Load environment variables immediately (supports running from either repo root or backend/)
dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import { connectDB } from './config/db';
import { createApp } from './app';
import { initSocket } from './config/socket';
import { startReminderCron } from './services/reminderCron';
import { startGoogleSyncCron } from './services/googleCalendarService';
import { seedTemplates } from './seeds/templateSeeds';
import { seedCategories } from './seeds/categorySeeds';
import { ShareLink } from './models/ShareLink';
import { validateEnv } from './config/env';
import { assertTokenEncryptionConfig } from './utils/crypto';

// Never let a stray promise kill the process silently (OPS-10)
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

let env: ReturnType<typeof validateEnv>;
try {
  env = validateEnv();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

// Refuse to start with a config that would store Google tokens in plaintext
assertTokenEncryptionConfig();

// Create Express app
const app = createApp();

// Create HTTP server
const server = http.createServer(app);

// Initialize Socket.IO
const io = initSocket(server);

// Port configuration
const PORT = env.PORT;

server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

let reminderTask: ReturnType<typeof startReminderCron> | null = null;
let googleSyncTask: ReturnType<typeof startGoogleSyncCron> | null = null;

// Background work only starts once the DB is really there (until then /api answers 503)
const startBackgroundWork = async () => {
  try {
    await connectDB();
  } catch {
    console.error('Giving up on MongoDB, shutting down.');
    process.exit(1);
  }
  // Reminder cron needs the DB (and the ReminderLog unique index)
  reminderTask = startReminderCron();
  // Google auto-sync every 15 minutes (INT-04)
  googleSyncTask = startGoogleSyncCron();
  await seedTemplates();
  await seedCategories();
  // Ensure modified TTL options (e.g. ShareLink 7-day 410 grace period) replace older indexes
  await ShareLink.syncIndexes().catch((err) => console.error('ShareLink syncIndexes error:', err));
};
startBackgroundWork().catch((err) => console.error('Startup error:', err));

// Graceful shutdown (OPS-15): stop taking work, then close connections
let shuttingDown = false;
const shutdown = async (signal: string) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received, shutting down...`);
  const forceExit = setTimeout(() => process.exit(1), 10000);
  forceExit.unref();
  try {
    reminderTask?.stop();
    googleSyncTask?.stop();
    io.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error('Error during shutdown:', err);
    process.exit(1);
  }
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
