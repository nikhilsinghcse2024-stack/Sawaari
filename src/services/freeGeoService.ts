import { LocationPoint, LocationPointType } from '../types';
import { getSavedPickupPoints, SHARDA_DEFAULT_COORDS } from '../data/campusLocations';
import {
  SERVICE_AREA,
  isInsideServiceArea,
  getPhotonBbox,
  getNominatimViewbox,
} from '../config/serviceArea';

export { SHARDA_DEFAULT_COORDS, SERVICE_AREA, isInsideServiceArea };

export interface PlaceSuggestion {
  id: string;
  name: string;
  subtitle: string;
  address: string;
  lat: number;
  lng: number;
  source: 'saved' | 'photon' | 'nominatim' | 'overpass';
  type: LocationPointType;
  pickupPointId?: string;
  category?: LocationPoint['category'];
  osmClass?: string;
  osmType?: string;
}

export interface NearbySuggestion {
  id: string;
  name: string;
  subtitle: string;
  address: string;
  lat: number;
  lng: number;
  distanceMeters: number;
  walkMinutes: number;
  type: 'pickupPoint' | 'landmark';
  pickupPointId?: string;
  category?: LocationPoint['category'];
  kindLabel: string;
  point: LocationPoint;
}

export interface DrivingRouteResult {
  coordinates: [number, number][]; // [lat, lng] pairs for Leaflet
  distanceMeters: number;
  durationSeconds: number;
  isFallback?: boolean;
}

export interface BoundingBox {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export interface GeoServiceResult<T> {
  data: T;
  error: string | null;
  source: 'cache' | 'network' | 'fallback' | 'none';
}

// ---------------------------------------------------------------------------
// 1. Exact Haversine Distance, Walk Time & Bounding Box Helpers
// ---------------------------------------------------------------------------

export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  return haversineMeters(lat1, lon1, lat2, lon2) / 1000;
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '—';
  if (meters < 1000) {
    return `${Math.round(meters / 10) * 10 || Math.round(meters)} m`;
  }
  const km = meters / 1000;
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}

export function estimateWalkMinutes(meters: number): number {
  // Average campus walking speed ~4.8 km/h (80 m/min)
  return Math.max(1, Math.round(Math.max(0, meters) / 80));
}

export function formatDistanceAndWalk(meters: number): string {
  const distStr = formatDistance(meters);
  const mins = estimateWalkMinutes(meters);
  return `${distStr}, ${mins} min walk`;
}

export function getBoundingBox(lat: number, lng: number, radiusKm: number): BoundingBox {
  const safeRadius = Math.max(0.1, radiusKm);
  const latDelta = safeRadius / 111.32;
  const cosLat = Math.max(0.1, Math.cos((lat * Math.PI) / 180));
  const lngDelta = safeRadius / (111.32 * cosLat);
  return {
    minLat: Math.max(-90, lat - latDelta),
    maxLat: Math.min(90, lat + latDelta),
    minLng: Math.max(-180, lng - lngDelta),
    maxLng: Math.min(180, lng + lngDelta),
  };
}

