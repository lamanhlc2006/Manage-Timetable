import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';

describe('T15 Frontend Ops & Lint config (OPS-04, OPS-05)', () => {
  it('OPS-04: configures ESLint with TypeScript and react-hooks rules', () => {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, '../../package.json'), 'utf-8'));
    expect(pkg.scripts.lint).toContain('eslint');
    expect(pkg.devDependencies.eslint).toBeDefined();
    expect(pkg.devDependencies['typescript-eslint']).toBeDefined();
    expect(pkg.devDependencies['eslint-plugin-react-hooks']).toBeDefined();

    const eslintConfigPath = resolve(__dirname, '../../eslint.config.js');
    expect(existsSync(eslintConfigPath)).toBe(true);
    const eslintConfig = readFileSync(eslintConfigPath, 'utf-8');
    expect(eslintConfig).toContain('react-hooks/rules-of-hooks');
    expect(eslintConfig).toContain('react-hooks/exhaustive-deps');
  });

  it('OPS-05: upgrades @vitejs/plugin-react and avoids Vitest esbuild/oxc deprecation mismatch', () => {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, '../../package.json'), 'utf-8'));
    expect(pkg.devDependencies['@vitejs/plugin-react']).toMatch(/^\^?5\./);
    const viteCfg = readFileSync(resolve(__dirname, '../../vite.config.ts'), 'utf-8');
    expect(viteCfg).toContain('process.env.VITEST');
  });
});
