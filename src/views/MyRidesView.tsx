import React, { useState, useEffect } from 'react';
import { UserProfile, Ride, BookingRequest } from '../types';
import { api, formatFriendlyErrorMessage } from '../api';
import { RideCard } from '../components/RideCard';
import { VehicleIcon } from '../components/VehicleIcon';
import {
  Car,
  Users,
  Calendar,
  Clock,
  CheckCircle2,
  Clock3,
  XCircle,
  MessageCircle,
  Star,
  ShieldCheck,
  ChevronRight,
  PlusCircle,
  RefreshCw
} from 'lucide-react';

interface MyRidesViewProps {
  currentUser: UserProfile;
  onOpenRideDetails: (rideId: string) => void;
  onOpenManageRide: (rideId: string) => void;
  onOpenChat: (rideId: string, partnerId: string, partnerName: string) => void;
  onOpenRating: (rideId: string, toUserId: string, toUserName: string, toUserRole: string) => void;
  onNavigatePublish: () => void;
}

export const MyRidesView: React.FC<MyRidesViewProps> = ({
  currentUser,
  onOpenRideDetails,
  onOpenManageRide,
  onOpenChat,
  onOpenRating,
  onNavigatePublish,
}) => {
  const [timeFilter, setTimeFilter] = useState<'upcoming' | 'past'>('upcoming');
  const [roleFilter, setRoleFilter] = useState<'driver' | 'passenger'>('driver');
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [ratedPairs, setRatedPairs] = useState<Set<string>>(new Set());
  const [ridesData, setRidesData] = useState<{
    driver: { upcoming: Ride[]; past: Ride[] };
    passenger: {
      upcoming: { booking: BookingRequest; ride: Ride }[];
      past: { booking: BookingRequest; ride: Ride }[];
    };
  } | null>(null);

  const fetchMyRides = async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const [data, ratingStatus] = await Promise.all([
        api.getMyRides(currentUser.id),
        api.getMySubmittedRatings(currentUser.id).catch(() => ({ ratedPairs: [] })),
      ]);
      setRidesData(data);
      if (ratingStatus?.ratedPairs) {
        setRatedPairs(new Set(ratingStatus.ratedPairs));
      }
    } catch (err) {
      setLoadError(formatFriendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMyRides();
  }, [currentUser.id]);

  return (
    <div className="space-y-4 pb-6">
      
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-heading font-extrabold text-lg text-stone-900">
            My Campus Rides
          </h2>
          <p className="text-xs text-stone-500">
            Track trips, passenger approvals, in-app chats, and peer ratings
          </p>
        </div>
        <button
          type="button"
          onClick={fetchMyRides}
          disabled={loading}
          className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-[11px] rounded-xl border border-indigo-200 flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>
      {loadError && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-700 flex items-center justify-between gap-2">
          <span>{loadError}</span>
          <button type="button" onClick={fetchMyRides} className="font-bold underline shrink-0 cursor-pointer">
            Retry
          </button>
        </div>
      )}

      {/* Main Filter: Upcoming vs Past */}
      <div className="grid grid-cols-2 bg-stone-100 p-1 rounded-2xl border border-stone-200">
        <button
          type="button"
          onClick={() => setTimeFilter('upcoming')}
          className={`py-2 text-xs font-bold rounded-xl transition-all cursor-pointer ${
            timeFilter === 'upcoming'
              ? 'bg-white text-stone-900 shadow-xs'
              : 'text-stone-500 hover:text-stone-800'
          }`}
        >
          Upcoming Rides
        </button>
        <button
          type="button"
          onClick={() => setTimeFilter('past')}
          className={`py-2 text-xs font-bold rounded-xl transition-all cursor-pointer ${
            timeFilter === 'past'
              ? 'bg-white text-stone-900 shadow-xs'
              : 'text-stone-500 hover:text-stone-800'
          }`}
        >
          Past Rides
        </button>
      </div>

      {/* Sub Filter: As Driver vs As Passenger */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setRoleFilter('driver')}
          className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
            roleFilter === 'driver'
              ? 'bg-indigo-50 border-indigo-500 text-indigo-800 shadow-2xs'
              : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
          }`}
        >
          <Car className="w-3.5 h-3.5" />
          <span>As Driver</span>
        </button>
        <button
          type="button"
          onClick={() => setRoleFilter('passenger')}
          className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
            roleFilter === 'passenger'
              ? 'bg-indigo-50 border-indigo-500 text-indigo-800 shadow-2xs'
              : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>As Passenger</span>
        </button>
      </div>

      {/* Content Rendering */}
      {loading ? (
        <div className="py-12 text-center">
          <div className="w-8 h-8 border-3 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
          <p className="text-xs text-stone-500">Loading your rides...</p>
        </div>
      ) : roleFilter === 'driver' ? (
        /* AS DRIVER VIEW */
        <div className="space-y-3">
          {(() => {
            const list = timeFilter === 'upcoming' ? ridesData?.driver.upcoming : ridesData?.driver.past;
            if (!list || list.length === 0) {
              return (
                <div className="bg-white rounded-3xl p-8 border border-stone-200 text-center space-y-3 shadow-xs">
                  <div className="w-12 h-12 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto text-xl">
                    🚗
                  </div>
                  <h4 className="font-heading font-bold text-sm text-stone-800">
                    No {timeFilter} rides as driver
                  </h4>
                  <p className="text-xs text-stone-500 max-w-xs mx-auto">
                    Offer empty seats in your bike, scooter, or car to campus peers.
                  </p>
                  <button
                    type="button"
                    onClick={onNavigatePublish}
                    className="py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs"
                  >
                    Publish a Ride
                  </button>
                </div>
              );
            }

            return list.map((ride) => (
              <div
                key={ride.id}
                className="bg-white rounded-3xl p-4 border border-stone-200/90 shadow-xs space-y-3"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-stone-800 bg-stone-100 px-2 py-0.5 rounded-full flex items-center gap-1 border border-stone-200/80 shrink-0">
                      <VehicleIcon type={ride.vehicleType} className="w-3.5 h-3 object-contain" />
                      <span>{ride.vehicleType}</span>
                    </span>
                    <span className="text-[11px] text-stone-500 font-medium truncate tabular-nums">
                      {new Date(ride.departureTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} • {new Date(ride.departureTime).toLocaleDateString()}
                    </span>
                  </div>
                  <span className="text-xs font-bold text-stone-900 font-heading shrink-0 tabular-nums">
                    ₹{ride.pricePerSeat}/seat
                  </span>
                </div>

                {/* Route */}
                <div>
                  <div className="text-xs font-bold text-stone-900">
                    {ride.fromLocation.name} ➔ {ride.toLocation.name}
                  </div>
                  <div className="text-[11px] text-stone-500">
                    {ride.seatsRemaining} of {ride.totalSeats} seats remaining
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 pt-2 border-t border-stone-100">
                  <button
                    type="button"
                    onClick={() => onOpenManageRide(ride.id)}
                    className="flex-1 min-h-[42px] py-2 px-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span>{timeFilter === 'past' ? 'Rate Passengers' : 'Manage Ride'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenRideDetails(ride.id)}
                    className="min-h-[42px] px-3 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold text-xs rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    View Map
                  </button>
                </div>
              </div>
            ));
          })()}
        </div>
      ) : (
        /* AS PASSENGER VIEW */
        <div className="space-y-3">
          {(() => {
            const list = timeFilter === 'upcoming' ? ridesData?.passenger.upcoming : ridesData?.passenger.past;
            if (!list || list.length === 0) {
              return (
                <div className="bg-white rounded-3xl p-8 border border-stone-200 text-center space-y-3 shadow-xs">
                  <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-500 flex items-center justify-center mx-auto text-xl">
                    🎒
                  </div>
                  <h4 className="font-heading font-bold text-sm text-stone-800">
                    No {timeFilter} bookings as passenger
                  </h4>
                  <p className="text-xs text-stone-500 max-w-xs mx-auto">
                    Find and book seats in verified rides between campus and Agra city.
                  </p>
                </div>
              );
            }

            return list.map(({ booking, ride }) => {
              const isAccepted = booking.status === 'accepted';
              const isPending = booking.status === 'pending';
              const isDeclined = booking.status === 'declined';
              const isPast = timeFilter === 'past';

              return (
                <div
                  key={booking.id}
                  className="bg-white rounded-3xl p-4 border border-stone-200/90 shadow-xs space-y-3"
                >
                  {/* Status Banner */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      {isAccepted && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          <span>Accepted</span>
                        </span>
                      )}
                      {isPending && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 flex items-center gap-1">
                          <Clock3 className="w-3 h-3 text-amber-600" />
                          <span>Pending Driver Response</span>
                        </span>
                      )}
                      {isDeclined && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 flex items-center gap-1">
                          <XCircle className="w-3 h-3 text-rose-600" />
                          <span>Declined</span>
                        </span>
                      )}
                      <span className="text-xs text-stone-500">
                        {booking.seatsRequested} seat(s)
                      </span>
                    </div>

                    <div className="text-xs font-bold text-stone-900">
                      ₹{ride.pricePerSeat * booking.seatsRequested}
                    </div>
                  </div>

                  {/* Route & Driver */}
                  <div>
                    <div className="text-xs font-bold text-stone-900">
                      {ride.fromLocation.name} ➔ {ride.toLocation.name}
                    </div>
                    <div className="text-[11px] text-stone-500 mt-0.5 flex items-center gap-1">
                      <span>Driver: {ride.driver.name}</span>
                      <span className="text-amber-600 font-bold">★ {ride.driver.rating.toFixed(1)}</span>
                    </div>
                  </div>

                  {/* Actions: Chat or Rate */}
                  <div className="flex items-center gap-2 pt-1 border-t border-stone-100">
                    {isAccepted && (
                      <button
                        type="button"
                        onClick={() => onOpenChat(ride.id, ride.driverId, ride.driver.name)}
                        className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Chat with Driver</span>
                      </button>
                    )}

                    {isPast && isAccepted && (
                      ratedPairs.has(`${ride.id}_${ride.driverId}`) ? (
                        <div className="flex-1 py-2.5 bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 shadow-2xs">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Rated Driver ⭐</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenRating(ride.id, ride.driverId, ride.driver.name, ride.driver.role)}
                          className="flex-1 py-2.5 bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs rounded-xl shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Star className="w-3.5 h-3.5 fill-white" />
                          <span>Rate Driver</span>
                        </button>
                      )
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenRideDetails(ride.id)}
                      className="px-3 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold text-xs rounded-xl transition-colors cursor-pointer"
                    >
                      Ride Details
                    </button>
                  </div>
                </div>
              );
            });
          })()}
        </div>
      )}

    </div>
  );
};
