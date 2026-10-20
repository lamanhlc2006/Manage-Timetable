import rateLimit from 'express-rate-limit';

/**
 * Rate limiter for Auth endpoints (/api/auth/*)
 * Max 10 requests per 1 minute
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
