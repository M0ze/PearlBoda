require('dotenv').config({ quiet: true });

const bcrypt = require('bcryptjs');
const cors = require('cors');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const http = require('http');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const { Server } = require('socket.io');
const store = require('./store');
const { SQL, dbRun, dbGet, dbAll } = store;

/* ------------------------------------------------------------------------- */
/* Configuration                                                             */
/* ------------------------------------------------------------------------- */

const isProduction = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET;

if (isProduction && (!JWT_SECRET || JWT_SECRET.length < 32)) {
  throw new Error('JWT_SECRET must be set to at least 32 characters in production');
}

const tokenSecret = JWT_SECRET || 'development-only-pearlboda-secret-change-me';
const JWT_ISSUER = 'pearlboda';
const JWT_AUDIENCE = 'pearlboda-app';

const CITIES = Object.freeze([
  Object.freeze({ name: 'Kampala', lat: 0.3476, lng: 32.5825 }),
  Object.freeze({ name: 'Hoima', lat: 1.4356, lng: 31.3524 }),
  Object.freeze({ name: 'Fort Portal', lat: 0.654, lng: 30.2749 }),
]);
const CITY_NAMES = CITIES.map((city) => city.name);

const LANDMARKS = Object.freeze([
  // Kampala
  { name: 'Shell Kabalagala Stage', city: 'Kampala', lat: 0.3015, lng: 32.5975, category: 'stage' },
  { name: 'Acacia Mall, Kisementi, Kololo', city: 'Kampala', lat: 0.3344, lng: 32.5878, category: 'mall' },
  { name: 'Nakasero Market Stage', city: 'Kampala', lat: 0.3150, lng: 32.5780, category: 'market' },
  { name: 'Wandegeya Stage & Market', city: 'Kampala', lat: 0.3340, lng: 32.5680, category: 'stage' },
  { name: 'Garden City & Oasis Mall', city: 'Kampala', lat: 0.3175, lng: 32.5910, category: 'mall' },
  { name: 'Makerere Main Gate', city: 'Kampala', lat: 0.3298, lng: 32.5695, category: 'institution' },
  { name: 'Old Taxi Park', city: 'Kampala', lat: 0.3125, lng: 32.5768, category: 'transit' },
  { name: 'Clock Tower, Entebbe Road', city: 'Kampala', lat: 0.3060, lng: 32.5770, category: 'landmark' },
  { name: 'Village Mall, Bugolobi', city: 'Kampala', lat: 0.3180, lng: 32.6170, category: 'mall' },
  { name: 'Ntinda Complex Stage', city: 'Kampala', lat: 0.3540, lng: 32.6120, category: 'stage' },

  // Hoima
  { name: 'Hoima Main Market Stage', city: 'Hoima', lat: 1.4320, lng: 31.3540, category: 'stage' },
  { name: 'Boma Grounds Hoima', city: 'Hoima', lat: 1.4380, lng: 31.3490, category: 'landmark' },
  { name: 'Hoima Regional Referral Hospital', city: 'Hoima', lat: 1.4365, lng: 31.3512, category: 'hospital' },
  { name: 'Shell Hoima Town', city: 'Hoima', lat: 1.4340, lng: 31.3520, category: 'stage' },
  { name: 'Kiryatete Stage', city: 'Hoima', lat: 1.4280, lng: 31.3590, category: 'stage' },
  { name: 'Bujumbura Cathedral Junction', city: 'Hoima', lat: 1.4420, lng: 31.3440, category: 'landmark' },
  { name: 'Duhaga Secondary Stage', city: 'Hoima', lat: 1.4450, lng: 31.3420, category: 'school' },

  // Fort Portal
  { name: 'Fort Portal Posta Stage', city: 'Fort Portal', lat: 0.6550, lng: 30.2760, category: 'stage' },
  { name: 'Mpanga Market Stage', city: 'Fort Portal', lat: 0.6520, lng: 30.2710, category: 'market' },
  { name: 'Tooro Kingdom Palace (Karuzika)', city: 'Fort Portal', lat: 0.6620, lng: 30.2810, category: 'landmark' },
  { name: 'Mountains of the Moon Hotel', city: 'Fort Portal', lat: 0.6580, lng: 30.2680, category: 'hotel' },
  { name: 'Shell Fort Portal Town', city: 'Fort Portal', lat: 0.6540, lng: 30.2749, category: 'stage' },
  { name: 'Kabundaire Farmers Market', city: 'Fort Portal', lat: 0.6505, lng: 30.2820, category: 'market' },
  { name: 'Virika Hospital Stage', city: 'Fort Portal', lat: 0.6430, lng: 30.2640, category: 'hospital' },
]);

const FARE_BASE = Number(process.env.FARE_BASE || 2500);
const FARE_PER_KM = Number(process.env.FARE_PER_KM || 1200);
const FARE_ROUND_TO = 500;
const REQUIRE_VERIFIED_DRIVERS = process.env.REQUIRE_VERIFIED_DRIVERS === 'true';

const defaultOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
].join(',');
const allowedOrigins = (process.env.CORS_ORIGIN || defaultOrigins)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

// Database access lives in ./store so the same routes run on SQLite locally
// and on Postgres (Supabase / managed PG) in production.

