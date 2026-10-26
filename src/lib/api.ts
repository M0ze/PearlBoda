import type { City, CreatedRide, DriverMe, FareEstimate, Ride, Session } from './types';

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
  dropoff_location: string;
  dropoff_city?: string;
  ride_time?: string;
  distance_km?: number;
}

export const api = {
  cities: () => request<City[]>('/api/cities'),

  estimateFare: (distanceKm: number) =>
    request<FareEstimate>('/api/fare-estimate', { method: 'POST', body: { distanceKm } }),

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

  driverMe: () => request<DriverMe>('/api/driver/me', { auth: true }),

  acceptRide: (id: number) =>
    request<{ ride: Ride }>(`/api/rides/${id}/accept`, { method: 'POST', auth: true }),

  updateRideStatus: (id: number, status: 'in_progress' | 'completed' | 'cancelled') =>
    request<{ ride: Ride }>(`/api/rides/${id}/status`, {
      method: 'PATCH',
      body: { status },
      auth: true,
    }),

  sendLocation: (id: number, latitude: number, longitude: number) =>
    request<{ location: { lat: number; lng: number; updatedAt: string } }>(
      `/api/rides/${id}/location`,
      { method: 'POST', body: { latitude, longitude }, auth: true },
    ),
};
