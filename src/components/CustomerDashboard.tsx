import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Bike,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  History,
  LifeBuoy,
  LoaderCircle,
  Lock,
  LogOut,
  MapPin,
  Navigation,
  Phone,
  Radio,
  ShieldCheck,
  Star,
  TriangleAlert,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { ApiError, api, getSession, setSession } from '../lib/api';
import { STATUS_META, formatRideTime, formatUgx, timeAgo } from '../lib/format';
import { formatPhone, isValidUgandanMobile, normalizePhone, telHref } from '../lib/phone';
import type { City, Ride, Session } from '../lib/types';
import { PearlBodaMap } from './PearlBodaMap';

interface CustomerDashboardProps {
  cities: City[];
  whatsappNumber: string;
}

export function CustomerDashboard({ cities, whatsappNumber }: CustomerDashboardProps) {
  const navigate = useNavigate();
  const [session, setSessionState] = useState<Session | null>(() => {
    const s = getSession();
    return s?.role === 'passenger' ? s : null;
  });

  const [trips, setTrips] = useState<Ride[]>([]);
  const [loadingTrips, setLoadingTrips] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Auth form
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authPhone, setAuthPhone] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
  const [authCity, setAuthCity] = useState(cities[0]?.name || 'Kampala');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // Active Ride
  const activeRide = trips.find((t) => t.status === 'pending' || t.status === 'accepted' || t.status === 'in_progress');

  // Rating Modal
  const [ratingRide, setRatingRide] = useState<Ride | null>(null);
  const [selectedRating, setSelectedRating] = useState<number>(5);
  const [ratingComment, setRatingComment] = useState<string>('');
  const [ratingSubmitting, setRatingSubmitting] = useState(false);

  const signOut = useCallback(() => {
    setSession(null);
    setSessionState(null);
    setTrips([]);
  }, []);

  const loadTrips = useCallback(async () => {
    if (!session) return;
    setLoadingTrips(true);
    try {
      const data = await api.passengerTrips();
      setTrips(data);
      setError(null);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        signOut();
      } else {
        setError('Could not load your trips. Please try again.');
      }
    } finally {
      setLoadingTrips(false);
    }
  }, [session, signOut]);

  useEffect(() => {
    if (session) {
      void loadTrips();
    }
  }, [session, loadTrips]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!isValidUgandanMobile(authPhone)) {
      setAuthError('Enter a valid Ugandan mobile number, e.g. 0772 123 456');
      return;
    }
    if (authPassword.length < 8) {
      setAuthError('Password must be at least 8 characters');
      return;
    }

    setAuthBusy(true);
    try {
      const sess = await api.login({
        phone: normalizePhone(authPhone),
        password: authPassword,
      });
      if (sess.role !== 'passenger') {
        setAuthError('This is a rider account. Please use the Rider Dashboard.');
        return;
      }
      setSession(sess);
      setSessionState(sess);
    } catch (caught) {
      setAuthError(caught instanceof ApiError ? caught.message : 'Invalid phone number or password.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!authName.trim()) {
      setAuthError('Please enter your full name');
      return;
    }
    if (!isValidUgandanMobile(authPhone)) {
      setAuthError('Enter a valid Ugandan mobile number, e.g. 0772 123 456');
      return;
    }
    if (authPassword.length < 8) {
      setAuthError('Password must be at least 8 characters');
      return;
    }

    setAuthBusy(true);
    try {
      await api.register({
        name: authName.trim(),
        phone: normalizePhone(authPhone),
        password: authPassword,
        role: 'passenger',
        city: authCity,
      });
      const sess = await api.login({
        phone: normalizePhone(authPhone),
        password: authPassword,
      });
      setSession(sess);
      setSessionState(sess);
    } catch (caught) {
      setAuthError(caught instanceof ApiError ? caught.message : 'Could not create account.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDemoLogin = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const sess = await api.login({
        phone: '+256772123456',
        password: 'password123',
      });
      setSession(sess);
      setSessionState(sess);
    } catch (caught) {
      setAuthError(caught instanceof ApiError ? caught.message : 'Demo account not initialized.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ratingRide) return;
    setRatingSubmitting(true);
    try {
      await api.rateRide(ratingRide.id, selectedRating, ratingComment.trim());
      setRatingRide(null);
      setRatingComment('');
      void loadTrips();
    } catch (caught) {
      alert(caught instanceof ApiError ? caught.message : 'Could not submit rating.');
    } finally {
      setRatingSubmitting(false);
    }
  };

  if (!session) {
    return (
      <div className="page-shell" style={{ maxWidth: '480px', margin: '0 auto', paddingTop: '6.5rem' }}>
        <header style={{ textAlign: 'center', marginBottom: '2rem' }}>
          <div className="eyebrow" style={{ justifyContent: 'center', marginBottom: '0.5rem' }}>
            <span className="pulse-dot" /> Passenger Account
          </div>
          <h1 style={{ fontSize: '2.2rem', fontWeight: 800 }}>Welcome to PearlBoda</h1>
          <p style={{ color: 'var(--muted)', marginTop: '0.5rem', fontSize: '0.9rem' }}>
            Sign in to track active rides, manage trip history, rate your riders, and view receipts.
          </p>
        </header>

        <div className="auth-card" style={{ background: '#111018', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '20px', padding: '1.8rem' }}>
          {/* Demo Account Button for instant testing */}
          <div style={{ marginBottom: '1.4rem', padding: '0.8rem', borderRadius: '12px', background: 'rgba(124,58,237,0.12)', border: '1px solid rgba(124,58,237,0.3)', textAlign: 'center' }}>
            <span style={{ fontSize: '0.72rem', color: '#c4bfda', display: 'block', marginBottom: '0.4rem' }}>
              Want to test immediately?
            </span>
            <button
              type="button"
              className="button button-ghost button-small"
              onClick={handleDemoLogin}
              disabled={authBusy}
              style={{ width: '100%', borderColor: '#a78bfa', color: '#fff', fontSize: '0.75rem' }}
            >
              Sign In as Demo Passenger (Nakato Sarah)
            </button>
          </div>

          <div className="auth-tabs" role="tablist" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.4rem', marginBottom: '1.4rem' }}>
            <button
              type="button"
              className={authMode === 'login' ? 'active' : ''}
              onClick={() => { setAuthMode('login'); setAuthError(null); }}
              style={{
                padding: '0.65rem',
                borderRadius: '10px',
                border: authMode === 'login' ? '1px solid #ec4899' : '1px solid rgba(255,255,255,0.08)',
                background: authMode === 'login' ? 'rgba(236,72,153,0.15)' : 'none',
                color: '#fff',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              className={authMode === 'register' ? 'active' : ''}
              onClick={() => { setAuthMode('register'); setAuthError(null); }}
              style={{
                padding: '0.65rem',
                borderRadius: '10px',
                border: authMode === 'register' ? '1px solid #ec4899' : '1px solid rgba(255,255,255,0.08)',
                background: authMode === 'register' ? 'rgba(236,72,153,0.15)' : 'none',
                color: '#fff',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              New Passenger
            </button>
          </div>

          <form onSubmit={authMode === 'login' ? handleLogin : handleRegister} noValidate>
            {authMode === 'register' && (
              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#d5d1df', marginBottom: '0.3rem' }}>
                  Your Full Name
                </label>
                <input
                  className="plain-input"
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  placeholder="e.g. Sarah Nakato"
                  autoComplete="name"
                />
              </div>
            )}

            <div style={{ marginBottom: '1rem' }}>
              <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#d5d1df', marginBottom: '0.3rem' }}>
                Ugandan Mobile Number
              </label>
              <input
                className="plain-input"
                value={authPhone}
                onChange={(e) => setAuthPhone(e.target.value)}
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
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="At least 8 characters"
                autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
              />
            </div>

            {authMode === 'register' && (
              <div style={{ marginBottom: '1.2rem' }}>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#d5d1df', marginBottom: '0.3rem' }}>
                  Primary City
                </label>
                <select
                  className="plain-input"
                  value={authCity}
                  onChange={(e) => setAuthCity(e.target.value)}
                >
                  {cities.map((c) => (
                    <option key={c.name} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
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
              ) : authMode === 'login' ? (
                'Sign In to PearlBoda'
              ) : (
                'Create Passenger Account'
              )}
            </button>
          </form>

          <div style={{ textAlign: 'center', marginTop: '1.4rem' }}>
            <Link to="/rider" style={{ color: '#a78bfa', fontSize: '0.78rem', textDecoration: 'underline' }}>
              Are you a boda rider? Go to Rider Dashboard →
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="section-shell" style={{ paddingTop: '5.5rem', paddingBottom: '4rem' }}>
      {/* Top Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '2rem' }}>
        <div>
          <div className="eyebrow" style={{ marginBottom: '0.3rem' }}>
            <span className="pulse-dot" /> Passenger Dashboard
          </div>
          <h1 style={{ fontSize: 'clamp(1.8rem, 4vw, 2.8rem)', fontWeight: 800, margin: 0 }}>
            Hello, {session.name}
          </h1>
          <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
            Uganda Boda Boda Network Member
          </span>
        </div>

        <div style={{ display: 'flex', gap: '0.75rem' }}>
          <Link to="/book" className="button button-primary button-small">
            <Bike size={16} /> Book a Boda
          </Link>
          <button type="button" className="button button-ghost button-small" onClick={signOut}>
            <LogOut size={15} /> Sign Out
          </button>
        </div>
      </div>

      {/* Quick Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '2.5rem' }}>
        <div style={{ background: '#111018', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '16px', padding: '1.2rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#86efac', marginBottom: '0.4rem' }}>
            <Bike size={18} />
            <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700 }}>Total Rides</span>
          </div>
          <strong style={{ fontSize: '1.8rem', color: '#fff' }}>{trips.length}</strong>
        </div>

        <div style={{ background: '#111018', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '16px', padding: '1.2rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#38bdf8', marginBottom: '0.4rem' }}>
            <ShieldCheck size={18} />
            <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700 }}>Commission Free</span>
          </div>
          <strong style={{ fontSize: '1.8rem', color: '#fff' }}>0%</strong>
          <span style={{ fontSize: '0.7rem', color: 'var(--muted)', display: 'block' }}>100% goes to your rider</span>
        </div>

        <div style={{ background: '#111018', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '16px', padding: '1.2rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#facc15', marginBottom: '0.4rem' }}>
            <MapPin size={18} />
            <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700 }}>Cities Supported</span>
          </div>
          <strong style={{ fontSize: '1.2rem', color: '#fff' }}>Kampala · Hoima · Fort Portal</strong>
        </div>
      </div>

      {/* Active Trip Banner if currently riding */}
      {activeRide && (
        <section
          style={{
            background: 'linear-gradient(135deg, rgba(124,58,237,0.18), rgba(236,72,153,0.08))',
            border: '1px solid rgba(167,139,250,0.4)',
            borderRadius: '20px',
            padding: '1.6rem',
            marginBottom: '2.5rem',
            boxShadow: '0 8px 30px rgba(124,58,237,0.2)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.8rem', marginBottom: '1.2rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <span className={`status-pill status-${activeRide.status}`}>
                {STATUS_META[activeRide.status].label}
              </span>
              <span style={{ fontSize: '0.85rem', color: '#f8f8fa', fontWeight: 700 }}>
                Ride #{activeRide.id} · {activeRide.pickup_city}
              </span>
            </div>
            <Link
              to={`/ride/${activeRide.id}`}
              className="button button-ghost button-small"
            >
              <ExternalLink size={14} /> Full Live Screen
            </Link>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.5rem', alignItems: 'center' }}>
            <div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginBottom: '1.2rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#f8f8fa', fontSize: '0.85rem' }}>
                  <MapPin size={16} style={{ color: '#34d399', flexShrink: 0 }} />
                  <span><strong>Pickup:</strong> {activeRide.pickup_location}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#f8f8fa', fontSize: '0.85rem' }}>
                  <Navigation size={16} style={{ color: '#f43f5e', flexShrink: 0 }} />
                  <span><strong>Destination:</strong> {activeRide.dropoff_location ?? activeRide.dropoff_city}</span>
                </div>
              </div>

              {activeRide.driver_name ? (
                <div style={{ background: 'rgba(0,0,0,0.25)', padding: '1rem', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.06)', marginBottom: '1rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem' }}>
                    <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: '#7c3aed', color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 800 }}>
                      {activeRide.driver_name.slice(0, 1)}
                    </div>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: '0.95rem' }}>{activeRide.driver_name}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>Assigned Boda Boda Rider</div>
                    </div>
                  </div>

                  {activeRide.driver_phone && (
                    <div style={{ display: 'flex', gap: '0.6rem', marginTop: '0.8rem' }}>
                      <a href={telHref(activeRide.driver_phone)} className="button button-primary button-small" style={{ flex: 1 }}>
                        <Phone size={14} /> Call {formatPhone(activeRide.driver_phone)}
                      </a>
                      <a
                        href={`https://wa.me/${activeRide.driver_phone.replace(/\D/g, '')}`}
                        target="_blank"
                        rel="noreferrer"
                        className="button button-ghost button-small"
                      >
                        WhatsApp
                      </a>
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ padding: '0.8rem', borderRadius: '12px', background: 'rgba(255,255,255,0.03)', color: 'var(--muted)', fontSize: '0.8rem', marginBottom: '1rem' }}>
                  Request dispatched to nearby riders in {activeRide.pickup_city}. Waiting for rider to accept...
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', color: '#c4bfda' }}>
                <span>Fare: <strong style={{ color: '#86efac' }}>{formatUgx(activeRide.fare_estimate) ?? 'Agreed with rider'}</strong></span>
                <span>Distance: <strong>{activeRide.distance_km ?? 3.5} km</strong></span>
              </div>
            </div>

            {/* Mini Map */}
            <div style={{ height: '220px', borderRadius: '14px', overflow: 'hidden' }}>
              <PearlBodaMap
                city={activeRide.pickup_city}
                cities={cities}
                pickup={
                  activeRide.pickup_lat != null && activeRide.pickup_lng != null
                    ? { lat: activeRide.pickup_lat, lng: activeRide.pickup_lng }
                    : null
                }
                destination={
                  activeRide.dropoff_lat != null && activeRide.dropoff_lng != null
                    ? { lat: activeRide.dropoff_lat, lng: activeRide.dropoff_lng }
                    : null
                }
                activeDriverLocation={activeRide.last_location}
                height="220px"
                interactive={false}
              />
            </div>
          </div>
        </section>
      )}

      {/* Trip History Section */}
      <section style={{ background: '#111018', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '20px', padding: '1.8rem', marginBottom: '2.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.2rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <History size={20} style={{ color: '#ec4899' }} />
            <h2 style={{ fontSize: '1.3rem', fontWeight: 800, margin: 0 }}>Trip History & Receipts</h2>
          </div>
          <button type="button" className="button button-ghost button-small" onClick={() => void loadTrips()}>
            Refresh
          </button>
        </div>

        {loadingTrips ? (
          <div style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--muted)' }}>
            <LoaderCircle size={24} className="spin" style={{ margin: '0 auto 0.6rem' }} />
            <p>Loading your past rides...</p>
          </div>
        ) : trips.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--muted)' }}>
            <Bike size={36} style={{ color: '#7c3aed', margin: '0 auto 0.8rem', opacity: 0.6 }} />
            <p style={{ fontSize: '0.95rem', fontWeight: 600, color: '#f8f8fa' }}>No rides yet</p>
            <p style={{ fontSize: '0.8rem' }}>When you book a ride in Kampala, Hoima, or Fort Portal, it will appear here.</p>
            <Link to="/book" className="button button-primary button-small" style={{ marginTop: '1rem' }}>
              Book Your First Boda
            </Link>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
            {trips.map((ride) => (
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
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.4rem' }}>
                    <span className={`status-pill status-${ride.status}`} style={{ fontSize: '10px', padding: '2px 7px' }}>
                      {STATUS_META[ride.status].label}
                    </span>
                    <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                      {ride.pickup_city} · {new Date(ride.created_at).toLocaleDateString('en-UG', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>

                  <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#f8f8fa', marginBottom: '0.2rem' }}>
                    {ride.pickup_location} → {ride.dropoff_location ?? ride.dropoff_city}
                  </div>

                  <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>
                    Rider: <strong>{ride.driver_name || 'Unassigned'}</strong>
                    {ride.rating && (
                      <span style={{ marginLeft: '0.8rem', color: '#facc15' }}>
                        {'★'.repeat(ride.rating)} Rated
                      </span>
                    )}
                  </div>
                </div>

                <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.4rem' }}>
                  <span style={{ fontSize: '1.05rem', fontWeight: 800, color: '#86efac' }}>
                    {formatUgx(ride.fare_estimate) ?? 'Direct fare'}
                  </span>

                  {ride.status === 'completed' && !ride.rating && (
                    <button
                      type="button"
                      className="button button-ghost button-small"
                      onClick={() => {
                        setRatingRide(ride);
                        setSelectedRating(5);
                        setRatingComment('');
                      }}
                      style={{ borderColor: '#facc15', color: '#facc15', fontSize: '0.72rem', padding: '2px 8px', minHeight: '30px' }}
                    >
                      <Star size={13} fill="#facc15" /> Rate Rider
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Safety & Support Area */}
      <section style={{ background: '#111018', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '20px', padding: '1.8rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '1rem' }}>
          <LifeBuoy size={20} style={{ color: '#22d3ee' }} />
          <h2 style={{ fontSize: '1.3rem', fontWeight: 800, margin: 0 }}>Uganda Boda Safety & Support</h2>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
          <div style={{ padding: '1rem', borderRadius: '12px', background: 'rgba(255,255,255,0.03)' }}>
            <strong style={{ display: 'block', color: '#f8f8fa', marginBottom: '0.3rem' }}>Emergency Hotline</strong>
            <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--muted)' }}>
              Police & Ambulance toll-free in Uganda: <a href="tel:999" style={{ color: '#f43f5e', fontWeight: 700 }}>999</a> or <a href="tel:112" style={{ color: '#f43f5e', fontWeight: 700 }}>112</a>.
            </p>
          </div>

          <div style={{ padding: '1rem', borderRadius: '12px', background: 'rgba(255,255,255,0.03)' }}>
            <strong style={{ display: 'block', color: '#f8f8fa', marginBottom: '0.3rem' }}>Stage Dispute or Lost Item</strong>
            <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--muted)' }}>
              WhatsApp the PearlBoda dispatch support team at{' '}
              <a href={`https://wa.me/${whatsappNumber}`} target="_blank" rel="noreferrer" style={{ color: '#22d3ee', textDecoration: 'underline' }}>
                +{whatsappNumber}
              </a>.
            </p>
          </div>
        </div>
      </section>

      {/* Rate Rider Modal */}
      {ratingRide && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.75)',
            backdropFilter: 'blur(8px)',
            zIndex: 100,
            display: 'grid',
            placeItems: 'center',
            padding: '1rem',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '440px',
              background: '#161524',
              border: '1px solid rgba(255,255,255,0.15)',
              borderRadius: '20px',
              padding: '1.8rem',
              boxShadow: '0 20px 50px rgba(0,0,0,0.8)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800, margin: 0 }}>Rate your rider</h3>
              <button
                type="button"
                onClick={() => setRatingRide(null)}
                style={{ background: 'none', border: 0, color: 'var(--muted)', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ fontSize: '0.85rem', color: 'var(--muted)', marginBottom: '1.2rem' }}>
              How was your trip with <strong>{ratingRide.driver_name || 'your rider'}</strong> in {ratingRide.pickup_city}?
            </p>

            {/* Stars Selector */}
            <div style={{ display: 'flex', justifyContent: 'center', gap: '0.6rem', marginBottom: '1.4rem' }}>
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setSelectedRating(star)}
                  style={{
                    background: 'none',
                    border: 0,
                    cursor: 'pointer',
                    color: star <= selectedRating ? '#facc15' : 'rgba(255,255,255,0.2)',
                    transition: 'transform 0.15s',
                    padding: '4px',
                  }}
                >
                  <Star size={32} fill={star <= selectedRating ? '#facc15' : 'none'} />
                </button>
              ))}
            </div>

            <form onSubmit={handleRateSubmit}>
              <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#d5d1df', marginBottom: '0.4rem' }}>
                Comment / Feedback (Optional)
              </label>
              <textarea
                value={ratingComment}
                onChange={(e) => setRatingComment(e.target.value)}
                placeholder="e.g. Very fast, polite, helmet provided, beat the traffic jam"
                rows={3}
                style={{
                  width: '100%',
                  padding: '0.8rem',
                  borderRadius: '12px',
                  background: 'rgba(0,0,0,0.25)',
                  border: '1px solid rgba(255,255,255,0.1)',
                  color: '#fff',
                  fontSize: '0.85rem',
                  marginBottom: '1.2rem',
                  outline: 0,
                  resize: 'none',
                }}
              />

              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button
                  type="button"
                  className="button button-ghost"
                  onClick={() => setRatingRide(null)}
                  style={{ flex: 1 }}
                >
                  Skip
                </button>
                <button
                  type="submit"
                  className="button button-primary"
                  disabled={ratingSubmitting}
                  style={{ flex: 2 }}
                >
                  {ratingSubmitting ? <LoaderCircle size={16} className="spin" /> : 'Submit Rating'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
