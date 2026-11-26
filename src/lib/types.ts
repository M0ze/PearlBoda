export type RideStatus = 'pending' | 'accepted' | 'in_progress' | 'completed' | 'cancelled';

export type Role = 'passenger' | 'driver' | 'admin';

export interface City {
  name: string;
  lat: number;
  lng: number;
}

export interface Landmark {
  name: string;
  city: string;
  lat: number;
  lng: number;
  category: string;
}

export interface RideLocation {
  lat: number;
  lng: number;
  accuracy?: number | null;
  heading?: number | null;
  speed?: number | null;
  updatedAt: string;
  ageSeconds?: number | null;
  /** True when the last fix is older than 45s: show "last seen", never "live". */
  stale?: boolean;
}

export interface PickupApprox {
  lat: number;
  lng: number;
  radius_m: number;
}

export interface Ride {
  id: number;
  passenger_id: number | null;
  passenger_name: string;
  phone?: string;
  pickup_city: string;
  dropoff_city: string | null;
  pickup_location: string;
  dropoff_location: string | null;
  /** "Blue gate behind Shell" - only visible to the passenger and assigned rider. */
  pickup_notes?: string | null;
  /** 4-digit handshake PIN. Returned only to the passenger and tracking link. */
  pin_code?: string | null;
  pickup_approx?: PickupApprox | null;
  pickup_distance_km?: number | null;
  pickup_eta_minutes?: number | null;
  dropoff_distance_km?: number | null;
  dropoff_eta_minutes?: number | null;
  arrived?: boolean;
  arrived_at?: string | null;
  started_at?: string | null;
  pickup_lat?: number | null;
  pickup_lng?: number | null;
  dropoff_lat?: number | null;
  dropoff_lng?: number | null;
  ride_time: string;
  driver_name: string | null;
  driver_phone?: string | null;
  driver_id: number | null;
  status: RideStatus;
  fare_estimate: number | null;
  distance_km: number | null;
  cancelled_by: string | null;
  rating?: number | null;
  rating_comment?: string | null;
  last_location?: RideLocation | null;
  created_at: string;
  accepted_at: string | null;
  completed_at: string | null;
}

export interface Session {
  token: string;
  role: Role;
  name: string;
  userId: number;
  verified: boolean;
}

export interface DriverProfile {
  id: number;
  name: string;
  phone: string;
  city: string | null;
  vehicle_info: string | null;
  stage?: string | null;
  is_online?: boolean;
  rating?: number;
  total_trips?: number;
  verified: boolean;
}

export interface DriverMe {
  driver: DriverProfile;
  activeRide: Ride | null;
  completedToday: number;
}

export interface DriverEarnings {
  todayRides: number;
  todayEarnings: number;
  weekRides: number;
  weekEarnings: number;
  totalRides: number;
  totalEarnings: number;
  commissionSaved: number;
  rating: number;
}

export interface NearbyRider {
  id: number;
  name: string;
  city: string;
  vehicle_info: string;
  stage: string;
  /** null when the rider has no completed trips yet - never a fabricated 4.9 */
  rating: number | null;
  total_trips: number;
  verified: boolean;
  lat: number;
  lng: number;
  distance_km: number;
  eta_minutes: number;
  eta_text: string;
  last_seen_seconds?: number | null;
}

export interface NearbyRidersResponse {
  riders: NearbyRider[];
  online_count: number;
  city: string;
  searched_at: string;
}

export interface CreatedRide {
  ride: Ride;
  trackingToken: string;
  message: string;
}

export interface RoadRoute {
  distance_km: number;
  eta_minutes: number;
  coordinates: [number, number][];
  source: 'osrm' | 'estimate';
}

export interface FareEstimate {
  estimate: number;
  currency: string;
  eta: string;
}

export interface ContactInfo {
  email: string;
  phone: string;
  whatsapp: string;
  tollFreeEmergency: string;
  policeHelpline: string;
  operatingCities: string[];
  supportHours: string;
}
