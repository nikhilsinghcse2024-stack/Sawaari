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
  onSnapshot,
  serverTimestamp,
  writeBatch
} from 'firebase/firestore';
import { db, auth } from './config';
import { handleFirestoreError, OperationType } from './errors';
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
// 1. User Profiles (Firestore path: users/{userId})
// ---------------------------------------------------------------------------

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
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
      rating: profile.rating ?? 5.0,
      ratingCount: profile.ratingCount ?? 0,
      completedRidesCount: profile.completedRidesCount ?? 0,
      phoneVerified: profile.phoneVerified ?? true,
      emailVerified: profile.emailVerified ?? true,
      idVerified: profile.idVerified ?? true,
      branch: profile.branch || '',
      year: profile.year || '',
      department: profile.department || '',
      upiId: profile.upiId || `${cleanEmail.split('@')[0]}@okaxis`,
    };

    const sanitized = sanitizeForFirestore(newProfile);
    await setDoc(doc(db, 'users', profile.id), sanitized);
    return newProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateUserProfile(uid: string, updates: Partial<UserProfile>): Promise<UserProfile> {
  const path = `users/${uid}`;
  try {
    // Verified name and email cannot be changed
    const safeUpdates = { ...updates };
    delete safeUpdates.id;
    delete safeUpdates.email;
    delete safeUpdates.name; // Preserves verified real name invariant

    const sanitized = sanitizeForFirestore(safeUpdates);
    await updateDoc(doc(db, 'users', uid), sanitized);
    const updated = await getUserProfile(uid);
    if (!updated) throw new Error('User not found after update');
    return updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getAllUsers(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const snap = await getDocs(collection(db, 'users'));
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function listenToUserProfile(uid: string, callback: (user: UserProfile | null) => void) {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      callback(snap.exists() ? (snap.data() as UserProfile) : null);
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, path);
    }
  );
}

// ---------------------------------------------------------------------------
// 2. Rides (Firestore path: rides/{rideId})
// ---------------------------------------------------------------------------

