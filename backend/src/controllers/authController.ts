import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { User } from '../models/User';
import { AuthRequest } from '../middlewares/authMiddleware';
import { handleControllerError } from '../utils/errorHandler';
import crypto from 'crypto';
import {
  storeRefreshToken,
  findRefreshToken,
  revokeRefreshToken,
  markRotated,
  isWithinRotationGrace,
  revokeAllSessions,
  hashToken,
} from '../utils/refreshTokens';
import { disconnectUserSockets } from '../config/socket';
import { IUser } from '../types';
import { getUserTimezone } from '../utils/timezone';
import { isEmailConfigured, sendEmailVerification } from '../services/emailService';
import { getCookieSecurityOptions, getFrontendBaseUrl, resolvePublicBaseUrl } from '../utils/cookies';
import { verifyEmailQuery } from '../validations';

const getJwtSecret = (): string => {
  if (!process.env.JWT_SECRET) throw new Error('FATAL: JWT_SECRET environment variable is not configured');
  return process.env.JWT_SECRET;
};
const getJwtRefreshSecret = (): string => {
  if (!process.env.JWT_REFRESH_SECRET) throw new Error('FATAL: JWT_REFRESH_SECRET environment variable is not configured');
  return process.env.JWT_REFRESH_SECRET;
};

/** Profile fields the client may cache — no tokens or secrets (AUTH-05, AUTH-08). */
const publicProfile = (user: IUser) => ({
  _id: user._id,
  username: user.username,
  email: user.email,
  role: user.role,
  bufferMinutes: user.bufferMinutes || 0,
  emailNotifications: user.emailNotifications || false,
  notificationEmail: user.notificationEmail || '',
  timezone: getUserTimezone(user),
  language: user.language || 'vi',
  hasCustomTimezone: !!user.timezone,
  ...(user.pendingEmail ? { pendingEmail: user.pendingEmail } : {}),
});

// Helper function to generate Access Token (15 minutes expiration)
const generateAccessToken = (id: string): string => {
  return jwt.sign({ id }, getJwtSecret(), {
    expiresIn: '15m',
  });
};

// Helper function to generate Refresh Token (7 days expiration)
// jti makes every token unique (two logins in the same second used to collide on the unique index)
const generateRefreshToken = (id: string): string => {
  return jwt.sign({ id, jti: crypto.randomUUID() }, getJwtRefreshSecret(), {
    expiresIn: '7d',
  });
};

const setAccessCookie = (res: Response, accessToken: string): void => {
  res.cookie('accessToken', accessToken, {
    ...getCookieSecurityOptions(res.req),
    maxAge: 15 * 60 * 1000,
  });
};

/** New access + refresh pair for `userId`, stored (hashed) and set as cookies. */
const startSession = async (res: Response, userId: string): Promise<string> => {
  const accessToken = generateAccessToken(userId);
  const refreshToken = generateRefreshToken(userId);
  await storeRefreshToken(refreshToken, userId, new Date(Date.now() + 7 * 24 * 3600 * 1000));
  setAuthCookies(res, accessToken, refreshToken);
  return accessToken;
};

// Helper function to set authentication cookies
const setAuthCookies = (res: Response, accessToken: string, refreshToken: string): void => {
  const cookieSecurity = getCookieSecurityOptions(res.req);

  res.cookie('accessToken', accessToken, {
    ...cookieSecurity,
    maxAge: 15 * 60 * 1000, // 15 minutes
  });

  res.cookie('refreshToken', refreshToken, {
    ...cookieSecurity,
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  });
};

const clearAuthCookies = (res: Response): void => {
  const cookieSecurity = getCookieSecurityOptions(res.req);
  res.cookie('token', '', { ...cookieSecurity, expires: new Date(0) });
  res.cookie('accessToken', '', { ...cookieSecurity, expires: new Date(0) });
  res.cookie('refreshToken', '', { ...cookieSecurity, expires: new Date(0) });
};

/**
 * @desc    Register a new user
 * @route   POST /api/auth/register
 * @access  Public
 */
