process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-secret-that-is-long-enough-1234567890';
process.env.DATABASE_PATH = require('path').join(
  require('os').tmpdir(),
  `pearlboda-locate-${process.pid}-${Date.now()}.db`,
);

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { after, before, describe, it } = require('node:test');

const { start, close } = require('../server');

let baseUrl;
let driverToken;
let passengerToken;
let ride;
let trackingToken;
let pin;

before(async () => {
  const port = await start(0);
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  await close();
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(`${process.env.DATABASE_PATH}${suffix}`);
    } catch {
      /* already gone */
    }
  }
});

async function api(path, { method = 'GET', body, token } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

async function login(phone, password) {
  const result = await api('/api/auth/login', { method: 'POST', body: { phone, password } });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return result.body.token;
}

const DRIVER_PHONE = '0782555111';
const DRIVER_PASSWORD = 'rider-pass-123';
const PASSENGER_PHONE = '0772555222';
const PASSENGER_PASSWORD = 'rider-pass-123';

// Rider starts near Kabalagala; passenger pin is ~600 m away at the stage.
const DRIVER_POINT = { lat: 0.2985, lng: 32.5945 };
const PICKUP_POINT = { lat: 0.3015, lng: 32.5975 };
const DROPOFF_POINT = { lat: 0.3344, lng: 32.5878 };

describe('locate each other', () => {
  it('creates a rider and a passenger', async () => {
    const rider = await api('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Musa Kiggundu',
        phone: DRIVER_PHONE,
        password: DRIVER_PASSWORD,
        role: 'driver',
        city: 'Kampala',
        vehicle_info: 'Bajaj Boxer · UEX 123A',
      },
    });
    assert.equal(rider.status, 201, JSON.stringify(rider.body));

    const passenger = await api('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Nakato Sarah',
        phone: PASSENGER_PHONE,
        password: PASSENGER_PASSWORD,
        role: 'passenger',
      },
    });
    assert.equal(passenger.status, 201, JSON.stringify(passenger.body));

    driverToken = await login(DRIVER_PHONE, DRIVER_PASSWORD);
    passengerToken = await login(PASSENGER_PHONE, PASSENGER_PASSWORD);
  });

  it('does not invent riders when nobody is online', async () => {
    const nearby = await api('/api/riders/nearby?city=Kampala&lat=0.3015&lng=32.5975');
    assert.equal(nearby.status, 200);
    assert.equal(nearby.body.online_count, 0);
    assert.deepEqual(nearby.body.riders, []);
  });

  it('lists a rider who is genuinely online, with a real distance', async () => {
    const online = await api('/api/driver/status', {
      method: 'PATCH',
      token: driverToken,
      body: { is_online: true, ...DRIVER_POINT, stage: 'Kabalagala Stage' },
    });
    assert.equal(online.status, 200, JSON.stringify(online.body));

    const nearby = await api(`/api/riders/nearby?city=Kampala&lat=${PICKUP_POINT.lat}&lng=${PICKUP_POINT.lng}`);
    assert.equal(nearby.body.online_count, 1);
    const first = nearby.body.riders[0];
    assert.equal(first.name, 'Musa Kiggundu');
    assert.equal(first.rating, null, 'a new rider must not be given an invented 4.9 rating');
    assert.ok(first.distance_km > 0 && first.distance_km < 2, `distance was ${first.distance_km}`);
    assert.ok(first.eta_minutes >= 1);
    assert.equal(first.stage, 'Kabalagala Stage');
  });

  it('books with a pin at a landmark and remembers pickup notes', async () => {
    const created = await api('/api/rides', {
      method: 'POST',
      token: passengerToken,
      body: {
        pickup_city: 'Kampala',
        pickup_location: 'Shell Kabalagala Stage',
        pickup_notes: 'Blue gate behind the stage, next to the chapati stand',
        pickup_lat: PICKUP_POINT.lat,
        pickup_lng: PICKUP_POINT.lng,
        dropoff_city: 'Kampala',
        dropoff_location: 'Acacia Mall, Kisementi',
        dropoff_lat: DROPOFF_POINT.lat,
        dropoff_lng: DROPOFF_POINT.lng,
        ride_time: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    ride = created.body.ride;
    trackingToken = created.body.trackingToken;
    pin = ride.pin_code;

    assert.match(pin, /^\d{4}$/);
    assert.equal(ride.pickup_notes, 'Blue gate behind the stage, next to the chapati stand');
    assert.ok(ride.distance_km > 0, 'server should derive distance from the two pins');
  });

  it('keeps the pin, notes and exact gate out of the rider queue', async () => {
    const queue = await api('/api/rides', { token: driverToken });
    assert.equal(queue.status, 200);
    const queued = queue.body.find((entry) => entry.id === ride.id);
    assert.ok(queued, 'ride should be in the queue');
    assert.equal(queued.pin_code, undefined);
    assert.equal(queued.pickup_notes, undefined);
    assert.equal(queued.pickup_lat, undefined, 'exact pickup must not be broadcast before acceptance');
    assert.equal(queued.pickup_approx.radius_m, 250);
  });

  it('gives the passenger the pin, and only the passenger', async () => {
    const asPassenger = await api(`/api/rides/${ride.id}`, { token: passengerToken });
    assert.equal(asPassenger.status, 200);
    assert.equal(asPassenger.body.ride.pin_code, pin);

    const asDriver = await api(`/api/rides/${ride.id}`, { token: driverToken });
    assert.equal(asDriver.status, 200);
    assert.equal(asDriver.body.ride.pin_code, undefined, 'rider must type the pin, not read it');
    assert.equal(asDriver.body.ride.pickup_notes, undefined, 'notes appear only after accepting');

    const byToken = await api(`/api/rides/track/${trackingToken}`);
    assert.equal(byToken.body.ride.pin_code, pin);
  });

  it('gives the accepted rider the exact pickup, notes and an ETA', async () => {
    const accepted = await api(`/api/rides/${ride.id}/accept`, { method: 'POST', token: driverToken });
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
    const view = accepted.body.ride;

    assert.equal(view.pickup_notes, 'Blue gate behind the stage, next to the chapati stand');
    assert.equal(view.pickup_lat, PICKUP_POINT.lat);
    assert.equal(view.pin_code, undefined);
    assert.ok(view.last_location, 'rider position should be seeded at accept');
    assert.ok(view.pickup_distance_km > 0, 'passenger should see how far away the rider is');
    assert.ok(view.pickup_eta_minutes >= 1);
  });

  it('marks arrival so the passenger knows to come out', async () => {
    const arrived = await api(`/api/rides/${ride.id}/arrive`, { method: 'POST', token: driverToken });
    assert.equal(arrived.status, 200, JSON.stringify(arrived.body));
    assert.equal(arrived.body.ride.arrived, true);
    assert.ok(arrived.body.ride.arrived_at);

    const again = await api(`/api/rides/${ride.id}/arrive`, { method: 'POST', token: driverToken });
    assert.equal(again.status, 200, 'arrival is idempotent');
  });

  it('refuses to start the trip without the pin, and with the wrong one', async () => {
    const missing = await api(`/api/rides/${ride.id}/status`, {
      method: 'PATCH',
      token: driverToken,
      body: { status: 'in_progress' },
    });
    assert.equal(missing.status, 400);

    const wrong = await api(`/api/rides/${ride.id}/status`, {
      method: 'PATCH',
      token: driverToken,
      body: { status: 'in_progress', pin: '0000' === pin ? '1111' : '0000' },
    });
    assert.equal(wrong.status, 403);
    assert.match(wrong.body.error, /Wrong PIN/i);
  });

  it('starts the trip with the pin the passenger reads out', async () => {
    const started = await api(`/api/rides/${ride.id}/status`, {
      method: 'PATCH',
      token: driverToken,
      body: { status: 'in_progress', pin },
    });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    assert.equal(started.body.ride.status, 'in_progress');
  });

  it('reports GPS accuracy and the next navigation target', async () => {
    const ping = await api(`/api/rides/${ride.id}/location`, {
      method: 'POST',
      token: driverToken,
      body: { latitude: 0.3100, longitude: 32.5900, accuracy: 18, heading: 45, speed: 6.2 },
    });
    assert.equal(ping.status, 200, JSON.stringify(ping.body));
    assert.equal(ping.body.location.accuracy, 18);
    assert.equal(ping.body.navigation.target, 'dropoff');
    assert.ok(ping.body.navigation.distance_km > 0);

    const view = await api(`/api/rides/track/${trackingToken}`);
    assert.equal(view.body.ride.last_location.accuracy, 18);
    assert.equal(view.body.ride.last_location.stale, false);
    assert.ok(view.body.ride.dropoff_distance_km > 0);
  });

  it('stops offering a rider who went offline', async () => {
    const offline = await api('/api/driver/status', {
      method: 'PATCH',
      token: driverToken,
      body: { is_online: false },
    });
    assert.equal(offline.status, 200);

    const nearby = await api('/api/riders/nearby?city=Kampala');
    assert.equal(nearby.body.online_count, 0);
  });
});
