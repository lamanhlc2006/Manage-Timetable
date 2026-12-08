import { useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export const isStandaloneDisplay = (): boolean => {
  if (typeof window === 'undefined') return false;
  const mediaMatch =
    typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone = Boolean((window.navigator as { standalone?: boolean }).standalone);
  return mediaMatch || iosStandalone;
};

export const isIosDevice = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const classicIos = /iphone|ipad|ipod/i.test(ua);
  const ipadOs = /macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1;
  return classicIos || ipadOs;
};

type Listener = () => void;

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedViaPrompt = false;
let listenersAttached = false;
const subscribers = new Set<Listener>();

const notifySubscribers = () => {
  subscribers.forEach((cb) => cb());
};

const handleBeforeInstallPrompt = (event: Event) => {
  event.preventDefault();
  deferredPrompt = event as BeforeInstallPromptEvent;
  installedViaPrompt = false;
  notifySubscribers();
};

const handleAppInstalled = () => {
  deferredPrompt = null;
  installedViaPrompt = true;
  notifySubscribers();
};

export const initPwaInstallListener = (): void => {
  if (typeof window === 'undefined' || listenersAttached) return;
  listenersAttached = true;
  window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  window.addEventListener('appinstalled', handleAppInstalled);
};

export const triggerPwaInstall = async (): Promise<'accepted' | 'dismissed' | null> => {
  if (!deferredPrompt) return null;
  const promptEvent = deferredPrompt;
  await promptEvent.prompt();
  const choice = await promptEvent.userChoice;
  if (choice.outcome === 'accepted') {
    deferredPrompt = null;
    installedViaPrompt = true;
    notifySubscribers();
  }
  return choice.outcome;
};

export const resetPwaInstallStateForTests = (): void => {
  deferredPrompt = null;
  installedViaPrompt = false;
  if (typeof window !== 'undefined' && listenersAttached) {
    window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.removeEventListener('appinstalled', handleAppInstalled);
  }
  listenersAttached = false;
  notifySubscribers();
};

export interface PwaInstallState {
  canPromptInstall: boolean;
  isIosInstallable: boolean;
  isInstalled: boolean;
  installable: boolean;
  promptInstall: () => Promise<'accepted' | 'dismissed' | null>;
}

const readSnapshot = () => {
  const standalone = installedViaPrompt || isStandaloneDisplay();
  const canPromptInstall = Boolean(deferredPrompt) && !standalone;
  const isIosInstallable = !standalone && !canPromptInstall && isIosDevice();
  return {
    canPromptInstall,
    isIosInstallable,
    isInstalled: standalone,
    installable: canPromptInstall || isIosInstallable,
  };
};

export const usePwaInstall = (): PwaInstallState => {
  const [state, setState] = useState(readSnapshot);

  useEffect(() => {
    initPwaInstallListener();
    const sync = () => setState(readSnapshot());
    subscribers.add(sync);
    sync();
    return () => {
      subscribers.delete(sync);
    };
  }, []);

  return {
    ...state,
    promptInstall: triggerPwaInstall,
  };
};