export const registerUser = async (req: Request, res: Response): Promise<void> => {
  const { username, email, password } = req.body;

  try {
    const cleanUsername = username ? username.trim() : '';
    const cleanEmail = email ? email.toLowerCase().trim() : '';

    if (!cleanUsername || !cleanEmail || !password) {
      res.status(400).json({ message: 'Vui lòng điền đầy đủ các thông tin bắt buộc.' });
      return;
    }

    // Check if user already exists
    const userExists = await User.findOne({
      $or: [
        { email: cleanEmail },
        { username: cleanUsername },
      ],
    });

    if (userExists) {
      res.status(400).json({ message: 'Tên tài khoản hoặc email đã được đăng ký.' });
      return;
    }

    // Create new user
    const user = await User.create({
      username: cleanUsername,
      email: cleanEmail,
      password,
      role: 'user',
    });

    if (user) {
      const accessToken = generateAccessToken(user._id.toString());
      const refreshToken = generateRefreshToken(user._id.toString());
      const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);

      await storeRefreshToken(refreshToken, user._id, expiresAt);

      setAuthCookies(res, accessToken, refreshToken);

      // The access token lives only in the httpOnly cookie — never in JS-readable storage (AUTH-05)
      res.status(201).json(publicProfile(user));
    } else {
      res.status(400).json({ message: 'Dữ liệu người dùng không hợp lệ.' });
    }
  } catch (error: any) {
    handleControllerError(res, error, 'Register error');
  }
};

/**
 * @desc    Authenticate user and get token
 * @route   POST /api/auth/login
 * @access  Public
 */
export const loginUser = async (req: Request, res: Response): Promise<void> => {
  const { email, password } = req.body;

  try {
    const cleanEmail = email ? email.toLowerCase().trim() : '';

    // Find user by email
    const user = await User.findOne({ email: cleanEmail });

    // Validate password and generate token
    if (user && (await user.matchPassword(password))) {
      if (user.isActive === false) {
        res.status(403).json({
          message: 'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.',
          code: 'ACCOUNT_LOCKED',
        });
        return;
      }

      const accessToken = generateAccessToken(user._id.toString());
      const refreshToken = generateRefreshToken(user._id.toString());
      const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);

      await storeRefreshToken(refreshToken, user._id, expiresAt);

      setAuthCookies(res, accessToken, refreshToken);

      // Update lastLoginAt timestamp
      await User.findByIdAndUpdate(user._id, { lastLoginAt: new Date() });

      res.json(publicProfile(user));
    } else {
      res.status(401).json({ message: 'Email hoặc mật khẩu không chính xác.' });
    }
  } catch (error: any) {
    handleControllerError(res, error, 'Login error');
  }
};

/**
 * @desc    Refresh access token using refresh token rotation
 * @route   POST /api/auth/refresh
 * @access  Public
 */
export const refreshAccessToken = async (req: Request, res: Response): Promise<void> => {
  try {
    const refreshToken = req.cookies?.refreshToken || req.body?.refreshToken;

    if (!refreshToken) {
      res.status(401).json({ message: 'No refresh token provided' });
      return;
    }

    let decoded: any;
    try {
      decoded = jwt.verify(refreshToken, getJwtRefreshSecret());
    } catch (err) {
      res.status(401).json({ message: 'Invalid or expired refresh token' });
      return;
    }

    const existingToken = await findRefreshToken(refreshToken);

    if (!existingToken) {
      res.status(401).json({ message: 'Refresh token not found in database' });
      return;
    }

    // Two tabs refreshing at once: the slower one presents the just-rotated token.
    // Give it an access token (the browser already holds the new refresh cookie) instead
    // of treating it as theft and logging out every session (AUTH-03).
    if (existingToken.isRevoked && (await isWithinRotationGrace(existingToken))) {
      const graceUser = await User.findById(decoded.id);
      if (!graceUser) {
        res.status(401).json({ message: 'User unauthorized or account suspended' });
        return;
      }
      if (graceUser.isActive === false) {
        res.status(403).json({ message: 'Tài khoản của bạn đã bị khóa.', code: 'ACCOUNT_LOCKED' });
        return;
      }
      const accessToken = generateAccessToken(graceUser._id.toString());
      setAccessCookie(res, accessToken);
      res.json({ refreshed: true });
      return;
    }

    // Reuse Detection Security: If a revoked token is used, invalidate all sessions for this user!
    if (existingToken.isRevoked) {
      console.warn(`[Security Alert] Revoked refresh token reuse detected for user ${existingToken.user}`);
      await revokeAllSessions(existingToken.user);
      clearAuthCookies(res);
      res.status(401).json({ message: 'Revoked refresh token reused. All sessions invalidated.' });
      return;
    }

    const user = await User.findById(decoded.id);
    if (!user) {
      res.status(401).json({ message: 'User unauthorized or account suspended' });
      return;
    }
    if (user.isActive === false) {
      res.status(403).json({ message: 'Tài khoản của bạn đã bị khóa.', code: 'ACCOUNT_LOCKED' });
      return;
    }

    // Rotate tokens: Revoke old refresh token & create new pair
    const newAccessToken = generateAccessToken(user._id.toString());
    const newRefreshToken = generateRefreshToken(user._id.toString());
    const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);

    await markRotated(existingToken, newRefreshToken);
    await storeRefreshToken(newRefreshToken, user._id, expiresAt);

    setAuthCookies(res, newAccessToken, newRefreshToken);

    res.json({ refreshed: true });
  } catch (error: any) {
    handleControllerError(res, error, 'Refresh token error');
  }
};

