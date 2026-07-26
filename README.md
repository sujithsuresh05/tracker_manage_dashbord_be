# tracker_manage_dashbord_be

Backend for the multi-tenant, general-purpose IoT dashboard. Single Node/TypeScript project
with multiple entrypoints (`api`, `ingest`, `simulator`) — not a monorepo. The system design
is documented in the `documentation_tracker_project` repo (`docs/architecture.md` is the source
of truth; `docs/api-contract.md` is the FE↔BE contract).

## Status

- **Day 1 — data layer.** Shared `DeviceTemplate` Zod schema (`src/shared`), database schema +
  migrations + seed (`src/db`), local infra (`infra/`).
- **Day 2 — template engine.** Framework-free `validateTelemetry` / `resolveWidgets` /
  `evaluateAlerts` over a parsed template (`src/templates`).
- **Day 3 — telemetry pipeline.** MQTT `ingest` consumer and a fake-device `simulator`
  (`src/ingest`, `src/simulator`) — see below.
- **Day 4 — REST API + auth.** Fastify gateway (`src/api`) with JWT login, role-based access
  control, and tenant-scoped read endpoints — see below.
- **Day 5 — live WebSocket push.** `GET /ws` streams a tenant's telemetry and alert events in
  real time; the api subscribes to MQTT (ingest re-publishes fired alerts) and fans out to
  connected clients through a tenant-keyed hub — see below.

## Prerequisites

- Node >= 22
- Docker (for Postgres/TimescaleDB + Mosquitto via `infra/docker-compose.yml`)

## Setup

```bash
npm install
cp .env.example .env
npm run infra:up      # start Postgres+TimescaleDB and Mosquitto
npm run db:migrate    # apply SQL migrations (creates tables + telemetry hypertable)
npm run db:seed       # load templates + a fleet tenant with 3 vehicles (DESTRUCTIVE: truncates)
```

`npm run db:reset` re-runs migrations with `--reset` (drops the schema) then re-seeds — handy
during development.

## Scripts

| Script | Purpose |
|--------|---------|
| `npm test` | Run unit tests (schema validation; no database required) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | Compile to `dist/` |
| `npm run db:migrate` / `db:seed` / `db:reset` | Database lifecycle |
| `npm run infra:up` / `infra:down` | Start/stop local Docker infra |
| `npm run dev:ingest` | MQTT consumer: validate → store telemetry → fire alerts |
| `npm run dev:sim` | Fake fleet that publishes telemetry for the seeded vehicles |
| `npm run dev:api` | Fastify REST gateway (auth + tenant-scoped reads) on `API_PORT` |

## Telemetry pipeline (Day 3)

Devices publish to MQTT on `telemetry/{tenantSlug}/{deviceExternalId}` (topic convention in
`src/shared/topics.ts`) with a JSON body `{ "time?": ISO, "metrics": { ... } }`. The `ingest`
consumer resolves the device + its template from the topic (cached), runs `validateTelemetry`,
writes one `telemetry` row per metric, marks the device online, then persists any `evaluateAlerts`
breaches. Unknown devices and malformed/invalid payloads are dropped, never crashing the stream.

```bash
npm run infra:up && npm run db:migrate && npm run db:seed
npm run dev:ingest   # terminal 1 — consume + persist
npm run dev:sim      # terminal 2 — publish fake fleet telemetry (SIM_INTERVAL_MS=3000)
```

## REST API (Day 4)

A Fastify gateway (`src/api`) over the same data. Auth is JWT bearer: `POST /auth/login` with a
seeded credential returns a token whose claims carry `tenantId` and `role`; every other route
requires `Authorization: Bearer <token>` and scopes its queries to that tenant (isolation is
enforced in the store, not left to handlers). Roles (`owner` > `admin` > `viewer`) are a
privilege ordering — read routes require `viewer`, so writes can later raise the bar without
new plumbing.

```bash
npm run dev:api   # needs JWT_SECRET in .env; reads from the seeded data
# seeded dev login: owner@anil-logistics.test / demo-password
curl -s localhost:4000/auth/login -H 'content-type: application/json' \
  -d '{"email":"owner@anil-logistics.test","password":"demo-password"}'
# then:
curl -s localhost:4000/devices -H "authorization: Bearer <token>"
```

| Route | Purpose |
|-------|---------|
| `GET /health` | Liveness (no auth) |
| `POST /auth/login` | Exchange email + password for a JWT |
| `GET /me` | The authenticated principal |
| `GET /devices` | Devices for the caller's tenant |
| `GET /devices/:id` | Device + resolved widgets + latest value per metric |
| `GET /templates` | Templates visible to the tenant (global + own) |
| `GET /alerts?limit=` | Recent alerts for the tenant |

The app is built dependency-injected (`buildApp({ store, jwtSecret, hub })`), so routes are tested
end to end with `app.inject()` against an in-memory store — no broker or database needed.

## Live updates (Day 5)

`GET /ws?token=<jwt>` upgrades to a WebSocket scoped to the token's tenant (the token rides in
the query string because browsers can't set `Authorization` on a WebSocket). The client then
receives that tenant's events as JSON:

```jsonc
{ "type": "connected", "tenantId": "..." }
{ "type": "telemetry", "device": "TG08N-6581", "time": "...", "metrics": { "speed": 72 } }
{ "type": "alert", "device": "TG08N-6581", "time": "...", "alert": { "ruleKey": "overspeed", ... } }
```

The api never re-reads the database for this: it subscribes to MQTT (`telemetry/+/+` and
`alerts/+/+`), and `ingest` re-publishes fired alerts to `alerts/{tenantSlug}/{externalId}`.
A tenant-keyed `LiveHub` fans each message out only to that tenant's sockets — the same
isolation the REST layer enforces, applied to the push side. Run ingest + simulator (see above)
alongside `npm run dev:api` to watch events stream live.

## Data model

Postgres: `tenants`, `users`, `device_templates` (NULL `tenant_id` = global), `devices`, `alerts`.
TimescaleDB: `telemetry` hypertable, partitioned on `time`, indexed on `(tenant_id, device_id, time)`.

**Tenant isolation** is a cross-cutting invariant: every table carries `tenant_id`, and the api
layer scopes every query to the authenticated tenant (the `tenantId` comes from the JWT, never
from client input).

## The DeviceTemplate

A device category is described by a JSON template (`metrics`, `widgets`, `alertRules`), validated by
`src/shared/deviceTemplate.ts`. Adding a vertical = add a template JSON + seed row, no code change.
Canonical copies live in `src/db/seed-data/` and mirror the docs repo's `docs/device-templates/`.
