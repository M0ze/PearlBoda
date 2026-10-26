require('dotenv').config({ quiet: true });

const bcrypt = require('bcryptjs');
const cors = require('cors');
const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const helmet = require('helmet');
const http = require('http');
const jwt = require('jsonwebtoken');
const path = require('path');
const rateLimit = require('express-rate-limit');
const sqlite3 = require('sqlite3').verbose();
const { Server } = require('socket.io');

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

const dbFile = process.env.DATABASE_PATH || path.join(__dirname, 'db', 'rides.db');

/* ------------------------------------------------------------------------- */
/* Database                                                                  */
/* ------------------------------------------------------------------------- */

if (dbFile !== ':memory:') fs.mkdirSync(path.dirname(dbFile), { recursive: true });
const db = new sqlite3.Database(dbFile);
db.configure('busyTimeout', 5000);

function dbRun(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(error) {
      if (error) return reject(error);
      return resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

function dbGet(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (error, row) => (error ? reject(error) : resolve(row)));
  });
}

function dbAll(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (error, rows) => (error ? reject(error) : resolve(rows)));
  });
}

function dbExec(sql) {
  return new Promise((resolve, reject) => {
    db.exec(sql, (error) => (error ? reject(error) : resolve()));
  });
}

async function ensureColumn(table, column, definition) {
  const columns = await dbAll(`PRAGMA table_info(${table})`);
  if (!columns.some((entry) => entry.name === column)) {
    await dbExec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

async function initDb() {
  await dbExec('PRAGMA journal_mode = WAL');
  await dbExec('PRAGMA foreign_keys = ON');

  await dbExec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('passenger', 'driver', 'admin')),
      city TEXT,
      vehicle_info TEXT,
      verified INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await dbExec(`
    CREATE TABLE IF NOT EXISTS rides (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      passenger_id INTEGER,
      passenger_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      pickup_city TEXT NOT NULL,
      dropoff_city TEXT,
      pickup_location TEXT NOT NULL,
      dropoff_location TEXT,
      ride_time TEXT NOT NULL,
      driver_name TEXT,
      driver_phone TEXT,
      driver_id INTEGER,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'accepted', 'in_progress', 'completed', 'cancelled')),
      fare_estimate REAL,
      distance_km REAL,
      tracking_token_hash TEXT,
      cancelled_by TEXT,
      last_lat REAL,
      last_lng REAL,
      last_location_at TEXT,
      accepted_at TEXT,
      completed_at TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(driver_id) REFERENCES users(id),
      FOREIGN KEY(passenger_id) REFERENCES users(id)
    )
  `);

  // Bring databases created by earlier versions up to date without losing rows.
  await ensureColumn('users', 'verified', 'INTEGER NOT NULL DEFAULT 0');
  await ensureColumn('rides', 'passenger_id', 'INTEGER');
  await ensureColumn('rides', 'dropoff_city', 'TEXT');
  await ensureColumn('rides', 'distance_km', 'REAL');
  await ensureColumn('rides', 'tracking_token_hash', 'TEXT');
  await ensureColumn('rides', 'cancelled_by', 'TEXT');
  await ensureColumn('rides', 'last_lat', 'REAL');
  await ensureColumn('rides', 'last_lng', 'REAL');
  await ensureColumn('rides', 'last_location_at', 'TEXT');
  await ensureColumn('rides', 'accepted_at', 'TEXT');
  await ensureColumn('rides', 'completed_at', 'TEXT');
  await ensureColumn('rides', 'driver_phone', 'TEXT');

  await dbExec('CREATE INDEX IF NOT EXISTS idx_rides_status ON rides(status)');
  await dbExec('CREATE INDEX IF NOT EXISTS idx_rides_driver ON rides(driver_id)');
  await dbExec('CREATE INDEX IF NOT EXISTS idx_rides_passenger ON rides(passenger_id)');
  await dbExec('CREATE INDEX IF NOT EXISTS idx_rides_phone ON rides(phone)');
  await dbExec('CREATE UNIQUE INDEX IF NOT EXISTS idx_rides_tracking ON rides(tracking_token_hash)');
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

/* ------------------------------------------------------------------------- */
/* API representation                                                        */
/* ------------------------------------------------------------------------- */

function serializeRide(ride, { includePhone = false, shortName = false } = {}) {
  if (!ride) return null;
  const view = { ...ride };
  delete view.tracking_token_hash;
  delete view.phone;
  delete view.driver_phone;
  if (shortName) view.passenger_name = firstName(view.passenger_name);
  if (includePhone) {
    view.phone = ride.phone;
    view.driver_phone = ride.driver_phone;
  }
  if (view.last_lat != null && view.last_lng != null) {
    view.last_location = {
      lat: view.last_lat,
      lng: view.last_lng,
      updatedAt: view.last_location_at,
      ageSeconds: view.last_location_at
        ? Math.max(0, Math.round((Date.now() - new Date(view.last_location_at).getTime()) / 1000))
        : null,
    };
  }
  delete view.last_lat;
  delete view.last_lng;
  delete view.last_location_at;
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
  });
});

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
       WHERE phone = ? AND created_at > datetime('now', '-10 minutes')`,
      [phone],
    );
    if (recent?.count >= 3) {
      return res.status(429).json({ error: 'Several requests were just made with this number. Please wait a few minutes.' });
    }
  }

  const trackingToken = newTrackingToken();
  const result = await dbRun(
    `INSERT INTO rides
      (passenger_id, passenger_name, phone, pickup_city, dropoff_city, pickup_location, dropoff_location,
       ride_time, fare_estimate, distance_km, tracking_token_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      account?.id ?? null,
      passengerName,
      phone,
      pickupCity,
      dropoffCity,
      pickupLocation,
      dropoffLocation,
      rideTime,
      hasDistance ? estimateFare(distanceKm) : null,
      hasDistance ? Number(distanceKm) : null,
      hashToken(trackingToken),
    ],
  );

  const ride = await loadRide(result.lastID);
  io.to('role_driver').emit('ride_created', serializeRide(ride, { shortName: true }));

  return res.status(201).json({
    ride: serializeRide(ride, { includePhone: true }),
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
    return res.json(rows.map((ride) => serializeRide(ride, { shortName: ride.status === 'pending' })));
  }

  const account = await getUser(req.user.id);
  if (!account) return res.status(401).json({ error: 'Account no longer exists' });
  const rows = await dbAll(
    `SELECT * FROM rides
     WHERE passenger_id = ? OR (passenger_id IS NULL AND phone = ?)
     ORDER BY created_at DESC LIMIT ?`,
    [account.id, account.phone, limit],
  );
  return res.json(rows.map((ride) => serializeRide(ride, { includePhone: true })));
}));

