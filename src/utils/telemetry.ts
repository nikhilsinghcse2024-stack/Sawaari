import { getApp, getApps } from 'firebase/app';
import firebaseConfig from '../../firebase-applet-config.json';

export type TelemetryTag = {
  screen?: string;
  operation?: string;
  code?: string;
};

let currentScreen = 'boot';
let currentHashedUid = 'anon';
let lastErrorCode = '';
let quotaListener: ((active: boolean) => void) | null = null;
let analyticsPromise: Promise<any> | null = null;

// Dev-only Firestore read/write budget counter (resets on reload)
const devCounters: {
  reads: number;
  writes: number;
  byScreen: Record<string, { reads: number; writes: number }>;
} = {
  reads: 0,
  writes: 0,
  byScreen: {},
};

export function hashUserId(uid?: string | null): string {
  if (!uid) return 'anon';
  let hash = 2166136261;
  for (let i = 0; i < uid.length; i++) {
    hash ^= uid.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `u_${(hash >>> 0).toString(16)}`;
}

export function setTelemetryContext(opts: { screen?: string; uid?: string | null }) {
  if (opts.screen) currentScreen = opts.screen;
  if (opts.uid !== undefined) currentHashedUid = hashUserId(opts.uid);
}

export function getLastErrorCode(): string {
  return lastErrorCode;
}

export function subscribeQuotaExceeded(listener: (active: boolean) => void) {
  quotaListener = listener;
  return () => {
    if (quotaListener === listener) quotaListener = null;
  };
}

export function notifyQuotaExceeded() {
  lastErrorCode = 'resource-exhausted';
  quotaListener?.(true);
}

export function trackFirestoreRead(count = 1, label?: string) {
  if (!import.meta.env.DEV) return;
  const screen = label || currentScreen;
  devCounters.reads += count;
  devCounters.byScreen[screen] = devCounters.byScreen[screen] || { reads: 0, writes: 0 };
  devCounters.byScreen[screen].reads += count;
}

export function trackFirestoreWrite(count = 1, label?: string) {
  if (!import.meta.env.DEV) return;
  const screen = label || currentScreen;
  devCounters.writes += count;
  devCounters.byScreen[screen] = devCounters.byScreen[screen] || { reads: 0, writes: 0 };
  devCounters.byScreen[screen].writes += count;
}

export function getDevQuotaSummary() {
  return {
    totalReads: devCounters.reads,
    totalWrites: devCounters.writes,
    byScreen: { ...devCounters.byScreen },
  };
}

// Lightweight free Firebase Analytics init (no-op if measurementId is absent)
export function logAnalyticsEvent(name: string, params?: Record<string, string | number | boolean>) {
  try {
    const measurementId = (firebaseConfig as any)?.measurementId;
    if (!measurementId || typeof window === 'undefined') return;
    if (!analyticsPromise) {
      analyticsPromise = import('firebase/analytics')
        .then(async ({ getAnalytics, isSupported, logEvent }) => {
          const ok = await isSupported();
          if (!ok || getApps().length === 0) return null;
          return { analytics: getAnalytics(getApp()), logEvent };
        })
        .catch(() => null);
    }
    analyticsPromise.then((ctx) => {
      if (!ctx) return;
      // Never send PII in analytics events
      ctx.logEvent(ctx.analytics, name, params);
    });
  } catch {
    // ignore analytics errors
  }
}

// Free Sentry envelope reporting (only active when VITE_SENTRY_DSN is configured)
function sendToSentryFree(message: string, code: string, screen: string, operation: string) {
  try {
    const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
    if (!dsn) return;
    const match = dsn.match(/^https:\/\/([^@]+)@([^/]+)\/(\d+)$/);
    if (!match) return;
    const [, publicKey, host, projectId] = match;
    const endpoint = `https://${host}/api/${projectId}/envelope/?sentry_key=${publicKey}&sentry_version=7`;
    const eventId = (crypto.randomUUID?.() || Math.random().toString(36).slice(2)).replace(/-/g, '').padEnd(32, '0').slice(0, 32);
    const sanitizedMsg = message
      .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[email]')
      .replace(/\b\d{10,12}\b/g, '[phone]')
      .slice(0, 300);

    const header = JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString() });
    const itemHeader = JSON.stringify({ type: 'event' });
    const payload = JSON.stringify({
      event_id: eventId,
      timestamp: Date.now() / 1000,
      platform: 'javascript',
      level: 'error',
      message: sanitizedMsg,
      tags: { screen, operation, error_code: code },
      user: { id: currentHashedUid },
    });

    fetch(endpoint, {
      method: 'POST',
      body: `${header}\n${itemHeader}\n${payload}`,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Never throw from telemetry
  }
}

export function reportError(error: unknown, tags: TelemetryTag = {}) {
  const rawMsg = error instanceof Error ? error.message : String(error || 'unknown_error');
  const code =
    tags.code ||
    (rawMsg.includes('resource-exhausted') || rawMsg.includes('Quota exceeded')
      ? 'resource-exhausted'
      : rawMsg.includes('permission-denied') || rawMsg.includes('Missing or insufficient permissions')
      ? 'permission-denied'
      : rawMsg.includes('unavailable')
      ? 'unavailable'
      : rawMsg.includes('network')
      ? 'network-error'
      : 'app-error');

  lastErrorCode = code;
  const screen = tags.screen || currentScreen;
  const operation = tags.operation || 'unknown';

  if (code === 'resource-exhausted') {
    notifyQuotaExceeded();
  }

  if (import.meta.env.DEV) {
    console.warn(`[Sawaari Telemetry] ${code} (${screen}/${operation}) user=${currentHashedUid}`);
  }

  sendToSentryFree(rawMsg, code, screen, operation);
}

let globalsInstalled = false;
export function installGlobalErrorHandlers() {
  if (globalsInstalled || typeof window === 'undefined') return;
  globalsInstalled = true;

  window.addEventListener('error', (event) => {
    reportError(event.error || event.message, { operation: 'window.onerror' });
  });

  window.addEventListener('unhandledrejection', (event) => {
    reportError(event.reason, { operation: 'unhandledrejection' });
  });
}
