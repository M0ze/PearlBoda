# PearlBoda — Vercel + Postgres deployment analysis

This document is the working plan for taking PearlBoda from "runs on a laptop
with SQLite" to "live on Vercel with a real database, real roads and live
rider/customer distance". It records what was verified, what was changed, what
still needs an account holder, and the ordered progression after launch.

---

## 1. Verdict (read this first)

**Yes, the whole app can run on Vercel now** — but not with SQLite and not with
the old assumptions.

Verified facts (checked 2026-11-26, links at the end):

| Claim | Evidence | Consequence for PearlBoda |
| --- | --- | --- |
| Vercel Functions support WebSockets natively on all plans (public beta Jun 22 2026; docs list GA behaviour Oct 2026). | Vercel WebSockets docs + KB | The README's old warning "Vercel cannot run this API" is wrong now. Socket.IO can be served from a Vercel Function. |
| A WebSocket connection is pinned to the instance that accepted it; a reconnect may land on another instance; all connections close at the function max duration (Hobby 300 s, Pro up to 800 s). | Vercel KB | Use WebSocket-only transport, rejoin rooms on reconnect, and keep room state in an external store. |
| Vercel says keep durable state and pub/sub in an external store. | Vercel WebSockets docs | SQLite file is unusable; Postgres + the Socket.IO Postgres adapter is the right shape. |
| PostGIS works on Supabase's free plan (enable with `create extension postgis with schema extensions;`); pgRouting is also available. | Supabase docs + community thread | Optional next step for radius/KNN queries; not needed for the first deploy. |
| Public OSRM demo returned a real driving route for Kampala: Kabalagala → Acacia Mall = 6.634 km road vs 3.788 km straight (factor 1.75). | `maps_client.py distance` against `router.project-osrm.org` | The app's hardcoded `ROAD_FACTOR = 1.35` materially under-charges and under-ETAs Kampala rides. Real road geometry must come from a router. |
| OSRM public demo is fair-use, ≤1 req/s, no SLA. | OSRM/Valhalla docs, OSM wiki | Cache aggressively, throttle, and allow `ROUTING_URL` to point at self-hosted OSRM later. |

**Blocked on you (not on code):** a Supabase/Postgres connection string, a Vercel
account linked to `M0ze/PearlBoda`, and the production env values. No credentials
were present in this environment, so nothing was deployed or provisioned.

---

## 2. What changed in this repository

Implemented and verified locally in this pass:

| Area | Change | File |
| --- | --- | --- |
| Database | Dual-backend store: SQLite locally, Postgres when `DATABASE_URL` is set. Same routes, one interface. | `server/store.js` |
| Database | Idempotent Postgres schema incl. rides, users, indexes, Socket.IO attachment table. | `server/schema.postgres.sql` + `server/schema.postgres.js` (bundled copy so Vercel's tracer cannot drop it) |
| Database | Advisory lock around DDL so two Vercel instances booting together cannot race `CREATE TABLE`. | `server/store.js` |
| Database | BIGINT ids parsed as JS numbers (node-postgres returns int8 as strings, which broke JWT ids and Socket.IO room checks). | `server/store.js` |
| Database | SQL time helpers (`NOW()`, `INTERVAL`, `CURRENT_DATE`) replace SQLite-only `datetime('now')`. | `server/server.js` |
| Security | Demo accounts (published password) are no longer seeded in production unless `SEED_DEMO_DATA=true`. | `server/server.js` |
| Realtime | `@socket.io/postgres-adapter` relays room broadcasts across Vercel instances. | `server/server.js` |
| Realtime | Configurable Socket.IO path (`SOCKET_PATH`), client uses `/api/socket.io` + websocket-only in production, rejoins the ride room after reconnect. | `server/server.js`, `src/lib/socket.ts`, `src/hooks/useRideTracking.ts` |
| Maps/roads | New cached `GET /api/route` returns real OSRM street geometry, distance and ETA, with 1 req/s throttle and graceful fallback. | `server/server.js` |
| Maps/roads | Map draws the returned polyline instead of a straight dashed guess; optional approximate-pickup circle. Booking uses the measured road distance for fare and ETA. | `src/components/PearlBodaMap.tsx`, `src/components/RiderFinder.tsx`, `src/lib/api.ts`, `src/lib/types.ts` |
| Deploy | Vercel Function entry and config (rewrites, SPA fallback, headers, 300 s duration). | `api/index.js`, `vercel.json` |
| Dependencies | API runtime deps added to the root (Vercel installs root deps); sqlite3 moved to optionalDependencies. | `package.json`, `server/package.json` |

Verification actually run:

- `npm run build` → success (Vite 8, 1901 modules, PWA service worker generated).
- `npm run lint` → no errors (pre-existing warnings only).
- `npm --prefix server test` with **SQLite** → 38/38 pass.
- `npm --prefix server test` with a real **Postgres 16** container → 38/38 pass.
- Live API smoke test on Postgres: `/api/health` OK; `/api/route` returned 194 road vertices, 6.6 km, 10 min, `source: "osrm"`; Socket.IO path answered at `/api/socket.io`.
- `api/index.js` imported under production env → boots a Node `http.Server` without listening.

---

## 3. Architecture: before → after

```
BEFORE (dev / single-instance pilot)
  Browser PWA ── Vite proxy ──> Express + Socket.IO ──> SQLite file on disk
                                       │                (dies on ephemeral FS)
                                       └── straight-line × 1.35 "road" guess

AFTER (Vercel)
  Vercel CDN ──> static dist/ (PWA, hash-free SPA via rewrite)
       │
       ├── /api/* ──────────> api/index.js (Fluid Function, 300 s)
       │                        ├── Express routes
       │                        ├── Socket.IO at /api/socket.io (websocket only)
       │                        └── Postgres pool ──> Supabase / managed PG
       │                                  └── @socket.io/postgres-adapter
       │                                      relays rooms between instances
       └── /api/route ───────> cached OSRM route (1 req/s, 12 h TTL)
```

Why this shape:
- One function handles REST and sockets, so auth/authorisation stays in one
  codebase instead of being duplicated in Edge functions.
- Postgres is the single source of truth for rides, riders, presence and
  cross-instance pub/sub.
- Road geometry is fetched server-side: no client API key, no tile-provider
  quota for routing, and one cache shared by every user.

---

## 3b. Live deployment (done)

- Site: https://pearlboda.vercel.app
- Vercel project: `pearlboda` in `m0zes-projects`; production branch
  `feature/init-nextjs`; Fluid compute enabled.
- DB: Neon Postgres (`pearlboda`), schema applied from `server/schema.postgres.sql`.
- Env values are kept outside the repo at `~/.config/pearlboda/deploy.env`.
- Verified live: `/api/health` 200, `/api/cities` 200, `/api/riders/nearby` 200,
  `/api/route` returns real OSRM geometry, PWA manifest/service worker 200,
  and a real Socket.IO websocket at `/api/socket.io` connected and joined a
  ride room (`{"connected":true,"ack":{"ok":true}}`).

## 4. Database design and improvements

### 4.1 Current model (now in `schema.postgres.sql`)

- `users` — id, phone (unique, E.164), bcrypt password, role, city, vehicle,
  verification, online flag, stage, rating, trip count, last GPS fix.
- `rides` — passenger + driver FKs, pickup/dropoff text and coordinates,
  status state machine, fare, distance, hashed tracking token, pickup notes,
  4-digit PIN, PIN attempts, arrival/start/complete timestamps, live GPS
  (lat/lng/accuracy/heading/speed), rating.
- Indexes on status, driver, passenger, phone, unique tracking hash, plus a
  partial index for the hot rider-queue query (`city, is_online, last_active_at`).

### 4.2 Hardening already in the code

- Tracking tokens are stored **hashed**; capability links cannot be enumerated.
- Pickup is rounded to a 250 m area in the rider queue until acceptance.
- PIN is never returned to a driver; starting a trip requires the passenger's PIN.
- Accept is a conditional single-statement update (no two drivers can win).
- Timestamps and ids are normalised across SQLite/Postgres so the same client
  code works on both.

### 4.3 Next DB step: PostGIS (phase 2, not required to launch)

Enable in Supabase SQL editor:

```sql
create extension if not exists postgis with schema extensions;
alter table public.rides add column pickup_geog extensions.geography(Point,4326);
alter table public.users add column current_geog extensions.geography(Point,4326);
-- maintain with triggers on lat/lng insert/update, then:
create index on public.users using gist (current_geog);
```

Then replace the bounding-box rider filter with `<->` KNN ordering and add
`ST_DWithin(rider_geog, pickup_geog, 3000)` for genuine "within 3 km" queries.
pgRouting is available on Supabase if you later want road-network distances
computed inside Postgres instead of via OSRM.

Do **not** expose these tables through PostgREST/anon keys. This app's API is
the only client; if you do enable PostgREST, keep RLS deny-by-default and use
the service role only server-side.

---

## 5. Deployment runbook (what you need to do)

1. **Database.** Create a Postgres project *for PearlBoda* (do not reuse the
   Ddeni/YoutSoundKing database). Supabase's free tier allows only two active
   projects per user across orgs — if both are taken, use Neon instead. Paste
   `server/schema.postgres.sql` into the provider's SQL editor. A Neon project
   was created for this deployment; its `DATABASE_URL` is stored outside the
   repo at `~/.config/pearlboda/deploy.env`.
2. **GitHub.** Already pushed to `M0ze/PearlBoda` on `feature/init-nextjs`;
   Vercel can import that repo/branch.
3. **Vercel.** New Project → Import repo. Framework preset Vite. Build
   `npm run build`, output `dist`. `vercel.json` already sets rewrites/headers.
   Enable Fluid compute (default for projects created after 2025-04-23).
4. **Env vars (Vercel project settings):**
   - `DATABASE_URL` = Supabase pooled connection string
   - `DATABASE_SSL=false` only if your provider requires no SSL (Supabase wants SSL)
   - `JWT_SECRET` = `openssl rand -base64 48` (≥32 chars, production refuses to start without it)
   - `CORS_ORIGIN` = `https://<your-vercel-domain>` (exact origin, no trailing slash)
   - `SOCKET_PATH=/api/socket.io`
   - `ROUTING_URL` = optional self-hosted OSRM base URL; unset uses public demo
   - `SEED_DEMO_DATA` = leave unset in production
5. **Verify:** `curl https://<domain>/api/health` → `{"status":"ok"}`;
   `curl https://<domain>/api/cities`; book a ride from one device and accept
   from another; confirm live GPS and PIN; check `/api/route` returns
   `source: osrm` at least once.
6. **DNS/PWA:** add a custom domain if you have one; install on Android Chrome;
   check manifest, icons and service worker under the real HTTPS origin.

Current repo has no Vercel CLI or auth token; deployment cannot be executed
from this machine until you connect Vercel (or provide a token through the
proper connector). The code is ready for the import.

---

## 6. Optimisation techniques (applied and next)

Applied:
- **Route caching:** 12 h TTL keyed by rounded coordinate pair, max 500 entries,
  plus a hard 1.1 s spacing between upstream calls. A busy stage pays for a
  route once, not per rider.
- **Fail-open routing:** if OSRM times out, fall back to the local road factor
  so booking never breaks.
- **Pooled Postgres:** `max: 5` connections per function instance with idle
  timeout; one pool per warm instance, not one connection per request.
- **Transaction-scoped DDL lock:** safe concurrent cold starts even behind
   Neon/PgBouncer, where session-level advisory locks are not reliable.
- **Client reconnect resync:** rejoin the ride room on every `connect`, because
  Vercel will close sockets at max duration.
- **WebSocket-only transport:** removes long-polling round trips and works with
  Vercel's instance pinning.

Next, in order of payoff:
1. **Bundle splitting.** The client is one ~550 kB JS chunk (163 kB gzip).
   Lazy-load the rider dashboard and Leaflet map routes with `React.lazy` so the
   landing page ships ~120 kB instead of the whole app.
2. **Presence snapshots.** Cache `/api/riders/nearby` in the browser for 10–15 s
   and invalidate on `driver_status_change`; today every pickup change refetches.
3. **Batch GPS.** Keep the 8 s rider ping but coalesce server broadcasts; use
   Postgres `NOTIFY` only for state changes, store raw GPS in a time-series
   table if you need trip replay.
4. **PostGIS KNN** for "nearest 3 riders" (phase 2 above).
5. **Rate limits in Redis/Upstash.** Current limits are per-instance in memory;
   on Vercel each cold instance has its own counters. Move them to a shared
   store before public launch.
6. **Image/tile strategy.** OSM public tiles are fine for a pilot; move to
   MapTiler/Stadia or self-hosted tiles before real traffic, and serve tiles
   through a CDN with immutable caching.
7. **Observability.** Add structured logs + a health check on DB pool stats,
   route-cache hit rate and socket reconnect rate. Vercel function logs are
   enough for the first week.

---

## 7. Phased progression

**Phase 0 — local parity (done).** Both backends pass all 38 tests; build/lint
green; real OSRM polyline working.

**Phase 1 — first live deploy (needs your accounts).** Supabase schema + Vercel
import + env vars. Acceptance: health 200, guest booking → rider accept →
PIN start → complete, live GPS on the tracking link.

**Phase 2 — geo quality.** PostGIS KNN, radius filter, road-network distance in
DB, landmark autocomplete backed by Nominatim results cached in Postgres.

**Phase 3 — reliability.** Shared rate limits, admin verification workflow,
ride history receipts, push notifications (Web Push with a VAPID key), SOS.

**Phase 4 — scale.** Self-hosted OSRM on a small VPS (Uganda extract), tile
provider with SLA, read replica for history, Luganda/English toggle, payments
handled as cash/direct MoMo to the rider (never custody of funds).

---

## 8. Risks and non-code requirements

- **Vercel WebSockets are still beta**: behaviour/APIs may change; keep the
  socket layer isolated (it already is) and watch the changelog.
- **300 s socket lifetime on Hobby**: clients must reconnect — implemented.
- **Public OSRM demo has no SLA**: self-host before marketing the feature.
- **Uganda Data Protection and Privacy Act 2019**: before carrying real
  passengers you need a privacy policy, consent at booking/signup, a lawful
  basis, data-subject access/deletion, breach handling, and PDPO registration
  as collector/processor. Confirm with NITA-U/counsel.
- **Rider verification is manual**: keep `REQUIRE_VERIFIED_DRIVERS=true` once
  you have checked NIN, PSV licence and plate in person.
- **No OTP**: a phone number is not proof of identity; do not store value.

---

## 9. Sources (verified this session)

- https://vercel.com/docs/functions/websockets
- https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections
- https://vercel.com/changelog/websocket-support-is-now-in-public-beta
- https://supabase.com/docs/guides/database/extensions/postgis
- https://supabase.com/docs/guides/database/extensions/pgrouting
- https://github.com/supabase/supabase/discussions/52640 (PostGIS on free plan)
- https://wiki.openstreetmap.org/wiki/Routing/online_routers
- https://valhalla.github.io/valhalla/start/introduction/
- https://github.com/socketio/socket.io-postgres-adapter
- https://socket.io/docs/v4/using-multiple-nodes/