app.get('/api/rides/track/:token', wrap(async (req, res) => {
  const token = String(req.params.token || '');
  if (token.length < 10) return res.status(404).json({ error: 'Ride not found' });
  const ride = await dbGet('SELECT * FROM rides WHERE tracking_token_hash = ?', [hashToken(token)]);
  if (!ride) return res.status(404).json({ error: 'Ride not found' });
  return res.json({ ride: serializeRide(ride, { includePhone: true }) });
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
  return res.json({
    ride: serializeRide(ride, {
      includePhone: isParty || tokenOk,
      shortName: isDriverBrowsing && !isParty,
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

  const result = await dbRun(
    `UPDATE rides
     SET driver_name = ?, driver_phone = ?, driver_id = ?, status = 'accepted', accepted_at = ?
     WHERE id = ? AND status = 'pending'
       AND NOT EXISTS (
         SELECT 1 FROM rides AS other
         WHERE other.driver_id = ? AND other.status IN ('accepted', 'in_progress')
       )`,
    [driver.name, driver.phone, driver.id, new Date().toISOString(), ride.id, driver.id],
  );

  if (!result.changes) {
    return res.status(409).json({ error: 'Ride is no longer available' });
  }

  const updated = await loadRide(ride.id);
  const payload = serializeRide(updated, { includePhone: true });
  io.to(`ride_${ride.id}`).emit('ride_accepted', payload);
  io.to('role_driver').emit('ride_taken', { rideId: ride.id, driver_name: driver.name });
  return res.json({ ride: payload, message: 'Ride accepted successfully' });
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

  const completedAt = next === 'completed' ? new Date().toISOString() : ride.completed_at;
  await dbRun('UPDATE rides SET status = ?, completed_at = ? WHERE id = ?', [next, completedAt, ride.id]);

  const updated = await loadRide(ride.id);
  io.to(`ride_${ride.id}`).emit('ride_status', serializeRide(updated, { includePhone: true }));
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
  io.to(`ride_${ride.id}`).emit('ride_status', serializeRide(updated, { includePhone: true }));
  io.to('role_driver').emit('ride_cancelled', { rideId: ride.id });
  return res.json({ ride: serializeRide(updated, { includePhone: true }), message: 'Ride cancelled' });
}));

app.post('/api/rides/:id/location', authenticateToken, requireRole('driver'), locationLimiter, wrap(async (req, res) => {
  const latitude = Number(req.body?.latitude);
  const longitude = Number(req.body?.longitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return res.status(400).json({ error: 'Valid latitude and longitude are required' });
  }

  const ride = await loadRide(req.params.id);
  if (!ride) return res.status(404).json({ error: 'Ride not found' });
  if (ride.driver_id !== req.user.id) return res.status(403).json({ error: 'This ride is not assigned to you' });
  if (!['accepted', 'in_progress'].includes(ride.status)) {
    return res.status(409).json({ error: 'Location is only shared during an active ride' });
  }

  const updatedAt = new Date().toISOString();
  await dbRun(
    'UPDATE rides SET last_lat = ?, last_lng = ?, last_location_at = ? WHERE id = ?',
    [latitude, longitude, updatedAt, ride.id],
  );

  const location = { lat: latitude, lng: longitude, updatedAt };
  io.to(`ride_${ride.id}`).emit('location_update', { rideId: ride.id, location });
  return res.json({ message: 'Location broadcast', location });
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
     WHERE driver_id = ? AND status = 'completed' AND date(completed_at) = date('now')`,
    [driver.id],
  );

  return res.json({
    driver: {
      id: driver.id,
      name: driver.name,
      phone: driver.phone,
      city: driver.city,
      vehicle_info: driver.vehicle_info,
      verified: Boolean(driver.verified),
    },
    activeRide: serializeRide(active, { includePhone: true }),
    completedToday: today?.completed || 0,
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

async function start(port = PORT) {
  await initDb();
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
  await new Promise((resolve) => db.close(resolve));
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
  db,
  start,
  close,
  CITIES,
  normalizePhone,
  isValidPhone,
  estimateFare,
  hashToken,
};