function haversineKm(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

// Kampala riding reality: streets are not straight and average speed is low.
// A straight line under-estimates the ride, so apply a road factor and a
// conservative city speed. Erring long is better than promising 2 minutes.
const ROAD_FACTOR = 1.35;
const CITY_SPEED_KMH = 22;

function roadDistanceKm(lat1, lon1, lat2, lon2) {
  const straight = haversineKm(lat1, lon1, lat2, lon2);
  if (straight == null) return null;
  return Math.round(straight * ROAD_FACTOR * 10) / 10;
}

function etaMinutes(distanceKm) {
  if (distanceKm == null) return null;
  return Math.max(1, Math.round((distanceKm / CITY_SPEED_KMH) * 60));
}

function isFiniteLat(value) {
  return Number.isFinite(Number(value)) && Number(value) >= -90 && Number(value) <= 90;
}

function isFiniteLng(value) {
  return Number.isFinite(Number(value)) && Number(value) >= -180 && Number(value) <= 180;
}

// Riders and passengers meet in person; showing them a dot 5 metres off is
// not useful, but a 150 m area is. Used for pre-accept queue positions.
function roundCoord(value, decimals = 3) {
  const factor = 10 ** decimals;
  return Math.round(Number(value) * factor) / factor;
}

// 4-digit PIN the passenger reads to the rider at the pickup point. Proves the
// right passenger got into the right boda before the trip starts.
function makePickupPin() {
  return String(crypto.randomInt(1000, 10000));
}

async function seedDemoData() {
  // Demo accounts have a published password. Never seed them on a public
  // deployment unless explicitly asked to.
  if (process.env.NODE_ENV === 'test' || (isProduction && process.env.SEED_DEMO_DATA !== 'true')) return;

  const defaultPasswordHash = await bcrypt.hash('password123', 10);

  // Seed passenger demo
  const existingPassenger = await dbGet('SELECT id FROM users WHERE phone = ?', ['+256772123456']);
  let passengerId = existingPassenger?.id;
  if (!existingPassenger) {
    const res = await dbRun(
      `INSERT INTO users (name, phone, password, role, city, verified) VALUES (?, ?, ?, 'passenger', 'Kampala', 1)`,
      ['Nakato Sarah', '+256772123456', defaultPasswordHash]
    );
    passengerId = res.lastID;
  }

  const demoDrivers = [
    {
      name: 'Musa Kiggundu',
      phone: '+256782123456',
      city: 'Kampala',
      vehicle_info: 'Bajaj Boxer 100 (Red) · UEX 123A',
      stage: 'Kabalagala Stage',
      rating: 4.95,
      total_trips: 342,
      lat: 0.3015,
      lng: 32.5975,
    },
    {
      name: 'Denis Mukasa',
      phone: '+256772334455',
      city: 'Kampala',
      vehicle_info: 'TVS Star HLX (Black) · UFA 789D',
      stage: 'Nakasero Market Stage',
      rating: 4.88,
      total_trips: 198,
      lat: 0.3150,
      lng: 32.5780,
    },
    {
      name: 'Ivan Ssempijja',
      phone: '+256772445566',
      city: 'Kampala',
      vehicle_info: 'Bajaj BM 150 (Blue) · UER 456K',
      stage: 'Wandegeya Stage',
      rating: 5.0,
      total_trips: 120,
      lat: 0.3340,
      lng: 32.5680,
    },
    {
      name: 'Julius Atuhaire',
      phone: '+256775987654',
      city: 'Hoima',
      vehicle_info: 'TVS HLX (Red) · UFB 321C',
      stage: 'Hoima Main Market Stage',
      rating: 4.92,
      total_trips: 215,
      lat: 1.4320,
      lng: 31.3540,
    },
    {
      name: 'Godfrey Asaba',
      phone: '+256772990011',
      city: 'Hoima',
      vehicle_info: 'Bajaj Boxer · UFA 112H',
      stage: 'Boma Ground Stage',
      rating: 4.75,
      total_trips: 89,
      lat: 1.4380,
      lng: 31.3490,
    },
    {
      name: 'Brian Businge',
      phone: '+256701112233',
      city: 'Fort Portal',
      vehicle_info: 'Boxer 150 (Silver) · UDH 789C',
      stage: 'Fort Portal Posta Stage',
      rating: 5.0,
      total_trips: 412,
      lat: 0.6550,
      lng: 30.2760,
    },
    {
      name: 'Emmanuel Magezi',
      phone: '+256772223344',
      city: 'Fort Portal',
      vehicle_info: 'TVS Star (Red) · UDG 445P',
      stage: 'Mpanga Market Stage',
      rating: 4.85,
      total_trips: 167,
      lat: 0.6520,
      lng: 30.2710,
    },
  ];

  for (const driver of demoDrivers) {
    const exists = await dbGet('SELECT id FROM users WHERE phone = ?', [driver.phone]);
    if (!exists) {
      await dbRun(
        `INSERT INTO users (name, phone, password, role, city, vehicle_info, verified, is_online, stage, rating, total_trips, current_lat, current_lng, last_active_at)
         VALUES (?, ?, ?, 'driver', ?, ?, 1, 1, ?, ?, ?, ?, ?, ${SQL.now})`,
        [driver.name, driver.phone, defaultPasswordHash, driver.city, driver.vehicle_info, driver.stage, driver.rating, driver.total_trips, driver.lat, driver.lng]
      );
    } else {
      await dbRun(
        `UPDATE users SET is_online = 1, current_lat = ?, current_lng = ?, stage = ?, vehicle_info = ?, rating = ? WHERE id = ?`,
        [driver.lat, driver.lng, driver.stage, driver.vehicle_info, driver.rating, exists.id]
      );
    }
  }

  // Check if sample completed rides exist
  const ridesCount = await dbGet('SELECT COUNT(*) AS c FROM rides');
  if (ridesCount && ridesCount.c === 0 && passengerId) {
    const musa = await dbGet('SELECT id, name, phone FROM users WHERE phone = ?', ['+256782123456']);
    if (musa) {
      const now = new Date();
      const pastTime1 = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString();
      const pastTime2 = new Date(now.getTime() - 26 * 60 * 60 * 1000).toISOString();

      await dbRun(
        `INSERT INTO rides
          (passenger_id, passenger_name, phone, pickup_city, dropoff_city, pickup_location, dropoff_location,
           pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, ride_time, driver_name, driver_phone, driver_id,
           status, fare_estimate, distance_km, tracking_token_hash, accepted_at, completed_at, rating, rating_comment)
         VALUES (?, ?, ?, 'Kampala', 'Kampala', 'Shell Kabalagala Stage', 'Acacia Mall, Kisementi, Kololo',
                 0.3015, 32.5975, 0.3344, 32.5878, ?, ?, ?, ?,
                 'completed', 5500, 4.2, ?, ?, ?, 5, 'Very fast and safe boda rider. Helmet provided!')`,
        [passengerId, 'Nakato Sarah', '+256772123456', pastTime1, musa.name, musa.phone, musa.id, hashToken('demo-token-1'), pastTime1, pastTime1]
      );

      await dbRun(
        `INSERT INTO rides
          (passenger_id, passenger_name, phone, pickup_city, dropoff_city, pickup_location, dropoff_location,
           pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, ride_time, driver_name, driver_phone, driver_id,
           status, fare_estimate, distance_km, tracking_token_hash, accepted_at, completed_at, rating, rating_comment)
         VALUES (?, ?, ?, 'Kampala', 'Kampala', 'Garden City, Yusuf Lule Rd', 'Old Taxi Park, Kampala',
                 0.3175, 32.5910, 0.3125, 32.5768, ?, ?, ?, ?,
                 'completed', 3500, 2.1, ?, ?, ?, 5, 'Great stage knowledge, beat the traffic jam.')`,
        [passengerId, 'Nakato Sarah', '+256772123456', pastTime2, musa.name, musa.phone, musa.id, hashToken('demo-token-2'), pastTime2, pastTime2]
      );
    }
  }
}

/* ------------------------------------------------------------------------- */
/* Validation helpers                                                        */
/* ------------------------------------------------------------------------- */

const UG_MOBILE = /^\+2567\d{8}$/;

/**
 * Accept every shape a Ugandan rider or passenger actually types, store E.164.
 * 0772 123 456 / +256 772 123 456 / 256772123456 / 772123456 -> +256772123456
 */
function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('256')) return `+${digits}`;
  if (digits.startsWith('0')) return `+256${digits.slice(1)}`;
  if (/^7\d{8}$/.test(digits)) return `+256${digits}`;
  return `+${digits}`;
}

function isValidPhone(phone) {
  return UG_MOBILE.test(phone);
}

function cleanText(value, maxLength) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed.length > maxLength ? trimmed.slice(0, maxLength) : trimmed;
}

function parseRideTime(value) {
  if (!value) return new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  const now = Date.now();
  if (parsed.getTime() < now - 2 * 60 * 60 * 1000) return null;
  if (parsed.getTime() > now + 30 * 24 * 60 * 60 * 1000) return null;
  return parsed.toISOString();
}

