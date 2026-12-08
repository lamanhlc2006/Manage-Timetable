import crypto from 'crypto';
import { Request, Response } from 'express';
import { runReminderJob } from '../services/reminderCron';
import { handleControllerError } from '../utils/errorHandler';

const extractCronSecret = (req: Request): string => {
  const headerSecret = req.get('x-cron-secret');
  if (typeof headerSecret === 'string' && headerSecret.trim()) {
    return headerSecret.trim();
  }
  const authHeader = req.get('authorization');
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
};

const safeSecretMatch = (provided: string, expected: string): boolean => {
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
};

/**
 * @desc    Trigger a reminder pass externally (for sleeping free-tier servers)
 * @route   POST /api/cron/reminders
 * @access  Protected by CRON_SECRET header
 */
export const triggerRemindersCron = async (req: Request, res: Response): Promise<void> => {
  const expectedSecret = process.env.CRON_SECRET?.trim();
  if (!expectedSecret) {
    res.status(503).json({ message: 'Cron endpoint is not configured.' });
    return;
  }

  const providedSecret = extractCronSecret(req);
  if (!providedSecret || !safeSecretMatch(providedSecret, expectedSecret)) {
    res.status(401).json({ message: 'Unauthorized cron request.' });
    return;
  }

  try {
    const result = await runReminderJob();
    res.json({ ok: true, sent: result.sent, skipped: result.skipped });
  } catch (error: any) {
    handleControllerError(res, error, 'Cron reminders error');
  }
};
