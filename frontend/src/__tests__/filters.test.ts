import { describe, it, expect } from 'vitest';
import { mergeFilters } from '../utils/filters';

describe('mergeFilters (FLT-01)', () => {
  const active = { keyword: 'toán', tags: ['lab'], startTime: '2026-10-01', endTime: '2026-11-01' };

  it('changing the visible range keeps keyword and tag filters', () => {
    const next = mergeFilters(active, { startTime: '2026-11-01', endTime: '2026-12-01' });
    expect(next).toEqual({ keyword: 'toán', tags: ['lab'], startTime: '2026-11-01', endTime: '2026-12-01' });
  });

  it('undefined or empty clears a single filter', () => {
    expect(mergeFilters(active, { tags: [] })).not.toHaveProperty('tags');
    expect(mergeFilters(active, { keyword: undefined })).not.toHaveProperty('keyword');
  });

  it('returns the same object when nothing changed', () => {
    expect(mergeFilters(active, { tags: ['lab'] })).toBe(active);
  });
});
