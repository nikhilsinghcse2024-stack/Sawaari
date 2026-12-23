import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  CAMPUS_LOCATIONS,
  AGRA_LOCATION_CATEGORIES,
  findNearestAgraLocation
} from '../data/campusLocations';
import { LocationPoint } from '../types';
import { LazyInteractiveMap } from './LazyInteractiveMap';
import {
  MapPin,
  Search,
  Check,
  Navigation2,
  Map as MapIcon,
  Compass,
  X,
  Layers,
  Sparkles
} from 'lucide-react';

interface LocationInputProps {
  label: string;
  placeholder: string;
  value: LocationPoint | null;
  onChange: (point: LocationPoint) => void;
  accentColor?: 'emerald' | 'indigo';
}

export const LocationInput: React.FC<LocationInputProps> = ({
  label,
  placeholder,
  value,
  onChange,
  accentColor = 'indigo',
}) => {
  const [query, setQuery] = useState(value ? value.name : '');
  const [isOpen, setIsOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [showMapPickerModal, setShowMapPickerModal] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (value) {
      setQuery(value.name);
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

  const filtered = CAMPUS_LOCATIONS.filter((loc) => {
    const matchesCat = selectedCategory === 'all' || loc.category === selectedCategory;
    if (!matchesCat) return false;
    const q = query.toLowerCase().trim();
    if (!q) return true;
    return (
      loc.name.toLowerCase().includes(q) ||
      loc.landmark.toLowerCase().includes(q)
    );
  });

  const handleSelect = (loc: LocationPoint) => {
    setQuery(loc.name);
    onChange(loc);
    setIsOpen(false);
  };

  const handleCustomUse = () => {
    if (!query.trim()) return;
    // Base coords: Sharda University or approximate Agra center
    const baseLat = 27.2000;
    const baseLng = 77.9800;
    const customPoint: LocationPoint = {
      name: query.trim(),
      landmark: 'Custom Agra Pinpoint',
      lat: baseLat + (Math.random() - 0.5) * 0.05,
      lng: baseLng + (Math.random() - 0.5) * 0.05,
      category: 'custom',
    };
    onChange(customPoint);
    setIsOpen(false);
  };

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser.');
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        const { latitude, longitude } = pos.coords;
        const nearest = findNearestAgraLocation(latitude, longitude);
        const myPoint: LocationPoint = {
          name: `My Live Location (near ${nearest.location.name})`,
          landmark: `Approx. ${nearest.distanceKm} km from ${nearest.location.name}`,
          lat: latitude,
          lng: longitude,
          category: 'custom',
        };
        handleSelect(myPoint);
      },
      () => {
        setIsLocating(false);
        // Fallback to Sharda University Agra Main Gate
        handleSelect(CAMPUS_LOCATIONS[0]);
      },
      { timeout: 7000 }
    );
  };

  const isGreen = accentColor === 'emerald';

  const getBadgeMeta = (category?: string) => {
    switch (category) {
      case 'campus':
        return { label: 'Campus', bg: 'bg-emerald-100 text-emerald-800' };
      case 'transit':
        return { label: 'Station/ISBT', bg: 'bg-blue-100 text-blue-800' };
      case 'junction':
        return { label: 'Crossing', bg: 'bg-indigo-100 text-indigo-800' };
      case 'market':
        return { label: 'Market', bg: 'bg-purple-100 text-purple-800' };
      case 'residential':
        return { label: 'Colony', bg: 'bg-cyan-100 text-cyan-800' };
      case 'landmark':
        return { label: 'Heritage', bg: 'bg-pink-100 text-pink-800' };
      default:
        return { label: 'Agra', bg: 'bg-stone-100 text-stone-700' };
    }
  };

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Label and Map Picker Shortcut */}
      <div className="flex items-center justify-between mb-1.5">
        <label className="text-xs font-bold text-stone-700 uppercase tracking-wider flex items-center gap-1.5">
          <span className={`w-2 h-2 rounded-full ${isGreen ? 'bg-emerald-500' : 'bg-indigo-500'}`} />
          <span>{label}</span>
          {value && (
            <span className="text-[10px] font-normal normal-case text-emerald-600 flex items-center gap-0.5">
              <Check className="w-3 h-3" /> Pinned
            </span>
          )}
        </label>

        <button
          type="button"
          onClick={() => setShowMapPickerModal(true)}
          className="text-[11px] font-bold text-indigo-600 hover:text-indigo-700 flex items-center gap-1 hover:underline cursor-pointer"
          title="Open interactive map with all Agra pinpoints"
        >
          <MapIcon className="w-3.5 h-3.5 text-indigo-500" />
          <span>Pick on Agra Map</span>
        </button>
      </div>

      {/* Input Field with Icons */}
      <div className="relative flex items-center">
        <div className="absolute left-3.5 text-stone-400 pointer-events-none">
          <MapPin className={`w-4 h-4 ${isGreen ? 'text-emerald-600' : 'text-indigo-500'}`} />
        </div>

        <input
          type="text"
          value={query}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          placeholder={placeholder}
          className={`w-full pl-10 pr-16 py-2.5 bg-white rounded-xl border text-sm text-stone-800 placeholder-stone-400 focus:outline-none focus:ring-2 shadow-2xs transition-all ${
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
                setIsOpen(true);
              }}
              className="text-stone-400 hover:text-stone-600 text-xs p-1"
            >
              ✕
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowMapPickerModal(true)}
            className="p-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-600 transition-colors"
            title="Open Agra Map"
          >
            <MapIcon className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Selected Landmark Note */}
      {value && value.landmark && (
        <p className="text-[11px] text-stone-500 mt-1 pl-1 flex items-center gap-1">
          <Navigation2 className="w-3 h-3 text-stone-400 shrink-0" />
          <span className="truncate">{value.landmark}</span>
        </p>
      )}

      {/* AUTOCOMPLETE DROPDOWN */}
      {isOpen && (
        <div className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-white rounded-2xl shadow-xl border border-stone-200/90 overflow-hidden max-h-72 flex flex-col animate-in fade-in zoom-in-95 duration-150">
          
          {/* Header with Category Filter Chips */}
          <div className="p-2 bg-stone-50/95 border-b border-stone-100 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-stone-500 px-1">
              <span>AGRA PINPOINTS ({filtered.length})</span>
              <button
                type="button"
                onClick={handleLocateMe}
                className="text-indigo-600 hover:underline flex items-center gap-1 font-bold text-[10px] normal-case"
              >
                <Compass className="w-3 h-3" />
                <span>{isLocating ? 'Locating...' : 'Locate Me'}</span>
              </button>
            </div>

            {/* Category Filter Chips */}
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
              {AGRA_LOCATION_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    selectedCategory === cat.id
                      ? 'bg-stone-900 text-white shadow-xs'
                      : 'bg-white text-stone-600 hover:bg-stone-200 border border-stone-200'
                  }`}
                >
                  <span>{cat.icon} {cat.label.split(' ')[0]}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Location List */}
          <div className="overflow-y-auto flex-1 divide-y divide-stone-50">
            {filtered.length > 0 ? (
              filtered.map((loc, idx) => {
                const isItemChosen = value?.name === loc.name;
                const badge = getBadgeMeta(loc.category);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSelect(loc)}
                    className={`w-full px-3 py-2 text-left flex items-start gap-2.5 transition-colors cursor-pointer ${
                      isItemChosen ? 'bg-indigo-50/90' : 'hover:bg-stone-50'
                    }`}
                  >
                    <div className={`mt-0.5 p-1 rounded-md shrink-0 ${isItemChosen ? 'bg-indigo-500 text-white' : 'bg-stone-100 text-stone-500'}`}>
                      <MapPin className="w-3.5 h-3.5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-stone-900 truncate">
                          {loc.name}
                        </span>
                        <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded-md ${badge.bg}`}>
                          {badge.label}
                        </span>
                      </div>
                      <div className="text-[11px] text-stone-500 truncate mt-0.5">
                        {loc.landmark}
                      </div>
                    </div>
                    {isItemChosen && (
                      <Check className="w-4 h-4 text-indigo-600 shrink-0 self-center" />
                    )}
                  </button>
                );
              })
            ) : (
              <div className="p-4 text-center space-y-2">
                <p className="text-xs text-stone-500">
                  No predefined Agra pinpoint matched "{query}".
                </p>
                <div className="flex flex-col gap-1.5 items-center">
                  <button
                    type="button"
                    onClick={handleCustomUse}
                    className="text-xs font-bold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
                  >
                    Use "{query}" as Custom Agra Pinpoint
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      setShowMapPickerModal(true);
                    }}
                    className="text-xs font-semibold text-stone-700 bg-stone-100 hover:bg-stone-200 px-3 py-1.5 rounded-xl transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <MapIcon className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Drop pin on Agra Map</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Footer: Open Interactive Map Bar */}
          <div className="p-2 bg-stone-50 border-t border-stone-100 flex items-center justify-between">
            <span className="text-[10px] text-stone-400">
              Covering 60+ Sharda & Agra hubs
            </span>
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                setShowMapPickerModal(true);
              }}
              className="text-xs font-bold text-indigo-600 hover:text-indigo-700 flex items-center gap-1 cursor-pointer"
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Full Agra Map</span>
            </button>
          </div>
        </div>
      )}

      {/* FULL AGRA INTERACTIVE PINPOINT PICKER MODAL (Portal to document.body to prevent parent container clipping/overlapping) */}
      {showMapPickerModal && typeof document !== 'undefined' && createPortal(
        <div className="mobile-fixed-frame inset-y-0 z-[100] bg-stone-950/75 backdrop-blur-xs flex items-end justify-center">
          <div className="bg-white w-full rounded-t-3xl shadow-2xl border-t border-stone-200 overflow-hidden flex flex-col h-[90dvh] pb-safe">
            <div className="w-10 h-1 bg-stone-300 rounded-full mx-auto mt-2.5 mb-1 shrink-0" />
            {/* Modal Header */}
            <div className="px-3.5 py-2.5 border-b border-stone-100 flex items-center justify-between bg-stone-50/90 shrink-0">
              <div className="flex items-center gap-2">
                <div className={`w-8 h-8 rounded-xl ${isGreen ? 'bg-emerald-600' : 'bg-indigo-600'} text-white flex items-center justify-center shadow-xs`}>
                  <MapIcon className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-heading font-extrabold text-sm text-stone-900 flex items-center gap-1.5">
                    <span>{label}</span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md text-white uppercase tracking-wider ${isGreen ? 'bg-emerald-600' : 'bg-indigo-600'}`}>
                      {isGreen ? 'Point A' : 'Point B'}
                    </span>
                  </h3>
                  <p className="text-[11px] text-stone-500">
                    Tap any marker or tap anywhere across Agra city & Sharda campus
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowMapPickerModal(false)}
                className="p-1.5 rounded-full hover:bg-stone-200 text-stone-400 hover:text-stone-700 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Map Canvas with All Agra Pins */}
            <div className="w-full flex-1 min-h-0 relative flex flex-col overflow-hidden">
              <LazyInteractiveMap
                singlePoint={value}
                fromPoint={isGreen ? value : null}
                toPoint={!isGreen ? value : null}
                activePinMode={isGreen ? 'pickup' : 'dropoff'}
                className="w-full h-full rounded-none border-0 min-h-0 flex-1"
                showAllAgraPins={true}
                showSearchAndFilters={true}
                allowCustomPinDrop={true}
                onSelectPickup={
                  isGreen
                    ? (chosenPoint) => {
                        handleSelect(chosenPoint);
                        setShowMapPickerModal(false);
                      }
                    : undefined
                }
                onSelectDropoff={
                  !isGreen
                    ? (chosenPoint) => {
                        handleSelect(chosenPoint);
                        setShowMapPickerModal(false);
                      }
                    : undefined
                }
              />
            </div>

            {/* Modal Bottom Instruction */}
            <div className="p-3 bg-stone-50 border-t border-stone-100 flex items-center justify-between text-xs shrink-0">
              <div className="flex items-center gap-1.5 text-stone-600">
                <Sparkles className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span className="text-[11px] sm:text-xs">Tap pin to select, or tap anywhere in Agra to set custom pin.</span>
              </div>
              <button
                type="button"
                onClick={() => setShowMapPickerModal(false)}
                className="px-3.5 py-1.5 bg-stone-900 text-white text-xs font-bold rounded-xl hover:bg-black transition-colors cursor-pointer shrink-0"
              >
                Done
              </button>
            </div>

          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
