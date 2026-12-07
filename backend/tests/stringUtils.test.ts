import { escapeRegex, normalizeTag, normalizeTags } from '../src/utils/stringUtils';
import { Schedule } from '../src/models/Schedule';

describe('stringUtils - escapeRegex', () => {
  it('should return plain alphanumeric text without spaces unchanged', () => {
    expect(escapeRegex('helloworld')).toBe('helloworld');
  });

  it('should escape regex special characters properly', () => {
    const specialChars = '.*+?^${}()|[]\\';
    const escaped = escapeRegex(specialChars);
    expect(escaped).toBe('\\.\\*\\+\\?\\^\\$\\{\\}\\(\\)\\|\\[\\]\\\\');
  });

  it('should prevent Regex Injection attacks in search strings', () => {
    const maliciousInput = 'admin.*';
    const escaped = escapeRegex(maliciousInput);
    const regex = new RegExp(escaped, 'i');

    expect(regex.test('admin.*')).toBe(true);
    expect(regex.test('admin123')).toBe(false);
  });
});

describe('normalizeTag / normalizeTags (TAG-01)', () => {
  it('strips the leading "#" and whitespace', () => {
    expect(normalizeTag('#Toán')).toBe('Toán');
    expect(normalizeTag('  ##lab ')).toBe('lab');
    expect(normalizeTag('#')).toBe('');
  });

  it('dedupes tags that differ only by "#"', () => {
    expect(normalizeTags(['#a', 'a', '', ' #b '])).toEqual(['a', 'b']);
    expect(normalizeTags(undefined)).toEqual([]);
  });

  it('Schedule model stores tags without "#" whatever the client sends', () => {
    const doc = new Schedule({ tags: ['#Toán', 'Toán', '#Lý'] });
    expect([...(doc.tags || [])]).toEqual(['Toán', 'Lý']);
  });
});

import { escapeHtml } from '../src/utils/stringUtils';
describe('stringUtils - escapeHtml (NOT-05)', () => {
  it('escapes HTML special characters', () => {
    expect(escapeHtml('<img src=x onerror="a">&\'')).toBe('&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;');
  });
});