function estimateFare(distanceKm) {
  const km = Math.min(Math.max(Number(distanceKm), 0.5), 60);
  return Math.round((FARE_BASE + km * FARE_PER_KM) / FARE_ROUND_TO) * FARE_ROUND_TO;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function newTrackingToken() {
  return crypto.randomBytes(16).toString('base64url');
}

function firstName(name) {
  return String(name || '').trim().split(/\s+/)[0] || 'Passenger';
}

// SQLite gives 'YYYY-MM-DD HH:MM:SS'; Postgres gives an ISO string with Z.
function parseDbTime(value) {
  if (!value) return 0;
  const text = String(value);
  return new Date(/Z$|\+/.test(text) ? text : `${text}Z`).getTime();
}

/* ------------------------------------------------------------------------- */
/* API representation                                                        */
/* ------------------------------------------------------------------------- */

function serializeRide(ride, {
  includePhone = false,
  shortName = false,
  includePin = false,
  exactPickup = true,
} = {}) {
  if (!ride) return null;
  const view = { ...ride };
  delete view.tracking_token_hash;
  delete view.phone;
  delete view.driver_phone;
  delete view.pin_attempts;
  if (!includePin) delete view.pin_code;
  // Pickup notes are the "blue gate behind Shell" detail. Only the passenger
  // and the rider who accepted should see them, never the browsing queue.
  if (!includePhone) delete view.pickup_notes;

  if (shortName) view.passenger_name = firstName(view.passenger_name);
  if (includePhone) {
    view.phone = ride.phone;
    view.driver_phone = ride.driver_phone;
  }

  if (view.last_lat != null && view.last_lng != null) {
    const updatedAt = view.last_location_at;
    const ageSeconds = updatedAt
      ? Math.max(0, Math.round((Date.now() - new Date(updatedAt).getTime()) / 1000))
      : null;
    view.last_location = {
      lat: view.last_lat,
      lng: view.last_lng,
      accuracy: view.location_accuracy ?? null,
      heading: view.location_heading ?? null,
      speed: view.location_speed ?? null,
      updatedAt,
      ageSeconds,
      // A GPS dot older than 45 s is history, not "live". The UI must say so.
      stale: ageSeconds == null ? true : ageSeconds > 45,
    };
  }
  delete view.last_lat;
  delete view.last_lng;
  delete view.last_location_at;
  delete view.location_accuracy;
  delete view.location_heading;
  delete view.location_speed;

  // While a ride is still pending, drivers see roughly where it is (a 250 m
  // area) so they can decide, but not the exact gate of a stranger at night.
  if (!exactPickup && ride.status === 'pending' && view.pickup_lat != null && view.pickup_lng != null) {
    view.pickup_approx = {
      lat: roundCoord(view.pickup_lat, 3),
      lng: roundCoord(view.pickup_lng, 3),
      radius_m: 250,
    };
    delete view.pickup_lat;
    delete view.pickup_lng;
  }

  const riderPoint = view.last_location
    ? { lat: view.last_location.lat, lng: view.last_location.lng }
    : null;
  if (riderPoint && ride.status === 'accepted' && view.pickup_lat != null && view.pickup_lng != null) {
    const km = roadDistanceKm(riderPoint.lat, riderPoint.lng, view.pickup_lat, view.pickup_lng);
    view.pickup_distance_km = km;
    view.pickup_eta_minutes = etaMinutes(km);
  }
  if (riderPoint && ride.status === 'in_progress' && view.dropoff_lat != null && view.dropoff_lng != null) {
    const km = roadDistanceKm(riderPoint.lat, riderPoint.lng, view.dropoff_lat, view.dropoff_lng);
    view.dropoff_distance_km = km;
    view.dropoff_eta_minutes = etaMinutes(km);
  }

  view.arrived = Boolean(ride.arrived_at);
  return view;
}

function rideTokenMatches(ride, token) {
  return Boolean(token && ride?.tracking_token_hash && hashToken(token) === ride.tracking_token_hash);
}

function userOwnsRide(ride, user) {
  if (!ride || !user) return false;
  if (user.role === 'admin') return true;
  return ride.passenger_id === user.id || ride.driver_id === user.id;
}

/* ------------------------------------------------------------------------- */
/* App                                                                       */
/* ------------------------------------------------------------------------- */

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('Origin is not allowed'));
  },
  methods: ['GET', 'POST', 'PATCH', 'DELETE'],
}));
app.use(express.json({ limit: '16kb' }));

const limitsEnabled = process.env.NODE_ENV !== 'test';
const limiterDefaults = {
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => !limitsEnabled,
  message: { error: 'Too many requests. Please wait a moment and try again.' },
};

const apiLimiter = rateLimit({ ...limiterDefaults, windowMs: 15 * 60 * 1000, limit: 600 });
const authLimiter = rateLimit({ ...limiterDefaults, windowMs: 15 * 60 * 1000, limit: 12 });
const registerLimiter = rateLimit({ ...limiterDefaults, windowMs: 60 * 60 * 1000, limit: 8 });
const rideLimiter = rateLimit({ ...limiterDefaults, windowMs: 60 * 60 * 1000, limit: 12 });
const locationLimiter = rateLimit({ ...limiterDefaults, windowMs: 60 * 1000, limit: 120 });

app.use('/api', apiLimiter);
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

function readBearer(req) {
  const header = req.headers.authorization;
  return header?.startsWith('Bearer ') ? header.slice(7) : null;
}

function verifyToken(token) {
  return jwt.verify(token, tokenSecret, { issuer: JWT_ISSUER, audience: JWT_AUDIENCE });
}

function signToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role, name: user.name },
    tokenSecret,
    { expiresIn: '7d', issuer: JWT_ISSUER, audience: JWT_AUDIENCE },
  );
}

function authenticateToken(req, res, next) {
  const token = readBearer(req);
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    req.user = verifyToken(token);
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function optionalAuth(req, res, next) {
  const token = readBearer(req);
  if (!token) return next();
  try {
    req.user = verifyToken(token);
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have access to this resource' });
    }
    return next();
  };
}

async function loadRide(id) {
  if (!/^\d+$/.test(String(id))) return null;
  return dbGet('SELECT * FROM rides WHERE id = ?', [Number(id)]);
}

async function getUser(id) {
  return dbGet('SELECT * FROM users WHERE id = ?', [id]);
}

/* ------------------------------------------------------------------------- */
/* Routes: meta                                                              */
/* ------------------------------------------------------------------------- */

app.get('/api/health', wrap(async (_req, res) => {
  const row = await dbGet('SELECT 1 AS ok');
  res.json({
    status: row?.ok === 1 ? 'ok' : 'degraded',
    service: 'pearlboda-api',
    timestamp: new Date().toISOString(),
  });
}));

app.get('/api/cities', (_req, res) => {
  res.json(CITIES);
});

app.get('/api/contact', (_req, res) => {
  res.json({
    email: 'mugaggamozes@gmail.com',
    phone: '+256764625700',
    whatsapp: '256764625700',
    tollFreeEmergency: '999',
    policeHelpline: '112',
    operatingCities: ['Kampala', 'Hoima', 'Fort Portal'],
    supportHours: '24/7 Boda Boda Stage & Passenger Dispatch',
  });
});

app.get('/api/landmarks', (_req, res) => {
  const city = _req.query.city ? cleanText(_req.query.city, 40) : null;
  const q = _req.query.q ? cleanText(_req.query.q, 60).toLowerCase() : null;
  let items = LANDMARKS;
  if (city) {
    items = items.filter((l) => l.city.toLowerCase() === city.toLowerCase());
  }
  if (q) {
    items = items.filter((l) => l.name.toLowerCase().includes(q) || l.category.toLowerCase().includes(q));
  }
  res.json(items);
});

