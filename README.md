# tracker_manage_dashbord_be

Backend for the multi-tenant, general-purpose IoT dashboard. Single Node/TypeScript project
with multiple entrypoints (`api`, `ingest`, `simulator`) — not a monorepo. The system design
is documented in the `documentation_tracker_project` repo (`docs/architecture.md` is the source
of truth; `docs/api-contract.md` is the FE↔BE contract).

## Status

**Day 1 — data layer.** Implemented: the shared `DeviceTemplate` Zod schema (`src/shared`), the
database schema + migrations + seed (`src/db`), and local infra (`infra/`). The `api`, `ingest`,
`simulator`, and `templates` modules are skeleton stubs for later milestones.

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
| `npm run dev:api` / `dev:ingest` / `dev:sim` | Entrypoints (stubs until Day 2) |

## Data model

Postgres: `tenants`, `users`, `device_templates` (NULL `tenant_id` = global), `devices`, `alerts`.
TimescaleDB: `telemetry` hypertable, partitioned on `time`, indexed on `(tenant_id, device_id, time)`.

**Tenant isolation** is a cross-cutting invariant: every table carries `tenant_id`, and the api
layer (Day 2) scopes every query to the authenticated tenant.

## The DeviceTemplate

A device category is described by a JSON template (`metrics`, `widgets`, `alertRules`), validated by
`src/shared/deviceTemplate.ts`. Adding a vertical = add a template JSON + seed row, no code change.
Canonical copies live in `src/db/seed-data/` and mirror the docs repo's `docs/device-templates/`.
