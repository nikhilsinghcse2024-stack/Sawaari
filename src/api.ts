import {
  signInWithPopup,
  signInWithRedirect,
  signInWithCredential,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  User as FirebaseUser
} from 'firebase/auth';
import {
  collection,
  getDocs,
  limit,
  query,
  where,
  writeBatch
} from 'firebase/firestore';
import { auth, db, testConnection } from './firebase/config';
import * as services from './firebase/services';
import {
  isMedianApp,
  isEmbeddedWebView,
  isInIframe,
  hasMedianSocialLogin,
  triggerMedianGoogleLogin,
} from './utils/platform';
import {
  UserProfile,
  Ride,
  BookingRequest,
  ChatMessage,
  ReviewRating,
  SafetyReport,
  UserBlock,
  AppNotification,
  VehicleType
} from './types';

export { services, testConnection };
export const COLLEGE_DOMAIN = services.COLLEGE_DOMAIN;
export const isCollegeEmail = services.isCollegeEmail;
export const isAdminEmail = services.isAdminEmail;
export const clearSessionCaches = services.clearSessionCaches;
export { sanitizeForFirestore } from './firebase/services';
export { formatFriendlyErrorMessage } from './firebase/errors';

export function isMobileDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return (
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
    window.innerWidth <= 768
  );
}

function authHeaders(): HeadersInit {
  return {
    'Content-Type': 'application/json',
    'X-Requested-With': 'SawaariApp',
  };
}

function hasFirebaseSession(): boolean {
  return Boolean(auth.currentUser);
}

async function fetchApiJson<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      ...authHeaders(),
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export interface EmailSignInResult {
  user: UserProfile | null;
  firebaseUser: FirebaseUser | null;
  needsPasswordSetup?: boolean;
  email?: string;
  message?: string;
}

export interface GoogleSignInResult {
  user: UserProfile | null;
  firebaseUser: FirebaseUser;
  idToken?: string;
}

export interface SendOtpResult {
  success: boolean;
  message: string;
  email: string;
  isExistingUser: boolean;
  isFallback?: boolean;
  previewUrl?: string;
  smtpNotice?: string;
  devFallbackCode?: string;
  expiresInMinutes?: number;
  cooldownSeconds?: number;
}

