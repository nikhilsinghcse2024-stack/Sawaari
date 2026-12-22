/**
 * Platform, WebView, and Median.co (GoNative) native bridge detection helpers.
 * Helps Sawaari choose a reliable sign-in path inside converted Android/iOS APKs
 * where embedded WebViews block Google OAuth popups (403: disallowed_useragent).
 */

type MedianLike = {
  auth?: {
    google?: (opts?: any) => Promise<any> | void;
  };
  socialLogin?: {
    google?: ((opts?: any) => Promise<any> | void) | { login?: (opts?: any) => Promise<any> | void };
  };
  webview?: {
    open?: (url: string) => void;
  };
  openExternal?: (url: string) => void;
};

declare global {
  interface Window {
    median?: MedianLike;
    gonative?: MedianLike;
  }
}

function getMedianBridge(): MedianLike | null {
  if (typeof window === 'undefined') return null;
  if (window.median) return window.median;
  if (window.gonative) return window.gonative;
  return null;
}

export function isMedianApp(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (getMedianBridge()) return true;
  const ua = navigator.userAgent || '';
  return /median|gonative/i.test(ua);
}

export function isInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/**
 * Detects Android WebView, iOS WKWebView, and Median.co / GoNative wrappers.
 * Google blocks standard OAuth popups/redirects inside these environments.
 */
export function isEmbeddedWebView(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (isMedianApp()) return true;

  const ua = navigator.userAgent || '';

  // Android WebView markers (e.g. "; wv)" or "Version/X.X Chrome/...")
  const isAndroid = /Android/i.test(ua);
  const isAndroidWebView =
    isAndroid && (/;\s*wv\)/i.test(ua) || /Version\/\d+(\.\d+)?\s+Chrome\//i.test(ua));

  // iOS WKWebView / UIWebView (AppleWebKit mobile UA without Safari token)
  const isIOS = /iPhone|iPod|iPad/i.test(ua);
  const isIOSWebView =
    isIOS && /AppleWebKit/i.test(ua) && !/Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);

  // Common in-app browser wrappers
  const isSocialInApp = /FBAN|FBAV|Instagram|Line\/|Twitter|Snapchat/i.test(ua);

  return isAndroidWebView || isIOSWebView || isSocialInApp;
}

function getMedianGoogleMethod(): { fn: (opts?: any) => any; ctx: any } | null {
  const bridge = getMedianBridge();
  if (!bridge) return null;

  if (typeof bridge.auth?.google === 'function') {
    return { fn: bridge.auth.google, ctx: bridge.auth };
  }
  if (typeof bridge.socialLogin?.google === 'function') {
    return { fn: bridge.socialLogin.google, ctx: bridge.socialLogin };
  }
  if (
    bridge.socialLogin?.google &&
    typeof bridge.socialLogin.google === 'object' &&
    typeof bridge.socialLogin.google.login === 'function'
  ) {
    return { fn: bridge.socialLogin.google.login, ctx: bridge.socialLogin.google };
  }
  return null;
}

export function hasMedianSocialLogin(): boolean {
  return getMedianGoogleMethod() !== null;
}

/**
 * Triggers native Google Sign-In through the Median.co Social Login plugin if installed.
 * Returns the Google ID token so Firebase Auth can sign in cleanly via signInWithCredential.
 */
export async function triggerMedianGoogleLogin(): Promise<{ idToken: string }> {
  const target = getMedianGoogleMethod();
  if (!target) {
    const err = new Error('Median native Google Sign-In plugin is not available.');
    (err as any).code = 'WEBVIEW_GOOGLE_UNSUPPORTED';
    throw err;
  }

  return new Promise<{ idToken: string }>((resolve, reject) => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('Google Sign-In timed out. Please try again or use Campus Email & Password.'));
      }
    }, 60000);

    const finishSuccess = (result: any) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      const idToken =
        result?.idToken ||
        result?.id_token ||
        result?.credential ||
        result?.user?.idToken ||
        result?.data?.idToken;
      if (!idToken || typeof idToken !== 'string') {
        reject(new Error('Google Sign-In did not return a valid token. Please use Campus Email & Password.'));
        return;
      }
      resolve({ idToken });
    };

    const finishError = (err: any) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      const msg = err?.message || err?.error || 'Google Sign-In was cancelled.';
      reject(new Error(String(msg)));
    };

    try {
      const ret = target.fn.call(target.ctx, {
        prompt: 'select_account',
        callback: (res: any) => {
          if (res?.error || res?.cancelled || res?.status === 'cancelled') {
            finishError(res);
          } else {
            finishSuccess(res);
          }
        },
        onError: finishError,
      });

      if (ret && typeof ret.then === 'function') {
        ret.then(finishSuccess).catch(finishError);
      }
    } catch (err) {
      finishError(err);
    }
  });
}

/**
 * Safely opens an external HTTPS URL using Median's native browser handoff when available.
 */
export function openExternalUrl(url: string): void {
  if (typeof window === 'undefined') return;
  try {
    const parsed = new URL(url, window.location.origin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;

    const bridge = getMedianBridge();
    if (bridge?.webview?.open) {
      bridge.webview.open(parsed.toString());
      return;
    }
    if (bridge?.openExternal) {
      bridge.openExternal(parsed.toString());
      return;
    }
    window.location.assign(parsed.toString());
  } catch {
    // Ignore malformed URLs safely
  }
}
