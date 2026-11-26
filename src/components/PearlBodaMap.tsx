import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Compass, LocateFixed, Minus, Plus, RotateCcw } from 'lucide-react';
import type { City, NearbyRider } from '../lib/types';

export interface LocationPoint {
  lat: number;
  lng: number;
  label?: string;
}

export interface PearlBodaMapProps {
  city: string;
  cities: City[];
  pickup: LocationPoint | null;
  destination: LocationPoint | null;
  nearbyRiders?: NearbyRider[];
  activeDriverLocation?: { lat: number; lng: number; name?: string } | null;
  /** Real road geometry from /api/route; replaces the straight dashed line. */
  route?: { coordinates: [number, number][] } | null;
  /** Approximate pickup area shown to riders before they accept. */
  pickupArea?: { lat: number; lng: number; radius_m?: number } | null;
  selectionMode?: 'pickup' | 'destination' | null;
  onSelectLocation?: (point: LocationPoint, mode: 'pickup' | 'destination') => void;
  onRouteCalculated?: (distanceKm: number, etaMinutes: number) => void;
  height?: string;
  interactive?: boolean;
}

const CITY_COORDS: Record<string, { lat: number; lng: number; zoom: number }> = {
  Kampala: { lat: 0.3476, lng: 32.5825, zoom: 13 },
  Hoima: { lat: 1.4356, lng: 31.3524, zoom: 13 },
  'Fort Portal': { lat: 0.654, lng: 30.2749, zoom: 13 },
};

const ROAD_FACTOR = 1.35;
const CITY_SPEED_KMH = 22;

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function pinIcon(kind: 'pickup' | 'destination' | 'rider' | 'driver', label: string): L.DivIcon {
  return L.divIcon({
    className: 'pb-map-icon',
    html: `<span class="pb-map-pin pb-map-pin--${kind}">${label}</span>`,
    iconSize: kind === 'pickup' || kind === 'destination' ? [30, 30] : [24, 24],
    iconAnchor: kind === 'pickup' || kind === 'destination' ? [15, 15] : [12, 12],
  });
}

/**
 * Real streets, real pins. Leaflet + OpenStreetMap needs no API key, so the
 * map works on the free deployment. Turn-by-turn navigation is deliberately
 * handed off to Google Maps via the "Navigate" buttons: a rider on a bike
 * should not be reading a web map while moving.
 */