export const api = {
  // -------------------------------------------------------------------------
  // Authentication & Session Management (HttpOnly Cookie + Firebase Auth)
  // -------------------------------------------------------------------------

  async getSessionUser(): Promise<UserProfile | null> {
    try {
      const res = await fetch('/api/auth/me', {
        method: 'GET',
        credentials: 'include',
        headers: { 'X-Requested-With': 'SawaariApp' },
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.user && data.user.id) {
        return data.user as UserProfile;
      }
      return null;
    } catch {
      return null;
    }
  },

  async syncGoogleSessionWithServer(firebaseUser: FirebaseUser): Promise<{
    serverUser: UserProfile | null;
    idToken: string;
  }> {
    const idToken = await firebaseUser.getIdToken();
    try {
      const res = await fetch('/api/auth/google-sync', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({ idToken }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.user) {
        return { serverUser: data.user as UserProfile, idToken };
      }
      if (!res.ok && res.status === 403) {
        throw new Error(data?.error || 'Access restricted to verified Sharda University accounts.');
      }
    } catch (err: any) {
      if (err?.message?.includes('Access restricted')) throw err;
    }
    return { serverUser: null, idToken };
  },

  async signInWithGoogle(preferRedirect?: boolean): Promise<GoogleSignInResult | null> {
    const webView = isEmbeddedWebView();

    // 1. Inside Median.co APK with native Social Login plugin installed
    if (isMedianApp() && hasMedianSocialLogin()) {
      const { idToken: googleIdToken } = await triggerMedianGoogleLogin();
      const credential = GoogleAuthProvider.credential(googleIdToken);
      const cred = await signInWithCredential(auth, credential);
      const email = cred.user.email || '';

      if (!isCollegeEmail(email)) {
        await signOut(auth).catch(() => {});
        throw new Error(
          `Access restricted: Only verified Sharda University accounts (*${COLLEGE_DOMAIN}, *@sharda.ac.in) are permitted.`
        );
      }

      const { serverUser, idToken } = await this.syncGoogleSessionWithServer(cred.user);
      let profile = await services.getUserProfile(cred.user.uid).catch(() => null);
      if (!profile && serverUser) {
        profile = serverUser;
        await services.createUserProfile(profile).catch(() => {});
      }
      return { user: profile, firebaseUser: cred.user, idToken };
    }

    // 2. Embedded WebView (e.g. standard Median.co APK without native plugin):
    //    Never launch popup/redirect because Google blocks them with 403 disallowed_useragent.
    if (webView) {
      const err = new Error('WEBVIEW_GOOGLE_UNSUPPORTED');
      (err as any).code = 'WEBVIEW_GOOGLE_UNSUPPORTED';
      throw err;
    }

    if (preferRedirect && !isInIframe()) {
      await this.signInWithGoogleRedirect();
      return null;
    }

    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await signInWithPopup(auth, provider);
      const email = cred.user.email || '';

      if (!isCollegeEmail(email)) {
        await signOut(auth).catch(() => {});
        throw new Error(
          `Access restricted: Only verified Sharda University accounts (*${COLLEGE_DOMAIN}, *@sharda.ac.in) are permitted.`
        );
      }

      const { serverUser, idToken } = await this.syncGoogleSessionWithServer(cred.user);
      let profile = await services.ensureUserAndPublicProfile(
        cred.user.uid,
        email,
        cred.user.displayName,
        cred.user.photoURL
      );
      if (!profile && serverUser) {
        profile = serverUser;
        await services.createUserProfile(profile).catch(() => {});
      }

      return { user: profile, firebaseUser: cred.user, idToken };
    } catch (popupErr: any) {
      const code = popupErr?.code || '';
      const isStandalone =
        typeof window !== 'undefined' &&
        (window.matchMedia?.('(display-mode: standalone)').matches ||
          (window.navigator as unknown as { standalone?: boolean }).standalone === true);
      if (
        isStandalone &&
        !isInIframe() &&
        !webView &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment')
      ) {
        await this.signInWithGoogleRedirect();
        return null;
      }
      console.warn('Google sign in error:', popupErr);
      throw popupErr;
    }
  },

  async signInWithGoogleRedirect(): Promise<void> {
    if (isEmbeddedWebView()) {
      const err = new Error('WEBVIEW_GOOGLE_UNSUPPORTED');
      (err as any).code = 'WEBVIEW_GOOGLE_UNSUPPORTED';
      throw err;
    }
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await signInWithRedirect(auth, provider);
  },

  async handleRedirectResult(): Promise<GoogleSignInResult | null> {
    if (isEmbeddedWebView()) return null;
    try {
      const cred = await getRedirectResult(auth);
      if (!cred || !cred.user) return null;

      const email = cred.user.email || '';
      if (!isCollegeEmail(email)) {
        await signOut(auth).catch(() => {});
        throw new Error(
          `Access restricted: Only verified Sharda University accounts (*${COLLEGE_DOMAIN}, *@sharda.ac.in) are permitted.`
        );
      }

      const { serverUser, idToken } = await this.syncGoogleSessionWithServer(cred.user);
      let profile = await services.ensureUserAndPublicProfile(
        cred.user.uid,
        email,
        cred.user.displayName,
        cred.user.photoURL
      );
      if (!profile && serverUser) {
        profile = serverUser;
      }
      return { user: profile, firebaseUser: cred.user, idToken };
    } catch (err: any) {
      if (err?.code === 'auth/credential-already-in-use') {
        return null;
      }
      throw err;
    }
  },

  async signInWithEmail(email: string, pass: string): Promise<EmailSignInResult> {
    const cleanEmail = email.trim().toLowerCase();
    if (!isCollegeEmail(cleanEmail)) {
      throw new Error(
        `No access other than college domain mail. Only accounts ending in ${COLLEGE_DOMAIN} are permitted.`
      );
    }

    // Primary login: server-verified scrypt password check + HttpOnly session cookie
    // Works reliably inside Median.co Android/iOS APKs without relying on popups or WebView OAuth.
    let serverRes: Response | null = null;
    let serverData: any = null;
    try {
      serverRes = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
        body: JSON.stringify({ email: cleanEmail, password: pass }),
      });
      serverData = await serverRes.json().catch(() => ({}));
    } catch {
      throw new Error('Unable to reach the server. Please check your internet connection and try again.');
    }

    if (serverRes.ok && serverData?.user) {
      const user = serverData.user as UserProfile;
      // Only mirror to Firestore when Firebase Auth is active
      if (hasFirebaseSession()) {
        services.getUserProfile(user.id)
          .then((existing) => (existing ? null : services.createUserProfile(user)))
          .catch(() => {});
      }
      return { user, firebaseUser: null };
    }

    if (serverRes.status === 409 && serverData?.needsPasswordSetup) {
      return {
        user: null,
        firebaseUser: null,
        needsPasswordSetup: true,
        email: serverData.email || cleanEmail,
        message: serverData.error,
      };
    }

    if (serverRes.status === 401 || serverRes.status === 403 || serverRes.status === 429 || serverRes.status === 400) {
      throw new Error(serverData?.error || 'Invalid email or password. Please try again.');
    }

    // Only if server has no record (404), check Firebase Email/Password in case account was created there
    try {
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, pass);
      const profile = await services.getUserProfile(cred.user.uid).catch(() => null);
      return { user: profile, firebaseUser: cred.user };
    } catch (fbErr: any) {
      const code = fbErr?.code || '';
      if (
        code === 'auth/operation-not-allowed' ||
        code === 'auth/user-not-found' ||
        code === 'auth/invalid-credential'
      ) {
        throw new Error(
          serverData?.error || 'No account found with this email. Please switch to "Create Account" to register.'
        );
      }
      throw fbErr;
    }
  },

  async registerAccount(payload: {
    email: string;
    password: string;
    name: string;
    role: 'student' | 'teacher';
    phone: string;
    gender: 'male' | 'female' | 'other';
    branch?: string;
    year?: string;
    department?: string;
    govIdUploaded?: boolean;
    upiId?: string;
  }): Promise<UserProfile> {
    const cleanEmail = payload.email.trim().toLowerCase();
    if (!isCollegeEmail(cleanEmail)) {
      throw new Error(
        `No access other than college domain mail. Only accounts ending in ${COLLEGE_DOMAIN} are permitted.`
      );
    }

    const res = await fetch('/api/auth/register', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(),
      body: JSON.stringify({ ...payload, email: cleanEmail }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.user) {
      throw new Error(data?.error || 'Could not create your account. Please try again.');
    }

    const user = data.user as UserProfile;
    // Mirror sanitized public profile to Firestore only when Firebase Auth is active
    if (hasFirebaseSession()) {
      try {
        await services.createUserProfile(user);
      } catch (e) {
        console.warn('Firestore profile mirror notice:', e);
      }
    }
    return user;
  },

  async registerWithEmail(email: string, pass: string): Promise<{ firebaseUser: any }> {
    const cleanEmail = email.trim().toLowerCase();
    if (!isCollegeEmail(cleanEmail)) {
      throw new Error(
        `No access other than college domain mail. Only accounts ending in ${COLLEGE_DOMAIN} are permitted.`
      );
    }

    const cred = await createUserWithEmailAndPassword(auth, cleanEmail, pass);
    return { firebaseUser: cred.user };
  },

  async sendOtp(email: string): Promise<SendOtpResult> {
    const cleanEmail = email.trim().toLowerCase();
    const res = await fetch('/api/auth/send-otp', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(),
      body: JSON.stringify({ email: cleanEmail }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Failed to send verification code. Please try again.');
    }
    return data as SendOtpResult;
  },

  async setPasswordWithOtp(email: string, otp: string, newPassword: string): Promise<UserProfile> {
    const cleanEmail = email.trim().toLowerCase();
    const res = await fetch('/api/auth/set-password', {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders(),
      body: JSON.stringify({ email: cleanEmail, otp: otp.trim(), newPassword }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.user) {
      throw new Error(data?.error || 'Unable to set password. Please check your verification code.');
    }
    const user = data.user as UserProfile;
    if (hasFirebaseSession()) {
      services.getUserProfile(user.id)
        .then((existing) => (existing ? null : services.createUserProfile(user)))
        .catch(() => {});
    }
    return user;
  },

  async logout(): Promise<void> {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders(),
      });
    } catch {}
    await signOut(auth).catch(() => {});
    services.clearSessionCaches();
    try {
      localStorage.removeItem('sawaari_saved_user');
      localStorage.removeItem('sawaari_active_user_id');
      localStorage.removeItem('sawaari_user_id');
      localStorage.removeItem('sawaari_otp_verified');
      localStorage.removeItem('sawaari_last_login_email');
    } catch {}
  },

  onAuthChanged(callback: (firebaseUser: FirebaseUser | null) => void) {
    return onAuthStateChanged(auth, callback);
  },

  // -------------------------------------------------------------------------
  // User Profiles (Persistent Firestore users/{uid})
  // -------------------------------------------------------------------------

  async getUser(id: string): Promise<UserProfile> {
    if (hasFirebaseSession()) {
      const profile = await services.getUserProfile(id);
      if (profile) return profile;
    }
    const data = await fetchApiJson<{ user?: UserProfile }>(`/api/users/${encodeURIComponent(id)}`);
    if (!data?.user) throw new Error('User profile not found');
    return data.user;
  },

  async getUsers(): Promise<UserProfile[]> {
    if (hasFirebaseSession()) {
      try {
        const fsUsers = await services.getAllUsers();
        if (fsUsers && fsUsers.length > 0) return fsUsers;
      } catch {}
    }
    try {
      const data = await fetchApiJson<{ users?: UserProfile[] }>('/api/users');
      if (data && Array.isArray(data.users)) {
        return data.users;
      }
    } catch {}
    return [];
  },

  async createUserProfile(profile: UserProfile, idToken?: string): Promise<UserProfile> {
    let savedUser = profile;
    if (idToken) {
      const data = await fetchApiJson<{ user?: UserProfile }>('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({ ...profile, idToken }),
      });
      if (data?.user) {
        savedUser = data.user;
      }
    }

    if (hasFirebaseSession()) {
      try {
        await services.createUserProfile(savedUser);
      } catch (e) {
        console.warn('Firestore createUserProfile:', e);
      }
    }
    return savedUser;
  },

  async updateProfile(id: string, updates: Partial<UserProfile>): Promise<UserProfile> {
    if (hasFirebaseSession()) {
      return services.updateUserProfile(id, updates);
    }
    const data = await fetchApiJson<{ user: UserProfile }>(
      `/api/auth/profile/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(updates),
      }
    );
    return data.user;
  },

  async checkAndMigrateLocalData(uid: string, email: string): Promise<UserProfile | null> {
    if (!hasFirebaseSession()) return null;
    return services.checkAndMigrateLocalData(uid, email);
  },

  async ensureUserAndPublicProfile(
    uid: string,
    email: string,
    displayName?: string | null,
    photoURL?: string | null
  ): Promise<UserProfile | null> {
    if (!hasFirebaseSession()) return null;
    return services.ensureUserAndPublicProfile(uid, email, displayName, photoURL);
  },

  async getPublicProfile(uid: string) {
    if (!hasFirebaseSession()) return null;
    return services.getPublicProfile(uid);
  },

  async syncPublicProfile(profile: Partial<UserProfile> & { id: string }): Promise<void> {
    if (!hasFirebaseSession()) return;
    return services.syncPublicProfile(profile);
  },

  async submitProblemReport(reporterId: string, description: string): Promise<SafetyReport> {
    if (hasFirebaseSession()) {
      return services.submitProblemReport(reporterId, description);
    }
    const data = await fetchApiJson<{ report: SafetyReport }>('/api/safety/report', {
      method: 'POST',
      body: JSON.stringify({
        reporterId,
        reason: 'App problem report',
        description: description.trim().slice(0, 1000),
      }),
    });
    return data.report;
  },

  async exportCollectionsForAdmin(): Promise<Record<string, any[]>> {
    if (hasFirebaseSession()) {
      return services.exportCollectionsForAdmin();
    }
    throw new Error('Admin export requires signing in with your verified Firebase admin account.');
  },

  // -------------------------------------------------------------------------
  // Rides (Firestore when Firebase Auth is active, Express API otherwise)
  // -------------------------------------------------------------------------

  async getRides(filters?: {
    from?: string;
    to?: string;
    fromLat?: number;
    fromLng?: number;
    toLat?: number;
    toLng?: number;
    radiusKm?: number;
    date?: string;
    vehicleType?: string;
    femaleOnly?: boolean;
    minPrice?: number;
    maxPrice?: number;
    timeWindow?: string;
    currentUserId?: string;
    limitCount?: number;
  }): Promise<Ride[]> {
    if (hasFirebaseSession()) {
      return services.getRides(filters);
    }
    const params = new URLSearchParams();
    if (filters?.from) params.set('from', filters.from);
    if (filters?.to) params.set('to', filters.to);
    if (filters?.fromLat !== undefined) params.set('fromLat', String(filters.fromLat));
    if (filters?.fromLng !== undefined) params.set('fromLng', String(filters.fromLng));
    if (filters?.toLat !== undefined) params.set('toLat', String(filters.toLat));
    if (filters?.toLng !== undefined) params.set('toLng', String(filters.toLng));
    if (filters?.radiusKm !== undefined) params.set('radiusKm', String(filters.radiusKm));
    if (filters?.date) params.set('date', filters.date);
    if (filters?.vehicleType) params.set('vehicleType', filters.vehicleType);
    if (filters?.femaleOnly) params.set('femaleOnly', 'true');
    if (filters?.minPrice !== undefined) params.set('minPrice', String(filters.minPrice));
    if (filters?.maxPrice !== undefined) params.set('maxPrice', String(filters.maxPrice));
    if (filters?.timeWindow) params.set('timeWindow', filters.timeWindow);
    if (filters?.currentUserId) params.set('currentUserId', filters.currentUserId);
    const qs = params.toString();
    const data = await fetchApiJson<{ rides?: Ride[] }>(`/api/rides${qs ? `?${qs}` : ''}`);
    return Array.isArray(data?.rides) ? data.rides : [];
  },

  async getRidesPage(pageSize = 20, cursor?: any): Promise<services.RidesPageResult> {
    if (hasFirebaseSession()) {
      return services.getRidesPage(pageSize, cursor);
    }
    const rides = await this.getRides({ limitCount: pageSize });
    return { rides, lastCursor: null, hasMore: false };
  },

  async getRide(id: string): Promise<{ ride: Ride; confirmedPassengersCount: number }> {
    if (hasFirebaseSession()) {
      return services.getRide(id);
    }
    return fetchApiJson<{ ride: Ride; confirmedPassengersCount: number }>(
      `/api/rides/${encodeURIComponent(id)}`
    );
  },

  async publishRide(rideData: {
    driverId: string;
    driver: UserProfile;
    fromLocation: any;
    toLocation: any;
    departureTime: string;
    selectedDates: string[];
    recurringDays?: string[];
    vehicleType: VehicleType;
    vehicleModel?: string;
    seatsAvailable: number;
    pricePerSeat: number;
    femaleOnly: boolean;
    notes?: string;
  }): Promise<Ride> {
    if (hasFirebaseSession()) {
      return services.publishRide(rideData);
    }
    const data = await fetchApiJson<{ ride: Ride }>('/api/rides', {
      method: 'POST',
      body: JSON.stringify(rideData),
    });
    return data.ride;
  },

  async updateRideStatus(rideId: string, status: Ride['status'], driverId?: string): Promise<void> {
    if (hasFirebaseSession()) {
      return services.updateRideStatus(rideId, status);
    }
    await fetchApiJson(`/api/rides/${encodeURIComponent(rideId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, driverId }),
    });
  },

  // -------------------------------------------------------------------------
  // Bookings (Firestore when Firebase Auth is active, Express API otherwise)
  // -------------------------------------------------------------------------

  async requestBooking(payload: {
    rideId: string;
    passengerId: string;
    passenger: UserProfile;
    seatsRequested: number;
    message?: string;
  }): Promise<BookingRequest> {
    if (hasFirebaseSession()) {
      return services.requestBooking(payload);
    }
    const data = await fetchApiJson<{ booking: BookingRequest }>('/api/bookings', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return data.booking;
  },

  async handleBookingDecision(
    bookingId: string,
    decision: 'accepted' | 'declined',
    driverPhoneOrId?: string
  ): Promise<BookingRequest> {
    if (hasFirebaseSession()) {
      return services.handleBookingDecision(bookingId, decision, driverPhoneOrId);
    }
    const data = await fetchApiJson<{ booking: BookingRequest }>(
      `/api/bookings/${encodeURIComponent(bookingId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status: decision, driverId: driverPhoneOrId }),
      }
    );
    return data.booking;
  },

  async respondToBooking(
    bookingId: string,
    decision: 'accepted' | 'declined',
    driverPhoneOrId?: string
  ): Promise<BookingRequest> {
    return this.handleBookingDecision(bookingId, decision, driverPhoneOrId);
  },

  async getRideBookings(rideId: string, currentUserId?: string) {
    if (hasFirebaseSession()) {
      return services.getRideBookings(rideId, currentUserId);
    }
    const qs = currentUserId ? `?driverId=${encodeURIComponent(currentUserId)}` : '';
    return fetchApiJson<{
      ride: Ride;
      pendingRequests: BookingRequest[];
      confirmedPassengers: BookingRequest[];
      declinedRequests: BookingRequest[];
    }>(`/api/rides/${encodeURIComponent(rideId)}/bookings${qs}`);
  },

  async getMyRides(userId: string) {
    if (hasFirebaseSession()) {
      return services.getMyRides(userId);
    }
    return fetchApiJson<{
      driver: { upcoming: Ride[]; past: Ride[] };
      passenger: {
        upcoming: { booking: BookingRequest; ride: Ride }[];
        past: { booking: BookingRequest; ride: Ride }[];
      };
    }>(`/api/my-rides/${encodeURIComponent(userId)}`);
  },

  // -------------------------------------------------------------------------
  // Chat Messages (Firestore when Firebase Auth is active, Express API otherwise)
  // -------------------------------------------------------------------------

  async sendChatMessage(msg: {
    rideId: string;
    senderId: string;
    senderName: string;
    receiverId: string;
    text: string;
  }): Promise<ChatMessage> {
    if (hasFirebaseSession()) {
      return services.sendChatMessage(msg);
    }
    const data = await fetchApiJson<{ message: ChatMessage }>('/api/messages', {
      method: 'POST',
      body: JSON.stringify(msg),
    });
    return data.message;
  },

  async sendMessage(msg: {
    rideId: string;
    senderId: string;
    senderName?: string;
    receiverId: string;
    text: string;
  }): Promise<ChatMessage> {
    return this.sendChatMessage({
      ...msg,
      senderName: msg.senderName || 'Campus Rider',
    });
  },

  async getMessages(rideId: string, currentUserId?: string): Promise<ChatMessage[]> {
    if (hasFirebaseSession()) {
      return services.getMessagesForRide(rideId, currentUserId);
    }
    const qs = currentUserId ? `?userId=${encodeURIComponent(currentUserId)}` : '';
    const data = await fetchApiJson<{ messages?: ChatMessage[] }>(
      `/api/messages/${encodeURIComponent(rideId)}${qs}`
    );
    return Array.isArray(data?.messages) ? data.messages : [];
  },

  // -------------------------------------------------------------------------
  // Ratings (Firestore when Firebase Auth is active, Express API otherwise)
  // -------------------------------------------------------------------------

  async submitRating(ratingData: {
    rideId: string;
    fromUserId: string;
    toUserId: string;
    stars: number;
    comment?: string;
  }): Promise<ReviewRating & { user?: UserProfile }> {
    if (hasFirebaseSession()) {
      return services.submitRating(ratingData) as any;
    }
    const data = await fetchApiJson<{ rating: ReviewRating; user?: UserProfile }>('/api/ratings', {
      method: 'POST',
      body: JSON.stringify(ratingData),
    });
    return { ...data.rating, user: data.user };
  },

  async checkRatingStatus(
    rideId: string,
    fromUserId: string,
    toUserId?: string
  ): Promise<{ hasRated: boolean; ratedUserIds: string[] }> {
    if (hasFirebaseSession()) {
      return services.checkRatingStatus(rideId, fromUserId, toUserId);
    }
    const params = new URLSearchParams({ rideId, fromUserId });
    if (toUserId) params.set('toUserId', toUserId);
    const data = await fetchApiJson<{ hasRated?: boolean; ratedUserIds?: string[] }>(
      `/api/ratings/status?${params.toString()}`
    );
    return {
      hasRated: Boolean(data?.hasRated),
      ratedUserIds: Array.isArray(data?.ratedUserIds) ? data.ratedUserIds : [],
    };
  },

  async getMySubmittedRatings(userId: string): Promise<{ ratedPairs: string[] }> {
    if (hasFirebaseSession()) {
      return services.getMySubmittedRatings(userId);
    }
    try {
      const data = await fetchApiJson<{ ratedPairs?: string[] }>(
        `/api/ratings/by-user/${encodeURIComponent(userId)}`
      );
      return { ratedPairs: Array.isArray(data?.ratedPairs) ? data.ratedPairs : [] };
    } catch {
      return { ratedPairs: [] };
    }
  },

  async getUserRatingsData(userId: string): Promise<{
    user: UserProfile | null;
    ratings: ReviewRating[];
  }> {
    if (hasFirebaseSession()) {
      return services.getUserRatingsData(userId);
    }
    try {
      const data = await fetchApiJson<{ user?: UserProfile | null; ratings?: ReviewRating[] }>(
        `/api/ratings/user/${encodeURIComponent(userId)}`
      );
      return {
        user: data?.user || null,
        ratings: Array.isArray(data?.ratings) ? data.ratings : [],
      };
    } catch {
      return { user: null, ratings: [] };
    }
  },

  // -------------------------------------------------------------------------
  // Safety Reports & Blocks
  // -------------------------------------------------------------------------

  async submitSafetyReport(report: {
    reporterId: string;
    reportedUserId?: string;
    rideId?: string;
    reason: string;
    description: string;
  }): Promise<SafetyReport & { message: string }> {
    if (hasFirebaseSession()) {
      const res = await services.submitSafetyReport(report);
      return { ...res, message: 'Report submitted for campus safety review.' };
    }
    const data = await fetchApiJson<{ report: SafetyReport; message: string }>('/api/safety/report', {
      method: 'POST',
      body: JSON.stringify(report),
    });
    return { ...data.report, message: data.message };
  },

  async submitReport(report: {
    reporterId: string;
    reportedUserId?: string;
    rideId?: string;
    reason: string;
    description: string;
  }): Promise<SafetyReport & { message: string }> {
    return this.submitSafetyReport(report);
  },

  async getMyReports(userId: string): Promise<SafetyReport[]> {
    if (hasFirebaseSession()) {
      try {
        const snap = await getDocs(
          query(
            collection(db, 'reports'),
            where('reporterId', '==', userId),
            where('category', '==', 'safety'),
            limit(30)
          )
        );
        return snap.docs
          .map((d) => d.data() as SafetyReport)
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      } catch {
        return [];
      }
    }
    try {
      const data = await fetchApiJson<{ reports?: SafetyReport[] }>(
        `/api/safety/reports/${encodeURIComponent(userId)}`
      );
      return Array.isArray(data?.reports) ? data.reports : [];
    } catch {
      return [];
    }
  },

  async blockUser(blockerId: string, blockedUserId: string): Promise<UserBlock & { message: string }> {
    if (hasFirebaseSession()) {
      const res = await services.blockUser(blockerId, blockedUserId);
      return { ...res, message: 'User successfully blocked.' };
    }
    const data = await fetchApiJson<{ block: UserBlock; message: string }>('/api/safety/block', {
      method: 'POST',
      body: JSON.stringify({ blockerId, blockedUserId }),
    });
    return { ...data.block, message: data.message };
  },

  async unblockUser(blockerIdOrBlockId: string, blockedUserId?: string): Promise<void> {
    if (hasFirebaseSession()) {
      if (blockedUserId) {
        const snap = await getDocs(
          query(
            collection(db, 'blocks'),
            where('blockerId', '==', blockerIdOrBlockId),
            where('blockedUserId', '==', blockedUserId)
          )
        );
        for (const d of snap.docs) {
          await services.unblockUser(d.id);
        }
      } else {
        await services.unblockUser(blockerIdOrBlockId);
      }
      return;
    }
    await fetchApiJson('/api/safety/block', {
      method: 'DELETE',
      body: JSON.stringify({ blockerId: blockerIdOrBlockId, blockedUserId }),
    });
  },

  async getBlockedUsers(userId: string): Promise<UserBlock[]> {
    if (hasFirebaseSession()) {
      return services.getBlockedUsers(userId);
    }
    try {
      const data = await fetchApiJson<{ blocks?: UserBlock[] }>(
        `/api/safety/blocks/${encodeURIComponent(userId)}`
      );
      return Array.isArray(data?.blocks) ? data.blocks : [];
    } catch {
      return [];
    }
  },

  // -------------------------------------------------------------------------
  // Notifications
  // -------------------------------------------------------------------------

  async getNotifications(userId: string): Promise<AppNotification[]> {
    if (hasFirebaseSession()) {
      return services.getNotifications(userId);
    }
    try {
      const data = await fetchApiJson<{ notifications?: AppNotification[] }>(
        `/api/notifications/${encodeURIComponent(userId)}`
      );
      const list = Array.isArray(data?.notifications) ? data.notifications : [];
      return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } catch {
      return [];
    }
  },

  async markNotificationAsRead(id: string): Promise<void> {
    if (hasFirebaseSession()) {
      return services.markNotificationAsRead(id);
    }
    await fetchApiJson(`/api/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
    });
  },

  async markNotificationRead(id: string): Promise<void> {
    return this.markNotificationAsRead(id);
  },

  async markAllNotificationsRead(userId: string): Promise<void> {
    if (hasFirebaseSession()) {
      const snap = await getDocs(
        query(collection(db, 'notifications'), where('userId', '==', userId), limit(50))
      );
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.update(d.ref, { read: true }));
      await batch.commit();
      return;
    }
    await fetchApiJson('/api/notifications/mark-all-read', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
  },

  async clearAllNotifications(userId: string): Promise<void> {
    if (hasFirebaseSession()) {
      return services.clearAllNotifications(userId);
    }
    await this.markAllNotificationsRead(userId);
  },

  // -------------------------------------------------------------------------
  // Real-time listener helpers (Firestore onSnapshot or safe API polling)
  // -------------------------------------------------------------------------
  listenToRides(callback: (rides: Ride[]) => void) {
    if (hasFirebaseSession()) {
      return services.listenToRides(callback);
    }
    let active = true;
    const load = () => {
      api.getRides()
        .then((rides) => {
          if (active) callback(rides);
        })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  },
  listenToRideBookings(rideId: string, callback: (bookings: BookingRequest[]) => void) {
    if (hasFirebaseSession()) {
      return services.listenToRideBookings(rideId, callback);
    }
    let active = true;
    const load = () => {
      api.getRideBookings(rideId)
        .then((data) => {
          if (active) {
            callback([
              ...data.pendingRequests,
              ...data.confirmedPassengers,
              ...data.declinedRequests,
            ]);
          }
        })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  },
  listenToRideMessages(
    rideId: string,
    callback: (messages: ChatMessage[]) => void,
    currentUserId?: string
  ) {
    if (hasFirebaseSession()) {
      return services.listenToRideMessages(rideId, callback, currentUserId);
    }
    let active = true;
    const load = () => {
      api.getMessages(rideId, currentUserId)
        .then((msgs) => {
          if (active) callback(msgs);
        })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  },
  listenToNotifications(userId: string, callback: (notifs: AppNotification[]) => void) {
    if (hasFirebaseSession()) {
      return services.listenToNotifications(userId, callback);
    }
    let active = true;
    const load = () => {
      api.getNotifications(userId)
        .then((notifs) => {
          if (active) callback(notifs);
        })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  },
  listenToUserProfile(uid: string, callback: (user: UserProfile | null) => void) {
    if (hasFirebaseSession()) {
      return services.listenToUserProfile(uid, callback);
    }
    let active = true;
    api.getUser(uid)
      .then((user) => {
        if (active) callback(user);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  },
};
