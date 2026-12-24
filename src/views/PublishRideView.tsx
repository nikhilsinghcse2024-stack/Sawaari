import React, { useState, useMemo, useRef } from 'react';
import { UserProfile, VehicleType, LocationPoint, Ride } from '../types';
import { api, formatFriendlyErrorMessage } from '../api';
import { canPublishFemaleOnly } from '../utils/rideEligibility';
import { LocationInput } from '../components/LocationInput';
import { VehicleSelector } from '../components/VehicleSelector';
import { VehicleIcon } from '../components/VehicleIcon';
import { LazyInteractiveMap } from '../components/LazyInteractiveMap';
import { SERVICE_AREA, isInsideServiceArea } from '../config/serviceArea';
import confetti from 'canvas-confetti';
import {
  PlusCircle,
  MapPin,
  Calendar,
  Clock,
  Users,
  CreditCard,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Share2,
  Copy,
  ArrowRight,
  ArrowLeft,
  Info
} from 'lucide-react';

interface PublishRideViewProps {
  currentUser: UserProfile;
  onRidePublished: (newRide: Ride) => void;
  onNavigateTab: (tab: 'home' | 'search' | 'my-rides') => void;
}

export const PublishRideView: React.FC<PublishRideViewProps> = ({
  currentUser,
  onRidePublished,
  onNavigateTab,
}) => {
  // Step in publish flow: 'form' | 'review' | 'success'
  const [step, setStep] = useState<'form' | 'review' | 'success'>('form');

  // Form Fields: initialize to 1 hour ahead
  const defaultFutureDate = useMemo(() => {
    const d = new Date(Date.now() + 3600000);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const dateStr = `${year}-${month}-${day}`;
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(Math.floor(d.getMinutes() / 5) * 5).padStart(2, '0');
    return { dateStr, timeStr: `${hh}:${mm}` };
  }, []);

  const [fromPoint, setFromPoint] = useState<LocationPoint | null>(null);
  const [toPoint, setToPoint] = useState<LocationPoint | null>(null);
  const [pickupMapSignal, setPickupMapSignal] = useState<number>(0);
  const [dropoffMapSignal, setDropoffMapSignal] = useState<number>(0);
  const [departureDate, setDepartureDate] = useState<string>(defaultFutureDate.dateStr);
  const [departureTime, setDepartureTime] = useState<string>(defaultFutureDate.timeStr);
  const [isRecurring, setIsRecurring] = useState<boolean>(false);
  const [recurringDays, setRecurringDays] = useState<string[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);

  const [vehicleType, setVehicleType] = useState<VehicleType>('activa');
  const [vehicleModel, setVehicleModel] = useState<string>('Honda Activa 6G');
  const [seatsAvailable, setSeatsAvailable] = useState<number>(1);
  const [pricePerSeat, setPricePerSeat] = useState<number>(35);
  const [femaleOnly, setFemaleOnly] = useState<boolean>(false);
  const [notes, setNotes] = useState<string>('');

  const [loading, setLoading] = useState<boolean>(false);
  const submittingRef = useRef<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [createdRide, setCreatedRide] = useState<Ride | null>(null);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  // Suggested price based on vehicle
  const handleVehicleChange = (type: VehicleType) => {
    setVehicleType(type);
    if (type === 'bike') {
      setSeatsAvailable(1);
      setVehicleModel('Hero Splendor / Pulsar');
      setPricePerSeat(25);
    } else if (type === 'activa') {
      setSeatsAvailable(1);
      setVehicleModel('Honda Activa 6G');
      setPricePerSeat(35);
    } else {
      setSeatsAvailable(3);
      setVehicleModel('Maruti Swift / WagonR');
      setPricePerSeat(60);
    }
  };

  const handleDayToggle = (day: string) => {
    if (recurringDays.includes(day)) {
      setRecurringDays(recurringDays.filter((d) => d !== day));
    } else {
      setRecurringDays([...recurringDays, day]);
    }
  };

  const handleProceedToReview = () => {
    setError(null);
    if (!fromPoint) {
      setError('Please select a pickup point from campus or Agra');
      return;
    }
    if (!toPoint) {
      setError('Please select a destination point');
      return;
    }
    if (fromPoint.name === toPoint.name) {
      setError('Pickup and destination cannot be identical');
      return;
    }
    if (
      !isInsideServiceArea(fromPoint.lat, fromPoint.lng) ||
      !isInsideServiceArea(toPoint.lat, toPoint.lng)
    ) {
      setError(SERVICE_AREA.messages.publishOutside);
      return;
    }

    const combinedDeparture = `${departureDate}T${departureTime}:00`;
    const depMs = new Date(combinedDeparture).getTime();
    if (isNaN(depMs) || depMs <= Date.now() - 5 * 60 * 1000) {
      setError('Departure time must be in the future. Please select an upcoming departure date and time.');
      return;
    }

    setStep('review');
  };

  const handlePublishSubmit = async () => {
    if (!fromPoint || !toPoint || submittingRef.current) return;
    if (
      !isInsideServiceArea(fromPoint.lat, fromPoint.lng) ||
      !isInsideServiceArea(toPoint.lat, toPoint.lng)
    ) {
      setError(SERVICE_AREA.messages.publishOutside);
      return;
    }
    submittingRef.current = true;
    try {
      setLoading(true);
      setError(null);

      const combinedDeparture = `${departureDate}T${departureTime}:00`;

      const newRide = await api.publishRide({
        driverId: currentUser.id,
        driver: currentUser,
        vehicleType,
        vehicleModel,
        fromLocation: fromPoint,
        toLocation: toPoint,
        departureTime: combinedDeparture,
        selectedDates: [departureDate],
        seatsAvailable: seatsAvailable,
        pricePerSeat,
        recurringDays: isRecurring ? recurringDays : undefined,
        femaleOnly: canPublishFemaleOnly(currentUser) ? femaleOnly : false,
        notes: notes.trim() || undefined,
      });

      setCreatedRide(newRide);
      onRidePublished(newRide);
      setStep('success');

      // Playful celebration confetti!
      try {
        confetti({
          particleCount: 80,
          spread: 70,
          origin: { y: 0.6 },
          colors: ['#f97316', '#f59e0b', '#10b981', '#6366f1'],
        });
      } catch (e) {
        // Safe fallback
      }
    } catch (err: any) {
      setError(formatFriendlyErrorMessage(err));
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const handleCopyShareLink = () => {
    const url = window.location.origin;
    navigator.clipboard.writeText(`${url}#ride-${createdRide?.id}`);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <div className="space-y-4 pb-6 w-full">
      
      {/* 1. FORM STEP */}
      {step === 'form' && (
        <div className="space-y-4">
          
          <div className="bg-white rounded-3xl p-4 border border-stone-200 shadow-sm space-y-4">
            <div>
              <h2 className="font-heading font-extrabold text-lg text-stone-900">
                Offer a Campus Ride
              </h2>
              <p className="text-xs text-stone-500">
                Split fuel costs safely with verified Sharda students & faculty
              </p>
            </div>

            {error && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-medium flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Pickup & Destination Autocompletes */}
            <div className="space-y-3">
              <LocationInput
                label="Pickup Location"
                placeholder="Search colony, gate, or landmark in Agra..."
                value={fromPoint}
                onChange={(pt) => setFromPoint(pt)}
                accentColor="emerald"
                allowMeetingNote={true}
                openMapSignal={pickupMapSignal}
              />

              <LocationInput
                label="Destination Point"
                placeholder="Search destination, station, or street in Agra..."
                value={toPoint}
                onChange={(pt) => setToPoint(pt)}
                accentColor="indigo"
                allowMeetingNote={true}
                openMapSignal={dropoffMapSignal}
              />

              {/* Embedded Map Preview (read-only pan/zoom so taps never hijack Pickup) */}
              <div className="mt-2 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-semibold text-stone-500 px-1">
                  <span className="flex items-center gap-1">
                    <span>Route & Pin Preview</span>
                    <span className="text-emerald-700 font-bold">
                      {fromPoint && toPoint ? '• Connected' : fromPoint || toPoint ? '• 1 point' : ''}
                    </span>
                  </span>
                </div>
                <LazyInteractiveMap
                  fromPoint={fromPoint}
                  toPoint={toPoint}
                  singlePoint={fromPoint && !toPoint ? fromPoint : !fromPoint && toPoint ? toPoint : null}
                  className="h-52 w-full rounded-2xl"
                  showAllAgraPins={false}
                  showSearchAndFilters={false}
                  allowCustomPinDrop={false}
                />
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPickupMapSignal((n) => n + 1)}
                    className="py-2 px-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>{fromPoint ? 'Change Pickup (A)' : 'Set Pickup (A) on Map'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDropoffMapSignal((n) => n + 1)}
                    className="py-2 px-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span>{toPoint ? 'Change Dropoff (B)' : 'Set Dropoff (B) on Map'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Vehicle Selector (3 Playful Illustrated Cards) */}
            <VehicleSelector
              selected={vehicleType}
              onChange={handleVehicleChange}
            />

            {/* Vehicle Model & Color */}
            <div>
              <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                Vehicle Model & Color
              </label>
              <input
                type="text"
                value={vehicleModel}
                onChange={(e) => setVehicleModel(e.target.value)}
                placeholder="e.g. White Honda Activa 6G / Grey Maruti Swift"
                className="w-full px-3 py-2.5 bg-stone-50 rounded-xl border border-stone-200 text-xs text-stone-900 font-medium focus:ring-2 focus:ring-indigo-300"
              />
            </div>

            {/* Seats & Price */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                  Seats Available
                </label>
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4]
                    .filter((s) => (vehicleType === 'bike' || vehicleType === 'activa' ? s === 1 : true))
                    .map((num) => (
                      <button
                        key={num}
                        type="button"
                        onClick={() => setSeatsAvailable(num)}
                        className={`w-9 h-9 rounded-xl font-bold text-xs transition-all cursor-pointer ${
                          seatsAvailable === num
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'bg-stone-50 text-stone-700 border border-stone-200'
                        }`}
                      >
                        {num}
                      </button>
                    ))}
                </div>
                <p className="text-[10px] text-stone-400 mt-1">
                  {vehicleType === 'car' ? 'Max 3-4 seats' : '1 pillion seat max'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                  Price Per Seat (₹)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-bold text-stone-400">₹</span>
                  <input
                    type="number"
                    min={10}
                    max={250}
                    value={pricePerSeat}
                    onChange={(e) => setPricePerSeat(Number(e.target.value))}
                    className="w-full pl-7 pr-3 py-2 bg-stone-50 rounded-xl border border-stone-200 text-xs font-bold text-stone-900"
                  />
                </div>
                <p className="text-[10px] text-emerald-700 font-medium mt-1">
                  Suggested: ₹{vehicleType === 'bike' ? '20-30' : vehicleType === 'activa' ? '30-40' : '50-80'}
                </p>
              </div>
            </div>

            {/* Departure Date & Time */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                  Date
                </label>
                <input
                  type="date"
                  min={new Date().toISOString().split('T')[0]}
                  value={departureDate}
                  onChange={(e) => setDepartureDate(e.target.value)}
                  className="w-full px-3 py-2 bg-stone-50 rounded-xl border border-stone-200 text-xs text-stone-800 font-medium"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                  Time
                </label>
                <input
                  type="time"
                  value={departureTime}
                  onChange={(e) => setDepartureTime(e.target.value)}
                  className="w-full px-3 py-2 bg-stone-50 rounded-xl border border-stone-200 text-xs text-stone-800 font-medium"
                />
              </div>
            </div>

            {/* Commuter Recurring Days Toggle */}
            <div className="p-3 bg-amber-50/70 rounded-2xl border border-amber-200/80 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-amber-900">Regular Campus Commuter</div>
                  <div className="text-[10px] text-amber-700">Repeats on selected college days</div>
                </div>
                <input
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(e) => setIsRecurring(e.target.checked)}
                  className="w-4 h-4 text-indigo-600 accent-indigo-600 rounded cursor-pointer"
                />
              </div>

              {isRecurring && (
                <div className="flex gap-1.5 pt-1">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => handleDayToggle(d)}
                      className={`flex-1 py-1 text-[11px] font-bold rounded-lg transition-all ${
                        recurringDays.includes(d)
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white text-stone-600 border border-stone-200'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Female-Only Toggle */}
            <div className={`flex items-center justify-between p-3 bg-pink-50/70 rounded-2xl border border-pink-200 ${!canPublishFemaleOnly(currentUser) ? 'opacity-70' : ''}`}>
              <div className="flex items-center gap-2">
                <span className="text-lg">♀</span>
                <div>
                  <div className="text-xs font-bold text-pink-900">Female-Only Ride</div>
                  <div className="text-[10px] text-pink-700">
                    {canPublishFemaleOnly(currentUser)
                      ? 'Restricted exclusively to verified female riders (male accounts blocked automatically)'
                      : 'Only female drivers can publish Female-Only rides'}
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={canPublishFemaleOnly(currentUser) ? femaleOnly : false}
                disabled={!canPublishFemaleOnly(currentUser)}
                onChange={(e) => {
                  if (!canPublishFemaleOnly(currentUser)) return;
                  setFemaleOnly(e.target.checked);
                }}
                className="w-4 h-4 text-pink-600 accent-pink-600 rounded cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              />
            </div>

            {/* Notes to Passenger */}
            <div>
              <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                Notes for Passengers (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Helmet provided, meetup in front of Block 2 Cafe"
                className="w-full px-3 py-2 bg-stone-50 rounded-xl border border-stone-200 text-xs text-stone-800"
              />
            </div>

            <button
              type="button"
              onClick={handleProceedToReview}
              className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-heading font-bold text-xs rounded-2xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Review Ride Summary</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

        </div>
      )}

      {/* 2. REVIEW STEP */}
      {step === 'review' && fromPoint && toPoint && (
        <div className="bg-white rounded-3xl p-5 border border-stone-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setStep('form')}
              className="text-xs font-bold text-stone-500 hover:text-stone-800 flex items-center gap-1"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Edit</span>
            </button>
            <span className="text-xs font-extrabold uppercase tracking-wider text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
              Review Before Publish
            </span>
          </div>

          <h3 className="font-heading font-extrabold text-base text-stone-900">
            Confirm Your Ride Details
          </h3>

          {/* Full interactive route map */}
          <LazyInteractiveMap
            fromPoint={fromPoint}
            toPoint={toPoint}
            className="h-44 w-full rounded-2xl"
          />

          {/* Route Info */}
          <div className="bg-stone-50 rounded-2xl p-4 border border-stone-200/80 space-y-2.5">
            <div className="flex items-start gap-2.5">
              <div className="w-3 h-3 rounded-full bg-emerald-500 mt-1 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs text-stone-500 font-semibold">Pickup:</div>
                <div className="text-xs font-bold text-stone-900">{fromPoint.name}</div>
                <div className="text-[11px] text-stone-500 truncate">{fromPoint.address || fromPoint.landmark}</div>
                {fromPoint.note && (
                  <div className="text-[11px] text-indigo-700 font-medium mt-0.5">Note: “{fromPoint.note}”</div>
                )}
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <div className="w-3 h-3 rounded-full bg-indigo-600 mt-1 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs text-stone-500 font-semibold">Dropoff:</div>
                <div className="text-xs font-bold text-stone-900">{toPoint.name}</div>
                <div className="text-[11px] text-stone-500 truncate">{toPoint.address || toPoint.landmark}</div>
                {toPoint.note && (
                  <div className="text-[11px] text-indigo-700 font-medium mt-0.5">Note: “{toPoint.note}”</div>
                )}
              </div>
            </div>
          </div>

          {/* Key Metric Chips */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-3 bg-amber-50 rounded-2xl border border-amber-200">
              <div className="text-[10px] text-stone-500 uppercase font-bold">Departure</div>
              <div className="text-xs font-bold text-stone-900 mt-0.5">{departureTime}</div>
              <div className="text-[10px] text-stone-500">{departureDate}</div>
            </div>

            <div className="p-3 bg-indigo-50 rounded-2xl border border-indigo-200 flex flex-col items-center">
              <div className="text-[10px] text-stone-500 uppercase font-bold">Seats</div>
              <div className="text-sm font-bold text-stone-900 mt-0.5">
                {seatsAvailable} {seatsAvailable === 1 ? 'seat' : 'seats'}
              </div>
              <div className="text-[10px] text-stone-600 capitalize flex items-center gap-1 mt-0.5">
                <VehicleIcon type={vehicleType} className="w-3.5 h-3 object-contain" />
                <span>{vehicleType}</span>
              </div>
            </div>

            <div className="p-3 bg-emerald-50 rounded-2xl border border-emerald-200">
              <div className="text-[10px] text-stone-500 uppercase font-bold">Fuel Split</div>
              <div className="text-base font-extrabold text-stone-900 mt-0.5">
                ₹{pricePerSeat}
              </div>
              <div className="text-[10px] text-stone-500">per seat</div>
            </div>
          </div>

          {/* Female Only / Recurring Badges */}
          <div className="flex gap-2 flex-wrap">
            {femaleOnly && (
              <span className="text-xs font-bold px-2.5 py-1 bg-pink-100 text-pink-800 rounded-full border border-pink-200 flex items-center gap-1">
                <span>♀</span> Female-only ride
              </span>
            )}
            {isRecurring && (
              <span className="text-xs font-bold px-2.5 py-1 bg-amber-100 text-amber-900 rounded-full border border-amber-200">
                Repeats {recurringDays.join(', ')}
              </span>
            )}
          </div>

          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-medium">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={handlePublishSubmit}
            className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-heading font-bold text-sm rounded-2xl shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            {loading ? (
              <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <>
                <Sparkles className="w-4 h-4 text-indigo-200" />
                <span>Publish Ride & Go Live</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* 3. SUCCESS / CELEBRATION MOMENT */}
      {step === 'success' && createdRide && (
        <div className="bg-white rounded-3xl p-6 border border-stone-200 shadow-xl text-center space-y-4">
          <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-3xl flex items-center justify-center mx-auto text-3xl shadow-sm">
            🎉
          </div>

          <div className="space-y-1">
            <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-700 bg-emerald-100/90 px-3 py-0.5 rounded-full">
              Live on Sawaari Campus
            </span>
            <h3 className="font-heading font-extrabold text-xl text-stone-900">
              Your Ride is Published!
            </h3>
            <p className="text-xs text-stone-600 max-w-xs mx-auto">
              Fellow Sharda students traveling between <b>{createdRide.fromLocation.name.split('-')[0]}</b> and <b>{createdRide.toLocation.name.split('-')[0]}</b> can now request to book.
            </p>
          </div>

          {/* Ride quick summary card */}
          <div className="p-4 bg-stone-50 rounded-2xl border border-stone-200 text-left text-xs space-y-1.5">
            <div className="flex justify-between items-center font-bold text-stone-800">
              <span className="flex items-center gap-1.5">
                <VehicleIcon type={createdRide.vehicleType} className="w-4 h-3.5 object-contain" />
                <span>{createdRide.vehicleType.toUpperCase()} ({createdRide.vehicleModel})</span>
              </span>
              <span className="text-indigo-600">₹{createdRide.pricePerSeat} / seat</span>
            </div>
            <div className="text-stone-500">
              Seats: {createdRide.seatsRemaining} available • Departure: {new Date(createdRide.departureTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </div>
          </div>

          {/* Share with campus friends */}
          <div className="pt-2 space-y-2">
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="w-full py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-800 font-bold text-xs rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {copiedLink ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Link Copied to Clipboard!</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-stone-500" />
                  <span>Copy Ride Link to Share on WhatsApp</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('my-rides')}
              className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-heading font-bold text-xs rounded-2xl shadow-md transition-colors"
            >
              View in "My Rides" & Manage Requests
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
