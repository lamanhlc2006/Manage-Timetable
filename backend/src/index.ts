import dotenv from 'dotenv';
import http from 'http';

// Load environment variables immediately
dotenv.config();

import { connectDB } from './config/db';
import { createApp } from './app';
import { initSocket } from './config/socket';
import { startReminderCron } from './services/reminderCron';
import { seedTemplates } from './seeds/templateSeeds';
import { assertTokenEncryptionConfig } from './utils/crypto';

// Refuse to start with a config that would store Google tokens in plaintext
assertTokenEncryptionConfig();

// Connect to Database
connectDB().then(async () => {
  // Start Reminder Background Cron Job once the DB (and ReminderLog unique index) is ready
  startReminderCron();
  await seedTemplates();
});

// Create Express app
const app = createApp();

// Create HTTP server
const server = http.createServer(app);

// Initialize Socket.IO
initSocket(server);

// Port configuration
const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
