import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  onSnapshot,
  serverTimestamp,
  writeBatch,
  runTransaction,
  QueryDocumentSnapshot,
  DocumentData
} from 'firebase/firestore';
import { db, auth } from './config';
import { handleFirestoreError, OperationType } from './errors';
import { withRetry, toMillis, toIsoStringSafe } from '../utils/resilience';
import {
  trackFirestoreRead,
  trackFirestoreWrite,
  getLastErrorCode,
  reportError,
} from '../utils/telemetry';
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
} from '../types';
import {
  canPublishFemaleOnly,
  getRideBookingEligibility,
  normalizeGender,
} from '../utils/rideEligibility';
import {
  normalizeLocationPoint,
  getBoundingBox,
  haversineKm,
  isValidLatLng,
} from '../services/freeGeoService';
import { SERVICE_AREA, isInsideServiceArea } from '../config/serviceArea';

export const COLLEGE_DOMAIN = '@agra.sharda.ac.in';

export function isCollegeEmail(email: string): boolean {
  if (!email || typeof email !== 'string') return false;
  const clean = email.trim().toLowerCase();
  return (
    clean.endsWith(COLLEGE_DOMAIN) ||
    clean.endsWith('@sharda.ac.in') ||
    clean.endsWith('.sharda.ac.in') ||
    clean.includes('@ug.sharda.ac.in') ||
    clean.includes('@agra.sharda.ac.in') ||
    clean === 'mr.nikhil0988@gmail.com'
  );
}

/**
 * Recursively strips keys with `undefined` values so Firestore setDoc/updateDoc
 * never throws "Unsupported field value: undefined".
 */
export function sanitizeForFirestore<T>(data: T): T {
  if (data === null || data === undefined) {
    return null as any;
  }
  if (Array.isArray(data)) {
    return data
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as any;
  }
  if (typeof data === 'object') {
    if (data instanceof Date) {
      return data.toISOString() as any;
    }
    const clean: Record<string, any> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        clean[key] = sanitizeForFirestore(value);
      }
    }
    return clean as T;
  }
  return data;
}

// ---------------------------------------------------------------------------
// 0. Session In-Memory Caches & Public Profile Helpers
// ---------------------------------------------------------------------------

export interface PublicProfile {
  id: string;
  name: string;
  photoURL: string;
  role?: 'student' | 'teacher';
  gender?: 'male' | 'female' | 'other';
  branch?: string;
  year?: string;
  department?: string;
  vehicleType?: '' | VehicleType;
  rating: number;
  ratingCount: number;
  completedRidesCount: number;
  updatedAt?: string;
}

const userProfileCache = new Map<string, UserProfile>();
const publicProfileCache = new Map<string, PublicProfile>();

export function clearSessionCaches() {
  userProfileCache.clear();
  publicProfileCache.clear();
}

export const ADMIN_EMAIL = 'mr.nikhil0988@gmail.com';

export function isAdminEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase() === ADMIN_EMAIL);
}

