import React from 'react';
import { Gender, Ride } from '../types';
import { ShieldCheck, Star, Users, Clock, Calendar, ArrowRight, ShieldAlert, Sparkles, Lock } from 'lucide-react';
import { VehicleIcon } from './VehicleIcon';
import { normalizeGender } from '../utils/rideEligibility';
import { formatDistance } from '../services/freeGeoService';

interface RideCardProps {
  ride: Ride;
  onClick: () => void;
  isOwner?: boolean;
  viewerGender?: Gender;
  pickupDistanceMeters?: number;
}

export const RideCard: React.FC<RideCardProps> = ({ ride, onClick, isOwner = false, viewerGender, pickupDistanceMeters }) => {
  const departureDate = new Date(ride.departureTime);
  const formattedDate = departureDate.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const formattedTime = departureDate.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const getVehicleBadge = () => {
    switch (ride.vehicleType) {
      case 'bike':
        return {
          icon: <VehicleIcon type="bike" className="w-4 h-3.5 object-contain inline-block" />,
          label: 'Motorbike',
          color: 'bg-rose-50 text-rose-800 border-rose-200',
          perk: 'Fast 1-seat hop'
        };
      case 'activa':
        return {
          icon: <VehicleIcon type="activa" className="w-4 h-3.5 object-contain inline-block" />,
          label: 'Activa',
          color: 'bg-pink-50 text-pink-800 border-pink-200',
          perk: 'Campus breeze'
        };
      case 'car':
        return {
          icon: <VehicleIcon type="car" className="w-4 h-3.5 object-contain inline-block" />,
          label: 'Car Pool',
          color: 'bg-amber-50 text-amber-800 border-amber-200',
          perk: 'AC comfort'
        };
    }
  };

  const vehicleBadge = getVehicleBadge();
  const isFull = ride.seatsRemaining <= 0 || ride.status === 'full';

  // Estimated auto fare comparison
  const estimatedAutoFare = Math.max(ride.pricePerSeat * 3.5, 120);

  return (
    <div
      onClick={onClick}
      className={`group bg-white rounded-3xl border p-4.5 transition-all duration-200 cursor-pointer shadow-xs hover:shadow-lg relative overflow-hidden transform hover:-translate-y-0.5 active:translate-y-0 ${
        isFull
          ? 'border-stone-200/80 opacity-75'
          : 'border-indigo-200/70 hover:border-indigo-400/90'
      }`}
    >
      {/* Top Banner Tags & Playful Badges */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full border flex items-center gap-1 shadow-2xs ${vehicleBadge.color}`}>
            <span>{vehicleBadge.icon}</span>
            <span>{vehicleBadge.label}</span>
          </span>
          {ride.femaleOnly && (
            <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-pink-100 text-pink-700 border border-pink-200 flex items-center gap-1 shadow-2xs">
              <span>♀</span>
              <span>Girls only</span>
            </span>
          )}
          {!isOwner &&
            !ride.femaleOnly &&
            normalizeGender(viewerGender) === 'male' &&
            normalizeGender(ride.driver?.gender) === 'female' && (
              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-pink-50 text-pink-700 border border-pink-200 flex items-center gap-1 shadow-2xs">
                <Lock className="w-2.5 h-2.5" />
                <span>Female driver • Restricted</span>
              </span>
            )}
          {ride.recurringDays && ride.recurringDays.length > 0 && (
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200/60">
              🔄 {ride.recurringDays.join(', ')}
            </span>
          )}
          {isOwner && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">
              Your Ride
            </span>
          )}
        </div>

        {/* Price Tag with Savings Highlight */}
        <div className="text-right shrink-0">
          <div className="text-lg font-heading font-black text-stone-900 leading-tight tabular-nums">
            ₹{ride.pricePerSeat}
          </div>
          <div className="text-[9px] text-emerald-600 font-bold bg-emerald-50 px-1.5 py-0.5 rounded whitespace-nowrap tabular-nums">
            Auto: ~₹{Math.round(estimatedAutoFare)}
          </div>
        </div>
      </div>

      {/* From / To Route */}
      <div className="relative pl-6 space-y-3 my-3">
        {/* Visual route line with playful dash */}
        <div className="absolute left-2.5 top-2.5 bottom-2.5 w-0.5 border-l-2 border-dashed border-indigo-300" />

        {/* From Point */}
        <div className="relative">
          <div className="absolute -left-6 top-1 w-3.5 h-3.5 rounded-full bg-emerald-500 ring-4 ring-emerald-100 shadow-2xs" />
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-bold text-stone-900 truncate">
              {ride.fromLocation?.name || 'Pickup Spot'}
            </div>
            {pickupDistanceMeters !== undefined && Number.isFinite(pickupDistanceMeters) && (
              <span className="text-[9px] font-extrabold text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded-md whitespace-nowrap shrink-0 tabular-nums">
                {formatDistance(pickupDistanceMeters)} from your pickup
              </span>
            )}
          </div>
          <div className="text-[11px] text-stone-500 truncate">
            {ride.fromLocation?.address || ride.fromLocation?.landmark || 'Selected location'}
          </div>
          {ride.fromLocation?.note && (
            <div className="text-[10px] text-indigo-700 font-medium truncate mt-0.5">
              “{ride.fromLocation.note}”
            </div>
          )}
        </div>

        {/* To Point */}
        <div className="relative">
          <div className="absolute -left-6 top-1 w-3.5 h-3.5 rounded-full bg-indigo-600 ring-4 ring-indigo-100 shadow-2xs" />
          <div className="text-xs font-bold text-stone-900 truncate">
            {ride.toLocation?.name || 'Dropoff Spot'}
          </div>
          <div className="text-[11px] text-stone-500 truncate">
            {ride.toLocation?.address || ride.toLocation?.landmark || 'Selected location'}
          </div>
        </div>
      </div>

      {/* Ride Details Meta: Date, Time, Seats */}
      <div className="flex items-center justify-between flex-wrap gap-1.5 text-xs text-stone-600 pt-2.5 border-t border-indigo-50/50 mb-3">
        <div className="flex items-center gap-1 font-bold text-stone-800 bg-stone-50 px-2 py-1 rounded-xl text-[11px] tabular-nums whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
          <span>{formattedTime}</span>
          <span className="text-stone-300">•</span>
          <span className="text-stone-600 font-medium">{formattedDate}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Users className="w-3.5 h-3.5 text-stone-400" />
          {isFull ? (
            <span className="font-extrabold text-rose-600 text-[11px] px-2 py-0.5 bg-rose-50 rounded-lg">
              Full
            </span>
          ) : (
            <span className="font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200/60 px-2 py-0.5 rounded-lg text-[11px] flex items-center gap-1 shadow-2xs whitespace-nowrap tabular-nums">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <span>{ride.seatsRemaining}/{ride.totalSeats} {ride.seatsRemaining === 1 ? 'seat' : 'seats'} left</span>
            </span>
          )}
        </div>
      </div>

      {/* Driver Footer with Verified Campus Badge */}
      <div className="flex items-center justify-between bg-gradient-to-r from-stone-50 via-indigo-50/40 to-violet-50/40 rounded-2xl p-2.5 border border-stone-200/60">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative shrink-0">
            <img
              src={ride.driver.avatarUrl}
              alt={ride.driver.name}
              className="w-8 h-8 rounded-full object-cover border-2 border-white shadow-2xs"
            />
            <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-emerald-500 rounded-full border border-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <span className="text-xs font-bold text-stone-900 truncate">
                {ride.driver.name}
              </span>
              <span className="inline-flex items-center text-[9px] text-emerald-700 font-extrabold bg-emerald-100/90 px-1.5 py-0.2 rounded-full" title="Sharda College Verified">
                ✓ Sharda
              </span>
            </div>
            <div className="text-[10px] text-stone-500 truncate">
              {ride.driver.role === 'student'
                ? `${ride.driver.branch || 'Student'} • ${ride.driver.year || ''}`
                : `Faculty • ${ride.driver.department || 'Sharda'}`}
            </div>
          </div>
        </div>

        {/* Driver Rating & Ride Count */}
        <div className="text-right shrink-0">
          <div className="flex items-center justify-end gap-1 text-xs font-extrabold text-amber-600 bg-white/80 px-2 py-0.5 rounded-lg border border-amber-200/50 shadow-2xs">
            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
            <span>{ride.driver.rating.toFixed(1)}</span>
            <span className="text-stone-400 font-normal text-[10px]">({ride.driver.ratingCount})</span>
          </div>
          <div className="text-[10px] text-stone-500 font-medium mt-0.5">
            {ride.driver.completedRidesCount} rides completed
          </div>
        </div>
      </div>
    </div>
  );
};