app.get('/api/riders/nearby', wrap(async (req, res) => {
  const city = req.query.city ? cleanText(req.query.city, 40) : 'Kampala';
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);

  const validCity = CITY_NAMES.find((c) => c.toLowerCase() === city.toLowerCase()) || 'Kampala';
  const cityObj = CITIES.find((c) => c.name === validCity) || CITIES[0];
  const refLat = isFiniteLat(lat) ? Number(lat) : cityObj.lat;
  const refLng = isFiniteLng(lng) ? Number(lng) : cityObj.lng;

  // Only riders who are actually online, actually have a recent GPS fix, and
  // ride in this city. No random fallbacks, no invented ratings: a passenger
  // must be able to trust that "3 riders nearby" means three real riders.
  const drivers = await dbAll(
    `SELECT id, name, city, vehicle_info, verified, stage, rating, total_trips,
            current_lat, current_lng, last_active_at
     FROM users
     WHERE role = 'driver'
       AND is_online = 1
       AND current_lat IS NOT NULL
       AND current_lng IS NOT NULL
       AND current_lat BETWEEN -90 AND 90
       AND current_lng BETWEEN -180 AND 180
       AND last_active_at > ${SQL.minutesAgo(20)}
       AND (city = ? OR city IS NULL)`,
    [validCity],
  );

  const riders = drivers
    .map((driver) => {
      const distance = roadDistanceKm(refLat, refLng, driver.current_lat, driver.current_lng);
      if (distance == null) return null;
      const eta = etaMinutes(distance);
      return {
        id: driver.id,
        name: driver.name,
        city: driver.city || validCity,
        stage: driver.stage || `${validCity} stage`,
        vehicle_info: driver.vehicle_info || 'Boda',
        verified: Boolean(driver.verified),
        // A new rider has no rating yet. Say so instead of pretending 4.9.
        rating: driver.total_trips > 0 ? driver.rating : null,
        total_trips: driver.total_trips || 0,
        lat: roundCoord(driver.current_lat, 3),
        lng: roundCoord(driver.current_lng, 3),
        distance_km: distance,
        eta_minutes: eta,
        eta_text: eta <= 1 ? 'under a minute' : `${eta} min`,
        last_seen_seconds: driver.last_active_at
          ? Math.max(0, Math.round((Date.now() - parseDbTime(driver.last_active_at)) / 1000))
          : null,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.distance_km - b.distance_km);

  return res.json({
    riders: riders.slice(0, 10),
    online_count: riders.length,
    city: validCity,
    searched_at: new Date().toISOString(),
  });
}));

app.post('/api/fare-estimate', wrap((req, res) => {
  const distanceKm = Number(req.body?.distanceKm);
  if (!Number.isFinite(distanceKm) || distanceKm <= 0 || distanceKm > 100) {
    return res.status(400).json({ error: 'Provide distanceKm between 0 and 100' });
  }
  return res.json({
    estimate: estimateFare(distanceKm),
    currency: 'UGX',
    eta: `${Math.max(5, Math.round(distanceKm * 3))}-${Math.max(10, Math.round(distanceKm * 5))} mins`,
  });
}));

/* ------------------------------------------------------------------------- */
/* Road geometry (real streets, cached)                                      */
/* ------------------------------------------------------------------------- */

const ROUTE_CACHE = new Map();
const ROUTE_TTL_MS = 12 * 60 * 60 * 1000;
const ROUTING_BASE = process.env.ROUTING_URL || 'https://router.project-osrm.org/route/v1/driving';
let lastRouteCall = 0;

/**
 * Real streets instead of a straight dashed line. The public OSRM demo is
 * fair-use only, so we cache by coord pair and never call faster than 1/s.
 * Set ROUTING_URL to a self-hosted OSRM for production traffic.
 */
async function roadRoute(from, to) {
  const key = [from.lat, from.lng, to.lat, to.lng].map((value) => Number(value).toFixed(5)).join(',');
  const hit = ROUTE_CACHE.get(key);
  if (hit && Date.now() - hit.at < ROUTE_TTL_MS) return hit.data;

  const wait = 1100 - (Date.now() - lastRouteCall);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastRouteCall = Date.now();

  try {
    const url = `${ROUTING_BASE}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
    const response = await fetch(url, {
      signal: AbortSignal.timeout(7000),
      headers: { 'User-Agent': 'PearlBoda/1.0 (open-source boda dispatcher)' },
    });
    if (!response.ok) throw new Error(`routing HTTP ${response.status}`);
    const payload = await response.json();
    const route = payload.routes?.[0];
    if (!route?.geometry?.coordinates) throw new Error('no route returned');
    const result = {
      distance_km: Math.round(route.distance / 100) / 10,
      eta_minutes: Math.max(1, Math.round(route.duration / 60)),
      coordinates: route.geometry.coordinates.map(([lng, lat]) => [Number(lat.toFixed(6)), Number(lng.toFixed(6))]),
      source: 'osrm',
    };
    if (ROUTE_CACHE.size > 500) ROUTE_CACHE.delete(ROUTE_CACHE.keys().next().value);
    ROUTE_CACHE.set(key, { at: Date.now(), data: result });
    return result;
  } catch {
    // A routing outage must not break booking: fall back to the local factor.
    const km = roadDistanceKm(from.lat, from.lng, to.lat, to.lng);
    return {
      distance_km: km,
      eta_minutes: etaMinutes(km),
      coordinates: [[from.lat, from.lng], [to.lat, to.lng]],
      source: 'estimate',
    };
  }
}

app.get('/api/route', wrap(async (req, res) => {
  const fromLat = Number(req.query.from_lat);
  const fromLng = Number(req.query.from_lng);
  const toLat = Number(req.query.to_lat);
  const toLng = Number(req.query.to_lng);
  if (!isFiniteLat(fromLat) || !isFiniteLng(fromLng) || !isFiniteLat(toLat) || !isFiniteLng(toLng)) {
    return res.status(400).json({ error: 'Provide valid from_lat, from_lng, to_lat and to_lng' });
  }
  const result = await roadRoute({ lat: fromLat, lng: fromLng }, { lat: toLat, lng: toLng });
  return res.json(result);
}));

/* ------------------------------------------------------------------------- */
/* Routes: auth                                                              */
/* ------------------------------------------------------------------------- */

app.post('/api/auth/register', registerLimiter, wrap(async (req, res) => {
  const name = cleanText(req.body?.name, 60);
  const phone = normalizePhone(req.body?.phone);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const role = req.body?.role === 'rider' ? 'driver' : req.body?.role;

  if (!name || !phone || !password) {
    return res.status(400).json({ error: 'Name, phone, password, and a valid role are required' });
  }
  if (!isValidPhone(phone)) {
    return res.status(400).json({ error: 'Enter a Ugandan mobile number, for example 0772 123 456' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }
  if (Buffer.byteLength(password) > 72) {
    return res.status(400).json({ error: 'Password must be 72 bytes or fewer' });
  }
  if (!['passenger', 'driver'].includes(role)) {
    return res.status(400).json({ error: 'Choose either a passenger or rider account' });
  }

  const hashedPassword = await bcrypt.hash(password, 12);
  try {
    const result = await dbRun(
      'INSERT INTO users (name, phone, password, role, city, vehicle_info) VALUES (?, ?, ?, ?, ?, ?)',
      [name, phone, hashedPassword, role, cleanText(req.body?.city, 40) || null, cleanText(req.body?.vehicle_info, 80) || null],
    );
    return res.status(201).json({ id: result.lastID, message: 'Account created successfully' });
  } catch (error) {
    if (String(error.message).includes('UNIQUE constraint failed')) {
      return res.status(409).json({ error: 'That phone number already has an account' });
    }
    throw error;
  }
}));

app.post('/api/auth/login', authLimiter, wrap(async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!phone || !password) return res.status(400).json({ error: 'Phone and password are required' });

  const user = await dbGet('SELECT * FROM users WHERE phone = ?', [phone]);
  const passwordOk = user ? await bcrypt.compare(password, user.password) : false;
  if (!user || !passwordOk) {
    return res.status(401).json({ error: 'Phone number or password is incorrect' });
  }

  return res.json({
    token: signToken(user),
    role: user.role,
    name: user.name,
    userId: user.id,
    verified: Boolean(user.verified),
  });
}));

app.get('/api/auth/me', authenticateToken, wrap(async (req, res) => {
  const user = await getUser(req.user.id);
  if (!user) return res.status(401).json({ error: 'Account no longer exists' });
  return res.json({
    id: user.id,
    name: user.name,
    phone: user.phone,
    role: user.role,
    city: user.city,
    vehicle_info: user.vehicle_info,
    verified: Boolean(user.verified),
  });
}));

/* ------------------------------------------------------------------------- */
/* Routes: rides                                                             */
/* ------------------------------------------------------------------------- */

app.post('/api/rides', rideLimiter, optionalAuth, wrap(async (req, res) => {
  const body = req.body || {};
  const account = req.user ? await getUser(req.user.id) : null;
  if (req.user && !account) return res.status(401).json({ error: 'Account no longer exists' });

  const passengerName = cleanText(body.passenger_name || account?.name, 60);
  const phone = account ? account.phone : normalizePhone(body.phone);
  const pickupCity = CITY_NAMES.find((name) => name.toLowerCase() === cleanText(body.pickup_city, 40).toLowerCase()) || null;
  const pickupLocation = cleanText(body.pickup_location, 120);
  const dropoffLocation = cleanText(body.dropoff_location, 120);
  const requestedDropoffCity = cleanText(body.dropoff_city, 40);
  const dropoffCity = CITY_NAMES.find((name) => name.toLowerCase() === requestedDropoffCity.toLowerCase())
    || requestedDropoffCity
    || pickupCity;
  const rideTime = parseRideTime(body.ride_time);
  const distanceKm = Number(body.distance_km);
  const hasDistance = Number.isFinite(distanceKm) && distanceKm > 0 && distanceKm <= 100;

  if (!passengerName) return res.status(400).json({ error: 'Passenger name is required' });
  if (!phone) return res.status(400).json({ error: 'Phone number is required' });
  if (!isValidPhone(phone)) {
    return res.status(400).json({ error: 'Enter a Ugandan mobile number, for example 0772 123 456' });
  }
  if (!pickupCity) return res.status(400).json({ error: `Pick a city we serve: ${CITY_NAMES.join(', ')}` });
  if (!pickupLocation) return res.status(400).json({ error: 'Add a pickup point or landmark' });
  if (!dropoffLocation) return res.status(400).json({ error: 'Where are you going?' });
  if (!rideTime) return res.status(400).json({ error: 'Ride time must be a valid date within the next 30 days' });

  if (!account) {
    const recent = await dbGet(
      `SELECT COUNT(*) AS count FROM rides
       WHERE phone = ? AND created_at > ${SQL.minutesAgo(10)}`,
      [phone],
    );
    if (recent?.count >= 3) {
      return res.status(429).json({ error: 'Several requests were just made with this number. Please wait a few minutes.' });
    }
  }

  // Coordinates are optional (a passenger can still give a landmark), but a
  // half-supplied point is a bug, so reject it instead of storing garbage.
  const rawPickupLat = Number(body.pickup_lat);
  const rawPickupLng = Number(body.pickup_lng);
  const rawDropoffLat = Number(body.dropoff_lat);
  const rawDropoffLng = Number(body.dropoff_lng);
  const hasPickupPoint = isFiniteLat(rawPickupLat) && isFiniteLng(rawPickupLng);
  const hasDropoffPoint = isFiniteLat(rawDropoffLat) && isFiniteLng(rawDropoffLng);

  if ((body.pickup_lat != null || body.pickup_lng != null) && !hasPickupPoint) {
    return res.status(400).json({ error: 'Pickup pin is invalid. Tap the map again.' });
  }
  if ((body.dropoff_lat != null || body.dropoff_lng != null) && !hasDropoffPoint) {
    return res.status(400).json({ error: 'Destination pin is invalid. Tap the map again.' });
  }

  const pickupLat = hasPickupPoint ? Number(rawPickupLat.toFixed(6)) : null;
  const pickupLng = hasPickupPoint ? Number(rawPickupLng.toFixed(6)) : null;
  const dropoffLat = hasDropoffPoint ? Number(rawDropoffLat.toFixed(6)) : null;
  const dropoffLng = hasDropoffPoint ? Number(rawDropoffLng.toFixed(6)) : null;
  const pickupNotes = cleanText(body.pickup_notes, 140);

  // If the map gave us both ends, we do not need the client to guess the
  // distance, and we never trust a client-supplied fare.
  const computedDistance = hasPickupPoint && hasDropoffPoint
    ? roadDistanceKm(pickupLat, pickupLng, dropoffLat, dropoffLng)
    : null;
  const effectiveDistance = hasDistance ? Number(distanceKm) : computedDistance;
  const trackingToken = newTrackingToken();
  const pinCode = makePickupPin();

  const result = await dbRun(
    `INSERT INTO rides
      (passenger_id, passenger_name, phone, pickup_city, dropoff_city, pickup_location, dropoff_location,
       pickup_notes, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng,
       ride_time, fare_estimate, distance_km, pin_code, tracking_token_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      account?.id ?? null,
      passengerName,
      phone,
      pickupCity,
      dropoffCity,
      pickupLocation,
      dropoffLocation,
      pickupNotes || null,
      pickupLat,
      pickupLng,
      dropoffLat,
      dropoffLng,
      rideTime,
      effectiveDistance ? estimateFare(effectiveDistance) : null,
      effectiveDistance ?? null,
      pinCode,
      hashToken(trackingToken),
    ],
  );

  const ride = await loadRide(result.lastID);
  io.to('role_driver').emit('ride_created', serializeRide(ride, { shortName: true, exactPickup: false }));

  return res.status(201).json({
    ride: serializeRide(ride, { includePhone: true, includePin: true }),
    trackingToken,
    message: 'Ride request created',
  });
}));