function buildPublicProfile(profile: Partial<UserProfile> & { id: string; vehicleType?: '' | VehicleType }): PublicProfile {
  return {
    id: profile.id,
    name: (profile.name || 'Campus Rider').trim().slice(0, 100),
    photoURL: (profile.avatarUrl || '').slice(0, 2048),
    role: profile.role === 'teacher' ? 'teacher' : 'student',
    gender:
      profile.gender === 'female' || profile.gender === 'male' || profile.gender === 'other'
        ? profile.gender
        : 'other',
    branch: (profile.branch || '').slice(0, 100),
    year: (profile.year || '').slice(0, 50),
    department: (profile.department || '').slice(0, 100),
    vehicleType: profile.vehicleType || '',
    rating: typeof profile.rating === 'number' ? Math.min(5, Math.max(1, profile.rating)) : 5.0,
    ratingCount: typeof profile.ratingCount === 'number' ? Math.max(0, profile.ratingCount) : 0,
    completedRidesCount:
      typeof profile.completedRidesCount === 'number'
        ? Math.max(0, profile.completedRidesCount)
        : 0,
    updatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// 1. User Profiles (Private users/{uid} + Public publicProfiles/{uid})
// ---------------------------------------------------------------------------

export async function getPublicProfile(uid: string): Promise<PublicProfile | null> {
  if (!uid || !auth.currentUser) return null;
  const cached = publicProfileCache.get(uid);
  if (cached) return cached;
  try {
    const snap = await withRetry(() => getDoc(doc(db, 'publicProfiles', uid)), {
      label: 'getPublicProfile',
    });
    trackFirestoreRead(1, 'publicProfiles');
    if (!snap.exists()) return null;
    const pub = snap.data() as PublicProfile;
    publicProfileCache.set(uid, pub);
    return pub;
  } catch (err) {
    reportError(err, { operation: `get:publicProfiles/${uid}` });
    return null;
  }
}

export async function syncPublicProfile(profile: Partial<UserProfile> & { id: string }): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== profile.id) return;
  try {
    const pubRef = doc(db, 'publicProfiles', profile.id);
    const existing = await getDoc(pubRef).catch(() => null);
    trackFirestoreRead(1, 'publicProfiles');
    const pub = buildPublicProfile(profile);
    if (!existing || !existing.exists()) {
      await setDoc(pubRef, sanitizeForFirestore({ ...pub, rating: 5.0, ratingCount: 0, completedRidesCount: 0 }));
    } else {
      await updateDoc(
        pubRef,
        sanitizeForFirestore({
          name: pub.name,
          photoURL: pub.photoURL,
          branch: pub.branch,
          year: pub.year,
          department: pub.department,
          vehicleType: pub.vehicleType,
          updatedAt: pub.updatedAt,
        })
      );
    }
    trackFirestoreWrite(1, 'publicProfiles');
    publicProfileCache.set(profile.id, pub);
  } catch (err) {
    reportError(err, { operation: `write:publicProfiles/${profile.id}` });
  }
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  if (!auth.currentUser) {
    return null;
  }
  // If requesting someone else's profile, read ONLY publicProfiles/{uid} (PII stays private!)
  if (auth.currentUser.uid !== uid && !isAdminEmail(auth.currentUser.email)) {
    const pub = await getPublicProfile(uid);
    if (!pub) return null;
    return {
      id: pub.id,
      email: '',
      name: pub.name,
      role: pub.role || 'student',
      phone: '',
      phoneVerified: false,
      emailVerified: true,
      idVerified: false,
      gender: pub.gender || 'other',
      branch: pub.branch || '',
      year: pub.year || '',
      department: pub.department || '',
      avatarUrl: pub.photoURL || '',
      rating: pub.rating ?? 5.0,
      ratingCount: pub.ratingCount ?? 0,
      completedRidesCount: pub.completedRidesCount ?? 0,
      createdAt: '',
    };
  }
  const cached = userProfileCache.get(uid);
  if (cached) return cached;
  try {
    const snap = await withRetry(() => getDoc(doc(db, 'users', uid)), {
      label: 'getUserProfile',
    });
    trackFirestoreRead(1, 'users');
    if (!snap.exists()) return null;
    const raw = snap.data() as Partial<UserProfile>;
    // Safe defaults for partial/legacy profile documents
    const safeUser: UserProfile = {
      id: raw.id || uid,
      email: raw.email || auth.currentUser.email || '',
      name: raw.name || auth.currentUser.displayName || 'Campus User',
      role: raw.role === 'teacher' ? 'teacher' : 'student',
      phone: raw.phone || '',
      phoneVerified: Boolean(raw.phoneVerified),
      emailVerified: raw.emailVerified ?? Boolean(auth.currentUser.emailVerified),
      idVerified: Boolean(raw.idVerified),
      govIdUploaded: Boolean(raw.govIdUploaded),
      gender: raw.gender === 'female' || raw.gender === 'male' ? raw.gender : 'other',
      branch: raw.branch || '',
      year: raw.year || '',
      department: raw.department || '',
      avatarUrl: raw.avatarUrl || auth.currentUser.photoURL || '',
      rating: typeof raw.rating === 'number' ? raw.rating : 5.0,
      ratingCount: typeof raw.ratingCount === 'number' ? raw.ratingCount : 0,
      completedRidesCount: typeof raw.completedRidesCount === 'number' ? raw.completedRidesCount : 0,
      upiId: raw.upiId || '',
      createdAt: raw.createdAt || new Date().toISOString(),
    };
    userProfileCache.set(uid, safeUser);
    return safeUser;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function ensureUserAndPublicProfile(
  uid: string,
  email: string,
  displayName?: string | null,
  photoURL?: string | null
): Promise<UserProfile | null> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return null;
  try {
    const existing = await getUserProfile(uid).catch(() => null);
    if (existing) {
      // Backfill publicProfiles/{uid} on login without forcing re-registration
      await syncPublicProfile(existing);
      return existing;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!isCollegeEmail(cleanEmail)) return null;

    const repaired: UserProfile = {
      id: uid,
      email: cleanEmail,
      name: (displayName || cleanEmail.split('@')[0] || 'Campus Student').slice(0, 100),
      role: 'student',
      phone: '',
      phoneVerified: false,
      emailVerified: Boolean(auth.currentUser.emailVerified),
      idVerified: false,
      govIdUploaded: false,
      gender: 'other',
      branch: '',
      year: '',
      department: '',
      avatarUrl: photoURL || '',
      rating: 5.0,
      ratingCount: 0,
      completedRidesCount: 0,
      upiId: `${cleanEmail.split('@')[0]}@okaxis`,
      createdAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'users', uid), sanitizeForFirestore(repaired), { merge: true });
    trackFirestoreWrite(1, 'users');
    userProfileCache.set(uid, repaired);
    await syncPublicProfile(repaired);
    return repaired;
  } catch (err) {
    reportError(err, { operation: 'ensureUserAndPublicProfile' });
    return null;
  }
}

export async function createUserProfile(profile: UserProfile): Promise<UserProfile> {
  const path = `users/${profile.id}`;
  try {
    const cleanEmail = profile.email.trim().toLowerCase();
    if (!isCollegeEmail(cleanEmail)) {
      throw new Error(`Only ${COLLEGE_DOMAIN} email addresses are permitted.`);
    }

    const newProfile: UserProfile = {
      ...profile,
      email: cleanEmail,
      createdAt: profile.createdAt || new Date().toISOString(),
      rating: 5.0,
      ratingCount: 0,
      completedRidesCount: 0,
      phoneVerified: false,
      emailVerified: Boolean(auth.currentUser?.emailVerified),
      idVerified: false,
      branch: (profile.branch || '').slice(0, 100),
      year: (profile.year || '').slice(0, 50),
      department: (profile.department || '').slice(0, 100),
      avatarUrl: (profile.avatarUrl || auth.currentUser?.photoURL || '').slice(0, 2048),
      upiId: (profile.upiId || `${cleanEmail.split('@')[0]}@okaxis`).slice(0, 100),
    };

    const sanitized = sanitizeForFirestore(newProfile);
    await setDoc(doc(db, 'users', profile.id), sanitized, { merge: true });
    trackFirestoreWrite(1, 'users');
    userProfileCache.set(profile.id, newProfile);
    await syncPublicProfile(newProfile);
    return newProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateUserProfile(uid: string, updates: Partial<UserProfile>): Promise<UserProfile> {
  const path = `users/${uid}`;
  try {
    // Only owner-editable non-privileged fields (enforced in rules too)
    const allowed: Record<string, any> = { updatedAt: new Date().toISOString() };
    const safeKeys: (keyof UserProfile | 'vehicleType')[] = [
      'phone',
      'gender',
      'branch',
      'year',
      'department',
      'avatarUrl',
      'upiId',
      'govIdUploaded',
    ];
    for (const key of safeKeys) {
      if ((updates as any)[key] !== undefined) {
        allowed[key] = (updates as any)[key];
      }
    }

    const sanitized = sanitizeForFirestore(allowed);
    await updateDoc(doc(db, 'users', uid), sanitized);
    trackFirestoreWrite(1, 'users');
    userProfileCache.delete(uid);
    const updated = await getUserProfile(uid);
    if (!updated) throw new Error('User not found after update');
    await syncPublicProfile(updated);
    return updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getAllUsers(): Promise<UserProfile[]> {
  // Intentionally disabled: collection-wide `list` on `users` is denied for privacy/quota.
  // Use getPublicProfile(uid) for single-doc reads.
  return [];
}

export function listenToUserProfile(uid: string, callback: (user: UserProfile | null) => void) {
  const path = `users/${uid}`;
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    return () => {};
  }
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      trackFirestoreRead(1, 'users');
      const data = snap.exists() ? (snap.data() as UserProfile) : null;
      if (data) userProfileCache.set(uid, data);
      callback(data);
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, path);
    }
  );
}