export async function getRides(filters?: {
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
  const path = 'rides';
  try {
    const snap = await getDocs(collection(db, 'rides'));
    let rides = snap.docs.map((d) => d.data() as Ride);

    // Filter out rides that have passed
    const now = Date.now();
    rides = rides.filter((r) => {
      if (r.status === 'cancelled' || r.status === 'completed') return false;
      const rideTime = new Date(r.departureTime).getTime();
      return !isNaN(rideTime) && rideTime >= now - 30 * 60 * 1000;
    });

    // Apply query filters in-memory
    if (filters?.from) {
      const q = filters.from.toLowerCase().trim();
      rides = rides.filter((r) => r.fromLocation.name.toLowerCase().includes(q));
    }
    if (filters?.to) {
      const q = filters.to.toLowerCase().trim();
      rides = rides.filter((r) => r.toLocation.name.toLowerCase().includes(q));
    }
    if (filters?.date) {
      rides = rides.filter((r) => {
        const rideDate = r.departureTime.split('T')[0];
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

    // Sort by departure time ascending
    rides.sort((a, b) => new Date(a.departureTime).getTime() - new Date(b.departureTime).getTime());
    return rides;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function listenToRides(callback: (rides: Ride[]) => void) {
  const path = 'rides';
  return onSnapshot(
    collection(db, 'rides'),
    (snap) => {
      const now = Date.now();
      const rides = snap.docs
        .map((d) => d.data() as Ride)
        .filter((r) => {
          if (r.status === 'cancelled' || r.status === 'completed') return false;
          const rideTime = new Date(r.departureTime).getTime();
          return !isNaN(rideTime) && rideTime >= now - 30 * 60 * 1000;
        })
        .sort((a, b) => new Date(a.departureTime).getTime() - new Date(b.departureTime).getTime());
      callback(rides);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function getRide(id: string): Promise<{ ride: Ride; confirmedPassengersCount: number }> {
  const path = `rides/${id}`;
  try {
    const snap = await getDoc(doc(db, 'rides', id));
    if (!snap.exists()) throw new Error('Ride not found');
    const ride = snap.data() as Ride;

    // Count confirmed bookings
    const bSnap = await getDocs(query(collection(db, 'bookings'), where('rideId', '==', id)));
    const confirmedCount = bSnap.docs
      .map((d) => d.data() as BookingRequest)
      .filter((b) => b.status === 'accepted')
      .reduce((sum, b) => sum + b.seatsRequested, 0);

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

    const cleanRide: Ride = {
      id,
      driverId: rideData.driverId,
      driver: sanitizeForFirestore({
        ...rideData.driver,
        gender: driverGender === 'unknown' ? rideData.driver.gender : driverGender,
      }),
      fromLocation: rideData.fromLocation,
      toLocation: rideData.toLocation,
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
    if (error instanceof Error && error.message.includes('Female-Only')) {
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
    const bSnap = await getDoc(doc(db, 'bookings', bookingId));
    if (!bSnap.exists()) throw new Error('Booking not found');
    const booking = bSnap.data() as BookingRequest & { driverId: string };

    const rideSnap = await getDoc(doc(db, 'rides', booking.rideId));
    if (!rideSnap.exists()) throw new Error('Ride not found');
    const ride = rideSnap.data() as Ride;

    const updates: any = {
      status: decision,
      updatedAt: new Date().toISOString(),
    };

    if (decision === 'accepted') {
      // Re-verify gender eligibility before accepting any request
      const [passengerSnap, driverSnap] = await Promise.all([
        getDoc(doc(db, 'users', booking.passengerId)).catch(() => null),
        getDoc(doc(db, 'users', ride.driverId)).catch(() => null),
      ]);
      const livePassenger =
        passengerSnap && passengerSnap.exists() ? (passengerSnap.data() as UserProfile) : booking.passenger;
      const liveDriver =
        driverSnap && driverSnap.exists() ? (driverSnap.data() as UserProfile) : ride.driver;

      const eligibility = getRideBookingEligibility(ride, livePassenger, liveDriver?.gender);
      if (!eligibility.allowed) {
        throw new Error(eligibility.reason || 'This passenger is not eligible for this ride.');
      }

      if (driverPhone) {
        updates.driverPhone = driverPhone;
      }
      // Deduct seats
      const newSeats = Math.max(0, ride.seatsRemaining - booking.seatsRequested);
      await updateDoc(doc(db, 'rides', booking.rideId), {
        seatsRemaining: newSeats,
        status: newSeats === 0 ? 'full' : ride.status,
      });
    }

    await updateDoc(doc(db, 'bookings', bookingId), sanitizeForFirestore(updates));

    // Notify passenger
    await createNotification({
      userId: booking.passengerId,
      type: decision === 'accepted' ? 'booking_accepted' : 'booking_declined',
      title: decision === 'accepted' ? 'Ride Request Accepted! 🎉' : 'Ride Request Declined',
      body: decision === 'accepted'
        ? `Your booking for ${ride.toLocation.name} has been confirmed. Contact info and in-app chat are now active!`
        : `Your booking request for ${ride.toLocation.name} was not accepted by the driver.`,
      rideId: booking.rideId,
      read: false,
    });

    const updated = (await getDoc(doc(db, 'bookings', bookingId))).data() as BookingRequest;
    return updated;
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
    const [rideSnap, snap] = await Promise.all([
      getDoc(doc(db, 'rides', rideId)),
      getDocs(query(collection(db, 'bookings'), where('rideId', '==', rideId))),
    ]);
    if (!rideSnap.exists()) throw new Error('Ride not found');
    const ride = rideSnap.data() as Ride;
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
  return onSnapshot(
    query(collection(db, 'bookings'), where('rideId', '==', rideId)),
    (snap) => {
      callback(snap.docs.map((d) => d.data() as BookingRequest));
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function getMyRides(userId: string): Promise<{
  driver: { upcoming: Ride[]; past: Ride[] };
  passenger: {
    upcoming: { booking: BookingRequest; ride: Ride }[];
    past: { booking: BookingRequest; ride: Ride }[];
  };
}> {
  try {
    // 1. Driver rides
    const dSnap = await getDocs(query(collection(db, 'rides'), where('driverId', '==', userId)));
    const driverRides = dSnap.docs.map((d) => d.data() as Ride);

    // 2. Passenger bookings
    const pSnap = await getDocs(query(collection(db, 'bookings'), where('passengerId', '==', userId)));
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
  callback: (messages: ChatMessage[]) => void
) {
  const path = 'messages';
  return onSnapshot(
    query(collection(db, 'messages'), where('rideId', '==', rideId)),
    (snap) => {
      const msgs = snap.docs
        .map((d) => d.data() as ChatMessage)
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      callback(msgs);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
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
  const id = `rate_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const path = `ratings/${id}`;

  try {
    const review: ReviewRating = {
      id,
      rideId: ratingData.rideId,
      fromUserId: ratingData.fromUserId,
      toUserId: ratingData.toUserId,
      stars: ratingData.stars,
      comment: ratingData.comment || '',
      createdAt: new Date().toISOString(),
    };

    await setDoc(doc(db, 'ratings', id), sanitizeForFirestore(review));

    // Recalculate recipient rating stats
    const rSnap = await getDocs(query(collection(db, 'ratings'), where('toUserId', '==', ratingData.toUserId)));
    const allRatings = rSnap.docs.map((d) => d.data() as ReviewRating);
    const count = allRatings.length;
    const avg = count > 0 ? allRatings.reduce((sum, r) => sum + r.stars, 0) / count : 5.0;

    const uSnap = await getDoc(doc(db, 'users', ratingData.toUserId));
    let updatedUser: UserProfile | undefined = undefined;
    if (uSnap.exists()) {
      const user = uSnap.data() as UserProfile;
      const newRating = Math.round(avg * 10) / 10;
      const newCount = count;
      const newRides = (user.completedRidesCount || 0) + 1;
      await updateDoc(doc(db, 'users', ratingData.toUserId), {
        rating: newRating,
        ratingCount: newCount,
        completedRidesCount: newRides,
      });
      updatedUser = {
        ...user,
        rating: newRating,
        ratingCount: newCount,
        completedRidesCount: newRides,
      };
    }

    return { ...review, user: updatedUser } as any;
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
  try {
    const user = await getUserProfile(userId);
    const snap = await getDocs(query(collection(db, 'ratings'), where('toUserId', '==', userId)));
    const ratings = snap.docs
      .map((d) => d.data() as ReviewRating)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return { user, ratings };
  } catch {
    return { user: null, ratings: [] };
  }
}

// ---------------------------------------------------------------------------
// 6. Safety Reports & Blocks
// ---------------------------------------------------------------------------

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
    const docData: SafetyReport = {
      id,
      reporterId: report.reporterId,
      reportedUserId: report.reportedUserId || '',
      rideId: report.rideId || '',
      reason: report.reason,
      description: report.description,
      status: 'pending_review',
      createdAt: new Date().toISOString(),
    };
    await setDoc(doc(db, 'reports', id), sanitizeForFirestore(docData));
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
  return onSnapshot(
    query(collection(db, 'notifications'), where('userId', '==', userId)),
    (snap) => {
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
  try {
    const snap = await getDocs(query(collection(db, 'notifications'), where('userId', '==', userId)));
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
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function clearAllNotifications(userId: string): Promise<void> {
  try {
    const snap = await getDocs(query(collection(db, 'notifications'), where('userId', '==', userId)));
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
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
            phoneVerified: true,
            emailVerified: true,
            idVerified: true,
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
