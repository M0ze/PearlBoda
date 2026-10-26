export type RideStatus = 'pending' | 'accepted' | 'in_progress' | 'completed' | 'cancelled';

export type Role = 'passenger' | 'driver' | 'admin';

export interface City {
  name: string;
  lat: number;
  lng: number;
}

export interface RideLocation {
  lat: number;
  lng: number;
  updatedAt: string;
  ageSeconds?: number | null;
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
  ride_time: string;
  driver_name: string | null;
  driver_phone?: string | null;
  driver_id: number | null;
  status: RideStatus;
  fare_estimate: number | null;
  distance_km: number | null;
  cancelled_by: string | null;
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
  verified: boolean;
}

export interface DriverMe {
  driver: DriverProfile;
  activeRide: Ride | null;
  completedToday: number;
}

export interface CreatedRide {
  ride: Ride;
  trackingToken: string;
  message: string;
}

export interface FareEstimate {
  estimate: number;
  currency: string;
  eta: string;
}
