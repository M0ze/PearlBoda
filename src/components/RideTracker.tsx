import { useEffect, useRef, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  CircleCheck,
  Clock3,
  Copy,
  ExternalLink,
  LoaderCircle,
  MapPin,
  Navigation,
  Phone,
  Radio,
  Share2,
  ShieldCheck,
  Star,
  TriangleAlert,
} from 'lucide-react';
import { useRideTracking } from '../hooks/useRideTracking';
import { api } from '../lib/api';
import { STATUS_META, formatRideTime, formatUgx, mapHref, rideShareUrl, timeAgo } from '../lib/format';
import { formatPhone, telHref } from '../lib/phone';
import type { City, RideStatus } from '../lib/types';
import { PearlBodaMap } from './PearlBodaMap';

interface RideTrackerProps {
  token?: string;
  whatsappNumber: string;
  cities?: City[];
  onBookAnother?: () => void;
}

const STEP_ORDER: RideStatus[] = ['pending', 'accepted', 'in_progress', 'completed'];

const STEP_LABELS: Record<string, string> = {
  pending: 'Request sent',
  accepted: 'Rider assigned',
  in_progress: 'On the way',
  completed: 'Arrived',
};

export function RideTracker({
  token: propToken,
  whatsappNumber,
  cities = [],
  onBookAnother,
}: RideTrackerProps) {
  const params = useParams<{ token?: string }>();
  const activeToken = propToken || params.token || '';

  const { ride, loading, error, connected, cancel } = useRideTracking(activeToken);
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  // Post-trip rating
  const [rating, setRating] = useState<number>(5);
  const [comment, setComment] = useState<string>('');
  const [rated, setRated] = useState(false);
  const [ratingSubmitting, setRatingSubmitting] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  const arrivedRef = useRef(false);
  useEffect(() => {
    if (!ride?.arrived || arrivedRef.current) return;
    arrivedRef.current = true;
    // The passenger may be indoors or looking away; buzz and say so in the tab.
    navigator.vibrate?.([180, 80, 180]);
  }, [ride?.arrived]);

  useEffect(() => {
    if (ride) {
      document.title = ride.arrived && ride.status === 'accepted'
        ? 'Your rider is here · PearlBoda'
        : `Ride #${ride.id} · PearlBoda`;
    }
    return () => {
      document.title = 'PearlBoda — Move different';
    };
  }, [ride]);

  const share = async () => {
    const url = rideShareUrl(activeToken);
    if (navigator.share) {
      try {
        await navigator.share({ title: 'PearlBoda ride', text: 'Follow my PearlBoda ride', url });
        return;
      } catch {
        /* dismissed */
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt('Copy this tracking link', url);
    }
  };

  const shareExactSpot = () => {
    if (!ride) return;
    const pinLink = ride.pickup_lat != null && ride.pickup_lng != null
      ? ` Pin: https://www.google.com/maps/search/?api=1&query=${ride.pickup_lat},${ride.pickup_lng}`
      : '';
    const note = ride.pickup_notes ? ` (${ride.pickup_notes})` : '';
    const text = `I am at ${ride.pickup_location}${note}.${pinLink}`;
    const phone = (ride.driver_phone ?? '').replace(/\D/g, '');
    window.open(
      phone ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`,
      '_blank',
      'noopener,noreferrer',
    );
  };

  const handleCancel = async () => {
    setCancelling(true);
    await cancel();
    setCancelling(false);
    setConfirmCancel(false);
  };

  const handleRateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ride) return;
    setRatingSubmitting(true);
    try {
      await api.rateRide(ride.id, rating, comment.trim(), activeToken);
      setRated(true);
    } catch {
      alert('Could not submit rating. Please try again.');
    } finally {
      setRatingSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="page-shell tracker" style={{ paddingTop: '6.5rem' }}>
        <Link to="/" className="back-link"><ArrowLeft size={16} /> Home</Link>
        <div className="tracker-card tracker-loading" aria-live="polite">
          <LoaderCircle className="spin" size={26} />
          <p>Connecting to Uganda dispatch and loading ride...</p>
        </div>
      </div>
    );
  }

  if (error || !ride) {
    return (
      <div className="page-shell tracker" style={{ paddingTop: '6.5rem' }}>
        <Link to="/" className="back-link"><ArrowLeft size={16} /> Home</Link>
        <div className="tracker-card">
          <h1 className="tracker-title">Ride not available</h1>
          <p className="tracker-blurb">{error ?? 'This ride could not be loaded.'}</p>
          <Link to="/book" className="button button-primary">
            Book a new ride
          </Link>
        </div>
      </div>
    );
  }

  const meta = STATUS_META[ride.status];
  const active = ride.status === 'pending' || ride.status === 'accepted' || ride.status === 'in_progress';
  const stepIndex = STEP_ORDER.indexOf(ride.status);
  const riderPhone = ride.driver_phone ?? null;
  const cost = formatUgx(ride.fare_estimate);
  const locationAge = ride.last_location?.updatedAt ?? null;

  return (
    <div className="page-shell tracker" style={{ paddingTop: '6.5rem' }}>
      <Link to="/" className="back-link"><ArrowLeft size={16} /> Home</Link>

      <header className="tracker-head">
        <div>
          <span className="eyebrow">Ride #{ride.id} · {ride.pickup_city}</span>
          <h1 className="tracker-title">{meta.label}</h1>
          <p className="tracker-blurb">{meta.blurb}</p>
        </div>
        <span className="live-pill" title={connected ? 'Live updates connected' : 'Reconnecting'}>
          <Radio size={13} /> {connected ? 'Live' : 'Reconnecting'}
        </span>
      </header>

      {/* Interactive Map of the Live Ride */}
      <div style={{ marginBottom: '1.5rem', borderRadius: '18px', overflow: 'hidden', border: '1px solid rgba(255,255,255,0.08)' }}>
        <PearlBodaMap
          city={ride.pickup_city}
          cities={cities}
          pickup={
            ride.pickup_lat != null && ride.pickup_lng != null
              ? { lat: ride.pickup_lat, lng: ride.pickup_lng, label: ride.pickup_location }
              : null
          }
          destination={
            ride.dropoff_lat != null && ride.dropoff_lng != null
              ? { lat: ride.dropoff_lat, lng: ride.dropoff_lng, label: ride.dropoff_location ?? '' }
              : null
          }
          activeDriverLocation={ride.last_location}
          height="280px"
          interactive={false}
        />
      </div>

      {/* The moment that matters: rider and passenger proving they found each other */}
      {ride.status === 'accepted' && (
        <section className={`handshake-card ${ride.arrived ? 'is-arrived' : ''}`} aria-live="polite">
          <div className="handshake-head">
            <span className="eyebrow">{ride.arrived ? 'Your rider is at the pickup' : 'Meeting PIN'}</span>
            <span className={`badge ${ride.arrived ? 'badge-ok' : 'badge-warn'}`}>
              {ride.arrived ? <><CircleCheck size={13} /> Here now</> : 'Read this to your rider'}
            </span>
          </div>
          <div
            className="pin-display"
            aria-label={`Pickup PIN ${String(ride.pin_code ?? '').split('').join(' ')}`}
          >
            {String(ride.pin_code ?? '').split('').map((digit, index) => (
              <span key={index}>{digit}</span>
            ))}
          </div>
          <p className="handshake-copy">
            {ride.arrived
              ? 'Your rider is waiting. Read them this PIN so they can start the trip.'
              : 'When your rider reaches you, read them this 4-digit PIN. It proves you are the right passenger before the trip starts.'}
          </p>
          <div className="handshake-actions">
            {riderPhone && (
              <a className="button button-primary button-small" href={telHref(riderPhone)}>
                <Phone size={14} /> Call rider
              </a>
            )}
            <button type="button" className="button button-ghost button-small" onClick={shareExactSpot}>
              <MapPin size={14} /> Send my exact spot
            </button>
          </div>
        </section>
      )}

      {active && (ride.pickup_distance_km != null || ride.dropoff_distance_km != null) && (
        <div className={`eta-strip ${ride.last_location?.stale ? 'is-stale' : ''}`} aria-live="polite">
          <strong>
            {ride.status === 'accepted'
              ? (ride.pickup_eta_minutes != null ? `~${ride.pickup_eta_minutes} min` : 'On the way')
              : (ride.dropoff_eta_minutes != null ? `~${ride.dropoff_eta_minutes} min` : 'On the way')}
          </strong>
          <span>
            {ride.status === 'accepted'
              ? `Your rider is ${ride.pickup_distance_km} km from ${ride.pickup_location}`
              : `Destination ${ride.dropoff_distance_km} km away`}
          </span>
          <span className="eta-live">
            {ride.last_location?.stale
              ? `Last seen ${timeAgo(ride.last_location.updatedAt, now)}`
              : ride.last_location?.accuracy
                ? `Live · ±${ride.last_location.accuracy} m`
                : 'Live'}
          </span>
        </div>
      )}

      {ride.arrived && ride.status === 'accepted' && (
        <div className="arrived-banner" role="status">
          <span className="pulse-dot" />
          <span>
            Your rider is at <strong>{ride.pickup_location}</strong>. Come out or call them.
          </span>
        </div>
      )}

      <ol className="ride-steps" aria-label="Ride progress">
        {STEP_ORDER.map((step, index) => {
          const done = stepIndex >= index || ride.status === 'completed';
          const current = stepIndex === index && active;
          return (
            <li
              key={step}
              className={`ride-step ${done ? 'done' : ''} ${current ? 'current' : ''}`}
              aria-current={current ? 'step' : undefined}
            >
              <span className="ride-step-dot">{done ? <CircleCheck size={14} /> : index + 1}</span>
              <span>{STEP_LABELS[step]}</span>
            </li>
          );
        })}
      </ol>

      {ride.status === 'cancelled' && (
        <div className="tracker-card notice">
          <TriangleAlert size={18} />
          <p>This ride was cancelled{ride.cancelled_by ? ` by the ${ride.cancelled_by}` : ''}. No charge was made.</p>
        </div>
      )}

      {ride.driver_name && (
        <section className="tracker-card rider-panel" aria-label="Your rider">
          <div className="rider-avatar" aria-hidden="true">{ride.driver_name.slice(0, 1).toUpperCase()}</div>
          <div className="rider-panel-body">
            <span className="eyebrow">Assigned Boda Rider</span>
            <strong>{ride.driver_name}</strong>
            {riderPhone && <span className="muted">{formatPhone(riderPhone)}</span>}
          </div>
          {riderPhone && (
            <div className="rider-panel-actions">
              <a className="button button-primary button-small" href={telHref(riderPhone)}>
                <Phone size={15} /> Call
              </a>
              <a
                className="button button-ghost button-small"
                href={`https://wa.me/${riderPhone.replace(/\D/g, '')}`}
                target="_blank"
                rel="noreferrer"
              >
                WhatsApp
              </a>
            </div>
          )}
        </section>
      )}

      {active && (
        <section className="tracker-card location-panel" aria-live="polite">
          <div>
            <span className="eyebrow">Rider live position</span>
            {ride.last_location ? (
              <>
                <strong>{timeAgo(locationAge, now)}</strong>
                <span className="muted">
                  {ride.last_location.stale
                    ? 'Signal lost — call your rider to confirm where they are.'
                    : `Live while the trip is active${ride.last_location.accuracy ? ` · accurate to ±${ride.last_location.accuracy} m` : ''}.`}
                </span>
              </>
            ) : (
              <p className="muted">
                {ride.status === 'pending'
                  ? 'Waiting for a nearby rider to accept...'
                  : 'Rider is on the way to your pickup stage.'}
              </p>
            )}
          </div>
          {ride.last_location && (
            <a
              className="button button-ghost button-small"
              href={mapHref(ride.last_location.lat, ride.last_location.lng)}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink size={15} /> External Map
            </a>
          )}
        </section>
      )}

      <section className="tracker-card details-panel" aria-label="Trip details">
        <div className="detail-row">
          <MapPin size={17} aria-hidden="true" />
          <div><span className="eyebrow">Pickup</span><strong>{ride.pickup_location}</strong></div>
        </div>
        <div className="detail-row">
          <Navigation size={17} aria-hidden="true" />
          <div><span className="eyebrow">Destination</span><strong>{ride.dropoff_location ?? ride.dropoff_city}</strong></div>
        </div>
        <div className="detail-row">
          <Clock3 size={17} aria-hidden="true" />
          <div><span className="eyebrow">Requested</span><strong>{formatRideTime(ride.ride_time)}</strong></div>
        </div>
        <div className="detail-row">
          <ShieldCheck size={17} aria-hidden="true" />
          <div>
            <span className="eyebrow">Agreed Fare</span>
            <strong style={{ color: '#86efac' }}>{cost ?? 'Direct to rider — 0% commission'}</strong>
          </div>
        </div>
      </section>

      {active && (
        <div className="tracker-actions">
          <button type="button" className="button button-ghost" onClick={share}>
            {copied ? <Copy size={16} /> : <Share2 size={16} />}
            {copied ? 'Link copied' : 'Share trip'}
          </button>
          {!confirmCancel ? (
            <button type="button" className="button button-danger" onClick={() => setConfirmCancel(true)}>
              Cancel request
            </button>
          ) : (
            <div className="confirm-inline">
              <span>Cancel this ride?</span>
              <button type="button" className="button button-danger button-small" onClick={handleCancel} disabled={cancelling}>
                {cancelling ? 'Cancelling…' : 'Yes, cancel'}
              </button>
              <button type="button" className="button button-ghost button-small" onClick={() => setConfirmCancel(false)}>
                Keep ride
              </button>
            </div>
          )}
        </div>
      )}

      {/* Completed State + Rating */}
      {ride.status === 'completed' && (
        <section className="tracker-card done-panel" style={{ display: 'block' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem', marginBottom: '1rem' }}>
            <CircleCheck size={28} style={{ color: '#86efac', flexShrink: 0 }} />
            <div>
              <strong style={{ fontSize: '1.2rem', display: 'block' }}>Trip complete!</strong>
              <p className="muted" style={{ margin: 0 }}>
                {ride.driver_name ? `Pay ${ride.driver_name} directly.` : 'Pay your rider directly in cash or Mobile Money.'}
              </p>
            </div>
          </div>

          {!rated && !ride.rating ? (
            <form onSubmit={handleRateSubmit} style={{ marginTop: '1.2rem', padding: '1rem', borderRadius: '14px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 700, display: 'block', marginBottom: '0.6rem' }}>
                How was your rider {ride.driver_name ? `(${ride.driver_name})` : ''}?
              </span>
              <div style={{ display: 'flex', gap: '6px', marginBottom: '0.8rem' }}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    style={{ background: 'none', border: 0, cursor: 'pointer', color: star <= rating ? '#facc15' : 'rgba(255,255,255,0.2)' }}
                  >
                    <Star size={24} fill={star <= rating ? '#facc15' : 'none'} />
                  </button>
                ))}
              </div>

              <input
                className="plain-input"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Leave feedback (e.g. Smooth ride, helmet provided)"
                style={{ height: '40px', marginBottom: '0.8rem' }}
              />

              <button type="submit" className="button button-primary button-small" disabled={ratingSubmitting}>
                {ratingSubmitting ? 'Submitting…' : 'Submit Rating'}
              </button>
            </form>
          ) : (
            <div style={{ color: '#86efac', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '6px', marginTop: '0.8rem' }}>
              <CircleCheck size={16} /> Thank you for rating your ride!
            </div>
          )}

          <div style={{ marginTop: '1.2rem' }}>
            <Link to="/book" className="button button-primary button-small">
              Book another ride
            </Link>
          </div>
        </section>
      )}

      <footer className="tracker-safety">
        <ShieldCheck size={15} />
        <span>
          Emergency: <a href="tel:999">call 999</a>. Support:{' '}
          <a href={`https://wa.me/${whatsappNumber}`} target="_blank" rel="noreferrer">WhatsApp dispatch</a>.
        </span>
      </footer>
    </div>
  );
}
