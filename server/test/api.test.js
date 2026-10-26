process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-secret-that-is-long-enough-1234567890';
process.env.DATABASE_PATH = require('path').join(
  require('os').tmpdir(),
  `pearlboda-test-${process.pid}-${Date.now()}.db`,
);

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { after, before, describe, it } = require('node:test');
const { io: createClient } = require('socket.io-client');

const { start, close, normalizePhone } = require('../server');

let baseUrl;
let port;

before(async () => {
  port = await start(0);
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
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, body: data };
}

let phoneCounter = 0;
function uniquePhone() {
  phoneCounter += 1;
  return `0772${String(100000 + phoneCounter).padStart(6, '0')}`;
}

async function registerUser({ role = 'passenger', name = 'Test User', phone = uniquePhone(), password = 'correct-horse' } = {}) {
  const result = await api('/api/auth/register', {
    method: 'POST',
    body: { name, phone, password, role },
  });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  const login = await api('/api/auth/login', { method: 'POST', body: { phone, password } });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return { phone, password, token: login.body.token, id: login.body.userId, role: login.body.role };
}

async function createRide(overrides = {}) {
  const result = await api('/api/rides', {
    method: 'POST',
    body: {
      passenger_name: 'Nakato Sarah',
      phone: uniquePhone(),
      pickup_city: 'Kampala',
      pickup_location: 'Shell Kabalagala',
      dropoff_city: 'Kampala',
      dropoff_location: 'Acacia Mall',
      ride_time: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      ...overrides,
    },
  });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  return result.body;
}

function connectSocket(auth) {
  return new Promise((resolve, reject) => {
    const socket = createClient(`http://127.0.0.1:${port}`, {
      auth,
      transports: ['websocket'],
      reconnection: false,
      timeout: 3000,
    });
    const timer = setTimeout(() => reject(new Error('socket connect timeout')), 4000);
    socket.on('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.on('connect_error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function joinRide(socket, rideId) {
  return new Promise((resolve) => {
    socket.emit('join_ride', { rideId }, resolve);
  });
}

describe('phone normalisation', () => {
  it('accepts the formats Ugandans actually type', () => {
    for (const input of ['0772 123 456', '0772123456', '+256 772 123 456', '256772123456', '772123456']) {
      assert.equal(normalizePhone(input), '+256772123456', input);
    }
  });

  it('does not accept landlines or short numbers as mobile', () => {
    assert.equal(normalizePhone('041 234 567'), '+25641234567');
  });
});

describe('auth', () => {
  it('reports health', async () => {
    const result = await api('/api/health');
    assert.equal(result.status, 200);
    assert.equal(result.body.status, 'ok');
  });

  it('registers and logs in with a local-format phone number', async () => {
    const phone = uniquePhone();
    const local = `0${phone.slice(1)}`;
    const register = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'Nakato', phone: local, password: 'correct-horse', role: 'passenger' },
    });
    assert.equal(register.status, 201);

    const login = await api('/api/auth/login', {
      method: 'POST',
      body: { phone: `+256${local.slice(1)}`, password: 'correct-horse' },
    });
    assert.equal(login.status, 200);

    const me = await api('/api/auth/me', { token: login.body.token });
    assert.equal(me.body.phone, normalizePhone(local));
  });

  it('rejects short passwords and invalid numbers', async () => {
    const shortPassword = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'A', phone: uniquePhone(), password: 'short', role: 'passenger' },
    });
    assert.equal(shortPassword.status, 400);

    const badPhone = await api('/api/auth/register', {
      method: 'POST',
      body: { name: 'A', phone: '12345', password: 'correct-horse', role: 'passenger' },
    });
    assert.equal(badPhone.status, 400);
  });

  it('does not reveal whether a phone exists on bad login', async () => {
    const result = await api('/api/auth/login', {
      method: 'POST',
      body: { phone: uniquePhone(), password: 'wrong-password' },
    });
    assert.equal(result.status, 401);
    assert.match(result.body.error, /incorrect/i);
  });
});

