import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { FormEvent } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Bike,
  CheckCircle2,
  Clock,
  DollarSign,
  History,
  Info,
  KeyRound,
  LifeBuoy,
  LoaderCircle,
  LocateFixed,
  LogOut,
  MapPin,
  Navigation,
  Phone,
  Power,
  RefreshCw,
  ShieldCheck,
  Star,
  TriangleAlert,
  UserRound,
  Wallet,
  XCircle,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { ApiError, api, getSession, setSession } from '../lib/api';
import { createRideSocket } from '../lib/socket';
import { STATUS_META, formatRideTime, formatUgx } from '../lib/format';
import { formatPhone, isValidUgandanMobile, normalizePhone, telHref } from '../lib/phone';
import type { City, DriverEarnings, DriverMe, Ride, Session } from '../lib/types';
import { PearlBodaMap } from './PearlBodaMap';

function mapsDirections(lat: number | null | undefined, lng: number | null | undefined): string | null {
  if (lat == null || lng == null) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
}

function roadDistanceKmClient(lat1: number, lon1: number, lat2: number, lon2: number): number | null {
  if ([lat1, lon1, lat2, lon2].some((value) => !Number.isFinite(value))) return null;
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  const km = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 1.35;
  return Math.round(km * 10) / 10;
}

interface RiderDashboardProps {
  cities: City[];
  whatsappNumber: string;
}

type GeoState = 'off' | 'requesting' | 'sharing' | 'denied' | 'error';