app.get('/api/rides', authenticateToken, wrap(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);

  if (req.user.role === 'driver') {
    const rows = await dbAll(
      `SELECT * FROM rides
       WHERE status = 'pending' OR driver_id = ?
       ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC
       LIMIT ?`,
      [req.user.id, limit],
    );
    return res.json(rows.map((ride) => serializeRide(ride, {
      shortName: ride.status === 'pending',
      exactPickup: ride.status !== 'pending',
    })));
  }

  const account = await getUser(req.user.id);
  if (!account) return res.status(401).json({ error: 'Account no longer exists' });
  const rows = await dbAll(
    `SELECT * FROM rides
     WHERE passenger_id = ? OR (passenger_id IS NULL AND phone = ?)
     ORDER BY created_at DESC LIMIT ?`,
    [account.id, account.phone, limit],
  );
  return res.json(rows.map((ride) => serializeRide(ride, { includePhone: true, includePin: true })));
}));

app.get('/api/rides/track/:token', wrap(async (req, res) => {
  const token = String(req.params.token || '');
  if (token.length < 10) return res.status(404).json({ error: 'Ride not found' });
  const ride = await dbGet('SELECT * FROM rides WHERE tracking_token_hash = ?', [hashToken(token)]);
  if (!ride) return res.status(404).json({ error: 'Ride not found' });
  return res.json({ ride: serializeRide(ride, { includePhone: true, includePin: true }) });
}));