export function PearlBodaMap({
  city,
  pickup,
  destination,
  nearbyRiders = [],
  activeDriverLocation,
  route = null,
  pickupArea = null,
  selectionMode = null,
  onSelectLocation,
  onRouteCalculated,
  height = '420px',
  interactive = true,
}: PearlBodaMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const fittedRef = useRef<string>('');
  const lastRouteRef = useRef<number | null>(null);

  // Callbacks and mode live in refs so the map is created once.
  const selectionRef = useRef(selectionMode);
  const selectRef = useRef(onSelectLocation);
  const pickupRef = useRef(pickup);
  selectionRef.current = selectionMode;
  selectRef.current = onSelectLocation;
  pickupRef.current = pickup;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;
    const center = CITY_COORDS[city] ?? CITY_COORDS.Kampala;
    const map = L.map(containerRef.current, {
      center: [center.lat, center.lng],
      zoom: center.zoom,
      zoomControl: false,
      attributionControl: true,
      dragging: interactive,
      scrollWheelZoom: false,
    });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);

    map.on('click', (event: L.LeafletMouseEvent) => {
      const mode = selectionRef.current;
      if (!mode || !selectRef.current) return;
      selectRef.current(
        { lat: Number(event.latlng.lat.toFixed(6)), lng: Number(event.latlng.lng.toFixed(6)) },
        mode,
      );
    });

    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interactive]);

  // Follow the city when nothing is pinned yet.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || pickup || destination) return;
    const center = CITY_COORDS[city] ?? CITY_COORDS.Kampala;
    map.setView([center.lat, center.lng], center.zoom);
  }, [city, pickup, destination]);

  // Pins, riders and lines. Refit only when the set of points changes.
  useEffect(() => {
    const map = mapRef.current;
    const layers = layerRef.current;
    if (!map || !layers) return;

    layers.clearLayers();
    const points: L.LatLngExpression[] = [];

    if (pickup) {
      L.marker([pickup.lat, pickup.lng], { icon: pinIcon('pickup', 'P'), title: pickup.label ?? 'Pickup' })
        .addTo(layers)
        .bindTooltip(pickup.label ?? 'Pickup', { direction: 'top', offset: [0, -30] });
      points.push([pickup.lat, pickup.lng]);
    }
    if (destination) {
      L.marker([destination.lat, destination.lng], {
        icon: pinIcon('destination', 'D'),
        title: destination.label ?? 'Destination',
      })
        .addTo(layers)
        .bindTooltip(destination.label ?? 'Destination', { direction: 'top', offset: [0, -30] });
      points.push([destination.lat, destination.lng]);
    }

    if (pickupArea) {
      L.circle([pickupArea.lat, pickupArea.lng], {
        radius: pickupArea.radius_m ?? 250,
        color: '#facc15',
        weight: 1.5,
        fillOpacity: 0.12,
      }).addTo(layers).bindTooltip('Approximate pickup area');
    }

    if (pickup && destination) {
      const line: L.LatLngExpression[] = route?.coordinates?.length
        ? route.coordinates
        : [[pickup.lat, pickup.lng], [destination.lat, destination.lng]];
      L.polyline(line, {
        color: '#a78bfa',
        weight: route?.coordinates?.length ? 5 : 4,
        opacity: route?.coordinates?.length ? 0.85 : 0.7,
        dashArray: route?.coordinates?.length ? undefined : '1 9',
        lineCap: 'round',
      }).addTo(layers);
    }

    for (const rider of nearbyRiders) {
      L.marker([rider.lat, rider.lng], {
        icon: pinIcon('rider', ''),
        title: `${rider.name} · ${rider.eta_text}`,
      })
        .addTo(layers)
        .bindTooltip(`${rider.name} · ${rider.eta_text}`, { direction: 'top', offset: [0, -12] });
    }

    if (activeDriverLocation) {
      const { lat, lng, name } = activeDriverLocation;
      L.marker([lat, lng], { icon: pinIcon('driver', 'B'), title: name ?? 'Your rider' })
        .addTo(layers)
        .bindTooltip(name ?? 'Your rider', { direction: 'top', offset: [0, -14] });
      points.push([lat, lng]);
      if (pickup) {
        L.polyline([[lat, lng], [pickup.lat, pickup.lng]], {
          color: '#22d3ee',
          weight: 3,
          opacity: 0.6,
        }).addTo(layers);
      }
    }

    const signature = JSON.stringify([pickup, destination, activeDriverLocation, nearbyRiders.length]);
    if (points.length > 0 && signature !== fittedRef.current) {
      fittedRef.current = signature;
      if (points.length === 1) {
        map.setView(points[0], 15);
      } else {
        map.fitBounds(L.latLngBounds(points), { padding: [28, 28], maxZoom: 16 });
      }
    }
  }, [pickup, destination, nearbyRiders, activeDriverLocation, route, pickupArea]);

  // Tell the booking form how far the trip is.
  useEffect(() => {
    if (!onRouteCalculated || !pickup || !destination) return;
    const km = Math.round(haversineKm(pickup.lat, pickup.lng, destination.lat, destination.lng) * ROAD_FACTOR * 10) / 10;
    if (km <= 0) return;
    if (lastRouteRef.current != null && Math.abs(lastRouteRef.current - km) < 0.05) return;
    lastRouteRef.current = km;
    onRouteCalculated(km, Math.max(1, Math.round((km / CITY_SPEED_KMH) * 60)));
  }, [pickup, destination, onRouteCalculated]);

  const zoom = (delta: number) => {
    const map = mapRef.current;
    if (map) map.setZoom(map.getZoom() + delta);
  };

  const recenter = () => {
    const map = mapRef.current;
    if (!map) return;
    const points: L.LatLngExpression[] = [];
    if (pickup) points.push([pickup.lat, pickup.lng]);
    if (destination) points.push([destination.lat, destination.lng]);
    if (activeDriverLocation) points.push([activeDriverLocation.lat, activeDriverLocation.lng]);
    if (points.length === 0) {
      const center = CITY_COORDS[city] ?? CITY_COORDS.Kampala;
      map.setView([center.lat, center.lng], center.zoom);
    } else if (points.length === 1) {
      map.setView(points[0], 15);
    } else {
      map.fitBounds(L.latLngBounds(points), { padding: [28, 28], maxZoom: 16 });
    }
  };

  const locateMe = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = {
          lat: Number(position.coords.latitude.toFixed(6)),
          lng: Number(position.coords.longitude.toFixed(6)),
          label: 'Current location',
        };
        mapRef.current?.setView([point.lat, point.lng], 16);
        const mode = selectionRef.current;
        if (mode && selectRef.current) selectRef.current(point, mode);
        else if (!pickupRef.current && selectRef.current) selectRef.current(point, 'pickup');
      },
      () => {
        /* the booking form shows a clearer message than an alert */
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  };

  return (
    <div className="pb-map" style={{ height }}>
      <div ref={containerRef} className="pb-map-canvas" role="application" aria-label={`Map of ${city}`} />
      <div className="pb-map-controls">
        {interactive && (
          <button type="button" onClick={locateMe} aria-label="Centre on my location" title="My location">
            <LocateFixed size={16} />
          </button>
        )}
        <button type="button" onClick={() => zoom(1)} aria-label="Zoom in" title="Zoom in">
          <Plus size={16} />
        </button>
        <button type="button" onClick={() => zoom(-1)} aria-label="Zoom out" title="Zoom out">
          <Minus size={16} />
        </button>
        <button type="button" onClick={recenter} aria-label="Fit pins on screen" title="Fit pins">
          <RotateCcw size={15} />
        </button>
      </div>
      <div className="pb-map-badge">
        <Compass size={12} /> {city} · OpenStreetMap
      </div>
      {selectionMode && (
        <div className="pb-map-hint">
          Tap the map to set your {selectionMode === 'pickup' ? 'pickup' : 'destination'}
        </div>
      )}
    </div>
  );
}