export function RiderDashboard({ cities, whatsappNumber }: RiderDashboardProps) {
  const [session, setSessionState] = useState<Session | null>(() => {
    const stored = getSession();
    return stored?.role === 'driver' ? stored : null;
  });

  const [me, setMe] = useState<DriverMe | null>(null);
  const [queue, setQueue] = useState<Ride[]>([]);
  const [active, setActive] = useState<Ride | null>(null);
  const [earnings, setEarnings] = useState<DriverEarnings | null>(null);
  const [history, setHistory] = useState<Ride[]>([]);
  const [loading, setLoading] = useState(Boolean(session));
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [geoState, setGeoState] = useState<GeoState>('off');
  const [onlineToggling, setOnlineToggling] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [arriving, setArriving] = useState(false);
  const [liveDistance, setLiveDistance] = useState<number | null>(null);
  const [liveEta, setLiveEta] = useState<number | null>(null);
  const [screenAwake, setScreenAwake] = useState(false);

  // Tab view: 'requests' | 'earnings' | 'history'
  const [currentTab, setCurrentTab] = useState<'requests' | 'earnings' | 'history'>('requests');

  // Auth form
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    phone: '',
    password: '',
    city: cities[0]?.name ?? 'Kampala',
    vehicle: '',
    stage: '',
  });

  const socketRef = useRef<Socket | null>(null);

  const signOut = useCallback(() => {
    setSession(null);
    setSessionState(null);
    setMe(null);
    setActive(null);
    setQueue([]);
    setEarnings(null);
    setHistory([]);
    setError(null);
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!session) return;
    try {
      const [profile, rides, earn, hist] = await Promise.all([
        api.driverMe(),
        api.listRides(),
        api.driverEarnings().catch(() => null),
        api.driverHistory(25).catch(() => []),
      ]);
      setMe(profile);
      setActive(profile.activeRide);
      setQueue(rides.filter((ride) => ride.status === 'pending' && ride.id !== profile.activeRide?.id));
      if (earn) setEarnings(earn);
      if (hist) setHistory(hist);
      setError(null);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        signOut();
        return;
      }
      setError('Could not load rider dashboard.');
    } finally {
      setLoading(false);
    }
  }, [session, signOut]);

  useEffect(() => {
    if (!session) return;
    setLoading(true);
    void loadDashboard();
  }, [session, loadDashboard]);

  // Real-time socket
  useEffect(() => {
    if (!session) return undefined;
    const socket = createRideSocket({ token: session.token });
    socketRef.current = socket;

    socket.on('ride_created', (ride: Ride) => {
      setQueue((current) => (current.some((entry) => entry.id === ride.id) ? current : [ride, ...current]));
    });

    socket.on('ride_taken', ({ rideId }: { rideId: number }) => {
      setQueue((current) => current.filter((ride) => ride.id !== rideId));
    });

    socket.on('ride_cancelled', ({ rideId }: { rideId: number }) => {
      setQueue((current) => current.filter((ride) => ride.id !== rideId));
    });

    socket.on('ride_accepted', (ride: Ride) => {
      if (ride.driver_id === session.userId) {
        setActive(ride);
        setQueue((current) => current.filter((entry) => entry.id !== ride.id));
      }
    });

    socket.on('ride_status', (ride: Ride) => {
      if (ride.driver_id !== session.userId) return;
      if (ride.status === 'completed' || ride.status === 'cancelled') {
        setActive(null);
        void loadDashboard();
      } else {
        setActive(ride);
      }
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [session, loadDashboard]);

  // GPS broadcaster during active ride
  useEffect(() => {
    const rideId = active?.id;
    const isActive = active?.status === 'accepted' || active?.status === 'in_progress';
    if (!rideId || !isActive) {
      setGeoState('off');
      return undefined;
    }
    if (!('geolocation' in navigator)) {
      setGeoState('error');
      return undefined;
    }

    let latest: GeolocationPosition | undefined;
    let stopped = false;
    setGeoState('requesting');

    const watch = navigator.geolocation.watchPosition(
      (position) => {
        latest = position;
        if (!stopped) setGeoState('sharing');
      },
      (geoError) => {
        if (stopped) return;
        setGeoState(geoError.code === geoError.PERMISSION_DENIED ? 'denied' : 'error');
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 }
    );

    const target = active?.status === 'in_progress'
      ? { lat: active?.dropoff_lat, lng: active?.dropoff_lng }
      : { lat: active?.pickup_lat, lng: active?.pickup_lng };

    const send = async () => {
      if (stopped || !latest) return;
      const { latitude, longitude, accuracy, heading, speed } = latest.coords;
      if (target.lat != null && target.lng != null) {
        const km = roadDistanceKmClient(latitude, longitude, target.lat, target.lng);
        setLiveDistance(km);
        setLiveEta(km == null ? null : Math.max(1, Math.round((km / 22) * 60)));
      }
      try {
        await api.sendLocation(rideId, latitude, longitude, {
          accuracy,
          heading: Number.isFinite(heading) ? heading : null,
          speed: Number.isFinite(speed) ? speed : null,
        });
      } catch {
        // A gap in mobile data is normal; the next tick retries.
      }
    };

    void send();
    const timer = window.setInterval(send, 8000);

    return () => {
      stopped = true;
      navigator.geolocation.clearWatch(watch);
      window.clearInterval(timer);
    };
  }, [active?.id, active?.status, active?.pickup_lat, active?.pickup_lng, active?.dropoff_lat, active?.dropoff_lng]);

  // Keep the screen on while a rider is on a trip: a locked phone stops GPS.
  useEffect(() => {
    const riding = active && (active.status === 'accepted' || active.status === 'in_progress');
    if (!riding || !('wakeLock' in navigator)) {
      setScreenAwake(false);
      return undefined;
    }
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;

    const request = async () => {
      try {
        lock = await navigator.wakeLock.request('screen');
        if (!cancelled) setScreenAwake(true);
        lock.addEventListener('release', () => setScreenAwake(false));
      } catch {
        if (!cancelled) setScreenAwake(false);
      }
    };
    void request();

    const onVisible = () => {
      if (document.visibilityState === 'visible') void request();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      lock?.release().catch(() => {});
      setScreenAwake(false);
    };
  }, [active?.id, active?.status]);

  // While online and idle, refresh the rider's presence so "nearby" stays true.
  useEffect(() => {
    if (!me?.driver.is_online) return undefined;
    const push = () => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          void api.updateDriverStatus({
            is_online: true,
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          }).catch(() => {});
        },
        () => {},
        { enableHighAccuracy: false, maximumAge: 60000, timeout: 12000 },
      );
    };
    push();
    const timer = window.setInterval(push, 60000);
    return () => window.clearInterval(timer);
  }, [me?.driver.is_online]);

  const handleToggleOnline = async () => {
    if (!me) return;
    const nextState = !me.driver.is_online;
    setOnlineToggling(true);
    // Going online without a position would make "nearby riders" lie, so ask
    // for one first. If the rider refuses, they can still receive requests.
    const position = await new Promise<GeolocationPosition | null>((resolve) => {
      if (!('geolocation' in navigator)) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (found) => resolve(found),
        () => resolve(null),
        { enableHighAccuracy: true, maximumAge: 30000, timeout: 8000 },
      );
    });
    try {
      const res = await api.updateDriverStatus({
        is_online: nextState,
        ...(position
          ? { lat: position.coords.latitude, lng: position.coords.longitude }
          : {}),
      });
      setMe((prev) =>
        prev
          ? {
              ...prev,
              driver: { ...prev.driver, is_online: res.driver.is_online },
            }
          : prev
      );
    } catch {
      alert('Could not update status. Please try again.');
    } finally {
      setOnlineToggling(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!isValidUgandanMobile(form.phone)) {
      setAuthError('Enter your Ugandan mobile number, e.g. 0772 123 456');
      return;
    }
    if (form.password.length < 8) {
      setAuthError('Password must be at least 8 characters');
      return;
    }

    setAuthBusy(true);
    try {
      const next = await api.login({ phone: normalizePhone(form.phone), password: form.password });
      if (next.role !== 'driver') {
        setAuthError('This is a passenger account. Please register as a rider or use Customer Dashboard.');
        return;
      }
      setSession(next);
      setSessionState(next);
    } catch (caught) {
      setAuthError(caught instanceof ApiError ? caught.message : 'Could not sign in.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!form.name.trim()) {
      setAuthError('Please enter your full name');
      return;
    }
    if (!isValidUgandanMobile(form.phone)) {
      setAuthError('Enter your Ugandan mobile number, e.g. 0772 123 456');
      return;
    }
    if (form.password.length < 8) {
      setAuthError('Password must be at least 8 characters');
      return;
    }

    setAuthBusy(true);
    try {
      await api.register({
        name: form.name.trim(),
        phone: normalizePhone(form.phone),
        password: form.password,
        role: 'driver',
        city: form.city,
        vehicle_info: form.vehicle.trim() || 'Bajaj Boxer 100',
      });
      const next = await api.login({ phone: normalizePhone(form.phone), password: form.password });
      setSession(next);
      setSessionState(next);
    } catch (caught) {
      setAuthError(caught instanceof ApiError ? caught.message : 'Could not create rider account.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDemoRider = async (phone: string) => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const next = await api.login({ phone, password: 'password123' });
      setSession(next);
      setSessionState(next);
    } catch {
      setAuthError('Demo rider account could not be reached.');
    } finally {
      setAuthBusy(false);
    }
  };

  const acceptRide = async (ride: Ride) => {
    setBusyId(ride.id);
    setError(null);
    try {
      const result = await api.acceptRide(ride.id);
      setActive(result.ride);
      setQueue((current) => current.filter((entry) => entry.id !== ride.id));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not accept ride.');
      void loadDashboard();
    } finally {
      setBusyId(null);
    }
  };

  const rejectRide = (rideId: number) => {
    setQueue((current) => current.filter((r) => r.id !== rideId));
  };

  const markArrived = async () => {
    if (!active) return;
    setArriving(true);
    setError(null);
    try {
      const result = await api.arriveRide(active.id);
      setActive(result.ride);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not mark arrival.');
    } finally {
      setArriving(false);
    }
  };

  const startTrip = async () => {
    if (!active) return;
    setPinError(null);
    if (!/^\d{4}$/.test(pinInput)) {
      setPinError('Ask your passenger for the 4-digit PIN shown in their app.');
      return;
    }
    setStarting(true);
    try {
      const result = await api.updateRideStatus(active.id, 'in_progress', pinInput);
      setActive(result.ride);
      setPinInput('');
    } catch (caught) {
      setPinError(caught instanceof ApiError ? caught.message : 'Could not start the trip.');
    } finally {
      setStarting(false);
    }
  };

  const changeStatus = async (status: 'in_progress' | 'completed' | 'cancelled') => {
    if (!active) return;
    setBusyId(active.id);
    setError(null);
    try {
      const result = await api.updateRideStatus(active.id, status);
      if (status === 'completed' || status === 'cancelled') {
        setActive(null);
        void loadDashboard();
      } else {
        setActive(result.ride);
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not update ride status.');
    } finally {
      setBusyId(null);
    }
  };

  // If not signed in as a rider:
  if (!session) {
    return (
      <div className="page-shell" style={{ maxWidth: '480px', margin: '0 auto', paddingTop: '6.5rem' }}>
        <header style={{ textAlign: 'center', marginBottom: '2rem' }}>
          <div className="eyebrow" style={{ justifyContent: 'center', marginBottom: '0.5rem' }}>
            <span className="pulse-dot" /> Rider Portal
          </div>
          <h1 style={{ fontSize: '2.2rem', fontWeight: 800 }}>Keep 100% of your fare</h1>
          <p style={{ color: 'var(--muted)', marginTop: '0.5rem', fontSize: '0.9rem' }}>
            PearlBoda takes 0% commission. No deductions, no hidden charges. Accept trips across Kampala, Hoima, and Fort Portal.
          </p>
        </header>

        <div className="auth-card" style={{ background: '#111018', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '20px', padding: '1.8rem' }}>
          {/* Quick Demo Rider Accounts */}
          <div style={{ marginBottom: '1.4rem', padding: '0.9rem', borderRadius: '12px', background: 'rgba(250,204,21,0.08)', border: '1px solid rgba(250,204,21,0.25)' }}>
            <span style={{ fontSize: '0.72rem', color: '#facc15', display: 'block', fontWeight: 700, marginBottom: '0.5rem', textAlign: 'center' }}>
              ⚡ Instant Demo Rider Logins:
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.4rem' }}>
              <button
                type="button"
                className="button button-ghost button-small"
                onClick={() => handleDemoRider('+256782123456')}
                style={{ padding: '4px', fontSize: '11px', textAlign: 'center', height: 'auto' }}
              >
                Musa<br />(Kampala)
              </button>
              <button
                type="button"
                className="button button-ghost button-small"
                onClick={() => handleDemoRider('+256775987654')}
                style={{ padding: '4px', fontSize: '11px', textAlign: 'center', height: 'auto' }}
              >
                Julius<br />(Hoima)
              </button>
              <button
                type="button"
                className="button button-ghost button-small"
                onClick={() => handleDemoRider('+256701112233')}
                style={{ padding: '4px', fontSize: '11px', textAlign: 'center', height: 'auto' }}
              >
                Brian<br />(Fort Portal)
              </button>
            </div>
          </div>

          <div className="auth-tabs" role="tablist" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.4rem', marginBottom: '1.4rem' }}>
            <button
              type="button"
              className={mode === 'login' ? 'active' : ''}
              onClick={() => { setMode('login'); setAuthError(null); }}
              style={{
                padding: '0.65rem',
                borderRadius: '10px',
                border: mode === 'login' ? '1px solid #a78bfa' : '1px solid rgba(255,255,255,0.08)',
                background: mode === 'login' ? 'rgba(124,58,237,0.2)' : 'none',
                color: '#fff',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              Rider Sign In
            </button>
            <button
              type="button"
              className={mode === 'register' ? 'active' : ''}
              onClick={() => { setMode('register'); setAuthError(null); }}
              style={{
                padding: '0.65rem',
                borderRadius: '10px',
                border: mode === 'register' ? '1px solid #a78bfa' : '1px solid rgba(255,255,255,0.08)',
                background: mode === 'register' ? 'rgba(124,58,237,0.2)' : 'none',
                color: '#fff',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              Join as Boda Rider
            </button>
          </div>

          <form onSubmit={mode === 'login' ? handleLogin : handleRegister} noValidate>
            {mode === 'register' && (
              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#d5d1df', marginBottom: '0.3rem' }}>
                  Full Name
                </label>
                <input
                  className="plain-input"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Musa Kiggundu"
                  autoComplete="name"
                />
              </div>
            )}

            <div style={{ marginBottom: '1rem' }}>
              <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#d5d1df', marginBottom: '0.3rem' }}>
                Phone Number
              </label>
              <input
                className="plain-input"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="0772 123 456"
                inputMode="tel"
                autoComplete="tel"
              />
            </div>

            <div style={{ marginBottom: '1.2rem' }}>
              <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#d5d1df', marginBottom: '0.3rem' }}>
                Password
              </label>
              <input
                className="plain-input"
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="At least 8 characters"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              />
            </div>

            {mode === 'register' && (
              <>
                <div style={{ marginBottom: '1rem' }}>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#d5d1df', marginBottom: '0.3rem' }}>
                    Operating City
                  </label>
                  <select
                    className="plain-input"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                  >
                    {cities.map((c) => (
                      <option key={c.name} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                </div>

                <div style={{ marginBottom: '1.2rem' }}>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#d5d1df', marginBottom: '0.3rem' }}>
                    Motorbike & Number Plate
                  </label>
                  <input
                    className="plain-input"
                    value={form.vehicle}
                    onChange={(e) => setForm({ ...form, vehicle: e.target.value })}
                    placeholder="e.g. Bajaj Boxer 100 · UEX 123A"
                  />
                </div>
              </>
            )}

            {authError && (
              <div className="form-error" role="alert">
                <TriangleAlert size={16} />
                <span>{authError}</span>
              </div>
            )}

            <button
              type="submit"
              className="button button-primary button-full"
              disabled={authBusy}
              style={{ height: '48px' }}
            >
              {authBusy ? (
                <>
                  <LoaderCircle size={18} className="spin" /> Please wait...
                </>
              ) : mode === 'login' ? (
                'Sign In to Ride'
              ) : (
                'Create Rider Account'
              )}
            </button>
          </form>

          <div style={{ textAlign: 'center', marginTop: '1.4rem' }}>
            <Link to="/customer" style={{ color: '#ec4899', fontSize: '0.78rem', textDecoration: 'underline' }}>
              Looking for a ride? Switch to Passenger Login →
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isOnline = me?.driver.is_online ?? true;

  return (
    <div className="section-shell" style={{ paddingTop: '5.5rem', paddingBottom: '4rem' }}>
      {/* Rider Topbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.8rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem' }}>
          <div
            style={{
              width: '46px',
              height: '46px',
              borderRadius: '50%',
              background: 'linear-gradient(135deg, #7c3aed, #ec4899)',
              color: '#fff',
              display: 'grid',
              placeItems: 'center',
              fontWeight: 800,
              fontSize: '1.1rem',
            }}
          >
            {(me?.driver.name || session.name).slice(0, 1).toUpperCase()}
          </div>
          <div>
            <div className="eyebrow" style={{ marginBottom: '0.2rem' }}>
              <span className="pulse-dot" /> Rider Dashboard
            </div>
            <h1 style={{ fontSize: '1.8rem', fontWeight: 800, margin: 0 }}>
              {me?.driver.name || session.name}
            </h1>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.75rem', color: 'var(--muted)', marginTop: '2px' }}>
              <span>{me?.driver.city || 'Uganda'}</span>
              <span>·</span>
              <span>{me?.driver.stage || 'Central Stage'}</span>
              <span>·</span>
              <span style={{ color: me?.driver.rating ? '#facc15' : '#a78bfa', fontWeight: 700 }}>
                {me?.driver.rating ? `★ ${me.driver.rating}` : 'New rider'}
              </span>
            </div>
          </div>
        </div>

        {/* Online / Offline Switch and Sign Out */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <button
            type="button"
            onClick={handleToggleOnline}
            disabled={onlineToggling}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.5rem 1rem',
              borderRadius: '999px',
              border: isOnline ? '1px solid #34d399' : '1px solid rgba(255,255,255,0.15)',
              background: isOnline ? 'rgba(52,211,153,0.15)' : 'rgba(255,255,255,0.05)',
              color: isOnline ? '#86efac' : 'var(--muted)',
              fontWeight: 700,
              fontSize: '0.8rem',
              cursor: 'pointer',
              transition: 'all 0.2s',
            }}
          >
            <Power size={15} />
            {isOnline ? 'Online · Receiving Rides' : 'Offline'}
          </button>

          <button type="button" className="button button-ghost button-small" onClick={signOut}>
            <LogOut size={15} /> Sign Out
          </button>
        </div>
      </div>

      {/* Tabs navigation: Requests, Earnings, History */}
      <div style={{ display: 'flex', gap: '0.5rem', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '0.8rem', marginBottom: '1.8rem' }}>
        <button
          type="button"
          onClick={() => setCurrentTab('requests')}
          style={{
            padding: '0.5rem 1rem',
            borderRadius: '10px',
            background: currentTab === 'requests' ? 'rgba(124,58,237,0.2)' : 'none',
            border: currentTab === 'requests' ? '1px solid #a78bfa' : '1px solid transparent',
            color: currentTab === 'requests' ? '#fff' : 'var(--muted)',
            fontWeight: 700,
            fontSize: '0.82rem',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <Bike size={15} /> Live Requests {queue.length > 0 && <span style={{ background: '#ec4899', color: '#fff', padding: '1px 6px', borderRadius: '999px', fontSize: '10px' }}>{queue.length}</span>}
        </button>

        <button
          type="button"
          onClick={() => setCurrentTab('earnings')}
          style={{
            padding: '0.5rem 1rem',
            borderRadius: '10px',
            background: currentTab === 'earnings' ? 'rgba(124,58,237,0.2)' : 'none',
            border: currentTab === 'earnings' ? '1px solid #a78bfa' : '1px solid transparent',
            color: currentTab === 'earnings' ? '#fff' : 'var(--muted)',
            fontWeight: 700,
            fontSize: '0.82rem',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <Wallet size={15} /> Earnings & 0% Commission
        </button>

        <button
          type="button"
          onClick={() => setCurrentTab('history')}
          style={{
            padding: '0.5rem 1rem',
            borderRadius: '10px',
            background: currentTab === 'history' ? 'rgba(124,58,237,0.2)' : 'none',
            border: currentTab === 'history' ? '1px solid #a78bfa' : '1px solid transparent',
            color: currentTab === 'history' ? '#fff' : 'var(--muted)',
            fontWeight: 700,
            fontSize: '0.82rem',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <History size={15} /> Trip History ({history.length})
        </button>
      </div>

      {/* Active Trip Banner if on an assigned ride */}
      {active && (
        <section
          style={{
            background: 'linear-gradient(135deg, rgba(124,58,237,0.18), rgba(236,72,153,0.08))',
            border: '1px solid rgba(167,139,250,0.4)',
            borderRadius: '20px',
            padding: '1.6rem',
            marginBottom: '2rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.8rem', marginBottom: '1.2rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <span className={`status-pill status-${active.status}`}>{STATUS_META[active.status].label}</span>
              <span style={{ fontSize: '0.82rem', color: '#22d3ee', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <LocateFixed size={13} />
                {geoState === 'sharing' ? 'Sharing Live GPS' : 'GPS Idle'}
                {screenAwake ? ' · screen on' : ''}
              </span>
            </div>
            <span style={{ fontSize: '0.85rem', color: '#f8f8fa', fontWeight: 700 }}>
              Ride #{active.id} · {active.pickup_city}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.5rem', alignItems: 'center' }}>
            <div>
              <h2 style={{ fontSize: '1.3rem', fontWeight: 800, margin: '0 0 0.4rem 0' }}>{active.passenger_name}</h2>
              {active.phone && (
                <div style={{ marginBottom: '1rem' }}>
                  <a href={telHref(active.phone)} style={{ color: '#22d3ee', fontWeight: 700, fontSize: '0.95rem' }}>
                    {formatPhone(active.phone)}
                  </a>
                </div>
              )}

              {active.pickup_notes && (
                <div className="rider-note">
                  <Info size={15} />
                  <span><strong>Find them:</strong> {active.pickup_notes}</span>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', margin: '1rem 0 0.8rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem' }}>
                  <MapPin size={16} style={{ color: '#34d399', flexShrink: 0 }} />
                  <span><strong>Pickup:</strong> {active.pickup_location}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem' }}>
                  <Navigation size={16} style={{ color: '#f43f5e', flexShrink: 0 }} />
                  <span><strong>Dropoff:</strong> {active.dropoff_location ?? active.dropoff_city}</span>
                </div>
              </div>

              {(liveDistance != null || active.pickup_distance_km != null) && (
                <div className="eta-strip" aria-live="polite">
                  <strong>
                    ~{liveEta ?? active.pickup_eta_minutes ?? active.dropoff_eta_minutes ?? '—'} min
                  </strong>
                  <span>
                    {liveDistance ?? active.pickup_distance_km ?? active.dropoff_distance_km ?? '—'} km to{' '}
                    {active.status === 'in_progress' ? 'drop-off' : 'pickup'}
                  </span>
                  <span className="eta-live">{geoState === 'sharing' ? 'Live' : 'GPS idle'}</span>
                </div>
              )}

              {(active.pickup_lat != null || active.dropoff_lat != null) && (
                <div className="navigate-grid">
                  {mapsDirections(active.pickup_lat, active.pickup_lng) && (
                    <a className="button button-ghost button-small" href={mapsDirections(active.pickup_lat, active.pickup_lng)!} target="_blank" rel="noreferrer">
                      <Navigation size={14} /> Navigate to pickup
                    </a>
                  )}
                  {mapsDirections(active.dropoff_lat, active.dropoff_lng) && (
                    <a className="button button-ghost button-small" href={mapsDirections(active.dropoff_lat, active.dropoff_lng)!} target="_blank" rel="noreferrer">
                      <Navigation size={14} /> Navigate to drop-off
                    </a>
                  )}
                </div>
              )}

              {/* Action Buttons */}
              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                {active.phone && (
                  <a href={telHref(active.phone)} className="button button-primary button-small">
                    <Phone size={15} /> Call Passenger
                  </a>
                )}
                {active.status === 'in_progress' && (
                  <button
                    type="button"
                    className="button button-ghost button-small"
                    onClick={() => changeStatus('completed')}
                    disabled={busyId === active.id}
                    style={{ borderColor: '#34d399', color: '#86efac' }}
                  >
                    <CheckCircle2 size={15} /> Complete trip
                  </button>
                )}
                <button
                  type="button"
                  className="button button-danger button-small"
                  onClick={() => changeStatus('cancelled')}
                  disabled={busyId === active.id}
                >
                  Cancel
                </button>
              </div>
            </div>

            {/* Map */}
            <div style={{ height: '220px', borderRadius: '14px', overflow: 'hidden' }}>
              <PearlBodaMap
                city={active.pickup_city}
                cities={cities}
                pickup={
                  active.pickup_lat != null && active.pickup_lng != null
                    ? { lat: active.pickup_lat, lng: active.pickup_lng }
                    : null
                }
                destination={
                  active.dropoff_lat != null && active.dropoff_lng != null
                    ? { lat: active.dropoff_lat, lng: active.dropoff_lng }
                    : null
                }
                height="220px"
                interactive={false}
              />
            </div>
          </div>

            {active.status === 'accepted' && (
              <div
                style={{
                  marginTop: '1rem',
                  padding: '0.9rem',
                  border: '1px solid rgba(251,191,36,0.4)',
                  borderRadius: '14px',
                  background: 'rgba(251,191,36,0.06)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.78rem', fontWeight: 700, color: '#fde68a' }}>
                  <KeyRound size={15} />
                  {active.arrived ? 'Passenger notified — read their PIN' : "Start the trip with your passenger's PIN"}
                </div>
                <div className="pin-input-row">
                  <input
                    className="pin-input"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={4}
                    value={pinInput}
                    aria-label="Passenger pickup PIN"
                    onChange={(event) => {
                      setPinInput(event.target.value.replace(/\D/g, '').slice(0, 4));
                      setPinError(null);
                    }}
                    placeholder="••••"
                  />
                  <button
                    type="button"
                    className="button button-primary button-small"
                    onClick={startTrip}
                    disabled={starting || pinInput.length !== 4}
                  >
                    {starting ? 'Starting…' : 'Start trip'}
                  </button>
                  {!active.arrived && (
                    <button
                      type="button"
                      className="button button-ghost button-small"
                      onClick={markArrived}
                      disabled={arriving}
                    >
                      <MapPin size={14} /> {arriving ? 'Sending…' : "I'm at the pickup"}
                    </button>
                  )}
                </div>
                {pinError && <span className="pin-error">{pinError}</span>}
                <p style={{ margin: '0.5rem 0 0 0', fontSize: '0.7rem', color: 'var(--muted)' }}>
                  {active.arrived
                    ? 'Ask the passenger to read the 4 digits on their tracking page.'
                    : "Tap “I'm at the pickup” when you arrive so they know to come out."}
                </p>
              </div>
            )}

        </section>
      )}

      {/* Tab: Live Requests */}
      {currentTab === 'requests' && (
        <section>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.2rem' }}>
            <div>
              <h2 style={{ fontSize: '1.3rem', fontWeight: 800, margin: 0 }}>
                Open Requests in {me?.driver.city || 'Your City'}
              </h2>
              <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                {isOnline ? 'Listening for new bookings in real time' : 'You are currently offline'}
              </span>
            </div>
            <button type="button" className="button button-ghost button-small" onClick={() => void loadDashboard()}>
              <RefreshCw size={14} /> Refresh
            </button>
          </div>

          {!isOnline && (
            <div style={{ padding: '1rem', borderRadius: '14px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', marginBottom: '1rem', textAlign: 'center' }}>
              <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--muted)' }}>
                You are currently offline. Turn your status <strong>Online</strong> at the top to receive incoming passenger requests.
              </p>
            </div>
          )}

          {queue.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '3.5rem 1rem', background: '#111018', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '20px', color: 'var(--muted)' }}>
              <span className="pulse-dot" style={{ margin: '0 auto 0.8rem', display: 'block' }} />
              <p style={{ fontSize: '0.95rem', fontWeight: 600, color: '#f8f8fa' }}>No open requests right now</p>
              <p style={{ fontSize: '0.8rem', maxWidth: '380px', margin: '0.3rem auto 0' }}>
                Keep this dashboard open. As soon as a passenger books in {me?.driver.city || 'your city'}, it will appear here instantly.
              </p>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '1rem' }}>
              {queue.map((ride) => (
                <div
                  key={ride.id}
                  style={{
                    background: '#111018',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: '16px',
                    padding: '1.4rem',
                    boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.8rem' }}>
                      <span className="eyebrow" style={{ fontSize: '11px' }}>
                        {ride.pickup_city} · {formatRideTime(ride.ride_time)}
                      </span>
                      <strong style={{ fontSize: '1.15rem', color: '#86efac' }}>
                        {formatUgx(ride.fare_estimate) ?? 'UGX 4,000'}
                      </strong>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '1.2rem' }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontSize: '0.84rem', color: '#f8f8fa' }}>
                        <MapPin size={16} style={{ color: '#34d399', flexShrink: 0, marginTop: '2px' }} />
                        <span>{ride.pickup_location}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontSize: '0.84rem', color: '#f8f8fa' }}>
                        <Navigation size={16} style={{ color: '#f43f5e', flexShrink: 0, marginTop: '2px' }} />
                        <span>{ride.dropoff_location ?? ride.dropoff_city}</span>
                      </div>
                    </div>

                    <div style={{ fontSize: '0.75rem', color: 'var(--muted)', marginBottom: '1.2rem' }}>
                      Passenger: <strong>{ride.passenger_name}</strong> {ride.distance_km && `· ${ride.distance_km} km`}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '0.6rem' }}>
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => acceptRide(ride)}
                      disabled={Boolean(active) || busyId === ride.id}
                      style={{ flex: 2 }}
                    >
                      {busyId === ride.id ? <LoaderCircle size={15} className="spin" /> : 'Accept Ride'}
                    </button>
                    <button
                      type="button"
                      className="button button-ghost"
                      onClick={() => rejectRide(ride.id)}
                      style={{ flex: 1 }}
                    >
                      Pass
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Tab: Earnings & Commission */}
      {currentTab === 'earnings' && (
        <section>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '2rem' }}>
            <div style={{ background: '#111018', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '16px', padding: '1.4rem' }}>
              <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#86efac', fontWeight: 700 }}>
                Today's Earnings
              </span>
              <div style={{ fontSize: '1.8rem', fontWeight: 800, color: '#fff', marginTop: '0.3rem' }}>
                {formatUgx(earnings?.todayEarnings ?? 0) ?? 'UGX 0'}
              </div>
              <span style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
                {earnings?.todayRides ?? 0} rides completed today
              </span>
            </div>

            <div style={{ background: '#111018', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '16px', padding: '1.4rem' }}>
              <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#38bdf8', fontWeight: 700 }}>
                7-Day Earnings
              </span>
              <div style={{ fontSize: '1.8rem', fontWeight: 800, color: '#fff', marginTop: '0.3rem' }}>
                {formatUgx(earnings?.weekEarnings ?? 0) ?? 'UGX 0'}
              </div>
              <span style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
                {earnings?.weekRides ?? 0} rides this week
              </span>
            </div>

            <div style={{ background: '#111018', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '16px', padding: '1.4rem' }}>
              <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#facc15', fontWeight: 700 }}>
                Total Commission Saved
              </span>
              <div style={{ fontSize: '1.8rem', fontWeight: 800, color: '#facc15', marginTop: '0.3rem' }}>
                {formatUgx(earnings?.commissionSaved ?? 0) ?? 'UGX 0'}
              </div>
              <span style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
                Money kept vs 15% corporate apps
              </span>
            </div>
          </div>

          <div style={{ background: '#111018', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '18px', padding: '1.6rem' }}>
            <h3 style={{ fontSize: '1.1rem', fontWeight: 800, margin: '0 0 0.8rem 0' }}>The PearlBoda Rider Pledge</h3>
            <p style={{ color: 'var(--muted)', fontSize: '0.85rem', lineHeight: 1.6, margin: 0 }}>
              PearlBoda is designed around Uganda's SACCO and boda boda stage culture. We charge 0% commission on rides. The money agreed between you and the customer goes 100% straight into your pocket or mobile money account.
            </p>
          </div>
        </section>
      )}

      {/* Tab: Trip History */}
      {currentTab === 'history' && (
        <section style={{ background: '#111018', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '20px', padding: '1.8rem' }}>
          <h2 style={{ fontSize: '1.3rem', fontWeight: 800, margin: '0 0 1.2rem 0' }}>Your Completed Trips</h2>

          {history.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--muted)' }}>
              <History size={32} style={{ color: '#7c3aed', margin: '0 auto 0.6rem', opacity: 0.6 }} />
              <p>No trip history recorded yet.</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
              {history.map((ride) => (
                <div
                  key={ride.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '1rem',
                    padding: '1rem 1.2rem',
                    borderRadius: '14px',
                    background: 'rgba(255,255,255,0.02)',
                    border: '1px solid rgba(255,255,255,0.05)',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.3rem' }}>
                      <span className={`status-pill status-${ride.status}`} style={{ fontSize: '10px' }}>
                        {STATUS_META[ride.status].label}
                      </span>
                      <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                        {ride.pickup_city} · {new Date(ride.created_at).toLocaleDateString('en-UG', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>

                    <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#f8f8fa' }}>
                      {ride.pickup_location} → {ride.dropoff_location ?? ride.dropoff_city}
                    </div>

                    <div style={{ fontSize: '0.75rem', color: 'var(--muted)', marginTop: '2px' }}>
                      Passenger: {ride.passenger_name}
                      {ride.rating && (
                        <span style={{ marginLeft: '0.8rem', color: '#facc15' }}>
                          {'★'.repeat(ride.rating)} Rated
                        </span>
                      )}
                    </div>
                  </div>

                  <div style={{ textAlign: 'right' }}>
                    <span style={{ fontSize: '1.1rem', fontWeight: 800, color: '#86efac' }}>
                      {formatUgx(ride.fare_estimate) ?? 'Agreed fare'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
