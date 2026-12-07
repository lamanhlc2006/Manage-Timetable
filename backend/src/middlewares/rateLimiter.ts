import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

/**
 * Rate limiter for public auth endpoints (/register, /refresh, /verify-email)
 * Max 60 requests per 1 minute per IP
 */
export const authLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  limit: 60, // Raised to 60 requests/min for smoother dev testing & refresh token rotation
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: 'Quá nhiều yêu cầu xác thực. Vui lòng thử lại sau 1 phút.',
  },
});

/**
 * Stricter rate limiter for login attempts (AUTH-11).
 * Max 10 failed attempts per minute keyed by normalized IP + identifier.
 */
export const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const ip = ipKeyGenerator(req.ip || '');
    const identifier = typeof req.body?.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : typeof req.body?.username === 'string'
        ? req.body.username.trim().toLowerCase()
        : '';
    return `${ip}:${identifier}`;
  },
  message: {
    message: 'Quá nhiều lần đăng nhập thất bại. Vui lòng thử lại sau 1 phút.',
  },
});

/**
 * Rate limiter for Schedule endpoints (/api/schedules/*)
 * Max 100 requests per 1 minute
 */
export const scheduleLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  limit: 500, // Raised to 500 requests/min to accommodate active UI filtering & analytics
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: 'Quá nhiều yêu cầu đến hệ thống lịch trình. Vui lòng thử lại sau 1 phút.',
  },
});

/**
 * Rate limiter for unlocking password-protected share links
 * (POST /api/share/:token/access) — slows down password brute-force.
 * Max 10 attempts per 15 minutes per IP
 */
export const shareAccessLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: 'Nhập sai mật khẩu quá nhiều lần. Vui lòng thử lại sau 15 phút.',
    code: 'TOO_MANY_ATTEMPTS',
  },
});
