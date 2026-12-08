import crypto from 'crypto';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import mongoose from 'mongoose';

import authRoutes from './routes/authRoutes';
import scheduleRoutes from './routes/scheduleRoutes';
import userRoutes from './routes/userRoutes';
import notificationRoutes from './routes/notificationRoutes';
import categoryRoutes from './routes/categoryRoutes';
import tagRoutes from './routes/tagRoutes';
import focusSessionRoutes from './routes/focusSessionRoutes';
import shareRoutes from './routes/shareRoutes';
import analyticsRoutes from './routes/analyticsRoutes';
import templateRoutes from './routes/templateRoutes';
import groupRoutes from './routes/groupRoutes';
import { scheduleLimiter } from './middlewares/rateLimiter';
import { globalErrorHandler } from './middlewares/errorHandler';

/**
 * Creates and configures the Express app.
 * Separated from index.ts so it can be imported by supertest in integration tests.
 */
export const createApp = () => {
  const app = express();

  // Security headers + structured request logging with X-Request-Id (OPS-14)
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    pinoHttp({
      level: process.env.NODE_ENV === 'test' ? 'silent' : (process.env.LOG_LEVEL || 'info'),
      genReqId: (req) => {
        const incoming = req.headers['x-request-id'];
        return typeof incoming === 'string' && incoming.trim()
          ? incoming.trim().slice(0, 128)
          : crypto.randomUUID();
      },
      customProps: (req: any) => ({ requestId: req.id }),
      redact: {
        paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
        censor: '[REDACTED]',
      },
    })
  );
  app.use((req, res, next) => {
    if ((req as any).id) {
      res.setHeader('X-Request-Id', String((req as any).id));
    }
    next();
  });

  // Middlewares
  const allowedOrigins = process.env.ALLOWED_ORIGINS 
    ? process.env.ALLOWED_ORIGINS.split(',') 
    : ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:3000', 'http://127.0.0.1:3000'];

  app.use(cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (allowedOrigins.indexOf(origin) !== -1) {
        callback(null, true);
      } else {
        callback(Object.assign(new Error('Not allowed by CORS'), { status: 403, statusCode: 403 }));
      }
    },
    credentials: true
  }));
  app.use(express.json());
  app.use(cookieParser());

  // Health check for load balancers / uptime monitors (OPS-15); 503 until MongoDB is connected
  app.get('/api/health', (_req, res) => {
    const dbUp = mongoose.connection.readyState === 1;
    res.status(dbUp ? 200 : 503).json({ status: dbUp ? 'ok' : 'degraded', db: dbUp ? 'up' : 'down' });
  });

  // Database connectivity check
  app.use('/api', (req, res, next) => {
    if (mongoose.connection.readyState !== 1) {
      res.status(503).json({
        message: 'Không thể kết nối đến cơ sở dữ liệu MongoDB.',
      });
      return;
    }
    next();
  });

  // Routes (auth rate limiters are mounted per-endpoint in authRoutes so /me is unaffected)
  app.use('/api/auth', authRoutes);
  app.use('/api/schedules', scheduleLimiter, scheduleRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/categories', categoryRoutes);
  app.use('/api/tags', tagRoutes);
  app.use('/api/focus-sessions', focusSessionRoutes);
  app.use('/api/share', shareRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/templates', templateRoutes);
  app.use('/api/groups', groupRoutes);

  app.get('/', (req, res) => {
    res.send('Timetable Management API is running...');
  });

  // JSON 404 for unknown API routes (OPS-14)
  app.use('/api', (_req, res) => {
    res.status(404).json({ message: 'API endpoint not found' });
  });

  // Global Error Handler
  app.use(globalErrorHandler);

  return app;
};