export function isValidLatLng(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

// ---------------------------------------------------------------------------
// 2. Legacy-Safe Normalizer & Firestore Payload Builder
// ---------------------------------------------------------------------------

export function normalizeLocationPoint(raw: any): LocationPoint {
  const lat =
    typeof raw?.lat === 'number' && Number.isFinite(raw.lat)
      ? Math.min(90, Math.max(-90, raw.lat))
      : SHARDA_DEFAULT_COORDS[0];
  const lng =
    typeof raw?.lng === 'number' && Number.isFinite(raw.lng)
      ? Math.min(180, Math.max(-180, raw.lng))
      : SHARDA_DEFAULT_COORDS[1];
  const name =
    typeof raw?.name === 'string' && raw.name.trim()
      ? raw.name.trim().slice(0, 200)
      : 'Pinned Location';
  const landmark =
    typeof raw?.landmark === 'string' && raw.landmark.trim()
      ? raw.landmark.trim().slice(0, 300)
      : typeof raw?.address === 'string' && raw.address.trim()
      ? raw.address.trim().slice(0, 300)
      : 'Selected on map';
  const address =
    typeof raw?.address === 'string' && raw.address.trim()
      ? raw.address.trim().slice(0, 300)
      : landmark;
  const rawType = raw?.type;
  const type: LocationPointType =
    rawType === 'pickupPoint' || rawType === 'landmark' || rawType === 'custom'
      ? rawType
      : raw?.pickupPointId
      ? 'pickupPoint'
      : raw?.category === 'custom'
      ? 'custom'
      : 'pickupPoint';
  const pickupPointId =
    typeof raw?.pickupPointId === 'string' && raw.pickupPointId.trim()
      ? raw.pickupPointId.trim().slice(0, 128)
      : undefined;
  const note =
    typeof raw?.note === 'string' && raw.note.trim()
      ? raw.note.trim().slice(0, 80)
      : undefined;
  const validCategories = ['campus', 'transit', 'junction', 'market', 'residential', 'landmark', 'custom'];
  const category = validCategories.includes(raw?.category)
    ? (raw.category as LocationPoint['category'])
    : type === 'custom'
    ? 'custom'
    : type === 'landmark'
    ? 'landmark'
    : 'junction';

  return {
    name,
    landmark,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    category,
    address,
    type,
    ...(pickupPointId ? { pickupPointId } : {}),
    ...(note ? { note } : {}),
  };
}

export function getLocationTypeLabel(type?: LocationPointType): string {
  switch (type) {
    case 'pickupPoint':
      return 'Saved Pickup Point';
    case 'landmark':
      return 'Nearby Landmark';
    case 'custom':
      return 'Exact Custom Spot';
    default:
      return 'Pickup Point';
  }
}

// ---------------------------------------------------------------------------
// 3. Memory + sessionStorage Cache (wrapped safely in try/catch)
// ---------------------------------------------------------------------------

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const MEMORY_CACHE = new Map<string, CacheEntry<any>>();
const STORAGE_PREFIX = 'sawaari_geo_v1:';
const SEARCH_CACHE_TTL_MS = 1000 * 60 * 30; // 30 mins
const REVERSE_CACHE_TTL_MS = 1000 * 60 * 60; // 60 mins
const OVERPASS_CACHE_TTL_MS = 1000 * 60 * 45; // 45 mins
const ROUTE_CACHE_TTL_MS = 1000 * 60 * 60; // 60 mins

function readCache<T>(key: string): T | null {
  const now = Date.now();
  const mem = MEMORY_CACHE.get(key);
  if (mem) {
    if (mem.expiresAt > now) return mem.data as T;
    MEMORY_CACHE.delete(key);
  }
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(STORAGE_PREFIX + key);
      if (raw) {
        const parsed = JSON.parse(raw) as CacheEntry<T>;
        if (parsed && parsed.expiresAt > now) {
          MEMORY_CACHE.set(key, parsed);
          return parsed.data;
        }
        window.sessionStorage.removeItem(STORAGE_PREFIX + key);
      }
    }
  } catch {
    // Ignore storage quota or private mode failures
  }
  return null;
}

function writeCache<T>(key: string, data: T, ttlMs: number): void {
  const entry: CacheEntry<T> = {
    data,
    expiresAt: Date.now() + ttlMs,
  };
  MEMORY_CACHE.set(key, entry);
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(entry));
    }
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export function clearGeoCache(): void {
  MEMORY_CACHE.clear();
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const k = window.sessionStorage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX)) keysToRemove.push(k);
      }
      keysToRemove.forEach((k) => window.sessionStorage.removeItem(k));
    }
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// 4. Polite Rate Limiter (max 1 req/sec per host) & Exponential Backoff
// ---------------------------------------------------------------------------

interface HostState {
  lastRequestAt: number;
  failures: number;
  backoffUntil: number;
  queue: Promise<void>;
}

const HOST_STATES = new Map<string, HostState>();
const MIN_INTERVAL_MS = 1050; // strictly <= 1 req/sec per host

