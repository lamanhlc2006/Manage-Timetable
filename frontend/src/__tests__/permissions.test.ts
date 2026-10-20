import { describe, it, expect, beforeEach } from 'vitest';
import { canModifyEvent } from '../utils/permissions';

describe('canModifyEvent (CAL-03)', () => {
  beforeEach(() => {
    localStorage.setItem('user', JSON.stringify({ _id: 'me' }));
  });

  it('lets the creator modify their own event', () => {
    expect(canModifyEvent('me', false)).toBe(true);
    expect(canModifyEvent({ _id: 'me', username: 'x' }, false)).toBe(true);
  });

  it('blocks a regular user on someone else\'s event', () => {
    expect(canModifyEvent('other', false)).toBe(false);
    expect(canModifyEvent(undefined, false)).toBe(false);
  });

  it('lets an admin modify any event', () => {
    expect(canModifyEvent('other', true)).toBe(true);
  });

  it('denies when nobody is logged in', () => {
    localStorage.removeItem('user');
    expect(canModifyEvent('me', false)).toBe(false);
  });
});
