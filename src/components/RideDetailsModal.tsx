import React, { useState, useEffect, useRef } from 'react';
import { Ride, UserProfile, BookingRequest } from '../types';
import { LazyInteractiveMap } from './LazyInteractiveMap';
import {
  normalizeLocationPoint,
  getLocationTypeLabel,
  formatDistance,
} from '../services/freeGeoService';
import { api, formatFriendlyErrorMessage } from '../api';
import { getRideBookingEligibility } from '../utils/rideEligibility';
import { VehicleIcon } from './VehicleIcon';
import {
  X,
  ShieldCheck,
  Star,
  Users,
  Clock,
  Calendar,
  Phone,
  MessageCircle,
  AlertTriangle,
  Lock,
  CheckCircle2,
  Clock3,
  XCircle,
  Sparkles,
  Car,
  Bike
} from 'lucide-react';

interface RideDetailsModalProps {
  rideId: string;
  currentUser: UserProfile;
  onClose: () => void;
  onOpenChat: (rideId: string, partnerId: string, partnerName: string) => void;
  onOpenReport: (rideId: string, reportedUserId?: string) => void;
  onOpenRating?: (rideId: string, toUserId: string, toUserName: string, toUserRole: string) => void;
  onManageRide?: (rideId: string) => void;
}

export const RideDetailsModal: React.FC<RideDetailsModalProps> = ({
  rideId,
  currentUser,
  onClose,
  onOpenChat,
  onOpenReport,
  onOpenRating,
  onManageRide,
}) => {
  const [ride, setRide] = useState<Ride | null>(null);
  const [confirmedCount, setConfirmedCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [hasRatedDriver, setHasRatedDriver] = useState<boolean>(false);
  const [bookingLoading, setBookingLoading] = useState<boolean>(false);
  const bookingSubmittingRef = useRef<boolean>(false);
  const [userBooking, setUserBooking] = useState<BookingRequest | null>(null);
  const [requestedSeats, setRequestedSeats] = useState<number>(1);
  const [bookingMessage, setBookingMessage] = useState<string>('');
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [liveDriverGender, setLiveDriverGender] = useState<string | null>(null);

  const fetchDetails = async () => {
    try {
      setLoading(true);
      const data = await api.getRide(rideId);
      setRide(data.ride);
      setConfirmedCount(data.confirmedPassengersCount);

      // Check authoritative driver gender and rating status
      if (data.ride) {
        api.getUser(data.ride.driverId)
          .then((driverProfile) => {
            if (driverProfile?.gender) setLiveDriverGender(driverProfile.gender);
          })
          .catch(() => {});

        api.checkRatingStatus(rideId, currentUser.id, data.ride.driverId)
          .then((res) => setHasRatedDriver(!!res.hasRated))
          .catch(() => {});
      }

      // Check current user's booking status on this ride
      const myRides = await api.getMyRides(currentUser.id);
      const allMyBookings = [
        ...myRides.passenger.upcoming.map((u) => u.booking),
        ...myRides.passenger.past.map((p) => p.booking),
      ];
      const found = allMyBookings.find((b) => b.rideId === rideId);
      if (found) {
        setUserBooking(found);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load ride details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDetails();
  }, [rideId, currentUser.id]);

  const handleRequestBooking = async () => {
    if (!ride || bookingSubmittingRef.current) return;
    const eligibility = getRideBookingEligibility(ride, currentUser, liveDriverGender);
    if (!eligibility.allowed) {
      setError(eligibility.reason || 'You are not eligible to request this ride.');
      return;
    }
    bookingSubmittingRef.current = true;
    try {
      setBookingLoading(true);
      setError(null);
      const bk = await api.requestBooking({
        rideId: ride.id,
        passengerId: currentUser.id,
        passenger: currentUser,
        seatsRequested: requestedSeats,
        message: bookingMessage,
      });
      setUserBooking(bk);
      setActionSuccess('Booking request sent! The driver will be notified to review and accept your request.');
    } catch (err: any) {
      setError(formatFriendlyErrorMessage(err));
    } finally {
      bookingSubmittingRef.current = false;
      setBookingLoading(false);
    }
  };

  if (loading || !ride) {
    return (
      <div className="mobile-fixed-frame inset-y-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl p-6 max-w-xs w-full text-center shadow-xl">
          <div className="w-9 h-9 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm font-semibold text-stone-700">Loading ride details & route map...</p>
        </div>
      </div>
    );
  }

  const isDriver = ride.driverId === currentUser.id;
  const isAccepted = userBooking?.status === 'accepted';
  const isPending = userBooking?.status === 'pending';
  const isDeclined = userBooking?.status === 'declined';
  const isFull = ride.seatsRemaining <= 0;
  const bookingEligibility = getRideBookingEligibility(ride, currentUser, liveDriverGender);

  const departureDate = new Date(ride.departureTime);
  const formattedDate = departureDate.toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const formattedTime = departureDate.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="mobile-fixed-frame inset-y-0 z-50 bg-black/50 backdrop-blur-xs flex items-end justify-center">
      <div className="bg-white rounded-t-3xl w-full shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col border-t border-stone-200 pb-safe">
        <div className="w-10 h-1 bg-stone-300 rounded-full mx-auto mt-2.5 mb-1 shrink-0" />
        {/* Top Header */}
        <div className="px-4 py-3 bg-stone-50 border-b border-stone-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-extrabold uppercase tracking-wider text-indigo-700 bg-indigo-100/90 px-2.5 py-0.5 rounded-full">
              {ride.vehicleType.toUpperCase()}
            </span>
            {ride.femaleOnly && (
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-pink-100 text-pink-700">
                ♀ Female Only
              </span>
            )}
            <span className="text-xs font-semibold text-stone-500">
              ID: {ride.id.slice(0, 8)}
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-stone-200 text-stone-500 hover:text-stone-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 overflow-y-auto space-y-5">

          {/* Interactive Map View with Route Line */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-stone-600 font-semibold px-1">
              <span>Interactive Route Map</span>
              <span className="text-stone-400 text-[11px]">
                {formatDistance(
                  Math.hypot(
                    (normalizeLocationPoint(ride.toLocation).lat - normalizeLocationPoint(ride.fromLocation).lat) * 111320,
                    (normalizeLocationPoint(ride.toLocation).lng - normalizeLocationPoint(ride.fromLocation).lng) * 111320 * Math.cos((normalizeLocationPoint(ride.fromLocation).lat * Math.PI) / 180)
                  )
                )} approx.
              </span>
            </div>
            <LazyInteractiveMap
              fromPoint={normalizeLocationPoint(ride.fromLocation)}
              toPoint={normalizeLocationPoint(ride.toLocation)}
              showAllAgraPins={false}
              showSearchAndFilters={false}
              interactive={true}
              allowCustomPinDrop={false}
              className="h-48 w-full rounded-2xl"
            />
          </div>

          {/* Route Text Breakdown */}
          {(() => {
            const safeFrom = normalizeLocationPoint(ride.fromLocation);
            const safeTo = normalizeLocationPoint(ride.toLocation);
            return (
              <div className="bg-stone-50 rounded-2xl p-4 border border-stone-200/80 space-y-3">
                <div className="flex items-start gap-3">
                  <div className="w-4 h-4 rounded-full bg-emerald-500 ring-4 ring-emerald-100 mt-1 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs text-emerald-700 font-bold uppercase tracking-wider">Pickup Point</span>
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800">
                        {getLocationTypeLabel(safeFrom.type)}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-stone-900">{safeFrom.name}</div>
                    <div className="text-xs text-stone-500">{safeFrom.address || safeFrom.landmark}</div>
                    {safeFrom.note && (
                      <div className="mt-1 text-[11px] font-medium text-indigo-800 bg-indigo-50 border border-indigo-200/70 rounded-lg px-2 py-1">
                        Spot note: {safeFrom.note}
                      </div>
                    )}
                  </div>
                </div>
                <div className="ml-2 pl-4 border-l-2 border-dashed border-stone-300 py-1 text-xs text-stone-400 font-medium">
                  Direct shared route
                </div>
                <div className="flex items-start gap-3">
                  <div className="w-4 h-4 rounded-full bg-indigo-600 ring-4 ring-indigo-100 mt-1 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs text-indigo-700 font-bold uppercase tracking-wider">Dropoff Point</span>
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-800">
                        {getLocationTypeLabel(safeTo.type)}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-stone-900">{safeTo.name}</div>
                    <div className="text-xs text-stone-500">{safeTo.address || safeTo.landmark}</div>
                    {safeTo.note && (
                      <div className="mt-1 text-[11px] font-medium text-indigo-800 bg-indigo-50 border border-indigo-200/70 rounded-lg px-2 py-1">
                        Spot note: {safeTo.note}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Departure Info & Seats Pricing */}
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3.5 bg-amber-50/50 rounded-2xl border border-amber-200/60">
              <div className="text-xs text-stone-500 flex items-center gap-1 mb-1 font-medium">
                <Calendar className="w-3.5 h-3.5 text-amber-600" />
                <span>Departure Time</span>
              </div>
              <div className="text-sm font-bold text-stone-900">{formattedTime}</div>
              <div className="text-xs text-stone-600">{formattedDate}</div>
              {ride.recurringDays && ride.recurringDays.length > 0 && (
                <div className="mt-1 text-[10px] font-semibold text-amber-800 bg-amber-100/70 px-1.5 py-0.5 rounded">
                  Commuter: {ride.recurringDays.join(', ')}
                </div>
              )}
            </div>

            <div className="p-3.5 bg-indigo-50/50 rounded-2xl border border-indigo-200/60">
              <div className="text-xs text-stone-500 flex items-center gap-1 mb-1 font-medium">
                <Users className="w-3.5 h-3.5 text-indigo-600" />
                <span>Seat Price</span>
              </div>
              <div className="text-lg font-heading font-extrabold text-stone-900">
                ₹{ride.pricePerSeat}
              </div>
              <div className="text-xs text-emerald-700 font-semibold">
                {ride.seatsRemaining} of {ride.totalSeats} seats remaining
              </div>
            </div>
          </div>

          {/* Vehicle Info */}
          <div className="bg-white rounded-2xl border border-stone-200 p-3.5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-stone-50 border border-stone-200 p-1 flex items-center justify-center">
                <VehicleIcon type={ride.vehicleType} className="w-full h-full object-contain" />
              </div>
              <div>
                <div className="text-xs text-stone-500 font-medium">Vehicle Details</div>
                <div className="text-sm font-bold text-stone-900 capitalize">
                  {ride.vehicleModel || ride.vehicleType}
                </div>
              </div>
            </div>
            <span className="text-xs font-semibold px-2.5 py-1 bg-stone-100 text-stone-600 rounded-lg">
              Peer Fuel Split
            </span>
          </div>

          {/* Driver Profile Card */}
          <div className="bg-stone-50/90 rounded-2xl p-4 border border-stone-200/80 space-y-3">
            <div className="text-xs font-bold text-stone-500 uppercase tracking-wider">Driver Verified Identity</div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src={ride.driver.avatarUrl}
                  alt={ride.driver.name}
                  className="w-12 h-12 rounded-full object-cover border-2 border-white shadow-xs"
                />
                <div>
                  <div className="flex items-center gap-1.5">
                    {/* Real verified name */}
                    <span className="text-sm font-bold text-stone-900">
                      {ride.driver.name}
                    </span>
                  </div>
                  <div className="text-xs text-stone-600">
                    {ride.driver.role === 'student'
                      ? `${ride.driver.branch} • ${ride.driver.year}`
                      : `Faculty • ${ride.driver.department}`}
                  </div>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                      Email ✓
                    </span>
                    <span className="text-[10px] font-bold text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded">
                      Phone ✓
                    </span>
                    {ride.driver.idVerified && (
                      <span className="text-[10px] font-bold text-purple-700 bg-purple-100 px-1.5 py-0.5 rounded">
                        Gov ID ✓
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Rating */}
              <div className="text-right">
                <div className="flex items-center justify-end gap-1 text-sm font-bold text-amber-600">
                  <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                  <span>{ride.driver.rating.toFixed(1)}</span>
                </div>
                <div className="text-xs text-stone-500">{ride.driver.ratingCount} reviews</div>
                <div className="text-xs text-stone-500">{ride.driver.completedRidesCount} completed rides</div>
              </div>
            </div>

            {/* Phone Visibility Rule: Locked until booking is accepted */}
            <div className="pt-2 border-t border-stone-200/60 flex items-center justify-between text-xs">
              <span className="text-stone-500 flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5" />
                <span>Driver Contact</span>
              </span>
              {isAccepted ? (
                <span className="font-bold text-stone-900 bg-emerald-100/90 text-emerald-800 px-2.5 py-1 rounded-lg">
                  {ride.driver.phone}
                </span>
              ) : isDriver ? (
                <span className="font-medium text-stone-600">Your phone: {ride.driver.phone}</span>
              ) : (
                <span className="text-stone-500 flex items-center gap-1 bg-stone-200/60 px-2.5 py-1 rounded-lg text-[11px]">
                  <Lock className="w-3 h-3 text-stone-400" />
                  <span>Phone unlocked after booking accepted</span>
                </span>
              )}
            </div>
          </div>

          {/* Driver's Note if any */}
          {ride.notes && (
            <div className="p-3 bg-amber-50/60 rounded-xl border border-amber-200/60 text-xs text-stone-700">
              <span className="font-bold text-amber-900">Note from driver: </span>
              {ride.notes}
            </div>
          )}

          {/* Feedback Messages */}
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-medium">
              {error}
            </div>
          )}
          {actionSuccess && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{actionSuccess}</span>
            </div>
          )}

          {/* Booking / Action Flow */}
          <div className="pt-2">
            {isDriver ? (
              <div className="space-y-2">
                <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-2xl text-xs text-indigo-900 flex items-center justify-between">
                  <span className="font-semibold">You published this ride.</span>
                  <span className="font-bold">{ride.seatsRemaining} seats left</span>
                </div>
                {onManageRide && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onManageRide(ride.id);
                    }}
                    className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-heading font-bold rounded-2xl shadow-md transition-colors flex items-center justify-center gap-2"
                  >
                    <span>Open "Manage Ride" Dashboard</span>
                  </button>
                )}
              </div>
            ) : userBooking ? (
              <div className="p-4 rounded-2xl border space-y-3 bg-stone-50 border-stone-200">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-stone-500">
                    Your Booking Status
                  </span>
                  {isAccepted && (
                    <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Accepted & Confirmed</span>
                    </span>
                  )}
                  {isPending && (
                    <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1">
                      <Clock3 className="w-3.5 h-3.5 text-amber-600" />
                      <span>Pending Driver Approval</span>
                    </span>
                  )}
                  {isDeclined && (
                    <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 border border-rose-200 flex items-center gap-1">
                      <XCircle className="w-3.5 h-3.5 text-rose-600" />
                      <span>Declined</span>
                    </span>
                  )}
                </div>

                <p className="text-xs text-stone-600">
                  {isAccepted && 'Great news! The driver approved your ride. You can now chat in-app, view their phone number, and coordinate pickup.'}
                  {isPending && 'The driver has received your booking request. We will notify you the moment they accept or respond.'}
                  {isDeclined && 'The driver was unable to accept this request. Please browse other rides heading that way.'}
                </p>

                {isAccepted && (
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenChat(ride.id, ride.driverId, ride.driver.name)}
                      className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-heading font-bold rounded-xl shadow-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>Open In-App Chat with {ride.driver.name.split(' ')[0]}</span>
                    </button>

                    {(ride.status === 'completed' || new Date(ride.departureTime).getTime() <= Date.now()) && onOpenRating && (
                      hasRatedDriver ? (
                        <div className="w-full py-2.5 bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          <span>You rated this Driver ★</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenRating(ride.id, ride.driverId, ride.driver.name, ride.driver.role)}
                          className="w-full py-2.5 bg-amber-500 hover:bg-amber-600 text-white font-heading font-bold rounded-xl shadow-md transition-colors flex items-center justify-center gap-2 cursor-pointer text-xs"
                        >
                          <Star className="w-4 h-4 fill-white" />
                          <span>Rate {ride.driver.name.split(' ')[0]} (Driver)</span>
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>
            ) : isFull ? (
              <div className="p-4 bg-stone-100 border border-stone-200 rounded-2xl text-center">
                <span className="text-sm font-bold text-stone-700">This ride is currently Full</span>
                <p className="text-xs text-stone-500 mt-1">All seats have been booked. Check upcoming rides or publish your own!</p>
              </div>
            ) : !bookingEligibility.allowed ? (
              <div className="p-4 bg-pink-50 border border-pink-200 rounded-2xl space-y-2 text-center">
                <div className="w-11 h-11 rounded-2xl bg-pink-100 text-pink-700 border border-pink-200 flex items-center justify-center mx-auto">
                  <Lock className="w-5 h-5" />
                </div>
                <div className="text-sm font-heading font-extrabold text-pink-900">
                  {bookingEligibility.isFemaleOnlyRide
                    ? '♀ Female-Only Ride'
                    : 'Booking Restricted for Male Accounts'}
                </div>
                <p className="text-xs text-pink-800 leading-relaxed">
                  {bookingEligibility.reason}
                </p>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-pink-700 bg-pink-100/80 border border-pink-200 px-3 py-1 rounded-full">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Account gender automatically verified ({currentUser.gender})</span>
                </div>
              </div>
            ) : (
              <div className="space-y-3 bg-amber-50/60 p-4 rounded-2xl border border-amber-200/80">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-stone-800">Select seats to request:</span>
                  <div className="flex items-center gap-2">
                    {[1, 2, 3].filter((n) => n <= ride.seatsRemaining).map((num) => (
                      <button
                        key={num}
                        type="button"
                        onClick={() => setRequestedSeats(num)}
                        className={`w-8 h-8 rounded-lg font-bold text-xs transition-all ${
                          requestedSeats === num
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'bg-white text-stone-700 border border-stone-200 hover:bg-stone-50'
                        }`}
                      >
                        {num}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Optional note to {ride.driver.name.split(' ')[0]}:
                  </label>
                  <input
                    type="text"
                    value={bookingMessage}
                    onChange={(e) => setBookingMessage(e.target.value)}
                    placeholder="e.g. Will carry a small backpack, see you near gate"
                    className="w-full px-3 py-2 bg-white rounded-xl border border-stone-200 text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>

                <div className="flex items-center justify-between text-xs font-semibold text-stone-700 pt-1">
                  <span>Total Fuel Contribution:</span>
                  <span className="text-sm font-extrabold text-stone-900 font-heading">
                    ₹{ride.pricePerSeat * requestedSeats}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={bookingLoading}
                  onClick={handleRequestBooking}
                  className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-heading font-bold rounded-2xl shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {bookingLoading ? (
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <>
                      <span>Request to Book ({requestedSeats} seat)</span>
                      <span className="text-indigo-200 text-xs font-normal">→ Driver Approval</span>
                    </>
                  )}
                </button>
                <p className="text-[11px] text-center text-stone-500">
                  No instant charge. Payment is handled mutually via UPI after booking confirmation.
                </p>
              </div>
            )}
          </div>

          {/* Safety Notice & Report Concern */}
          <div className="pt-3 border-t border-stone-200/80 flex items-center justify-between text-xs text-stone-500">
            <span className="flex items-center gap-1">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Sharda Agra Verified Ride</span>
            </span>
            <button
              type="button"
              onClick={() => onOpenReport(ride.id, ride.driverId)}
              className="text-rose-600 hover:text-rose-800 font-medium flex items-center gap-1 hover:underline"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Report this ride</span>
            </button>
          </div>

        </div>
      </div>
    </div>
  );
};
