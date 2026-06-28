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

The `api` module is still a skeleton stub for a later milestone.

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
| `npm run dev:api` | REST/WebSocket gateway (still a stub) |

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

## Data model

Postgres: `tenants`, `users`, `device_templates` (NULL `tenant_id` = global), `devices`, `alerts`.
TimescaleDB: `telemetry` hypertable, partitioned on `time`, indexed on `(tenant_id, device_id, time)`.

**Tenant isolation** is a cross-cutting invariant: every table carries `tenant_id`, and the api
layer (Day 2) scopes every query to the authenticated tenant.

## The DeviceTemplate

A device category is described by a JSON template (`metrics`, `widgets`, `alertRules`), validated by
`src/shared/deviceTemplate.ts`. Adding a vertical = add a template JSON + seed row, no code change.
Canonical copies live in `src/db/seed-data/` and mirror the docs repo's `docs/device-templates/`.
