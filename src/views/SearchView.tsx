import React, { useState, useEffect } from 'react';
import { Ride, UserProfile, VehicleType, LocationPoint } from '../types';
import { api, formatFriendlyErrorMessage } from '../api';
import { LocationInput } from '../components/LocationInput';
import { LazyInteractiveMap } from '../components/LazyInteractiveMap';
import { RideCard } from '../components/RideCard';
import { VehicleIcon } from '../components/VehicleIcon';
import { getSavedPickupPoints, calculateDistanceKm } from '../data/campusLocations';
import {
  getBoundingBox,
  haversineKm,
  haversineMeters,
  isValidLatLng,
  normalizeLocationPoint,
} from '../services/freeGeoService';
import { isInsideServiceArea } from '../config/serviceArea';
import {
  Search,
  Filter,
  SlidersHorizontal,
  Calendar,
  Sparkles,
  ArrowUpDown,
  RefreshCw,
  PlusCircle,
  X,
  Map as MapIcon,
  List,
  MapPin
} from 'lucide-react';

interface SearchViewProps {
  currentUser: UserProfile;
  onSelectRide: (ride: Ride) => void;
  onNavigatePublish: () => void;
  prefillLocations?: { from?: string; to?: string } | null;
  onClearPrefill?: () => void;
}

