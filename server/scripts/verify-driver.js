#!/usr/bin/env node
/**
 * Mark a rider as verified after you have checked their ID, PSV licence and plate.
 *
 *   cd server
 *   npm run verify -- 0772 123 456
 *
 * Use this with REQUIRE_VERIFIED_DRIVERS=true to stop unverified accounts from
 * accepting rides.
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });

const path = require('path');
const sqlite3 = require('sqlite3').verbose();

const dbFile = process.env.DATABASE_PATH || path.join(__dirname, '..', 'db', 'rides.db');
const raw = process.argv.slice(2).join(' ').trim();

if (!raw) {
  console.error('Usage: npm run verify -- 0772 123 456');
  process.exit(1);
}

const digits = raw.replace(/\D/g, '');
const phone = digits.startsWith('256')
  ? `+${digits}`
  : digits.startsWith('0')
    ? `+256${digits.slice(1)}`
    : digits.length === 9
      ? `+256${digits}`
      : `+${digits}`;

if (!/^\+2567\d{8}$/.test(phone)) {
  console.error(`"${raw}" is not a Ugandan mobile number.`);
  process.exit(1);
}

const db = new sqlite3.Database(dbFile, (error) => {
  if (error) {
    console.error(`Could not open ${dbFile}: ${error.message}`);
    process.exit(1);
  }
});

db.run(
  "UPDATE users SET verified = 1 WHERE phone = ? AND role = 'driver'",
  [phone],
  function onUpdate(error) {
    if (error) {
      console.error(`Could not verify ${phone}: ${error.message}`);
      db.close();
      process.exit(1);
    }
    if (!this.changes) {
      console.error(`No rider account found for ${phone}.`);
      db.close();
      process.exit(1);
    }
    console.log(`Verified rider ${phone}.`);
    db.close();
  },
);