describe('ride privacy', () => {
  it('creates a guest ride and returns a tracking token', async () => {
    const created = await createRide();
    assert.ok(created.trackingToken.length >= 20);
    assert.equal(created.ride.status, 'pending');
  });

  it('hides a ride from anonymous callers', async () => {
    const created = await createRide();
    const anonymous = await api(`/api/rides/${created.ride.id}`);
    assert.equal(anonymous.status, 403);

    const wrongToken = await api(`/api/rides/${created.ride.id}?token=not-the-real-token`);
    assert.equal(wrongToken.status, 403);
  });

  it('lets the tracking token read that ride and nothing else', async () => {
    const one = await createRide();
    const two = await createRide();

    const ok = await api(`/api/rides/${one.ride.id}?token=${one.trackingToken}`);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.ride.id, one.ride.id);

    const other = await api(`/api/rides/${two.ride.id}?token=${one.trackingToken}`);
    assert.equal(other.status, 403);
  });

  it('never exposes the phone number in the public tracking view of a pending ride', async () => {
    const created = await createRide();
    const driver = await registerUser({ role: 'driver', name: 'Musa Rider' });
    const view = await api(`/api/rides/${created.ride.id}`, { token: driver.token });
    assert.equal(view.status, 200);
    assert.equal(view.body.ride.phone, undefined);
    assert.equal(view.body.ride.passenger_name, 'Nakato');
  });

  it('requires authentication to list rides', async () => {
    const result = await api('/api/rides');
    assert.equal(result.status, 401);
  });
});

describe('socket authorisation', () => {
  it('rejects a socket with no credentials', async () => {
    await assert.rejects(() => connectSocket({}), /unauthorized/);
  });

  it('rejects a socket with a forged token', async () => {
    await assert.rejects(() => connectSocket({ token: 'not.a.jwt' }), /unauthorized/);
  });

  it('lets a guest join only the ride their tracking token belongs to', async () => {
    const mine = await createRide();
    const other = await createRide();
    const socket = await connectSocket({ rideToken: mine.trackingToken });

    const own = await joinRide(socket, mine.ride.id);
    assert.equal(own.ok, true);

    const notOwn = await joinRide(socket, other.ride.id);
    assert.equal(notOwn.error, 'forbidden');
    socket.disconnect();
  });

  it('does not let a passenger subscribe to someone else\'s ride', async () => {
    const passenger = await registerUser({ role: 'passenger' });
    const created = await createRide();
    const socket = await connectSocket({ token: passenger.token });

    const result = await joinRide(socket, created.ride.id);
    assert.equal(result.error, 'forbidden');
    socket.disconnect();
  });

  it('only delivers new ride requests to authenticated drivers', async () => {
    const driver = await registerUser({ role: 'driver' });
    const socket = await connectSocket({ token: driver.token });
    const received = new Promise((resolve) => socket.once('ride_created', resolve));

    const created = await createRide();
    const event = await received;

    assert.equal(event.id, created.ride.id);
    assert.equal(event.phone, undefined, 'driver queue must not leak phone numbers');
    socket.disconnect();
  });
});

