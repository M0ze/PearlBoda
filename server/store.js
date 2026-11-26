/**
 * PearlBoda data store.
 *
 * One interface, two backends:
 *   - SQLite  (default, local dev + single-instance pilot, zero setup)
 *   - Postgres (set DATABASE_URL; used on Vercel / Supabase / any managed PG)
 *
 * Keeping the SQL in one place is what lets the same Express app run on a
 * laptop with a file and on Vercel with a connection pool.
 */
const fs = require('node:fs');
const path = require('node:path');

const backend = process.env.DATABASE_URL ? 'postgres' : 'sqlite';
const dbFile = process.env.DATABASE_PATH || path.join(__dirname, 'db', 'rides.db');

let sqlite = null;
let pool = null;

if (backend === 'sqlite') {
  // Loaded lazily so a Postgres-only deploy does not need a native module.
  if (dbFile !== ':memory:') fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  sqlite = new (require('sqlite3').verbose().Database)(dbFile);
} else {
  const { Pool, types } = require('pg');
  // BIGINT ids must be numbers: JWTs, Socket.IO rooms and the frontend all
  // compare them with ===. node-postgres returns int8 as a string by default.
  types.setTypeParser(20, (value) => Number.parseInt(value, 10));
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.DATABASE_POOL_MAX || 5),
    idleTimeoutMillis: 20000,
    connectionTimeoutMillis: 8000,
    ssl: process.env.DATABASE_SSL === 'false' ? undefined : { rejectUnauthorized: false },
  });
  pool.on('error', (error) => console.error('Idle Postgres client error:', error.message));
}

const SQL = {
  now: backend === 'postgres' ? 'NOW()' : "datetime('now')",
  minutesAgo: (n) => backend === 'postgres'
    ? `NOW() - INTERVAL '${Number(n)} minutes'`
    : `datetime('now', '-${Number(n)} minutes')`,
  daysAgo: (n) => backend === 'postgres'
    ? `NOW() - INTERVAL '${Number(n)} days'`
    : `datetime('now', '-${Number(n)} days')`,
  dateNow: backend === 'postgres' ? 'CURRENT_DATE' : "date('now')",
};

/** node-postgres uses $1..$n; the rest of the app uses ? like sqlite3. */
function toPg(sql, params = []) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

/** Date objects from PG become ISO strings, matching what SQLite returned. */
function normalizeRow(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
  for (const key of Object.keys(row)) {
    if (row[key] instanceof Date) row[key] = row[key].toISOString();
  }
  return row;
}

