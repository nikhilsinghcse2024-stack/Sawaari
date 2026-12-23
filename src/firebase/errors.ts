import { auth } from './config';
import { reportError } from '../utils/telemetry';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  reportError(error, {
    operation: `${operationType}:${path || 'unknown'}`,
    code:
      (error as any)?.code ||
      (errInfo.error.includes('resource-exhausted') || errInfo.error.includes('Quota exceeded')
        ? 'resource-exhausted'
        : errInfo.error.includes('permission-denied') || errInfo.error.includes('Missing or insufficient permissions')
        ? 'permission-denied'
        : undefined),
  });
  console.error('Firestore Error: ', JSON.stringify({
    operationType: errInfo.operationType,
    path: errInfo.path,
    error: errInfo.error,
  }));
  throw new Error(JSON.stringify(errInfo));
}

/**
 * Parses any raw error (including stringified FirestoreErrorInfo JSON)
 * into a clean, human-readable user message suitable for alerts and banners.
 */
export function formatFriendlyErrorMessage(error: unknown): string {
  if (!error) return 'An unexpected error occurred. Please try again.';
  const rawMsg = error instanceof Error ? error.message : String(error);

  if (rawMsg.includes('resource-exhausted') || rawMsg.includes('Quota exceeded')) {
    return 'Sawaari is very busy right now, please try again later.';
  }

  try {
    const parsed = JSON.parse(rawMsg);
    if (parsed && typeof parsed.error === 'string') {
      const inner = parsed.error;
      if (inner.includes('resource-exhausted') || inner.includes('Quota exceeded')) {
        return 'Sawaari is very busy right now, please try again later.';
      }
      if (inner.includes('permission-denied') || inner.includes('Missing or insufficient permissions')) {
        return 'Access denied: Please verify that you are signed in with your official @agra.sharda.ac.in account.';
      }
      if (inner.includes('unavailable') || inner.includes('offline')) {
        return 'Connection issue: Please check your internet and try again.';
      }
      if (inner.includes('Unsupported field value: undefined')) {
        return 'Invalid form data provided. Please fill out all required profile details.';
      }
      return inner;
    }
  } catch {
    // Not JSON, continue with string heuristics
  }

  if (rawMsg.includes('WEBVIEW_GOOGLE_UNSUPPORTED') || rawMsg.includes('disallowed_useragent')) {
    return 'Google blocks sign-in inside embedded app WebViews. Please sign in or create an account below using your Campus Email & Password — it works seamlessly inside the app.';
  }
  if (rawMsg.includes('auth/operation-not-allowed')) {
    return 'Please sign in using your Campus Email & Password below.';
  }
  if (rawMsg.includes('auth/invalid-credential') || rawMsg.includes('auth/wrong-password') || rawMsg.includes('auth/user-not-found')) {
    return 'Invalid email or password. Please verify your credentials or register a new account.';
  }
  if (rawMsg.includes('auth/email-already-in-use')) {
    return 'This email address is already registered. Please switch to the Sign In tab.';
  }
  if (rawMsg.includes('auth/weak-password')) {
    return 'Password must be at least 6 characters long.';
  }
  if (rawMsg.includes('auth/popup-closed-by-user') || rawMsg.includes('auth/cancelled-popup-request') || rawMsg.includes('auth/popup-blocked')) {
    return 'Google Sign-In was cancelled or blocked. You can retry or sign in directly using your Campus Email & Password below.';
  }
  if (rawMsg.includes('auth/web-storage-unsupported')) {
    return 'Browser storage is restricted in this environment. Please use Campus Email & Password to sign in.';
  }
  if (rawMsg.includes('auth/unauthorized-domain')) {
    return 'Google Sign-In is unavailable on this app address. Please sign in using your Campus Email & Password below.';
  }
  if (rawMsg.includes('auth/network-request-failed') || rawMsg.includes('Failed to fetch')) {
    return 'Network connection issue. Please check your internet connection.';
  }
  if (rawMsg.includes('permission-denied') || rawMsg.includes('Missing or insufficient permissions')) {
    return 'You do not have permission for this action. Please sign in again with your college email.';
  }

  return rawMsg.length > 220 ? 'Something went wrong. Please try again.' : rawMsg;
}
