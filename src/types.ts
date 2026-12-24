export type UserRole = 'student' | 'teacher';
export type Gender = 'male' | 'female' | 'other';
export type VehicleType = 'bike' | 'activa' | 'car';
export type NavigationTab = 'home' | 'search' | 'publish' | 'my-rides' | 'profile';
export type RideStatus = 'upcoming' | 'full' | 'in-progress' | 'completed' | 'cancelled';
export type BookingStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';

export interface UserProfile {
  id: string;
  email: string;
  name: string; // Verified real name, cannot be freely renamed
  role: UserRole;
  phone: string;
  phoneVerified: boolean;
  emailVerified: boolean;
  idVerified: boolean;
  govIdUploaded?: boolean;
  govIdUrl?: string; // Private, not public
  gender: Gender;
  branch?: string; // For students
  year?: string; // For students (e.g., "1st Year", "2nd Year", "3rd Year", "4th Year")
  department?: string; // For teachers
  avatarUrl: string;
  rating: number; // e.g. 4.9
  ratingCount: number;
  completedRidesCount: number;
  completedRideIds?: string[];
  upiId?: string;
  createdAt: string;
}

export type LocationPointType = 'pickupPoint' | 'landmark' | 'custom';

export interface LocationPoint {
  name: string;
  landmark: string;
  lat: number;
  lng: number;
  category?: 'campus' | 'transit' | 'junction' | 'market' | 'residential' | 'landmark' | 'custom';
  address?: string;
  type?: LocationPointType;
  pickupPointId?: string;
  note?: string;
}

export interface Ride {
  id: string;
  driverId: string;
  driver: UserProfile;
  fromLocation: LocationPoint;
  toLocation: LocationPoint;
  departureTime: string; // ISO string
  selectedDates: string[]; // For commuter multi-dates
  recurringDays?: string[]; // e.g., ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
  vehicleType: VehicleType;
  vehicleModel?: string; // e.g., "Swift Dzire (White)"
  totalSeats: number;
  seatsRemaining: number;
  pricePerSeat: number; // In INR, e.g. 30
  femaleOnly: boolean;
  notes?: string;
  status: RideStatus;
  createdAt: string;
}

export interface BookingRequest {
  id: string;
  rideId: string;
  passengerId: string;
  passenger: UserProfile;
  seatsRequested: number;
  status: BookingStatus;
  message?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  rideId: string;
  senderId: string;
  senderName: string;
  receiverId: string;
  text: string;
  createdAt: string;
}

export interface ReviewRating {
  id: string;
  rideId: string;
  fromUserId: string;
  toUserId: string;
  stars: number; // 1 to 5
  comment?: string;
  createdAt: string;
}

export interface SafetyReport {
  id: string;
  reporterId: string;
  reportedUserId?: string;
  rideId?: string;
  reason: string;
  description: string;
  status: 'pending_review' | 'investigating' | 'resolved';
  createdAt: string;
}

export interface UserBlock {
  id: string;
  blockerId: string;
  blockedUserId: string;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  type: 'booking_request' | 'booking_accepted' | 'booking_declined' | 'new_message' | 'ride_completed' | 'rating_received' | 'ride_cancelled' | 'departure_reminder_15m';
  title: string;
  body: string;
  rideId?: string;
  read: boolean;
  createdAt: string;
}
