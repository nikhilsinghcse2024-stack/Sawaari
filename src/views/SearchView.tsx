import React, { useState, useEffect } from 'react';
import { Ride, UserProfile, VehicleType, LocationPoint } from '../types';
import { api, formatFriendlyErrorMessage } from '../api';
import { LocationInput } from '../components/LocationInput';
import { LazyInteractiveMap } from '../components/LazyInteractiveMap';
import { RideCard } from '../components/RideCard';
import { VehicleIcon } from '../components/VehicleIcon';
import { CAMPUS_LOCATIONS, calculateDistanceKm } from '../data/campusLocations';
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
  const [date, setDate] = useState<string>('');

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

  const applyClientFilters = (list: Ride[]) => {
    let out = list.filter((r) => r.status !== 'completed' && r.status !== 'cancelled');
    if (fromPoint) {
      const qStr = fromPoint.name.toLowerCase().trim();
      out = out.filter((r) => (r.fromLocation?.name || '').toLowerCase().includes(qStr));
    }
    if (toPoint) {
      const qStr = toPoint.name.toLowerCase().trim();
      out = out.filter((r) => (r.toLocation?.name || '').toLowerCase().includes(qStr));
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
    return out;
  };

  const fetchRides = async () => {
    try {
      setLoading(true);
      setSearchError(null);
      const hasFilters = Boolean(fromPoint || toPoint || date || vehicleType !== 'all' || femaleOnly || timeWindow !== 'all');
      if (!hasFilters) {
        const page = await api.getRidesPage(20, null);
        setRides(applyClientFilters(page.rides));
        setPageCursor(page.lastCursor);
        setHasMore(page.hasMore);
      } else {
        const results = await api.getRides({
          from: fromPoint ? fromPoint.name : undefined,
          to: toPoint ? toPoint.name : undefined,
          date: date || undefined,
          vehicleType: vehicleType !== 'all' ? vehicleType : undefined,
          femaleOnly: femaleOnly || undefined,
          maxPrice: maxPrice || undefined,
          timeWindow: timeWindow !== 'all' ? timeWindow : undefined,
          currentUserId: currentUser.id,
          limitCount: 20,
        });
        const activeRides = results.filter((r) => r.status !== 'completed' && r.status !== 'cancelled');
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
  }, [vehicleType, femaleOnly, timeWindow, maxPrice]);

  useEffect(() => {
    if (prefillLocations) {
      let matchedFrom: LocationPoint | null = null;
      let matchedTo: LocationPoint | null = null;

      if (prefillLocations.from) {
        matchedFrom = CAMPUS_LOCATIONS.find(l =>
          l.name.toLowerCase().includes(prefillLocations.from!.toLowerCase())
        ) || {
          name: prefillLocations.from,
          landmark: 'Agra',
          lat: 27.2000,
          lng: 78.0000,
          category: 'junction',
        };
        setFromPoint(matchedFrom);
      }

      if (prefillLocations.to) {
        matchedTo = CAMPUS_LOCATIONS.find(l =>
          l.name.toLowerCase().includes(prefillLocations.to!.toLowerCase())
        ) || {
          name: prefillLocations.to,
          landmark: 'Sharda University Main Gate',
          lat: 27.2492,
          lng: 77.8375,
          category: 'campus',
        };
        setToPoint(matchedTo);
      }

      // Automatically search for these prefilled locations
      api.getRides({
        from: matchedFrom?.name,
        to: matchedTo?.name,
        currentUserId: currentUser.id,
      }).then(results => {
        setRides(results);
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
            placeholder="Type Sharda hostel, main gate, or city point..."
            value={fromPoint}
            onChange={(pt) => setFromPoint(pt)}
            accentColor="emerald"
          />

          <LocationInput
            label="Destination"
            placeholder="Type railway station, ISBT, or campus point..."
            value={toPoint}
            onChange={(pt) => setToPoint(pt)}
            accentColor="indigo"
          />

          {/* Quick campus shortcuts */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1 text-[11px]">
            <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider shrink-0">Quick:</span>
            <button
              type="button"
              onClick={() => {
                const campus = CAMPUS_LOCATIONS.find(l => l.name.includes('Sharda University Agra - Main')) || CAMPUS_LOCATIONS[0];
                setToPoint(campus);
              }}
              className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold rounded-xl whitespace-nowrap transition-colors shrink-0"
            >
              🎓 To Sharda Campus
            </button>
            <button
              type="button"
              onClick={() => {
                const campus = CAMPUS_LOCATIONS.find(l => l.name.includes('Sharda University Agra - Main')) || CAMPUS_LOCATIONS[0];
                setFromPoint(campus);
              }}
              className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold rounded-xl whitespace-nowrap transition-colors shrink-0"
            >
              🏫 From Sharda Campus
            </button>
            <button
              type="button"
              onClick={() => {
                const isbt = CAMPUS_LOCATIONS.find(l => l.name.includes('ISBT')) || null;
                if (isbt) setToPoint(isbt);
              }}
              className="px-2.5 py-1 bg-stone-100 hover:bg-stone-200 text-stone-700 font-medium rounded-xl whitespace-nowrap transition-colors shrink-0"
            >
              🚌 ISBT Terminal
            </button>
            <button
              type="button"
              onClick={() => {
                const cantt = CAMPUS_LOCATIONS.find(l => l.name.includes('Cantt')) || null;
                if (cantt) setToPoint(cantt);
              }}
              className="px-2.5 py-1 bg-stone-100 hover:bg-stone-200 text-stone-700 font-medium rounded-xl whitespace-nowrap transition-colors shrink-0"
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
                  fetchRides();
                }}
                className="px-2 py-1 text-stone-500 hover:text-stone-800 font-semibold underline whitespace-nowrap shrink-0"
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
                  Tap any pin or anywhere in Agra to inspect landmarks and set your pickup or dropoff.
                </p>
              </div>

              {(fromPoint || toPoint) && (
                <button
                  type="button"
                  onClick={() => {
                    setFromPoint(null);
                    setToPoint(null);
                  }}
                  className="text-xs font-bold text-stone-500 hover:text-red-600 underline"
                >
                  Clear Route
                </button>
              )}
            </div>

            <LazyInteractiveMap
              fromPoint={fromPoint}
              toPoint={toPoint}
              singlePoint={fromPoint || toPoint}
              className="h-80 w-full rounded-2xl"
              showAllAgraPins={true}
              showSearchAndFilters={true}
              allowCustomPinDrop={true}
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
            /* Genuine empty state: "no rides found, be the first to publish" */
            <div className="bg-white rounded-3xl p-8 border border-stone-200 text-center space-y-3 shadow-xs">
              <div className="w-14 h-14 rounded-full bg-indigo-50 text-indigo-500 flex items-center justify-center mx-auto text-2xl">
                🔍
              </div>
              <h3 className="font-heading font-bold text-base text-stone-900">
                No rides found
              </h3>
              <p className="text-xs text-stone-600 max-w-xs mx-auto leading-relaxed">
                No upcoming rides currently match your filters. Be the first to publish a ride along this route and share fuel costs with fellow Sharda students!
              </p>
              <button
                type="button"
                onClick={onNavigatePublish}
                className="py-3 px-5 bg-indigo-600 hover:bg-indigo-700 text-white font-heading font-bold text-xs rounded-xl shadow-md transition-colors inline-flex items-center gap-1.5"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Be the first to publish this ride</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {rides.map((ride) => (
                <RideCard
                  key={ride.id}
                  ride={ride}
                  onClick={() => onSelectRide(ride)}
                  isOwner={ride.driverId === currentUser.id}
                  viewerGender={currentUser.gender}
                />
              ))}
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
