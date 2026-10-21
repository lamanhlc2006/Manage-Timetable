/**
 * Refresh-token storage and session revocation (AUTH-03, AUTH-04).
 *
 * - Only a SHA-256 hash of each refresh token is stored, so a DB leak doesn't hand out
 *   valid sessions. Rows written before this change still hold the raw token; lookups
 *   accept both until those rows expire (7 days).
 * - Rotation keeps a short grace window: when two tabs refresh with the same token at
 *   once, the second one isn't treated as token theft (which logs out every session).
 */
import crypto from 'crypto';
import { RefreshToken } from '../models/RefreshToken';

export const REFRESH_GRACE_MS = 10_000;

export const hashToken = (raw: string): string => crypto.createHash('sha256').update(raw).digest('hex');

export const storeRefreshToken = async (raw: string, userId: unknown, expiresAt: Date) =>
  RefreshToken.create({ token: hashToken(raw), user: userId, expiresAt });

export const findRefreshToken = async (raw: string) =>
  RefreshToken.findOne({ token: { $in: [hashToken(raw), raw] } });

export const revokeRefreshToken = async (raw: string) =>
  RefreshToken.updateOne({ token: { $in: [hashToken(raw), raw] } }, { isRevoked: true, revokedAt: new Date() });

/** Marks `existing` as rotated into `newRaw`. */
export const markRotated = async (existing: any, newRaw: string) => {
  existing.isRevoked = true;
  existing.revokedAt = new Date();
  existing.replacedByToken = hashToken(newRaw);
  await existing.save();
};

/**
 * A revoked token presented again shortly after it was rotated, while its replacement
 * is still active, is a concurrent refresh from another tab — not a reuse attack.
 */
export const isWithinRotationGrace = async (existing: any, now = Date.now()): Promise<boolean> => {
  if (!existing?.isRevoked || !existing.replacedByToken || !existing.revokedAt) return false;
  if (now - new Date(existing.revokedAt).getTime() > REFRESH_GRACE_MS) return false;
  const replacement = await RefreshToken.findOne({ token: existing.replacedByToken });
  return !!replacement && !replacement.isRevoked;
};

/** Logs the user out everywhere (password change / reset, reuse detection). */
export const revokeAllSessions = async (userId: unknown) =>
  RefreshToken.updateMany({ user: userId, isRevoked: false }, { isRevoked: true, revokedAt: new Date() });