export const SearchView: React.FC<SearchViewProps> = ({
  currentUser,
  onSelectRide,
  onNavigatePublish,
  prefillLocations,
  onClearPrefill,
}) => {
  // Search parameters
  const [fromPoint, setFromPoint] = useState<LocationPoint | null>(null);
  const [toPoint, setToPoint] = useState<LocationPoint | null>(null);
  const [radiusKm, setRadiusKm] = useState<number>(2);
  const [date, setDate] = useState<string>('');
  const savedPickupPoints = getSavedPickupPoints();

  // Filters
  const [vehicleType, setVehicleType] = useState<string>('all');
  const [femaleOnly, setFemaleOnly] = useState<boolean>(false);
  const [timeWindow, setTimeWindow] = useState<string>('all');
  const [maxPrice, setMaxPrice] = useState<number>(150);
  const [showFilters, setShowFilters] = useState<boolean>(false);

  // Results state
  const [rides, setRides] = useState<Ride[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [pageCursor, setPageCursor] = useState<any>(null);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [mapPinMode, setMapPinMode] = useState<'pickup' | 'dropoff'>('pickup');

  const normalizeAndFilterToServiceArea = (list: Ride[]): Ride[] =>
    list
      .map((r) => ({
        ...r,
        fromLocation: normalizeLocationPoint(r.fromLocation),
        toLocation: normalizeLocationPoint(r.toLocation),
      }))
      .filter(
        (r) =>
          isInsideServiceArea(r.fromLocation.lat, r.fromLocation.lng) &&
          isInsideServiceArea(r.toLocation.lat, r.toLocation.lng)
      );

  const applyClientFilters = (list: Ride[], overrideRadiusKm?: number) => {
    const activeRadius = overrideRadiusKm ?? radiusKm;
    let out = normalizeAndFilterToServiceArea(list).filter(
      (r) => r.status !== 'completed' && r.status !== 'cancelled'
    );
    if (fromPoint && isValidLatLng(fromPoint.lat, fromPoint.lng)) {
      const bbox = getBoundingBox(fromPoint.lat, fromPoint.lng, activeRadius);
      out = out.filter((r) => {
        const lat = r.fromLocation?.lat;
        const lng = r.fromLocation?.lng;
        if (!isValidLatLng(lat, lng)) return false;
        if (lat < bbox.minLat || lat > bbox.maxLat || lng < bbox.minLng || lng > bbox.maxLng) return false;
        return haversineKm(fromPoint.lat, fromPoint.lng, lat, lng) <= activeRadius;
      });
    }
    if (toPoint && isValidLatLng(toPoint.lat, toPoint.lng)) {
      const bbox = getBoundingBox(toPoint.lat, toPoint.lng, activeRadius);
      out = out.filter((r) => {
        const lat = r.toLocation?.lat;
        const lng = r.toLocation?.lng;
        if (!isValidLatLng(lat, lng)) return false;
        if (lat < bbox.minLat || lat > bbox.maxLat || lng < bbox.minLng || lng > bbox.maxLng) return false;
        return haversineKm(toPoint.lat, toPoint.lng, lat, lng) <= activeRadius;
      });
    }
    if (date) {
      out = out.filter((r) => {
        const rideDate = (r.departureTime || '').split('T')[0];
        return rideDate === date || (r.selectedDates && r.selectedDates.includes(date));
      });
    }
    if (vehicleType !== 'all') {
      out = out.filter((r) => r.vehicleType === vehicleType);
    }
    if (femaleOnly) {
      out = out.filter((r) => r.femaleOnly);
    }
    if (maxPrice) {
      out = out.filter((r) => r.pricePerSeat <= maxPrice);
    }
    if (timeWindow !== 'all') {
      out = out.filter((r) => {
        const hour = new Date(r.departureTime).getHours();
        if (timeWindow === 'morning') return hour >= 6 && hour < 12;
        if (timeWindow === 'afternoon') return hour >= 12 && hour < 17;
        if (timeWindow === 'evening') return hour >= 17 && hour < 22;
        return true;
      });
    }
    if (fromPoint && isValidLatLng(fromPoint.lat, fromPoint.lng)) {
      out.sort(
        (a, b) =>
          haversineMeters(fromPoint.lat, fromPoint.lng, a.fromLocation.lat, a.fromLocation.lng) -
          haversineMeters(fromPoint.lat, fromPoint.lng, b.fromLocation.lat, b.fromLocation.lng)
      );
    }
    return out;
  };

  const fetchRides = async (overrideRadiusKm?: number) => {
    const activeRadius = overrideRadiusKm ?? radiusKm;
    try {
      setLoading(true);
      setSearchError(null);
      const hasFilters = Boolean(fromPoint || toPoint || date || vehicleType !== 'all' || femaleOnly || timeWindow !== 'all');
      if (!hasFilters) {
        const page = await api.getRidesPage(20, null);
        setRides(applyClientFilters(page.rides, activeRadius));
        setPageCursor(page.lastCursor);
        setHasMore(page.hasMore);
      } else {
        const results = await api.getRides({
          from: fromPoint ? fromPoint.name : undefined,
          to: toPoint ? toPoint.name : undefined,
          fromLat: fromPoint?.lat,
          fromLng: fromPoint?.lng,
          toLat: toPoint?.lat,
          toLng: toPoint?.lng,
          radiusKm: activeRadius,
          date: date || undefined,
          vehicleType: vehicleType !== 'all' ? vehicleType : undefined,
          femaleOnly: femaleOnly || undefined,
          maxPrice: maxPrice || undefined,
          timeWindow: timeWindow !== 'all' ? timeWindow : undefined,
          currentUserId: currentUser.id,
          limitCount: 40,
        });
        const activeRides = normalizeAndFilterToServiceArea(results).filter(
          (r) => r.status !== 'completed' && r.status !== 'cancelled'
        );
        setRides(activeRides);
        setPageCursor(null);
        setHasMore(false);
      }
      setHasSearched(true);
    } catch (err) {
      setSearchError(formatFriendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleLoadMore = async () => {
    if (!hasMore || loadingMore || !pageCursor) return;
    try {
      setLoadingMore(true);
      setSearchError(null);
      const page = await api.getRidesPage(20, pageCursor);
      const filtered = applyClientFilters(page.rides);
      setRides((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        return [...prev, ...filtered.filter((r) => !seen.has(r.id))];
      });
      setPageCursor(page.lastCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      setSearchError(formatFriendlyErrorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    fetchRides();
  }, [vehicleType, femaleOnly, timeWindow, maxPrice, radiusKm]);

  useEffect(() => {
    if (prefillLocations) {
      let matchedFrom: LocationPoint | null = null;
      let matchedTo: LocationPoint | null = null;

      if (prefillLocations.from) {
        matchedFrom = savedPickupPoints.find(l =>
          l.name.toLowerCase().includes(prefillLocations.from!.toLowerCase())
        ) || {
          name: prefillLocations.from,
          landmark: 'Agra',
          address: prefillLocations.from,
          lat: 27.2000,
          lng: 78.0000,
          category: 'junction',
          type: 'custom',
        };
        setFromPoint(matchedFrom);
      }

      if (prefillLocations.to) {
        matchedTo = savedPickupPoints.find(l =>
          l.name.toLowerCase().includes(prefillLocations.to!.toLowerCase())
        ) || {
          name: prefillLocations.to,
          landmark: 'Sharda University Main Gate',
          address: prefillLocations.to,
          lat: 27.2492,
          lng: 77.8375,
          category: 'campus',
          type: 'pickupPoint',
        };
        setToPoint(matchedTo);
      }

      // Automatically search for these prefilled locations using radius matching
      api.getRides({
        from: matchedFrom?.name,
        to: matchedTo?.name,
        fromLat: matchedFrom?.lat,
        fromLng: matchedFrom?.lng,
        toLat: matchedTo?.lat,
        toLng: matchedTo?.lng,
        radiusKm,
        currentUserId: currentUser.id,
        limitCount: 40,
      }).then(results => {
        setRides(normalizeAndFilterToServiceArea(results).filter((r) => r.status !== 'completed' && r.status !== 'cancelled'));
        setHasSearched(true);
      }).catch(err => {
        console.error('Failed to prefill ride search:', err);
      });
    }
  }, [prefillLocations, currentUser.id]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchRides();
  };

  const handleClearFilters = () => {
    setFromPoint(null);
    setToPoint(null);
    setDate('');
    setVehicleType('all');
    setFemaleOnly(false);
    setTimeWindow('all');
    setMaxPrice(150);
    fetchRides();
  };

  return (
    <div className="space-y-4 pb-6">
      
      {/* Search Bar & Location Autocompletes */}
      <div className="bg-white/95 backdrop-blur-sm rounded-3xl p-4 border border-indigo-200/80 shadow-md space-y-3">
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-2">
            <span className="text-lg animate-playful-wiggle inline-block">🔍</span>
            <h2 className="font-heading font-extrabold text-base text-stone-900">
              Find a Campus Ride
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowFilters(!showFilters)}
            className={`px-3 py-1.5 rounded-2xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer active:scale-95 ${
              showFilters || femaleOnly || vehicleType !== 'all' || timeWindow !== 'all'
                ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-xs'
                : 'bg-indigo-50/80 hover:bg-indigo-100 text-stone-700 border border-indigo-200/60'
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Filters {(femaleOnly || vehicleType !== 'all' || timeWindow !== 'all') && '•'}</span>
          </button>
        </div>

        <form onSubmit={handleSearchSubmit} className="space-y-3">
          <LocationInput
            label="Pickup Location"
            placeholder="Search colony, gate, or landmark in Agra..."
            value={fromPoint}
            onChange={(pt) => setFromPoint(pt)}
            accentColor="emerald"
            allowMeetingNote={false}
          />

          <LocationInput
            label="Destination"
            placeholder="Search destination, station, or street in Agra..."
            value={toPoint}
            onChange={(pt) => setToPoint(pt)}
            accentColor="indigo"
            allowMeetingNote={false}
          />

          {/* Search Radius Selector (matches rides within X km) */}
          <div className="flex items-center justify-between gap-2 pt-0.5 flex-wrap">
            <span className="text-[10px] font-bold text-stone-500 uppercase tracking-wider shrink-0">
              Match radius:
            </span>
            <div className="flex items-center gap-1 flex-wrap">
              {[1, 2, 5, 10, 20].map((km) => (
                <button
                  key={km}
                  type="button"
                  onClick={() => setRadiusKm(km)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer border ${
                    radiusKm === km
                      ? 'bg-teal-600 text-white border-teal-600 shadow-2xs'
                      : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                  }`}
                >
                  {km} km
                </button>
              ))}
            </div>
          </div>

          {/* Quick campus shortcuts */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1 text-[11px]">
            <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider shrink-0">Quick:</span>
            <button
              type="button"
              onClick={() => {
                const campus = savedPickupPoints.find(l => l.name.includes('Sharda University Agra - Main')) || savedPickupPoints[0];
                setToPoint(campus);
              }}
              className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold rounded-xl whitespace-nowrap transition-colors shrink-0 cursor-pointer"
            >
              🎓 To Sharda Campus
            </button>
            <button
              type="button"
              onClick={() => {
                const campus = savedPickupPoints.find(l => l.name.includes('Sharda University Agra - Main')) || savedPickupPoints[0];
                setFromPoint(campus);
              }}
              className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold rounded-xl whitespace-nowrap transition-colors shrink-0 cursor-pointer"
            >
              🏫 From Sharda Campus
            </button>
            <button
              type="button"
              onClick={() => {
                const isbt = savedPickupPoints.find(l => l.name.includes('ISBT')) || null;
                if (isbt) setToPoint(isbt);
              }}
              className="px-2.5 py-1 bg-stone-100 hover:bg-stone-200 text-stone-700 font-medium rounded-xl whitespace-nowrap transition-colors shrink-0 cursor-pointer"
            >
              🚌 ISBT Terminal
            </button>
            <button
              type="button"
              onClick={() => {
                const cantt = savedPickupPoints.find(l => l.name.includes('Cantt')) || null;
                if (cantt) setToPoint(cantt);
              }}
              className="px-2.5 py-1 bg-stone-100 hover:bg-stone-200 text-stone-700 font-medium rounded-xl whitespace-nowrap transition-colors shrink-0 cursor-pointer"
            >
              🚆 Agra Cantt
            </button>
            {(fromPoint || toPoint || date) && (
              <button
                type="button"
                onClick={() => {
                  setFromPoint(null);
                  setToPoint(null);
                  setDate('');
                  setRadiusKm(2);
                  fetchRides(2);
                }}
                className="px-2 py-1 text-stone-500 hover:text-stone-800 font-semibold underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <div>
              <label className="block text-[11px] font-extrabold text-stone-700 uppercase tracking-wider mb-1">
                Departure Date
              </label>
              <input
                type="date"
                min={new Date().toISOString().split('T')[0]}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2.5 bg-stone-50/80 rounded-2xl border border-stone-200 text-xs text-stone-800 font-medium focus:ring-2 focus:ring-indigo-300 focus:outline-none"
              />
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                className="w-full py-2.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-heading font-extrabold text-xs rounded-2xl shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer transform hover:-translate-y-0.5 active:translate-y-0"
              >
                <Search className="w-4 h-4 stroke-[2.5]" />
                <span>Search Rides</span>
              </button>
            </div>
          </div>
        </form>

        {/* Filter Drawer */}
        {showFilters && (
          <div className="pt-3 border-t border-stone-100 space-y-3.5 animate-fadeIn">
            
            {/* Female Only Toggle (Safety rule) */}
            <div className="flex items-center justify-between p-2.5 bg-pink-50/70 rounded-2xl border border-pink-200">
              <div className="flex items-center gap-2">
                <span className="text-lg">♀</span>
                <div>
                  <div className="text-xs font-bold text-pink-900">Female-Only Rides</div>
                  <div className="text-[10px] text-pink-700">
                    {currentUser.gender === 'female'
                      ? 'Show only rides with verified female drivers'
                      : 'Available exclusively for verified female accounts'}
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={currentUser.gender === 'female' ? femaleOnly : false}
                disabled={currentUser.gender !== 'female'}
                onChange={(e) => {
                  if (currentUser.gender !== 'female') return;
                  setFemaleOnly(e.target.checked);
                }}
                className="w-4 h-4 text-pink-600 accent-pink-600 rounded cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              />
            </div>

            {/* Vehicle Type Filter */}
            <div>
              <label className="block text-[11px] font-bold text-stone-600 uppercase tracking-wider mb-1.5">
                Vehicle Type
              </label>
              <div className="grid grid-cols-4 gap-1 text-[11px] font-bold">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'bike', label: 'Bike' },
                  { id: 'activa', label: 'Activa' },
                  { id: 'car', label: 'Car' },
                ].map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setVehicleType(v.id)}
                    className={`min-h-[38px] py-1.5 px-1 rounded-xl border transition-all cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
                      vehicleType === v.id
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                        : 'bg-stone-50 border-stone-200 text-stone-700 hover:bg-stone-100'
                    }`}
                  >
                    {v.id !== 'all' && (
                      <VehicleIcon type={v.id as VehicleType} className="w-3.5 h-3 object-contain shrink-0" />
                    )}
                    <span>{v.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Time Window */}
            <div>
              <label className="block text-[11px] font-bold text-stone-600 uppercase tracking-wider mb-1.5">
                Departure Time Window
              </label>
              <div className="grid grid-cols-4 gap-1.5 text-[11px] font-bold">
                {[
                  { id: 'all', label: 'Anytime' },
                  { id: 'morning', label: 'Morning' },
                  { id: 'afternoon', label: 'Afternoon' },
                  { id: 'evening', label: 'Evening' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTimeWindow(t.id)}
                    className={`py-1.5 rounded-xl border transition-all cursor-pointer ${
                      timeWindow === t.id
                        ? 'bg-violet-600 text-white border-violet-600 shadow-2xs'
                        : 'bg-stone-50 border-stone-200 text-stone-700 hover:bg-stone-100'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Price Slider */}
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-bold text-stone-700">Max Seat Price:</span>
                <span className="font-extrabold text-stone-900">₹{maxPrice}</span>
              </div>
              <input
                type="range"
                min="20"
                max="200"
                step="5"
                value={maxPrice}
                onChange={(e) => setMaxPrice(Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
              <div className="flex justify-between text-[10px] text-stone-400">
                <span>₹20 (Bike split)</span>
                <span>₹200 (Long carpool)</span>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleClearFilters}
                className="text-xs font-semibold text-stone-500 hover:text-stone-800"
              >
                Reset All Filters
              </button>
            </div>
          </div>
        )}
      </div>

      {/* View Switcher & Results Header */}
      <div className="flex items-center justify-between px-0.5 gap-2 flex-wrap">
        <div className="flex items-center gap-1 bg-stone-200/80 p-1 rounded-2xl border border-stone-200/80 shadow-2xs shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`min-h-[36px] px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold transition-all duration-200 flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              viewMode === 'list'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <List className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span>Rides ({rides.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('map')}
            className={`min-h-[36px] px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold transition-all duration-200 flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              viewMode === 'map'
                ? 'bg-white text-indigo-600 shadow-xs'
                : 'text-stone-600 hover:text-indigo-600'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5 shrink-0" />
            <span>Agra Map</span>
          </button>
        </div>

        <button
          type="button"
          onClick={fetchRides}
          disabled={loading}
          className="text-[10px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1.5 rounded-full border border-indigo-200/60 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          <span>{viewMode === 'list' ? 'Refresh' : '60+ Agra Pins'}</span>
        </button>
      </div>

      {/* MAP VIEW: Full Agra Pinpoints & Route Explorer */}
      {viewMode === 'map' ? (
        <div className="space-y-3">
          <div className="bg-white rounded-3xl p-3 border border-stone-200 shadow-sm space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <div>
                <h3 className="font-heading font-extrabold text-xs text-stone-900 flex items-center gap-1.5">
                  <MapIcon className="w-4 h-4 text-indigo-600" />
                  <span>Interactive Agra City Pinpoints</span>
                </h3>
                <p className="text-[11px] text-stone-500">
                  Choose whether tapping a pin sets Pickup or Dropoff. Use &quot;Pick on Map&quot; above to drop a custom pin.
                </p>
              </div>

              {(fromPoint || toPoint) && (
                <button
                  type="button"
                  onClick={() => {
                    setFromPoint(null);
                    setToPoint(null);
                  }}
                  className="text-xs font-bold text-stone-500 hover:text-red-600 underline shrink-0"
                >
                  Clear Route
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 bg-stone-50 p-1 rounded-xl border border-stone-200">
              <span className="text-[10px] font-bold text-stone-500 uppercase tracking-wider px-2 shrink-0">
                Pin sets:
              </span>
              <button
                type="button"
                onClick={() => setMapPinMode('pickup')}
                className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  mapPinMode === 'pickup'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-stone-600 hover:bg-white'
                }`}
              >
                Pickup (A)
              </button>
              <button
                type="button"
                onClick={() => setMapPinMode('dropoff')}
                className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  mapPinMode === 'dropoff'
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-stone-600 hover:bg-white'
                }`}
              >
                Dropoff (B)
              </button>
            </div>

            <LazyInteractiveMap
              fromPoint={fromPoint}
              toPoint={toPoint}
              singlePoint={fromPoint || toPoint}
              className="h-80 w-full rounded-2xl"
              showAllAgraPins={true}
              showSearchAndFilters={true}
              allowCustomPinDrop={false}
              activePinMode={mapPinMode}
              onSelectPickup={(pt) => setFromPoint(pt)}
              onSelectDropoff={(pt) => setToPoint(pt)}
            />

            {/* Selected Route Info Card */}
            {(fromPoint || toPoint) && (
              <div className="p-3 bg-stone-50 rounded-2xl border border-stone-200 flex items-center justify-between flex-wrap gap-2 text-xs">
                <div className="space-y-0.5">
                  {fromPoint && (
                    <div className="flex items-center gap-1.5 text-stone-800">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      <span className="font-bold">Pickup:</span>
                      <span className="truncate max-w-[200px]">{fromPoint.name}</span>
                    </div>
                  )}
                  {toPoint && (
                    <div className="flex items-center gap-1.5 text-stone-800">
                      <span className="w-2 h-2 rounded-full bg-indigo-600" />
                      <span className="font-bold">Dropoff:</span>
                      <span className="truncate max-w-[200px]">{toPoint.name}</span>
                    </div>
                  )}
                  {fromPoint && toPoint && (
                    <div className="text-[11px] text-indigo-700 font-bold flex items-center gap-1 pt-0.5">
                      <span>📏 {calculateDistanceKm(fromPoint.lat, fromPoint.lng, toPoint.lat, toPoint.lng)} km route</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      fetchRides();
                      setViewMode('list');
                    }}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-xs transition-colors flex items-center gap-1"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>View {rides.length} Rides for this Route</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Results Section (List View) */
        <div className="space-y-3">
          {searchError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-700 flex items-center justify-between gap-2">
              <span>{searchError}</span>
              <button
                type="button"
                onClick={fetchRides}
                className="font-bold underline shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}
          {loading ? (
            <div className="py-12 text-center">
              <div className="w-8 h-8 border-3 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
              <p className="text-xs text-stone-500 font-medium">Querying verified campus rides...</p>
            </div>
          ) : rides.length === 0 ? (
            /* Empty state with radius-widening suggestion */
            <div className="bg-white rounded-3xl p-8 border border-stone-200 text-center space-y-3 shadow-xs">
              <div className="w-14 h-14 rounded-full bg-indigo-50 text-indigo-500 flex items-center justify-center mx-auto text-2xl">
                🔍
              </div>
              <h3 className="font-heading font-bold text-base text-stone-900">
                No rides found within {radiusKm} km
              </h3>
              <p className="text-xs text-stone-600 max-w-xs mx-auto leading-relaxed">
                {(fromPoint || toPoint) && radiusKm < 20
                  ? `No upcoming rides matched within ${radiusKm} km of your selected location. Try widening the search radius or publish a ride yourself.`
                  : 'No upcoming rides currently match your filters. Be the first to publish a ride along this route!'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {(fromPoint || toPoint) && radiusKm < 20 && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextRadius = radiusKm < 5 ? 5 : radiusKm < 10 ? 10 : 20;
                      setRadiusKm(nextRadius);
                    }}
                    className="py-2.5 px-4 bg-teal-600 hover:bg-teal-700 text-white font-heading font-bold text-xs rounded-xl shadow-sm transition-colors cursor-pointer"
                  >
                    Widen radius to {radiusKm < 5 ? 5 : radiusKm < 10 ? 10 : 20} km
                  </button>
                )}
                <button
                  type="button"
                  onClick={onNavigatePublish}
                  className="py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-heading font-bold text-xs rounded-xl shadow-md transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>Publish this ride</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {rides.map((ride) => {
                const pickupDistanceMeters =
                  fromPoint && isValidLatLng(fromPoint.lat, fromPoint.lng) && isValidLatLng(ride.fromLocation?.lat, ride.fromLocation?.lng)
                    ? haversineMeters(
                        fromPoint.lat,
                        fromPoint.lng,
                        ride.fromLocation.lat,
                        ride.fromLocation.lng
                      )
                    : undefined;
                return (
                  <RideCard
                    key={ride.id}
                    ride={ride}
                    onClick={() => onSelectRide(ride)}
                    isOwner={ride.driverId === currentUser.id}
                    viewerGender={currentUser.gender}
                    pickupDistanceMeters={pickupDistanceMeters}
                  />
                );
              })}
              {hasMore && (
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={handleLoadMore}
                  className="w-full py-2.5 bg-white hover:bg-stone-50 text-indigo-700 font-bold text-xs rounded-2xl border border-indigo-200 shadow-2xs disabled:opacity-50 cursor-pointer"
                >
                  {loadingMore ? 'Loading more rides...' : 'Load more rides'}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