describe('driver lifecycle', () => {
  it('accepts a ride and then refuses a second concurrent ride', async () => {
    const driver = await registerUser({ role: 'driver', name: 'Musa Rider' });
    const first = await createRide();
    const second = await createRide();

    const accepted = await api(`/api/rides/${first.ride.id}/accept`, {
      method: 'POST',
      token: driver.token,
    });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.ride.phone !== undefined, true, 'assigned driver needs the number to call');
    assert.match(accepted.body.ride.driver_phone, /^\+2567/, 'passenger needs the rider number to call');

    const busy = await api(`/api/rides/${second.ride.id}/accept`, {
      method: 'POST',
      token: driver.token,
    });
    assert.equal(busy.status, 409);
  });

  it('refuses an already-taken ride', async () => {
    const driverA = await registerUser({ role: 'driver' });
    const driverB = await registerUser({ role: 'driver' });
    const created = await createRide();

    const first = await api(`/api/rides/${created.ride.id}/accept`, { method: 'POST', token: driverA.token });
    assert.equal(first.status, 200);

    const second = await api(`/api/rides/${created.ride.id}/accept`, { method: 'POST', token: driverB.token });
    assert.equal(second.status, 409);
  });

  it('enforces the status state machine', async () => {
    const driver = await registerUser({ role: 'driver' });
    const created = await createRide();
    await api(`/api/rides/${created.ride.id}/accept`, { method: 'POST', token: driver.token });

    const skip = await api(`/api/rides/${created.ride.id}/status`, {
      method: 'PATCH',
      token: driver.token,
      body: { status: 'completed' },
    });
    assert.equal(skip.status, 200);

    const backwards = await api(`/api/rides/${created.ride.id}/status`, {
      method: 'PATCH',
      token: driver.token,
      body: { status: 'in_progress' },
    });
    assert.equal(backwards.status, 409);

    const invalid = await api(`/api/rides/${created.ride.id}/status`, {
      method: 'PATCH',
      token: driver.token,
      body: { status: 'pending' },
    });
    assert.equal(invalid.status, 409);
  });

  it('refuses to let another driver change the status', async () => {
    const driverA = await registerUser({ role: 'driver' });
    const driverB = await registerUser({ role: 'driver' });
    const created = await createRide();
    await api(`/api/rides/${created.ride.id}/accept`, { method: 'POST', token: driverA.token });

    const meddle = await api(`/api/rides/${created.ride.id}/status`, {
      method: 'PATCH',
      token: driverB.token,
      body: { status: 'completed' },
    });
    assert.equal(meddle.status, 403);
  });

  it('shows the driver queue without phone numbers', async () => {
    const driver = await registerUser({ role: 'driver' });
    await createRide();
    const queue = await api('/api/rides', { token: driver.token });
    assert.equal(queue.status, 200);
    assert.ok(queue.body.length > 0);
    for (const ride of queue.body) {
      assert.equal(ride.phone, undefined);
      assert.equal(ride.tracking_token_hash, undefined);
    }
  });
});

describe('cancellation and location', () => {
  it('lets a guest cancel with the tracking token', async () => {
    const created = await createRide();
    const cancelled = await api(`/api/rides/${created.ride.id}/cancel?token=${created.trackingToken}`, {
      method: 'POST',
    });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.ride.status, 'cancelled');

    const again = await api(`/api/rides/${created.ride.id}/cancel?token=${created.trackingToken}`, {
      method: 'POST',
    });
    assert.equal(again.status, 409);
  });

  it('refuses cancellation from a stranger', async () => {
    const created = await createRide();
    const stranger = await registerUser({ role: 'passenger' });
    const result = await api(`/api/rides/${created.ride.id}/cancel`, {
      method: 'POST',
      token: stranger.token,
    });
    assert.equal(result.status, 403);
  });

  it('stores and returns the last known driver location', async () => {
    const driver = await registerUser({ role: 'driver' });
    const created = await createRide();
    await api(`/api/rides/${created.ride.id}/accept`, { method: 'POST', token: driver.token });

    const sent = await api(`/api/rides/${created.ride.id}/location`, {
      method: 'POST',
      token: driver.token,
      body: { latitude: 0.3136, longitude: 32.5811 },
    });
    assert.equal(sent.status, 200);

    const view = await api(`/api/rides/${created.ride.id}?token=${created.trackingToken}`);
    assert.equal(view.body.ride.last_location.lat, 0.3136);
    assert.ok(Number.isInteger(view.body.ride.last_location.ageSeconds));
  });

  it('rejects location updates from a driver who is not assigned', async () => {
    const driverA = await registerUser({ role: 'driver' });
    const driverB = await registerUser({ role: 'driver' });
    const created = await createRide();
    await api(`/api/rides/${created.ride.id}/accept`, { method: 'POST', token: driverA.token });

    const spoof = await api(`/api/rides/${created.ride.id}/location`, {
      method: 'POST',
      token: driverB.token,
      body: { latitude: 0.3, longitude: 32.5 },
    });
    assert.equal(spoof.status, 403);
  });

  it('rejects out-of-range coordinates', async () => {
    const driver = await registerUser({ role: 'driver' });
    const created = await createRide();
    await api(`/api/rides/${created.ride.id}/accept`, { method: 'POST', token: driver.token });

    const result = await api(`/api/rides/${created.ride.id}/location`, {
      method: 'POST',
      token: driver.token,
      body: { latitude: 99, longitude: 200 },
    });
    assert.equal(result.status, 400);
  });
});
