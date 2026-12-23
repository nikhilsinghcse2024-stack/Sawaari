import { notifyQuotaExceeded, reportError } from './telemetry';

export function extractErrorCode(err: unknown): string {
  const code = (err as any)?.code;
  if (typeof code === 'string' && code) return code;
  const msg = err instanceof Error ? err.message : String(err || '');
  if (msg.includes('resource-exhausted') || msg.includes('Quota exceeded')) return 'resource-exhausted';
  if (msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) return 'permission-denied';
  if (msg.includes('unavailable')) return 'unavailable';
  if (msg.includes('deadline-exceeded') || msg.includes('timeout')) return 'deadline-exceeded';
  if (msg.includes('network') || msg.includes('Failed to fetch')) return 'network-error';
  return 'unknown';
}

export function isTransientError(err: unknown): boolean {
  const code = extractErrorCode(err);
  if (code === 'permission-denied' || code === 'resource-exhausted') return false;
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'network-error' ||
    code === 'aborted'
  );
}

export async function withRetry<T>(
  operation: () => Promise<T>,
  options: { maxAttempts?: number; baseDelayMs?: number; label?: string } = {}
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 350;
  let lastErr: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastErr = err;
      const code = extractErrorCode(err);
      if (code === 'resource-exhausted') {
        notifyQuotaExceeded();
        reportError(err, { code, operation: options.label || 'firestore' });
        throw err;
      }
      if (code === 'permission-denied' || !isTransientError(err) || attempt === maxAttempts) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 120);
      const delay = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastErr;
}

export function safeArray<T>(val: unknown): T[] {
  return Array.isArray(val) ? (val as T[]) : [];
}

export function toMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const ms = new Date(value).getTime();
    return isNaN(ms) ? 0 : ms;
  }
  if (typeof value === 'object') {
    const anyVal = value as any;
    if (typeof anyVal.toMillis === 'function') return anyVal.toMillis();
    if (typeof anyVal.seconds === 'number') return anyVal.seconds * 1000;
  }
  return 0;
}

export function toIsoStringSafe(value: unknown): string {
  const ms = toMillis(value);
  return ms > 0 ? new Date(ms).toISOString() : new Date().toISOString();
}
