import { useState, useEffect, useCallback } from 'react';
import { logAnalyticsEvent } from '../utils/telemetry';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_STORAGE_KEY = 'sawaari_pwa_dismissed_until';
const DISMISS_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function readDismissed(): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    const until = Number(raw);
    return Number.isFinite(until) && until > Date.now();
  } catch {
    return false;
  }
}

function writeDismissed() {
  try {
    localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now() + DISMISS_DURATION_MS));
  } catch {
    // ignore storage errors
  }
}

export function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    );
  } catch {
    return false;
  }
}

export function detectInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Instagram|FBAN|FBAV|FB_IAB|WhatsApp|Line\/|Twitter|Snapchat|LinkedInApp|MicroMessenger/i.test(
    ua
  );
}

export function detectIOSSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isWebKit = /WebKit/i.test(ua);
  const isOtherIOSBrowser = /CriOS|FxiOS|OPiOS|EdgiOS|DuckDuckGo/i.test(ua);
  return isIOS && isWebKit && !isOtherIOSBrowser && !detectInAppBrowser();
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isRunningStandalone());
  const [isDismissed, setIsDismissed] = useState<boolean>(() => readDismissed());
  const [isInAppBrowser, setIsInAppBrowser] = useState<boolean>(() => detectInAppBrowser());
  const [isIOSSafari, setIsIOSSafari] = useState<boolean>(() => detectIOSSafari());
  const [justInstalled, setJustInstalled] = useState<boolean>(false);

  useEffect(() => {
    setIsInstalled(isRunningStandalone());
    setIsInAppBrowser(detectInAppBrowser());
    setIsIOSSafari(detectIOSSafari());

    const mq = window.matchMedia?.('(display-mode: standalone)');
    const handleDisplayChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
    };
    mq?.addEventListener?.('change', handleDisplayChange);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      if (!isRunningStandalone()) {
        setDeferredPrompt(e as BeforeInstallPromptEvent);
      }
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setJustInstalled(true);
      logAnalyticsEvent('pwa_installed', { platform: 'browser' });
      window.setTimeout(() => setJustInstalled(false), 4000);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      mq?.removeEventListener?.('change', handleDisplayChange);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable';
    logAnalyticsEvent('pwa_install_clicked', { source: 'app_ui' });
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      logAnalyticsEvent('pwa_install_outcome', { outcome });
      setDeferredPrompt(null);
      if (outcome === 'accepted') {
        setIsInstalled(true);
      }
      return outcome;
    } catch {
      return 'dismissed';
    }
  }, [deferredPrompt]);

  const dismissBanner = useCallback(() => {
    writeDismissed();
    setIsDismissed(true);
    logAnalyticsEvent('pwa_banner_dismissed', { mode: isInAppBrowser ? 'in_app' : isIOSSafari ? 'ios' : 'prompt' });
  }, [isInAppBrowser, isIOSSafari]);

  const canPrompt = Boolean(deferredPrompt) && !isInstalled && !isInAppBrowser;
  const shouldShowBanner =
    !isInstalled && !isDismissed && (canPrompt || isIOSSafari || isInAppBrowser);
  const canShowInstallButton =
    !isInstalled && (canPrompt || isIOSSafari || isInAppBrowser);

  return {
    canPrompt,
    canShowInstallButton,
    shouldShowBanner,
    isInstalled,
    isIOSSafari,
    isInAppBrowser,
    justInstalled,
    promptInstall,
    dismissBanner,
  };
}
