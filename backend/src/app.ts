import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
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
import cronRoutes from './routes/cronRoutes';
import { scheduleLimiter } from './middlewares/rateLimiter';
import { globalErrorHandler } from './middlewares/errorHandler';
import { createCorsDelegate } from './utils/cors';

export interface CreateAppOptions {
  frontendDistPath?: string;
}

/**
 * Creates and configures the Express app.
 * Separated from index.ts so it can be imported by supertest in integration tests.
 */
export const createApp = (options: CreateAppOptions = {}) => {
  const app = express();

  // Trust 1 reverse-proxy hop (Render, Railway, Fly.io, Nginx) so req.ip,
  // req.protocol, req.secure, and rate limiters work accurately behind TLS termination.
  app.set('trust proxy', 1);

  // Security headers + CSP tailored for frontend bundle, Google Fonts, Socket.IO, and PWA sw.js
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'self'"],
          formAction: ["'self'"],
          scriptSrc: ["'self'"],
          scriptSrcAttr: ["'none'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: [
            "'self'",
            'ws:',
            'wss:',
            'https://fonts.googleapis.com',
            'https://fonts.gstatic.com',
          ],
          workerSrc: ["'self'"],
          manifestSrc: ["'self'"],
          upgradeInsecureRequests: null,
        },
      },
    })
  );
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
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.headers["x-cron-secret"]',
          'res.headers["set-cookie"]',
        ],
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

  // Same-origin browser requests are allowed without ALLOWED_ORIGINS; cross-origin
  // requests still require an explicit match in ALLOWED_ORIGINS / FRONTEND_URL.
  app.use(cors(createCorsDelegate()));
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
  app.use('/api/cron', cronRoutes);

  // JSON 404 for unknown API routes (OPS-14)
  app.use('/api', (_req, res) => {
    res.status(404).json({ message: 'API endpoint not found' });
  });

  // Serve built frontend bundle on the same origin when frontend/dist exists
  const frontendDistDir = options.frontendDistPath
    ? path.resolve(options.frontendDistPath)
    : path.resolve(__dirname, '../../frontend/dist');
  const indexHtmlPath = path.join(frontendDistDir, 'index.html');

  if (fs.existsSync(indexHtmlPath)) {
    const assetsSegment = `${path.sep}assets${path.sep}`;
    app.use(
      express.static(frontendDistDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const baseName = path.basename(filePath);
          if (baseName === 'sw.js' || baseName === 'manifest.json' || baseName === 'index.html') {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.includes(assetsSegment)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );

    // SPA fallback for client-side routes; keep missing /assets/* and /socket.io out
    app.use((req, res, next) => {
      if (
        (req.method === 'GET' || req.method === 'HEAD') &&
        !req.path.startsWith('/api') &&
        !req.path.startsWith('/assets/') &&
        !req.path.startsWith('/socket.io')
      ) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(indexHtmlPath);
        return;
      }
      next();
    });
  } else {
    app.get('/', (_req, res) => {
      res.send('Timetable Management API is running...');
    });
  }

  // Global Error Handler
  app.use(globalErrorHandler);

  return app;
};
