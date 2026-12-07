import { Request, Response, NextFunction } from 'express';
import { ZodError, ZodSchema } from 'zod';

export interface RequestSchemas {
  body?: ZodSchema;
  query?: ZodSchema;
  params?: ZodSchema;
}

const isZodSchema = (value: unknown): value is ZodSchema =>
  !!value && typeof (value as ZodSchema).safeParse === 'function';

const formatIssues = (error: ZodError, location: string) =>
  error.issues.map((err) => ({
    field: [location, ...err.path].join('.'),
    message: err.message,
  }));

/**
 * Validates the request against Zod schemas and replaces each part with the parsed
 * (coerced, stripped) value. Passing a single schema validates the body, as before.
 * Returns 400 with the list of invalid fields (OPS-12).
 */
export const validate = (schemas: ZodSchema | RequestSchemas) => {
  const parts: RequestSchemas = isZodSchema(schemas) ? { body: schemas } : schemas;

  return (req: Request, res: Response, next: NextFunction): void => {
    const errors: { field: string; message: string }[] = [];
    const parsed: Partial<Record<keyof RequestSchemas, unknown>> = {};

    (Object.keys(parts) as (keyof RequestSchemas)[]).forEach((key) => {
      const schema = parts[key];
      if (!schema) return;
      const result = schema.safeParse(req[key] ?? {});
      if (result.success) parsed[key] = result.data;
      else errors.push(...formatIssues(result.error, key));
    });

    if (errors.length > 0) {
      res.status(400).json({
        message: 'Dữ liệu đầu vào không hợp lệ',
        // Keep the old "field" names for body-only errors so existing clients still match
        errors: errors.map((e) => (e.field.startsWith('body.') ? { ...e, field: e.field.slice(5) } : e)),
      });
      return;
    }

    if (parsed.body !== undefined) req.body = parsed.body;
    // req.query is a getter in newer Express versions — define instead of assigning
    if (parsed.query !== undefined) {
      Object.defineProperty(req, 'query', { value: parsed.query, writable: true, configurable: true, enumerable: true });
    }
    if (parsed.params !== undefined) req.params = parsed.params as any;
    next();
  };
};
