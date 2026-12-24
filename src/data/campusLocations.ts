import { LocationPoint } from '../types';

export interface LocationCategory {
  id: 'all' | 'campus' | 'transit' | 'junction' | 'market' | 'residential' | 'landmark';
  label: string;
  icon: string;
  color: string;
}

export const SHARDA_DEFAULT_COORDS: [number, number] = [27.2492, 77.8375];

export const AGRA_LOCATION_CATEGORIES: LocationCategory[] = [
  { id: 'all', label: 'All Saved', icon: '📍', color: '#4f46e5' },
  { id: 'campus', label: 'Sharda Campus & Runakta', icon: '🎓', color: '#059669' },
  { id: 'transit', label: 'Stations & ISBT', icon: '🚆', color: '#2563eb' },
  { id: 'junction', label: 'Crossings & Highways', icon: '🚦', color: '#6366f1' },
  { id: 'market', label: 'Markets & Malls', icon: '🛍️', color: '#7c3aed' },
  { id: 'residential', label: 'Colonies & Localities', icon: '🏘️', color: '#0891b2' },
  { id: 'landmark', label: 'Monuments & Parks', icon: '🏛️', color: '#db2777' },
];

export const CAMPUS_LOCATIONS: LocationPoint[] = [
  // 1. Sharda University Agra & Highway Hubs (Campus & Runakta)
  {
    name: "Sharda University Agra - Main Entrance Gate",
    landmark: "NH-19 Mathura-Agra Highway, Main Security Gate",
    lat: 27.2492,
    lng: 77.8375,
    category: 'campus',
  },
  {
    name: "Sharda University - Gate 2 (Faculty & Staff Entry)",
    landmark: "North Entry, Faculty Parking & Admin Wing",
    lat: 27.2498,
    lng: 77.8385,
    category: 'campus',
  },
  {
    name: "Sharda University - Academic Blocks (Engineering & Tech)",
    landmark: "Central Academic Plaza & Lecture Halls",
    lat: 27.2485,
    lng: 77.8382,
    category: 'campus',
  },
  {
    name: "Sharda University - Hostel Block A (Boys)",
    landmark: "Boys Residence, Near Basketball Court",
    lat: 27.2510,
    lng: 77.8390,
    category: 'campus',
  },
  {
    name: "Sharda University - Hostel Block B (Girls)",
    landmark: "Girls Residence, Green Lawn & Security Post",
    lat: 27.2505,
    lng: 77.8368,
    category: 'campus',
  },
  {
    name: "Sharda University - Central Library & Auditorium",
    landmark: "Near Main Admin Tower",
    lat: 27.2488,
    lng: 77.8378,
    category: 'campus',
  },
  {
    name: "Sharda University - Sports Complex & Food Court",
    landmark: "Student Activity Center & Cafeteria",
    lat: 27.2478,
    lng: 77.8370,
    category: 'campus',
  },
  {
    name: "Sharda University - Parking & Two-Wheeler Stand",
    landmark: "Near Entry Checkpost, Student Vehicle Bay",
    lat: 27.2490,
    lng: 77.8365,
    category: 'campus',
  },
  {
    name: "Runakta Main Market & Bus Stop",
    landmark: "NH-19 Market, Near Sur Sarovar Bird Sanctuary Turn",
    lat: 27.2562,
    lng: 77.8284,
    category: 'campus',
  },
  {
    name: "Keetham Lake / Sur Sarovar Bird Sanctuary",
    landmark: "Keetham Lake Entrance, NH-19 Highway",
    lat: 27.2598,
    lng: 77.8172,
    category: 'campus',
  },
  {
    name: "Anand Engineering College NH-19 Junction",
    landmark: "Runakta Highway Junction, Near Petrol Pump",
    lat: 27.2465,
    lng: 77.8510,
    category: 'campus',
  },
  {
    name: "Farah - Mathura Highway Toll Plaza",
    landmark: "NH-19 Inter-District Commuter Toll",
    lat: 27.2830,
    lng: 77.7850,
    category: 'campus',
  },

  // 2. Railway Stations & Rail Transit (transit)
  {
    name: "Raja Ki Mandi Railway Station - Platform 1",
    landmark: "Civil Lines / MG Road Side Auto Stand",
    lat: 27.2012,
    lng: 77.9942,
    category: 'transit',
  },
  {
    name: "Raja Ki Mandi Railway Station - Platform 2",
    landmark: "Delhi Gate Side, Near College Road",
    lat: 27.2005,
    lng: 77.9928,
    category: 'transit',
  },
  {
    name: "Agra Cantt Railway Station - Main Entrance",
    landmark: "VIP Parking & Main Concourse, Mall Road",
    lat: 27.1585,
    lng: 78.0098,
    category: 'transit',
  },
  {
    name: "Agra Cantt Railway Station - Idgah Gate",
    landmark: "Platform 6/7 Exit, Idgah Colony Side",
    lat: 27.1610,
    lng: 78.0050,
    category: 'transit',
  },
  {
    name: "Agra Fort Railway Station",
    landmark: "Bijli Ghar Main Gate, Near Red Fort",
    lat: 27.1818,
    lng: 78.0162,
    category: 'transit',
  },
  {
    name: "Idgah Railway Station & Bus Terminal",
    landmark: "Ajmer Road, Near Namner",
    lat: 27.1645,
    lng: 77.9985,
    category: 'transit',
  },
  {
    name: "Agra City Railway Station",
    landmark: "Belanganj Wholesale Hub, Old City",
    lat: 27.1950,
    lng: 78.0230,
    category: 'transit',
  },
  {
    name: "Bilochpura Railway Halt",
    landmark: "Near Sikandra-Bypass Rail Crossing",
    lat: 27.2075,
    lng: 77.9810,
    category: 'transit',
  },

  // 3. Bus Terminals & Major Transit Stands (transit)
  {
    name: "ISBT Bus Stand Agra",
    landmark: "Transport Nagar Bus Terminal, NH-19 Bypass",
    lat: 27.2144,
    lng: 77.9628,
    category: 'transit',
  },
  {
    name: "Idgah Inter-City Bus Stand",
    landmark: "UPSRTC Bus Stand, Rajasthan & Cantt Routes",
    lat: 27.1640,
    lng: 77.9960,
    category: 'transit',
  },
  {
    name: "Bijli Ghar Bus Stand",
    landmark: "City Bus Depot, Near Agra Fort",
    lat: 27.1825,
    lng: 78.0150,
    category: 'transit',
  },
  {
    name: "Foundry Nagar Bus Depot",
    landmark: "Aligarh Highway Road, Trans-Yamuna",
    lat: 27.2110,
    lng: 78.0420,
    category: 'transit',
  },
  {
    name: "Water Works Bus Stop",
    landmark: "Jeevani Mandi Road, Near Yamuna Kinara",
    lat: 27.2080,
    lng: 78.0290,
    category: 'transit',
  },

  // 4. Major Crossings, Flyovers & Highway Junctions (junction)
  {
    name: "Bhagwan Talkies Crossing & Flyover",
    landmark: "Major Auto & Carpool Hub, Bypass Junction",
    lat: 27.2095,
    lng: 77.9995,
    category: 'junction',
  },
  {
    name: "Sikandra Crossing",
    landmark: "Near Tomb of Akbar & Bodla Road Junction",
    lat: 27.2208,
    lng: 77.9505,
    category: 'junction',
  },
  {
    name: "Guru Ka Taal Gurudwara Crossing",
    landmark: "NH-19 Bypass, Guru Ka Taal Shrine",
    lat: 27.2185,
    lng: 77.9590,
    category: 'junction',
  },
  {
    name: "Kargil Petrol Pump Crossing",
    landmark: "Sikandra-Bodla Main Road, Near Kargil Fuel Station",
    lat: 27.2120,
    lng: 77.9520,
    category: 'junction',
  },
  {
    name: "Bodla Crossing",
    landmark: "Bodla Bazaar, Fatehabad Road Junction",
    lat: 27.1980,
    lng: 77.9510,
    category: 'junction',
  },
  {
    name: "Dayalbagh Crossing",
    landmark: "Dayalbagh Road & St. Conrad's College Gate",
    lat: 27.2289,
    lng: 78.0152,
    category: 'junction',
  },
  {
    name: "Sultanganj Pulia",
    landmark: "NH-19 Delhi-Kanpur Bypass Flyover",
    lat: 27.2140,
    lng: 78.0110,
    category: 'junction',
  },
  {
    name: "Hariparwat Crossing",
    landmark: "MG Road Central, Near Police Station & Cafe",
    lat: 27.2000,
    lng: 78.0050,
    category: 'junction',
  },
  {
    name: "St. John's Crossing",
    landmark: "MG Road & Panchkuian Road Junction",
    lat: 27.1920,
    lng: 78.0065,
    category: 'junction',
  },
  {
    name: "Nalband Crossing & Sai Ki Takiya",
    landmark: "MG Road South, Near District Court",
    lat: 27.1820,
    lng: 78.0090,
    category: 'junction',
  },
  {
    name: "Pratap Pura Crossing",
    landmark: "Cantt Road & Gwalior Highway Junction",
    lat: 27.1680,
    lng: 78.0115,
    category: 'junction',
  },
  {
    name: "Water Works Crossing",
    landmark: "Belanganj & Jeevani Mandi Flyover",
    lat: 27.2085,
    lng: 78.0295,
    category: 'junction',
  },
  {
    name: "Rambagh Crossing",
    landmark: "Old Yamuna Bridge & Aligarh Road Junction",
    lat: 27.2050,
    lng: 78.0380,
    category: 'junction',
  },
  {
    name: "Kamla Nagar Water Tank Crossing",
    landmark: "Balkeshwar Road & Central Park Junction",
    lat: 27.2210,
    lng: 78.0230,
    category: 'junction',
  },
  {
    name: "Rohta Ki Nahar Crossing",
    landmark: "Gwalior Road Bypass Junction",
    lat: 27.1250,
    lng: 78.0020,
    category: 'junction',
  },
  {
    name: "Namner Crossing",
    landmark: "Near Idgah & Cantt Military Area",
    lat: 27.1720,
    lng: 78.0060,
    category: 'junction',
  },
  {
    name: "Kheria Crossing",
    landmark: "Air Force Station & VIP Airport Road",
    lat: 27.1550,
    lng: 77.9750,
    category: 'junction',
  },
  {
    name: "Taj East Gate Crossing",
    landmark: "Fatehabad Road & Shilpgram Junction",
    lat: 27.1680,
    lng: 78.0510,
    category: 'junction',
  },

  // 5. Commercial Hubs & Markets (market)
  {
    name: "Sanjay Place Commercial Hub",
    landmark: "LIC Building, Haldirams & Student Coaching Hub",
    lat: 27.2029,
    lng: 78.0062,
    category: 'market',
  },
  {
    name: "Sadar Bazar Agra Cantt",
    landmark: "Cantt Shopping, Chaat Gali & Cafe Coffee Day",
    lat: 27.1612,
    lng: 78.0125,
    category: 'market',
  },
  {
    name: "Kamla Nagar Market - F Block",
    landmark: "Central Market & Fast Food Street",
    lat: 27.2230,
    lng: 78.0190,
    category: 'market',
  },
  {
    name: "Shastripuram Shopping Complex",
    landmark: "C-Block Market & Sun City Plaza",
    lat: 27.2135,
    lng: 77.9350,
    category: 'market',
  },
  {
    name: "Shahganj Market",
    landmark: "Rui Ki Mandi / Kheria Road Commercial Strip",
    lat: 27.1850,
    lng: 77.9820,
    category: 'market',
  },
  {
    name: "Belanganj Wholesale Hub",
    landmark: "Bhairon Bazaar, Main Wholesale Trade Area",
    lat: 27.1960,
    lng: 78.0240,
    category: 'market',
  },
  {
    name: "Kinari Bazar & Johri Bazar",
    landmark: "Old Agra Heritage Market, Near Jama Masjid",
    lat: 27.1855,
    lng: 78.0135,
    category: 'market',
  },
  {
    name: "Pacific Mall & Fatehabad Road Malls",
    landmark: "TDI Mall, Multiplex & Hotel Corridor",
    lat: 27.1620,
    lng: 78.0430,
    category: 'market',
  },
  {
    name: "Subhash Bazaar",
    landmark: "Agra Fort Road, Traditional Shopping Area",
    lat: 27.1830,
    lng: 78.0150,
    category: 'market',
  },

  // 6. Colonies & Localities (residential)
  {
    name: "Shastripuram Colony (Sector 1, 2, 3)",
    landmark: "UPSIDC Residential Area, Near Ring Road",
    lat: 27.2150,
    lng: 77.9310,
    category: 'residential',
  },
  {
    name: "Dayalbagh - DEI Campus & Radhasoami Colony",
    landmark: "Educational Institute & Satsang Ground",
    lat: 27.2340,
    lng: 78.0140,
    category: 'residential',
  },
  {
    name: "Sikandra Awas Vikas Colony (Sectors 1-16)",
    landmark: "Central Park, Sikandra Residential Town",
    lat: 27.2170,
    lng: 77.9420,
    category: 'residential',
  },
  {
    name: "Kamla Nagar & Balkeshwar Ghat",
    landmark: "Yamuna River Bank Residential Area",
    lat: 27.2250,
    lng: 78.0250,
    category: 'residential',
  },
  {
    name: "Trans Yamuna Colony (Phase 1 & 2)",
    landmark: "Near Rambagh, NH-19 Trans-Yamuna",
    lat: 27.2180,
    lng: 78.0480,
    category: 'residential',
  },
  {
    name: "Khandari & Agra University Campus",
    landmark: "Dr. BR Ambedkar University & Faculty Housing",
    lat: 27.2110,
    lng: 78.0020,
    category: 'residential',
  },
  {
    name: "Civil Lines & Church Road",
    landmark: "Near St. Peter's College, District Courts",
    lat: 27.1980,
    lng: 78.0010,
    category: 'residential',
  },
  {
    name: "Lawyers Colony & Bypass",
    landmark: "Khandari-Bypass Residential Area",
    lat: 27.2160,
    lng: 78.0080,
    category: 'residential',
  },
  {
    name: "Tajganj & Vibhav Nagar",
    landmark: "Residential Enclave Near Fatehabad Road",
    lat: 27.1660,
    lng: 78.0350,
    category: 'residential',
  },
  {
    name: "Nehru Nagar & Gandhi Nagar",
    landmark: "MG Road Central Residential Area",
    lat: 27.2050,
    lng: 78.0080,
    category: 'residential',
  },

  // 7. Monuments, Heritage & City Parks (landmark)
  {
    name: "Taj Mahal - East Gate & Shilpgram",
    landmark: "Main Tourist Entry & Parking Complex",
    lat: 27.1750,
    lng: 78.0421,
    category: 'landmark',
  },
  {
    name: "Taj Mahal - West Gate",
    landmark: "Saheli Burj Entrance, Old Tajganj",
    lat: 27.1745,
    lng: 78.0380,
    category: 'landmark',
  },
  {
    name: "Agra Fort - Amar Singh Gate",
    landmark: "World Heritage Fort Main Visitor Entrance",
    lat: 27.1795,
    lng: 78.0211,
    category: 'landmark',
  },
  {
    name: "Tomb of Akbar the Great (Sikandra)",
    landmark: "Sikandra Historical Monument & Gardens",
    lat: 27.2205,
    lng: 77.9500,
    category: 'landmark',
  },
  {
    name: "Mehtab Bagh",
    landmark: "Moonlight Garden, Across Yamuna opposite Taj Mahal",
    lat: 27.1800,
    lng: 78.0415,
    category: 'landmark',
  },
  {
    name: "Itmad-ud-Daulah (Baby Taj)",
    landmark: "Yamuna Kinara Road, Moti Bagh",
    lat: 27.1930,
    lng: 78.0310,
    category: 'landmark',
  },
  {
    name: "Paliwal Park & Gandhi Memorial Hall",
    landmark: "Central Agra City Botanical Park",
    lat: 27.1960,
    lng: 78.0100,
    category: 'landmark',
  },
  {
    name: "Guru Ka Taal Historical Gurudwara",
    landmark: "NH-19 Sikandra Highway Gurudwara",
    lat: 27.2180,
    lng: 77.9575,
    category: 'landmark',
  }
];

