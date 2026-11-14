import { Request, Response, NextFunction } from 'express';
import { mapError } from '../utils/errorHandler';

/**
 * Global Express Error Handling Middleware.
 * Catches any unhandled errors passed via next(err) or thrown in async routes.
 */
export const globalErrorHandler = (
  err: any,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  next: NextFunction
): void => {
  const { status, body } = mapError(err);
  if (status >= 500) console.error('Unhandled System Error:', err);
  res.status(status).json(body);
};
