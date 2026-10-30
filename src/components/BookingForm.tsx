import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, LoaderCircle, MapPin, Navigation, ShieldCheck, TriangleAlert } from 'lucide-react';
import { ApiError, api } from '../lib/api';
import { isValidUgandanMobile, normalizePhone } from '../lib/phone';
import type { City, CreatedRide } from '../lib/types';

interface BookingFormProps {
  cities: City[];
  city: string;
  onCityChange: (city: string) => void;
  onCreated: (created: CreatedRide) => void;
  whatsappNumber: string;
}

interface FieldErrors {
  name?: string;
  phone?: string;
  pickup?: string;
  destination?: string;
}

function readDraft(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function saveDraft(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

export function BookingForm({ cities, city, onCityChange, onCreated, whatsappNumber }: BookingFormProps) {
  const [name, setName] = useState(() => readDraft('pearlboda.name'));
  const [phone, setPhone] = useState(() => readDraft('pearlboda.phone'));
  const [pickup, setPickup] = useState('');
  const [destination, setDestination] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const validate = (): FieldErrors => {
    const next: FieldErrors = {};
    if (name.trim().length < 2) next.name = 'Tell your rider who to look for';
    if (!isValidUgandanMobile(phone)) next.phone = 'Use a Ugandan mobile number, e.g. 0772 123 456';
    if (pickup.trim().length < 3) next.pickup = 'Add a landmark your rider can find';
    if (destination.trim().length < 3) next.destination = 'Where are you going?';
    return next;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const problems = validate();
    setFieldErrors(problems);
    setError(null);
    if (Object.keys(problems).length > 0) return;

    setSubmitting(true);
    try {
      const created = await api.createRide({
        passenger_name: name.trim(),
        phone: normalizePhone(phone),
        pickup_city: city,
        pickup_location: pickup.trim(),
        dropoff_location: destination.trim(),
        dropoff_city: city,
        ride_time: new Date().toISOString(),
      });
      saveDraft('pearlboda.name', name.trim());
      saveDraft('pearlboda.phone', phone);
      onCreated(created);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not send your request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="booking-card" onSubmit={handleSubmit} noValidate>
      <div className="form-top">
        <span>Book a ride</span>
        <span className="secure"><ShieldCheck size={14} /> 0% commission</span>
      </div>

      <fieldset className="field-group">
        <legend>Your city</legend>
        <div className="city-options">
          {cities.map((item) => (
            <button
              type="button"
              key={item.name}
              aria-pressed={city === item.name}
              className={city === item.name ? 'selected' : ''}
              onClick={() => onCityChange(item.name)}
            >
              {item.name}
            </button>
          ))}
        </div>
      </fieldset>

      <label className="field" htmlFor="pickup">
        Pickup point or landmark
        <span className="input-wrap">
          <MapPin size={18} aria-hidden="true" />
          <input
            id="pickup"
            value={pickup}
            onChange={(event) => setPickup(event.target.value)}
            placeholder="e.g. Shell Kabalagala stage"
            autoComplete="off"
            aria-invalid={Boolean(fieldErrors.pickup)}
            aria-describedby={fieldErrors.pickup ? 'pickup-error' : undefined}
          />
        </span>
        {fieldErrors.pickup && <span className="field-error" id="pickup-error">{fieldErrors.pickup}</span>}
      </label>

      <label className="field" htmlFor="destination">
        Where are you going?
        <span className="input-wrap">
          <Navigation size={18} aria-hidden="true" />
          <input
            id="destination"
            value={destination}
            onChange={(event) => setDestination(event.target.value)}
            placeholder="e.g. Acacia Mall, Kololo"
            autoComplete="off"
            aria-invalid={Boolean(fieldErrors.destination)}
            aria-describedby={fieldErrors.destination ? 'destination-error' : undefined}
          />
        </span>
        {fieldErrors.destination && <span className="field-error" id="destination-error">{fieldErrors.destination}</span>}
      </label>

      <div className="form-grid">
        <label className="field" htmlFor="passenger-name">
          Your name
          <input
            id="passenger-name"
            className="plain-input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Nakato Sarah"
            autoComplete="name"
            aria-invalid={Boolean(fieldErrors.name)}
            aria-describedby={fieldErrors.name ? 'name-error' : undefined}
          />
          {fieldErrors.name && <span className="field-error" id="name-error">{fieldErrors.name}</span>}
        </label>

        <label className="field" htmlFor="passenger-phone">
          Phone number
          <input
            id="passenger-phone"
            className="plain-input"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="0772 123 456"
            inputMode="tel"
            autoComplete="tel"
            aria-invalid={Boolean(fieldErrors.phone)}
            aria-describedby={fieldErrors.phone ? 'phone-error' : 'phone-hint'}
          />
          {fieldErrors.phone
            ? <span className="field-error" id="phone-error">{fieldErrors.phone}</span>
            : <span className="field-hint" id="phone-hint">Your rider calls this number.</span>}
        </label>
      </div>

      {error && (
        <div className="form-error" role="alert">
          <TriangleAlert size={16} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '0.8rem' }}>
        <Link to="/book" style={{ fontSize: '0.72rem', color: '#22d3ee', textDecoration: 'underline' }}>
          Want interactive map & nearby bodas? Open Rider Finder →
        </Link>
      </div>

      <button className="button button-primary button-full" type="submit" disabled={submitting}>
        {submitting ? <><LoaderCircle className="spin" size={18} /> Sending request…</> : <>Find my rider <ArrowRight size={18} /></>}
      </button>

      <p className="form-note">
        You pay your rider directly. PearlBoda takes no commission.
      </p>
      <p className="form-fallback">
        Prefer WhatsApp?{' '}
        <a href={`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(`Hi PearlBoda, I need a ride in ${city} from ${pickup || 'my pickup point'} to ${destination || 'my destination'}.`)}`} target="_blank" rel="noreferrer">
          Message the team
        </a>
      </p>
    </form>
  );
}
