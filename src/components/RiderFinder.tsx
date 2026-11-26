import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Bike,
  CheckCircle2,
  ChevronRight,
  Clock,
  Compass,
  DollarSign,
  Info,
  LoaderCircle,
  LocateFixed,
  MapPin,
  Navigation,
  Search,
  ShieldCheck,
  Star,
  TriangleAlert,
  User,
} from 'lucide-react';
import { ApiError, api, getSession } from '../lib/api';
import { formatUgx } from '../lib/format';
import { isValidUgandanMobile, normalizePhone } from '../lib/phone';
import type { City, CreatedRide, Landmark, NearbyRider, RoadRoute } from '../lib/types';
import { PearlBodaMap, type LocationPoint } from './PearlBodaMap';

function pointDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

interface RiderFinderProps {
  cities: City[];
  currentCity: string;
  onCityChange: (cityName: string) => void;
  whatsappNumber: string;
}

export function RiderFinder({ cities, currentCity, onCityChange, whatsappNumber }: RiderFinderProps) {
  const navigate = useNavigate();
  const session = getSession();

  // Locations
  const [pickup, setPickup] = useState<LocationPoint | null>(null);
  const [destination, setDestination] = useState<LocationPoint | null>(null);
  const [pickupText, setPickupText] = useState('');
  const [destText, setDestText] = useState('');
  const [pickupNotes, setPickupNotes] = useState('');
  const [geoAccuracy, setGeoAccuracy] = useState<number | null>(null);

  // User contact
  const [name, setName] = useState(session?.name || localStorage.getItem('pearlboda.name') || '');
  const [phone, setPhone] = useState(localStorage.getItem('pearlboda.phone') || '');

  // Landmarks & Autocomplete
  const [landmarks, setLandmarks] = useState<Landmark[]>([]);
  const [activeSearchField, setActiveSearchField] = useState<'pickup' | 'dest' | null>(null);

  // Map selection mode
  const [selectionMode, setSelectionMode] = useState<'pickup' | 'destination' | null>(null);

  // Nearby Riders
  const [nearbyRiders, setNearbyRiders] = useState<NearbyRider[]>([]);
  const [onlineCount, setOnlineCount] = useState(0);
  const [loadingRiders, setLoadingRiders] = useState(false);
  const [selectedRiderId, setSelectedRiderId] = useState<number | null>(null);

  // Route & Fare
  const [distanceKm, setDistanceKm] = useState<number>(3.5);
  const [etaMinutes, setEtaMinutes] = useState<number>(12);
  const [fareEstimate, setFareEstimate] = useState<number>(5500);
  const [roadRoute, setRoadRoute] = useState<RoadRoute | null>(null);

  // Booking status
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Fetch Landmarks for current city
  useEffect(() => {
    api.landmarks(currentCity)
      .then((data) => {
        setLandmarks(data);
        // Default pickup to first landmark if unset
        if (!pickup && data.length > 0) {
          const first = data[0];
          setPickup({ lat: first.lat, lng: first.lng, label: first.name });
          setPickupText(first.name);
        }
        if (!destination && data.length > 1) {
          const second = data[1];
          setDestination({ lat: second.lat, lng: second.lng, label: second.name });
          setDestText(second.name);
        }
      })
      .catch(() => {});
  }, [currentCity]);

  // Fetch nearby riders when city or pickup changes
  useEffect(() => {
    setLoadingRiders(true);
    api.nearbyRiders(currentCity, pickup?.lat, pickup?.lng)
      .then((result) => {
        // Only real online riders come back now. If this is zero, say zero.
        setNearbyRiders(result.riders);
        setOnlineCount(result.online_count);
        if (result.riders.length > 0 && selectedRiderId == null) {
          setSelectedRiderId(result.riders[0].id);
        }
      })
      .catch(() => {
        setNearbyRiders([]);
        setOnlineCount(0);
      })
      .finally(() => setLoadingRiders(false));
  }, [currentCity, pickup?.lat, pickup?.lng]);

  // Ask the API for real street geometry (cached server-side). The map draws
  // the returned polyline and the fare uses the measured road distance.
  useEffect(() => {
    if (!pickup || !destination) {
      setRoadRoute(null);
      return undefined;
    }
    const controller = new AbortController();
    api.roadRoute(pickup, destination)
      .then((result) => {
        setRoadRoute(result);
        setDistanceKm(result.distance_km);
        setEtaMinutes(result.eta_minutes);
      })
      .catch(() => { /* keep the map's local estimate if routing is down */ });
    return () => controller.abort();
  }, [pickup?.lat, pickup?.lng, destination?.lat, destination?.lng]);

  // Update Fare Estimate when distance changes
  useEffect(() => {
    if (distanceKm > 0) {
      api.estimateFare(distanceKm)
        .then((est) => {
          setFareEstimate(est.estimate);
        })
        .catch(() => {
          // Standard Ugandan Boda Boda formula fallback (2500 base + 1200/km)
          setFareEstimate(Math.round((2500 + distanceKm * 1200) / 500) * 500);
        });
    }
  }, [distanceKm]);

  const handleRouteCalculated = (km: number, mins: number) => {
    setDistanceKm(km);
    setEtaMinutes(mins);
  };

  const handleSelectFromMap = (point: LocationPoint, mode: 'pickup' | 'destination') => {
    if (mode === 'pickup') {
      setPickup(point);
      setPickupText(point.label || `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`);
    } else {
      setDestination(point);
      setDestText(point.label || `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`);
    }
    setSelectionMode(null);
  };

  const handleUseGps = () => {
    if (!('geolocation' in navigator)) {
      setError('This browser cannot share location. Pick your stage on the map instead.');
      return;
    }
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        // A bare coordinate means nothing to a rider. Name the nearest known
        // stage so the pickup reads like a Ugandan would say it out loud.
        const nearest = landmarks.reduce<{ name: string; distance: number } | null>((best, landmark) => {
          const km = pointDistanceKm(latitude, longitude, landmark.lat, landmark.lng);
          if (!best || km < best.distance) return { name: landmark.name, distance: km };
          return best;
        }, null);
        const label = nearest && nearest.distance <= 0.7 ? `Near ${nearest.name}` : 'Pinned location';
        setPickup({ lat: latitude, lng: longitude, label });
        setPickupText(label);
        setGeoAccuracy(Math.round(accuracy));
      },
      (geoError) => {
        setError(
          geoError.code === geoError.PERMISSION_DENIED
            ? 'Location is blocked for this site. Allow location in your browser settings, or pick your stage on the map.'
            : 'Could not read your GPS. Pick your stage on the map instead.',
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    );
  };

  const selectLandmark = (lm: Landmark, field: 'pickup' | 'dest') => {
    const pt = { lat: lm.lat, lng: lm.lng, label: lm.name };
    if (field === 'pickup') {
      setPickup(pt);
      setPickupText(lm.name);
    } else {
      setDestination(pt);
      setDestText(lm.name);
    }
    setActiveSearchField(null);
  };

  const handleBookRide = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors: Record<string, string> = {};

    if (!name.trim()) errors.name = 'Please enter your name';
    if (!isValidUgandanMobile(phone)) errors.phone = 'Enter a valid Ugandan mobile number, e.g. 0772 123 456';
    if (!pickupText.trim()) errors.pickup = 'Please provide a pickup landmark';
    if (!destText.trim()) errors.destination = 'Please provide your destination';

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    setError(null);

    try {
      localStorage.setItem('pearlboda.name', name.trim());
      localStorage.setItem('pearlboda.phone', phone.trim());

      const res = await api.createRide({
        passenger_name: name.trim(),
        phone: normalizePhone(phone),
        pickup_city: currentCity,
        pickup_location: pickupText.trim(),
        pickup_notes: pickupNotes.trim() || undefined,
        dropoff_city: currentCity,
        dropoff_location: destText.trim(),
        pickup_lat: pickup?.lat ?? null,
        pickup_lng: pickup?.lng ?? null,
        dropoff_lat: destination?.lat ?? null,
        dropoff_lng: destination?.lng ?? null,
        distance_km: distanceKm,
        ride_time: new Date().toISOString(),
      });

      // Navigate to live ride tracking page
      navigate(`/ride/${res.trackingToken}`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not request ride. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="section-shell" style={{ paddingTop: '5.5rem', paddingBottom: '4rem' }}>
      {/* Header Banner */}
      <div style={{ marginBottom: '2rem' }}>
        <div className="eyebrow" style={{ marginBottom: '0.4rem' }}>
          <span className="pulse-dot" /> Live Rider Finder · {currentCity}
        </div>
        <h1 style={{ fontSize: 'clamp(2rem, 5vw, 3.2rem)', fontWeight: 800, letterSpacing: '-0.04em', lineHeight: 1.1 }}>
          Find a trusted boda in <span className="gradient-text">{currentCity}</span>
        </h1>
        <p style={{ color: 'var(--muted)', marginTop: '0.6rem', fontSize: '0.95rem' }}>
          Select your stage or landmark, compare nearby riders, and get moving in minutes. Riders keep 100% of the fare.
        </p>
      </div>

      {/* Main Grid: Form Left, Interactive Map Right */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '2rem', alignItems: 'start' }}>
        {/* Left Column: Finder & Booking Form */}
        <div style={{ background: '#111018', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '22px', padding: '1.8rem', boxShadow: '0 12px 36px rgba(0,0,0,0.4)' }}>
          {/* City Selection */}
          <div style={{ marginBottom: '1.4rem' }}>
            <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#c4bfda', marginBottom: '0.5rem', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Select Operating City
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem' }}>
              {cities.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  onClick={() => onCityChange(c.name)}
                  style={{
                    padding: '0.65rem 0.5rem',
                    borderRadius: '10px',
                    border: currentCity === c.name ? '1px solid #a78bfa' : '1px solid rgba(255,255,255,0.08)',
                    background: currentCity === c.name ? 'rgba(124,58,237,0.22)' : 'rgba(255,255,255,0.03)',
                    color: currentCity === c.name ? '#fff' : 'var(--muted)',
                    fontWeight: 700,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                  }}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleBookRide} noValidate>
            {/* Pickup Landmark */}
            <div style={{ position: 'relative', marginBottom: '1.1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                <label htmlFor="pickup-input" style={{ fontSize: '0.76rem', fontWeight: 700, color: '#d5d1df' }}>
                  Pickup Landmark or Stage
                </label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={handleUseGps}
                    style={{ background: 'none', border: 0, color: '#22d3ee', fontSize: '0.7rem', display: 'flex', alignItems: 'center', gap: '3px', cursor: 'pointer', padding: 0 }}
                  >
                    <Compass size={13} /> GPS
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectionMode(selectionMode === 'pickup' ? null : 'pickup')}
                    style={{
                      background: 'none',
                      border: 0,
                      color: selectionMode === 'pickup' ? '#34d399' : '#a78bfa',
                      fontSize: '0.7rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '3px',
                      cursor: 'pointer',
                      padding: 0,
                      fontWeight: selectionMode === 'pickup' ? 800 : 500,
                    }}
                  >
                    <MapPin size={13} /> {selectionMode === 'pickup' ? 'Pinning…' : 'Pin'}
                  </button>
                </div>
              </div>

              <div className="input-wrap">
                <MapPin size={17} style={{ color: '#34d399' }} />
                <input
                  id="pickup-input"
                  value={pickupText}
                  onChange={(e) => {
                    setPickupText(e.target.value);
                    setActiveSearchField('pickup');
                  }}
                  onFocus={() => setActiveSearchField('pickup')}
                  placeholder="e.g. Shell Kabalagala stage"
                  autoComplete="off"
                />
              </div>
              {fieldErrors.pickup && <span className="field-error">{fieldErrors.pickup}</span>}

              {geoAccuracy != null && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', marginTop: '0.35rem', fontSize: '0.66rem', color: geoAccuracy <= 30 ? '#86efac' : '#fcd34d' }}>
                  <LocateFixed size={12} /> GPS accurate to ±{geoAccuracy} m
                  {geoAccuracy > 50 ? ' — fine, but add a note so the rider can find you' : ''}
                </span>
              )}

              <div className="input-wrap" style={{ marginTop: '0.55rem' }}>
                <Info size={16} style={{ color: '#facc15' }} />
                <input
                  id="pickup-notes"
                  value={pickupNotes}
                  onChange={(e) => setPickupNotes(e.target.value)}
                  maxLength={140}
                  placeholder="How will your rider find you? e.g. blue gate behind Shell"
                  autoComplete="off"
                />
              </div>
              <span className="field-hint">Only the rider who accepts sees this note.</span>

              {/* Landmark quick suggestions dropdown */}
              {activeSearchField === 'pickup' && landmarks.length > 0 && (
                <div
                  style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    right: 0,
                    zIndex: 30,
                    background: '#191726',
                    border: '1px solid rgba(255,255,255,0.12)',
                    borderRadius: '12px',
                    marginTop: '4px',
                    maxHeight: '190px',
                    overflowY: 'auto',
                    boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
                  }}
                >
                  <div style={{ padding: '6px 10px', fontSize: '10px', color: '#9b98aa', textTransform: 'uppercase', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                    Popular {currentCity} Stages & Landmarks
                  </div>
                  {landmarks
                    .filter((l) => !pickupText || l.name.toLowerCase().includes(pickupText.toLowerCase()))
                    .map((lm) => (
                      <button
                        key={lm.name}
                        type="button"
                        onClick={() => selectLandmark(lm, 'pickup')}
                        style={{
                          width: '100%',
                          textAlign: 'left',
                          padding: '8px 12px',
                          background: 'none',
                          border: 0,
                          borderBottom: '1px solid rgba(255,255,255,0.04)',
                          color: '#f8f8fa',
                          fontSize: '0.8rem',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                        }}
                      >
                        <MapPin size={14} style={{ color: '#34d399', flexShrink: 0 }} />
                        <span>{lm.name}</span>
                      </button>
                    ))}
                </div>
              )}
            </div>

            {/* Destination Landmark */}
            <div style={{ position: 'relative', marginBottom: '1.2rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                <label htmlFor="destination-input" style={{ fontSize: '0.76rem', fontWeight: 700, color: '#d5d1df' }}>
                  Where are you going?
                </label>
                <button
                  type="button"
                  onClick={() => setSelectionMode(selectionMode === 'destination' ? null : 'destination')}
                  style={{
                    background: 'none',
                    border: 0,
                    color: selectionMode === 'destination' ? '#f43f5e' : '#a78bfa',
                    fontSize: '0.7rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '3px',
                    cursor: 'pointer',
                    padding: 0,
                    fontWeight: selectionMode === 'destination' ? 800 : 500,
                  }}
                >
                  <Navigation size={13} /> {selectionMode === 'destination' ? 'Pinning...' : 'Pick on Map'}
                </button>
              </div>

              <div className="input-wrap">
                <Navigation size={17} style={{ color: '#f43f5e' }} />
                <input
                  id="destination-input"
                  value={destText}
                  onChange={(e) => {
                    setDestText(e.target.value);
                    setActiveSearchField('dest');
                  }}
                  onFocus={() => setActiveSearchField('dest')}
                  placeholder="e.g. Acacia Mall, Kololo"
                  autoComplete="off"
                />
              </div>
              {fieldErrors.destination && <span className="field-error">{fieldErrors.destination}</span>}

              {/* Destination quick suggestions dropdown */}
              {activeSearchField === 'dest' && landmarks.length > 0 && (
                <div
                  style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    right: 0,
                    zIndex: 30,
                    background: '#191726',
                    border: '1px solid rgba(255,255,255,0.12)',
                    borderRadius: '12px',
                    marginTop: '4px',
                    maxHeight: '190px',
                    overflowY: 'auto',
                    boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
                  }}
                >
                  <div style={{ padding: '6px 10px', fontSize: '10px', color: '#9b98aa', textTransform: 'uppercase', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                    Popular {currentCity} Destinations
                  </div>
                  {landmarks
                    .filter((l) => !destText || l.name.toLowerCase().includes(destText.toLowerCase()))
                    .map((lm) => (
                      <button
                        key={lm.name}
                        type="button"
                        onClick={() => selectLandmark(lm, 'dest')}
                        style={{
                          width: '100%',
                          textAlign: 'left',
                          padding: '8px 12px',
                          background: 'none',
                          border: 0,
                          borderBottom: '1px solid rgba(255,255,255,0.04)',
                          color: '#f8f8fa',
                          fontSize: '0.8rem',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                        }}
                      >
                        <Navigation size={14} style={{ color: '#f43f5e', flexShrink: 0 }} />
                        <span>{lm.name}</span>
                      </button>
                    ))}
                </div>
              )}
            </div>

            {/* Passenger Info Inputs */}
            <div className="form-grid" style={{ marginBottom: '1.2rem' }}>
              <div>
                <label htmlFor="passenger-name" style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#d5d1df', marginBottom: '0.3rem' }}>
                  Your Name
                </label>
                <input
                  id="passenger-name"
                  className="plain-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nakato Sarah"
                  autoComplete="name"
                />
                {fieldErrors.name && <span className="field-error">{fieldErrors.name}</span>}
              </div>

              <div>
                <label htmlFor="passenger-phone" style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#d5d1df', marginBottom: '0.3rem' }}>
                  Phone Number
                </label>
                <input
                  id="passenger-phone"
                  className="plain-input"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0772 123 456"
                  inputMode="tel"
                  autoComplete="tel"
                />
                {fieldErrors.phone && <span className="field-error">{fieldErrors.phone}</span>}
              </div>
            </div>

            {/* Fare & ETA Summary Pill */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0.85rem 1rem',
                borderRadius: '14px',
                background: 'rgba(124, 58, 237, 0.1)',
                border: '1px solid rgba(124, 58, 237, 0.25)',
                marginBottom: '1.4rem',
              }}
            >
              <div>
                <span style={{ fontSize: '0.7rem', color: '#c4bfda', display: 'block', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Estimated Boda Fare
                </span>
                <strong style={{ fontSize: '1.35rem', color: '#86efac' }}>
                  {formatUgx(fareEstimate) ?? 'UGX 4,500'}
                </strong>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ fontSize: '0.7rem', color: '#c4bfda', display: 'block', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Trip Distance & ETA
                </span>
                <span style={{ fontSize: '0.9rem', color: '#22d3ee', fontWeight: 700 }}>
                  {distanceKm} km · ~{etaMinutes} mins
                </span>
              </div>
            </div>

            {/* Nearby Available Bodas List */}
            <div style={{ marginBottom: '1.4rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#d5d1df', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                  Bodas online in {currentCity} ({onlineCount})
                </span>
                {loadingRiders && <LoaderCircle size={14} className="spin" style={{ color: '#a78bfa' }} />}
              </div>

              {nearbyRiders.length === 0 ? (
                <div style={{ padding: '1rem', borderRadius: '12px', background: 'rgba(255,255,255,0.03)', textAlign: 'center', color: 'var(--muted)', fontSize: '0.8rem' }}>
                  {loadingRiders
                    ? `Checking ${currentCity} stages…`
                    : `No riders are online right now. Send the request anyway — it goes to riders the moment they come online.`}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: '180px', overflowY: 'auto' }}>
                  {nearbyRiders.map((rider) => {
                    const isSelected = selectedRiderId === rider.id;
                    return (
                      <div
                        key={rider.id}
                        onClick={() => setSelectedRiderId(rider.id)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '0.6rem 0.8rem',
                          borderRadius: '12px',
                          border: isSelected ? '1px solid #facc15' : '1px solid rgba(255,255,255,0.06)',
                          background: isSelected ? 'rgba(250,204,21,0.08)' : 'rgba(255,255,255,0.02)',
                          cursor: 'pointer',
                          transition: 'all 0.15s',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                          <div
                            style={{
                              width: '32px',
                              height: '32px',
                              borderRadius: '50%',
                              background: 'linear-gradient(135deg, #7c3aed, #ec4899)',
                              color: '#fff',
                              display: 'grid',
                              placeItems: 'center',
                              fontWeight: 800,
                              fontSize: '0.75rem',
                              flexShrink: 0,
                            }}
                          >
                            {rider.name.slice(0, 1).toUpperCase()}
                          </div>
                          <div>
                            <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#f8f8fa' }}>
                              {rider.name}{' '}
                              <span style={{ fontSize: '0.72rem', color: rider.rating ? '#facc15' : '#a78bfa', fontWeight: 600 }}>
                                {rider.rating ? `★ ${rider.rating}` : 'New rider'}
                              </span>
                            </div>
                            <div style={{ fontSize: '0.7rem', color: 'var(--muted)' }}>
                              {rider.stage} · {rider.vehicle_info}
                            </div>
                          </div>
                        </div>

                        <div style={{ textAlign: 'right' }}>
                          <span style={{ fontSize: '0.78rem', color: '#22d3ee', fontWeight: 700, display: 'block' }}>
                            {rider.eta_text}
                          </span>
                          <span style={{ fontSize: '0.68rem', color: 'var(--muted)' }}>
                            {rider.distance_km} km away
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {error && (
              <div className="form-error" role="alert">
                <TriangleAlert size={16} />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              className="button button-primary button-full"
              disabled={submitting}
              style={{ fontSize: '0.95rem', height: '52px' }}
            >
              {submitting ? (
                <>
                  <LoaderCircle size={18} className="spin" />
                  Requesting Your Boda...
                </>
              ) : (
                <>
                  Request Boda Boda Now <ArrowRight size={18} />
                </>
              )}
            </button>

            <div style={{ marginTop: '0.8rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', color: '#7cdaa8', fontSize: '0.72rem' }}>
              <ShieldCheck size={14} /> 0% Platform Commission — You Pay Rider Directly
            </div>
          </form>
        </div>

        {/* Right Column: Live Map */}
        <div>
          <div style={{ background: '#111018', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '22px', padding: '1rem', boxShadow: '0 12px 36px rgba(0,0,0,0.4)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.35rem', marginBottom: '0.75rem', padding: '0 0.4rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span className="pulse-dot" />
                <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#f8f8fa' }}>
                  Interactive Route & Stage Map
                </span>
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>
                {cityDisplay(currentCity)}
              </span>
            </div>

            <PearlBodaMap
              city={currentCity}
              cities={cities}
              pickup={pickup}
              destination={destination}
              nearbyRiders={nearbyRiders}
              selectionMode={selectionMode}
              onSelectLocation={handleSelectFromMap}
              onRouteCalculated={handleRouteCalculated}
              route={roadRoute}
              height="440px"
            />

            {/* Map Guidance Tip */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.8rem', padding: '0 0.4rem', color: 'var(--muted)', fontSize: '0.73rem' }}>
              <Info size={14} style={{ color: '#22d3ee', flexShrink: 0 }} />
              <span>
                Tip: Click <strong>"Pick on Map"</strong> above to place your pickup or destination pin directly on any stage.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function cityDisplay(c: string) {
  if (c.toLowerCase() === 'kampala') return 'Kampala Capital District';
  if (c.toLowerCase() === 'hoima') return 'Hoima Oil City';
  if (c.toLowerCase() === 'fort portal') return 'Fort Portal Tourism City';
  return c;
}
