import React, { useState, useEffect } from 'react';
import { Ride, BookingRequest, UserProfile } from '../types';
import { api, formatFriendlyErrorMessage } from '../api';
import {
  X,
  Users,
  Check,
  XCircle,
  Phone,
  MessageCircle,
  Clock,
  Star,
  ShieldCheck,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';

interface ManageRideModalProps {
  rideId: string;
  driverUser: UserProfile;
  onClose: () => void;
  onOpenChat: (rideId: string, partnerId: string, partnerName: string) => void;
  onOpenRating?: (rideId: string, toUserId: string, toUserName: string, toUserRole: string) => void;
  onRideCompleted: (ride: Ride) => void;
}

export const ManageRideModal: React.FC<ManageRideModalProps> = ({
  rideId,
  driverUser,
  onClose,
  onOpenChat,
  onOpenRating,
  onRideCompleted,
}) => {
  const [data, setData] = useState<{
    ride: Ride;
    pendingRequests: BookingRequest[];
    confirmedPassengers: BookingRequest[];
    declinedRequests: BookingRequest[];
  } | null>(null);

  const [ratedUserIds, setRatedUserIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);
      const [res, ratingStatus] = await Promise.all([
        api.getRideBookings(rideId, driverUser.id),
        api.checkRatingStatus(rideId, driverUser.id).catch(() => ({ ratedUserIds: [] })),
      ]);
      setData(res);
      if (ratingStatus?.ratedUserIds) {
        setRatedUserIds(ratingStatus.ratedUserIds);
      }
    } catch (err: any) {
      setError(formatFriendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [rideId, driverUser.id]);

  const handleDecision = async (bookingId: string, decision: 'accepted' | 'declined') => {
    try {
      setActionLoading(bookingId);
      setError(null);
      const res = await api.respondToBooking(bookingId, decision, driverUser.id);
      setSuccessMsg(
        decision === 'accepted'
          ? `Booking accepted! The student has been notified and moved to your Confirmed Passengers list.`
          : `Booking declined. The seat has been freed for others.`
      );
      await loadData();
    } catch (err: any) {
      setError(formatFriendlyErrorMessage(err));
    } finally {
      setActionLoading(null);
    }
  };

  const handleMarkCompleted = async () => {
    if (!data?.ride) return;
    try {
      setActionLoading('complete');
      const updated = await api.updateRideStatus(data.ride.id, 'completed', driverUser.id);
      setSuccessMsg('Ride marked as Completed! Rating prompts have been sent to you and all confirmed passengers.');
      onRideCompleted(updated);
      await loadData();
    } catch (err: any) {
      setError(formatFriendlyErrorMessage(err));
    } finally {
      setActionLoading(null);
    }
  };

  if (loading || !data) {
    return (
      <div className="mobile-fixed-frame inset-y-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl p-6 max-w-xs w-full text-center shadow-xl">
          <div className="w-9 h-9 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm font-semibold text-stone-700">Loading booking dashboard...</p>
        </div>
      </div>
    );
  }

  const { ride, pendingRequests, confirmedPassengers, declinedRequests } = data;

  return (
    <div className="mobile-fixed-frame inset-y-0 z-50 bg-black/50 backdrop-blur-xs flex items-end justify-center">
      <div className="bg-white rounded-t-3xl w-full shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col border-t border-stone-200 pb-safe">
        <div className="w-10 h-1 bg-stone-300 rounded-full mx-auto mt-2.5 mb-1 shrink-0" />
        {/* Header */}
        <div className="px-4 py-3 bg-indigo-50 border-b border-indigo-100 flex items-center justify-between shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-indigo-700 bg-indigo-100 px-2 py-0.5 rounded-full uppercase tracking-wider">
                Driver Manage Ride
              </span>
              <span className="text-xs font-semibold text-stone-500">
                {ride.seatsRemaining} of {ride.totalSeats} seats left
              </span>
            </div>
            <h3 className="font-heading font-bold text-base text-stone-900 mt-1">
              {ride.fromLocation.name.split('-')[0].trim()} ➔ {ride.toLocation.name.split('-')[0].trim()}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-stone-200 text-stone-500 hover:text-stone-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto space-y-6">

          {/* Feedback */}
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {successMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Ride Status Card */}
          <div className="bg-stone-50 rounded-2xl p-4 border border-stone-200/80 flex items-center justify-between">
            <div>
              <div className="text-xs text-stone-500 font-medium">Current Status</div>
              <div className="text-sm font-bold capitalize text-stone-900 flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${ride.status === 'completed' ? 'bg-emerald-500' : ride.status === 'full' ? 'bg-amber-500' : 'bg-blue-500'}`} />
                {ride.status}
              </div>
            </div>
            {ride.status !== 'completed' && (
              <button
                type="button"
                onClick={handleMarkCompleted}
                disabled={actionLoading === 'complete'}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs transition-colors flex items-center gap-1.5"
              >
                {actionLoading === 'complete' ? (
                  <span>Updating...</span>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Mark Ride Completed</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* 1. Pending Booking Requests Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-amber-700 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                <span>Pending Requests ({pendingRequests.length})</span>
              </h4>
              <span className="text-[11px] text-stone-500">Requires your approval</span>
            </div>

            {pendingRequests.length === 0 ? (
              <div className="p-4 bg-stone-50/70 border border-stone-200/70 rounded-2xl text-center text-xs text-stone-500">
                No pending requests right now. New booking requests will appear here instantly.
              </div>
            ) : (
              <div className="space-y-3">
                {pendingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-4 bg-white rounded-2xl border-2 border-amber-200/80 shadow-xs space-y-3"
                  >
                    {/* Passenger Profile */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <img
                          src={req.passenger.avatarUrl}
                          alt={req.passenger.name}
                          className="w-11 h-11 rounded-full object-cover border-2 border-white shadow-xs"
                        />
                        <div>
                          {/* Real verified name */}
                          <div className="text-sm font-bold text-stone-900 flex items-center gap-1">
                            <span>{req.passenger.name}</span>
                            <span className="text-[10px] text-emerald-700 bg-emerald-100 font-bold px-1 rounded">
                              ✓ Verified
                            </span>
                          </div>
                          <div className="text-xs text-stone-500">
                            {req.passenger.role === 'student'
                              ? `${req.passenger.branch} • ${req.passenger.year}`
                              : `Faculty • ${req.passenger.department}`}
                          </div>
                          <div className="flex items-center gap-1 text-xs font-bold text-amber-600 mt-0.5">
                            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                            <span>{req.passenger.rating.toFixed(1)}</span>
                            <span className="text-stone-400 font-normal text-[11px]">
                              ({req.passenger.completedRidesCount} rides)
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Seats requested */}
                      <span className="text-xs font-bold px-2.5 py-1 bg-amber-100 text-amber-900 rounded-lg shrink-0">
                        {req.seatsRequested} {req.seatsRequested === 1 ? 'seat' : 'seats'}
                      </span>
                    </div>

                    {/* Passenger's optional message */}
                    {req.message && (
                      <div className="p-2.5 bg-stone-50 rounded-xl text-xs text-stone-600 italic border border-stone-100">
                        "{req.message}"
                      </div>
                    )}

                    {/* Action Buttons: Accept / Decline */}
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={actionLoading === req.id || ride.seatsRemaining < req.seatsRequested}
                        onClick={() => handleDecision(req.id, 'accepted')}
                        className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Accept Request</span>
                      </button>

                      <button
                        type="button"
                        disabled={actionLoading === req.id}
                        onClick={() => handleDecision(req.id, 'declined')}
                        className="px-4 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold rounded-xl border border-rose-200 transition-colors flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Decline</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 2. Confirmed Passengers List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span>Confirmed Passengers ({confirmedPassengers.length})</span>
              </h4>
              <span className="text-[11px] text-stone-500">Phone numbers revealed</span>
            </div>

            {confirmedPassengers.length === 0 ? (
              <div className="p-4 bg-stone-50/70 border border-stone-200/70 rounded-2xl text-center text-xs text-stone-500">
                No confirmed passengers yet. Accept requests above to lock seats and coordinate.
              </div>
            ) : (
              <div className="space-y-2.5">
                {confirmedPassengers.map((b) => (
                  <div
                    key={b.id}
                    className="p-3.5 bg-emerald-50/40 rounded-2xl border border-emerald-200/80 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={b.passenger.avatarUrl}
                        alt={b.passenger.name}
                        className="w-10 h-10 rounded-full object-cover border-2 border-white shadow-xs shrink-0"
                      />
                      <div className="min-w-0">
                        {/* Real verified name */}
                        <div className="text-xs font-bold text-stone-900 truncate">
                          {b.passenger.name}
                        </div>
                        {/* Phone visible after acceptance */}
                        <div className="text-xs font-semibold text-emerald-800 flex items-center gap-1 mt-0.5">
                          <Phone className="w-3 h-3" />
                          <span>{b.passenger.phone}</span>
                        </div>
                        <div className="text-[11px] text-stone-500">
                          {b.passenger.role === 'student' ? b.passenger.branch : b.passenger.department} • {b.seatsRequested} seat(s)
                        </div>
                      </div>
                    </div>

                    {/* Actions: Chat and Rate */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {(ride.status === 'completed' || new Date(ride.departureTime).getTime() <= Date.now()) && onOpenRating && (
                        ratedUserIds.includes(b.passengerId) ? (
                          <span className="px-2 py-1.5 bg-emerald-100 text-emerald-800 text-[11px] font-bold rounded-lg flex items-center gap-1">
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span>Rated ⭐</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenRating(ride.id, b.passengerId, b.passenger.name, b.passenger.role)}
                            className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl shadow-xs transition-colors flex items-center gap-1 cursor-pointer"
                          >
                            <Star className="w-3 h-3 fill-white" />
                            <span>Rate</span>
                          </button>
                        )
                      )}

                      {/* Chat Button */}
                      <button
                        type="button"
                        onClick={() => onOpenChat(ride.id, b.passengerId, b.passenger.name)}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs transition-colors flex items-center gap-1 cursor-pointer"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Chat</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 3. Declined Requests History */}
          {declinedRequests.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-stone-200">
              <h5 className="text-[11px] font-bold uppercase tracking-wider text-stone-400">
                Declined Requests ({declinedRequests.length})
              </h5>
              <div className="space-y-1.5">
                {declinedRequests.map((d) => (
                  <div key={d.id} className="text-xs text-stone-500 flex items-center justify-between py-1">
                    <span>{d.passenger.name}</span>
                    <span className="text-[10px] text-rose-600 font-semibold bg-rose-50 px-1.5 py-0.5 rounded">
                      Declined
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
};
