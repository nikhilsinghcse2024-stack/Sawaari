import React, { useEffect } from 'react';
import { Ride, UserProfile } from '../types';
import { VehicleIcon } from './VehicleIcon';
import { playNotificationChime } from '../utils/browserNotifications';
import {
  CheckCircle2,
  X,
  MessageCircle,
  MapPin,
  Clock,
  Phone,
  ShieldCheck,
  Star,
  Sparkles,
  ArrowRight,
  Navigation
} from 'lucide-react';

interface RideAcceptedPopupProps {
  ride: Ride;
  driver: UserProfile;
  seatsBooked?: number;
  onClose: () => void;
  onOpenChat: (rideId: string, driverId: string, driverName: string) => void;
  onOpenRideDetails: (rideId: string) => void;
}

export const RideAcceptedPopup: React.FC<RideAcceptedPopupProps> = ({
  ride,
  driver,
  seatsBooked = 1,
  onClose,
  onOpenChat,
  onOpenRideDetails,
}) => {
  useEffect(() => {
    // Play upbeat acceptance chime
    playNotificationChime('accept');
  }, []);

  const formatDeparture = (iso: string) => {
    try {
      const d = new Date(iso);
      const isToday = new Date().toDateString() === d.toDateString();
      const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return isToday ? `Today at ${timeStr}` : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${timeStr}`;
    } catch {
      return iso;
    }
  };

  return (
    <div
      id="ride-accepted-popup-overlay"
      className="mobile-fixed-frame inset-y-0 z-50 flex items-center justify-center p-3.5 bg-stone-900/70 backdrop-blur-sm overflow-y-auto"
    >
      <div
        id="ride-accepted-popup-card"
        className="bg-white rounded-3xl w-full shadow-2xl border border-emerald-100 overflow-hidden relative max-h-[90dvh] flex flex-col"
      >
        {/* Top Celebration Banner */}
        <div className="bg-gradient-to-r from-emerald-600 via-emerald-700 to-teal-800 text-white p-5 pt-6 relative shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notification"
            className="absolute top-4 right-4 p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white/90 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center border border-white/30 shadow-inner shrink-0">
              <Sparkles className="w-6 h-6 text-amber-300 fill-amber-300" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/40 border border-emerald-400/40 text-[10px] font-extrabold uppercase tracking-wider text-emerald-100">
                <CheckCircle2 className="w-3 h-3 text-emerald-200" />
                <span>Confirmed & Locked In</span>
              </div>
              <h3 className="font-heading text-lg font-black text-white mt-1 leading-tight">
                Ride Request Accepted!
              </h3>
            </div>
          </div>
          <p className="text-xs text-emerald-100/90 mt-2 font-medium leading-relaxed">
            Great news! {driver.name.split(' ')[0]} approved your booking request. In-app chat & driver direct contact are now unlocked.
          </p>
        </div>

        {/* Content Body */}
        <div className="p-4 space-y-3.5 overflow-y-auto">
          {/* Driver Profile Card */}
          <div className="p-3.5 bg-stone-50 rounded-2xl border border-stone-200/80 flex items-center gap-3.5">
            <div className="relative shrink-0">
              <img
                src={driver.avatarUrl}
                alt={driver.name}
                className="w-13 h-13 rounded-2xl object-cover border-2 border-white shadow-xs"
              />
              <div className="absolute -bottom-1 -right-1 p-0.5 bg-emerald-600 rounded-full border border-white text-white">
                <ShieldCheck className="w-3 h-3" />
              </div>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-stone-900 text-sm truncate">{driver.name}</span>
                <span className="px-1.5 py-0.5 bg-emerald-100 text-emerald-800 text-[10px] font-bold rounded-md uppercase">
                  Driver
                </span>
              </div>

              <div className="text-xs text-stone-500 truncate mt-0.5">
                {driver.role === 'student' ? driver.branch : driver.department}
              </div>

              <div className="flex items-center gap-3 mt-1.5 text-xs">
                <div className="flex items-center gap-1 text-amber-600 font-bold">
                  <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                  <span>{driver.rating?.toFixed(1) || '5.0'}</span>
                </div>
                <span className="text-stone-300">•</span>
                <a
                  href={`tel:${driver.phone}`}
                  className="flex items-center gap-1 text-emerald-700 hover:text-emerald-800 font-bold hover:underline"
                >
                  <Phone className="w-3 h-3" />
                  <span>{driver.phone}</span>
                </a>
              </div>
            </div>
          </div>

          {/* Ride Route & Vehicle Brief */}
          <div className="p-4 bg-emerald-50/40 rounded-2xl border border-emerald-200/70 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-white rounded-xl shadow-2xs border border-emerald-100 text-emerald-700">
                  <VehicleIcon type={ride.vehicleType} className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-stone-900 capitalize">
                    {ride.vehicleModel || `${ride.vehicleType}`}
                  </div>
                  <div className="text-[11px] text-stone-500">
                    {seatsBooked} seat(s) reserved
                  </div>
                </div>
              </div>

              <div className="text-right">
                <div className="text-xs font-bold text-emerald-800 flex items-center gap-1 justify-end">
                  <Clock className="w-3 h-3 text-emerald-600" />
                  <span>{formatDeparture(ride.departureTime)}</span>
                </div>
                <div className="text-[11px] text-stone-500 mt-0.5">
                  ₹{ride.pricePerSeat * seatsBooked} total split
                </div>
              </div>
            </div>

            {/* Route path */}
            <div className="pt-2 border-t border-emerald-100 space-y-1.5">
              <div className="flex items-center gap-2 text-xs">
                <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0"></span>
                <span className="text-stone-500 shrink-0">Pickup:</span>
                <span className="font-semibold text-stone-800 truncate">{ride.fromLocation.name}</span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0"></span>
                <span className="text-stone-500 shrink-0">Drop:</span>
                <span className="font-semibold text-stone-800 truncate">{ride.toLocation.name}</span>
              </div>
            </div>
          </div>

          {/* Action CTAs */}
          <div className="space-y-2 pt-1">
            <button
              id="accepted-popup-open-chat-btn"
              type="button"
              onClick={() => {
                onClose();
                onOpenChat(ride.id, driver.id, driver.name);
              }}
              className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-heading font-bold rounded-2xl shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer text-sm"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Open In-App Chat with {driver.name.split(' ')[0]}</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                id="accepted-popup-view-ride-btn"
                type="button"
                onClick={() => {
                  onClose();
                  onOpenRideDetails(ride.id);
                }}
                className="py-2.5 px-3 bg-stone-100 hover:bg-stone-200 text-stone-800 font-bold text-xs rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Navigation className="w-3.5 h-3.5 text-stone-600" />
                <span>View Route Map</span>
              </button>

              <button
                id="accepted-popup-dismiss-btn"
                type="button"
                onClick={onClose}
                className="py-2.5 px-3 bg-stone-100 hover:bg-stone-200 text-stone-600 font-bold text-xs rounded-xl transition-colors cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
