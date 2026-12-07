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

const referencedStringKeys = () => {
  const keys = new Set<string>();
  const pattern = /['"]([a-zA-Z0-9_]+\.[a-zA-Z0-9_.]+)['"]/g;
  for (const file of sourceFiles(SRC)) {
    for (const m of readFileSync(file, 'utf-8').matchAll(pattern)) keys.add(m[1]);
  }
  return keys;
};

const flattenKeys = (obj: Record<string, any>, prefix = ''): string[] =>
  Object.entries(obj).flatMap(([k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === 'object' && !Array.isArray(v) ? flattenKeys(v, key) : [key];
  });

const DYNAMIC_KEYS = [
  'calendar.repeatUnitDay',
  'calendar.repeatUnitWeek',
  'calendar.repeatUnitMonth',
  'calendar.repeatUnitInterval',
  ...Array.from({ length: 7 }, (_, d) => `analytics.dow${d}`),
];

describe('i18n keys (I18N-01, I18N-02)', () => {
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

  it('dynamic keys exist in both locales', () => {
    expect(DYNAMIC_KEYS.filter((k) => !hasKey(vi, k) || !hasKey(en, k))).toEqual([]);
  });

  it('vi.json and en.json have identical key sets', () => {
    expect(flattenKeys(vi).sort()).toEqual(flattenKeys(en).sort());
  });

  it('has no unused locale keys (I18N-06)', () => {
    const known = new Set([...referencedStringKeys(), ...DYNAMIC_KEYS]);
    expect(flattenKeys(vi).filter((k) => !known.has(k))).toEqual([]);
  });

  it('only keeps intentional universal terms identical between vi and en (I18N-06)', () => {
    const getVal = (dict: Record<string, any>, key: string) =>
      key.split('.').reduce((node, part) => node?.[part], dict);
    const same = flattenKeys(vi)
      .filter((k) => getVal(vi, k) === getVal(en, k))
      .sort();
    expect(same).toEqual(['calendar.timeline', 'calendar.timelineView', 'userMgmt.columnEmail']);
  });

  it('does not use the t(key) || fallback anti-pattern (I18N-02)', () => {
    const violations: string[] = [];
    const antiPattern = /\bt\([^)]*\)\s*\|\|/;
    for (const file of sourceFiles(SRC)) {
      const content = readFileSync(file, 'utf-8');
      if (antiPattern.test(content)) violations.push(file);
    }
    expect(violations).toEqual([]);
  });
});
