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

    const links = await ShareLink.find({ createdBy: req.user._id })
      .sort({ createdAt: -1 })
      .select('-password');

    res.json(links);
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

const sendSharedCalendar = async (link: IShareLink, res: Response): Promise<void> => {
  // Atomic increment so concurrent viewers don't lose counts
  await ShareLink.updateOne({ _id: link._id }, { $inc: { accessCount: 1 } });

  // Fetch schedules — expand 3 months around now
  const now = new Date();
  const rangeStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const rangeEnd = new Date(now.getFullYear(), now.getMonth() + 2, 0);

  const schedules = await Schedule.find({ createdBy: link.createdBy })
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

    await sendSharedCalendar(link, res);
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

    await sendSharedCalendar(link, res);
  } catch (error: any) {
    handleControllerError(res, error, 'Access shared calendar error');
  }
};
