import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { I18nextProvider } from 'react-i18next';
import i18n, { changeLanguage } from '../i18n';
import { ThemeProvider } from '../context/ThemeContext';
import { AppearanceTab } from '../pages/settings/AppearanceTab';
import { MobilePwaInstallBanner, MobilePwaMenuAction } from '../components/PwaInstallControl';
import { isIosDevice, resetPwaInstallStateForTests } from '../utils/pwaInstall';

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <I18nextProvider i18n={i18n}>
    <ThemeProvider>{children}</ThemeProvider>
  </I18nextProvider>
);

describe('T18 Mobile PWA & Install Flow', () => {
  const originalUa = navigator.userAgent;
  const originalMaxTouchPoints = navigator.maxTouchPoints;
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    resetPwaInstallStateForTests();
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36',
    });
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 0 });
    delete (navigator as any).standalone;
    act(() => {
      changeLanguage('vi');
    });
  });

  afterEach(() => {
    resetPwaInstallStateForTests();
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: originalUa });
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: originalMaxTouchPoints });
    window.matchMedia = originalMatchMedia;
    delete (navigator as any).standalone;
    vi.restoreAllMocks();
  });

  it('includes apple-mobile-web-app-* meta tags and viewport-fit=cover in index.html', () => {
    const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf-8');
    expect(html).toContain('name="apple-mobile-web-app-capable" content="yes"');
    expect(html).toContain('name="apple-mobile-web-app-status-bar-style" content="default"');
    expect(html).toContain('name="apple-mobile-web-app-title" content="Timetable"');
    expect(html).toContain('href="/apple-touch-icon.png"');
    expect(html).toContain('viewport-fit=cover');
  });

  it('captures Android beforeinstallprompt, prompts on click, and hides banner once accepted or dismissed', async () => {
    const first = render(
      <>
        <MobilePwaInstallBanner isMobile={true} />
        <MobilePwaMenuAction />
        <AppearanceTab />
      </>,
      { wrapper }
    );

    expect(screen.queryByTestId('pwa-install-banner')).not.toBeInTheDocument();

    const promptMock = vi.fn().mockResolvedValue(undefined);
    const installEvent: any = new Event('beforeinstallprompt', { cancelable: true });
    installEvent.prompt = promptMock;
    installEvent.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });

    act(() => {
      window.dispatchEvent(installEvent);
    });

    expect(installEvent.defaultPrevented).toBe(true);
    expect(await screen.findByTestId('pwa-install-banner')).toBeInTheDocument();

    const installButtons = screen.getAllByRole('button', { name: /Cài ứng dụng/i });
    expect(installButtons.length).toBeGreaterThanOrEqual(2);

    await act(async () => {
      fireEvent.click(installButtons[0]);
    });

    expect(promptMock).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.queryByTestId('pwa-install-banner')).not.toBeInTheDocument();
      expect(screen.getByText('Đang chạy ở chế độ ứng dụng đã cài đặt')).toBeInTheDocument();
    });
    first.unmount();

    // Test dismissing banner persists in localStorage
    resetPwaInstallStateForTests();
    const installEvent2: any = new Event('beforeinstallprompt', { cancelable: true });
    installEvent2.prompt = vi.fn().mockResolvedValue(undefined);
    installEvent2.userChoice = Promise.resolve({ outcome: 'dismissed', platform: 'web' });

    const second = render(<MobilePwaInstallBanner isMobile={true} />, { wrapper });
    act(() => {
      window.dispatchEvent(installEvent2);
    });
    expect(await screen.findByTestId('pwa-install-banner')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    expect(localStorage.getItem('pwaInstallBannerDismissed')).toBe('true');
    expect(screen.queryByTestId('pwa-install-banner')).not.toBeInTheDocument();
    second.unmount();
  });

  it('shows iOS Share -> Add to Home Screen guide modal in Vietnamese and English on iPhone/iPadOS', async () => {
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
    });
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 });
    expect(isIosDevice()).toBe(true);

    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    });
    expect(isIosDevice()).toBe(true);

    render(
      <>
        <MobilePwaInstallBanner isMobile={true} />
        <AppearanceTab />
      </>,
      { wrapper }
    );

    expect(screen.getByTestId('pwa-install-banner')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Hướng dẫn cài trên iOS/i }));

    expect(await screen.findByText('Cài ứng dụng lên iPhone / iPad')).toBeInTheDocument();
    expect(screen.getAllByText(/Thêm vào MH chính/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Nhấn nút Chia sẻ \(Share\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Đã hiểu' }));

    act(() => {
      changeLanguage('en');
    });
    fireEvent.click(screen.getByRole('button', { name: /How to install on iOS/i }));
    expect(await screen.findByText('Install app on iPhone / iPad')).toBeInTheDocument();
    expect(screen.getAllByText(/Add to Home Screen/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Tap the Share button/)).toBeInTheDocument();
  });

  it('hides install prompts when already running in standalone mode', () => {
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1',
    });
    (navigator as any).standalone = true;

    render(
      <>
        <MobilePwaInstallBanner isMobile={true} />
        <AppearanceTab />
      </>,
      { wrapper }
    );

    expect(screen.queryByTestId('pwa-install-banner')).not.toBeInTheDocument();
    expect(screen.getByText('Đang chạy ở chế độ ứng dụng đã cài đặt')).toBeInTheDocument();
  });
});
