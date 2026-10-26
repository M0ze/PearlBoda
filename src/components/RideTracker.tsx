import { useEffect, useState } from 'react';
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
  TriangleAlert,
} from 'lucide-react';
import { useRideTracking } from '../hooks/useRideTracking';
import { STATUS_META, formatRideTime, formatUgx, mapHref, rideShareUrl, timeAgo } from '../lib/format';
import { formatPhone, telHref } from '../lib/phone';
import type { RideStatus } from '../lib/types';

interface RideTrackerProps {
  token: string;
  whatsappNumber: string;
  onBookAnother: () => void;
}

const STEP_ORDER: RideStatus[] = ['pending', 'accepted', 'in_progress', 'completed'];

const STEP_LABELS: Record<string, string> = {
  pending: 'Request sent',
  accepted: 'Rider assigned',
  in_progress: 'On the way',
  completed: 'Arrived',
};

export function RideTracker({ token, whatsappNumber, onBookAnother }: RideTrackerProps) {
  const { ride, loading, error, connected, cancel } = useRideTracking(token);
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (ride) document.title = `Ride #${ride.id} · PearlBoda`;
    return () => {
      document.title = 'PearlBoda — Move different';
    };
  }, [ride]);

  const share = async () => {
    const url = rideShareUrl(token);
    if (navigator.share) {
      try {
        await navigator.share({ title: 'PearlBoda ride', text: 'Follow my PearlBoda ride', url });
        return;
      } catch {
        /* user dismissed the share sheet */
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

  const handleCancel = async () => {
    setCancelling(true);
    await cancel();
    setCancelling(false);
    setConfirmCancel(false);
  };

  if (loading) {
    return (
      <div className="page-shell tracker">
        <a href="#/" className="back-link"><ArrowLeft size={16} /> Home</a>
        <div className="tracker-card tracker-loading" aria-live="polite">
          <LoaderCircle className="spin" size={26} />
          <p>Loading your ride…</p>
        </div>
      </div>
    );
  }

  if (error || !ride) {
    return (
      <div className="page-shell tracker">
        <a href="#/" className="back-link"><ArrowLeft size={16} /> Home</a>
        <div className="tracker-card">
          <h1 className="tracker-title">Ride not available</h1>
          <p className="tracker-blurb">{error ?? 'This ride could not be loaded.'}</p>
          <button type="button" className="button button-primary" onClick={onBookAnother}>
            Book a new ride
          </button>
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
    <div className="page-shell tracker">
      <a href="#/" className="back-link"><ArrowLeft size={16} /> Home</a>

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
            <span className="eyebrow">Your rider</span>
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
            <span className="eyebrow">Rider location</span>
            {ride.last_location ? (
              <>
                <strong>{timeAgo(locationAge, now)}</strong>
                <span className="muted">Shared only while this ride is active.</span>
              </>
            ) : (
              <p className="muted">
                {ride.status === 'pending'
                  ? 'Waiting for a rider to accept.'
                  : 'Your rider has not shared a location yet.'}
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
              <ExternalLink size={15} /> Open map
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
          <div><span className="eyebrow">Requested for</span><strong>{formatRideTime(ride.ride_time)}</strong></div>
        </div>
        <div className="detail-row">
          <ShieldCheck size={17} aria-hidden="true" />
          <div>
            <span className="eyebrow">Fare</span>
            <strong>{cost ?? 'Agree with your rider — paid directly, no commission'}</strong>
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

      {ride.status === 'completed' && (
        <section className="tracker-card done-panel">
          <CircleCheck size={26} />
          <div>
            <strong>Trip complete</strong>
            <p className="muted">
              {ride.driver_name ? `Pay ${ride.driver_name} directly.` : 'Pay your rider directly.'} PearlBoda took nothing from this fare.
            </p>
          </div>
          <button type="button" className="button button-primary button-small" onClick={onBookAnother}>
            Book another
          </button>
        </section>
      )}

      <footer className="tracker-safety">
        <ShieldCheck size={15} />
        <span>
          Emergency: <a href="tel:999">call 999</a>. Support:{' '}
          <a href={`https://wa.me/${whatsappNumber}`} target="_blank" rel="noreferrer">WhatsApp the team</a>.
        </span>
      </footer>
    </div>
  );
}
