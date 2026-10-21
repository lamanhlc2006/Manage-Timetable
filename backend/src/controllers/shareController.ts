import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { ShareLink, IShareLink } from '../models/ShareLink';
import { Schedule } from '../models/Schedule';
import { AuthRequest } from '../middlewares/authMiddleware';
import { handleControllerError } from '../utils/errorHandler';
import { expandRecurringEvents } from '../config/recurrenceHelper';

/**
 * @desc    Create a share link for user's calendar
 * @route   POST /api/share/create
 * @access  Private
 */
export const createShareLink = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const { expiresIn, password, label } = req.body;

    const { randomUUID } = await import('crypto');
    const token = randomUUID();

    let expiresAt: Date | undefined;
    if (expiresIn) {
      const hours = Number(expiresIn);
      if (hours > 0) {
        expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000);
      }
    }

    let hashedPassword: string | undefined;
    if (password) {
      const salt = await bcrypt.genSalt(10);
      hashedPassword = await bcrypt.hash(password, salt);
    }

    const shareLink = await ShareLink.create({
      token,
      createdBy: req.user._id,
      permission: 'view',
      expiresAt,
      password: hashedPassword,
      label: label || undefined,
    });

    res.status(201).json({
      _id: shareLink._id,
      token: shareLink.token,
      permission: shareLink.permission,
      expiresAt: shareLink.expiresAt,
      hasPassword: !!password,
      label: shareLink.label,
      isActive: shareLink.isActive,
      accessCount: shareLink.accessCount,
      createdAt: shareLink.createdAt,
    });
  } catch (error: any) {
    handleControllerError(res, error, 'Create share link error');
  }
};

/**
 * @desc    List all share links for current user
 * @route   GET /api/share/my-links
 * @access  Private
 */
export const getMyShareLinks = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const links = await ShareLink.find({ createdBy: req.user._id }).sort({ createdAt: -1 }).lean();

    // Never send the hash, only whether there is a password
    res.json(links.map(({ password, ...rest }) => ({ ...rest, hasPassword: !!password })));
  } catch (error: any) {
    handleControllerError(res, error, 'Get share links error');
  }
};

/**
 * @desc    Delete a share link
 * @route   DELETE /api/share/:id
 * @access  Private (owner only)
 */
export const deleteShareLink = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const link = await ShareLink.findOneAndDelete({
      _id: req.params.id,
      createdBy: req.user._id,
    });

    if (!link) {
      res.status(404).json({ message: 'Share link not found' });
      return;
    }

    res.json({ message: 'Share link deleted' });
  } catch (error: any) {
    handleControllerError(res, error, 'Delete share link error');
  }
};


/**
 * Finds an active, non-expired link or answers 404/410 itself.
 * Returns null when a response has already been sent.
 */
const findAccessibleLink = async (token: string, res: Response): Promise<IShareLink | null> => {
  const link = await ShareLink.findOne({ token, isActive: true });

  if (!link) {
    res.status(404).json({ message: 'Link chia sẻ không tồn tại hoặc đã hết hạn', code: 'SHARE_NOT_FOUND' });
    return null;
  }

  if (link.expiresAt && new Date() > link.expiresAt) {
    res.status(410).json({ message: 'Link chia sẻ đã hết hạn', code: 'SHARE_EXPIRED' });
    return null;
  }

  return link;
};

const MAX_RANGE_MS = 366 * 24 * 3600 * 1000;

/**
 * Visible range from `?start=&end=` (the viewer's calendar page), at most one year;
 * defaults to last month .. next month like before (SHR-03).
 */
export const resolveShareRange = (query: Record<string, unknown>, now = new Date()) => {
  const parse = (v: unknown) => {
    const d = typeof v === 'string' ? new Date(v) : null;
    return d && !isNaN(d.getTime()) ? d : null;
  };
  const start = parse(query.start) ?? new Date(now.getFullYear(), now.getMonth() - 1, 1);
  let end = parse(query.end) ?? new Date(now.getFullYear(), now.getMonth() + 2, 0);
  if (end <= start) end = new Date(start.getTime() + 31 * 24 * 3600 * 1000);
  if (end.getTime() - start.getTime() > MAX_RANGE_MS) end = new Date(start.getTime() + MAX_RANGE_MS);
  return { rangeStart: start, rangeEnd: end };
};

