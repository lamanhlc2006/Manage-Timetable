import crypto from 'crypto';
import jwt from 'jsonwebtoken';

/**
 * OAuth `state` for the Google connect flow (INT-01).
 * state = short-lived JWT { sub: userId, nh: sha256(nonce) } signed with JWT_SECRET;
 * the raw nonce lives in an httpOnly cookie of the browser that started the flow.
 * The callback only trusts the userId when the signature, expiry, audience and
 * cookie nonce all match, so a forged or replayed `state` cannot link a Google
 * account to someone else's user.
 */

export const OAUTH_NONCE_COOKIE = 'googleOAuthNonce';
export const OAUTH_STATE_TTL_SECONDS = 10 * 60;
const AUDIENCE = 'google-oauth-state';

const getSecret = (): string => {
  if (!process.env.JWT_SECRET) throw new Error('FATAL: JWT_SECRET environment variable is not configured');
  return process.env.JWT_SECRET;
};

const hashNonce = (nonce: string): string => crypto.createHash('sha256').update(nonce).digest('hex');

export const createOAuthState = (userId: string): { state: string; nonce: string } => {
  const nonce = crypto.randomBytes(32).toString('hex');
  const state = jwt.sign({ nh: hashNonce(nonce) }, getSecret(), {
    subject: userId,
    audience: AUDIENCE,
    expiresIn: OAUTH_STATE_TTL_SECONDS,
  });
  return { state, nonce };
};

/** Returns the userId bound to the state, or throws if the state is invalid for this browser. */
export const verifyOAuthState = (state: string, nonce: string | undefined): string => {
  if (!nonce) throw new Error('Missing OAuth nonce cookie');

  const payload = jwt.verify(state, getSecret(), { audience: AUDIENCE }) as jwt.JwtPayload;
  if (!payload.sub || typeof payload.nh !== 'string') throw new Error('Malformed OAuth state');

  const expected = Buffer.from(payload.nh, 'hex');
  const actual = Buffer.from(hashNonce(nonce), 'hex');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    throw new Error('OAuth nonce mismatch');
  }

  return payload.sub;
};
