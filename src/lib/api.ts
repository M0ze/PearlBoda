import type {
  City,
  ContactInfo,
  CreatedRide,
  DriverEarnings,
  DriverMe,
  DriverProfile,
  FareEstimate,
  Landmark,
  NearbyRider,
  NearbyRidersResponse,
  Ride,
  RoadRoute,
  Session,
} from './types';

export const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

const SESSION_KEY = 'pearlboda.session';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function getSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Session>;
    if (!parsed || typeof parsed.token !== 'string' || typeof parsed.userId !== 'number') return null;
    return parsed as Session;
  } catch {
    return null;
  }
}

export function setSession(session: Session | null): void {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage unavailable (private mode) - the app still works for one visit */
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH';
  body?: unknown;
  signal?: AbortSignal;
  auth?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal, auth = false } = options;
  const token = auth ? getSession()?.token : null;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new ApiError("Can't reach PearlBoda right now. Check your connection and try again.", 0);
  }

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const message = (data as { error?: string } | null)?.error ?? 'Something went wrong. Please try again.';
    throw new ApiError(message, response.status);
  }

  return data as T;
}

export interface CreateRideInput {
  passenger_name: string;
  phone: string;
  pickup_city: string;
  pickup_location: string;
  pickup_notes?: string;
  dropoff_location: string;
  dropoff_city?: string;
  pickup_lat?: number | null;
  pickup_lng?: number | null;
  dropoff_lat?: number | null;
  dropoff_lng?: number | null;
  ride_time?: string;
  distance_km?: number;
}

export const api = {
  cities: () => request<City[]>('/api/cities'),

  landmarks: (city?: string, q?: string) => {
    const params = new URLSearchParams();
    if (city) params.append('city', city);
    if (q) params.append('q', q);
    const qs = params.toString();
    return request<Landmark[]>(`/api/landmarks${qs ? `?${qs}` : ''}`);
  },

  contactInfo: () => request<ContactInfo>('/api/contact'),

  roadRoute: (from: { lat: number; lng: number }, to: { lat: number; lng: number }) => {
    const params = new URLSearchParams({
      from_lat: String(from.lat),
      from_lng: String(from.lng),
      to_lat: String(to.lat),
      to_lng: String(to.lng),
    });
    return request<RoadRoute>(`/api/route?${params.toString()}`);
  },

  estimateFare: (distanceKm: number) =>
    request<FareEstimate>('/api/fare-estimate', { method: 'POST', body: { distanceKm } }),

  nearbyRiders: (city: string, lat?: number, lng?: number) => {
    const params = new URLSearchParams({ city });
    if (lat != null && !Number.isNaN(lat)) params.append('lat', String(lat));
    if (lng != null && !Number.isNaN(lng)) params.append('lng', String(lng));
    return request<NearbyRidersResponse>(`/api/riders/nearby?${params.toString()}`);
  },

  register: (input: {
    name: string;
    phone: string;
    password: string;
    role: 'passenger' | 'driver';
    city?: string;
    vehicle_info?: string;
  }) => request<{ id: number; message: string }>('/api/auth/register', { method: 'POST', body: input }),

  login: (input: { phone: string; password: string }) =>
    request<Session>('/api/auth/login', { method: 'POST', body: input }),

  me: () => request<{
    id: number;
    name: string;
    phone: string;
    role: string;
    city: string;
    vehicle_info?: string;
    verified: boolean;
  }>('/api/auth/me', { auth: true }),

  createRide: (input: CreateRideInput) =>
    request<CreatedRide>('/api/rides', { method: 'POST', body: input }),

  trackRide: (token: string) =>
    request<{ ride: Ride }>(`/api/rides/track/${encodeURIComponent(token)}`),

  getRide: (id: number) => request<{ ride: Ride }>(`/api/rides/${id}`, { auth: true }),

  cancelRide: (id: number, token?: string) =>
    request<{ ride: Ride }>(
      `/api/rides/${id}/cancel${token ? `?token=${encodeURIComponent(token)}` : ''}`,
      { method: 'POST', body: {}, auth: !token },
    ),

  listRides: () => request<Ride[]>('/api/rides', { auth: true }),

  passengerTrips: () => request<Ride[]>('/api/passenger/trips', { auth: true }),

  rateRide: (id: number, rating: number, comment?: string, token?: string) =>
    request<{ message: string; ride: Ride }>(
      `/api/rides/${id}/rate${token ? `?token=${encodeURIComponent(token)}` : ''}`,
      { method: 'POST', body: { rating, comment, token }, auth: !token },
    ),

  driverMe: () => request<DriverMe>('/api/driver/me', { auth: true }),

  driverEarnings: () => request<DriverEarnings>('/api/driver/earnings', { auth: true }),

  driverHistory: (limit?: number) =>
    request<Ride[]>(`/api/driver/history${limit ? `?limit=${limit}` : ''}`, { auth: true }),

  updateDriverStatus: (input: { is_online: boolean; lat?: number; lng?: number; stage?: string }) =>
    request<{ message: string; driver: DriverProfile }>('/api/driver/status', {
      method: 'PATCH',
      body: input,
      auth: true,
    }),

  acceptRide: (id: number) =>
    request<{ ride: Ride }>(`/api/rides/${id}/accept`, { method: 'POST', auth: true }),

  updateRideStatus: (
    id: number,
    status: 'in_progress' | 'completed' | 'cancelled',
    pin?: string,
  ) =>
    request<{ ride: Ride }>(`/api/rides/${id}/status`, {
      method: 'PATCH',
      body: { status, ...(pin ? { pin } : {}) },
      auth: true,
    }),

  arriveRide: (id: number) =>
    request<{ ride: Ride; message: string }>(`/api/rides/${id}/arrive`, {
      method: 'POST',
      body: {},
      auth: true,
    }),

  sendLocation: (
    id: number,
    latitude: number,
    longitude: number,
    options: { accuracy?: number | null; heading?: number | null; speed?: number | null } = {},
  ) =>
    request<{
      location: { lat: number; lng: number; accuracy?: number | null; updatedAt: string };
      navigation: { target: 'pickup' | 'dropoff'; distance_km: number; eta_minutes: number } | null;
    }>(`/api/rides/${id}/location`, {
      method: 'POST',
      body: {
        latitude,
        longitude,
        ...(options.accuracy != null ? { accuracy: options.accuracy } : {}),
        ...(options.heading != null ? { heading: options.heading } : {}),
        ...(options.speed != null ? { speed: options.speed } : {}),
      },
      auth: true,
    }),
};