function dbRun(sql, params = []) {
  if (backend === 'postgres') {
    const returning = /^\s*INSERT\b/i.test(sql) && !/\bRETURNING\b/i.test(sql);
    const query = returning ? `${toPg(sql, params)} RETURNING id` : toPg(sql, params);
    return pool.query(query, params).then((result) => ({
      lastID: returning ? result.rows?.[0]?.id ?? null : null,
      changes: result.rowCount ?? 0,
    }));
  }
  return new Promise((resolve, reject) => {
    sqlite.run(sql, params, function onRun(error) {
      if (error) return reject(error);
      return resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

function dbGet(sql, params = []) {
  if (backend === 'postgres') {
    return pool.query(toPg(sql, params), params).then((result) => normalizeRow(result.rows[0] ?? null));
  }
  return new Promise((resolve, reject) => {
    sqlite.get(sql, params, (error, row) => (error ? reject(error) : resolve(row)));
  });
}

function dbAll(sql, params = []) {
  if (backend === 'postgres') {
    return pool.query(toPg(sql, params), params).then((result) => result.rows.map(normalizeRow));
  }
  return new Promise((resolve, reject) => {
    sqlite.all(sql, params, (error, rows) => (error ? reject(error) : resolve(rows)));
  });
}

function dbExec(sql) {
  if (backend === 'postgres') return pool.query(sql).then(() => undefined);
  return new Promise((resolve, reject) => {
    sqlite.exec(sql, (error) => (error ? reject(error) : resolve()));
  });
}

async function ensureColumn(table, column, definition) {
  let columns;
  if (backend === 'postgres') {
    const result = await pool.query(
      'SELECT column_name AS name FROM information_schema.columns WHERE table_name = $1 AND column_name = $2',
      [table, column],
    );
    columns = result.rows;
  } else {
    columns = await dbAll(`PRAGMA table_info(${table})`);
  }
  if (!columns.some((entry) => entry.name === column)) {
    await dbExec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

const SQLITE_SCHEMA = `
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
  );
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
  );
`;

const SQLITE_UPGRADES = [
  ['users', 'verified', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'is_online', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'stage', 'TEXT'],
  ['users', 'rating', 'REAL NOT NULL DEFAULT 4.9'],
  ['users', 'total_trips', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'current_lat', 'REAL'],
  ['users', 'current_lng', 'REAL'],
  ['users', 'last_active_at', 'TEXT'],
  ['rides', 'passenger_id', 'INTEGER'],
  ['rides', 'dropoff_city', 'TEXT'],
  ['rides', 'distance_km', 'REAL'],
  ['rides', 'tracking_token_hash', 'TEXT'],
  ['rides', 'cancelled_by', 'TEXT'],
  ['rides', 'last_lat', 'REAL'],
  ['rides', 'last_lng', 'REAL'],
  ['rides', 'last_location_at', 'TEXT'],
  ['rides', 'accepted_at', 'TEXT'],
  ['rides', 'completed_at', 'TEXT'],
  ['rides', 'driver_phone', 'TEXT'],
  ['rides', 'pickup_lat', 'REAL'],
  ['rides', 'pickup_lng', 'REAL'],
  ['rides', 'dropoff_lat', 'REAL'],
  ['rides', 'dropoff_lng', 'REAL'],
  ['rides', 'rating', 'INTEGER'],
  ['rides', 'rating_comment', 'TEXT'],
  ['rides', 'pickup_notes', 'TEXT'],
  ['rides', 'pin_code', 'TEXT'],
  ['rides', 'pin_attempts', 'INTEGER NOT NULL DEFAULT 0'],
  ['rides', 'arrived_at', 'TEXT'],
  ['rides', 'started_at', 'TEXT'],
  ['rides', 'location_accuracy', 'REAL'],
  ['rides', 'location_heading', 'REAL'],
  ['rides', 'location_speed', 'REAL'],
];

const INDEXES = [
  'CREATE INDEX IF NOT EXISTS idx_rides_status ON rides(status)',
  'CREATE INDEX IF NOT EXISTS idx_rides_driver ON rides(driver_id)',
  'CREATE INDEX IF NOT EXISTS idx_rides_passenger ON rides(passenger_id)',
  'CREATE INDEX IF NOT EXISTS idx_rides_phone ON rides(phone)',
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_rides_tracking ON rides(tracking_token_hash)',
];

async function initDb() {
  if (backend === 'postgres') {
    const schema = require('./schema.postgres');
    // Two Vercel instances (or two test files) can boot at once. Use a
    // transaction-scoped lock: Neon's pooler may route each statement to a
    // different backend, so a session-level pg_advisory_lock is not safe.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(735711)');
      await client.query(schema);
      for (const [table, column, definition] of SQLITE_UPGRADES) {
        const existing = await client.query(
          'SELECT column_name FROM information_schema.columns WHERE table_name = $1 AND column_name = $2',
          [table, column],
        );
        if (!existing.rows.length) {
          try {
            await client.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
          } catch (error) {
            // Another instance may have added it between our check and ALTER.
            if (error.code !== '42701') throw error;
          }
        }
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } else {
    await dbExec('PRAGMA journal_mode = WAL');
    await dbExec('PRAGMA foreign_keys = ON');
    await dbExec(SQLITE_SCHEMA);
    for (const [table, column, definition] of SQLITE_UPGRADES) {
      await ensureColumn(table, column, definition);
    }
    for (const statement of INDEXES) await dbExec(statement);
  }
}

async function close() {
  if (backend === 'postgres') await pool.end();
  else await new Promise((resolve) => sqlite.close(resolve));
}

module.exports = {
  backend,
  dbFile,
  pool,
  SQL,
  dbRun,
  dbGet,
  dbAll,
  dbExec,
  initDb,
  close,
  normalizeRow,
};
