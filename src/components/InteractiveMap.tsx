import React, { useEffect, useRef, useState, useMemo } from 'react';
import L from 'leaflet';
import { LocationPoint } from '../types';
import {
  CAMPUS_LOCATIONS,
  AGRA_LOCATION_CATEGORIES,
  calculateDistanceKm,
  findNearestAgraLocation,
  LocationCategory
} from '../data/campusLocations';
import {
  Search,
  Navigation,
  MapPin,
  X,
  Compass,
  Layers,
  ChevronUp,
  ChevronDown,
  CheckCircle,
  ExternalLink,
  ZoomIn
} from 'lucide-react';

interface InteractiveMapProps {
  fromPoint?: LocationPoint | null;
  toPoint?: LocationPoint | null;
  singlePoint?: LocationPoint | null;
  className?: string;
  interactive?: boolean;
  showAllAgraPins?: boolean;
  showSearchAndFilters?: boolean;
  onSelectPickup?: (point: LocationPoint) => void;
  onSelectDropoff?: (point: LocationPoint) => void;
  onSelectLocation?: (point: LocationPoint, role: 'from' | 'to') => void;
  allowCustomPinDrop?: boolean;
  activePinMode?: 'pickup' | 'dropoff' | null;
  onPinModeChange?: (mode: 'pickup' | 'dropoff') => void;
}