app.get('/api/rides/:id', optionalAuth, wrap(async (req, res) => {
  const ride = await loadRide(req.params.id);
  if (!ride) return res.status(404).json({ error: 'Ride not found' });

  const token = req.query.token;
  const isParty = userOwnsRide(ride, req.user);
  const isDriverBrowsing = req.user?.role === 'driver' && ride.status === 'pending';
  const tokenOk = rideTokenMatches(ride, token);

  if (!isParty && !isDriverBrowsing && !tokenOk) {
    return res.status(403).json({ error: 'You do not have access to this ride' });
  }
  const viewerIsDriver = req.user?.role === 'driver' && ride.driver_id === req.user?.id;
  return res.json({
    ride: serializeRide(ride, {
      includePhone: isParty || tokenOk,
      includePin: (isParty && !viewerIsDriver) || tokenOk,
      shortName: isDriverBrowsing && !isParty,
      exactPickup: !isDriverBrowsing,
    }),
  });
}));

app.post('/api/rides/:id/accept', authenticateToken, requireRole('driver'), wrap(async (req, res) => {
  const ride = await loadRide(req.params.id);
  if (!ride) return res.status(404).json({ error: 'Ride not found' });

  const driver = await getUser(req.user.id);
  if (!driver) return res.status(401).json({ error: 'Account no longer exists' });
  if (REQUIRE_VERIFIED_DRIVERS && !driver.verified) {
    return res.status(403).json({ error: 'Your rider account is still being verified' });
  }

  const active = await dbGet(
    `SELECT id FROM rides WHERE driver_id = ? AND status IN ('accepted', 'in_progress') LIMIT 1`,
    [driver.id],
  );
  if (active) {
    return res.status(409).json({ error: 'Finish your current ride before accepting another' });
  }

  const acceptedAt = new Date().toISOString();
  const seedLat = isFiniteLat(driver.current_lat) ? Number(driver.current_lat) : null;
  const seedLng = isFiniteLng(driver.current_lng) ? Number(driver.current_lng) : null;

  const result = await dbRun(
    `UPDATE rides
     SET driver_name = ?, driver_phone = ?, driver_id = ?, status = 'accepted', accepted_at = ?,
         last_lat = COALESCE(?, last_lat),
         last_lng = COALESCE(?, last_lng),
         last_location_at = COALESCE(?, last_location_at)
     WHERE id = ? AND status = 'pending'
       AND NOT EXISTS (
         SELECT 1 FROM rides AS other
         WHERE other.driver_id = ? AND other.status IN ('accepted', 'in_progress')
       )`,
    [driver.name, driver.phone, driver.id, acceptedAt, seedLat, seedLng, seedLat == null ? null : acceptedAt, ride.id, driver.id],
  );

  if (!result.changes) {
    return res.status(409).json({ error: 'Ride is no longer available' });
  }

  const updated = await loadRide(ride.id);
  // The passenger (in the ride room) needs the PIN; the rider accepting must
  // not receive it, or the handshake would be theatre.
  io.to(`ride_${ride.id}`).emit(
    'ride_accepted',
    serializeRide(updated, { includePhone: true, includePin: true }),
  );
  io.to('role_driver').emit('ride_taken', { rideId: ride.id, driver_name: driver.name });
  return res.json({
    ride: serializeRide(updated, { includePhone: true }),
    message: 'Ride accepted successfully',
  });
}));