// ---------------------------------------------------------------------------
// 2. Rides (Firestore path: rides/{rideId})
// ---------------------------------------------------------------------------

export interface RidesPageResult {
  rides: Ride[];
  lastCursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export async function getRidesPage(
  pageSize = 20,
  cursor?: QueryDocumentSnapshot<DocumentData> | null
): Promise<RidesPageResult> {
  const path = 'rides';
  if (!auth.currentUser) {
    return { rides: [], lastCursor: null, hasMore: false };
  }
  try {
    const cutoffIso = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const constraints: any[] = [
      where('status', '==', 'upcoming'),
      where('departureTime', '>=', cutoffIso),
      orderBy('departureTime', 'asc'),
      limit(pageSize),
    ];
    if (cursor) {
      constraints.push(startAfter(cursor));
    }
    const snap = await withRetry(() => getDocs(query(collection(db, 'rides'), ...constraints)), {
      label: 'getRidesPage',
    });
    trackFirestoreRead(snap.docs.length || 1, 'rides');
    const rides = snap.docs
      .map((d) => {
        const r = d.data() as Ride;
        return {
          ...r,
          fromLocation: normalizeLocationPoint(r.fromLocation),
          toLocation: normalizeLocationPoint(r.toLocation),
        };
      })
      .filter(
        (r) =>
          isInsideServiceArea(r.fromLocation.lat, r.fromLocation.lng) &&
          isInsideServiceArea(r.toLocation.lat, r.toLocation.lng)
      );
    const lastCursor = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    return { rides, lastCursor, hasMore: snap.docs.length === pageSize };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getRides(filters?: {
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
  const path = 'rides';
  if (!auth.currentUser) {
    return [];
  }
  try {
    const pageLimit = Math.min(Math.max(filters?.limitCount || 30, 1), 50);
    const cutoffIso = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const q = query(
      collection(db, 'rides'),
      where('status', '==', 'upcoming'),
      where('departureTime', '>=', cutoffIso),
      orderBy('departureTime', 'asc'),
      limit(pageLimit)
    );
    const snap = await withRetry(() => getDocs(q), { label: 'getRides' });
    trackFirestoreRead(snap.docs.length || 1, 'rides');
    let rides = snap.docs
      .map((d) => {
        const r = d.data() as Ride;
        return {
          ...r,
          fromLocation: normalizeLocationPoint(r.fromLocation),
          toLocation: normalizeLocationPoint(r.toLocation),
        };
      })
      .filter(
        (r) =>
          isInsideServiceArea(r.fromLocation.lat, r.fromLocation.lng) &&
          isInsideServiceArea(r.toLocation.lat, r.toLocation.lng)
      );

    const radiusKm = Math.max(0.2, filters?.radiusKm ?? 2);

    // Geo bounding-box pre-check + exact haversine filter (falls back to name match only when coords omitted)
    if (isValidLatLng(filters?.fromLat, filters?.fromLng)) {
      const bbox = getBoundingBox(filters!.fromLat!, filters!.fromLng!, radiusKm);
      rides = rides.filter((r) => {
        const lat = r.fromLocation?.lat;
        const lng = r.fromLocation?.lng;
        if (!isValidLatLng(lat, lng)) return false;
        if (lat < bbox.minLat || lat > bbox.maxLat || lng < bbox.minLng || lng > bbox.maxLng) return false;
        return haversineKm(filters!.fromLat!, filters!.fromLng!, lat, lng) <= radiusKm;
      });
    } else if (filters?.from) {
      const qStr = filters.from.toLowerCase().trim();
      rides = rides.filter((r) => (r.fromLocation?.name || '').toLowerCase().includes(qStr));
    }

    if (isValidLatLng(filters?.toLat, filters?.toLng)) {
      const bbox = getBoundingBox(filters!.toLat!, filters!.toLng!, radiusKm);
      rides = rides.filter((r) => {
        const lat = r.toLocation?.lat;
        const lng = r.toLocation?.lng;
        if (!isValidLatLng(lat, lng)) return false;
        if (lat < bbox.minLat || lat > bbox.maxLat || lng < bbox.minLng || lng > bbox.maxLng) return false;
        return haversineKm(filters!.toLat!, filters!.toLng!, lat, lng) <= radiusKm;
      });
    } else if (filters?.to) {
      const qStr = filters.to.toLowerCase().trim();
      rides = rides.filter((r) => (r.toLocation?.name || '').toLowerCase().includes(qStr));
    }

    if (filters?.date) {
      rides = rides.filter((r) => {
        const rideDate = (r.departureTime || '').split('T')[0];
        return rideDate === filters.date || (r.selectedDates && r.selectedDates.includes(filters.date!));
      });
    }
    if (filters?.vehicleType && filters.vehicleType !== 'all') {
      rides = rides.filter((r) => r.vehicleType === filters.vehicleType);
    }
    if (filters?.femaleOnly) {
      rides = rides.filter((r) => r.femaleOnly);
    }
    if (filters?.minPrice !== undefined) {
      rides = rides.filter((r) => r.pricePerSeat >= filters.minPrice!);
    }
    if (filters?.maxPrice !== undefined) {
      rides = rides.filter((r) => r.pricePerSeat <= filters.maxPrice!);
    }
    if (filters?.timeWindow && filters.timeWindow !== 'all') {
      rides = rides.filter((r) => {
        const hour = new Date(r.departureTime).getHours();
        if (filters.timeWindow === 'morning') return hour >= 6 && hour < 12;
        if (filters.timeWindow === 'afternoon') return hour >= 12 && hour < 17;
        if (filters.timeWindow === 'evening') return hour >= 17 && hour < 22;
        return true;
      });
    }

    // Sort by closest pickup when searching with coordinates
    if (isValidLatLng(filters?.fromLat, filters?.fromLng)) {
      rides.sort(
        (a, b) =>
          haversineKm(filters!.fromLat!, filters!.fromLng!, a.fromLocation.lat, a.fromLocation.lng) -
          haversineKm(filters!.fromLat!, filters!.fromLng!, b.fromLocation.lat, b.fromLocation.lng)
      );
    }

    return rides;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function listenToRides(callback: (rides: Ride[]) => void) {
  // Quota-optimized: single bounded getDocs instead of a collection-wide onSnapshot listener.
  // Callers can refresh explicitly or use "Load more" pagination.
  if (!auth.currentUser) {
    callback([]);
    return () => {};
  }
  let active = true;
  getRides({ limitCount: 20 })
    .then((rides) => {
      if (active) callback(rides);
    })
    .catch(() => {
      if (active) callback([]);
    });
  return () => {
    active = false;
  };
}

export async function getRide(id: string): Promise<{ ride: Ride; confirmedPassengersCount: number }> {
  const path = `rides/${id}`;
  try {
    const snap = await withRetry(() => getDoc(doc(db, 'rides', id)), { label: 'getRide' });
    trackFirestoreRead(1, 'rides');
    if (!snap.exists()) throw new Error('Ride not found');
    const ride = snap.data() as Ride;

    // Count confirmed bookings without triggering permission-denied for non-participants
    let confirmedCount = Math.max(0, (ride.totalSeats || 0) - (ride.seatsRemaining || 0));
    const viewerId = auth.currentUser?.uid;
    if (viewerId && viewerId === ride.driverId) {
      try {
        const bSnap = await getDocs(
          query(
            collection(db, 'bookings'),
            where('rideId', '==', id),
            where('driverId', '==', viewerId),
            limit(30)
          )
        );
        trackFirestoreRead(bSnap.docs.length || 1, 'bookings');
        confirmedCount = bSnap.docs
          .map((d) => d.data() as BookingRequest)
          .filter((b) => b.status === 'accepted')
          .reduce((sum, b) => sum + b.seatsRequested, 0);
      } catch {
        // Fall back to seat counter on transient failure
      }
    }

    return { ride, confirmedPassengersCount: confirmedCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function publishRide(rideData: {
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
  const id = `ride_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const path = `rides/${id}`;

  try {
    // Verify authoritative driver gender from Firestore before allowing femaleOnly
    const driverSnap = await getDoc(doc(db, 'users', rideData.driverId)).catch(() => null);
    const liveDriver = driverSnap && driverSnap.exists() ? (driverSnap.data() as UserProfile) : rideData.driver;
    const driverGender = normalizeGender(liveDriver?.gender ?? rideData.driver?.gender);

    if (rideData.femaleOnly && driverGender !== 'female') {
      throw new Error('Only female drivers can publish a Female-Only ride.');
    }

    const enforcedFemaleOnly = Boolean(rideData.femaleOnly) && canPublishFemaleOnly({ gender: driverGender === 'unknown' ? 'other' : driverGender });

    const normalizedFrom = normalizeLocationPoint(rideData.fromLocation);
    const normalizedTo = normalizeLocationPoint(rideData.toLocation);
    if (
      !isInsideServiceArea(normalizedFrom.lat, normalizedFrom.lng) ||
      !isInsideServiceArea(normalizedTo.lat, normalizedTo.lng)
    ) {
      throw new Error(SERVICE_AREA.messages.publishOutside);
    }

    const cleanRide: Ride = {
      id,
      driverId: rideData.driverId,
      driver: sanitizeForFirestore({
        ...rideData.driver,
        gender: driverGender === 'unknown' ? rideData.driver.gender : driverGender,
      }),
      fromLocation: normalizedFrom,
      toLocation: normalizedTo,
      departureTime: rideData.departureTime,
      selectedDates: rideData.selectedDates || [rideData.departureTime.split('T')[0]],
      recurringDays: rideData.recurringDays || [],
      vehicleType: rideData.vehicleType,
      vehicleModel: rideData.vehicleModel || '',
      totalSeats: rideData.seatsAvailable,
      seatsRemaining: rideData.seatsAvailable,
      pricePerSeat: rideData.pricePerSeat,
      femaleOnly: enforcedFemaleOnly,
      notes: rideData.notes || '',
      status: 'upcoming',
      createdAt: new Date().toISOString(),
    };

    await setDoc(doc(db, 'rides', id), sanitizeForFirestore(cleanRide));
    return cleanRide;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Female-Only') || error.message.includes(SERVICE_AREA.name))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateRideStatus(rideId: string, status: Ride['status']): Promise<void> {
  const path = `rides/${rideId}`;
  try {
    await updateDoc(doc(db, 'rides', rideId), { status });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------------------------------------------------------------------------
// 3. Bookings (Firestore path: bookings/{bookingId})
// ---------------------------------------------------------------------------

export async function requestBooking(payload: {
  rideId: string;
  passengerId: string;
  passenger: UserProfile;
  seatsRequested: number;
  message?: string;
}): Promise<BookingRequest> {
  const id = `bk_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const path = `bookings/${id}`;

  try {
    // Fetch ride, authoritative passenger profile, and authoritative driver profile
    const [rideSnap, passengerSnap] = await Promise.all([
      getDoc(doc(db, 'rides', payload.rideId)),
      getDoc(doc(db, 'users', payload.passengerId)).catch(() => null),
    ]);
    if (!rideSnap.exists()) throw new Error('Target ride not found');
    const ride = rideSnap.data() as Ride;

    if (ride.driverId === payload.passengerId) {
      throw new Error('You cannot book your own ride.');
    }

    const driverSnap = await getDoc(doc(db, 'users', ride.driverId)).catch(() => null);
    const liveDriver = driverSnap && driverSnap.exists() ? (driverSnap.data() as UserProfile) : ride.driver;
    const livePassenger =
      passengerSnap && passengerSnap.exists() ? (passengerSnap.data() as UserProfile) : payload.passenger;

    const eligibility = getRideBookingEligibility(ride, livePassenger, liveDriver?.gender);
    if (!eligibility.allowed) {
      throw new Error(eligibility.reason || 'You are not eligible to request this ride.');
    }

    // Prevent duplicate pending or accepted bookings for the same ride
    const dupSnap = await getDocs(
      query(
        collection(db, 'bookings'),
        where('rideId', '==', payload.rideId),
        where('passengerId', '==', payload.passengerId)
      )
    );
    const existingActive = dupSnap.docs
      .map((d) => d.data() as BookingRequest)
      .find((b) => b.status === 'pending' || b.status === 'accepted');
    if (existingActive) {
      throw new Error(`You already have a ${existingActive.status} booking for this ride.`);
    }

    if (ride.seatsRemaining < payload.seatsRequested) {
      throw new Error('Not enough seats available');
    }

    const newBooking: BookingRequest & { driverId: string; passengerPhone: string } = {
      id,
      rideId: payload.rideId,
      driverId: ride.driverId,
      passengerId: payload.passengerId,
      passenger: sanitizeForFirestore({
        ...payload.passenger,
        gender: livePassenger?.gender ?? payload.passenger.gender,
      }),
      seatsRequested: payload.seatsRequested,
      status: 'pending',
      message: payload.message || '',
      passengerPhone: livePassenger?.phone || payload.passenger.phone || '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await setDoc(doc(db, 'bookings', id), sanitizeForFirestore(newBooking));

    // Create notification for driver
    await createNotification({
      userId: ride.driverId,
      type: 'booking_request',
      title: 'New Booking Request! 🚗',
      body: `${livePassenger.name} requested ${payload.seatsRequested} seat(s) for your ride to ${ride.toLocation.name}`,
      rideId: payload.rideId,
      read: false,
    });

    return newBooking;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('registered as Male') ||
        error.message.includes('reserved exclusively') ||
        error.message.includes('cannot book your own ride') ||
        error.message.includes('already have a ') ||
        error.message.includes('Not enough seats'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function handleBookingDecision(
  bookingId: string,
  decision: 'accepted' | 'declined',
  driverPhone?: string
): Promise<BookingRequest> {
  const path = `bookings/${bookingId}`;
  try {
    // Atomic client-side transaction: prevents two riders from taking the last seat
    const result = await runTransaction(db, async (tx) => {
      const bookingRef = doc(db, 'bookings', bookingId);
      const bSnap = await tx.get(bookingRef);
      if (!bSnap.exists()) throw new Error('Booking not found');
      const booking = bSnap.data() as BookingRequest & { driverId: string };

      if (booking.status !== 'pending') {
        throw new Error(`This booking request is already ${booking.status}.`);
      }

      const rideRef = doc(db, 'rides', booking.rideId);
      const rideSnap = await tx.get(rideRef);
      if (!rideSnap.exists()) throw new Error('Ride not found');
      const ride = rideSnap.data() as Ride;

      const updates: Record<string, any> = {
        status: decision,
        updatedAt: new Date().toISOString(),
      };

      if (decision === 'accepted') {
        const eligibility = getRideBookingEligibility(ride, booking.passenger, ride.driver?.gender);
        if (!eligibility.allowed) {
          throw new Error(eligibility.reason || 'This passenger is not eligible for this ride.');
        }
        if (ride.seatsRemaining < booking.seatsRequested) {
          throw new Error('Not enough seats left on this ride.');
        }
        if (driverPhone && !driverPhone.startsWith('usr_')) {
          updates.driverPhone = driverPhone.slice(0, 20);
        }
        const newSeats = Math.max(0, ride.seatsRemaining - booking.seatsRequested);
        tx.update(rideRef, {
          seatsRemaining: newSeats,
          status: newSeats === 0 ? 'full' : ride.status,
        });
      }

      tx.update(bookingRef, sanitizeForFirestore(updates));
      return {
        updated: { ...booking, ...updates } as BookingRequest,
        ride,
        passengerId: booking.passengerId,
      };
    });

    trackFirestoreWrite(decision === 'accepted' ? 2 : 1, 'bookings');

    // Notify passenger (non-fatal if notification write fails)
    await createNotification({
      userId: result.passengerId,
      type: decision === 'accepted' ? 'booking_accepted' : 'booking_declined',
      title: decision === 'accepted' ? 'Ride Request Accepted!' : 'Ride Request Declined',
      body:
        decision === 'accepted'
          ? `Your booking for ${result.ride.toLocation?.name || 'your ride'} has been confirmed. Contact info and chat are now active!`
          : `Your booking request for ${result.ride.toLocation?.name || 'this ride'} was not accepted by the driver.`,
      rideId: result.ride.id,
      read: false,
    }).catch(() => {});

    return result.updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getRideBookings(
  rideId: string,
  currentUserId?: string
): Promise<{
  ride: Ride;
  pendingRequests: BookingRequest[];
  confirmedPassengers: BookingRequest[];
  declinedRequests: BookingRequest[];
}> {
  const path = 'bookings';
  try {
    const rideSnap = await getDoc(doc(db, 'rides', rideId));
    if (!rideSnap.exists()) throw new Error('Ride not found');
    const ride = rideSnap.data() as Ride;
    const viewerId = currentUserId || auth.currentUser?.uid;
    const bookingsQuery = viewerId === ride.driverId
      ? query(collection(db, 'bookings'), where('rideId', '==', rideId), where('driverId', '==', viewerId))
      : viewerId
      ? query(collection(db, 'bookings'), where('rideId', '==', rideId), where('passengerId', '==', viewerId))
      : query(collection(db, 'bookings'), where('rideId', '==', rideId));
    const snap = await getDocs(bookingsQuery);
    const all = snap.docs.map((d) => d.data() as BookingRequest);
    return {
      ride,
      pendingRequests: all.filter((b) => b.status === 'pending'),
      confirmedPassengers: all.filter((b) => b.status === 'accepted'),
      declinedRequests: all.filter((b) => b.status === 'declined'),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function listenToRideBookings(
  rideId: string,
  callback: (bookings: BookingRequest[]) => void
) {
  const path = 'bookings';
  const uid = auth.currentUser?.uid;
  if (!uid) {
    callback([]);
    return () => {};
  }
  let driverDocs: BookingRequest[] = [];
  let passengerDocs: BookingRequest[] = [];
  const emitMerged = () => {
    const byId = new Map<string, BookingRequest>();
    for (const b of driverDocs) byId.set(b.id, b);
    for (const b of passengerDocs) byId.set(b.id, b);
    callback(Array.from(byId.values()));
  };
  const unsubDriver = onSnapshot(
    query(collection(db, 'bookings'), where('rideId', '==', rideId), where('driverId', '==', uid), limit(30)),
    (snap) => {
      trackFirestoreRead(snap.docs.length || 1, 'bookings');
      driverDocs = snap.docs.map((d) => d.data() as BookingRequest);
      emitMerged();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
  const unsubPassenger = onSnapshot(
    query(collection(db, 'bookings'), where('rideId', '==', rideId), where('passengerId', '==', uid), limit(10)),
    (snap) => {
      trackFirestoreRead(snap.docs.length || 1, 'bookings');
      passengerDocs = snap.docs.map((d) => d.data() as BookingRequest);
      emitMerged();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
  return () => {
    unsubDriver();
    unsubPassenger();
  };
}

export async function getMyRides(userId: string): Promise<{
  driver: { upcoming: Ride[]; past: Ride[] };
  passenger: {
    upcoming: { booking: BookingRequest; ride: Ride }[];
    past: { booking: BookingRequest; ride: Ride }[];
  };
}> {
  if (!auth.currentUser) {
    return {
      driver: { upcoming: [], past: [] },
      passenger: { upcoming: [], past: [] },
    };
  }
  try {
    // 1. Driver rides (bounded)
    const dSnap = await withRetry(
      () => getDocs(query(collection(db, 'rides'), where('driverId', '==', userId), limit(30))),
      { label: 'getMyRides:driver' }
    );
    trackFirestoreRead(dSnap.docs.length || 1, 'rides');
    const driverRides = dSnap.docs.map((d) => d.data() as Ride);

    // 2. Passenger bookings (bounded)
    const pSnap = await withRetry(
      () => getDocs(query(collection(db, 'bookings'), where('passengerId', '==', userId), limit(30))),
      { label: 'getMyRides:passenger' }
    );
    trackFirestoreRead(pSnap.docs.length || 1, 'bookings');
    const passengerBookings = pSnap.docs.map((d) => d.data() as BookingRequest);

    // Fetch rides for passenger bookings
    const passengerPairs: { booking: BookingRequest; ride: Ride }[] = [];
    for (const b of passengerBookings) {
      try {
        const rSnap = await getDoc(doc(db, 'rides', b.rideId));
        if (rSnap.exists()) {
          passengerPairs.push({ booking: b, ride: rSnap.data() as Ride });
        }
      } catch {
        // ignore deleted rides
      }
    }

    const now = Date.now();
    const isUpcomingRide = (r: Ride) => {
      if (r.status === 'completed' || r.status === 'cancelled') return false;
      return new Date(r.departureTime).getTime() >= now - 60 * 60 * 1000;
    };

    return {
      driver: {
        upcoming: driverRides.filter(isUpcomingRide),
        past: driverRides.filter((r) => !isUpcomingRide(r)),
      },
      passenger: {
        upcoming: passengerPairs.filter((p) => isUpcomingRide(p.ride) && p.booking.status !== 'declined' && p.booking.status !== 'cancelled'),
        past: passengerPairs.filter((p) => !isUpcomingRide(p.ride) || p.booking.status === 'declined' || p.booking.status === 'cancelled'),
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'rides+bookings');
  }
}

// ---------------------------------------------------------------------------
// 4. Chat Messages (Firestore path: messages/{messageId})
// ---------------------------------------------------------------------------

export async function sendChatMessage(msg: {
  rideId: string;
  senderId: string;
  senderName: string;
  receiverId: string;
  text: string;
}): Promise<ChatMessage> {
  const id = `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const path = `messages/${id}`;

  try {
    const message: ChatMessage = {
      id,
      rideId: msg.rideId,
      senderId: msg.senderId,
      senderName: msg.senderName,
      receiverId: msg.receiverId,
      text: msg.text.trim(),
      createdAt: new Date().toISOString(),
    };

    await setDoc(doc(db, 'messages', id), sanitizeForFirestore(message));

    // Notify receiver
    await createNotification({
      userId: msg.receiverId,
      type: 'new_message',
      title: `Message from ${msg.senderName}`,
      body: msg.text.length > 50 ? `${msg.text.substring(0, 47)}...` : msg.text,
      rideId: msg.rideId,
      read: false,
    });

    return message;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function listenToRideMessages(
  rideId: string,
  callback: (messages: ChatMessage[]) => void,
  currentUserId?: string
) {
  const path = 'messages';
  const uid = currentUserId || auth.currentUser?.uid;
  if (!uid) {
    callback([]);
    return () => {};
  }

  let sentMsgs: ChatMessage[] = [];
  let receivedMsgs: ChatMessage[] = [];

  const emitMerged = () => {
    const byId = new Map<string, ChatMessage>();
    for (const m of sentMsgs) byId.set(m.id, m);
    for (const m of receivedMsgs) byId.set(m.id, m);
    const merged = Array.from(byId.values()).sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    callback(merged);
  };

  const unsubSent = onSnapshot(
    query(collection(db, 'messages'), where('rideId', '==', rideId), where('senderId', '==', uid), limit(50)),
    (snap) => {
      trackFirestoreRead(snap.docs.length || 1, 'messages');
      sentMsgs = snap.docs.map((d) => d.data() as ChatMessage);
      emitMerged();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );

  const unsubReceived = onSnapshot(
    query(collection(db, 'messages'), where('rideId', '==', rideId), where('receiverId', '==', uid), limit(50)),
    (snap) => {
      trackFirestoreRead(snap.docs.length || 1, 'messages');
      receivedMsgs = snap.docs.map((d) => d.data() as ChatMessage);
      emitMerged();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );

  return () => {
    unsubSent();
    unsubReceived();
  };
}

export async function getMessagesForRide(
  rideId: string,
  currentUserId?: string
): Promise<ChatMessage[]> {
  const uid = currentUserId || auth.currentUser?.uid;
  if (!uid) return [];
  try {
    const [sentSnap, recvSnap] = await Promise.all([
      getDocs(query(collection(db, 'messages'), where('rideId', '==', rideId), where('senderId', '==', uid), limit(50))),
      getDocs(query(collection(db, 'messages'), where('rideId', '==', rideId), where('receiverId', '==', uid), limit(50))),
    ]);
    trackFirestoreRead((sentSnap.docs.length + recvSnap.docs.length) || 1, 'messages');
    const byId = new Map<string, ChatMessage>();
    sentSnap.docs.forEach((d) => {
      const m = d.data() as ChatMessage;
      byId.set(m.id, m);
    });
    recvSnap.docs.forEach((d) => {
      const m = d.data() as ChatMessage;
      byId.set(m.id, m);
    });
    return Array.from(byId.values()).sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'messages');
  }
}

// ---------------------------------------------------------------------------
// 5. Ratings (Firestore path: ratings/{ratingId})
// ---------------------------------------------------------------------------

export async function submitRating(ratingData: {
  rideId: string;
  fromUserId: string;
  toUserId: string;
  stars: number;
  comment?: string;
}): Promise<ReviewRating> {
  // Deterministic ID enforces 1 rating per completed ride per user pair in Firestore rules
  const id = `${ratingData.rideId}_${ratingData.fromUserId}_${ratingData.toUserId}`;
  const path = `ratings/${id}`;

  try {
    const clampedStars = Math.min(5, Math.max(1, Math.round(Number(ratingData.stars) || 5)));
    const payload = {
      id,
      rideId: ratingData.rideId,
      fromUserId: ratingData.fromUserId,
      toUserId: ratingData.toUserId,
      stars: clampedStars,
      comment: (ratingData.comment || '').trim().slice(0, 500),
      createdAt: serverTimestamp(),
    };

    await setDoc(doc(db, 'ratings', id), payload);
    trackFirestoreWrite(1, 'ratings');

    return {
      ...payload,
      createdAt: new Date().toISOString(),
    } as ReviewRating;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function checkRatingStatus(
  rideId: string,
  fromUserId: string,
  toUserId?: string
): Promise<{ hasRated: boolean; ratedUserIds: string[] }> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'ratings'),
        where('rideId', '==', rideId),
        where('fromUserId', '==', fromUserId)
      )
    );
    const ratedUserIds = snap.docs.map((d) => (d.data() as ReviewRating).toUserId);
    const hasRated = toUserId ? ratedUserIds.includes(toUserId) : ratedUserIds.length > 0;
    return { hasRated, ratedUserIds };
  } catch {
    return { hasRated: false, ratedUserIds: [] };
  }
}

export async function getMySubmittedRatings(userId: string): Promise<{ ratedPairs: string[] }> {
  try {
    const snap = await getDocs(query(collection(db, 'ratings'), where('fromUserId', '==', userId)));
    const pairs = snap.docs.map((d) => {
      const r = d.data() as ReviewRating;
      return `${r.rideId}_${r.toUserId}`;
    });
    return { ratedPairs: pairs };
  } catch {
    return { ratedPairs: [] };
  }
}

export async function getUserRatingsData(userId: string): Promise<{
  user: UserProfile | null;
  ratings: ReviewRating[];
}> {
  if (!auth.currentUser) return { user: null, ratings: [] };
  try {
    const user = await getUserProfile(userId);
    const snap = await withRetry(
      () =>
        getDocs(
          query(collection(db, 'ratings'), where('toUserId', '==', userId), limit(30))
        ),
      { label: 'getUserRatingsData' }
    );
    trackFirestoreRead(snap.docs.length || 1, 'ratings');
    const ratings = snap.docs
      .map((d) => {
        const data = d.data() as any;
        return {
          ...data,
          createdAt: toIsoStringSafe(data.createdAt),
        } as ReviewRating;
      })
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
    return { user, ratings };
  } catch {
    return { user: null, ratings: [] };
  }
}

// ---------------------------------------------------------------------------
// 6. Safety Reports, Problem Reports & Blocks
// ---------------------------------------------------------------------------

const PROBLEM_REPORT_COOLDOWN_MS = 60 * 1000;
let lastProblemReportAt = 0;

export async function submitProblemReport(
  reporterId: string,
  description: string
): Promise<SafetyReport> {
  const now = Date.now();
  if (now - lastProblemReportAt < PROBLEM_REPORT_COOLDOWN_MS) {
    const waitSec = Math.ceil((PROBLEM_REPORT_COOLDOWN_MS - (now - lastProblemReportAt)) / 1000);
    throw new Error(`Please wait ${waitSec}s before sending another problem report.`);
  }
  const cleanDesc = description.trim();
  if (cleanDesc.length < 5) {
    throw new Error('Please describe the problem in at least 5 characters.');
  }
  const id = `prob_${now}_${Math.random().toString(36).substring(2, 7)}`;
  const path = `reports/${id}`;
  try {
    const docData = {
      id,
      reporterId,
      category: 'app_problem' as const,
      reason: 'App problem report',
      description: cleanDesc.slice(0, 1000),
      lastErrorCode: (getLastErrorCode() || 'none').slice(0, 80),
      status: 'pending_review' as const,
      createdAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'reports', id), sanitizeForFirestore(docData));
    trackFirestoreWrite(1, 'reports');
    lastProblemReportAt = now;
    return docData as SafetyReport;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function exportCollectionsForAdmin(): Promise<Record<string, any[]>> {
  if (!auth.currentUser || !isAdminEmail(auth.currentUser.email)) {
    throw new Error('Only the administrator can export app data.');
  }
  const names = ['users', 'publicProfiles', 'rides', 'bookings', 'ratings', 'reports'];
  const result: Record<string, any[]> = {};
  for (const name of names) {
    const snap = await getDocs(query(collection(db, name), limit(500)));
    trackFirestoreRead(snap.docs.length || 1, `export:${name}`);
    result[name] = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
  }
  return result;
}

export async function submitSafetyReport(report: {
  reporterId: string;
  reportedUserId?: string;
  rideId?: string;
  reason: string;
  description: string;
}): Promise<SafetyReport> {
  const id = `rep_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const path = `reports/${id}`;
  try {
    const docData: SafetyReport & { category: 'safety' } = {
      id,
      reporterId: report.reporterId,
      reportedUserId: report.reportedUserId || '',
      rideId: report.rideId || '',
      category: 'safety',
      reason: report.reason.slice(0, 200),
      description: report.description.slice(0, 1000),
      status: 'pending_review',
      createdAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'reports', id), sanitizeForFirestore(docData));
    trackFirestoreWrite(1, 'reports');
    return docData;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function blockUser(blockerId: string, blockedUserId: string): Promise<UserBlock> {
  const id = `blk_${blockerId}_${blockedUserId}`;
  const path = `blocks/${id}`;
  try {
    const blk: UserBlock = {
      id,
      blockerId,
      blockedUserId,
      createdAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'blocks', id), sanitizeForFirestore(blk));
    return blk;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function unblockUser(blockId: string): Promise<void> {
  const path = `blocks/${blockId}`;
  try {
    await deleteDoc(doc(db, 'blocks', blockId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function getBlockedUsers(userId: string): Promise<UserBlock[]> {
  try {
    const snap = await getDocs(query(collection(db, 'blocks'), where('blockerId', '==', userId)));
    return snap.docs.map((d) => d.data() as UserBlock);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// 7. Notifications (Firestore path: notifications/{notificationId})
// ---------------------------------------------------------------------------

export async function createNotification(notif: {
  userId: string;
  type: AppNotification['type'];
  title: string;
  body: string;
  rideId?: string;
  read?: boolean;
}): Promise<AppNotification> {
  const id = `notif_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const path = `notifications/${id}`;
  try {
    const item: AppNotification = {
      id,
      userId: notif.userId,
      type: notif.type,
      title: notif.title,
      body: notif.body,
      rideId: notif.rideId || '',
      read: notif.read ?? false,
      createdAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'notifications', id), sanitizeForFirestore(item));
    return item;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function listenToNotifications(
  userId: string,
  callback: (notifs: AppNotification[]) => void
) {
  const path = 'notifications';
  if (!auth.currentUser) {
    callback([]);
    return () => {};
  }
  return onSnapshot(
    query(collection(db, 'notifications'), where('userId', '==', userId), limit(30)),
    (snap) => {
      trackFirestoreRead(snap.docs.length || 1, 'notifications');
      const list = snap.docs
        .map((d) => d.data() as AppNotification)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      callback(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function getNotifications(userId: string): Promise<AppNotification[]> {
  const path = 'notifications';
  if (!auth.currentUser) {
    return [];
  }
  try {
    const snap = await withRetry(
      () => getDocs(query(collection(db, 'notifications'), where('userId', '==', userId), limit(30))),
      { label: 'getNotifications' }
    );
    trackFirestoreRead(snap.docs.length || 1, 'notifications');
    return snap.docs
      .map((d) => d.data() as AppNotification)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function markNotificationAsRead(id: string): Promise<void> {
  const path = `notifications/${id}`;
  try {
    await updateDoc(doc(db, 'notifications', id), { read: true });
    trackFirestoreWrite(1, 'notifications');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function clearAllNotifications(userId: string): Promise<void> {
  try {
    const snap = await getDocs(query(collection(db, 'notifications'), where('userId', '==', userId), limit(50)));
    trackFirestoreRead(snap.docs.length || 1, 'notifications');
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    trackFirestoreWrite(snap.docs.length || 1, 'notifications');
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// 8. One-Time Migration Helper
// ---------------------------------------------------------------------------

export async function checkAndMigrateLocalData(firebaseUid: string, email: string): Promise<UserProfile | null> {
  try {
    // 1. Check if Firestore already has this profile
    const existingFirestoreDoc = await getUserProfile(firebaseUid);
    if (existingFirestoreDoc) {
      // Clean up localStorage user data permanently as required
      localStorage.removeItem('sawaari_saved_user');
      localStorage.removeItem('sawaari_active_user_id');
      localStorage.removeItem('sawaari_user_id');
      localStorage.removeItem('sawaari_otp_verified');
      localStorage.removeItem('sawaari_last_login_email');
      return existingFirestoreDoc;
    }

    // 2. If not in Firestore, check if localStorage holds an existing profile to migrate
    const rawLocal = localStorage.getItem('sawaari_saved_user');
    if (rawLocal) {
      try {
        const parsed = JSON.parse(rawLocal);
        if (parsed && parsed.name && parsed.email) {
          console.log('[Migration] Migrating local profile to permanent Firestore document...');
          const migratedProfile: UserProfile = {
            ...parsed,
            id: firebaseUid,
            email: email.trim().toLowerCase(),
            phoneVerified: false,
            emailVerified: Boolean(auth.currentUser?.emailVerified),
            idVerified: false,
            createdAt: parsed.createdAt || new Date().toISOString(),
          };
          await createUserProfile(migratedProfile);

          // Purge localStorage data completely
          localStorage.removeItem('sawaari_saved_user');
          localStorage.removeItem('sawaari_active_user_id');
          localStorage.removeItem('sawaari_user_id');
          localStorage.removeItem('sawaari_otp_verified');
          localStorage.removeItem('sawaari_last_login_email');
          return migratedProfile;
        }
      } catch (err) {
        console.warn('[Migration] Error parsing local storage profile:', err);
      }
    }

    // Clear stale keys
    localStorage.removeItem('sawaari_saved_user');
    localStorage.removeItem('sawaari_active_user_id');
    localStorage.removeItem('sawaari_user_id');
    localStorage.removeItem('sawaari_otp_verified');

    return null;
  } catch (err) {
    console.error('[Migration] Failed during checkAndMigrateLocalData:', err);
    return null;
  }
}
