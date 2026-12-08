import { Response } from 'express';
import { AuthRequest } from '../middlewares/authMiddleware';
import { User } from '../models/User';
import {
  getGoogleAuthUrl as generateGoogleAuthUrl,
  handleGoogleOAuthCallback,
  syncGoogleCalendar2Way,
} from '../services/googleCalendarService';
import { handleControllerError } from '../utils/errorHandler';
import {
  createOAuthState,
  verifyOAuthState,
  OAUTH_NONCE_COOKIE,
  OAUTH_STATE_TTL_SECONDS,
} from '../utils/oauthState';
import { getCookieSecurityOptions } from '../utils/cookies';

// Nonce cookie is scoped to the Google routes. SameSite must stay 'lax' (or 'none',
// never 'strict') so the browser still sends it on the top-level redirect back from Google.
const nonceCookieOptions = (req?: AuthRequest) => {
  const { httpOnly, secure, sameSite } = getCookieSecurityOptions(req);
  return {
    httpOnly,
    secure,
    sameSite: sameSite === 'strict' ? ('lax' as const) : sameSite,
    path: '/api/auth/google',
  };
};

const getFrontendBaseUrl = (): string => {
  if (process.env.FRONTEND_URL) {
    return process.env.FRONTEND_URL.trim().replace(/\/+$/, '');
  }
  if (process.env.ALLOWED_ORIGINS) {
    const firstOrigin = process.env.ALLOWED_ORIGINS.split(',')[0]?.trim().replace(/\/+$/, '');
    if (firstOrigin) return firstOrigin;
  }
  // Same-origin production deploy serves frontend from backend directly
  if (process.env.NODE_ENV === 'production') {
    return '';
  }
  return 'http://localhost:5173';
};

/**
 * @desc    Get Google OAuth2 Authorization URL
 * @route   GET /api/auth/google/url
 * @access  Private
 */
export const getGoogleAuthUrl = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const { state, nonce } = createOAuthState(req.user._id.toString());
    const url = generateGoogleAuthUrl(state);
    res.cookie(OAUTH_NONCE_COOKIE, nonce, { ...nonceCookieOptions(req), maxAge: OAUTH_STATE_TTL_SECONDS * 1000 });
    res.json({ url });
  } catch (error: any) {
    handleControllerError(res, error, 'Get Google Auth URL error');
  }
};

/**
 * @desc    Handle Google OAuth2 Callback
 * @route   GET /api/auth/google/callback
 * @access  Public (user is identified by the signed `state` + nonce cookie)
 */
export const googleCallback = async (req: AuthRequest, res: Response): Promise<void> => {
  const { code, state } = req.query;
  const nonce = req.cookies?.[OAUTH_NONCE_COOKIE];
  // One-shot: the nonce is consumed whatever the outcome
  res.clearCookie(OAUTH_NONCE_COOKIE, nonceCookieOptions(req));

  if (typeof code !== 'string' || typeof state !== 'string' || !code || !state) {
    res.status(400).send('Invalid OAuth callback parameters');
    return;
  }

  let userId: string;
  try {
    userId = verifyOAuthState(state, nonce);
  } catch (error: any) {
    console.warn('Rejected Google OAuth callback: invalid state', error?.message);
    res.redirect(`${getFrontendBaseUrl()}/settings?google_sync=error`);
    return;
  }

  try {
    await handleGoogleOAuthCallback(code, userId);
    res.redirect(`${getFrontendBaseUrl()}/settings?google_sync=success`);
  } catch (error: any) {
    console.error('Google OAuth callback error:', error);
    res.redirect(`${getFrontendBaseUrl()}/settings?google_sync=error`);
  }
};

/**
 * @desc    Get Google Sync Status for current user
 * @route   GET /api/auth/google/status
 * @access  Private
 */
export const getGoogleSyncStatus = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const user = await User.findById(req.user._id);
    if (!user) {
      res.status(404).json({ message: 'User not found' });
      return;
    }

    res.json({
      connected: !!(user.googleTokens && user.googleTokens.access_token),
      syncEnabled: user.googleCalendarSyncEnabled || false,
      lastSyncAt: user.lastGoogleSyncAt || null,
    });
  } catch (error: any) {
    handleControllerError(res, error, 'Get Google sync status error');
  }
};

/**
 * @desc    Toggle Google Calendar Auto-sync
 * @route   POST /api/auth/google/toggle-sync
 * @access  Private
 */
export const toggleGoogleSync = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const { enabled } = req.body;
    const user = await User.findById(req.user._id);
    if (!user) {
      res.status(404).json({ message: 'User not found' });
      return;
    }

    user.googleCalendarSyncEnabled = enabled === true;
    await user.save();

    res.json({
      message: `Đã ${user.googleCalendarSyncEnabled ? 'bật' : 'tắt'} tự động đồng bộ Google Calendar`,
      syncEnabled: user.googleCalendarSyncEnabled,
    });
  } catch (error: any) {
    handleControllerError(res, error, 'Toggle Google sync error');
  }
};

/**
 * @desc    Disconnect Google Calendar
 * @route   POST /api/auth/google/disconnect
 * @access  Private
 */
export const disconnectGoogle = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const user = await User.findById(req.user._id);
    if (!user) {
      res.status(404).json({ message: 'User not found' });
      return;
    }

    user.googleTokens = undefined;
    user.googleCalendarSyncEnabled = false;
    // A new connection may be another Google account: start from a full sync
    user.googleSyncToken = undefined;
    user.googlePendingDeletes = [];
    await user.save();

    res.json({ message: 'Đã ngắt kết nối với Google Calendar' });
  } catch (error: any) {
    handleControllerError(res, error, 'Disconnect Google error');
  }
};

/**
 * @desc    Trigger Manual 2-Way Google Calendar Sync Now
 * @route   POST /api/auth/google/sync-now
 * @access  Private
 */
export const syncGoogleNow = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: 'User unauthorized' });
      return;
    }

    const result = await syncGoogleCalendar2Way(req.user._id.toString());
    res.json(result);
  } catch (error: any) {
    handleControllerError(res, error, 'Google sync now error');
  }
};