const DRIVER_TRANSITIONS = {
  accepted: ['in_progress', 'completed', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
};

app.patch('/api/rides/:id/status', authenticateToken, requireRole('driver'), wrap(async (req, res) => {
  const ride = await loadRide(req.params.id);
  if (!ride) return res.status(404).json({ error: 'Ride not found' });
  if (ride.driver_id !== req.user.id) return res.status(403).json({ error: 'This ride is not assigned to you' });

  const next = String(req.body?.status || '');
  const allowed = DRIVER_TRANSITIONS[ride.status] || [];
  if (!allowed.includes(next)) {
    return res.status(409).json({ error: `Cannot move a ${ride.status} ride to ${next || 'that state'}` });
  }

  // The PIN is the moment the two people prove they found each other.
  // Rides created before PINs existed are allowed through.
  if (next === 'in_progress' && ride.pin_code) {
    if (ride.pin_attempts >= 5) {
      return res.status(429).json({ error: 'Too many wrong PINs. Call your passenger and ask them to read it again.' });
    }
    const suppliedPin = String(req.body?.pin || '').trim();
    if (!suppliedPin) {
      return res.status(400).json({ error: 'Enter the 4-digit PIN your passenger shows in their app' });
    }
    if (suppliedPin !== ride.pin_code) {
      await dbRun('UPDATE rides SET pin_attempts = pin_attempts + 1 WHERE id = ?', [ride.id]);
      const left = Math.max(0, 4 - ride.pin_attempts);
      return res.status(403).json({
        error: left > 0
          ? `Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left.`
          : 'Wrong PIN. Ask your passenger to read it again.',
      });
    }
  }

  const completedAt = next === 'completed' ? new Date().toISOString() : ride.completed_at;
  const startedAt = next === 'in_progress' ? (ride.started_at || new Date().toISOString()) : ride.started_at;
  await dbRun('UPDATE rides SET status = ?, completed_at = ?, started_at = ? WHERE id = ?', [
    next, completedAt, startedAt, ride.id,
  ]);

  const updated = await loadRide(ride.id);
  io.to(`ride_${ride.id}`).emit('ride_status', serializeRide(updated, { includePhone: true, includePin: true }));
  if (next === 'cancelled') io.to('role_driver').emit('ride_cancelled', { rideId: ride.id });
  return res.json({ ride: serializeRide(updated, { includePhone: true }) });
}));

app.post('/api/rides/:id/cancel', optionalAuth, wrap(async (req, res) => {
  const ride = await loadRide(req.params.id);
  if (!ride) return res.status(404).json({ error: 'Ride not found' });

  const token = req.query.token || req.body?.token;
  const isPassenger = (req.user && ride.passenger_id === req.user.id) || rideTokenMatches(ride, token);
  const isDriver = req.user && ride.driver_id === req.user.id;
  if (!isPassenger && !isDriver) {
    return res.status(403).json({ error: 'You cannot cancel this ride' });
  }
  if (!['pending', 'accepted', 'in_progress'].includes(ride.status)) {
    return res.status(409).json({ error: `A ${ride.status} ride cannot be cancelled` });
  }

  await dbRun('UPDATE rides SET status = ?, cancelled_by = ? WHERE id = ?', [
    'cancelled',
    isPassenger ? 'passenger' : 'driver',
    ride.id,
  ]);

  const updated = await loadRide(ride.id);
  io.to(`ride_${ride.id}`).emit('ride_status', serializeRide(updated, { includePhone: true, includePin: true }));
  io.to('role_driver').emit('ride_cancelled', { rideId: ride.id });
  return res.json({ ride: serializeRide(updated, { includePhone: true }), message: 'Ride cancelled' });
}));

app.post('/api/rides/:id/location', authenticateToken, requireRole('driver'), locationLimiter, wrap(async (req, res) => {
  const latitude = Number(req.body?.latitude);
  const longitude = Number(req.body?.longitude);
  if (!isFiniteLat(latitude) || !isFiniteLng(longitude)) {
    return res.status(400).json({ error: 'Valid latitude and longitude are required' });
  }

  const ride = await loadRide(req.params.id);
  if (!ride) return res.status(404).json({ error: 'Ride not found' });
  if (ride.driver_id !== req.user.id) return res.status(403).json({ error: 'This ride is not assigned to you' });
  if (!['accepted', 'in_progress'].includes(ride.status)) {
    return res.status(409).json({ error: 'Location is only shared during an active ride' });
  }

  const rawAccuracy = Number(req.body?.accuracy);
  const rawHeading = Number(req.body?.heading);
  const rawSpeed = Number(req.body?.speed);
  const accuracy = Number.isFinite(rawAccuracy) && rawAccuracy > 0 && rawAccuracy < 5000
    ? Math.round(rawAccuracy)
    : null;
  const heading = Number.isFinite(rawHeading) && rawHeading >= 0 && rawHeading < 360
    ? Math.round(rawHeading)
    : null;
  const speed = Number.isFinite(rawSpeed) && rawSpeed >= 0 ? Math.round(rawSpeed * 10) / 10 : null;

  const updatedAt = new Date().toISOString();
  await dbRun(
    `UPDATE rides
     SET last_lat = ?, last_lng = ?, last_location_at = ?,
         location_accuracy = ?, location_heading = ?, location_speed = ?
     WHERE id = ?`,
    [latitude, longitude, updatedAt, accuracy, heading, speed, ride.id],
  );

  // Keep the rider's own fix fresh so the next nearby search is real.
  await dbRun(
    `UPDATE users SET current_lat = ?, current_lng = ?, last_active_at = ${SQL.now} WHERE id = ?`,
    [latitude, longitude, req.user.id],
  );

  const target = ride.status === 'accepted'
    ? { lat: ride.pickup_lat, lng: ride.pickup_lng, label: 'pickup' }
    : { lat: ride.dropoff_lat, lng: ride.dropoff_lng, label: 'dropoff' };
  const distanceKm = target.lat != null && target.lng != null
    ? roadDistanceKm(latitude, longitude, target.lat, target.lng)
    : null;
  const navigation = distanceKm == null
    ? null
    : { target: target.label, distance_km: distanceKm, eta_minutes: etaMinutes(distanceKm) };

  const location = {
    lat: latitude,
    lng: longitude,
    accuracy,
    heading,
    speed,
    updatedAt,
  };
  io.to(`ride_${ride.id}`).emit('location_update', { rideId: ride.id, location, navigation });
  return res.json({ message: 'Location broadcast', location, navigation });
}));

app.post('/api/rides/:id/arrive', authenticateToken, requireRole('driver'), wrap(async (req, res) => {
  const ride = await loadRide(req.params.id);
  if (!ride) return res.status(404).json({ error: 'Ride not found' });
  if (ride.driver_id !== req.user.id) return res.status(403).json({ error: 'This ride is not assigned to you' });
  if (ride.status !== 'accepted') {
    return res.status(409).json({ error: 'Mark arrival before you start the trip' });
  }

  const arrivedAt = ride.arrived_at || new Date().toISOString();
  await dbRun('UPDATE rides SET arrived_at = ? WHERE id = ?', [arrivedAt, ride.id]);

  const updated = await loadRide(ride.id);
  io.to(`ride_${ride.id}`).emit(
    'ride_arrived',
    serializeRide(updated, { includePhone: true, includePin: true }),
  );
  return res.json({
    ride: serializeRide(updated, { includePhone: true }),
    message: 'Your passenger has been told you are here',
  });
}));

app.get('/api/driver/me', authenticateToken, requireRole('driver'), wrap(async (req, res) => {
  const driver = await getUser(req.user.id);
  if (!driver) return res.status(401).json({ error: 'Account no longer exists' });

  const active = await dbGet(
    `SELECT * FROM rides WHERE driver_id = ? AND status IN ('accepted', 'in_progress') LIMIT 1`,
    [driver.id],
  );
  const today = await dbGet(
    `SELECT COUNT(*) AS completed FROM rides
     WHERE driver_id = ? AND status = 'completed' AND ${SQL.dateNow}`,
    [driver.id],
  );

  return res.json({
    driver: {
      id: driver.id,
      name: driver.name,
      phone: driver.phone,
      city: driver.city,
      vehicle_info: driver.vehicle_info,
      stage: driver.stage || 'Central Stage',
      is_online: Boolean(driver.is_online),
      // A rider with no completed trips has no rating. Do not invent 4.9.
      rating: driver.total_trips > 0 ? driver.rating : null,
      total_trips: driver.total_trips || 0,
      verified: Boolean(driver.verified),
    },
    activeRide: serializeRide(active, { includePhone: true }),
    completedToday: today?.completed || 0,
  });
}));

app.patch('/api/driver/status', authenticateToken, requireRole('driver'), wrap(async (req, res) => {
  const isOnline = req.body?.is_online === true || req.body?.is_online === 1 ? 1 : 0;
  const lat = Number(req.body?.lat);
  const lng = Number(req.body?.lng);
  const stage = req.body?.stage ? cleanText(req.body.stage, 80) : null;

  const hasCoords = Number.isFinite(lat) && lat >= -90 && lat <= 90 && Number.isFinite(lng) && lng >= -180 && lng <= 180;

  if (hasCoords) {
    await dbRun(
      `UPDATE users
       SET is_online = ?, current_lat = ?, current_lng = ?,
           stage = COALESCE(?, stage), last_active_at = ${SQL.now}
       WHERE id = ?`,
      [isOnline, lat, lng, stage, req.user.id]
    );
  } else {
    await dbRun(
      `UPDATE users
       SET is_online = ?, stage = COALESCE(?, stage), last_active_at = ${SQL.now}
       WHERE id = ?`,
      [isOnline, stage, req.user.id]
    );
  }

  const updated = await getUser(req.user.id);
  const payload = {
    driverId: req.user.id,
    name: updated.name,
    city: updated.city,
    is_online: Boolean(updated.is_online),
    stage: updated.stage,
    lat: updated.current_lat,
    lng: updated.current_lng,
  };

  io.emit('driver_status_change', payload);

  return res.json({
    message: isOnline ? 'You are now online and receiving trip requests' : 'You are now offline',
    driver: {
      id: updated.id,
      name: updated.name,
      phone: updated.phone,
      city: updated.city,
      vehicle_info: updated.vehicle_info,
      stage: updated.stage || 'Central Stage',
      is_online: Boolean(updated.is_online),
      rating: updated.total_trips > 0 ? updated.rating : null,
      total_trips: updated.total_trips || 0,
      verified: Boolean(updated.verified),
    },
  });
}));

app.get('/api/driver/earnings', authenticateToken, requireRole('driver'), wrap(async (req, res) => {
  const driverId = req.user.id;

  const today = await dbGet(
    `SELECT COUNT(*) AS rides, COALESCE(SUM(fare_estimate), 0) AS earnings
     FROM rides
     WHERE driver_id = ? AND status = 'completed' AND ${SQL.dateNow}`,
    [driverId]
  );

  const week = await dbGet(
    `SELECT COUNT(*) AS rides, COALESCE(SUM(fare_estimate), 0) AS earnings
     FROM rides
     WHERE driver_id = ? AND status = 'completed' AND completed_at >= ${SQL.daysAgo(7)}`,
    [driverId]
  );

  const allTime = await dbGet(
    `SELECT COUNT(*) AS rides, COALESCE(SUM(fare_estimate), 0) AS earnings, AVG(rating) AS avg_rating
     FROM rides
     WHERE driver_id = ? AND status = 'completed'`,
    [driverId]
  );

  const user = await getUser(driverId);
  const totalEarnings = allTime?.earnings || 0;
  // 15% estimated commission that other corporate apps extract from Ugandan riders
  const commissionSaved = Math.round(totalEarnings * 0.15);

  return res.json({
    todayRides: today?.rides || 0,
    todayEarnings: today?.earnings || 0,
    weekRides: week?.rides || 0,
    weekEarnings: week?.earnings || 0,
    totalRides: allTime?.rides || user?.total_trips || 0,
    totalEarnings,
    commissionSaved,
    rating: user?.rating || (allTime?.avg_rating ? Math.round(allTime.avg_rating * 10) / 10 : 4.9),
  });
}));

app.get('/api/driver/history', authenticateToken, requireRole('driver'), wrap(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 100);
  const rows = await dbAll(
    `SELECT * FROM rides
     WHERE driver_id = ? AND status IN ('completed', 'cancelled')
     ORDER BY COALESCE(completed_at, created_at) DESC
     LIMIT ?`,
    [req.user.id, limit]
  );
  return res.json(rows.map((r) => serializeRide(r, { includePhone: true })));
}));