// Deterministic slug for saved pickup points (cached once in memory)
function slugifyPickupId(name: string, index: number): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return `pp_${index}_${clean || 'point'}`;
}

let cachedSavedPickupPoints: LocationPoint[] | null = null;

/**
 * Returns saved campus/city pickup points enriched with deterministic
 * pickupPointId, type='pickupPoint', and address — cached once in memory.
 */
export function getSavedPickupPoints(): LocationPoint[] {
  if (cachedSavedPickupPoints) return cachedSavedPickupPoints;
  cachedSavedPickupPoints = CAMPUS_LOCATIONS.map((loc, idx) => ({
    ...loc,
    type: 'pickupPoint' as const,
    pickupPointId: loc.pickupPointId || slugifyPickupId(loc.name, idx),
    address: loc.address || `${loc.name}, ${loc.landmark}, Agra`,
  }));
  return cachedSavedPickupPoints;
}

// Helper: Calculate exact distance between two lat/lng coordinates (in km)
export function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Earth's radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

// Helper: Find nearest pinned Agra location given custom coordinates
export function findNearestAgraLocation(lat: number, lng: number): { location: LocationPoint; distanceKm: number } {
  const points = getSavedPickupPoints();
  let nearest = points[0];
  let minDistance = calculateDistanceKm(lat, lng, nearest.lat, nearest.lng);

  for (const loc of points) {
    const d = calculateDistanceKm(lat, lng, loc.lat, loc.lng);
    if (d < minDistance) {
      minDistance = d;
      nearest = loc;
    }
  }

  return { location: nearest, distanceKm: minDistance };
}

// Helper: Filter locations by query and category
export function filterAgraLocations(query: string, category: string = 'all'): LocationPoint[] {
  const q = query.toLowerCase().trim();
  return getSavedPickupPoints().filter((loc) => {
    const matchesCategory = category === 'all' || loc.category === category;
    if (!matchesCategory) return false;
    if (!q) return true;
    return (
      loc.name.toLowerCase().includes(q) ||
      loc.landmark.toLowerCase().includes(q) ||
      (loc.category && loc.category.toLowerCase().includes(q))
    );
  });
}