function getHostState(host: string): HostState {
  let state = HOST_STATES.get(host);
  if (!state) {
    state = { lastRequestAt: 0, failures: 0, backoffUntil: 0, queue: Promise.resolve() };
    HOST_STATES.set(host, state);
  }
  return state;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function rateLimitedFetch(
  host: string,
  url: string,
  options: RequestInit & { timeoutMs?: number; skipBackoffCheck?: boolean } = {}
): Promise<Response> {
  const { timeoutMs = 6000, skipBackoffCheck = false, signal: externalSignal, ...fetchOpts } = options;
  const state = getHostState(host);

  if (!skipBackoffCheck && Date.now() < state.backoffUntil) {
    throw new Error(`Temporarily cooling down ${host}`);
  }

  let release!: () => void;
  const prev = state.queue;
  state.queue = new Promise<void>((res) => {
    release = res;
  });

  try {
    await prev;
    if (externalSignal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const elapsed = Date.now() - state.lastRequestAt;
    if (elapsed < MIN_INTERVAL_MS) {
      await sleep(MIN_INTERVAL_MS - elapsed, externalSignal);
    }
    state.lastRequestAt = Date.now();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const response = await fetch(url, {
        ...fetchOpts,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'Accept-Language': 'en',
          ...(fetchOpts.headers || {}),
        },
      });

      if (response.status === 429 || response.status >= 500) {
        state.failures = Math.min(state.failures + 1, 5);
        const backoffMs = Math.min(30000, 1500 * Math.pow(2, state.failures));
        state.backoffUntil = Date.now() + backoffMs;
      } else if (response.ok) {
        state.failures = 0;
        state.backoffUntil = 0;
      }
      return response;
    } catch (err: any) {
      if (err?.name !== 'AbortError' || !externalSignal?.aborted) {
        state.failures = Math.min(state.failures + 1, 5);
        const backoffMs = Math.min(20000, 1200 * Math.pow(2, state.failures));
        state.backoffUntil = Date.now() + backoffMs;
      }
      throw err;
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  } finally {
    release();
  }
}

// ---------------------------------------------------------------------------
// 5. Place Search / Autocomplete (Photon primary + Nominatim fallback)
// ---------------------------------------------------------------------------

function formatPhotonFeature(feature: any): PlaceSuggestion | null {
  const coords = feature?.geometry?.coordinates;
  const props = feature?.properties || {};
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!isValidLatLng(lat, lng)) return null;

  const name =
    props.name ||
    [props.housenumber, props.street].filter(Boolean).join(' ') ||
    props.district ||
    props.city ||
    SERVICE_AREA.name;

  // Concise "area" subtitle (no country/state clutter)
  const areaParts = [
    props.street && props.street !== name ? props.street : null,
    props.district || props.suburb || props.locality,
    props.city && props.city !== name ? props.city : null,
  ].filter(Boolean);

  const uniqueParts: string[] = [];
  for (const part of areaParts) {
    const s = String(part).trim();
    if (s && s.toLowerCase() !== String(name).trim().toLowerCase() && !uniqueParts.includes(s)) {
      uniqueParts.push(s);
    }
  }
  const subtitle = uniqueParts.slice(0, 2).join(', ') || SERVICE_AREA.name;
  const fullAddress = [name, ...uniqueParts].join(', ').slice(0, 300);

  return {
    id: `ph_${props.osm_type || 'x'}_${props.osm_id || `${lat.toFixed(4)}_${lng.toFixed(4)}`}`,
    name: String(name).trim().slice(0, 200),
    subtitle: subtitle.slice(0, 200),
    address: fullAddress,
    lat,
    lng,
    source: 'photon',
    type: 'landmark',
    category: mapOsmToCategory(props.osm_key, props.osm_value),
    osmClass: props.osm_key,
    osmType: props.osm_value,
  };
}

function formatNominatimItem(item: any): PlaceSuggestion | null {
  const lat = Number(item?.lat);
  const lng = Number(item?.lon);
  if (!isValidLatLng(lat, lng)) return null;

  const addr = item?.address || {};
  const display = String(item?.display_name || '');
  const parts = display.split(',').map((p) => p.trim()).filter(Boolean);
  const name = String(item?.name || parts[0] || 'Selected Place').trim();
  const subtitleParts = [
    addr.neighbourhood || addr.suburb || addr.road,
    addr.city || addr.town || addr.village,
  ].filter(Boolean);
  const uniqueParts: string[] = [];
  for (const part of subtitleParts) {
    const s = String(part).trim();
    if (s && s.toLowerCase() !== name.toLowerCase() && !uniqueParts.includes(s)) {
      uniqueParts.push(s);
    }
  }
  const subtitle =
    uniqueParts.slice(0, 2).join(', ') || parts.slice(1, 3).join(', ') || SERVICE_AREA.name;

  return {
    id: `nom_${item?.osm_type || 'x'}_${item?.osm_id || `${lat.toFixed(4)}_${lng.toFixed(4)}`}`,
    name: name.slice(0, 200),
    subtitle: subtitle.slice(0, 200),
    address: display.slice(0, 300) || [name, subtitle].filter(Boolean).join(', '),
    lat,
    lng,
    source: 'nominatim',
    type: 'landmark',
    category: mapOsmToCategory(item?.category || item?.class, item?.type),
    osmClass: item?.category || item?.class,
    osmType: item?.type,
  };
}

