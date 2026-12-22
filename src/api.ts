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
  doc,
  getDocs,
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
      let profile = await services.getUserProfile(cred.user.uid).catch(() => null);
      if (!profile && serverUser) {
        profile = serverUser;
        await services.createUserProfile(profile).catch(() => {});
      }

      return { user: profile, firebaseUser: cred.user, idToken };
    } catch (popupErr: any) {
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
      let profile = await services.getUserProfile(cred.user.uid).catch(() => null);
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
      // Silently ensure Firestore holds the sanitized profile doc using the exact same user ID
      services.getUserProfile(user.id)
        .then((existing) => {
          if (!existing) {
            return services.createUserProfile(user);
          }
          return null;
        })
        .catch(() => {});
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
    // Mirror sanitized public profile (no password!) to Firestore with the same user ID
    try {
      await services.createUserProfile(user);
    } catch (e) {
      console.warn('Firestore profile mirror notice:', e);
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
    services.getUserProfile(user.id)
      .then((existing) => (existing ? null : services.createUserProfile(user)))
      .catch(() => {});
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
    const profile = await services.getUserProfile(id);
    if (!profile) throw new Error('User profile not found');
    return profile;
  },

  async getUsers(): Promise<UserProfile[]> {
    try {
      const fsUsers = await services.getAllUsers();
      if (fsUsers && fsUsers.length > 0) return fsUsers;
    } catch {}
    try {
      const res = await fetch('/api/users', { credentials: 'include' });
      const data = await res.json();
      if (data && Array.isArray(data.users)) {
        return data.users;
      }
    } catch {}
    return [];
  },

  async createUserProfile(profile: UserProfile, idToken?: string): Promise<UserProfile> {
    let savedUser = profile;
    if (idToken) {
      try {
        const res = await fetch('/api/auth/signup', {
          method: 'POST',
          credentials: 'include',
          headers: authHeaders(),
          body: JSON.stringify({ ...profile, idToken }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || 'Could not complete profile setup.');
        }
        if (data?.user) {
          savedUser = data.user as UserProfile;
        }
      } catch (e: any) {
        if (e?.message) throw e;
      }
    }

    try {
      await services.createUserProfile(savedUser);
    } catch (e) {
      console.warn('Firestore createUserProfile:', e);
    }
    return savedUser;
  },

  async updateProfile(id: string, updates: Partial<UserProfile>): Promise<UserProfile> {
    return services.updateUserProfile(id, updates);
  },

  async checkAndMigrateLocalData(uid: string, email: string): Promise<UserProfile | null> {
    return services.checkAndMigrateLocalData(uid, email);
  },

  // -------------------------------------------------------------------------
  // Rides (Firestore rides/{rideId})
  // -------------------------------------------------------------------------

  async getRides(filters?: {
    from?: string;
    to?: string;
    date?: string;
    vehicleType?: string;
    femaleOnly?: boolean;
    minPrice?: number;
    maxPrice?: number;
    timeWindow?: string;
    currentUserId?: string;
  }): Promise<Ride[]> {
    return services.getRides(filters);
  },

  async getRide(id: string): Promise<{ ride: Ride; confirmedPassengersCount: number }> {
    return services.getRide(id);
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
    return services.publishRide(rideData);
  },

  async updateRideStatus(rideId: string, status: Ride['status'], _driverId?: string): Promise<void> {
    return services.updateRideStatus(rideId, status);
  },

  // -------------------------------------------------------------------------
  // Bookings (Firestore bookings/{bookingId})
  // -------------------------------------------------------------------------

  async requestBooking(payload: {
    rideId: string;
    passengerId: string;
    passenger: UserProfile;
    seatsRequested: number;
    message?: string;
  }): Promise<BookingRequest> {
    return services.requestBooking(payload);
  },

  async handleBookingDecision(
    bookingId: string,
    decision: 'accepted' | 'declined',
    driverPhone?: string
  ): Promise<BookingRequest> {
    return services.handleBookingDecision(bookingId, decision, driverPhone);
  },

  async respondToBooking(
    bookingId: string,
    decision: 'accepted' | 'declined',
    driverPhoneOrId?: string
  ): Promise<BookingRequest> {
    return services.handleBookingDecision(bookingId, decision, driverPhoneOrId);
  },

  async getRideBookings(rideId: string, currentUserId?: string) {
    return services.getRideBookings(rideId, currentUserId);
  },

  async getMyRides(userId: string) {
    return services.getMyRides(userId);
  },

  // -------------------------------------------------------------------------
  // Chat Messages (Firestore messages/{messageId})
  // -------------------------------------------------------------------------

  async sendChatMessage(msg: {
    rideId: string;
    senderId: string;
    senderName: string;
    receiverId: string;
    text: string;
  }): Promise<ChatMessage> {
    return services.sendChatMessage(msg);
  },

  async sendMessage(msg: {
    rideId: string;
    senderId: string;
    senderName?: string;
    receiverId: string;
    text: string;
  }): Promise<ChatMessage> {
    return services.sendChatMessage({
      ...msg,
      senderName: msg.senderName || 'Campus Rider',
    });
  },

  async getMessages(rideId: string, _currentUserId?: string): Promise<ChatMessage[]> {
    const snap = await getDocs(
      query(collection(db, 'messages'), where('rideId', '==', rideId))
    );
    return snap.docs
      .map((d) => d.data() as ChatMessage)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  },

  // -------------------------------------------------------------------------
  // Ratings (Firestore ratings/{ratingId})
  // -------------------------------------------------------------------------

  async submitRating(ratingData: {
    rideId: string;
    fromUserId: string;
    toUserId: string;
    stars: number;
    comment?: string;
  }): Promise<ReviewRating & { user?: UserProfile }> {
    return services.submitRating(ratingData) as any;
  },

  async checkRatingStatus(
    rideId: string,
    fromUserId: string,
    toUserId?: string
  ): Promise<{ hasRated: boolean; ratedUserIds: string[] }> {
    return services.checkRatingStatus(rideId, fromUserId, toUserId);
  },

  async getMySubmittedRatings(userId: string): Promise<{ ratedPairs: string[] }> {
    return services.getMySubmittedRatings(userId);
  },

  async getUserRatingsData(userId: string): Promise<{
    user: UserProfile | null;
    ratings: ReviewRating[];
  }> {
    return services.getUserRatingsData(userId);
  },

  // -------------------------------------------------------------------------
  // Safety Reports & Blocks (Firestore reports, blocks)
  // -------------------------------------------------------------------------

  async submitSafetyReport(report: {
    reporterId: string;
    reportedUserId?: string;
    rideId?: string;
    reason: string;
    description: string;
  }): Promise<SafetyReport & { message: string }> {
    const res = await services.submitSafetyReport(report);
    return { ...res, message: 'Report submitted for campus safety review.' };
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
    const snap = await getDocs(
      query(collection(db, 'reports'), where('reporterId', '==', userId))
    );
    return snap.docs
      .map((d) => d.data() as SafetyReport)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  async blockUser(blockerId: string, blockedUserId: string): Promise<UserBlock & { message: string }> {
    const res = await services.blockUser(blockerId, blockedUserId);
    return { ...res, message: 'User successfully blocked.' };
  },

  async unblockUser(blockerIdOrBlockId: string, blockedUserId?: string): Promise<void> {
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
  },

  async getBlockedUsers(userId: string): Promise<UserBlock[]> {
    return services.getBlockedUsers(userId);
  },

  // -------------------------------------------------------------------------
  // Notifications (Firestore notifications/{notificationId})
  // -------------------------------------------------------------------------

  async getNotifications(userId: string): Promise<AppNotification[]> {
    return services.getNotifications(userId);
  },

  async markNotificationAsRead(id: string): Promise<void> {
    return services.markNotificationAsRead(id);
  },

  async markNotificationRead(id: string): Promise<void> {
    return services.markNotificationAsRead(id);
  },

  async markAllNotificationsRead(userId: string): Promise<void> {
    const snap = await getDocs(
      query(collection(db, 'notifications'), where('userId', '==', userId))
    );
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.update(d.ref, { read: true }));
    await batch.commit();
  },

  async clearAllNotifications(userId: string): Promise<void> {
    return services.clearAllNotifications(userId);
  },

  // -------------------------------------------------------------------------
  // Real-time listener helpers
  // -------------------------------------------------------------------------
  listenToRides: services.listenToRides,
  listenToRideBookings: services.listenToRideBookings,
  listenToRideMessages: services.listenToRideMessages,
  listenToNotifications: services.listenToNotifications,
  listenToUserProfile: services.listenToUserProfile,
};