/**
 * @desc    Get current user profile
 * @route   GET /api/auth/me
 * @access  Private
 */
export const getMe = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'Not authorized' });
      return;
    }

    res.json({
      ...publicProfile(req.user),
      calendarFeedToken: req.user.calendarFeedToken || '',
    });
  } catch (error: any) {
    handleControllerError(res, error, 'Profile error');
  }
};

/**
 * @desc    Logout user and clear token cookies
 * @route   POST /api/auth/logout
 * @access  Public
 */
export const logoutUser = async (req: Request, res: Response): Promise<void> => {
  try {
    const refreshToken = req.cookies?.refreshToken || req.body?.refreshToken;
    if (refreshToken) {
      await revokeRefreshToken(refreshToken);
    }
  } catch (e) {
    console.error('Error revoking refresh token during logout:', e);
  }

  clearAuthCookies(res);

  res.json({ message: 'Logged out successfully' });
};

/**
 * @desc    Update user profile
 * @route   PATCH /api/auth/profile
 * @access  Private
 */
export const updateProfile = async (req: AuthRequest, res: Response): Promise<void> => {
  const { username, email, bufferMinutes, emailNotifications, notificationEmail, timezone, language } = req.body;

  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const user = await User.findById(req.user._id);
    if (!user) {
      res.status(404).json({ message: 'Không tìm thấy người dùng' });
      return;
    }

    // PATCH semantics: omitted fields keep their current value (SET-01)
    const cleanUsername = username !== undefined ? String(username).trim() : user.username;
    const cleanEmail = email !== undefined ? String(email).toLowerCase().trim() : user.email;

    if (!cleanUsername || !cleanEmail) {
      res.status(400).json({ message: 'Vui lòng điền đầy đủ username và email.' });
      return;
    }

    // Check if new username or email is already taken by someone else
    const emailChanged = email !== undefined && cleanEmail !== user.email;
    if (cleanUsername !== user.username || emailChanged) {
      const existingUser = await User.findOne({
        _id: { $ne: user._id },
        $or: [
          { username: cleanUsername },
          { email: cleanEmail },
          ...(emailChanged ? [{ pendingEmail: cleanEmail }] : []),
        ],
      });

      if (existingUser) {
        res.status(400).json({ message: 'Tên tài khoản hoặc email đã tồn tại.' });
        return;
      }
    }

    let emailVerificationSent = false;
    if (emailChanged) {
      if (isEmailConfigured()) {
        const rawToken = crypto.randomBytes(32).toString('hex');
        const baseUrl = resolvePublicBaseUrl(req);
        const verifyUrl = `${baseUrl}/api/auth/verify-email?token=${encodeURIComponent(rawToken)}`;
        const sent = await sendEmailVerification(
          cleanEmail,
          verifyUrl,
          user.language === 'en' ? 'en' : 'vi'
        );
        if (!sent) {
          res.status(502).json({ message: 'Không thể gửi email xác minh. Vui lòng thử lại sau.' });
          return;
        }
        user.pendingEmail = cleanEmail;
        user.emailVerificationToken = hashToken(rawToken);
        user.emailVerificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);
        emailVerificationSent = true;
      } else {
        user.email = cleanEmail;
        user.pendingEmail = undefined;
        user.emailVerificationToken = undefined;
        user.emailVerificationExpires = undefined;
      }
    } else if (email !== undefined && cleanEmail === user.email) {
      user.pendingEmail = undefined;
      user.emailVerificationToken = undefined;
      user.emailVerificationExpires = undefined;
    }

    user.username = cleanUsername;

    // Update buffer minutes if provided
    if (bufferMinutes !== undefined) {
      const buffer = Math.max(0, Math.min(60, Number(bufferMinutes) || 0));
      (user as any).bufferMinutes = buffer;
    }

    // Update email notification preferences
    if (emailNotifications !== undefined) {
      (user as any).emailNotifications = !!emailNotifications;
    }
    if (notificationEmail !== undefined) {
      (user as any).notificationEmail = notificationEmail ? notificationEmail.toLowerCase().trim() : '';
    }

    if (timezone !== undefined) {
      // '' resets to the app default; anything else must be a real IANA zone (validated by zod)
      user.timezone = timezone ? String(timezone) : undefined;
    }

    if (language !== undefined) user.language = language;

    await user.save();

    res.json({
      ...publicProfile(user),
      ...(emailVerificationSent ? { emailVerificationSent: true } : {}),
    });
  } catch (error: any) {
    handleControllerError(res, error, 'Update profile error');
  }
};

const wantsJsonResponse = (req: Request): boolean => {
  if (!req.headers.accept) return false;
  return req.accepts(['html', 'json']) === 'json';
};

