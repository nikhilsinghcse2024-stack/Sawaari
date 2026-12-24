import React, { useEffect, useRef, useState, useMemo } from 'react';
import L from 'leaflet';
import { LocationPoint } from '../types';
import {
  AGRA_LOCATION_CATEGORIES,
  getSavedPickupPoints,
} from '../data/campusLocations';
import {
  SERVICE_AREA,
  isInsideServiceArea,
  getServiceAreaLeafletBounds,
} from '../config/serviceArea';
import {
  NearbySuggestion,
  fetchDrivingRoute,
  formatDistance,
  haversineMeters,
  reverseGeocode,
  searchPlaces,
  PlaceSuggestion,
  findNearbySavedPickupPoints,
  normalizeLocationPoint,
} from '../services/freeGeoService';
import {
  Search,
  Navigation,
  X,
  Compass,
  Layers,
  ChevronUp,
  ChevronDown,
  CheckCircle,
  ZoomIn,
  Loader2,
  AlertCircle,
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
  // Enhanced props for worldwide picker & nearby suggestions
  activePin?: LocationPoint | null;
  nearbySaved?: NearbySuggestion[];
  nearbyLandmarks?: NearbySuggestion[];
  onPinDrop?: (lat: number, lng: number) => void;
  onSuggestionSelect?: (suggestion: NearbySuggestion) => void;
  focusTarget?: { lat: number; lng: number; zoom?: number; key?: string } | null;
  hideInternalOverlay?: boolean;
  onRouteInfo?: (info: { distanceMeters: number; durationSeconds: number; isFallback: boolean } | null) => void;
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
  activePin,
  nearbySaved = [],
  nearbyLandmarks = [],
  onPinDrop,
  onSuggestionSelect,
  focusTarget,
  hideInternalOverlay = false,
  onRouteInfo,
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const pinsLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const nearbyLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const routeLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const lastFittedRouteRef = useRef<string>('');
  const lastFocusKeyRef = useRef<string>('');
  const routeAbortRef = useRef<AbortController | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const reverseAbortRef = useRef<AbortController | null>(null);

  const [internalPinMode, setInternalPinMode] = useState<'pickup' | 'dropoff'>(
    fromPoint && !toPoint ? 'dropoff' : 'pickup'
  );
  const currentPinMode = externalActivePinMode !== undefined ? externalActivePinMode : internalPinMode;

  const handleSetPinMode = (mode: 'pickup' | 'dropoff') => {
    if (onPinModeChange) onPinModeChange(mode);
    setInternalPinMode(mode);
  };

  // Overlay filter & search state (used when not inside external picker modal)
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [remoteResults, setRemoteResults] = useState<PlaceSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [selectedPin, setSelectedPin] = useState<LocationPoint | null>(singlePoint || null);
  const [customNameInput, setCustomNameInput] = useState<string>('');
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [mapNotice, setMapNotice] = useState<string | null>(null);
  const [isExpandedFilters, setIsExpandedFilters] = useState<boolean>(false);
  const [routeStatus, setRouteStatus] = useState<{ distanceMeters: number; durationSeconds: number; isFallback: boolean } | null>(null);

  const savedPickupPoints = useMemo(() => getSavedPickupPoints(), []);

  const latestPropsRef = useRef({
    onSelectPickup,
    onSelectDropoff,
    onSelectLocation,
    currentPinMode,
    onPinDrop,
    onSuggestionSelect,
    hideInternalOverlay,
  });

  useEffect(() => {
    latestPropsRef.current = {
      onSelectPickup,
      onSelectDropoff,
      onSelectLocation,
      currentPinMode,
      onPinDrop,
      onSuggestionSelect,
      hideInternalOverlay,
    };
  });

  useEffect(() => {
    if (singlePoint) {
      setSelectedPin(singlePoint);
      setCustomNameInput(singlePoint.name);
    }
  }, [singlePoint]);

  useEffect(() => {
    if (selectedPin) {
      setCustomNameInput(selectedPin.name);
    }
  }, [selectedPin]);

  // Debounced worldwide search inside standalone map overlay
  useEffect(() => {
    if (hideInternalOverlay || !showSearchAndFilters) return;
    const q = searchQuery.trim();
    if (q.length < 3) {
      setRemoteResults([]);
      setIsSearching(false);
      return;
    }

    const timer = setTimeout(async () => {
      searchAbortRef.current?.abort();
      const ctrl = new AbortController();
      searchAbortRef.current = ctrl;
      setIsSearching(true);
      try {
        const res = await searchPlaces(q, {
          biasLat: isInsideServiceArea(selectedPin?.lat, selectedPin?.lng) ? selectedPin!.lat : SERVICE_AREA.center[0],
          biasLng: isInsideServiceArea(selectedPin?.lat, selectedPin?.lng) ? selectedPin!.lng : SERVICE_AREA.center[1],
          limit: 5,
          signal: ctrl.signal,
        });
        if (!ctrl.signal.aborted) {
          setRemoteResults(res.data);
          if (res.error) setMapNotice(res.error);
          else if (res.data.length === 0) setMapNotice(SERVICE_AREA.messages.noResults);
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setMapNotice('Search is slow right now. Tap anywhere on the map to drop a pin.');
        }
      } finally {
        if (!ctrl.signal.aborted) setIsSearching(false);
      }
    }, 400);

    return () => {
      clearTimeout(timer);
      searchAbortRef.current?.abort();
    };
  }, [searchQuery, hideInternalOverlay, showSearchAndFilters]);

  const getCategoryMeta = (category?: string, type?: string) => {
    if (type === 'custom') return { color: '#f59e0b', icon: '📍', label: 'Exact Spot' };
    switch (category) {
      case 'campus':
        return { color: '#059669', icon: '🎓', label: 'Campus' };
      case 'transit':
        return { color: '#2563eb', icon: '🚆', label: 'Transit' };
      case 'junction':
        return { color: '#4f46e5', icon: '🚦', label: 'Crossing' };
      case 'market':
        return { color: '#7c3aed', icon: '🛍️', label: 'Market' };
      case 'residential':
        return { color: '#0891b2', icon: '🏘️', label: 'Area' };
      case 'landmark':
        return { color: '#db2777', icon: '🏛️', label: 'Landmark' };
      case 'custom':
        return { color: '#f59e0b', icon: '📍', label: 'Exact Spot' };
      default:
        return { color: '#ea580c', icon: '📍', label: 'Pin' };
    }
  };

  const visibleSavedLocations = useMemo(() => {
    return savedPickupPoints.filter((loc) => {
      const matchesCat = selectedCategory === 'all' || loc.category === selectedCategory;
      if (!matchesCat) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        loc.name.toLowerCase().includes(q) ||
        loc.landmark.toLowerCase().includes(q)
      );
    });
  }, [savedPickupPoints, selectedCategory, searchQuery]);

  // Reverse geocode a standalone pin drop cleanly without blocking UI
  const handleStandalonePinDrop = async (lat: number, lng: number) => {
    const {
      onPinDrop: pinDropCb,
      onSelectPickup: pickCb,
      onSelectDropoff: dropCb,
      onSelectLocation: locCb,
      currentPinMode: mode,
      hideInternalOverlay: externalMode,
    } = latestPropsRef.current;

    if (pinDropCb) {
      if (!isInsideServiceArea(lat, lng)) {
        setMapNotice(SERVICE_AREA.messages.outsideArea);
        pinDropCb(lat, lng); // Let external parent show notice & snap back cleanly
        return;
      }
      pinDropCb(lat, lng);
      if (externalMode) return;
    }

    if (!isInsideServiceArea(lat, lng)) {
      setMapNotice(SERVICE_AREA.messages.outsideArea);
      // Snap map back toward last valid pin or Agra center
      const snapTo: [number, number] =
        selectedPin && isInsideServiceArea(selectedPin.lat, selectedPin.lng)
          ? [selectedPin.lat, selectedPin.lng]
          : SERVICE_AREA.center;
      mapInstanceRef.current?.panTo(snapTo, { animate: true });
      return;
    }

    const nearby = findNearbySavedPickupPoints(lat, lng, 1500, 1)[0];
    const initialPoint: LocationPoint = normalizeLocationPoint({
      name: nearby && nearby.distanceMeters < 100 ? nearby.name : `Pinned Spot (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
      landmark: nearby ? `${formatDistance(nearby.distanceMeters)} from ${nearby.name}` : 'Fetching address...',
      address: `Lat ${lat.toFixed(5)}, Lng ${lng.toFixed(5)}`,
      lat,
      lng,
      category: 'custom',
      type: 'custom',
    });

    setSelectedPin(initialPoint);
    setCustomNameInput(initialPoint.name);

    reverseAbortRef.current?.abort();
    const ctrl = new AbortController();
    reverseAbortRef.current = ctrl;
    try {
      const rev = await reverseGeocode(lat, lng, ctrl.signal);
      if (ctrl.signal.aborted) return;
      const resolved = normalizeLocationPoint({
        name: rev.data.name || initialPoint.name,
        landmark: rev.data.area || rev.data.city || rev.data.address,
        address: rev.data.address,
        lat,
        lng,
        category: 'custom',
        type: 'custom',
      });
      setSelectedPin(resolved);
      setCustomNameInput(resolved.name);
      if (rev.error) setMapNotice(rev.error);

      if (!externalMode && !pinDropCb) {
        if (mode === 'pickup' && pickCb) {
          pickCb(resolved);
          if (locCb) locCb(resolved, 'from');
        } else if (mode === 'dropoff' && dropCb) {
          dropCb(resolved);
          if (locCb) locCb(resolved, 'to');
        }
      }
    } catch {
      // Ignore abort / keep exact coordinates
    }
  };

  // 1. Initialize Leaflet Map Instance (with required OSM attribution VISIBLE!)
  useEffect(() => {
    if (!mapContainerRef.current) return;

    if ((mapContainerRef.current as any)._leaflet_id && !mapInstanceRef.current) {
      (mapContainerRef.current as any)._leaflet_id = null;
    }

    if (!mapInstanceRef.current) {
      try {
        const initialCenter: [number, number] =
          activePin && isInsideServiceArea(activePin.lat, activePin.lng)
            ? [activePin.lat, activePin.lng]
            : fromPoint && isInsideServiceArea(fromPoint.lat, fromPoint.lng)
            ? [fromPoint.lat, fromPoint.lng]
            : toPoint && isInsideServiceArea(toPoint.lat, toPoint.lng)
            ? [toPoint.lat, toPoint.lng]
            : singlePoint && isInsideServiceArea(singlePoint.lat, singlePoint.lng)
            ? [singlePoint.lat, singlePoint.lng]
            : SERVICE_AREA.center;

        const map = L.map(mapContainerRef.current, {
          center: initialCenter,
          zoom: activePin || singlePoint ? 14 : SERVICE_AREA.defaultZoom,
          minZoom: SERVICE_AREA.minZoom,
          maxBounds: getServiceAreaLeafletBounds(),
          maxBoundsViscosity: 0.9,
          zoomControl: interactive,
          dragging: interactive,
          scrollWheelZoom: interactive,
          attributionControl: true, // Required OpenStreetMap attribution
        });

        map.attributionControl.setPrefix(false);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
        }).addTo(map);

        pinsLayerGroupRef.current = L.layerGroup().addTo(map);
        nearbyLayerGroupRef.current = L.layerGroup().addTo(map);
        routeLayerGroupRef.current = L.layerGroup().addTo(map);

        // Tap/long-press to position a pin ONLY inside the dedicated single-field Map Picker modal
        // (prevents accidental clicks on embedded preview/explorer maps from overwriting Pickup)
        if (allowCustomPinDrop && interactive && hideInternalOverlay) {
          map.on('click', (e: L.LeafletMouseEvent) => {
            handleStandalonePinDrop(e.latlng.lat, e.latlng.lng);
          });
          map.on('contextmenu', (e: L.LeafletMouseEvent) => {
            handleStandalonePinDrop(e.latlng.lat, e.latlng.lng);
          });
        }

        mapInstanceRef.current = map;
      } catch (err) {
        console.warn('Leaflet map initialization warning:', err);
      }
    }

    const resizeObserver = new ResizeObserver(() => {
      mapInstanceRef.current?.invalidateSize();
    });
    if (mapContainerRef.current) {
      resizeObserver.observe(mapContainerRef.current);
    }

    const timers = [
      setTimeout(() => mapInstanceRef.current?.invalidateSize(), 60),
      setTimeout(() => mapInstanceRef.current?.invalidateSize(), 180),
      setTimeout(() => mapInstanceRef.current?.invalidateSize(), 400),
    ];

    return () => {
      resizeObserver.disconnect();
      timers.forEach(clearTimeout);
      routeAbortRef.current?.abort();
      searchAbortRef.current?.abort();
      reverseAbortRef.current?.abort();
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [interactive, allowCustomPinDrop]);

  // 1b. Handle external focus requests (search suggestion selected / Locate Me)
  useEffect(() => {
    if (!focusTarget || !mapInstanceRef.current) return;
    const key = focusTarget.key || `${focusTarget.lat.toFixed(5)}_${focusTarget.lng.toFixed(5)}_${focusTarget.zoom || 15}`;
    if (lastFocusKeyRef.current === key) return;
    lastFocusKeyRef.current = key;
    mapInstanceRef.current.setView([focusTarget.lat, focusTarget.lng], focusTarget.zoom ?? 15, {
      animate: true,
    });
  }, [focusTarget]);

  // 2. Render Pins, Nearby Suggestions & Active Draggable Pin
  useEffect(() => {
    const map = mapInstanceRef.current;
    const pinsLayer = pinsLayerGroupRef.current;
    const nearbyLayer = nearbyLayerGroupRef.current;
    if (!map || !pinsLayer || !nearbyLayer) return;

    pinsLayer.clearLayers();
    nearbyLayer.clearLayers();

    const createMarkerIcon = (
      loc: Partial<LocationPoint> & { name: string },
      opts: {
        isPickup?: boolean;
        isDropoff?: boolean;
        isActive?: boolean;
        isClosestSaved?: boolean;
        isNearbySaved?: boolean;
        isNearbyLandmark?: boolean;
        distanceLabel?: string;
      } = {}
    ) => {
      const meta = getCategoryMeta(loc.category, loc.type);
      let bg = meta.color;
      let symbol = meta.icon;
      let shortName = loc.name.length > 22 ? loc.name.slice(0, 20) + '…' : loc.name;
      let showLabel = false;
      let sizeClass = 'w-7 h-7 text-xs';
      let ringClass = 'ring-black/15';
      let zIndex = 10;

      if (opts.isPickup) {
        bg = '#059669';
        symbol = 'A';
        shortName = `Pickup: ${shortName}`;
        showLabel = true;
        sizeClass = 'w-8 h-8 text-xs';
        ringClass = 'ring-emerald-300 scale-110';
        zIndex = 900;
      } else if (opts.isDropoff) {
        bg = '#4f46e5';
        symbol = 'B';
        shortName = `Drop: ${shortName}`;
        showLabel = true;
        sizeClass = 'w-8 h-8 text-xs';
        ringClass = 'ring-indigo-300 scale-110';
        zIndex = 900;
      } else if (opts.isActive) {
        bg = currentPinMode === 'dropoff' ? '#4f46e5' : '#059669';
        symbol = currentPinMode === 'dropoff' ? 'B' : 'A';
        showLabel = true;
        shortName = 'Drag to adjust';
        sizeClass = 'w-9 h-9 text-sm';
        ringClass = 'ring-amber-300 scale-110';
        zIndex = 1000;
      } else if (opts.isClosestSaved) {
        bg = '#0d9488';
        symbol = '★';
        showLabel = true;
        shortName = opts.distanceLabel ? `Closest • ${opts.distanceLabel}` : 'Closest Pickup';
        sizeClass = 'w-8 h-8 text-xs';
        ringClass = 'ring-teal-300 ring-4';
        zIndex = 700;
      } else if (opts.isNearbySaved) {
        bg = '#0f766e';
        symbol = 'P';
        sizeClass = 'w-6 h-6 text-[10px]';
        ringClass = 'ring-teal-200';
        zIndex = 500;
      } else if (opts.isNearbyLandmark) {
        bg = '#d97706';
        symbol = '•';
        sizeClass = 'w-5 h-5 text-xs';
        ringClass = 'ring-amber-200';
        zIndex = 400;
      }

      return L.divIcon({
        className: 'custom-map-pin',
        html: `
          <div class="relative flex flex-col items-center cursor-pointer" style="z-index:${zIndex};">
            ${
              showLabel
                ? `<div class="px-2 py-0.5 rounded-full text-[10px] font-extrabold text-white shadow-md mb-0.5 whitespace-nowrap border border-white/80" style="background-color:${bg};">${shortName}</div>`
                : ''
            }
            <div class="${sizeClass} rounded-full flex items-center justify-center text-white font-black shadow-md border-2 border-white ring-2 ${ringClass}" style="background-color:${bg};">
              <span>${symbol}</span>
            </div>
            <div class="w-2 h-1 rounded-full bg-stone-900/30 mt-0.5"></div>
          </div>
        `,
        iconSize: [44, 52],
        iconAnchor: [22, 48],
      });
    };

    // A. Render Saved Pickup Points (when enabled and not cluttered by nearby mode)
    if (showAllAgraPins && nearbySaved.length === 0) {
      visibleSavedLocations.forEach((loc) => {
        const isFrom = fromPoint && haversineMeters(fromPoint.lat, fromPoint.lng, loc.lat, loc.lng) < 15;
        const isTo = toPoint && haversineMeters(toPoint.lat, toPoint.lng, loc.lat, loc.lng) < 15;
        if (isFrom || isTo) return;
        const isSel = selectedPin && haversineMeters(selectedPin.lat, selectedPin.lng, loc.lat, loc.lng) < 15;
        const marker = L.marker([loc.lat, loc.lng], {
          icon: createMarkerIcon(loc, { isActive: Boolean(isSel && !activePin) }),
        });
        marker.on('click', () => {
          setSelectedPin(loc);
          setCustomNameInput(loc.name);
          const { onSelectPickup: pCb, onSelectDropoff: dCb, onSelectLocation: lCb, currentPinMode: mode } = latestPropsRef.current;
          if (mode === 'pickup' && pCb) {
            pCb(loc);
            if (lCb) lCb(loc, 'from');
          } else if (mode === 'dropoff' && dCb) {
            dCb(loc);
            if (lCb) lCb(loc, 'to');
          }
        });
        pinsLayer.addLayer(marker);
      });
    }

    // B. Render Nearby Suggested Saved Pickup Points (closest highlighted!)
    nearbySaved.forEach((item, index) => {
      const marker = L.marker([item.lat, item.lng], {
        icon: createMarkerIcon(item.point, {
          isClosestSaved: index === 0,
          isNearbySaved: index > 0,
          distanceLabel: formatDistance(item.distanceMeters),
        }),
      });
      marker.bindTooltip(`${item.name} (${formatDistance(item.distanceMeters)})`, {
        direction: 'top',
        offset: [0, -34],
      });
      marker.on('click', () => {
        if (latestPropsRef.current.onSuggestionSelect) {
          latestPropsRef.current.onSuggestionSelect(item);
        }
      });
      nearbyLayer.addLayer(marker);
    });

    // C. Render Nearby Overpass Landmarks
    nearbyLandmarks.forEach((item) => {
      const marker = L.marker([item.lat, item.lng], {
        icon: createMarkerIcon(item.point, { isNearbyLandmark: true }),
      });
      marker.bindTooltip(`${item.name} • ${item.kindLabel} (${formatDistance(item.distanceMeters)})`, {
        direction: 'top',
        offset: [0, -28],
      });
      marker.on('click', () => {
        if (latestPropsRef.current.onSuggestionSelect) {
          latestPropsRef.current.onSuggestionSelect(item);
        }
      });
      nearbyLayer.addLayer(marker);
    });

    // D. Active draggable pin for external picker modal
    if (activePin) {
      const activeMarker = L.marker([activePin.lat, activePin.lng], {
        icon: createMarkerIcon(activePin, { isActive: true }),
        draggable: interactive,
      });
      activeMarker.on('dragend', (e) => {
        const pos = e.target.getLatLng();
        if (latestPropsRef.current.onPinDrop) {
          latestPropsRef.current.onPinDrop(pos.lat, pos.lng);
        }
      });
      pinsLayer.addLayer(activeMarker);
    }

    // E. Render selected custom pin in standalone mode
    if (!activePin && selectedPin && !fromPoint && !toPoint) {
      const customMarker = L.marker([selectedPin.lat, selectedPin.lng], {
        icon: createMarkerIcon(selectedPin, { isActive: true }),
        draggable: interactive,
      });
      customMarker.on('dragend', (e) => {
        const pos = e.target.getLatLng();
        handleStandalonePinDrop(pos.lat, pos.lng);
      });
      pinsLayer.addLayer(customMarker);
    }
  }, [
    visibleSavedLocations,
    nearbySaved,
    nearbyLandmarks,
    activePin,
    selectedPin,
    fromPoint,
    toPoint,
    showAllAgraPins,
    interactive,
    currentPinMode,
  ]);

  // 3. Render From / To Markers & OSRM Route (with dashed straight-line fallback)
  useEffect(() => {
    const map = mapInstanceRef.current;
    const routeLayer = routeLayerGroupRef.current;
    if (!map || !routeLayer) return;

    routeAbortRef.current?.abort();
    routeLayer.clearLayers();

    if (activePin) {
      setRouteStatus(null);
      onRouteInfo?.(null);
      return;
    }

    const createEndpointIcon = (loc: LocationPoint, kind: 'pickup' | 'dropoff') => {
      const bg = kind === 'pickup' ? '#059669' : '#4f46e5';
      const letter = kind === 'pickup' ? 'A' : 'B';
      const shortName = loc.name.length > 20 ? loc.name.slice(0, 18) + '…' : loc.name;
      return L.divIcon({
        className: 'custom-map-pin',
        html: `
          <div class="relative flex flex-col items-center cursor-pointer" style="z-index:950;">
            <div class="px-2 py-0.5 rounded-full text-[10px] font-black text-white shadow-lg mb-0.5 whitespace-nowrap border border-white/80" style="background-color:${bg};">
              ${kind === 'pickup' ? 'Pickup' : 'Drop'}: ${shortName}
            </div>
            <div class="w-8 h-8 rounded-full flex items-center justify-center text-white font-black text-xs shadow-lg border-2 border-white ring-2 ${kind === 'pickup' ? 'ring-emerald-300' : 'ring-indigo-300'}" style="background-color:${bg};">${letter}</div>
            <div class="w-2 h-1.5 rounded-full bg-stone-900/35 mt-0.5"></div>
          </div>
        `,
        iconSize: [44, 52],
        iconAnchor: [22, 48],
      });
    };

    if (fromPoint) {
      const fromMarker = L.marker([fromPoint.lat, fromPoint.lng], {
        icon: createEndpointIcon(fromPoint, 'pickup'),
        draggable: interactive && Boolean(onSelectPickup || onSelectLocation),
      });
      fromMarker.on('click', () => {
        setSelectedPin(fromPoint);
        setCustomNameInput(fromPoint.name);
      });
      fromMarker.on('dragend', async (e) => {
        const pos = e.target.getLatLng();
        await handleStandalonePinDrop(pos.lat, pos.lng);
      });
      routeLayer.addLayer(fromMarker);
    }

    if (toPoint) {
      const toMarker = L.marker([toPoint.lat, toPoint.lng], {
        icon: createEndpointIcon(toPoint, 'dropoff'),
        draggable: interactive && Boolean(onSelectDropoff || onSelectLocation),
      });
      toMarker.on('click', () => {
        setSelectedPin(toPoint);
        setCustomNameInput(toPoint.name);
      });
      toMarker.on('dragend', async (e) => {
        const pos = e.target.getLatLng();
        await handleStandalonePinDrop(pos.lat, pos.lng);
      });
      routeLayer.addLayer(toMarker);
    }

    if (fromPoint && toPoint) {
      const fromLatLng: [number, number] = [fromPoint.lat, fromPoint.lng];
      const toLatLng: [number, number] = [toPoint.lat, toPoint.lng];
      const directMeters = haversineMeters(fromPoint.lat, fromPoint.lng, toPoint.lat, toPoint.lng);

      // Draw immediate straight dashed line fallback so user sees connection immediately
      const fallbackLine = L.polyline([fromLatLng, toLatLng], {
        color: '#4f46e5',
        weight: 4,
        opacity: 0.75,
        dashArray: '8, 8',
      }).addTo(routeLayer);

      const routeKey = `${fromPoint.lat.toFixed(4)}_${fromPoint.lng.toFixed(4)}_${toPoint.lat.toFixed(4)}_${toPoint.lng.toFixed(4)}`;
      if (lastFittedRouteRef.current !== routeKey) {
        lastFittedRouteRef.current = routeKey;
        map.fitBounds(L.latLngBounds([fromLatLng, toLatLng]), { padding: [46, 46], maxZoom: 15 });
      }

      // Fetch real road geometry from free OSRM public server
      const ctrl = new AbortController();
      routeAbortRef.current = ctrl;
      fetchDrivingRoute(fromPoint, toPoint, ctrl.signal).then((route) => {
        if (ctrl.signal.aborted || !routeLayerGroupRef.current) return;
        if (route && route.coordinates.length >= 2) {
          routeLayer.removeLayer(fallbackLine);
          const roadLine = L.polyline(route.coordinates, {
            color: '#4f46e5',
            weight: 5,
            opacity: 0.9,
          });
          const mins = Math.max(1, Math.round(route.durationSeconds / 60));
          roadLine.bindTooltip(`🛣️ ${formatDistance(route.distanceMeters)} • ~${mins} min`, {
            permanent: true,
            direction: 'center',
            className: 'bg-stone-900 text-white font-bold text-[10px] px-2 py-0.5 rounded-full shadow-md border-0',
          });
          routeLayer.addLayer(roadLine);
          const info = {
            distanceMeters: route.distanceMeters,
            durationSeconds: route.durationSeconds,
            isFallback: false,
          };
          setRouteStatus(info);
          onRouteInfo?.(info);
        } else {
          fallbackLine.bindTooltip(`📏 ${formatDistance(directMeters)} direct`, {
            permanent: true,
            direction: 'center',
            className: 'bg-stone-800 text-white font-bold text-[10px] px-2 py-0.5 rounded-full shadow-md border-0',
          });
          const info = { distanceMeters: directMeters, durationSeconds: 0, isFallback: true };
          setRouteStatus(info);
          onRouteInfo?.(info);
        }
      });
    } else {
      setRouteStatus(null);
      onRouteInfo?.(null);
    }
  }, [fromPoint, toPoint, activePin, interactive]);

  const handleResetView = () => {
    if (!mapInstanceRef.current) return;
    if (fromPoint && toPoint) {
      mapInstanceRef.current.fitBounds(
        L.latLngBounds([
          [fromPoint.lat, fromPoint.lng],
          [toPoint.lat, toPoint.lng],
        ]),
        { padding: [44, 44], maxZoom: 15 }
      );
    } else {
      mapInstanceRef.current.setView(SERVICE_AREA.center, SERVICE_AREA.defaultZoom, { animate: true });
    }
  };

  const handleZoomToPin = (pin: LocationPoint) => {
    mapInstanceRef.current?.setView([pin.lat, pin.lng], 16, { animate: true });
  };

  const handleLocateMe = () => {
    setMapNotice(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setMapNotice('Location is not supported on this browser. Please search or tap the map instead.');
      return;
    }

    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        const { latitude, longitude } = pos.coords;
        if (!isInsideServiceArea(latitude, longitude)) {
          setMapNotice(SERVICE_AREA.messages.outsideGps);
          mapInstanceRef.current?.setView(SERVICE_AREA.center, SERVICE_AREA.defaultZoom, { animate: true });
          return;
        }
        mapInstanceRef.current?.setView([latitude, longitude], 15, { animate: true });
        handleStandalonePinDrop(latitude, longitude);
      },
      (err) => {
        setIsLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setMapNotice('Location permission denied. Enable it in browser settings, or search / tap the map.');
        } else if (err.code === err.TIMEOUT) {
          setMapNotice('Location timed out. Try again or tap the map directly.');
        } else {
          setMapNotice('Could not get your current location. Search or tap the map to drop a pin.');
        }
      },
      { timeout: 8000, enableHighAccuracy: true }
    );
  };

  const handlePickRemoteSuggestion = (item: PlaceSuggestion) => {
    if (!isInsideServiceArea(item.lat, item.lng)) {
      setMapNotice(SERVICE_AREA.messages.outsideArea);
      return;
    }
    const pt = normalizeLocationPoint({
      name: item.name,
      landmark: item.subtitle,
      address: item.address,
      lat: item.lat,
      lng: item.lng,
      type: item.type,
      category: item.category,
    });
    setSelectedPin(pt);
    setCustomNameInput(pt.name);
    setSearchQuery('');
    setRemoteResults([]);
    mapInstanceRef.current?.setView([pt.lat, pt.lng], 15, { animate: true });
    if (onPinDrop) onPinDrop(pt.lat, pt.lng);
    if (!hideInternalOverlay && !onPinDrop) {
      if (currentPinMode === 'pickup' && onSelectPickup) {
        onSelectPickup(pt);
        if (onSelectLocation) onSelectLocation(pt, 'from');
      } else if (currentPinMode === 'dropoff' && onSelectDropoff) {
        onSelectDropoff(pt);
        if (onSelectLocation) onSelectLocation(pt, 'to');
      }
    }
  };

  return (
    <div
      className={`relative isolate z-0 overflow-hidden shadow-sm border border-stone-200/90 bg-slate-100 flex flex-col min-h-[200px] ${
        showSearchAndFilters && !hideInternalOverlay ? 'has-map-search' : ''
      } ${className}`}
    >
      {/* STANDALONE MAP SEARCH & FILTERS */}
      {showSearchAndFilters && !hideInternalOverlay && (
        <div className="absolute top-2.5 left-2.5 right-2.5 z-[450] space-y-1.5 pointer-events-auto">
          <div className="relative">
            <div className="flex items-center gap-1.5 bg-white/95 backdrop-blur-md px-3 py-1.5 rounded-2xl shadow-md border border-stone-200">
              {isSearching ? (
                <Loader2 className="w-4 h-4 text-indigo-500 animate-spin shrink-0" />
              ) : (
                <Search className="w-4 h-4 text-indigo-500 shrink-0" />
              )}
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setMapNotice(null);
                }}
                placeholder={`Search any place in ${SERVICE_AREA.name}...`}
                className="w-full text-xs text-stone-800 placeholder-stone-400 bg-transparent focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setRemoteResults([]);
                  }}
                  className="text-stone-400 hover:text-stone-600 p-0.5 text-xs cursor-pointer"
                  aria-label="Clear search"
                >
                  ✕
                </button>
              )}
              <button
                type="button"
                onClick={handleLocateMe}
                className={`p-1.5 rounded-xl transition-colors shrink-0 cursor-pointer ${
                  isLocating
                    ? 'bg-indigo-600 text-white'
                    : 'bg-stone-100 hover:bg-indigo-50 text-stone-600 hover:text-indigo-600'
                }`}
                title="Use my current location"
                aria-label="Use my current location"
              >
                <Navigation className={`w-3.5 h-3.5 ${isLocating ? 'animate-pulse' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setIsExpandedFilters(!isExpandedFilters)}
                className={`p-1.5 rounded-xl transition-colors shrink-0 text-xs font-bold flex items-center gap-0.5 cursor-pointer ${
                  selectedCategory !== 'all' || isExpandedFilters
                    ? 'bg-indigo-100 text-indigo-700'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                }`}
                title="Toggle saved pickup filters"
                aria-label="Toggle saved pickup filters"
              >
                <Layers className="w-3.5 h-3.5" />
                {isExpandedFilters ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
            </div>

            {remoteResults.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1 bg-white rounded-2xl shadow-xl border border-stone-200 max-h-48 overflow-y-auto divide-y divide-stone-100 z-50">
                {remoteResults.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handlePickRemoteSuggestion(item)}
                    className="w-full px-3 py-2 text-left hover:bg-indigo-50/60 transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-bold text-stone-900 truncate">{item.name}</div>
                    <div className="text-[10px] text-stone-500 truncate">{item.subtitle}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {isExpandedFilters && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar pt-0.5">
              {AGRA_LOCATION_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap shadow-xs transition-all flex items-center gap-1 cursor-pointer ${
                    selectedCategory === cat.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white/95 text-stone-700 hover:bg-white border border-stone-200/80'
                  }`}
                >
                  <span>{cat.icon}</span>
                  <span>{cat.label}</span>
                </button>
              ))}
            </div>
          )}

          {mapNotice && (
            <div className="flex items-center justify-between gap-2 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-2.5 py-1.5 text-[11px] font-medium shadow-sm">
              <div className="flex items-center gap-1.5 min-w-0">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span className="truncate">{mapNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setMapNotice(null)}
                className="text-amber-700 hover:text-amber-900 font-bold cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>
          )}
        </div>
      )}

      {/* LEAFLET MAP CANVAS */}
      <div
        ref={mapContainerRef}
        className="h-full w-full flex-1 min-h-[180px] relative"
        style={{ zIndex: 1 }}
      />

      {/* Quick Reset Button */}
      {!hideInternalOverlay && (
        <div
          className={`absolute right-2.5 z-[420] flex flex-col items-end gap-1 pointer-events-auto ${
            showSearchAndFilters
              ? isExpandedFilters
                ? 'top-32'
                : 'top-16'
              : 'top-2.5'
          }`}
        >
          <button
            type="button"
            onClick={handleResetView}
            className="bg-white/95 backdrop-blur-xs px-2.5 py-1 rounded-xl text-[10px] font-bold text-stone-700 shadow-sm border border-stone-200 hover:bg-stone-50 flex items-center gap-1 cursor-pointer"
            title="Fit route or reset to campus"
          >
            <Compass className="w-3 h-3 text-indigo-600" />
            <span>{fromPoint && toPoint ? 'Fit Route' : 'Reset'}</span>
          </button>
          {routeStatus && (
            <span className="bg-stone-900/80 text-white px-2 py-0.5 rounded-full text-[9px] font-semibold shadow-xs">
              {formatDistance(routeStatus.distanceMeters)}
              {routeStatus.isFallback ? ' direct' : ' road'}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
