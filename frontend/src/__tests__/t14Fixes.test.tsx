import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import i18n from '../i18n';
import api from '../services/api';
import { fetchSchedules, createSchedule, searchSchedules, getUpcomingSchedules } from '../services/scheduleService';
import { Dashboard } from '../pages/Dashboard';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('../services/socketService', () => ({
  subscribeToScheduleEvents: vi.fn(() => vi.fn()),
}));

vi.mock('../services/groupService', () => ({
  getMyGroups: vi.fn().mockResolvedValue([]),
  getGroupSchedules: vi.fn().mockResolvedValue([]),
  getMyGroupRole: vi.fn(),
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'u1', username: 'u1', role: 'user' }, loading: false, refreshProfile: vi.fn() }),
}));

vi.mock('../components/ScheduleCalendar', () => ({
  ScheduleCalendar: (props: any) => (
    <div data-testid="schedule-calendar-mock" data-create-request={props.openCreateRequest || 0} />
  ),
}));

const readPngDimensions = (filePath: string): { width: number; height: number } => {
  const buf = readFileSync(filePath);
  expect(buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
};

describe('T14 PWA & offline fixes (PWA-09, PWA-10)', () => {
  const originalOnline = navigator.onLine;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: originalOnline });
    vi.restoreAllMocks();
  });

  describe('PWA-09: dead offlineMode mock code removed from scheduleService', () => {
    it('contains no offlineMode or mock demo schedule code in scheduleService.ts', () => {
      const src = readFileSync(resolve(__dirname, '../services/scheduleService.ts'), 'utf-8');
      expect(src).not.toContain('offlineMode');
      expect(src).not.toContain('getOfflineSchedules');
      expect(src).not.toContain('offline-event-1');
    });

    it('calls real API even if stale offlineMode=true exists in localStorage', async () => {
      localStorage.setItem('offlineMode', 'true');
      (api.get as any).mockResolvedValue({ data: [] });
      (api.post as any).mockResolvedValue({ data: { _id: 'real-1', title: 'Real' } });

      await fetchSchedules({ startTime: '2026-12-01T00:00:00Z' });
      await searchSchedules({ keyword: 'math' });
      await getUpcomingSchedules();
      const created = await createSchedule({
        title: 'Real',
        startTime: '2026-12-08T09:00:00Z',
        endTime: '2026-12-08T10:00:00Z',
      });

      expect(api.get).toHaveBeenCalledTimes(3);
      expect(api.post).toHaveBeenCalledWith('/schedules', expect.objectContaining({ title: 'Real' }));
      expect(created._id).toBe('real-1');
    });
  });

  describe('PWA-10: PNG icons, unlocked orientation, and /dashboard?new=1 shortcut', () => {
    it('provides valid 192/512/maskable/apple-touch-icon PNGs and updated manifest/index', () => {
      const publicDir = resolve(__dirname, '../../public');
      const manifest = JSON.parse(readFileSync(resolve(publicDir, 'manifest.json'), 'utf-8'));
      const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf-8');

      expect(manifest.orientation).toBeUndefined();
      expect(manifest.icons).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }),
          expect.objectContaining({ src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }),
          expect.objectContaining({ src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }),
        ])
      );
      expect(manifest.shortcuts[0].url).toBe('/dashboard?new=1');
      expect(manifest.shortcuts.every((s: any) => !s.url.includes('/create'))).toBe(true);

      expect(existsSync(resolve(publicDir, 'icon-192.png'))).toBe(true);
      expect(existsSync(resolve(publicDir, 'icon-512.png'))).toBe(true);
      expect(existsSync(resolve(publicDir, 'icon-maskable-512.png'))).toBe(true);
      expect(existsSync(resolve(publicDir, 'apple-touch-icon.png'))).toBe(true);

      expect(readPngDimensions(resolve(publicDir, 'icon-192.png'))).toEqual({ width: 192, height: 192 });
      expect(readPngDimensions(resolve(publicDir, 'icon-512.png'))).toEqual({ width: 512, height: 512 });
      expect(readPngDimensions(resolve(publicDir, 'icon-maskable-512.png'))).toEqual({ width: 512, height: 512 });
      expect(readPngDimensions(resolve(publicDir, 'apple-touch-icon.png'))).toEqual({ width: 180, height: 180 });

      expect(html).toContain('href="/apple-touch-icon.png"');
    });

    it('Dashboard opens create flow when launched with /dashboard?new=1', async () => {
      render(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={['/dashboard?new=1']}>
            <Routes>
              <Route path="/dashboard" element={<Dashboard />} />
            </Routes>
          </MemoryRouter>
        </I18nextProvider>
      );

      await waitFor(() => {
        const cal = screen.getByTestId('schedule-calendar-mock');
        expect(Number(cal.getAttribute('data-create-request'))).toBeGreaterThan(0);
      });
    });
  });
});
