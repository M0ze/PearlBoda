import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  LoaderCircle,
  LocateFixed,
  LogOut,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  UserRound,
  Wallet,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { ApiError, api, getSession, setSession } from '../lib/api';
import { createRideSocket } from '../lib/socket';
import { STATUS_META, formatRideTime, formatUgx } from '../lib/format';
import { formatPhone, isValidUgandanMobile, normalizePhone, telHref } from '../lib/phone';
import type { City, DriverMe, Ride, Session } from '../lib/types';

interface RiderBoardProps {
  cities: City[];
  whatsappNumber: string;
}

type GeoState = 'off' | 'requesting' | 'sharing' | 'denied' | 'error';

function errorMessage(caught: unknown, fallback: string): string {
  if (caught instanceof ApiError) return caught.message;
  if (caught instanceof Error) return caught.message;
  return fallback;
}

export function RiderBoard({ cities, whatsappNumber }: RiderBoardProps) {
  const [session, setSessionState] = useState<Session | null>(() => {
    const stored = getSession();
    return stored?.role === 'driver' ? stored : null;
  });
  const [me, setMe] = useState<DriverMe | null>(null);
  const [queue, setQueue] = useState<Ride[]>([]);
  const [active, setActive] = useState<Ride | null>(null);
  const [loading, setLoading] = useState(Boolean(session));
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [geoState, setGeoState] = useState<GeoState>('off');
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    phone: '',
    password: '',
    city: cities[0]?.name ?? 'Kampala',
    vehicle: '',
  });
  const socketRef = useRef<Socket | null>(null);

  const signOut = useCallback(() => {
    setSession(null);
    setSessionState(null);
    setMe(null);
    setActive(null);
    setQueue([]);
    setError(null);
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!session) return;
    try {
      const [profile, rides] = await Promise.all([api.driverMe(), api.listRides()]);
      setMe(profile);
      setActive(profile.activeRide);
      setQueue(rides.filter((ride) => ride.status === 'pending' && ride.id !== profile.activeRide?.id));
      setError(null);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        signOut();
        return;
      }
      setError(errorMessage(caught, 'Could not load your dashboard.'));
    } finally {
      setLoading(false);
    }
  }, [session, signOut]);

  useEffect(() => {
    if (!session) return;
    setLoading(true);
    void loadDashboard();
  }, [session, loadDashboard]);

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

  // Share the rider's position only while they are on an assigned, active ride.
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
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
    );

    const send = async () => {
      if (stopped || !latest) return;
      try {
        await api.sendLocation(rideId, latest.coords.latitude, latest.coords.longitude);
      } catch {
        /* a gap in mobile data is normal; the next tick retries */
      }
    };

    void send();
    const timer = window.setInterval(send, 10000);

    return () => {
      stopped = true;
      navigator.geolocation.clearWatch(watch);
      window.clearInterval(timer);
    };
  }, [active?.id, active?.status]);

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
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
        setAuthError('That is a passenger account. Use "Create rider account" below.');
        return;
      }
      setSession(next);
      setSessionState(next);
    } catch (caught) {
      setAuthError(errorMessage(caught, 'Could not sign in.'));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRegister = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAuthError(null);
    if (form.name.trim().length < 2) {
      setAuthError('Tell us your name');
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
        vehicle_info: form.vehicle.trim(),
      });
      const next = await api.login({ phone: normalizePhone(form.phone), password: form.password });
      setSession(next);
      setSessionState(next);
    } catch (caught) {
      setAuthError(errorMessage(caught, 'Could not create your rider account.'));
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
      setError(errorMessage(caught, 'Could not accept that ride.'));
      void loadDashboard();
    } finally {
      setBusyId(null);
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
        setMe((current) => (current && status === 'completed'
          ? { ...current, completedToday: current.completedToday + 1 }
          : current));
        void loadDashboard();
      } else {
        setActive(result.ride);
      }
    } catch (caught) {
      setError(errorMessage(caught, 'Could not update the ride.'));
    } finally {
      setBusyId(null);
    }
  };

  if (!session) {
    return (
      <div className="page-shell rider-page">
        <a href="#/" className="back-link"><ArrowLeft size={16} /> Home</a>
        <header className="rider-hero">
          <span className="eyebrow">For riders</span>
          <h1>Keep every shilling you earn.</h1>
          <p>PearlBoda takes no commission. Accept requests in your city, call the passenger, and ride.</p>
        </header>

        <div className="auth-card">
          <div className="auth-tabs" role="tablist" aria-label="Rider account">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={mode === 'login' ? 'active' : ''}
              onClick={() => { setMode('login'); setAuthError(null); }}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={mode === 'register' ? 'active' : ''}
              onClick={() => { setMode('register'); setAuthError(null); }}
            >
              Create rider account
            </button>
          </div>

          <form onSubmit={mode === 'login' ? handleLogin : handleRegister} noValidate>
            {mode === 'register' && (
              <label className="field" htmlFor="rider-name">
                Full name
                <input
                  id="rider-name"
                  className="plain-input"
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                  autoComplete="name"
                  placeholder="Musa Kiggundu"
                />
              </label>
            )}

            <label className="field" htmlFor="rider-phone">
              Phone number
              <input
                id="rider-phone"
                className="plain-input"
                value={form.phone}
                onChange={(event) => setForm({ ...form, phone: event.target.value })}
                inputMode="tel"
                autoComplete="tel"
                placeholder="0772 123 456"
              />
            </label>

            <label className="field" htmlFor="rider-password">
              Password
              <input
                id="rider-password"
                className="plain-input"
                type="password"
                value={form.password}
                onChange={(event) => setForm({ ...form, password: event.target.value })}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                placeholder="At least 8 characters"
              />
            </label>

            {mode === 'register' && (
              <>
                <label className="field" htmlFor="rider-city">
                  City you ride in
                  <select
                    id="rider-city"
                    className="plain-input"
                    value={form.city}
                    onChange={(event) => setForm({ ...form, city: event.target.value })}
                  >
                    {cities.map((city) => <option key={city.name} value={city.name}>{city.name}</option>)}
                  </select>
                </label>
                <label className="field" htmlFor="rider-vehicle">
                  Bike and plate number
                  <input
                    id="rider-vehicle"
                    className="plain-input"
                    value={form.vehicle}
                    onChange={(event) => setForm({ ...form, vehicle: event.target.value })}
                    placeholder="e.g. Bajaj Boxer · UEX 123A"
                  />
                  <span className="field-hint">Helps us verify you before the pilot expands.</span>
                </label>
              </>
            )}

            {authError && (
              <div className="form-error" role="alert">
                <TriangleAlert size={16} aria-hidden="true" />
                <span>{authError}</span>
              </div>
            )}

            <button className="button button-primary button-full" type="submit" disabled={authBusy}>
              {authBusy
                ? <><LoaderCircle className="spin" size={18} /> Please wait…</>
                : mode === 'login' ? 'Sign in to ride' : 'Create my rider account'}
            </button>
          </form>

          <ul className="rider-perks">
            <li><Wallet size={16} /> 0% commission on every fare</li>
            <li><ShieldCheck size={16} /> Your number is only shared after you accept</li>
            <li><LocateFixed size={16} /> Location is shared only during an active trip</li>
          </ul>
        </div>
      </div>
    );
  }

  return (
    <div className="page-shell rider-page">
      <a href="#/" className="back-link"><ArrowLeft size={16} /> Home</a>

      <header className="rider-topbar">
        <div className="rider-identity">
          <div className="rider-avatar" aria-hidden="true">{(me?.driver.name ?? session.name).slice(0, 1).toUpperCase()}</div>
          <div>
            <span className="eyebrow">Rider dashboard</span>
            <h1>{me?.driver.name ?? session.name}</h1>
            <span className={`badge ${session.verified ? 'badge-ok' : 'badge-warn'}`}>
              {session.verified ? <><BadgeCheck size={13} /> Verified rider</> : 'Verification pending'}
            </span>
          </div>
        </div>
        <button type="button" className="button button-ghost button-small" onClick={signOut}>
          <LogOut size={15} /> Sign out
        </button>
      </header>

      <div className="rider-stats">
        <span><Wallet size={16} /> {me?.completedToday ?? 0} completed today</span>
        <span><ShieldCheck size={16} /> 0% commission</span>
        <span><UserRound size={16} /> {me?.driver.city ?? 'Uganda'}</span>
      </div>

      {error && (
        <div className="form-error" role="alert">
          <TriangleAlert size={16} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="tracker-card tracker-loading" aria-live="polite">
          <LoaderCircle className="spin" size={24} />
          <p>Loading your requests…</p>
        </div>
      ) : active ? (
        <section className="active-ride" aria-label="Current ride">
          <div className="active-head">
            <span className={`status-pill status-${active.status}`}>{STATUS_META[active.status].label}</span>
            <span className={`geo-pill geo-${geoState}`}>
              <LocateFixed size={13} />
              {geoState === 'sharing' ? 'Sharing location'
                : geoState === 'requesting' ? 'Starting location…'
                  : geoState === 'denied' ? 'Location blocked'
                    : geoState === 'error' ? 'Location unavailable'
                      : 'Location idle'}
            </span>
          </div>

          <h2>{active.passenger_name}</h2>
          {active.phone && (
            <a className="passenger-phone" href={telHref(active.phone)}>{formatPhone(active.phone)}</a>
          )}

          <div className="ride-route">
            <div><MapPin size={16} aria-hidden="true" /><span>{active.pickup_location}</span></div>
            <div><Navigation size={16} aria-hidden="true" /><span>{active.dropoff_location ?? active.dropoff_city}</span></div>
          </div>

          <div className="active-actions">
            {active.phone && (
              <a className="button button-primary button-small" href={telHref(active.phone)}>
                <Phone size={15} /> Call
              </a>
            )}
            {active.status === 'accepted' && (
              <button type="button" className="button button-ghost button-small" onClick={() => changeStatus('in_progress')} disabled={busyId === active.id}>
                Start trip
              </button>
            )}
            <button type="button" className="button button-ghost button-small" onClick={() => changeStatus('completed')} disabled={busyId === active.id}>
              Complete
            </button>
            <button type="button" className="button button-danger button-small" onClick={() => changeStatus('cancelled')} disabled={busyId === active.id}>
              Cancel
            </button>
          </div>

          {geoState === 'denied' && (
            <p className="geo-note">
              Location is blocked. Allow location for this site so your passenger can see you coming.
            </p>
          )}
          {geoState === 'error' && (
            <p className="geo-note">We could not read your GPS. Move outside and try again.</p>
          )}
        </section>
      ) : (
        <div className="waiting-banner">
          <span className="pulse-dot" />
          You are available. New requests in your city appear here instantly.
        </div>
      )}

      <section className="queue" aria-label="Open ride requests">
        <div className="queue-head">
          <h2>Open requests <span className="count">{queue.length}</span></h2>
          <button type="button" className="button button-ghost button-small" onClick={() => void loadDashboard()}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>

        {queue.length === 0 ? (
          <p className="queue-empty">No open requests right now. Keep this page open — it updates live.</p>
        ) : (
          <div className="queue-list">
            {queue.map((ride) => (
              <article className="queue-card" key={ride.id}>
                <div className="queue-top">
                  <span className="eyebrow">{ride.pickup_city} · {formatRideTime(ride.ride_time)}</span>
                  <span className="eyebrow">#{ride.id}</span>
                </div>
                <div className="queue-route">
                  <span><MapPin size={14} aria-hidden="true" /> {ride.pickup_location}</span>
                  <span><Navigation size={14} aria-hidden="true" /> {ride.dropoff_location ?? ride.dropoff_city}</span>
                </div>
                <div className="queue-meta">
                  <span>{ride.passenger_name}</span>
                  {formatUgx(ride.fare_estimate) && <span>{formatUgx(ride.fare_estimate)}</span>}
                </div>
                <button
                  type="button"
                  className="button button-primary button-small"
                  onClick={() => acceptRide(ride)}
                  disabled={Boolean(active) || busyId === ride.id}
                >
                  {busyId === ride.id ? <><LoaderCircle className="spin" size={15} /> Accepting…</> : 'Accept ride'}
                </button>
              </article>
            ))}
          </div>
        )}
      </section>

      <footer className="tracker-safety">
        <ShieldCheck size={15} />
        <span>
          Passenger unreachable or a safety issue?{' '}
          <a href={`https://wa.me/${whatsappNumber}`} target="_blank" rel="noreferrer">Message the team</a>.
        </span>
      </footer>
    </div>
  );
}