function mapOsmToCategory(key?: string, val?: string): LocationPoint['category'] {
  const k = String(key || '').toLowerCase();
  const v = String(val || '').toLowerCase();
  if (v.includes('university') || v.includes('college') || v.includes('school')) return 'campus';
  if (
    k === 'railway' ||
    v.includes('bus') ||
    v.includes('station') ||
    v.includes('metro') ||
    v.includes('halt') ||
    v.includes('terminal') ||
    v.includes('aerodrome')
  ) {
    return 'transit';
  }
  if (v.includes('mall') || k === 'shop' || v.includes('market') || v.includes('fuel')) return 'market';
  if (k === 'tourism' || k === 'historic' || v.includes('monument') || v.includes('attraction') || v.includes('park')) {
    return 'landmark';
  }
  if (v.includes('residential') || v.includes('suburb') || v.includes('neighbourhood')) return 'residential';
  return 'junction';
}

function dedupeSuggestions(items: PlaceSuggestion[]): PlaceSuggestion[] {
  const out: PlaceSuggestion[] = [];
  for (const item of items) {
    const dup = out.some(
      (existing) =>
        existing.name.toLowerCase() === item.name.toLowerCase() &&
        haversineMeters(existing.lat, existing.lng, item.lat, item.lng) < 120
    );
    if (!dup) out.push(item);
  }
  return out;
}

