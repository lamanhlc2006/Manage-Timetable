import { z } from 'zod';

const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optionalString = () =>
  z.preprocess(emptyToUndefined, z.string().trim().min(1).optional());

const optionalInt = (min: number, max?: number) => {
  const num = max !== undefined ? z.coerce.number().int().min(min).max(max) : z.coerce.number().int().min(min);
  return z.preprocess(emptyToUndefined, num.optional());
};

const isValidHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

const isValidTimezone = (tz: string): boolean => {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

export const envSchema = z
  .object({
    NODE_ENV: z.preprocess(
      emptyToUndefined,
      z.enum(['development', 'production', 'test']).default('development')
    ),
    PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(65535).default(5000)),
    LOG_LEVEL: z.preprocess(
      emptyToUndefined,
      z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional()
    ),
    APP_TIMEZONE: optionalString().refine((val) => !val || isValidTimezone(val), {
      message: 'APP_TIMEZONE must be a valid IANA timezone',
    }),
    MONGO_URI: z.preprocess(
      emptyToUndefined,
      z
        .string({ message: 'MONGO_URI is required' })
        .trim()
        .min(1, 'MONGO_URI is required')
        .refine(
          (val) => val.startsWith('mongodb://') || val.startsWith('mongodb+srv://'),
          'MONGO_URI must start with mongodb:// or mongodb+srv://'
        )
    ),
    MONGO_CONNECT_RETRIES: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).default(5)),
    MONGO_CONNECT_RETRY_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(0).default(2000)),
    JWT_SECRET: z.preprocess(
      emptyToUndefined,
      z.string({ message: 'JWT_SECRET is required' }).trim().min(1, 'JWT_SECRET is required')
    ),
    JWT_REFRESH_SECRET: z.preprocess(
      emptyToUndefined,
      z
        .string({ message: 'JWT_REFRESH_SECRET is required' })
        .trim()
        .min(1, 'JWT_REFRESH_SECRET is required')
    ),
    TOKEN_ENCRYPTION_KEY: z.preprocess(
      emptyToUndefined,
      z.string().min(32, 'TOKEN_ENCRYPTION_KEY must be at least 32 characters').optional()
    ),
    SEED: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
    SEED_ADMIN_PASSWORD: optionalString(),
    SEED_USER_PASSWORD: optionalString(),
    FRONTEND_URL: optionalString().refine((val) => !val || isValidHttpUrl(val), {
      message: 'FRONTEND_URL must be a valid http(s) URL',
    }),
    ALLOWED_ORIGINS: optionalString().refine(
      (val) =>
        !val ||
        val
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
          .every(isValidHttpUrl),
      { message: 'ALLOWED_ORIGINS must be a comma-separated list of http(s) URLs' }
    ),
    COOKIE_SECURE: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
    COOKIE_SAMESITE: z.preprocess(emptyToUndefined, z.enum(['lax', 'strict', 'none']).optional()),
    GOOGLE_CLIENT_ID: optionalString(),
    GOOGLE_CLIENT_SECRET: optionalString(),
    GOOGLE_REDIRECT_URI: optionalString().refine((val) => !val || isValidHttpUrl(val), {
      message: 'GOOGLE_REDIRECT_URI must be a valid http(s) URL',
    }),
    VAPID_PUBLIC_KEY: optionalString(),
    VAPID_PRIVATE_KEY: optionalString(),
    VAPID_MAILTO: optionalString().refine(
      (val) => !val || val.startsWith('mailto:') || val.startsWith('http://') || val.startsWith('https://'),
      { message: 'VAPID_MAILTO must start with mailto:, http://, or https://' }
    ),
    SMTP_HOST: optionalString(),
    SMTP_PORT: optionalInt(1, 65535),
    SMTP_USER: optionalString(),
    SMTP_PASS: optionalString(),
    SMTP_FROM: optionalString(),
    CRON_SECRET: optionalString(),
    ENABLE_INTERNAL_CRON: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      if (data.JWT_SECRET.length < 16 || data.JWT_SECRET.startsWith('CHANGE_ME')) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_SECRET'],
          message: 'JWT_SECRET must be a strong secret (>= 16 chars) in production',
        });
      }
      if (data.JWT_REFRESH_SECRET.length < 16 || data.JWT_REFRESH_SECRET.startsWith('CHANGE_ME')) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_REFRESH_SECRET'],
          message: 'JWT_REFRESH_SECRET must be a strong secret (>= 16 chars) in production',
        });
      }
    }

    if (data.GOOGLE_CLIENT_ID && !data.GOOGLE_CLIENT_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['GOOGLE_CLIENT_SECRET'],
        message: 'GOOGLE_CLIENT_SECRET is required when GOOGLE_CLIENT_ID is set',
      });
    }

    if (data.GOOGLE_CLIENT_ID && !data.TOKEN_ENCRYPTION_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['TOKEN_ENCRYPTION_KEY'],
        message: 'TOKEN_ENCRYPTION_KEY is required when GOOGLE_CLIENT_ID is set',
      });
    }

    if (Boolean(data.VAPID_PUBLIC_KEY) !== Boolean(data.VAPID_PRIVATE_KEY)) {
      ctx.addIssue({
        code: 'custom',
        path: [data.VAPID_PUBLIC_KEY ? 'VAPID_PRIVATE_KEY' : 'VAPID_PUBLIC_KEY'],
        message: 'VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must both be configured together',
      });
    }

    if (data.COOKIE_SAMESITE === 'none' && data.COOKIE_SECURE === 'false') {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'COOKIE_SECURE cannot be false when COOKIE_SAMESITE is none',
      });
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

/**
 * Validates backend startup environment variables with zod (OPS-16).
 * Throws a readable error listing every invalid or missing variable.
 */
export const validateEnv = (rawEnv: Record<string, string | undefined> = process.env): AppEnv => {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
};
