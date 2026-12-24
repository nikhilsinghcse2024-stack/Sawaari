/**
 * Single source of truth for Sawaari's supported city / service area.
 * To expand to another city later, update this config object only.
 */
export interface ServiceAreaBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface ServiceAreaConfig {
  name: string;
  center: [number, number]; // [lat, lng]
  bounds: ServiceAreaBounds;
  countryCode: string;
  defaultZoom: number;
  minZoom: number;
  maxBoundsPaddingDeg: number;
  messages: {
    outsideArea: string;
    outsideGps: string;
    noResults: string;
    publishOutside: string;
  };
}

export const SERVICE_AREA: ServiceAreaConfig = {
  name: 'Agra',
  center: [27.1767, 78.0081],
  bounds: {
    south: 27.05,
    // Widened from 77.85 to 77.77 so Sharda University Agra (77.8375),
    // Runakta (77.8284), Keetham Lake (77.8172), and Farah (77.7850) are all covered.
    west: 77.77,
    north: 27.35,
    east: 78.20,
  },
  countryCode: 'in',
  defaultZoom: 12,
  minZoom: 10,
  maxBoundsPaddingDeg: 0.035,
  messages: {
    outsideArea: 'Sawaari currently works within Agra.',
    outsideGps: "You're outside Agra. Pick a pickup spot in Agra instead.",
    noResults: 'No places found in Agra. Try a nearby landmark or drop a pin on the map.',
    publishOutside: 'Sawaari currently works within Agra. Please choose both pickup and destination inside Agra.',
  },
};

export function isInsideServiceArea(
  lat: unknown,
  lng: unknown,
  bounds: ServiceAreaBounds = SERVICE_AREA.bounds
): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return (
    lat >= bounds.south &&
    lat <= bounds.north &&
    lng >= bounds.west &&
    lng <= bounds.east
  );
}

export function clampToServiceArea(
  lat: number,
  lng: number,
  bounds: ServiceAreaBounds = SERVICE_AREA.bounds
): { lat: number; lng: number } {
  const safeLat = Number.isFinite(lat) ? lat : SERVICE_AREA.center[0];
  const safeLng = Number.isFinite(lng) ? lng : SERVICE_AREA.center[1];
  return {
    lat: Math.min(bounds.north, Math.max(bounds.south, safeLat)),
    lng: Math.min(bounds.east, Math.max(bounds.west, safeLng)),
  };
}

/**
 * Leaflet maxBounds tuple [[south, west], [north, east]], slightly padded
 * so users can pan comfortably near the edge of Agra without scrolling worldwide.
 */
export function getServiceAreaLeafletBounds(
  paddingDeg: number = SERVICE_AREA.maxBoundsPaddingDeg
): [[number, number], [number, number]] {
  const { south, west, north, east } = SERVICE_AREA.bounds;
  return [
    [south - paddingDeg, west - paddingDeg],
    [north + paddingDeg, east + paddingDeg],
  ];
}

/** Photon bbox format: west,south,east,north */
export function getPhotonBbox(): string {
  const { west, south, east, north } = SERVICE_AREA.bounds;
  return `${west},${south},${east},${north}`;
}

/** Nominatim viewbox format: west,north,east,south */
export function getNominatimViewbox(): string {
  const { west, north, east, south } = SERVICE_AREA.bounds;
  return `${west},${north},${east},${south}`;
}