export async function searchPlaces(
  query: string,
  options: {
    biasLat?: number;
    biasLng?: number;
    limit?: number;
    signal?: AbortSignal;
  } = {}
): Promise<GeoServiceResult<PlaceSuggestion[]>> {
  const clean = query.trim();
  if (clean.length < 3) {
    return { data: [], error: null, source: 'none' };
  }

  const biasLat = isInsideServiceArea(options.biasLat, options.biasLng)
    ? options.biasLat!
    : SERVICE_AREA.center[0];
  const biasLng = isInsideServiceArea(options.biasLat, options.biasLng)
    ? options.biasLng!
    : SERVICE_AREA.center[1];
  const maxItems = Math.min(Math.max(options.limit || 8, 1), 10);

  const bboxStr = getPhotonBbox();
  const cacheKey = `search:${SERVICE_AREA.name.toLowerCase()}:${bboxStr}:${clean.toLowerCase()}`;
  const cached = readCache<PlaceSuggestion[]>(cacheKey);
  if (cached) {
    return { data: cached, error: null, source: 'cache' };
  }

  let photonOk = false;

  // 1. Primary: Photon restricted to SERVICE_AREA bbox + biased to center
  try {
    const params = new URLSearchParams({
      q: clean,
      limit: String(Math.max(maxItems, 10)),
      lang: 'en',
      bbox: bboxStr,
      lat: biasLat.toFixed(4),
      lon: biasLng.toFixed(4),
    });
    const res = await rateLimitedFetch(
      'photon.komoot.io',
      `https://photon.komoot.io/api/?${params.toString()}`,
      { timeoutMs: 5500, signal: options.signal }
    );
    if (res.ok) {
      photonOk = true;
      const json = await res.json();
      const features = Array.isArray(json?.features) ? json.features : [];
      const mapped = dedupeSuggestions(
        (features.map(formatPhotonFeature).filter(Boolean) as PlaceSuggestion[]).filter((item) =>
          isInsideServiceArea(item.lat, item.lng)
        )
      ).slice(0, maxItems);
      if (mapped.length > 0) {
        writeCache(cacheKey, mapped, SEARCH_CACHE_TTL_MS);
        return { data: mapped, error: null, source: 'network' };
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError' && options.signal?.aborted) {
      throw err;
    }
    // Fall through to Nominatim
  }

  // 2. Fallback: Nominatim strictly bounded to SERVICE_AREA.bounds & countryCode
  try {
    const params = new URLSearchParams({
      q: clean,
      format: 'jsonv2',
      addressdetails: '1',
      viewbox: getNominatimViewbox(),
      bounded: '1',
      countrycodes: SERVICE_AREA.countryCode,
      limit: String(Math.max(maxItems, 10)),
    });
    const res = await rateLimitedFetch(
      'nominatim.openstreetmap.org',
      `https://nominatim.openstreetmap.org/search?${params.toString()}`,
      { timeoutMs: 6000, signal: options.signal }
    );
    if (res.ok) {
      const json = await res.json();
      const list = Array.isArray(json) ? json : [];
      const mapped = dedupeSuggestions(
        (list.map(formatNominatimItem).filter(Boolean) as PlaceSuggestion[]).filter((item) =>
          isInsideServiceArea(item.lat, item.lng)
        )
      ).slice(0, maxItems);
      writeCache(cacheKey, mapped, SEARCH_CACHE_TTL_MS);
      return { data: mapped, error: null, source: 'fallback' };
    }
  } catch (err: any) {
    if (err?.name === 'AbortError' && options.signal?.aborted) {
      throw err;
    }
    if (photonOk) {
      writeCache(cacheKey, [], SEARCH_CACHE_TTL_MS);
      return { data: [], error: null, source: 'network' };
    }
    return {
      data: [],
      error: `Search service is slow right now. Drop a pin directly in ${SERVICE_AREA.name} on the map.`,
      source: 'none',
    };
  }

  if (photonOk) {
    writeCache(cacheKey, [], SEARCH_CACHE_TTL_MS);
    return { data: [], error: null, source: 'network' };
  }

  return {
    data: [],
    error: `Search service is temporarily unavailable. Drop a pin directly in ${SERVICE_AREA.name} on the map.`,
    source: 'none',
  };
}

// ---------------------------------------------------------------------------
// 6. Reverse Geocoding (Nominatim primary + Photon fallback)
// ---------------------------------------------------------------------------

export interface ReverseGeocodeResult {
  name: string;
  address: string;
  area: string;
  city: string;
}

export async function reverseGeocode(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<GeoServiceResult<ReverseGeocodeResult>> {
  const safeLat = Number(lat.toFixed(5));
  const safeLng = Number(lng.toFixed(5));
  const fallback: ReverseGeocodeResult = {
    name: `Pinned Spot (${safeLat.toFixed(4)}, ${safeLng.toFixed(4)})`,
    address: `Lat ${safeLat.toFixed(5)}, Lng ${safeLng.toFixed(5)}`,
    area: '',
    city: '',
  };

  if (!isValidLatLng(lat, lng)) {
    return { data: fallback, error: 'Invalid coordinates', source: 'none' };
  }

  const cacheKey = `rev:${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = readCache<ReverseGeocodeResult>(cacheKey);
  if (cached) {
    return { data: cached, error: null, source: 'cache' };
  }

  // 1. Primary: Nominatim reverse
  try {
    const params = new URLSearchParams({
      format: 'jsonv2',
      lat: String(safeLat),
      lon: String(safeLng),
      zoom: '18',
      addressdetails: '1',
    });
    const res = await rateLimitedFetch(
      'nominatim.openstreetmap.org',
      `https://nominatim.openstreetmap.org/reverse?${params.toString()}`,
      { timeoutMs: 5500, signal }
    );
    if (res.ok) {
      const json = await res.json();
      const addr = json?.address || {};
      const display = String(json?.display_name || '').trim();
      const area = String(addr.neighbourhood || addr.suburb || addr.road || addr.locality || '').trim();
      const city = String(addr.city || addr.town || addr.village || addr.county || addr.state || '').trim();
      const name = String(
        json?.name ||
          addr.amenity ||
          addr.building ||
          addr.shop ||
          addr.road ||
          area ||
          display.split(',')[0] ||
          fallback.name
      ).trim();

      const result: ReverseGeocodeResult = {
        name: name.slice(0, 200),
        address: (display || [name, area, city].filter(Boolean).join(', ')).slice(0, 300),
        area,
        city,
      };
      writeCache(cacheKey, result, REVERSE_CACHE_TTL_MS);
      return { data: result, error: null, source: 'network' };
    }
  } catch (err: any) {
    if (err?.name === 'AbortError' && signal?.aborted) {
      throw err;
    }
  }

  // 2. Fallback: Photon reverse
  try {
    const res = await rateLimitedFetch(
      'photon.komoot.io',
      `https://photon.komoot.io/reverse?lat=${safeLat}&lon=${safeLng}&lang=en`,
      { timeoutMs: 5000, signal }
    );
    if (res.ok) {
      const json = await res.json();
      const feat = Array.isArray(json?.features) ? json.features[0] : null;
      const mapped = feat ? formatPhotonFeature(feat) : null;
      if (mapped) {
        const result: ReverseGeocodeResult = {
          name: mapped.name,
          address: mapped.address,
          area: feat?.properties?.district || feat?.properties?.street || '',
          city: feat?.properties?.city || feat?.properties?.state || '',
        };
        writeCache(cacheKey, result, REVERSE_CACHE_TTL_MS);
        return { data: result, error: null, source: 'fallback' };
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError' && signal?.aborted) {
      throw err;
    }
  }

  return {
    data: fallback,
    error: 'Could not fetch street address right now — exact pin coordinates are saved.',
    source: 'none',
  };
}

// ---------------------------------------------------------------------------
// 7. Nearby Saved Pickup Points (in-memory cached, ZERO per-move Firestore reads)
// ---------------------------------------------------------------------------

export function findNearbySavedPickupPoints(
  lat: number,
  lng: number,
  radiusMeters = 1500,
  maxResults = 5
): NearbySuggestion[] {
  if (!isValidLatLng(lat, lng) || !isInsideServiceArea(lat, lng)) return [];
  const savedPoints = getSavedPickupPoints();
  const candidates: NearbySuggestion[] = [];

  for (const loc of savedPoints) {
    if (!isInsideServiceArea(loc.lat, loc.lng)) continue;
    const distanceMeters = haversineMeters(lat, lng, loc.lat, loc.lng);
    if (distanceMeters <= radiusMeters) {
      const walkMinutes = estimateWalkMinutes(distanceMeters);
      candidates.push({
        id: loc.pickupPointId || `saved_${loc.lat.toFixed(4)}_${loc.lng.toFixed(4)}`,
        name: loc.name,
        subtitle: loc.landmark,
        address: loc.address || loc.landmark,
        lat: loc.lat,
        lng: loc.lng,
        distanceMeters,
        walkMinutes,
        type: 'pickupPoint',
        pickupPointId: loc.pickupPointId,
        category: loc.category,
        kindLabel:
          loc.category === 'campus'
            ? 'Campus Point'
            : loc.category === 'transit'
            ? 'Transit Hub'
            : loc.category === 'junction'
            ? 'Crossing'
            : loc.category === 'market'
            ? 'Market'
            : 'Saved Point',
        point: normalizeLocationPoint({
          ...loc,
          type: 'pickupPoint',
        }),
      });
    }
  }

  return candidates.sort((a, b) => a.distanceMeters - b.distanceMeters).slice(0, maxResults);
}

// ---------------------------------------------------------------------------
// 8. Nearby Real-World Landmarks (Overpass API within ~500m + Photon fallback)
// ---------------------------------------------------------------------------

function describeOsmLandmark(tags: Record<string, string>): { label: string; category: LocationPoint['category'] } {
  if (tags.highway === 'bus_stop' || tags.public_transport === 'platform' || tags.amenity === 'bus_station') {
    return { label: 'Bus Stop', category: 'transit' };
  }
  if (tags.railway === 'station' || tags.railway === 'subway_entrance' || tags.railway === 'halt' || tags.station === 'subway') {
    return { label: 'Metro / Rail Station', category: 'transit' };
  }
  if (tags.barrier === 'gate' || tags.entrance) {
    return { label: 'Gate / Entrance', category: 'campus' };
  }
  if (tags.amenity === 'fuel') {
    return { label: 'Petrol Pump', category: 'market' };
  }
  if (tags.amenity === 'college' || tags.amenity === 'university' || tags.amenity === 'school') {
    return { label: 'College / Campus', category: 'campus' };
  }
  if (tags.shop === 'mall' || tags.shop === 'supermarket' || tags.shop === 'department_store') {
    return { label: 'Mall / Store', category: 'market' };
  }
  if (tags.shop) {
    return { label: 'Shop', category: 'market' };
  }
  if (tags.amenity === 'hospital' || tags.amenity === 'clinic') {
    return { label: 'Hospital / Clinic', category: 'landmark' };
  }
  return { label: 'Landmark', category: 'landmark' };
}

export async function fetchNearbyLandmarks(
  lat: number,
  lng: number,
  radiusMeters = 500,
  signal?: AbortSignal
): Promise<GeoServiceResult<NearbySuggestion[]>> {
  if (!isValidLatLng(lat, lng) || !isInsideServiceArea(lat, lng)) {
    return { data: [], error: null, source: 'none' };
  }

  // Round to ~110m grid to minimize Overpass calls
  const gridKey = `ovp:${SERVICE_AREA.name.toLowerCase()}:${lat.toFixed(3)},${lng.toFixed(3)}:${radiusMeters}`;
  const cached = readCache<NearbySuggestion[]>(gridKey);
  if (cached) {
    // Recompute exact distances relative to user's actual pin
    const recomputed = cached
      .filter((item) => isInsideServiceArea(item.lat, item.lng))
      .map((item) => {
        const d = haversineMeters(lat, lng, item.lat, item.lng);
        return { ...item, distanceMeters: d, walkMinutes: estimateWalkMinutes(d) };
      })
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, 5);
    return { data: recomputed, error: null, source: 'cache' };
  }

  const queryStr = `[out:json][timeout:4];(
    node(around:${radiusMeters},${lat.toFixed(5)},${lng.toFixed(5)})["highway"="bus_stop"]["name"];
    node(around:${radiusMeters},${lat.toFixed(5)},${lng.toFixed(5)})["amenity"~"bus_station|fuel|college|university|school|hospital"]["name"];
    node(around:${radiusMeters},${lat.toFixed(5)},${lng.toFixed(5)})["railway"~"station|subway_entrance|halt"]["name"];
    node(around:${radiusMeters},${lat.toFixed(5)},${lng.toFixed(5)})["barrier"="gate"]["name"];
    node(around:${radiusMeters},${lat.toFixed(5)},${lng.toFixed(5)})["shop"~"mall|supermarket|convenience|chemist|bakery|department_store"]["name"];
    way(around:${radiusMeters},${lat.toFixed(5)},${lng.toFixed(5)})["shop"="mall"]["name"];
    way(around:${radiusMeters},${lat.toFixed(5)},${lng.toFixed(5)})["amenity"~"college|university|bus_station|fuel"]["name"];
  );out center 18;`;

  try {
    const res = await rateLimitedFetch(
      'overpass-api.de',
      'https://overpass-api.de/api/interpreter',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `data=${encodeURIComponent(queryStr)}`,
        timeoutMs: 5200,
        signal,
      }
    );

    if (res.ok) {
      const json = await res.json();
      const elements = Array.isArray(json?.elements) ? json.elements : [];
      const seen = new Set<string>();
      const results: NearbySuggestion[] = [];

      for (const el of elements) {
        const elLat = typeof el?.lat === 'number' ? el.lat : el?.center?.lat;
        const elLng = typeof el?.lon === 'number' ? el.lon : el?.center?.lon;
        const tags = el?.tags || {};
        const name = typeof tags.name === 'string' ? tags.name.trim() : '';
        if (!name || !isValidLatLng(elLat, elLng) || !isInsideServiceArea(elLat, elLng)) continue;

        const normKey = name.toLowerCase();
        if (seen.has(normKey)) continue;
        seen.add(normKey);

        const meta = describeOsmLandmark(tags);
        const distanceMeters = haversineMeters(lat, lng, elLat, elLng);
        const walkMinutes = estimateWalkMinutes(distanceMeters);
        const addrHint = [tags['addr:street'], tags['addr:suburb'], tags['addr:city']]
          .filter(Boolean)
          .join(', ');
        const subtitle = addrHint ? `${meta.label} • ${addrHint}` : meta.label;
        const point = normalizeLocationPoint({
          name,
          landmark: subtitle,
          address: addrHint || subtitle,
          lat: elLat,
          lng: elLng,
          type: 'landmark',
          category: meta.category,
        });

        results.push({
          id: `ovp_${el.type}_${el.id}`,
          name: point.name,
          subtitle,
          address: point.address || subtitle,
          lat: elLat,
          lng: elLng,
          distanceMeters,
          walkMinutes,
          type: 'landmark',
          category: meta.category,
          kindLabel: meta.label,
          point,
        });
      }

      results.sort((a, b) => a.distanceMeters - b.distanceMeters);
      const top = results.slice(0, 6);
      writeCache(gridKey, top, OVERPASS_CACHE_TTL_MS);
      return { data: top.slice(0, 5), error: null, source: 'network' };
    }
  } catch (err: any) {
    if (err?.name === 'AbortError' && signal?.aborted) {
      throw err;
    }
    // Fall through to Photon reverse fallback
  }

  // Fallback: Photon reverse nearby
  try {
    const res = await rateLimitedFetch(
      'photon.komoot.io',
      `https://photon.komoot.io/reverse?lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}&limit=5&lang=en`,
      { timeoutMs: 4500, signal }
    );
    if (res.ok) {
      const json = await res.json();
      const features = Array.isArray(json?.features) ? json.features : [];
      const fallbackList: NearbySuggestion[] = [];
      for (const feat of features) {
        const mapped = formatPhotonFeature(feat);
        if (!mapped || !isInsideServiceArea(mapped.lat, mapped.lng)) continue;
        const d = haversineMeters(lat, lng, mapped.lat, mapped.lng);
        if (d > Math.max(radiusMeters, 800)) continue;
        const point = normalizeLocationPoint({
          name: mapped.name,
          landmark: mapped.subtitle,
          address: mapped.address,
          lat: mapped.lat,
          lng: mapped.lng,
          type: 'landmark',
          category: mapped.category,
        });
        fallbackList.push({
          id: mapped.id,
          name: mapped.name,
          subtitle: mapped.subtitle,
          address: mapped.address,
          lat: mapped.lat,
          lng: mapped.lng,
          distanceMeters: d,
          walkMinutes: estimateWalkMinutes(d),
          type: 'landmark',
          category: mapped.category,
          kindLabel: 'Nearby Place',
          point,
        });
      }
      fallbackList.sort((a, b) => a.distanceMeters - b.distanceMeters);
      const top = fallbackList.slice(0, 5);
      if (top.length > 0) writeCache(gridKey, top, OVERPASS_CACHE_TTL_MS);
      return { data: top, error: null, source: 'fallback' };
    }
  } catch (err: any) {
    if (err?.name === 'AbortError' && signal?.aborted) {
      throw err;
    }
  }

  return {
    data: [],
    error: 'Nearby landmark suggestions are temporarily slow. You can still use your exact spot.',
    source: 'none',
  };
}

