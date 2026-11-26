# 🏍️ PearlBoda

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
[![Status: pilot](https://img.shields.io/badge/Status-pilot-orange)](#status)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-green)](https://nodejs.org/)

**An open-source boda boda network for Uganda where riders keep the whole fare.**

Live pilot: **https://pearlboda.vercel.app** (Vite PWA + Vercel Fluid API + Neon Postgres).

PearlBoda connects passengers with independent riders in Kampala, Hoima and Fort Portal
without taking a commission. It runs as an installable web app (PWA) and as a small,
self-hostable API — so a stage, SACCO or city can run its own dispatch instead of renting
one from a platform that charges riders per trip.

> **Pilot software, not a licensed transport operator.** PearlBoda is a coordination tool.
> Fares are paid directly between passenger and rider. Read [Status](#status) and
> [Safety and privacy](#safety-and-privacy) before using it with real passengers.

---

## Status

What is implemented and verified today:

| Area | Working now |
| --- | --- |
| Passenger | Book by city + landmark + map pin + note, live ride status with ETA, meeting PIN, arrival alert, cancel, share-trip link, call the assigned rider |
| Rider | Account sign-up/sign-in, live request queue over WebSockets, accept (one active ride at a time), pickup notes + distance/ETA, navigate, "I'm at the pickup", PIN start, complete/cancel, GPS sharing |
| Realtime | Authenticated Socket.IO rooms; server decides which rides a socket may watch; 8-second GPS pings with accuracy and staleness |
| Privacy | Passenger numbers are not broadcast to the rider queue; riders see them only after accepting |
| PWA | Installable on Android/desktop, offline app shell, manifest + icons + service worker |
| Maps | Leaflet + OpenStreetMap with real streets, pins and route preview — no API key or billing |
| Ops | Rate limiting, security headers, health check, 38 API/socket tests, Netlify config |

Deliberately **not** built yet:

- Push notifications when the app is closed (arrival is in-app + vibration today)
- Background GPS: the rider's tab must stay open; wake lock helps, a native app would not need it
- SOS dispatch to a responder, payments (cash is direct), Luganda UI
- Rider identity verification workflow (accounts are marked `Verification pending`)
- Postgres (SQLite is used for development and a single-instance pilot)
- Admin moderation tools

---

## How riders and passengers find each other

The hard part of a boda ride is not the route — it is the last 200 metres ("I'm at the
fuel station, where are you?"). PearlBoda treats locating as a handshake, not a dot on a
map.

**Passenger**

- Pickup is a **landmark plus a pin**, and a note in the passenger's own words ("blue gate
  behind the stage"). GPS is one tap away and the app names the nearest stage, so the
  pickup reads like a Ugandan would say it.
- Accuracy is shown (`±18 m`). A pin without a landmark is a guess, so both are captured.
- Once a rider accepts, the passenger sees **live distance and ETA** to the pickup, then to
  the destination during the trip. If the GPS stops, the app says "last seen 1m ago" and
  offers a call — it never pretends a stale dot is live.
- A **4-digit meeting PIN** appears on the passenger's screen. Reading it to the rider is
  what starts the trip, so the right passenger gets on the right boda.
- When the rider taps "I'm at the pickup", the passenger gets an in-app banner, a vibration
  and a changed tab title, plus a WhatsApp button that sends the exact spot.

**Rider**

- The request queue shows a **250 m area**, the first name and the landmark — not a
  stranger's exact gate, phone number or notes.
- After accepting, the rider gets the exact pin, the note, distance/ETA, and one-tap
  **Navigation** to the pickup (handed to Google Maps: nobody should read a web map while
  riding). They can mark **"I'm at the pickup"** and then enter the passenger's PIN.
- While assigned, the rider's position is sent every 8 seconds with accuracy, and a
  **screen wake lock** is requested so a locked phone does not silently stop the GPS.
- Going online asks for one fix, so "3 riders nearby" means three real riders, never
  invented ones.

**Privacy rules**

- Exact pickup, notes and phone number are withheld until a rider accepts.
- Tracking tokens are capability URLs; the rider queue never sees them.
- A PIN is never returned to the rider's API responses; they have to be told it.
- Location is shared only during `accepted` / `in_progress`.

**Known limits**

- A PWA cannot track GPS with the screen off. Wake lock mitigates it; if the rider locks
  their phone, the passenger sees "last seen" and a call button.
- Push notifications when the app is fully closed are not implemented yet.
- Tiles come from OpenStreetMap's public tile server — fine for a pilot, move to MapTiler
  or self-hosted tiles before scale.

## Architecture

```
src/                 React 19 + TypeScript + Vite passenger/rider PWA
  components/        Find-a-boda, RiderFinder, dashboards, live map, ride tracker
  hooks/             useRideTracking (polling + Socket.IO)
  lib/               API client, phone normalisation, formatting, socket factory
server/              Express 4 + Socket.IO + SQLite API
  server.js          routes, auth, rate limits, ride state machine
  test/              node:test API + socket authorisation tests
public/              PWA icons and favicon
legacy/              archived pre-React version (kept for reference, not built)
```

- **Map:** Leaflet + OpenStreetMap tiles (free, no key). Turn-by-turn is handed to Google
  Maps via deep links.
- **Frontend:** Vercel (Vite build, SPA rewrites) or Netlify static.
- **API:** `api/index.js` on Vercel Fluid compute (REST + Socket.IO), or any Node 20+ host.
- **Database:** Postgres via `DATABASE_URL` in production; SQLite for local dev only.

In development Vite proxies `/api` and `/socket.io` to `localhost:3000`, so no CORS or
environment variables are needed.

---

## Quick start

Requirements: Node.js 20+, npm 9+.

```bash
git clone https://github.com/M0ze/PearlBoda.git
cd PearlBoda
npm install
cp .env.example .env

npm run dev          # frontend on http://localhost:5173
```

In a second terminal:

```bash
cd server
npm install
cp .env.example .env
npm start            # API on http://localhost:3000
```

Create a rider account at `/#/rider`, then book a ride on the landing page and accept it
from the rider dashboard in another browser tab or on your phone.

### Environment

Frontend (`.env`):

| Variable | Purpose |
| --- | --- |
| `VITE_API_URL` | API origin. Leave empty for the dev proxy; set it for a Netlify deploy. |

API (`server/.env`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | API port |
| `NODE_ENV` | `development` | `production` enforces the JWT secret rule |
| `JWT_SECRET` | — | **Required in production**, 32+ characters (`openssl rand -base64 48`) |
| `CORS_ORIGIN` | localhost dev origins | Comma-separated frontend origins |
| `DATABASE_PATH` | `server/db/rides.db` | SQLite file (local only) |
| `DATABASE_URL` | — | Postgres connection string; switches the API to Postgres |
| `SOCKET_PATH` | `/socket.io` | Socket.IO path; use `/api/socket.io` on Vercel |
| `ROUTING_URL` | public OSRM demo | Self-hosted OSRM base URL for road distances |
| `SEED_DEMO_DATA` | unset | Set `true` only if you deliberately want demo accounts in production |
| `FARE_BASE`, `FARE_PER_KM` | `2500`, `1200` | Fare estimate formula in UGX |
| `REQUIRE_VERIFIED_DRIVERS` | `false` | Set `true` once you have manually verified riders |

Never commit `.env` files. `JWT_SECRET` or the database being absent is a configuration
error the API refuses to start with in production.

### Verifying a rider

Check their national ID, PSV licence and plate in person, then mark the account verified:

```bash
cd server
npm run verify -- 0772 123 456
```

With `REQUIRE_VERIFIED_DRIVERS=true`, unverified accounts can sign in and see the queue but
cannot accept a ride.

---

## Deploying (Vercel + Postgres)

The full analysis, env var list and rollout phases are in
[docs/VERCEL-DEPLOYMENT.md](./docs/VERCEL-DEPLOYMENT.md). Short version:

1. Create a Postgres database (Supabase works on the free tier). Run
   [`server/schema.postgres.sql`](./server/schema.postgres.sql) in its SQL editor.
2. Import `M0ze/PearlBoda` into Vercel. `vercel.json` sets the Vite build, SPA
   rewrites, headers and a 300 s function duration.
3. Set `DATABASE_URL`, `JWT_SECRET` (32+ chars), `CORS_ORIGIN` (exact site
   origin), `SOCKET_PATH=/api/socket.io`. Do **not** set `SEED_DEMO_DATA`.
4. `curl https://<your-domain>/api/health` should return `{"status":"ok"}`.
   Book a ride, accept it as a rider, share the PIN, complete it.

Vercel Functions now support WebSockets on all plans (Fluid compute), so the
REST API and Socket.IO both run from `api/index.js`. The Socket.IO Postgres
adapter relays room events between instances, and clients rejoin their ride
room after Vercel closes a socket at max duration.

SQLite is still the zero-setup local backend (`npm --prefix server start`) and
for single-instance pilots with a persistent disk. It is not used on Vercel —
the serverless filesystem is ephemeral and `api/index.js` refuses to boot
without `DATABASE_URL`.

An alternative for a self-hosted pilot remains: frontend on Netlify/Vercel,
API on any Node 20+ host with a persistent volume (Fly.io, small VPS). The
old "Vercel cannot run this API" warning was correct for pre-2026 Vercel but
is no longer true.

---

## Testing

```bash
npm run build                 # type-check + production build
npm run lint                  # oxlint

cd server && npm test         # 38 API + socket + locate tests
```

The suite covers phone normalisation, auth, ride privacy (including token scoping and
enumeration), socket authorisation, the one-active-ride rule, accept races, the status
state machine, cancellation, location authorisation, GPS accuracy/staleness, the PIN
handshake, arrival, and that the rider queue never receives pins, notes or exact gates.

---

## Security model

- **Socket.IO is authenticated during the handshake.** A socket presents either an account
  JWT or the single ride's tracking token. The server, not the client, decides which rooms
  it joins. An anonymous browser receives nothing.
- **Rides are not enumerable.** `GET /api/rides/:id` requires ownership, assignment, or the
  ride's unguessable tracking token. Guest tracking links are capability URLs.
- **Tracking tokens are stored hashed** (SHA-256), so a database leak does not hand over
  live ride links.
- **Phone numbers are scoped.** The rider queue sees a first name and landmarks, never a
  number. The passenger sees the rider's number only after acceptance.
- **The pickup is approximate until accepted.** Queued requests carry a 250 m area, not the
  exact gate; notes are withheld until a rider claims the ride.
- **Starting a trip requires the passenger's PIN.** Five wrong attempts lock the attempt and
  the rider must ask the passenger again.
- **Rate limits** on auth, ride creation and location updates; per-phone throttle on guest
  bookings.
- **Passwords** are bcrypt-hashed (cost 12) and capped at 72 bytes; login errors do not
  reveal whether a phone number exists.
- **HTTP hardening:** helmet, CORS allowlist, 16KB JSON limit, `no-store` on API responses,
  graceful shutdown.

Known limitations: rate limits are in-memory (per instance); JWTs cannot be revoked before
they expire (7 days); there is no OTP, so a phone number is not proven to belong to the
account holder; driver verification is manual.

---

## API surface

| Method | Endpoint | Access |
| --- | --- | --- |
| `GET` | `/api/health` | Public |
| `GET` | `/api/cities` | Public (Kampala, Hoima, Fort Portal + coordinates) |
| `GET` | `/api/contact` | Public |
| `POST` | `/api/auth/register` | Public |
| `POST` | `/api/auth/login` | Public |
| `GET` | `/api/auth/me` | Account |
| `POST` | `/api/rides` | Public (guest) or account |
| `GET` | `/api/rides` | Account (own rides / rider queue) |
| `GET` | `/api/rides/:id` | Owner, assigned rider, or `?token=` |
| `GET` | `/api/rides/track/:token` | Tracking token |
| `POST` | `/api/rides/:id/accept` | Rider |
| `PATCH` | `/api/rides/:id/status` | Assigned rider |
| `POST` | `/api/rides/:id/cancel` | Passenger (token/account) or assigned rider |
| `POST` | `/api/rides/:id/location` | Assigned rider, active ride only |
| `GET` | `/api/driver/me` | Rider |
| `POST` | `/api/fare-estimate` | Public |

Socket events: `ride_created` (rider queue), `ride_taken`, `ride_cancelled`, `ride_accepted`,
`ride_status`, `location_update`. Join with `join_ride` and a ride the socket is allowed to
see.

---

## Safety and privacy

PearlBoda stores phone numbers, names, landmarks and (during a ride) the rider's GPS
position. That is personal data. Before a public launch in Uganda, plan for the **Data
Protection and Privacy Act, 2019**: a privacy policy, explicit consent at sign-up or
booking, a lawful basis, data-subject access/deletion, breach handling, and registration
with the Personal Data Protection Office as a data collector/processor. Confirm current
requirements with PDPO/NITA-U and local counsel.

Operational basics that are not code and matter more than the code:

- Verify riders in person (NIN, PSV licence, plate) before the pilot expands, then set
  `REQUIRE_VERIFIED_DRIVERS=true`.
- Agree what happens on an incident: who responds, how it is recorded, who talks to the
  passenger.
- Publish terms, a privacy policy and a real support number before the first paid ride.
- Do not handle passenger money. Cash direct, or mobile money straight to the rider's
  wallet — holding funds can pull you into payment-service licensing.

---

## Roadmap

- [ ] Map picker (Leaflet + OpenStreetMap) and landmark autocomplete
- [x] Postgres + migrations for multi-instance deploys (see docs/VERCEL-DEPLOYMENT.md)
- [ ] Rider verification workflow and job for pending riders
- [ ] Ride PIN at start, SOS, live trip sharing with a trusted contact
- [ ] Push notifications and offline request queue
- [ ] Luganda / English toggle
- [ ] Passenger ride history and receipts
- [ ] Delivery (parcel) mode

---

## Contributing

Open an issue with reproduction steps, or a short proposal for a feature. Keep changes
focused, document API changes, and run `npm run build`, `npm run lint` and `cd server &&
npm test` before opening a pull request.

The `legacy/` directory is the pre-React version and is not part of the build. Do not update
it unless you are deliberately restoring it.

## Contact

- WhatsApp / phone: [+256 764 625 700](https://wa.me/256764625700)
- Email: [mugaggamozes@gmail.com](mailto:mugaggamozes@gmail.com)

## License

MIT — see [LICENSE](./LICENSE).
