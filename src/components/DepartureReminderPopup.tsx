import React, { useEffect, useState } from 'react';
import { Ride, UserProfile } from '../types';
import { VehicleIcon } from './VehicleIcon';
import { playNotificationChime } from '../utils/browserNotifications';
import {
  Clock,
  X,
  MapPin,
  MessageCircle,
  Navigation,
  AlertCircle,
  BellRing,
  ShieldCheck,
  Check
} from 'lucide-react';

interface DepartureReminderPopupProps {
  ride: Ride;
  currentUser: UserProfile;
  onClose: () => void;
  onOpenRideDetails: (rideId: string) => void;
  onOpenChat?: (rideId: string, partnerId: string, partnerName: string) => void;
}

export const DepartureReminderPopup: React.FC<DepartureReminderPopupProps> = ({
  ride,
  currentUser,
  onClose,
  onOpenRideDetails,
  onOpenChat,
}) => {
  const isDriver = ride.driverId === currentUser.id;
  const [minutesLeft, setMinutesLeft] = useState<number>(15);

  useEffect(() => {
    // Play dual gentle attention chime
    playNotificationChime('reminder');

    const updateMinutes = () => {
      const depMs = new Date(ride.departureTime).getTime();
      const diffMin = Math.max(1, Math.round((depMs - Date.now()) / 60000));
      setMinutesLeft(diffMin);
    };

    updateMinutes();
    const timer = setInterval(updateMinutes, 15000);
    return () => clearInterval(timer);
  }, [ride.departureTime]);

  const departureTimeFormatted = new Date(ride.departureTime).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div
      id="departure-reminder-overlay"
      className="mobile-fixed-frame inset-y-0 z-50 flex items-center justify-center p-3.5 bg-stone-950/75 backdrop-blur-sm overflow-y-auto"
    >
      <div
        id="departure-reminder-card"
        className="bg-white rounded-3xl w-full shadow-2xl border border-amber-200 overflow-hidden relative max-h-[90dvh] flex flex-col"
      >
        {/* Header with High-Contrast Amber / Indigo Theme */}
        <div className="bg-gradient-to-r from-amber-600 via-orange-600 to-amber-700 text-white p-5 pt-6 relative shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Dismiss departure alert"
            className="absolute top-4 right-4 p-1.5 rounded-full bg-black/15 hover:bg-black/25 text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center border border-white/30 shrink-0 shadow-inner">
              <BellRing className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-black/20 text-[10px] font-extrabold uppercase tracking-wider text-amber-100">
                <Clock className="w-3 h-3" />
                <span>15-Min Departure Alert</span>
              </div>
              <h3 className="font-heading text-lg font-black text-white mt-1 leading-tight">
                Ride Departs in ~{minutesLeft} min!
              </h3>
            </div>
          </div>

          <p className="text-xs text-amber-100 mt-2 leading-relaxed">
            {isDriver
              ? `Your scheduled ride departs at ${departureTimeFormatted}. Please check in at your pickup point.`
              : `Your ride with ${ride.driver.name.split(' ')[0]} departs at ${departureTimeFormatted}. Start heading towards pickup!`}
          </p>
        </div>

        {/* Content Body */}
        <div className="p-4 space-y-3.5 overflow-y-auto">
          {/* Route & Vehicle Info */}
          <div className="p-4 bg-stone-50 rounded-2xl border border-stone-200/80 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-white rounded-xl shadow-2xs border border-stone-200 text-amber-700">
                  <VehicleIcon type={ride.vehicleType} className="w-4.5 h-4.5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-stone-900 capitalize">
                    {ride.vehicleModel || `${ride.vehicleType}`}
                  </div>
                  <div className="text-[11px] text-stone-500">
                    {isDriver ? 'You are the Driver' : `Driver: ${ride.driver.name}`}
                  </div>
                </div>
              </div>

              <div className="text-right">
                <span className="px-2.5 py-1 bg-amber-100 text-amber-900 font-extrabold text-xs rounded-lg inline-block">
                  {departureTimeFormatted}
                </span>
              </div>
            </div>

            {/* Path details */}
            <div className="pt-2 border-t border-stone-200 space-y-2">
              <div className="flex items-start gap-2.5 text-xs">
                <div className="w-2.5 h-2.5 rounded-full bg-emerald-600 mt-0.5 shrink-0 ring-4 ring-emerald-100"></div>
                <div>
                  <div className="text-[10px] uppercase font-bold text-stone-400">Pickup Location</div>
                  <div className="font-semibold text-stone-800">{ride.fromLocation.name}</div>
                </div>
              </div>

              <div className="flex items-start gap-2.5 text-xs">
                <div className="w-2.5 h-2.5 rounded-full bg-rose-600 mt-0.5 shrink-0 ring-4 ring-rose-100"></div>
                <div>
                  <div className="text-[10px] uppercase font-bold text-stone-400">Destination</div>
                  <div className="font-semibold text-stone-800">{ride.toLocation.name}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Practical Campus Commute Checklist */}
          <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-200/80 text-xs text-amber-950 space-y-1.5">
            <div className="font-bold flex items-center gap-1.5 text-amber-900">
              <AlertCircle className="w-3.5 h-3.5 text-amber-700" />
              <span>Punctuality Tip:</span>
            </div>
            <p className="text-[11px] text-stone-600 leading-normal">
              {isDriver
                ? 'Check that your helmet/seatbelts are ready and you are at the designated pickup landmark on time.'
                : 'Arrive at the pickup spot 3-5 minutes before scheduled time to coordinate smoothly with your peer driver.'}
            </p>
          </div>

          {/* Action CTAs */}
          <div className="space-y-2 pt-1">
            <button
              id="departure-view-ride-btn"
              type="button"
              onClick={() => {
                onClose();
                onOpenRideDetails(ride.id);
              }}
              className="w-full py-3.5 bg-amber-600 hover:bg-amber-700 active:scale-[0.99] text-white font-heading font-bold rounded-2xl shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer text-sm"
            >
              <Navigation className="w-4 h-4" />
              <span>View Route & Live Map</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              {!isDriver && onOpenChat && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenChat(ride.id, ride.driverId, ride.driver.name);
                  }}
                  className="py-2.5 px-3 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-xs rounded-xl border border-emerald-200 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Chat Driver</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className={`py-2.5 px-3 bg-stone-100 hover:bg-stone-200 text-stone-800 font-bold text-xs rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                  isDriver || !onOpenChat ? 'col-span-2' : ''
                }`}
              >
                <Check className="w-3.5 h-3.5 text-stone-600" />
                <span>I'm On My Way</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