// ---------------------------------------------------------------------------
// 9. Free Driving Route Line (OSRM public server with null fallback)
// ---------------------------------------------------------------------------

export async function fetchDrivingRoute(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  signal?: AbortSignal
): Promise<DrivingRouteResult | null> {
  if (!isValidLatLng(from.lat, from.lng) || !isValidLatLng(to.lat, to.lng)) {
    return null;
  }
  const directDist = haversineMeters(from.lat, from.lng, to.lat, to.lng);
  if (directDist < 30) {
    return null;
  }

  const cacheKey = `route:${from.lat.toFixed(4)},${from.lng.toFixed(4)}->${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;
  const cached = readCache<DrivingRouteResult>(cacheKey);
  if (cached) {
    return cached;
  }

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from.lng.toFixed(5)},${from.lat.toFixed(5)};${to.lng.toFixed(5)},${to.lat.toFixed(5)}?overview=full&geometries=geojson`;
    const res = await rateLimitedFetch('router.project-osrm.org', url, {
      timeoutMs: 5500,
      signal,
    });
    if (!res.ok) return null;
    const json = await res.json();
    const route = Array.isArray(json?.routes) ? json.routes[0] : null;
    const rawCoords = route?.geometry?.coordinates;
    if (!Array.isArray(rawCoords) || rawCoords.length < 2) return null;

    const coordinates: [number, number][] = rawCoords
      .filter((c: any) => Array.isArray(c) && c.length >= 2 && isValidLatLng(c[1], c[0]))
      .map((c: [number, number]) => [c[1], c[0]]);
    if (coordinates.length < 2) return null;

    const result: DrivingRouteResult = {
      coordinates,
      distanceMeters: typeof route.distance === 'number' ? route.distance : directDist,
      durationSeconds: typeof route.duration === 'number' ? route.duration : 0,
    };
    writeCache(cacheKey, result, ROUTE_CACHE_TTL_MS);
    return result;
  } catch (err: any) {
    if (err?.name === 'AbortError' && signal?.aborted) {
      return null;
    }
    return null;
  }
}
