/** CAL-08: conflict detection without O(n²) pairs, safe colour alpha. */
import { describe, it, expect } from 'vitest';
import { findConflictIds, withAlpha, normalizeHex } from '../utils/calendarEvents';

const ev = (id: string, start: string, end: string, status?: string) => ({
  _id: id,
  startTime: `2026-11-16T${start}:00.000Z`,
  endTime: `2026-11-16T${end}:00.000Z`,
  status,
});

describe('findConflictIds', () => {
  it('flags every event that overlaps another, including through a long event', () => {
    const ids = findConflictIds([
      ev('long', '08:00', '12:00'),
      ev('a', '09:00', '09:30'),
      ev('b', '11:00', '11:30'),
      ev('free', '13:00', '14:00'),
    ]);
    expect([...ids].sort()).toEqual(['a', 'b', 'long']);
  });

  it('back-to-back events do not conflict', () => {
    expect(findConflictIds([ev('a', '08:00', '09:00'), ev('b', '09:00', '10:00')]).size).toBe(0);
  });

  it('ignores cancelled and completed events (CAL-23)', () => {
    expect(findConflictIds([ev('a', '08:00', '09:00'), ev('b', '08:30', '09:30', 'cancelled')]).size).toBe(0);
  });

  it('matches the pairwise result on random data', () => {
    const list = Array.from({ length: 60 }, (_, i) => {
      const s = Math.floor(Math.random() * 600);
      const d = 15 + Math.floor(Math.random() * 120);
      const iso = (m: number) => new Date(Date.UTC(2026, 10, 16, 0, m)).toISOString();
      return { _id: `e${i}`, startTime: iso(s), endTime: iso(s + d) };
    });
    const brute = new Set<string>();
    list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
      if (a.startTime < b.endTime && a.endTime > b.startTime) { brute.add(a._id); brute.add(b._id); }
    }));
    expect([...findConflictIds(list)].sort()).toEqual([...brute].sort());
  });
});

describe('colour helpers', () => {
  it('expands short hex and adds alpha', () => {
    expect(normalizeHex('#abc')).toBe('#aabbcc');
    expect(withAlpha('#abc', 0.5)).toBe('#aabbcc80');
  });
  it('falls back for unknown formats instead of producing invalid CSS', () => {
    expect(withAlpha('red', 0.13)).toBe('#1890ff21');
    expect(withAlpha('#11223344', 1)).toBe('#112233ff');
  });
});