const respondVerifyOutcome = (
  res: Response,
  preferJson: boolean,
  status: 'success' | 'invalid' | 'taken',
  httpStatus: number,
  payload: Record<string, unknown>
): void => {
  if (preferJson) {
    res.status(httpStatus).json(payload);
    return;
  }
  res.redirect(`${getFrontendBaseUrl()}/settings?email_verified=${status}`);
};

/**
 * @desc    Confirm pending email address change via verification token
 * @route   GET /api/auth/verify-email?token=...
 * @access  Public
 */
export const verifyEmail = async (req: Request, res: Response): Promise<void> => {
  const preferJson = wantsJsonResponse(req);
  try {
    const parsed = verifyEmailQuery.safeParse(req.query ?? {});
    if (!parsed.success) {
      respondVerifyOutcome(res, preferJson, 'invalid', 400, { message: 'Token xác minh không hợp lệ.' });
      return;
    }

    const user = await User.findOne({
      emailVerificationToken: hashToken(parsed.data.token),
      emailVerificationExpires: { $gt: new Date() },
    });

    if (!user || !user.pendingEmail) {
      respondVerifyOutcome(res, preferJson, 'invalid', 400, {
        message: 'Liên kết xác minh email không hợp lệ hoặc đã hết hạn.',
      });
      return;
    }

    const duplicate = await User.findOne({
      _id: { $ne: user._id },
      email: user.pendingEmail,
    });
    if (duplicate) {
      user.pendingEmail = undefined;
      user.emailVerificationToken = undefined;
      user.emailVerificationExpires = undefined;
      await user.save();
      respondVerifyOutcome(res, preferJson, 'taken', 409, {
        message: 'Email này đã được sử dụng bởi tài khoản khác.',
      });
      return;
    }

    user.email = user.pendingEmail;
    user.pendingEmail = undefined;
    user.emailVerificationToken = undefined;
    user.emailVerificationExpires = undefined;
    await user.save();

    respondVerifyOutcome(res, preferJson, 'success', 200, {
      message: 'Xác minh email thành công.',
      email: user.email,
    });
  } catch (error: any) {
    if (preferJson) {
      handleControllerError(res, error, 'Verify email error');
    } else {
      console.error('Verify email error:', error);
      res.redirect(`${getFrontendBaseUrl()}/settings?email_verified=invalid`);
    }
  }
};

/**
 * @desc    Change user password
 * @route   PATCH /api/auth/change-password
 * @access  Private
 */
export const changePassword = async (req: AuthRequest, res: Response): Promise<void> => {
  const { currentPassword, newPassword } = req.body;

  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    if (!currentPassword || !newPassword) {
      res.status(400).json({ message: 'Vui lòng điền đầy đủ mật khẩu hiện tại và mật khẩu mới.' });
      return;
    }

    if (newPassword.length < 6) {
      res.status(400).json({ message: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
      return;
    }

    const user = await User.findById(req.user._id);
    if (!user) {
      res.status(404).json({ message: 'Không tìm thấy người dùng' });
      return;
    }

    // Verify current password
    const isMatch = await user.matchPassword(currentPassword);
    if (!isMatch) {
      res.status(400).json({ message: 'Mật khẩu hiện tại không chính xác.' });
      return;
    }

    user.password = newPassword;
    await user.save();

    // AUTH-04: every other session (refresh tokens, open sockets) ends; this device
    // gets a fresh pair so the user stays signed in here
    await revokeAllSessions(user._id);
    disconnectUserSockets(user._id.toString());
    await startSession(res, user._id.toString());

    res.json({ message: 'Đổi mật khẩu thành công.' });
  } catch (error: any) {
    handleControllerError(res, error, 'Change password error');
  }
};

/**
 * @desc    Generate a unique calendar feed token
 * @route   POST /api/auth/generate-feed-token
 * @access  Private
 */
export const generateFeedToken = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }
    const { randomUUID } = await import('crypto');
    const token = randomUUID();
    const user = await User.findByIdAndUpdate(
      req.user._id,
      { calendarFeedToken: token },
      { new: true }
    );
    if (!user) {
      res.status(404).json({ message: 'User not found' });
      return;
    }
    res.json({ calendarFeedToken: token });
  } catch (error: any) {
    handleControllerError(res, error, 'Generate feed token error');
  }
};

/**
 * @desc    Revoke calendar feed token
 * @route   DELETE /api/auth/revoke-feed-token
 * @access  Private
 */
export const revokeFeedToken = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }
    await User.findByIdAndUpdate(req.user._id, { $unset: { calendarFeedToken: 1 } });
    res.json({ message: 'Feed token revoked' });
  } catch (error: any) {
    handleControllerError(res, error, 'Revoke feed token error');
  }
};