app.get('/api/passenger/trips', authenticateToken, requireRole('passenger'), wrap(async (req, res) => {
  const user = await getUser(req.user.id);
  if (!user) return res.status(401).json({ error: 'User not found' });
  const rows = await dbAll(
    `SELECT * FROM rides
     WHERE passenger_id = ? OR phone = ?
     ORDER BY created_at DESC
     LIMIT 50`,
    [user.id, user.phone]
  );
  return res.json(rows.map((r) => serializeRide(r, { includePhone: true })));
}));

app.post('/api/rides/:id/rate', optionalAuth, wrap(async (req, res) => {
  const ride = await loadRide(req.params.id);
  if (!ride) return res.status(404).json({ error: 'Ride not found' });

  const token = req.query.token || req.body?.token;
  const isPassenger = (req.user && ride.passenger_id === req.user.id) || rideTokenMatches(ride, token);
  if (!isPassenger) {
    return res.status(403).json({ error: 'Only the passenger can rate this ride' });
  }

  if (ride.status !== 'completed') {
    return res.status(400).json({ error: 'Only completed rides can be rated' });
  }

  const rating = Number(req.body?.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'Rating must be an integer between 1 and 5' });
  }

  const comment = cleanText(req.body?.comment, 300) || null;

  await dbRun(
    'UPDATE rides SET rating = ?, rating_comment = ? WHERE id = ?',
    [rating, comment, ride.id]
  );

  if (ride.driver_id) {
    const stats = await dbGet(
      `SELECT AVG(rating) AS avg_rating
       FROM rides WHERE driver_id = ? AND rating IS NOT NULL`,
      [ride.driver_id]
    );
    if (stats?.avg_rating) {
      await dbRun(
        'UPDATE users SET rating = ? WHERE id = ?',
        [Math.round(stats.avg_rating * 100) / 100, ride.driver_id]
      );
    }
  }

  const updated = await loadRide(ride.id);
  return res.json({
    message: 'Thank you for rating your ride!',
    ride: serializeRide(updated, { includePhone: true }),
  });
}));

/* ------------------------------------------------------------------------- */
/* Fallbacks                                                                 */
/* ------------------------------------------------------------------------- */

app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint not found' }));

app.use((error, _req, res, _next) => {
  if (error.message === 'Origin is not allowed') {
    return res.status(403).json({ error: error.message });
  }
  console.error('Unhandled API error:', error);
  return res.status(500).json({ error: 'Something went wrong on our side' });
});

/* ------------------------------------------------------------------------- */
/* Realtime                                                                  */
/* ------------------------------------------------------------------------- */

const server = http.createServer(app);
const io = new Server(server, {
  // On Vercel the function lives under /api, so the client connects to
  // /api/socket.io. Locally it stays at /socket.io behind the Vite proxy.
  path: process.env.SOCKET_PATH || '/socket.io',
  cors: { origin: allowedOrigins, methods: ['GET', 'POST'] },
  maxHttpBufferSize: 1e5,
});

io.use((socket, next) => {
  const { token, rideToken } = socket.handshake.auth || {};

  if (token) {
    try {
      socket.user = verifyToken(token);
      return next();
    } catch {
      return next(new Error('unauthorized'));
    }
  }

  if (rideToken) {
    dbGet('SELECT id FROM rides WHERE tracking_token_hash = ?', [hashToken(rideToken)])
      .then((ride) => {
        if (!ride) return next(new Error('unauthorized'));
        socket.rideId = ride.id;
        return next();
      })
      .catch(() => next(new Error('unauthorized')));
    return undefined;
  }

  return next(new Error('unauthorized'));
});

io.on('connection', (socket) => {
  // The server decides which rooms a socket belongs to; the client never does.
  if (socket.user?.role === 'driver') socket.join('role_driver');

  socket.on('join_ride', ({ rideId } = {}, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const id = Number.parseInt(rideId, 10);
    if (!Number.isInteger(id) || id <= 0) return respond({ error: 'bad ride id' });
    if (socket.rideId && socket.rideId !== id) return respond({ error: 'forbidden' });
    if (!socket.user && socket.rideId === id) {
      socket.join(`ride_${id}`);
      return respond({ ok: true });
    }
    if (!socket.user) return respond({ error: 'forbidden' });

    dbGet('SELECT id, passenger_id, driver_id, status FROM rides WHERE id = ?', [id])
      .then((ride) => {
        if (!ride) return respond({ error: 'not found' });
        const isParty = ride.passenger_id === socket.user.id || ride.driver_id === socket.user.id;
        const isDriverBrowsing = socket.user.role === 'driver' && ride.status === 'pending';
        if (!isParty && !isDriverBrowsing) return respond({ error: 'forbidden' });
        socket.join(`ride_${id}`);
        return respond({ ok: true });
      })
      .catch(() => respond({ error: 'not found' }));
    return undefined;
  });
});

/* ------------------------------------------------------------------------- */
/* Lifecycle                                                                 */
/* ------------------------------------------------------------------------- */

let prepared = null;

/** Idempotent bootstrap used by both `npm start` and the Vercel function. */
async function prepare() {
  if (!prepared) {
    prepared = (async () => {
      await store.initDb();
      if (store.backend === 'postgres' && process.env.SOCKET_ADAPTER !== 'off') {
        // Vercel can put two riders on different function instances. The
        // Postgres adapter relays room broadcasts between those instances.
        const { createAdapter } = require('@socket.io/postgres-adapter');
        io.adapter(createAdapter(store.pool));
      }
      await seedDemoData();
      return server;
    })();
  }
  return prepared;
}

async function start(port = PORT) {
  await prepare();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  console.log(`PearlBoda API listening on port ${actualPort}`);
  return actualPort;
}

async function close() {
  await new Promise((resolve) => io.close(resolve));
  await store.close();
}

async function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  try {
    await close();
  } finally {
    process.exit(0);
  }
}

if (require.main === module) {
  start().catch((error) => {
    console.error('Failed to start PearlBoda API:', error);
    process.exit(1);
  });
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

module.exports = {
  app,
  server,
  io,
  store,
  prepare,
  start,
  close,
  CITIES,
  normalizePhone,
  isValidPhone,
  estimateFare,
  hashToken,
};