export const InteractiveMap: React.FC<InteractiveMapProps> = ({
  fromPoint,
  toPoint,
  singlePoint,
  className = 'h-72 w-full rounded-3xl',
  interactive = true,
  showAllAgraPins = true,
  showSearchAndFilters = true,
  onSelectPickup,
  onSelectDropoff,
  onSelectLocation,
  allowCustomPinDrop = true,
  activePinMode: externalActivePinMode,
  onPinModeChange,
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const pinsLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const routeLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const lastFittedRouteRef = useRef<string>('');

  // Local active pin mode if not controlled externally
  const [internalPinMode, setInternalPinMode] = useState<'pickup' | 'dropoff'>(
    fromPoint && !toPoint ? 'dropoff' : 'pickup'
  );

  const currentPinMode = externalActivePinMode !== undefined ? externalActivePinMode : internalPinMode;

  const handleSetPinMode = (mode: 'pickup' | 'dropoff') => {
    if (onPinModeChange) {
      onPinModeChange(mode);
    }
    setInternalPinMode(mode);
  };

  // Filter & Search states
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedPin, setSelectedPin] = useState<LocationPoint | null>(singlePoint || null);
  const [customNameInput, setCustomNameInput] = useState<string>('');
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [isExpandedFilters, setIsExpandedFilters] = useState<boolean>(false);

  // Keep a ref of latest callbacks and state to avoid stale closures in Leaflet events
  const latestPropsRef = useRef({
    onSelectPickup,
    onSelectDropoff,
    onSelectLocation,
    currentPinMode,
  });

  useEffect(() => {
    latestPropsRef.current = {
      onSelectPickup,
      onSelectDropoff,
      onSelectLocation,
      currentPinMode,
    };
  });

  // Sync selected pin with singlePoint prop if updated from outside
  useEffect(() => {
    if (singlePoint) {
      setSelectedPin(singlePoint);
      setCustomNameInput(singlePoint.name);
    }
  }, [singlePoint]);

  // Whenever selectedPin changes, sync customNameInput
  useEffect(() => {
    if (selectedPin) {
      setCustomNameInput(selectedPin.name);
    }
  }, [selectedPin]);

  // Sharda University Agra reference coords
  const SHARDA_AGRA_COORDS: [number, number] = [27.2492, 77.8375];

  // Helper for category color & icon
  const getCategoryMeta = (category?: string) => {
    switch (category) {
      case 'campus':
        return { color: '#059669', icon: '🎓', label: 'Campus' };
      case 'transit':
        return { color: '#2563eb', icon: '🚆', label: 'Transit' };
      case 'junction':
        return { color: '#ea580c', icon: '🚦', label: 'Crossing' };
      case 'market':
        return { color: '#7c3aed', icon: '🛍️', label: 'Market' };
      case 'residential':
        return { color: '#0891b2', icon: '🏘️', label: 'Colony' };
      case 'landmark':
        return { color: '#db2777', icon: '🏛️', label: 'Heritage' };
      case 'custom':
        return { color: '#f59e0b', icon: '📍', label: 'Custom' };
      default:
        return { color: '#ea580c', icon: '📍', label: 'Agra' };
    }
  };

  // Filtered pin points for the map
  const visibleAgraLocations = useMemo(() => {
    return CAMPUS_LOCATIONS.filter((loc) => {
      const matchesCat = selectedCategory === 'all' || loc.category === selectedCategory;
      if (!matchesCat) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        loc.name.toLowerCase().includes(q) ||
        loc.landmark.toLowerCase().includes(q)
      );
    });
  }, [selectedCategory, searchQuery]);

  // 1. Initialize Leaflet Map Instance
  useEffect(() => {
    if (!mapContainerRef.current) return;

    // Safety check: if container already has a leaflet instance or id, reset it
    if ((mapContainerRef.current as any)._leaflet_id && !mapInstanceRef.current) {
      (mapContainerRef.current as any)._leaflet_id = null;
    }

    if (!mapInstanceRef.current) {
      try {
        const map = L.map(mapContainerRef.current, {
          center: SHARDA_AGRA_COORDS,
          zoom: 12,
          zoomControl: interactive,
          dragging: interactive,
          scrollWheelZoom: interactive,
          attributionControl: false,
        });

        // OpenStreetMap Crisp Humanitarian/Standard Tiles
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; OpenStreetMap contributors',
        }).addTo(map);

        pinsLayerGroupRef.current = L.layerGroup().addTo(map);
        routeLayerGroupRef.current = L.layerGroup().addTo(map);

        // Handle map click for custom pinpoint drop in Agra
        if (allowCustomPinDrop && interactive) {
          map.on('click', (e: L.LeafletMouseEvent) => {
            const { lat, lng } = e.latlng;
            const nearest = findNearestAgraLocation(lat, lng);
            
            let friendlyName = `Agra Point near ${nearest.location.name.split('-')[0].trim()}`;
            if (nearest.distanceKm < 0.12) {
              friendlyName = nearest.location.name;
            }

            const customLocation: LocationPoint = {
              name: friendlyName,
              landmark: `Coordinates: ${lat.toFixed(4)}, ${lng.toFixed(4)} (~${nearest.distanceKm} km from ${nearest.location.name.split('-')[0].trim()})`,
              lat,
              lng,
              category: 'custom',
            };
            
            setSelectedPin(customLocation);
            setCustomNameInput(customLocation.name);

            // If an active mode is explicitly active, directly assign
            const { onSelectPickup: pickCb, onSelectDropoff: dropCb, onSelectLocation: locCb, currentPinMode: mode } = latestPropsRef.current;
            if (mode === 'pickup' && pickCb) {
              pickCb(customLocation);
              if (locCb) locCb(customLocation, 'from');
            } else if (mode === 'dropoff' && dropCb) {
              dropCb(customLocation);
              if (locCb) locCb(customLocation, 'to');
            }
          });
        }

        mapInstanceRef.current = map;
      } catch (err) {
        console.warn('Leaflet map initialization warning:', err);
      }
    }

    // ResizeObserver to seamlessly adapt when modal opens or layout changes
    const resizeObserver = new ResizeObserver(() => {
      mapInstanceRef.current?.invalidateSize();
    });

    if (mapContainerRef.current) {
      resizeObserver.observe(mapContainerRef.current);
    }

    // Staggered invalidateSize passes for smooth rendering inside animated dialogs
    const timers = [
      setTimeout(() => mapInstanceRef.current?.invalidateSize(), 50),
      setTimeout(() => mapInstanceRef.current?.invalidateSize(), 150),
      setTimeout(() => mapInstanceRef.current?.invalidateSize(), 300),
      setTimeout(() => mapInstanceRef.current?.invalidateSize(), 600),
    ];

    return () => {
      resizeObserver.disconnect();
      timers.forEach(clearTimeout);
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [interactive, allowCustomPinDrop]);

  // 2. Render All Agra Pins or Specific Route
  useEffect(() => {
    const map = mapInstanceRef.current;
    const pinsLayer = pinsLayerGroupRef.current;
    const routeLayer = routeLayerGroupRef.current;
    if (!map || !pinsLayer || !routeLayer) return;

    pinsLayer.clearLayers();
    routeLayer.clearLayers();

    // Custom HTML Pin Generator
    const createMarkerIcon = (
      loc: LocationPoint,
      isPickup?: boolean,
      isDropoff?: boolean,
      isSelected?: boolean
    ) => {
      const meta = getCategoryMeta(loc.category);
      let bg = meta.color;
      let symbol = meta.icon;
      let badgeLabel = loc.name.length > 20 ? loc.name.substring(0, 18) + '...' : loc.name;

      if (isPickup) {
        bg = '#059669'; // Emerald Green
        symbol = 'A';
        badgeLabel = `Pickup: ${badgeLabel}`;
      } else if (isDropoff) {
        bg = '#4f46e5'; // Indigo/Purple
        symbol = 'B';
        badgeLabel = `Dropoff: ${badgeLabel}`;
      } else if (isSelected) {
        bg = '#ea580c'; // Vivid Orange
        symbol = '📍';
      }

      const isSpecial = isPickup || isDropoff || isSelected;

      return L.divIcon({
        className: 'custom-map-pin',
        html: `
          <div class="relative flex flex-col items-center group cursor-pointer" style="z-index: ${isSpecial ? 999 : 10};">
            ${
              isSpecial
                ? `<div class="px-2.5 py-0.5 rounded-full text-[10px] font-black text-white shadow-xl mb-0.5 whitespace-nowrap border border-white/60 drop-shadow-md flex items-center gap-1" style="background-color: ${bg};">
                    <span>${isPickup ? '📍' : isDropoff ? '🏁' : '✨'}</span>
                    <span>${badgeLabel}</span>
                  </div>`
                : ''
            }
            <div 
              class="w-7 h-7 rounded-full flex items-center justify-center text-white font-black text-xs shadow-lg border-2 border-white ring-2 ${
                isSpecial ? 'ring-indigo-600 scale-125' : 'ring-black/15'
              } transition-all duration-200"
              style="background-color: ${bg};"
            >
              <span>${symbol}</span>
            </div>
            <div class="w-2 h-1.5 rounded-full bg-stone-900/35 mt-0.5"></div>
          </div>
        `,
        iconSize: [40, 50],
        iconAnchor: [20, 48],
      });
    };

    // Helper to handle pin clicks
    const handlePinClick = (loc: LocationPoint) => {
      setSelectedPin(loc);
      setCustomNameInput(loc.name);

      const { onSelectPickup: pickCb, onSelectDropoff: dropCb, onSelectLocation: locCb, currentPinMode: mode } = latestPropsRef.current;
      if (mode === 'pickup' && pickCb) {
        pickCb(loc);
        if (locCb) locCb(loc, 'from');
      } else if (mode === 'dropoff' && dropCb) {
        dropCb(loc);
        if (locCb) locCb(loc, 'to');
      }
    };

    // A. Always render From Marker if present
    if (fromPoint) {
      const fromLatLng: [number, number] = [fromPoint.lat, fromPoint.lng];
      const isSel = selectedPin && selectedPin.lat === fromPoint.lat && selectedPin.lng === fromPoint.lng;
      const fromMarker = L.marker(fromLatLng, {
        icon: createMarkerIcon(fromPoint, true, false, isSel),
        draggable: interactive,
      });

      fromMarker.on('click', () => handlePinClick(fromPoint));
      fromMarker.on('dragend', (e) => {
        const marker = e.target;
        const pos = marker.getLatLng();
        const nearest = findNearestAgraLocation(pos.lat, pos.lng);
        const updatedPoint: LocationPoint = {
          name: nearest.distanceKm < 0.15 ? nearest.location.name : `Near ${nearest.location.name.split('-')[0].trim()}`,
          landmark: `Drag-adjusted: ~${nearest.distanceKm} km from ${nearest.location.name.split('-')[0].trim()}`,
          lat: pos.lat,
          lng: pos.lng,
          category: 'custom',
        };
        setSelectedPin(updatedPoint);
        setCustomNameInput(updatedPoint.name);
        if (onSelectPickup) onSelectPickup(updatedPoint);
        if (onSelectLocation) onSelectLocation(updatedPoint, 'from');
      });

      routeLayer.addLayer(fromMarker);
    }

    // B. Always render To Marker if present
    if (toPoint) {
      const toLatLng: [number, number] = [toPoint.lat, toPoint.lng];
      const isSel = selectedPin && selectedPin.lat === toPoint.lat && selectedPin.lng === toPoint.lng;
      const toMarker = L.marker(toLatLng, {
        icon: createMarkerIcon(toPoint, false, true, isSel),
        draggable: interactive,
      });

      toMarker.on('click', () => handlePinClick(toPoint));
      toMarker.on('dragend', (e) => {
        const marker = e.target;
        const pos = marker.getLatLng();
        const nearest = findNearestAgraLocation(pos.lat, pos.lng);
        const updatedPoint: LocationPoint = {
          name: nearest.distanceKm < 0.15 ? nearest.location.name : `Near ${nearest.location.name.split('-')[0].trim()}`,
          landmark: `Drag-adjusted: ~${nearest.distanceKm} km from ${nearest.location.name.split('-')[0].trim()}`,
          lat: pos.lat,
          lng: pos.lng,
          category: 'custom',
        };
        setSelectedPin(updatedPoint);
        setCustomNameInput(updatedPoint.name);
        if (onSelectDropoff) onSelectDropoff(updatedPoint);
        if (onSelectLocation) onSelectLocation(updatedPoint, 'to');
      });

      routeLayer.addLayer(toMarker);
    }

    // C. If both From and To points exist, draw route dashed polyline
    if (fromPoint && toPoint) {
      const fromLatLng: [number, number] = [fromPoint.lat, fromPoint.lng];
      const toLatLng: [number, number] = [toPoint.lat, toPoint.lng];

      const routePolyline = L.polyline([fromLatLng, toLatLng], {
        color: '#4f46e5',
        weight: 5,
        opacity: 0.95,
        dashArray: '9, 9',
      });

      const dist = calculateDistanceKm(fromPoint.lat, fromPoint.lng, toPoint.lat, toPoint.lng);
      routePolyline.bindTooltip(`🛣️ ${dist} km campus route`, {
        permanent: true,
        direction: 'center',
        className: 'bg-stone-900 text-white font-bold text-[10px] px-2 py-0.5 rounded-full shadow-md border-0',
      });

      routeLayer.addLayer(routePolyline);

      // Only fit bounds when from/to coordinates change, avoiding view jumping during navigation
      const routeKey = `${fromPoint.lat.toFixed(4)}_${fromPoint.lng.toFixed(4)}_${toPoint.lat.toFixed(4)}_${toPoint.lng.toFixed(4)}`;
      if (lastFittedRouteRef.current !== routeKey) {
        lastFittedRouteRef.current = routeKey;
        const bounds = L.latLngBounds([fromLatLng, toLatLng]);
        map.fitBounds(bounds, { padding: [45, 45], maxZoom: 15 });
      }
    }

    // D. Show all Agra pinpoints if enabled
    if (showAllAgraPins) {
      visibleAgraLocations.forEach((loc) => {
        const isFrom = fromPoint && Math.abs(fromPoint.lat - loc.lat) < 0.0001 && Math.abs(fromPoint.lng - loc.lng) < 0.0001;
        const isTo = toPoint && Math.abs(toPoint.lat - loc.lat) < 0.0001 && Math.abs(toPoint.lng - loc.lng) < 0.0001;
        const isSel = selectedPin && Math.abs(selectedPin.lat - loc.lat) < 0.0001 && Math.abs(selectedPin.lng - loc.lng) < 0.0001;

        // Skip re-adding if already added as from or to marker
        if (isFrom || isTo) return;

        const marker = L.marker([loc.lat, loc.lng], {
          icon: createMarkerIcon(loc, false, false, isSel),
        });

        marker.on('click', () => handlePinClick(loc));
        pinsLayer.addLayer(marker);
      });
    }

    // E. If selected custom dropped pin not in list and not from/to, render it explicitly
    if (
      selectedPin &&
      (!fromPoint || Math.abs(fromPoint.lat - selectedPin.lat) >= 0.0001 || Math.abs(fromPoint.lng - selectedPin.lng) >= 0.0001) &&
      (!toPoint || Math.abs(toPoint.lat - selectedPin.lat) >= 0.0001 || Math.abs(toPoint.lng - selectedPin.lng) >= 0.0001) &&
      !visibleAgraLocations.some(
        (l) => Math.abs(l.lat - selectedPin.lat) < 0.0001 && Math.abs(l.lng - selectedPin.lng) < 0.0001
      )
    ) {
      const customMarker = L.marker([selectedPin.lat, selectedPin.lng], {
        icon: createMarkerIcon(selectedPin, false, false, true),
        draggable: interactive,
      });

      customMarker.on('dragend', (e) => {
        const marker = e.target;
        const pos = marker.getLatLng();
        const nearest = findNearestAgraLocation(pos.lat, pos.lng);
        const updatedPoint: LocationPoint = {
          name: nearest.distanceKm < 0.15 ? nearest.location.name : `Near ${nearest.location.name.split('-')[0].trim()}`,
          landmark: `Drag-adjusted: ~${nearest.distanceKm} km from ${nearest.location.name.split('-')[0].trim()}`,
          lat: pos.lat,
          lng: pos.lng,
          category: 'custom',
        };
        setSelectedPin(updatedPoint);
        setCustomNameInput(updatedPoint.name);
      });

      pinsLayer.addLayer(customMarker);
    }
  }, [visibleAgraLocations, fromPoint, toPoint, selectedPin, showAllAgraPins, interactive]);

  // Center on Agra / Sharda
  const handleResetView = () => {
    if (!mapInstanceRef.current) return;
    mapInstanceRef.current.setView(SHARDA_AGRA_COORDS, 12, { animate: true });
    setSelectedPin(null);
  };

  // Center on Selected Pin
  const handleZoomToPin = (pin: LocationPoint) => {
    if (!mapInstanceRef.current) return;
    mapInstanceRef.current.setView([pin.lat, pin.lng], 16, { animate: true });
  };

  // Live Geolocation / Locate Me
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
        const userLoc: LocationPoint = {
          name: `My Live Location (near ${nearest.location.name})`,
          landmark: `Approx. ${nearest.distanceKm} km from ${nearest.location.name}`,
          lat: latitude,
          lng: longitude,
          category: 'custom',
        };
        setSelectedPin(userLoc);
        mapInstanceRef.current?.setView([latitude, longitude], 15, { animate: true });
      },
      () => {
        setIsLocating(false);
        // Fallback zoom to Sharda Agra
        mapInstanceRef.current?.setView(SHARDA_AGRA_COORDS, 14, { animate: true });
        const shardaPoint = CAMPUS_LOCATIONS[0];
        setSelectedPin(shardaPoint);
      },
      { timeout: 8000, enableHighAccuracy: true }
    );
  };

  // Calculate distance from Sharda University Agra for the selected pin
  const distanceToSharda = selectedPin
    ? calculateDistanceKm(
        SHARDA_AGRA_COORDS[0],
        SHARDA_AGRA_COORDS[1],
        selectedPin.lat,
        selectedPin.lng
      )
    : 0;

  return (
    <div className={`relative overflow-hidden shadow-sm border border-stone-200/90 bg-slate-100 flex flex-col min-h-[240px] ${showSearchAndFilters ? 'has-map-search' : ''} ${className}`}>
      
      {/* MAP TOP CONTROLS & PIN SEARCH BAR */}
      {showSearchAndFilters && (
        <div className="absolute top-2.5 left-2.5 right-2.5 z-20 space-y-1.5 pointer-events-auto">
          
          {/* Quick Search across every pin in Agra */}
          <div className="flex items-center gap-1.5 bg-white/95 backdrop-blur-md px-3 py-1.5 rounded-2xl shadow-md border border-stone-200">
            <Search className="w-4 h-4 text-indigo-500 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Find any pinpoint in Agra (e.g. Sikandra, Cantt, Bhagwan Talkies)..."
              className="w-full text-xs text-stone-800 placeholder-stone-400 bg-transparent focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-stone-400 hover:text-stone-600 p-0.5 text-xs"
              >
                ✕
              </button>
            )}

            {/* Locate Me button */}
            <button
              type="button"
              onClick={handleLocateMe}
              className={`p-1.5 rounded-xl transition-colors shrink-0 ${
                isLocating
                  ? 'bg-indigo-600 text-white animate-spin'
                  : 'bg-stone-100 hover:bg-indigo-50 text-stone-600 hover:text-indigo-600'
              }`}
              title="Locate my position in Agra"
            >
              <Navigation className="w-3.5 h-3.5" />
            </button>

            {/* Filter Toggle */}
            <button
              type="button"
              onClick={() => setIsExpandedFilters(!isExpandedFilters)}
              className={`p-1.5 rounded-xl transition-colors shrink-0 text-xs font-bold flex items-center gap-0.5 ${
                selectedCategory !== 'all' || isExpandedFilters
                  ? 'bg-indigo-100 text-indigo-700'
                  : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
              }`}
              title="Toggle category filters"
            >
              <Layers className="w-3.5 h-3.5" />
              {isExpandedFilters ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          </div>

          {/* Pin Mode Switcher (When both pickup and dropoff callbacks or handlers are provided) */}
          {(onSelectPickup && onSelectDropoff) && (
            <div className="flex items-center gap-1.5 bg-white/90 backdrop-blur-md p-1 rounded-2xl shadow-sm border border-stone-200">
              <button
                type="button"
                onClick={() => handleSetPinMode('pickup')}
                className={`flex-1 py-1.5 px-2 rounded-xl text-[11px] font-black transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
                  currentPinMode === 'pickup'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-stone-600 hover:bg-stone-100'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                <span>Pickup (A)</span>
              </button>

              <button
                type="button"
                onClick={() => handleSetPinMode('dropoff')}
                className={`flex-1 py-1.5 px-2 rounded-xl text-[11px] font-black transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
                  currentPinMode === 'dropoff'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-stone-600 hover:bg-stone-100'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-indigo-400 shrink-0" />
                <span>Dropoff (B)</span>
              </button>
            </div>
          )}

          {/* Category Pills (Expandable or Quick View) */}
          {isExpandedFilters && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar pt-0.5">
              {AGRA_LOCATION_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap shadow-xs transition-all flex items-center gap-1 ${
                    selectedCategory === cat.id
                      ? 'bg-indigo-600 text-white scale-102 ring-1 ring-white'
                      : 'bg-white/90 text-stone-700 hover:bg-white border border-stone-200/80'
                  }`}
                >
                  <span>{cat.icon}</span>
                  <span>{cat.label}</span>
                </button>
              ))}
            </div>
          )}

        </div>
      )}

      {/* LEAFLET MAP CANVAS */}
      <div
        ref={mapContainerRef}
        className="h-full w-full flex-1 min-h-[220px] relative"
        style={{ zIndex: 1 }}
      />

      {/* Floating Pin Count & Quick Reset Badge */}
      <div className={`absolute right-2.5 z-20 flex flex-col items-end gap-1 pointer-events-auto transition-all duration-200 ${
        showSearchAndFilters
          ? isExpandedFilters
            ? 'top-32'
            : (onSelectPickup && onSelectDropoff)
            ? 'top-26'
            : 'top-16'
          : 'top-2.5'
      }`}>
        <button
          type="button"
          onClick={handleResetView}
          className="bg-white/95 backdrop-blur-xs px-2.5 py-1 rounded-xl text-[10px] font-bold text-stone-700 shadow-sm border border-stone-200 hover:bg-stone-50 flex items-center gap-1 cursor-pointer"
          title="Zoom out to whole Agra city"
        >
          <Compass className="w-3 h-3 text-indigo-600" />
          <span>Reset Agra</span>
        </button>

        <span className="bg-stone-900/80 backdrop-blur-xs text-white px-2 py-0.5 rounded-full text-[9px] font-semibold shadow-xs">
          {visibleAgraLocations.length} Agra Pinpoints
        </span>
      </div>

      {/* ACTIVE SELECTED PIN DETAIL DRAWER / BOTTOM CARD */}
      {selectedPin && (
        <div className="absolute bottom-2.5 left-2.5 right-2.5 z-30 bg-white/95 backdrop-blur-md rounded-2xl p-3.5 shadow-xl border border-stone-200 space-y-2.5 pointer-events-auto animate-in fade-in slide-in-from-bottom-2 duration-200">
          
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <div
                className="w-8 h-8 rounded-xl flex items-center justify-center text-sm shadow-xs shrink-0 mt-0.5 text-white"
                style={{ backgroundColor: getCategoryMeta(selectedPin.category).color }}
              >
                {getCategoryMeta(selectedPin.category).icon}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {selectedPin.category === 'custom' ? (
                    <input
                      type="text"
                      value={customNameInput}
                      onChange={(e) => {
                        setCustomNameInput(e.target.value);
                        setSelectedPin((prev) => prev ? { ...prev, name: e.target.value } : null);
                      }}
                      className="font-heading font-extrabold text-xs text-stone-900 bg-stone-50 border border-stone-200 rounded-lg px-2 py-0.5 w-full focus:outline-indigo-500 focus:bg-white"
                      placeholder="Name this Agra spot..."
                    />
                  ) : (
                    <h4 className="font-heading font-extrabold text-xs text-stone-900 truncate">
                      {selectedPin.name}
                    </h4>
                  )}
                  <span
                    className="text-[9px] font-extrabold px-1.5 py-0.2 rounded-md text-white uppercase tracking-wider"
                    style={{ backgroundColor: getCategoryMeta(selectedPin.category).color }}
                  >
                    {getCategoryMeta(selectedPin.category).label}
                  </span>
                </div>
                <p className="text-[11px] text-stone-500 truncate mt-0.5">
                  {selectedPin.landmark}
                </p>
                <p className="text-[10px] text-indigo-600 font-semibold mt-0.5 flex items-center gap-1">
                  <span>📍 {distanceToSharda} km from Sharda University Agra Campus</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleZoomToPin(selectedPin)}
                className="p-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-600 transition-colors"
                title="Zoom into this location"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedPin(null)}
                className="p-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-400 hover:text-stone-700 transition-colors"
                title="Dismiss details"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Action Buttons: Set as Pickup, Set as Dropoff */}
          {(onSelectPickup || onSelectDropoff || onSelectLocation) && (
            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-stone-100">
              {(onSelectPickup || onSelectLocation) && (
                <button
                  type="button"
                  onClick={() => {
                    const finalPoint = { ...selectedPin, name: customNameInput.trim() || selectedPin.name };
                    if (onSelectPickup) onSelectPickup(finalPoint);
                    if (onSelectLocation) onSelectLocation(finalPoint, 'from');
                  }}
                  className="py-2 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs transition-all flex items-center justify-center gap-1 cursor-pointer"
                >
                  <CheckCircle className="w-3.5 h-3.5" />
                  <span>Set as Pickup (A)</span>
                </button>
              )}

              {(onSelectDropoff || onSelectLocation) && (
                <button
                  type="button"
                  onClick={() => {
                    const finalPoint = { ...selectedPin, name: customNameInput.trim() || selectedPin.name };
                    if (onSelectDropoff) onSelectDropoff(finalPoint);
                    if (onSelectLocation) onSelectLocation(finalPoint, 'to');
                  }}
                  className="py-2 px-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs transition-all flex items-center justify-center gap-1 cursor-pointer"
                >
                  <CheckCircle className="w-3.5 h-3.5" />
                  <span>Set as Dropoff (B)</span>
                </button>
              )}
            </div>
          )}

        </div>
      )}

      {/* Tap anywhere hint footer */}
      {allowCustomPinDrop && !selectedPin && (
        <div className="absolute bottom-2 left-2.5 z-20 pointer-events-none text-[10px] text-stone-600 bg-white/85 backdrop-blur-xs px-2 py-0.5 rounded-lg shadow-xs border border-stone-200/80">
          💡 Tap any pin or anywhere in Agra to inspect or set location
        </div>
      )}

    </div>
  );
};
