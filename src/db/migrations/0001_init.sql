-- 0001_init.sql — relational tables (Postgres) + telemetry hypertable (TimescaleDB).

CREATE EXTENSION IF NOT EXISTS timescaledb;
CREATE EXTENSION IF NOT EXISTS pgcrypto; -- gen_random_uuid()

CREATE TABLE IF NOT EXISTS tenants (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  slug        text NOT NULL UNIQUE,
  settings    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email          text NOT NULL,
  password_hash  text NOT NULL,
  role           text NOT NULL DEFAULT 'viewer',
  created_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_role_check CHECK (role IN ('owner', 'admin', 'viewer')),
  CONSTRAINT users_tenant_email_unique UNIQUE (tenant_id, email)
);

CREATE TABLE IF NOT EXISTS device_templates (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid REFERENCES tenants(id) ON DELETE CASCADE, -- NULL = global template
  key          text NOT NULL,
  version      integer NOT NULL DEFAULT 1,
  schema_json  jsonb NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
-- A given (key, version) is unique among global templates, and unique per tenant otherwise.
CREATE UNIQUE INDEX IF NOT EXISTS device_templates_global_key_version
  ON device_templates (key, version) WHERE tenant_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS device_templates_tenant_key_version
  ON device_templates (tenant_id, key, version) WHERE tenant_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS devices (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  template_id  uuid NOT NULL REFERENCES device_templates(id),
  external_id  text NOT NULL,
  name         text NOT NULL,
  status       text NOT NULL DEFAULT 'offline',
  metadata     jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_seen    timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT devices_tenant_external_unique UNIQUE (tenant_id, external_id)
);
CREATE INDEX IF NOT EXISTS devices_tenant_idx ON devices (tenant_id);

CREATE TABLE IF NOT EXISTS alerts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  device_id   uuid NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  rule_key    text NOT NULL,
  severity    text NOT NULL,
  message     text NOT NULL,
  value       double precision,
  created_at  timestamptz NOT NULL DEFAULT now(),
  ack_by      uuid REFERENCES users(id),
  ack_at      timestamptz,
  CONSTRAINT alerts_severity_check CHECK (severity IN ('low', 'medium', 'high', 'critical'))
);
CREATE INDEX IF NOT EXISTS alerts_tenant_device_idx
  ON alerts (tenant_id, device_id, created_at DESC);

-- Time-series telemetry as a TimescaleDB hypertable, partitioned on `time`.
CREATE TABLE IF NOT EXISTS telemetry (
  time        timestamptz NOT NULL,
  tenant_id   uuid NOT NULL,
  device_id   uuid NOT NULL,
  metric_key  text NOT NULL,
  value_num   double precision,
  value_text  text
);
SELECT create_hypertable('telemetry', 'time', if_not_exists => TRUE);
CREATE INDEX IF NOT EXISTS telemetry_tenant_device_time_idx
  ON telemetry (tenant_id, device_id, time DESC);
CREATE INDEX IF NOT EXISTS telemetry_metric_idx
  ON telemetry (tenant_id, device_id, metric_key, time DESC);
