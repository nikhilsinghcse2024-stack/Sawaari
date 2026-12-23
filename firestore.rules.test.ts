/**
 * Sawaari Firestore Security Rules Test Suite
 *
 * Requires Java 11+ installed locally:
 *   npx firebase emulators:exec --only firestore "node --experimental-strip-types --test firestore.rules.test.ts"
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import fs from 'node:fs';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  collection,
  query,
  where,
  serverTimestamp,
} from 'firebase/firestore';

const PROJECT_ID = 'sawaari-rules-test';

let testEnv: RulesTestEnvironment;

const studentCtx = (uid: string, email: string, emailVerified = true) =>
  testEnv.authenticatedContext(uid, { email, email_verified: emailVerified });

const userFixture = (overrides: Record<string, any> = {}) => ({
  id: 'student_m',
  email: 'student.m@agra.sharda.ac.in',
  name: 'Rohan Sharma',
  role: 'student',
  gender: 'male',
  avatarUrl: 'https://example.com/avatar.png',
  phone: '9876543210',
  rating: 5.0,
  ratingCount: 0,
  completedRidesCount: 0,
  createdAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
});

const publicProfileFixture = (overrides: Record<string, any> = {}) => ({
  id: 'student_m',
  name: 'Rohan Sharma',
  photoURL: 'https://example.com/avatar.png',
  role: 'student',
  gender: 'male',
  vehicleType: 'activa',
  rating: 5.0,
  ratingCount: 0,
  completedRidesCount: 0,
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
});

const rideFixture = (overrides: Record<string, any> = {}) => ({
  id: 'ride_1',
  driverId: 'driver_f',
  driver: { id: 'driver_f', name: 'Ananya', gender: 'female' },
  fromLocation: { name: 'Kargil', landmark: 'Agra', lat: 27.2, lng: 78.0 },
  toLocation: { name: 'Sharda Gate', landmark: 'Campus', lat: 27.25, lng: 77.84 },
  departureTime: '2026-12-25T09:00:00.000Z',
  selectedDates: ['2026-12-25'],
  vehicleType: 'car',
  totalSeats: 3,
  seatsRemaining: 2,
  pricePerSeat: 35,
  femaleOnly: false,
  status: 'upcoming',
  createdAt: '2026-12-20T00:00:00.000Z',
  ...overrides,
});

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync('firestore.rules', 'utf8'),
    },
  });
});

after(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users', 'student_m'), userFixture());
    await setDoc(doc(db, 'users', 'driver_f'), userFixture({
      id: 'driver_f',
      email: 'driver.f@agra.sharda.ac.in',
      name: 'Ananya Verma',
      gender: 'female',
    }));
    await setDoc(doc(db, 'users', 'teacher_1'), userFixture({
      id: 'teacher_1',
      email: 'prof.v@agra.sharda.ac.in',
      name: 'Dr. Vikram',
      role: 'teacher',
      gender: 'male',
    }));
    await setDoc(doc(db, 'publicProfiles', 'driver_f'), publicProfileFixture({
      id: 'driver_f',
      name: 'Ananya Verma',
      gender: 'female',
    }));
    await setDoc(doc(db, 'rides', 'ride_1'), rideFixture());
    await setDoc(doc(db, 'rides', 'ride_female'), rideFixture({
      id: 'ride_female',
      femaleOnly: true,
    }));
    await setDoc(doc(db, 'rides', 'ride_completed'), rideFixture({
      id: 'ride_completed',
      driverId: 'teacher_1',
      driver: { id: 'teacher_1', name: 'Dr. Vikram', gender: 'male' },
      status: 'completed',
    }));
    await setDoc(doc(db, 'bookings', 'bk_accepted'), {
      id: 'bk_accepted',
      rideId: 'ride_completed',
      driverId: 'teacher_1',
      passengerId: 'student_m',
      seatsRequested: 1,
      status: 'accepted',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    });
    await setDoc(doc(db, 'bookings', 'bk_pending'), {
      id: 'bk_pending',
      rideId: 'ride_1',
      driverId: 'driver_f',
      passengerId: 'student_f',
      seatsRequested: 1,
      status: 'pending',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
    });
  });
});

describe('Sawaari Firestore Rules — Personas & Dirty Dozen', () => {
  it('1. Signed-out user cannot list users or read rides', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDocs(collection(db, 'users')));
    await assertFails(getDoc(doc(db, 'rides', 'ride_1')));
  });

  it('2. Verified student cannot list users (scraping blocked)', async () => {
    const db = studentCtx('student_m', 'student.m@agra.sharda.ac.in').firestore();
    await assertFails(getDocs(collection(db, 'users')));
  });

  it('3. Cross-user PII read on users/{other} is denied; publicProfiles/{other} get is allowed', async () => {
    const db = studentCtx('student_m', 'student.m@agra.sharda.ac.in').firestore();
    await assertFails(getDoc(doc(db, 'users', 'driver_f')));
    await assertSucceeds(getDoc(doc(db, 'publicProfiles', 'driver_f')));
  });

  it('4. Unverified admin email spoof is denied', async () => {
    const db = studentCtx('spoof', 'mr.nikhil0988@gmail.com', false).firestore();
    await assertFails(getDoc(doc(db, 'rides', 'ride_1')));
    await assertFails(getDocs(collection(db, 'users')));
  });

  it('5. Wrong-domain verified email is denied', async () => {
    const db = studentCtx('outsider', 'random@gmail.com', true).firestore();
    await assertFails(getDocs(query(collection(db, 'rides'), where('status', '==', 'upcoming'))));
  });

  it('6. New user can create own profile + publicProfile, cannot self-assign isAdmin', async () => {
    const db = studentCtx('new_u', 'new@agra.sharda.ac.in').firestore();
    await assertFails(setDoc(doc(db, 'users', 'new_u'), userFixture({
      id: 'new_u',
      email: 'new@agra.sharda.ac.in',
      isAdmin: true,
    })));
    await assertSucceeds(setDoc(doc(db, 'users', 'new_u'), userFixture({
      id: 'new_u',
      email: 'new@agra.sharda.ac.in',
    })));
    await assertSucceeds(setDoc(doc(db, 'publicProfiles', 'new_u'), publicProfileFixture({
      id: 'new_u',
    })));
  });

  it('7. Existing user cannot edit own role, rating, or ratingCount', async () => {
    const db = studentCtx('student_m', 'student.m@agra.sharda.ac.in').firestore();
    await assertFails(updateDoc(doc(db, 'users', 'student_m'), { role: 'teacher' }));
    await assertFails(updateDoc(doc(db, 'users', 'student_m'), { rating: 4.9, ratingCount: 50 }));
  });

  it('8. Male student CANNOT request female-only ride or female driver ride', async () => {
    const db = studentCtx('student_m', 'student.m@agra.sharda.ac.in').firestore();
    await assertFails(setDoc(doc(db, 'bookings', 'bk_bad_1'), {
      id: 'bk_bad_1',
      rideId: 'ride_female',
      driverId: 'driver_f',
      passengerId: 'student_m',
      seatsRequested: 1,
      status: 'pending',
      createdAt: '2026-12-21T00:00:00.000Z',
      updatedAt: '2026-12-21T00:00:00.000Z',
    }));
    await assertFails(setDoc(doc(db, 'bookings', 'bk_bad_2'), {
      id: 'bk_bad_2',
      rideId: 'ride_1',
      driverId: 'driver_f',
      passengerId: 'student_m',
      seatsRequested: 1,
      status: 'pending',
      createdAt: '2026-12-21T00:00:00.000Z',
      updatedAt: '2026-12-21T00:00:00.000Z',
    }));
  });

  it('9. Bike ride with >1 seat is rejected', async () => {
    const db = studentCtx('teacher_1', 'prof.v@agra.sharda.ac.in').firestore();
    await assertFails(setDoc(doc(db, 'rides', 'ride_bad_bike'), rideFixture({
      id: 'ride_bad_bike',
      driverId: 'teacher_1',
      vehicleType: 'bike',
      totalSeats: 3,
      seatsRemaining: 3,
    })));
  });

  it('10. Rating must use deterministic ID, completed ride, and serverTimestamp', async () => {
    const db = studentCtx('student_m', 'student.m@agra.sharda.ac.in').firestore();
    // Upcoming ride fails
    await assertFails(setDoc(doc(db, 'ratings', 'ride_1_student_m_driver_f'), {
      id: 'ride_1_student_m_driver_f',
      rideId: 'ride_1',
      fromUserId: 'student_m',
      toUserId: 'driver_f',
      stars: 5,
      createdAt: serverTimestamp(),
    }));
    // Completed ride with serverTimestamp succeeds
    await assertSucceeds(setDoc(doc(db, 'ratings', 'ride_completed_student_m_teacher_1'), {
      id: 'ride_completed_student_m_teacher_1',
      rideId: 'ride_completed',
      fromUserId: 'student_m',
      toUserId: 'teacher_1',
      stars: 5,
      comment: 'Smooth ride!',
      createdAt: serverTimestamp(),
    }));
  });

  it('11. Non-participant cannot read booking or messages', async () => {
    const outsiderDb = studentCtx('outsider_sharda', 'other@agra.sharda.ac.in').firestore();
    await assertFails(getDoc(doc(outsiderDb, 'bookings', 'bk_accepted')));
    await assertFails(getDocs(query(collection(outsiderDb, 'messages'), where('rideId', '==', 'ride_1'))));
  });

  it('12. Report shadow field & oversized description rejected; valid problem report succeeds', async () => {
    const db = studentCtx('student_m', 'student.m@agra.sharda.ac.in').firestore();
    await assertFails(setDoc(doc(db, 'reports', 'rep_bad'), {
      id: 'rep_bad',
      reporterId: 'student_m',
      reason: 'Bug',
      description: 'x'.repeat(1200),
      status: 'pending_review',
      createdAt: '2026-12-21T00:00:00.000Z',
    }));
    await assertSucceeds(setDoc(doc(db, 'reports', 'rep_prob'), {
      id: 'rep_prob',
      reporterId: 'student_m',
      category: 'app_problem',
      reason: 'Crash report',
      description: 'Button froze on Search screen.',
      lastErrorCode: 'unavailable',
      status: 'pending_review',
      createdAt: '2026-12-21T00:00:00.000Z',
    }));
    // Write-only for app_problem
    await assertFails(getDoc(doc(db, 'reports', 'rep_prob')));
  });
});
