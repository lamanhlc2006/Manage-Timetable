/**
 * I18N-01: every key used as t('ns.key') must exist in both locales; otherwise the
 * English UI silently falls back to Vietnamese text (or shows the raw key).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';
import vi from '../i18n/locales/vi.json';
import en from '../i18n/locales/en.json';

const SRC = resolve(__dirname, '..');

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });

const hasKey = (dict: any, key: string) =>
  key.split('.').reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), dict) !== undefined;

const usedKeys = () => {
  const keys = new Set<string>();
  const pattern = /\bt\(\s*['"]([a-zA-Z0-9_]+\.[a-zA-Z0-9_.]+)['"]/g;
  for (const file of sourceFiles(SRC)) {
    for (const m of readFileSync(file, 'utf-8').matchAll(pattern)) keys.add(m[1]);
  }
  return [...keys].sort();
};

describe('i18n keys (I18N-01)', () => {
  const keys = usedKeys();

  it('finds the keys used in the code', () => {
    expect(keys.length).toBeGreaterThan(100);
  });

  it('every used key exists in vi.json', () => {
    expect(keys.filter((k) => !hasKey(vi, k))).toEqual([]);
  });

  it('every used key exists in en.json', () => {
    expect(keys.filter((k) => !hasKey(en, k))).toEqual([]);
  });
});
