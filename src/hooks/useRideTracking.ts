import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { ApiError, api } from '../lib/api';
import { createRideSocket } from '../lib/socket';
import type { Ride } from '../lib/types';

interface RideTracking {
  ride: Ride | null;
  loading: boolean;
  error: string | null;
  connected: boolean;
  refresh: () => Promise<void>;
  cancel: () => Promise<void>;
}

export function useRideTracking(token: string): RideTracking {
  const [ride, setRide] = useState<Ride | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const rideId = ride?.id ?? null;
  const rideIdRef = useRef<number | null>(null);
  useEffect(() => { rideIdRef.current = rideId; }, [rideId]);

  const load = useCallback(async () => {
    try {
      if (/^\d+$/.test(token)) {
        try {
          const result = await api.getRide(Number(token));
          setRide(result.ride);
          setError(null);
          return;
        } catch {
          // Fall through to trackRide
        }
      }
      const result = await api.trackRide(token);
      setRide(result.ride);
      setError(null);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 404) {
        setError('We could not find that ride. The link may be wrong or the request was removed.');
      } else {
        setError(caught instanceof Error ? caught.message : 'Could not load this ride.');
      }
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 20000);
    return () => window.clearInterval(poll);
  }, [load]);

  useEffect(() => {
    const socket = createRideSocket({ rideToken: token });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      // Vercel closes WebSockets at max duration. After a reconnect we must
      // rejoin the ride room or live GPS updates silently stop arriving.
      const id = rideIdRef.current;
      if (id != null) socket.emit('join_ride', { rideId: id });
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', () => setConnected(false));

    // Realtime payloads may omit the PIN after the handshake; keep what the
    // passenger already has rather than blanking the card mid-trip.
    const mergeRide = (next: Ride) => setRide((current) => {
      if (!current || current.id !== next.id) return current;
      return {
        ...current,
        ...next,
        pin_code: next.pin_code ?? current.pin_code,
        pickup_notes: next.pickup_notes ?? current.pickup_notes,
      };
    });
    socket.on('ride_accepted', mergeRide);
    socket.on('ride_status', mergeRide);
    socket.on('ride_arrived', mergeRide);
    socket.on('location_update', (payload: {
      rideId: number;
      location: { lat: number; lng: number; accuracy?: number | null; updatedAt: string };
      navigation?: { target: 'pickup' | 'dropoff'; distance_km: number; eta_minutes: number } | null;
    }) => {
      setRide((current) => {
        if (!current || current.id !== payload.rideId) return current;
        const next: Ride = {
          ...current,
          last_location: { ...payload.location, ageSeconds: 0, stale: false },
        };
        if (payload.navigation?.target === 'pickup') {
          next.pickup_distance_km = payload.navigation.distance_km;
          next.pickup_eta_minutes = payload.navigation.eta_minutes;
        }
        if (payload.navigation?.target === 'dropoff') {
          next.dropoff_distance_km = payload.navigation.distance_km;
          next.dropoff_eta_minutes = payload.navigation.eta_minutes;
        }
        return next;
      });
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [token]);

  useEffect(() => {
    if (rideId == null || !socketRef.current) return;
    socketRef.current.emit('join_ride', { rideId }, () => {
      /* the server's answer only matters for debugging */
    });
  }, [rideId]);

  const cancel = useCallback(async () => {
    if (!ride) return;
    try {
      const result = await api.cancelRide(ride.id, token);
      setRide(result.ride);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not cancel this ride.');
    }
  }, [ride, token]);

  return { ride, loading, error, connected, refresh: load, cancel };
}
