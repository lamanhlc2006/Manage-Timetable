import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { User } from '../models/User';
import { IUser } from '../types';

export interface AuthRequest extends Request {
  user?: IUser;
}

/**
 * AUTH-04: tokens signed before the last password change are void. `iat` has 1s
 * resolution, so allow 1s of slack for the token issued right after the change.
 */
export const isIssuedBeforePasswordChange = (iat: number | undefined, passwordChangedAt?: Date | null): boolean =>
  !!iat && !!passwordChangedAt && iat * 1000 < new Date(passwordChangedAt).getTime() - 1000;

export const protect = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  const candidates: string[] = [];

  if (req.cookies?.accessToken && typeof req.cookies.accessToken === 'string') {
    candidates.push(req.cookies.accessToken);
  }
  const authHeader = req.headers.authorization;
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (bearer && !candidates.includes(bearer)) {
      candidates.push(bearer);
    }
  }

  if (candidates.length === 0) {
    res.status(401).json({ message: 'Not authorized, no token provided' });
    return;
  }

  if (!process.env.JWT_SECRET) {
    res.status(500).json({ message: 'Server configuration error: JWT_SECRET is not set' });
    return;
  }

  // Try cookie first, then Bearer so an expired cookie never blocks a valid Bearer header (AUTH-10)
  let failureMessage = 'Không có quyền truy cập, xác thực thất bại (Not authorized, token failed)';

  for (const token of candidates) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET) as { id: string; iat?: number };

      const user = await User.findById(decoded.id).select('-password');
      if (!user) {
        failureMessage = 'User not found, unauthorized';
        continue;
      }
      if (user.isActive === false) {
        res.status(403).json({ message: 'Tài khoản của bạn đã bị khóa.', code: 'ACCOUNT_LOCKED' });
        return;
      }
      if (isIssuedBeforePasswordChange(decoded.iat, user.passwordChangedAt)) {
        failureMessage = 'Mật khẩu đã thay đổi, vui lòng đăng nhập lại.';
        continue;
      }

      req.user = user;
      next();
      return;
    } catch (error: any) {
      console.error('Token verification error:', error?.message || error);
      if (error.name === 'TokenExpiredError') {
        failureMessage = 'Token đã hết hạn, vui lòng đăng nhập lại (Token expired)';
      } else if (error.name === 'JsonWebTokenError') {
        failureMessage = 'Token không hợp lệ (Invalid token)';
      } else {
        failureMessage = 'Không có quyền truy cập, xác thực thất bại (Not authorized, token failed)';
      }
    }
  }

  res.status(401).json({ message: failureMessage });
};

// Middleware to restrict access to Admins only
export const isAdmin = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (req.user && req.user.role === 'admin') {
    next();
  } else {
    res.status(403).json({ message: 'Not authorized, access denied. Admins only' });
  }
};
