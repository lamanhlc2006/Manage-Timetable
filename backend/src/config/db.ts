import mongoose from 'mongoose';
import { seedDatabase, shouldSeedDemoUsers } from './seed';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Connects to MongoDB, retrying with a growing delay (OPS-10).
 * Throws after the last attempt instead of swallowing the error, so the caller
 * can stop the process cleanly rather than crash later on an unhandled rejection.
 *
 * Env: MONGO_CONNECT_RETRIES (default 5), MONGO_CONNECT_RETRY_MS (default 2000).
 */
export const connectDB = async (): Promise<void> => {
  const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/timetable-app';
  const envNumber = (name: string, fallback: number) => {
    const n = Number(process.env[name]);
    return process.env[name] !== undefined && Number.isFinite(n) ? n : fallback;
  };
  const retries = Math.max(1, envNumber('MONGO_CONNECT_RETRIES', 5));
  const baseDelay = Math.max(0, envNumber('MONGO_CONNECT_RETRY_MS', 2000));

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
      console.log('MongoDB connected successfully');
      break;
    } catch (error: any) {
      console.error(`MongoDB connection attempt ${attempt}/${retries} failed: ${error?.message || error}`);
      if (attempt === retries) {
        console.warn('⚠️ Không thể kết nối tới MongoDB. Kiểm tra dịch vụ MongoDB (mongod service hoặc Docker container) và MONGO_URI.');
        throw error;
      }
      await sleep(baseDelay * attempt);
    }
  }

  if (shouldSeedDemoUsers()) {
    await seedDatabase();
  }
};
