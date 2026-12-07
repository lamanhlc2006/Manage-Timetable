/**
 * RT-04 / AUTH-05: socket credentials come from the httpOnly cookie, never the query
 * string; sockets whose token expired or whose user got locked are detected.
 */
jest.mock('../src/models/User', () => ({
  User: { findById: jest.fn() },
}));

import { User } from '../src/models/User';
import { readHandshakeToken, isSocketSessionStale } from '../src/config/socket';

const selectResult = (value: any) => ({ select: jest.fn().mockResolvedValue(value) });

describe('readHandshakeToken', () => {
  it('reads the accessToken cookie', () => {
    const socket: any = { handshake: { headers: { cookie: 'a=1; accessToken=abc.def; b=2' }, auth: {}, query: {} } };
    expect(readHandshakeToken(socket)).toBe('abc.def');
  });

  it('ignores a token passed in the query string', () => {
    const socket: any = { handshake: { headers: {}, auth: {}, query: { token: 'leaky' } } };
    expect(readHandshakeToken(socket)).toBeUndefined();
  });

  it('still accepts auth.token for non-browser clients', () => {
    const socket: any = { handshake: { headers: {}, auth: { token: 'xyz' }, query: {} } };
    expect(readHandshakeToken(socket)).toBe('xyz');
  });
});

describe('isSocketSessionStale', () => {
  beforeEach(() => jest.clearAllMocks());

  it('is stale once the token has expired', async () => {
    const socket: any = { data: { userId: 'u1', tokenExp: Math.floor(Date.now() / 1000) - 5 } };
    expect(await isSocketSessionStale(socket)).toBe(true);
  });

  it('is stale when the user was locked', async () => {
    (User.findById as jest.Mock).mockReturnValue(selectResult({ isActive: false }));
    const socket: any = { data: { userId: 'u1', tokenExp: Math.floor(Date.now() / 1000) + 600 } };
    expect(await isSocketSessionStale(socket)).toBe(true);
  });

  it('is fresh for an active user with a valid token', async () => {
    (User.findById as jest.Mock).mockReturnValue(selectResult({ isActive: true }));
    const socket: any = { data: { userId: 'u1', tokenExp: Math.floor(Date.now() / 1000) + 600 } };
    expect(await isSocketSessionStale(socket)).toBe(false);
  });
});
