import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { LocationPoint } from '../types';
import { getSavedPickupPoints } from '../data/campusLocations';
import { SERVICE_AREA, isInsideServiceArea } from '../config/serviceArea';
import {
  PlaceSuggestion,
  NearbySuggestion,
  searchPlaces,
  reverseGeocode,
  findNearbySavedPickupPoints,
  fetchNearbyLandmarks,
  formatDistance,
  normalizeLocationPoint,
  getLocationTypeLabel,
} from '../services/freeGeoService';
import { LazyInteractiveMap } from './LazyInteractiveMap';
import {
  MapPin,
  Search,
  Check,
  Navigation2,
  Map as MapIcon,
  Compass,
  X,
  Loader2,
  AlertCircle,
  Footprints,
  Landmark,
  Crosshair,
  MessageSquare,
} from 'lucide-react';

interface LocationInputProps {
  label: string;
  placeholder: string;
  value: LocationPoint | null;
  onChange: (point: LocationPoint) => void;
  accentColor?: 'emerald' | 'indigo';
  allowMeetingNote?: boolean;
  openMapSignal?: number;
}

const MAX_NOTE_LENGTH = 80;

export const LocationInput: React.FC<LocationInputProps> = ({
  label,
  placeholder,
  value,
  onChange,
  accentColor = 'indigo',
  allowMeetingNote = true,
  openMapSignal,
}) => {
  const isGreen = accentColor === 'emerald';
  const savedPoints = useMemo(() => getSavedPickupPoints(), []);

  // Inline autocomplete state
  const [query, setQuery] = useState(value ? value.name : '');
  const [isOpen, setIsOpen] = useState(false);
  const [inlineRemote, setInlineRemote] = useState<PlaceSuggestion[]>([]);
  const [inlineLoading, setInlineLoading] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const inlineAbortRef = useRef<AbortController | null>(null);

  // Full Map Picker Modal state
  const [showPicker, setShowPicker] = useState(false);
  const [modalQuery, setModalQuery] = useState('');
  const [modalResults, setModalResults] = useState<PlaceSuggestion[]>([]);
  const [modalSearching, setModalSearching] = useState(false);
  const [modalSearchError, setModalSearchError] = useState<string | null>(null);
  const [modalPin, setModalPin] = useState<LocationPoint | null>(null);
  const [focusTarget, setFocusTarget] = useState<{ lat: number; lng: number; zoom?: number; key?: string } | null>(null);
  const [reverseLoading, setReverseLoading] = useState(false);
  const [reverseError, setReverseError] = useState<string | null>(null);
  const [nearbySaved, setNearbySaved] = useState<NearbySuggestion[]>([]);
  const [nearbyLandmarks, setNearbyLandmarks] = useState<NearbySuggestion[]>([]);
  const [landmarksLoading, setLandmarksLoading] = useState(false);
  const [landmarksError, setLandmarksError] = useState<string | null>(null);
  const [meetingNote, setMeetingNote] = useState(value?.note || '');
  const [lastUserCoords, setLastUserCoords] = useState<{ lat: number; lng: number } | null>(null);

  const modalSearchAbortRef = useRef<AbortController | null>(null);
  const reverseAbortRef = useRef<AbortController | null>(null);
  const overpassAbortRef = useRef<AbortController | null>(null);
  const reverseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (value) {
      setQuery(value.name);
      setMeetingNote(value.note || '');
    }
  }, [value]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    return () => {
      inlineAbortRef.current?.abort();
      modalSearchAbortRef.current?.abort();
      reverseAbortRef.current?.abort();
      overpassAbortRef.current?.abort();
      if (reverseTimerRef.current) clearTimeout(reverseTimerRef.current);
    };
  }, []);

  // Local saved matches (instant, zero network)
  const localMatches = useMemo(() => {
    const q = query.toLowerCase().trim();
    if (!q) return savedPoints.slice(0, 6);
    return savedPoints
      .filter(
        (loc) =>
          loc.name.toLowerCase().includes(q) ||
          loc.landmark.toLowerCase().includes(q)
      )
      .slice(0, 5);
  }, [query, savedPoints]);

  const modalLocalMatches = useMemo(() => {
    const q = modalQuery.toLowerCase().trim();
    if (q.length < 2) return [];
    return savedPoints
      .filter(
        (loc) =>
          loc.name.toLowerCase().includes(q) ||
          loc.landmark.toLowerCase().includes(q)
      )
      .slice(0, 4);
  }, [modalQuery, savedPoints]);

  const getBiasCoords = () => {
    if (lastUserCoords && isInsideServiceArea(lastUserCoords.lat, lastUserCoords.lng)) {
      return lastUserCoords;
    }
    if (value && isInsideServiceArea(value.lat, value.lng)) {
      return { lat: value.lat, lng: value.lng };
    }
    return { lat: SERVICE_AREA.center[0], lng: SERVICE_AREA.center[1] };
  };

  // Inline worldwide autocomplete (400ms debounce, min 3 chars, AbortController)
  useEffect(() => {
    if (!isOpen) return;
    const clean = query.trim();
    if (clean.length < 3) {
      setInlineRemote([]);
      setInlineError(null);
      setInlineLoading(false);
      inlineAbortRef.current?.abort();
      return;
    }
    // Skip remote call if input matches selected value verbatim
    if (value && clean === value.name) {
      return;
    }

    const timer = setTimeout(async () => {
      inlineAbortRef.current?.abort();
      const ctrl = new AbortController();
      inlineAbortRef.current = ctrl;
      setInlineLoading(true);
      setInlineError(null);
      try {
        const bias = getBiasCoords();
        const res = await searchPlaces(clean, {
          biasLat: bias.lat,
          biasLng: bias.lng,
          limit: 6,
          signal: ctrl.signal,
        });
        if (!ctrl.signal.aborted) {
          setInlineRemote(res.data);
          setInlineError(res.error);
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setInlineError('Search is slow right now. Open the map to drop a pin manually.');
        }
      } finally {
        if (!ctrl.signal.aborted) setInlineLoading(false);
      }
    }, 400);

    return () => {
      clearTimeout(timer);
      inlineAbortRef.current?.abort();
    };
  }, [query, isOpen]);

  // Modal worldwide autocomplete (400ms debounce, min 3 chars, AbortController)
  useEffect(() => {
    if (!showPicker) return;
    const clean = modalQuery.trim();
    if (clean.length < 3) {
      setModalResults([]);
      setModalSearchError(null);
      setModalSearching(false);
      modalSearchAbortRef.current?.abort();
      return;
    }

    const timer = setTimeout(async () => {
      modalSearchAbortRef.current?.abort();
      const ctrl = new AbortController();
      modalSearchAbortRef.current = ctrl;
      setModalSearching(true);
      setModalSearchError(null);
      try {
        const bias = getBiasCoords();
        const res = await searchPlaces(clean, {
          biasLat: bias.lat,
          biasLng: bias.lng,
          limit: 7,
          signal: ctrl.signal,
        });
        if (!ctrl.signal.aborted) {
          setModalResults(res.data);
          setModalSearchError(res.error);
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setModalSearchError('Search service unavailable right now. Tap or hold the map to drop a pin.');
        }
      } finally {
        if (!ctrl.signal.aborted) setModalSearching(false);
      }
    }, 400);

    return () => {
      clearTimeout(timer);
      modalSearchAbortRef.current?.abort();
    };
  }, [modalQuery, showPicker]);

  // Refresh nearby saved pickup points + reverse geocode + Overpass landmarks around (lat, lng)
  const inspectCoordinates = (
    lat: number,
    lng: number,
    opts?: { presetName?: string; presetAddress?: string; presetType?: LocationPoint['type']; presetPickupId?: string; skipReverse?: boolean; panZoom?: number }
  ) => {
    // Reject any pin drop / drag outside SERVICE_AREA and snap back to previous valid pin or Agra center
    if (!isInsideServiceArea(lat, lng)) {
      setModalSearchError(SERVICE_AREA.messages.outsideArea);
      const snapLat =
        modalPin && isInsideServiceArea(modalPin.lat, modalPin.lng)
          ? modalPin.lat
          : SERVICE_AREA.center[0];
      const snapLng =
        modalPin && isInsideServiceArea(modalPin.lat, modalPin.lng)
          ? modalPin.lng
          : SERVICE_AREA.center[1];
      setFocusTarget({ lat: snapLat, lng: snapLng, zoom: 13, key: `snapback_${Date.now()}` });
      return;
    }

    setModalSearchError(null);

    // 1. Instant client-side haversine lookup against cached saved pickup points (0 Firestore reads!)
    const saved = findNearbySavedPickupPoints(lat, lng, 1500, 5);
    setNearbySaved(saved);

    // 2. Show pin immediately
    const tempPin = normalizeLocationPoint({
      name: opts?.presetName || `Pinned Spot (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
      landmark: opts?.presetAddress || 'Finding street address...',
      address: opts?.presetAddress || `Lat ${lat.toFixed(5)}, Lng ${lng.toFixed(5)}`,
      lat,
      lng,
      type: opts?.presetType || 'custom',
      pickupPointId: opts?.presetPickupId,
      note: meetingNote.trim().slice(0, MAX_NOTE_LENGTH) || undefined,
    });
    setModalPin(tempPin);
    if (opts?.panZoom) {
      setFocusTarget({ lat, lng, zoom: opts.panZoom, key: `${lat.toFixed(5)}_${lng.toFixed(5)}_${Date.now()}` });
    }

    // 3. Debounced reverse geocode (skip if already known from search result)
    if (reverseTimerRef.current) clearTimeout(reverseTimerRef.current);
    reverseAbortRef.current?.abort();
    setReverseError(null);

    if (!opts?.skipReverse) {
      setReverseLoading(true);
      reverseTimerRef.current = setTimeout(async () => {
        const ctrl = new AbortController();
        reverseAbortRef.current = ctrl;
        try {
          const rev = await reverseGeocode(lat, lng, ctrl.signal);
          if (ctrl.signal.aborted) return;
          setModalPin((prev) => {
            if (!prev || Math.abs(prev.lat - lat) > 0.0002 || Math.abs(prev.lng - lng) > 0.0002) {
              return prev;
            }
            return normalizeLocationPoint({
              ...prev,
              name: rev.data.name,
              landmark: rev.data.area || rev.data.city || rev.data.address,
              address: rev.data.address,
            });
          });
          setReverseError(rev.error);
        } catch (err: any) {
          if (err?.name !== 'AbortError') {
            setReverseError('Could not fetch address — exact coordinates will be saved.');
          }
        } finally {
          if (!ctrl.signal.aborted) setReverseLoading(false);
        }
      }, 400);
    } else {
      setReverseLoading(false);
    }

    // 4. Nearby real-world landmarks via free Overpass API (~500m, cached by grid)
    overpassAbortRef.current?.abort();
    const ovpCtrl = new AbortController();
    overpassAbortRef.current = ovpCtrl;
    setLandmarksLoading(true);
    setLandmarksError(null);
    fetchNearbyLandmarks(lat, lng, 500, ovpCtrl.signal)
      .then((res) => {
        if (ovpCtrl.signal.aborted) return;
        setNearbyLandmarks(res.data);
        setLandmarksError(res.error);
      })
      .catch((err: any) => {
        if (err?.name !== 'AbortError') {
          setNearbyLandmarks([]);
          setLandmarksError('Nearby landmarks are temporarily slow. You can still use your exact spot.');
        }
      })
      .finally(() => {
        if (!ovpCtrl.signal.aborted) setLandmarksLoading(false);
      });
  };

  // Open picker modal seeded with existing value or default Sharda area
  const openMapPicker = (seedPoint?: LocationPoint | null) => {
    setIsOpen(false);
    setGpsError(null);
    setModalQuery('');
    setModalResults([]);
    setModalSearchError(null);
    setMeetingNote(value?.note || '');
    setShowPicker(true);

    const target = seedPoint || value;
    if (target && isInsideServiceArea(target.lat, target.lng)) {
      inspectCoordinates(target.lat, target.lng, {
        presetName: target.name,
        presetAddress: target.address || target.landmark,
        presetType: target.type || 'custom',
        presetPickupId: target.pickupPointId,
        skipReverse: Boolean(target.address),
        panZoom: 14,
      });
    } else {
      const bias = getBiasCoords();
      inspectCoordinates(bias.lat, bias.lng, {
        presetName: `Tap or drag pin in ${SERVICE_AREA.name}`,
        presetAddress: `Search any place in ${SERVICE_AREA.name} or move this pin`,
        presetType: 'custom',
        skipReverse: true,
        panZoom: SERVICE_AREA.defaultZoom,
      });
    }
  };

  useEffect(() => {
    if (openMapSignal && openMapSignal > 0) {
      openMapPicker();
    }
  }, [openMapSignal]);

  const commitPoint = (pt: LocationPoint, noteOverride?: string) => {
    if (!isInsideServiceArea(pt.lat, pt.lng)) {
      setModalSearchError(SERVICE_AREA.messages.outsideArea);
      setGpsError(SERVICE_AREA.messages.outsideArea);
      return;
    }
    const cleanNote = (noteOverride !== undefined ? noteOverride : meetingNote).trim().slice(0, MAX_NOTE_LENGTH);
    const finalPt = normalizeLocationPoint({
      ...pt,
      note: cleanNote || undefined,
    });
    setQuery(finalPt.name);
    onChange(finalPt);
    setIsOpen(false);
    setShowPicker(false);
  };

  // When user picks a search result from inline dropdown, open picker centered there
  // so they can immediately see nearest pickup points & landmarks OR confirm exact spot.
  const handleSelectInlineRemote = (item: PlaceSuggestion) => {
    const pt = normalizeLocationPoint({
      name: item.name,
      landmark: item.subtitle,
      address: item.address,
      lat: item.lat,
      lng: item.lng,
      type: item.type,
      category: item.category,
    });
    setIsOpen(false);
    setShowPicker(true);
    setModalQuery('');
    setModalResults([]);
    setMeetingNote(value?.note || '');
    inspectCoordinates(pt.lat, pt.lng, {
      presetName: pt.name,
      presetAddress: pt.address,
      presetType: pt.type,
      skipReverse: true,
      panZoom: 15,
    });
  };

  const handleSelectInlineSaved = (loc: LocationPoint) => {
    const pt = normalizeLocationPoint({
      ...loc,
      type: 'pickupPoint',
    });
    commitPoint(pt, value?.note || '');
  };

  const handleSelectModalSearchResult = (item: PlaceSuggestion) => {
    setModalQuery('');
    setModalResults([]);
    inspectCoordinates(item.lat, item.lng, {
      presetName: item.name,
      presetAddress: item.address,
      presetType: item.type,
      skipReverse: true,
      panZoom: 15,
    });
  };

  const handleLocateMe = (inModal = false) => {
    setGpsError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('Location is not supported in this browser. Please search or tap the map.');
      return;
    }

    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        const { latitude, longitude } = pos.coords;
        if (!isInsideServiceArea(latitude, longitude)) {
          setGpsError(SERVICE_AREA.messages.outsideGps);
          setModalSearchError(SERVICE_AREA.messages.outsideGps);
          setFocusTarget({
            lat: SERVICE_AREA.center[0],
            lng: SERVICE_AREA.center[1],
            zoom: SERVICE_AREA.defaultZoom,
            key: `outside_gps_${Date.now()}`,
          });
          return;
        }
        setLastUserCoords({ lat: latitude, lng: longitude });
        if (inModal) {
          inspectCoordinates(latitude, longitude, {
            presetName: 'My Current Location',
            presetAddress: 'Finding nearby pickup points...',
            presetType: 'custom',
            panZoom: 16,
          });
        } else {
          setIsOpen(false);
          setShowPicker(true);
          inspectCoordinates(latitude, longitude, {
            presetName: 'My Current Location',
            presetAddress: 'Finding nearby pickup points...',
            presetType: 'custom',
            panZoom: 16,
          });
        }
      },
      (err) => {
        setIsLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError('Location permission denied. Allow location in browser settings, or search / drop a pin manually.');
        } else if (err.code === err.TIMEOUT) {
          setGpsError('Getting your location timed out. Please try again or tap the map.');
        } else {
          setGpsError('Could not detect your location right now. Please search or drop a pin.');
        }
      },
      { timeout: 8000, enableHighAccuracy: true }
    );
  };

  const handlePickNearbySuggestion = (s: NearbySuggestion) => {
    setModalPin(
      normalizeLocationPoint({
        ...s.point,
        note: meetingNote.trim().slice(0, MAX_NOTE_LENGTH) || undefined,
      })
    );
    setFocusTarget({ lat: s.lat, lng: s.lng, zoom: 16, key: `snap_${s.id}_${Date.now()}` });
  };

  return (
    <div
      className={`relative ${showPicker ? 'z-[100]' : isOpen ? 'z-20' : ''}`}
      ref={dropdownRef}
    >
      {/* Label & Open Map Shortcut */}
      <div className="flex items-center justify-between mb-1.5">
        <label className="text-xs font-bold text-stone-700 uppercase tracking-wider flex items-center gap-1.5">
          <span className={`w-2 h-2 rounded-full ${isGreen ? 'bg-emerald-500' : 'bg-indigo-500'}`} />
          <span>{label}</span>
          {value && (
            <span className="text-[10px] font-semibold normal-case text-emerald-600 flex items-center gap-0.5">
              <Check className="w-3 h-3" /> {getLocationTypeLabel(value.type).split(' ')[0]}
            </span>
          )}
        </label>

        <button
          type="button"
          onClick={() => openMapPicker()}
          className="text-[11px] font-bold text-indigo-600 hover:text-indigo-700 flex items-center gap-1 hover:underline cursor-pointer"
        >
          <MapIcon className="w-3.5 h-3.5 text-indigo-500" />
          <span>Pick on Map</span>
        </button>
      </div>

      {/* Main Search Input */}
      <div className="relative flex items-center">
        <div className="absolute left-3.5 text-stone-400 pointer-events-none">
          {inlineLoading ? (
            <Loader2 className={`w-4 h-4 animate-spin ${isGreen ? 'text-emerald-600' : 'text-indigo-500'}`} />
          ) : (
            <MapPin className={`w-4 h-4 ${isGreen ? 'text-emerald-600' : 'text-indigo-500'}`} />
          )}
        </div>

        <input
          type="text"
          value={query}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
            setGpsError(null);
          }}
          placeholder={placeholder}
          aria-label={label}
          className={`w-full pl-10 pr-20 py-2.5 bg-white rounded-xl border text-sm text-stone-800 placeholder-stone-400 focus:outline-none focus:ring-2 shadow-2xs transition-all min-h-[44px] ${
            isOpen
              ? isGreen
                ? 'border-emerald-500 ring-emerald-100'
                : 'border-indigo-500 ring-indigo-100'
              : 'border-stone-200 hover:border-stone-300'
          }`}
        />

        <div className="absolute right-2 flex items-center gap-1">
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setInlineRemote([]);
                setInlineError(null);
                setIsOpen(true);
              }}
              className="text-stone-400 hover:text-stone-600 text-xs p-1.5 cursor-pointer"
              aria-label="Clear location"
            >
              ✕
            </button>
          )}
          <button
            type="button"
            onClick={() => openMapPicker()}
            className="p-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-600 transition-colors cursor-pointer"
            title="Open map picker"
            aria-label="Open map picker"
          >
            <MapIcon className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Inline GPS error */}
      {gpsError && !showPicker && (
        <div className="mt-1.5 p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] flex items-start gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
          <span className="flex-1">{gpsError}</span>
        </div>
      )}

      {/* Selected Location Summary */}
      {value && (
        <div className="mt-1 pl-1 space-y-0.5">
          <p className="text-[11px] text-stone-500 flex items-center gap-1">
            <Navigation2 className="w-3 h-3 text-stone-400 shrink-0" />
            <span className="truncate">{value.address || value.landmark}</span>
          </p>
          {value.note && (
            <p className="text-[11px] text-indigo-700 font-medium flex items-center gap-1">
              <MessageSquare className="w-3 h-3 text-indigo-500 shrink-0" />
              <span className="truncate">{value.note}</span>
            </p>
          )}
        </div>
      )}

      {/* WORLDWIDE AUTOCOMPLETE DROPDOWN */}
      {isOpen && (
        <div className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-white rounded-2xl shadow-xl border-2 border-stone-900/10 overflow-hidden max-h-80 flex flex-col">
          {/* Quick Actions Bar */}
          <div className="p-2 bg-stone-50 border-b border-stone-100 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => handleLocateMe(false)}
              disabled={isLocating}
              className="text-[11px] font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-60 min-h-[34px]"
            >
              {isLocating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Compass className="w-3.5 h-3.5" />
              )}
              <span>{isLocating ? 'Locating…' : 'Use my current location'}</span>
            </button>

            <button
              type="button"
              onClick={() => openMapPicker()}
              className="text-[11px] font-bold text-stone-700 hover:text-stone-900 px-2 py-1.5 rounded-xl hover:bg-stone-200/70 flex items-center gap-1 cursor-pointer min-h-[34px]"
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Map</span>
            </button>
          </div>

          <div className="overflow-y-auto flex-1 divide-y divide-stone-100">
            {/* Inline Error Notice */}
            {inlineError && (
              <div className="p-2.5 bg-amber-50 text-amber-900 text-[11px] flex items-start gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>{inlineError}</span>
              </div>
            )}

            {/* Worldwide Search Results */}
            {inlineRemote.length > 0 && (
              <div>
                <div className="px-3 py-1 bg-indigo-50/60 text-[10px] font-extrabold uppercase tracking-wider text-indigo-700">
                  Places in {SERVICE_AREA.name}
                </div>
                {inlineRemote.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectInlineRemote(item)}
                    className="w-full px-3 py-2.5 text-left flex items-start gap-2.5 hover:bg-indigo-50/50 transition-colors cursor-pointer min-h-[44px]"
                  >
                    <div className="mt-0.5 p-1.5 rounded-lg bg-indigo-100 text-indigo-700 shrink-0">
                      <Search className="w-3.5 h-3.5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold text-stone-900 truncate">{item.name}</div>
                      <div className="text-[11px] text-stone-500 truncate">{item.subtitle}</div>
                    </div>
                    <span className="text-[9px] font-bold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded-md shrink-0 self-center">
                      Check nearby
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Saved Campus & City Pickup Points */}
            {localMatches.length > 0 && (
              <div>
                <div className="px-3 py-1 bg-emerald-50/60 text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">
                  Saved Pickup Points
                </div>
                {localMatches.map((loc) => {
                  const chosen = value?.pickupPointId && value.pickupPointId === loc.pickupPointId;
                  return (
                    <button
                      key={loc.pickupPointId || loc.name}
                      type="button"
                      onClick={() => handleSelectInlineSaved(loc)}
                      className={`w-full px-3 py-2.5 text-left flex items-start gap-2.5 transition-colors cursor-pointer min-h-[44px] ${
                        chosen ? 'bg-emerald-50' : 'hover:bg-stone-50'
                      }`}
                    >
                      <div className={`mt-0.5 p-1.5 rounded-lg shrink-0 ${chosen ? 'bg-emerald-600 text-white' : 'bg-stone-100 text-stone-600'}`}>
                        <MapPin className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-bold text-stone-900 truncate">{loc.name}</div>
                        <div className="text-[11px] text-stone-500 truncate">{loc.landmark}</div>
                      </div>
                      {chosen && <Check className="w-4 h-4 text-emerald-600 shrink-0 self-center" />}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Loading / Hint / Empty States */}
            {inlineLoading && (
              <div className="px-3 py-3 text-xs text-stone-500 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500" />
                <span>Searching places in {SERVICE_AREA.name}…</span>
              </div>
            )}

            {!inlineLoading && query.trim().length > 0 && query.trim().length < 3 && (
              <div className="px-3 py-2.5 text-[11px] text-stone-500">
                Type at least 3 characters to search landmarks, colonies, or streets in {SERVICE_AREA.name}.
              </div>
            )}

            {!inlineLoading && query.trim().length >= 3 && inlineRemote.length === 0 && localMatches.length === 0 && (
              <div className="p-4 text-center space-y-2">
                <p className="text-xs text-stone-600">
                  {SERVICE_AREA.messages.noResults}
                </p>
                <button
                  type="button"
                  onClick={() => openMapPicker()}
                  className="text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 px-3.5 py-2 rounded-xl inline-flex items-center gap-1.5 cursor-pointer min-h-[40px]"
                >
                  <MapIcon className="w-3.5 h-3.5" />
                  <span>Drop a pin on the map instead</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* FULL-SCREEN MOBILE-FIRST MAP PICKER + NEARBY SUGGESTIONS BOTTOM SHEET */}
      {showPicker &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="mobile-fixed-frame inset-y-0 z-[100] bg-stone-950/75 backdrop-blur-xs flex items-end justify-center">
            <div className="bg-white w-full rounded-t-3xl shadow-2xl border-t-2 border-stone-900/15 overflow-hidden flex flex-col h-[95dvh] pb-safe">
              {/* Drag handle */}
              <div className="w-10 h-1 bg-stone-300 rounded-full mx-auto mt-2 mb-1 shrink-0" />

              {/* Header */}
              <div className="px-3.5 py-2 border-b border-stone-100 flex items-center justify-between bg-white shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-xl ${
                      isGreen ? 'bg-emerald-600' : 'bg-indigo-600'
                    } text-white flex items-center justify-center shadow-xs shrink-0`}
                  >
                    <MapIcon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-heading font-extrabold text-sm text-stone-900 truncate flex items-center gap-1.5">
                      <span>{label}</span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md text-white ${
                          isGreen ? 'bg-emerald-600' : 'bg-indigo-600'
                        }`}
                      >
                        {isGreen ? 'A' : 'B'}
                      </span>
                    </h3>
                    <p className="text-[11px] text-stone-500 truncate">
                      Search {SERVICE_AREA.name}, tap/hold map, or drag pin
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPicker(false)}
                  className="p-2 rounded-full hover:bg-stone-100 text-stone-500 hover:text-stone-800 cursor-pointer min-w-[40px] min-h-[40px] flex items-center justify-center"
                  aria-label="Close map picker"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Search Bar + Locate Me inside Modal */}
              <div className="px-3 py-2 bg-stone-50 border-b border-stone-200/80 relative shrink-0 space-y-1.5">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    {modalSearching ? (
                      <Loader2 className="w-4 h-4 text-indigo-500 animate-spin absolute left-3 top-1/2 -translate-y-1/2" />
                    ) : (
                      <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    )}
                    <input
                      type="text"
                      value={modalQuery}
                      onChange={(e) => {
                        setModalQuery(e.target.value);
                        setModalSearchError(null);
                      }}
                      placeholder={`Search landmark, colony, or street in ${SERVICE_AREA.name}…`}
                      className="w-full pl-9 pr-8 py-2 bg-white border border-stone-200 rounded-xl text-xs text-stone-900 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-indigo-300 min-h-[42px]"
                    />
                    {modalQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setModalQuery('');
                          setModalResults([]);
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 text-xs cursor-pointer"
                        aria-label="Clear search"
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleLocateMe(true)}
                    disabled={isLocating}
                    className="px-3 py-2 bg-white border border-stone-200 hover:bg-indigo-50 text-indigo-700 rounded-xl text-xs font-bold flex items-center gap-1 shrink-0 min-h-[42px] cursor-pointer disabled:opacity-60"
                    title="Use my current location"
                    aria-label="Use my current location"
                  >
                    {isLocating ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Crosshair className="w-4 h-4" />
                    )}
                    <span className="hidden xs:inline">GPS</span>
                  </button>
                </div>

                {/* Modal Search Empty Message */}
                {!modalSearching && modalQuery.trim().length >= 3 && modalResults.length === 0 && modalLocalMatches.length === 0 && !modalSearchError && (
                  <div className="text-[11px] text-stone-600 bg-white border border-stone-200 rounded-xl px-2.5 py-1.5">
                    {SERVICE_AREA.messages.noResults}
                  </div>
                )}

                {/* Search/GPS Error Banner */}
                {(gpsError || modalSearchError) && (
                  <div className="flex items-start gap-1.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-2.5 py-1.5 text-[11px]">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span className="flex-1">{gpsError || modalSearchError}</span>
                  </div>
                )}

                {/* Modal Search Results Overlay */}
                {(modalResults.length > 0 || modalLocalMatches.length > 0) && (
                  <div className="absolute left-3 right-3 top-full mt-1 bg-white rounded-2xl shadow-2xl border border-stone-200 max-h-56 overflow-y-auto divide-y divide-stone-100 z-[600]">
                    {modalResults.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectModalSearchResult(item)}
                        className="w-full px-3 py-2.5 text-left hover:bg-indigo-50/60 flex items-start gap-2 cursor-pointer min-h-[44px]"
                      >
                        <Search className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-stone-900 truncate">{item.name}</div>
                          <div className="text-[10px] text-stone-500 truncate">{item.subtitle}</div>
                        </div>
                      </button>
                    ))}
                    {modalLocalMatches.map((loc) => (
                      <button
                        key={loc.pickupPointId || loc.name}
                        type="button"
                        onClick={() => {
                          setModalQuery('');
                          setModalResults([]);
                          inspectCoordinates(loc.lat, loc.lng, {
                            presetName: loc.name,
                            presetAddress: loc.address || loc.landmark,
                            presetType: 'pickupPoint',
                            presetPickupId: loc.pickupPointId,
                            skipReverse: true,
                            panZoom: 16,
                          });
                        }}
                        className="w-full px-3 py-2.5 text-left hover:bg-emerald-50/60 flex items-start gap-2 cursor-pointer min-h-[44px]"
                      >
                        <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-stone-900 truncate">{loc.name}</div>
                          <div className="text-[10px] text-emerald-700 truncate">Saved Pickup • {loc.landmark}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Interactive Map Canvas */}
              <div className="w-full h-[38%] min-h-[200px] shrink-0 relative">
                <LazyInteractiveMap
                  activePin={modalPin}
                  nearbySaved={nearbySaved}
                  nearbyLandmarks={nearbyLandmarks}
                  activePinMode={isGreen ? 'pickup' : 'dropoff'}
                  className="w-full h-full rounded-none border-0"
                  showAllAgraPins={false}
                  showSearchAndFilters={false}
                  allowCustomPinDrop={true}
                  hideInternalOverlay={true}
                  focusTarget={focusTarget}
                  onPinDrop={(lat, lng) => inspectCoordinates(lat, lng)}
                  onSuggestionSelect={handlePickNearbySuggestion}
                />
              </div>

              {/* BOTTOM SHEET: Selected Spot + Nearby Pickup Suggestions + Landmarks + Note */}
              <div className="flex-1 min-h-0 overflow-y-auto bg-white border-t-2 border-stone-200 px-3.5 py-3 space-y-3">
                {/* Active Pin Card & "Use this exact spot" */}
                <div className="p-3 rounded-2xl bg-stone-50 border border-stone-200 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-stone-200 text-stone-700">
                          {getLocationTypeLabel(modalPin?.type)}
                        </span>
                        {reverseLoading && (
                          <span className="text-[10px] text-indigo-600 flex items-center gap-1">
                            <Loader2 className="w-3 h-3 animate-spin" /> Finding address…
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-heading font-extrabold text-stone-900 mt-1 truncate">
                        {modalPin?.name || 'Move the pin to pick a spot'}
                      </div>
                      <div className="text-[11px] text-stone-500 leading-snug">
                        {modalPin?.address || modalPin?.landmark}
                      </div>
                      {reverseError && (
                        <div className="text-[10px] text-amber-700 mt-1 flex items-center gap-1">
                          <AlertCircle className="w-3 h-3 shrink-0" />
                          <span>{reverseError}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!modalPin}
                    onClick={() => {
                      if (!modalPin) return;
                      commitPoint({
                        ...modalPin,
                        type: modalPin.type || 'custom',
                      });
                    }}
                    className={`w-full py-2.5 px-4 rounded-xl text-xs font-extrabold text-white shadow-sm flex items-center justify-center gap-1.5 cursor-pointer min-h-[44px] disabled:opacity-50 ${
                      isGreen
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-indigo-600 hover:bg-indigo-700'
                    }`}
                  >
                    <Check className="w-4 h-4" />
                    <span>
                      {modalPin?.type === 'pickupPoint'
                        ? 'Use this pickup point'
                        : modalPin?.type === 'landmark'
                        ? 'Use this landmark'
                        : 'Use this exact spot'}
                    </span>
                  </button>
                </div>

                {/* Optional Meeting-Spot Note (max 80 chars) */}
                {allowMeetingNote && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-bold text-stone-700 flex items-center gap-1">
                        <MessageSquare className="w-3.5 h-3.5 text-indigo-500" />
                        <span>Meeting spot note (optional)</span>
                      </label>
                      <span className="text-[10px] font-semibold text-stone-400 tabular-nums">
                        {meetingNote.length}/{MAX_NOTE_LENGTH}
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={MAX_NOTE_LENGTH}
                      value={meetingNote}
                      onChange={(e) => setMeetingNote(e.target.value.slice(0, MAX_NOTE_LENGTH))}
                      placeholder='e.g. "Near the main gate, by the tea stall"'
                      className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-800 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-indigo-300 min-h-[40px]"
                    />
                  </div>
                )}

                {/* 1. Nearest Saved Pickup Points (within 1.5 km) */}
                <div className="space-y-1.5">
                  <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-teal-800 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-teal-600" />
                    <span>Nearest Saved Pickup Points</span>
                  </h4>

                  {nearbySaved.length > 0 ? (
                    <div className="space-y-1.5">
                      {nearbySaved.map((item, idx) => {
                        const isSelected =
                          modalPin?.type === 'pickupPoint' &&
                          modalPin.pickupPointId === item.pickupPointId;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handlePickNearbySuggestion(item)}
                            className={`w-full p-2.5 rounded-2xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer min-h-[48px] ${
                              isSelected
                                ? 'bg-teal-50 border-teal-500 ring-1 ring-teal-300'
                                : idx === 0
                                ? 'bg-teal-50/40 border-teal-200 hover:bg-teal-50'
                                : 'bg-white border-stone-200 hover:bg-stone-50'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-bold text-stone-900 truncate">
                                  {item.name}
                                </span>
                                {idx === 0 && (
                                  <span className="text-[9px] font-extrabold bg-teal-600 text-white px-1.5 py-0.5 rounded-md">
                                    Closest
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-stone-500 truncate">
                                {item.subtitle}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-[11px] font-extrabold text-teal-800 tabular-nums">
                                {formatDistance(item.distanceMeters)}
                              </div>
                              <div className="text-[10px] text-stone-500 flex items-center justify-end gap-0.5">
                                <Footprints className="w-2.5 h-2.5" />
                                <span>{item.walkMinutes} min walk</span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-3 rounded-2xl bg-amber-50/80 border border-amber-200 text-xs text-amber-900">
                      No saved pickup points nearby. Pick a suggested landmark or use your exact spot.
                    </div>
                  )}
                </div>

                {/* 2. Nearby Real-World Landmarks (Overpass within 500 m) */}
                <div className="space-y-1.5 pb-2">
                  <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
                    <Landmark className="w-3.5 h-3.5 text-amber-600" />
                    <span>Nearby Landmarks (500 m)</span>
                    {landmarksLoading && <Loader2 className="w-3 h-3 animate-spin text-amber-600" />}
                  </h4>

                  {landmarksError && (
                    <div className="text-[11px] text-amber-700 bg-amber-50/70 border border-amber-200 rounded-xl p-2 flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{landmarksError}</span>
                    </div>
                  )}

                  {!landmarksLoading && nearbyLandmarks.length === 0 && !landmarksError && (
                    <p className="text-[11px] text-stone-500 px-1">
                      No named landmarks mapped within 500 m. You can still use your exact spot.
                    </p>
                  )}

                  {nearbyLandmarks.length > 0 && (
                    <div className="space-y-1.5">
                      {nearbyLandmarks.map((item) => {
                        const isSelected =
                          modalPin?.type === 'landmark' &&
                          modalPin.name === item.name &&
                          Math.abs(modalPin.lat - item.lat) < 0.0001;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handlePickNearbySuggestion(item)}
                            className={`w-full p-2.5 rounded-2xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer min-h-[48px] ${
                              isSelected
                                ? 'bg-amber-50 border-amber-500 ring-1 ring-amber-300'
                                : 'bg-white border-stone-200 hover:bg-stone-50'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-bold text-stone-900 truncate">
                                {item.name}
                              </div>
                              <div className="text-[10px] text-stone-500 truncate">
                                {item.subtitle}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-[11px] font-extrabold text-amber-800 tabular-nums">
                                {formatDistance(item.distanceMeters)}
                              </div>
                              <div className="text-[10px] text-stone-500">
                                {item.walkMinutes} min walk
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