const sendSharedCalendar = async (link: IShareLink, req: Request, res: Response): Promise<void> => {
  // Count a visit once (first load has no range); paging through months isn't a new visit.
  // Atomic increment so concurrent viewers don't lose counts
  if (req.query.start === undefined) {
    await ShareLink.updateOne({ _id: link._id }, { $inc: { accessCount: 1 } });
  }

  const { rangeStart, rangeEnd } = resolveShareRange(req.query as Record<string, unknown>);

  // Cancelled events aren't part of the shared schedule (SHR-03)
  const schedules = await Schedule.find({ createdBy: link.createdBy, status: { $ne: 'cancelled' } })
    .select('title description startTime endTime color category tags priority status recurrence isAllDay')
    .lean();

  const expanded = expandRecurringEvents(schedules as any, rangeStart, rangeEnd);

  // Strip sensitive info, return read-only data
  const events = expanded.map((s: any) => ({
    _id: s._id,
    title: s.title,
    description: s.description || '',
    startTime: s.startTime,
    endTime: s.endTime,
    color: s.color || '#1890ff',
    category: s.category || '',
    tags: s.tags || [],
    priority: s.priority || 'medium',
    status: s.status || 'pending',
    isAllDay: s.isAllDay || false,
  }));

  res.json({
    events,
    owner: undefined, // Don't expose owner info
    permission: link.permission,
    label: link.label,
  });
};

/**
 * @desc    Access a shared calendar (public, no auth)
 * @route   GET /api/share/:token
 * @access  Public
 *
 * Password-protected links answer 403 PASSWORD_REQUIRED (never 401: the FE
 * treats 401 as an expired session). The password goes through
 * POST /api/share/:token/access so it never lands in a URL.
 */
export const getSharedCalendar = async (req: Request, res: Response): Promise<void> => {
  try {
    const link = await findAccessibleLink(req.params.token, res);
    if (!link) return;

    if (link.password) {
      res.status(403).json({ message: 'Link này yêu cầu mật khẩu', code: 'PASSWORD_REQUIRED' });
      return;
    }

    await sendSharedCalendar(link, req, res);
  } catch (error: any) {
    handleControllerError(res, error, 'Get shared calendar error');
  }
};

/**
 * @desc    Unlock a password-protected shared calendar
 * @route   POST /api/share/:token/access  { password }
 * @access  Public (rate-limited)
 */
export const accessSharedCalendar = async (req: Request, res: Response): Promise<void> => {
  try {
    const link = await findAccessibleLink(req.params.token, res);
    if (!link) return;

    if (link.password) {
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!password) {
        res.status(403).json({ message: 'Link này yêu cầu mật khẩu', code: 'PASSWORD_REQUIRED' });
        return;
      }
      const isMatch = await bcrypt.compare(password, link.password);
      if (!isMatch) {
        res.status(403).json({ message: 'Mật khẩu không đúng', code: 'PASSWORD_INVALID' });
        return;
      }
    }

    await sendSharedCalendar(link, req, res);
  } catch (error: any) {
    handleControllerError(res, error, 'Access shared calendar error');
  }
};

/**
 * @desc    Turn a share link on/off or rename it, without deleting it (SHR-03)
 * @route   PATCH /api/share/:id  { isActive?, label? }
 * @access  Private (owner only)
 */
export const updateShareLink = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const update: Record<string, unknown> = {};
    if (req.body?.isActive !== undefined) {
      if (typeof req.body.isActive !== 'boolean') {
        res.status(400).json({ message: 'isActive phải là true/false' });
        return;
      }
      update.isActive = req.body.isActive;
    }
    if (req.body?.label !== undefined) {
      update.label = String(req.body.label).trim().slice(0, 100) || undefined;
    }
    if (Object.keys(update).length === 0) {
      res.status(400).json({ message: 'Không có thay đổi nào' });
      return;
    }

    const link = await ShareLink.findOneAndUpdate(
      { _id: req.params.id, createdBy: req.user._id },
      { $set: update },
      { new: true }
    );
    if (!link) {
      res.status(404).json({ message: 'Share link not found' });
      return;
    }

    const { password, ...rest } = link.toObject();
    res.json({ ...rest, hasPassword: !!password });
  } catch (error: any) {
    handleControllerError(res, error, 'Update share link error');
  }
};
