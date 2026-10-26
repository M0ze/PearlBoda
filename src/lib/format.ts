import type { RideStatus } from './types';

export const STATUS_META: Record<RideStatus, { label: string; blurb: string }> = {
  pending: { label: 'Finding a rider', blurb: 'Your request is with riders in your city right now.' },
  accepted: { label: 'Rider on the way', blurb: 'Your rider accepted and is heading to your pickup point.' },
  in_progress: { label: 'On your way', blurb: 'You are moving. Pay the rider directly when you arrive.' },
  completed: { label: 'Trip complete', blurb: 'Thanks for riding with PearlBoda.' },
  cancelled: { label: 'Cancelled', blurb: 'This request was cancelled.' },
};

const ugx = new Intl.NumberFormat('en-UG', {
  style: 'currency',
  currency: 'UGX',
  maximumFractionDigits: 0,
});

export function formatUgx(value: number | null | undefined): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return ugx.format(value).replace('UGX', 'UGX ').replace(/\s+/g, ' ').trim();
}

export function formatRideTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-UG', { hour: '2-digit', minute: '2-digit' });
}

export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 10) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return `${hours}h ago`;
}

export function mapHref(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

export function rideShareUrl(token: string): string {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}#/ride/${token}`;
}
