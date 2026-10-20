import { describe, it, expect } from 'vitest';
import { normalizeTag, normalizeTags, displayTag } from '../utils/tags';

describe('tag convention (TAG-01)', () => {
  it('stores tags without "#" and without special characters', () => {
    expect(normalizeTag('#Toán')).toBe('Toán');
    expect(normalizeTag('  ##học-kỳ_1! ')).toBe('học-kỳ_1');
    expect(normalizeTag('#')).toBeNull();
  });

  it('dedupes "#a" and "a" into one tag', () => {
    expect(normalizeTags(['#a', 'a', ' b', '!!'])).toEqual(['a', 'b']);
  });

  it('displays with exactly one "#", also for legacy values', () => {
    expect(displayTag('Toán')).toBe('#Toán');
    expect(displayTag('#Toán')).toBe('#Toán');
  });
});
