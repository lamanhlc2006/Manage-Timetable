import { CorsOptions, CorsOptionsDelegate, CorsRequest } from 'cors';

const DEFAULT_DEV_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

const firstHeaderValue = (value: string | string[] | undefined): string | undefined => {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.split(',')[0]?.trim();
};

const normalizeOrigin = (raw: string): string | null => {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed === '*') return null;
  try {
    return new URL(trimmed).origin;
  } catch {
    return trimmed;
  }
};

/**
 * Explicit CORS allowlist for cross-origin callers (e.g. Vite dev server in development
 * or explicit ALLOWED_ORIGINS / FRONTEND_URL overrides). In production same-origin deploy,
 * browser requests matching the server host are allowed automatically without ALLOWED_ORIGINS.
 */
export const getAllowedOrigins = (): string[] => {
  const configured = process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : [];
  const defaults =
    !process.env.ALLOWED_ORIGINS && process.env.NODE_ENV !== 'production' ? DEFAULT_DEV_ORIGINS : [];

  const combined = [...configured, ...defaults];
  if (process.env.FRONTEND_URL) {
    combined.push(process.env.FRONTEND_URL);
  }

  return Array.from(
    new Set(combined.map(normalizeOrigin).filter((item): item is string => Boolean(item)))
  );
};

/**
 * True when `origin` matches the scheme + host used to reach this backend directly
 * or via its reverse proxy (`trust proxy: 1` / `X-Forwarded-*`).
 */
export const isSameOriginRequest = (origin: string, req: CorsRequest): boolean => {
  const host = firstHeaderValue(req.headers['x-forwarded-host']) || firstHeaderValue(req.headers.host);
  if (!host) return false;

  const forwardedProto = firstHeaderValue(req.headers['x-forwarded-proto'])?.toLowerCase();
  const reqMeta = req as { secure?: boolean; socket?: { encrypted?: boolean } };
  const isHttps =
    forwardedProto === 'https' ||
    Boolean(reqMeta.secure) ||
    Boolean(reqMeta.socket?.encrypted);
  const proto =
    forwardedProto === 'http' || forwardedProto === 'https' ? forwardedProto : isHttps ? 'https' : 'http';

  try {
    return new URL(origin).origin === new URL(`${proto}://${host}`).origin;
  } catch {
    return false;
  }
};

export const isOriginAllowed = (origin: string | undefined, req: CorsRequest): boolean => {
  if (!origin) return true;
  if (isSameOriginRequest(origin, req)) return true;

  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  return getAllowedOrigins().includes(normalized);
};

export const createCorsDelegate = (): CorsOptionsDelegate => {
  return (req: CorsRequest, callback) => {
    const origin = req.headers.origin;
    if (!origin) {
      const options: CorsOptions = { origin: false, credentials: true };
      callback(null, options);
      return;
    }

    if (isOriginAllowed(origin, req)) {
      const options: CorsOptions = { origin: true, credentials: true };
      callback(null, options);
      return;
    }

    callback(Object.assign(new Error('Not allowed by CORS'), { status: 403, statusCode: 403 }));
  };
};
