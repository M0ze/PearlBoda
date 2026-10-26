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

  const load = useCallback(async () => {
    try {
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

    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', () => setConnected(false));

    socket.on('ride_accepted', (next: Ride) => setRide((current) => (current?.id === next.id ? next : current)));
    socket.on('ride_status', (next: Ride) => setRide((current) => (current?.id === next.id ? next : current)));
    socket.on('location_update', (payload: { rideId: number; location: { lat: number; lng: number; updatedAt: string } }) => {
      setRide((current) => (current && current.id === payload.rideId
        ? { ...current, last_location: { ...payload.location, ageSeconds: 0 } }
        : current));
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
