import { Gender, Ride, UserProfile } from '../types';

export function normalizeGender(gender?: string | null): Gender | 'unknown' {
  const g = String(gender || '').toLowerCase().trim();
  if (g === 'female') return 'female';
  if (g === 'male') return 'male';
  if (g === 'other') return 'other';
  return 'unknown';
}

export function canPublishFemaleOnly(user?: Pick<UserProfile, 'gender'> | null): boolean {
  return normalizeGender(user?.gender) === 'female';
}

export interface RideBookingEligibility {
  allowed: boolean;
  isFemaleOnlyRide: boolean;
  isFemaleDriver: boolean;
  reason?: string;
  shortLabel?: string;
}

/**
 * Determines whether a passenger is eligible to request or book a ride.
 * - Female-only rides are restricted strictly to female accounts.
 * - Male accounts cannot request or book rides offered by female drivers
 *   (even if the driver forgot to toggle Female-Only).
 */
export function getRideBookingEligibility(
  ride: Pick<Ride, 'femaleOnly' | 'driverId' | 'driver'>,
  passenger?: Pick<UserProfile, 'id' | 'gender'> | null,
  authoritativeDriverGender?: string | null
): RideBookingEligibility {
  const passengerGender = normalizeGender(passenger?.gender);
  const driverGender = normalizeGender(authoritativeDriverGender ?? ride.driver?.gender);
  const isFemaleOnlyRide = Boolean(ride.femaleOnly);
  const isFemaleDriver = driverGender === 'female';

  // Owner viewing their own ride
  if (passenger?.id && ride.driverId === passenger.id) {
    return {
      allowed: true,
      isFemaleOnlyRide,
      isFemaleDriver,
    };
  }

  if (isFemaleOnlyRide && passengerGender !== 'female') {
    return {
      allowed: false,
      isFemaleOnlyRide: true,
      isFemaleDriver,
      shortLabel: 'Female accounts only',
      reason:
        passengerGender === 'male'
          ? 'Your account is registered as Male. Female-only rides can only be requested or booked by verified female students and faculty.'
          : 'This ride is reserved exclusively for verified female students and faculty.',
    };
  }

  if (passengerGender === 'male' && isFemaleDriver) {
    return {
      allowed: false,
      isFemaleOnlyRide,
      isFemaleDriver: true,
      shortLabel: 'Female driver • Restricted',
      reason:
        'Your account is registered as Male. For campus safety, male accounts cannot request or book rides offered by female drivers.',
    };
  }

  return {
    allowed: true,
    isFemaleOnlyRide,
    isFemaleDriver,
  };
}
