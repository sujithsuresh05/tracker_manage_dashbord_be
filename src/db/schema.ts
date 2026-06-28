import {
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Drizzle table definitions for type-safe queries (seed + api).
 *
 * The authoritative DDL lives in `src/db/migrations/*.sql` because the `telemetry`
 * table is a TimescaleDB hypertable (created via `create_hypertable(...)`), which
 * drizzle-kit cannot express. Keep this file in sync with those migrations.
 *
 * Tenant isolation invariant: every table carries `tenant_id`. The api layer scopes
 * every query to the authenticated tenant; clients never pass tenant_id explicitly.
 */

export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  settings: jsonb('settings').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role', { enum: ['owner', 'admin', 'viewer'] })
      .notNull()
      .default('viewer'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('users_tenant_email_unique').on(t.tenantId, t.email)],
);

export const deviceTemplates = pgTable('device_templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  // NULL tenant_id = global template available to every tenant.
  tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
  key: text('key').notNull(),
  version: integer('version').notNull().default(1),
  schemaJson: jsonb('schema_json').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const devices = pgTable(
  'devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    templateId: uuid('template_id')
      .notNull()
      .references(() => deviceTemplates.id),
    externalId: text('external_id').notNull(),
    name: text('name').notNull(),
    status: text('status').notNull().default('offline'),
    metadata: jsonb('metadata').notNull().default({}),
    lastSeen: timestamp('last_seen', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('devices_tenant_external_unique').on(t.tenantId, t.externalId),
    index('devices_tenant_idx').on(t.tenantId),
  ],
);

export const alerts = pgTable(
  'alerts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => devices.id, { onDelete: 'cascade' }),
    ruleKey: text('rule_key').notNull(),
    severity: text('severity', { enum: ['low', 'medium', 'high', 'critical'] }).notNull(),
    message: text('message').notNull(),
    value: doublePrecision('value'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    ackBy: uuid('ack_by').references(() => users.id),
    ackAt: timestamp('ack_at', { withTimezone: true }),
  },
  (t) => [index('alerts_tenant_device_idx').on(t.tenantId, t.deviceId, t.createdAt)],
);

/** TimescaleDB hypertable (partitioned on `time`). See migrations for create_hypertable(). */
export const telemetry = pgTable(
  'telemetry',
  {
    time: timestamp('time', { withTimezone: true }).notNull(),
    tenantId: uuid('tenant_id').notNull(),
    deviceId: uuid('device_id').notNull(),
    metricKey: text('metric_key').notNull(),
    valueNum: doublePrecision('value_num'),
    valueText: text('value_text'),
  },
  (t) => [
    index('telemetry_tenant_device_time_idx').on(t.tenantId, t.deviceId, t.time),
    index('telemetry_metric_idx').on(t.tenantId, t.deviceId, t.metricKey, t.time),
  ],
);
