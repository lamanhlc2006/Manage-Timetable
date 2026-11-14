import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { User } from '../models/User';
import { isIssuedBeforePasswordChange } from '../middlewares/authMiddleware';

let io: SocketIOServer | null = null;

const SESSION_CHECK_INTERVAL_MS = 60 * 1000;

/** Minimal Cookie header parser (name=value; ...). */
const parseCookie = (header: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const name = part.slice(0, idx).trim();
    if (!name || name in out) continue;
    try {
      out[name] = decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      out[name] = part.slice(idx + 1).trim();
    }
  }
  return out;
};

/** `accessToken` cookie of the handshake, or an explicit `auth.token` (non-browser clients). */
export const readHandshakeToken = (socket: Pick<Socket, 'handshake'>): string | undefined => {
  const cookies = parseCookie(socket.handshake.headers?.cookie || '');
  if (cookies.accessToken) return cookies.accessToken;
  const authToken = (socket.handshake.auth as any)?.token;
  return typeof authToken === 'string' && authToken ? authToken : undefined;
};

/** True when the socket's token has expired or the user may no longer be connected. */
export const isSocketSessionStale = async (socket: Pick<Socket, 'data'>): Promise<boolean> => {
  const exp = socket.data.tokenExp as number | undefined;
  if (exp && Date.now() >= exp * 1000) return true;
  const user = await User.findById(socket.data.userId).select('isActive');
  return !user || user.isActive === false;
};

export const initSocket = (httpServer: HttpServer): SocketIOServer => {
  const rawOrigins = process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(',')
    : ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:3000', 'http://127.0.0.1:3000'];

  // Filter out wildcard '*' — not allowed with credentials: true (CORS spec violation)
  const allowedOrigins = rawOrigins.filter(o => o.trim() !== '*');

  io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (allowedOrigins.indexOf(origin) !== -1) {
          callback(null, true);
        } else {
          callback(new Error('Not allowed by CORS'));
        }
      },
      credentials: true,
    },
  });

  // Socket Authentication Middleware — the httpOnly `accessToken` cookie is the only
  // credential; it is sent with the handshake (same origin / withCredentials) (AUTH-05).
  // Tokens are no longer accepted from the query string, which ends up in logs (RT-04).
  io.use(async (socket: Socket, next) => {
    try {
      const token = readHandshakeToken(socket);
      if (!token) {
        return next(new Error('Authentication error: Token missing'));
      }

      if (!process.env.JWT_SECRET) {
        return next(new Error('Authentication error: JWT_SECRET is not configured'));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET) as { id: string; iat?: number; exp?: number };

      // Same rules as the HTTP `protect` middleware (AUTH-04)
      const user = await User.findById(decoded.id).select('isActive passwordChangedAt role');
      if (!user || user.isActive === false || isIssuedBeforePasswordChange(decoded.iat, user.passwordChangedAt)) {
        return next(new Error('Authentication error: Invalid token'));
      }

      socket.data.userId = decoded.id;
      socket.data.role = user.role;
      socket.data.tokenExp = decoded.exp;
      next();
    } catch (err) {
      return next(new Error('Authentication error: Invalid token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const userId = socket.data.userId;
    if (userId) {
      socket.join(`user_${userId}`);
    }
    // Admins see every schedule change (RT-04: the room used to have no members)
    if (socket.data.role === 'admin') {
      socket.join('admin_room');
    }

    // RT-04: a socket outlives its token. Re-check periodically; once the token has
    // expired or the account is locked, drop the socket — the client refreshes its
    // cookie and reconnects ('io server disconnect').
    const timer = setInterval(async () => {
      try {
        if (await isSocketSessionStale(socket)) socket.disconnect(true);
      } catch {
        // DB hiccup: keep the socket, try again next tick
      }
    }, SESSION_CHECK_INTERVAL_MS);
    timer.unref?.();

    socket.on('disconnect', () => clearInterval(timer));
  });

  return io;
};

export const getIO = (): SocketIOServer => {
  if (!io) {
    throw new Error('Socket.IO is not initialized!');
  }
  return io;
};

/**
 * Ends every open socket of a user (password changed / reset). Clients then need a
 * valid token to reconnect — other devices can't get one, this device refreshes.
 */
export const disconnectUserSockets = (userId: string) => {
  if (io) io.in(`user_${userId}`).disconnectSockets(true);
};

export const emitScheduleCreated = (userId: string, schedule: any) => {
  if (io) {
    io.to(`user_${userId}`).emit('schedule:created', schedule);
    io.to('admin_room').emit('schedule:created', schedule);
  }
};

export const emitScheduleUpdated = (userId: string, schedule: any) => {
  if (io) {
    io.to(`user_${userId}`).emit('schedule:updated', schedule);
    io.to('admin_room').emit('schedule:updated', schedule);
  }
};

export const emitScheduleDeleted = (userId: string, scheduleId: string) => {
  if (io) {
    io.to(`user_${userId}`).emit('schedule:deleted', { id: scheduleId });
    io.to('admin_room').emit('schedule:deleted', { id: scheduleId });
  }
};

/**
 * Generic "something changed, refetch" signal for bulk changes that don't map to a
 * single schedule (template apply, ICS import, Google pull, series split) (RT-05).
 */
export const emitSchedulesChanged = (userId: string, payload: { reason: string; count?: number } = { reason: 'bulk' }) => {
  if (io) {
    io.to(`user_${userId}`).emit('schedule:changed', payload);
    io.to('admin_room').emit('schedule:changed', payload);
  }
};

export const emitNotificationNew = (userId: string, notification: any) => {
  if (io) {
    io.to(`user_${userId}`).emit('notification:new', notification);
  }
};
