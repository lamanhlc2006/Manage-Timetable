import { CookieOptions, Request } from 'express';

export type CookieSameSite = 'lax' | 'strict' | 'none';

/**
 * Resolves cookie security flags from environment / request context.
 * Defaults to HTTPS-only (`secure: true`) in production and `sameSite: 'lax'`
 * so same-origin mobile browsers, PWA launches, email links, and OAuth callbacks
 * keep working reliably without blocking top-level GET navigations.
 */
export const getCookieSecurityOptions = (
  req?: Pick<Request, 'secure'>
): Pick<CookieOptions, 'httpOnly' | 'secure' | 'sameSite'> => {
  const rawSameSite = process.env.COOKIE_SAMESITE?.trim().toLowerCase();
  const sameSite: CookieSameSite =
    rawSameSite === 'strict' || rawSameSite === 'none' || rawSameSite === 'lax'
      ? rawSameSite
      : 'lax';

  const rawSecure = process.env.COOKIE_SECURE?.trim().toLowerCase();
  let secure: boolean;
  if (sameSite === 'none') {
    // Browsers reject SameSite=None cookies unless Secure is set
    secure = true;
  } else if (rawSecure === 'true') {
    secure = true;
  } else if (rawSecure === 'false') {
    secure = false;
  } else {
    secure = process.env.NODE_ENV === 'production' || Boolean(req?.secure);
  }

  return {
    httpOnly: true,
    secure,
    sameSite,
  };
};

/**
 * Resolves the public base URL (protocol + host) for backend-generated links such
 * as email verification URLs when behind a reverse proxy or same-origin host.
 */
export const resolvePublicBaseUrl = (req: Request): string => {
  if (process.env.FRONTEND_URL) {
    return process.env.FRONTEND_URL.trim().replace(/\/+$/, '');
  }
  const forwardedHost = req.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || req.get('host') || 'localhost:5000';
  return `${req.protocol}://${host}`;
};

/**
 * Resolves the frontend origin for browser redirects (Google OAuth callback, email verification).
 * Returns '' in same-origin production deployments so redirects stay relative to the current host.
 */
export const getFrontendBaseUrl = (): string => {
  if (process.env.FRONTEND_URL) {
    return process.env.FRONTEND_URL.trim().replace(/\/+$/, '');
  }
  if (process.env.ALLOWED_ORIGINS) {
    const firstOrigin = process.env.ALLOWED_ORIGINS.split(',')[0]?.trim().replace(/\/+$/, '');
    if (firstOrigin) return firstOrigin;
  }
  if (process.env.NODE_ENV === 'production') {
    return '';
  }
  return 'http://localhost:5173';
};
