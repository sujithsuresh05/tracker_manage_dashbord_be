import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { alerts, devices, deviceTemplates, users } from '../db/schema.js';
import { parseDeviceTemplate } from '../shared/index.js';
import { resolveWidgets } from '../templates/index.js';
import type { Role } from './auth/rbac.js';
import type {
  AlertRecord,
  ApiStore,
  DeviceDetail,
  DeviceSummary,
  TemplateSummary,
  UserRecord,
} from './store.js';

/**
 * Production API store backed by Drizzle/Postgres. Every read after login is scoped to the
 * caller's tenant id (from the JWT), enforcing the tenant-isolation invariant at the data
 * layer rather than trusting route handlers to remember.
 */
export const dbStore: ApiStore = {
  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const [row] = await db
      .select({
        id: users.id,
        tenantId: users.tenantId,
        email: users.email,
        passwordHash: users.passwordHash,
        role: users.role,
      })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    return row ? { ...row, role: row.role as Role } : null;
  },

  async listDevices(tenantId: string): Promise<DeviceSummary[]> {
    return db
      .select({
        id: devices.id,
        externalId: devices.externalId,
        name: devices.name,
        status: devices.status,
        lastSeen: devices.lastSeen,
        templateKey: deviceTemplates.key,
      })
      .from(devices)
      .innerJoin(deviceTemplates, eq(devices.templateId, deviceTemplates.id))
      .where(eq(devices.tenantId, tenantId))
      .orderBy(devices.name);
  },

  async getDeviceDetail(tenantId: string, deviceId: string): Promise<DeviceDetail | null> {
    const [row] = await db
      .select({
        id: devices.id,
        externalId: devices.externalId,
        name: devices.name,
        status: devices.status,
        lastSeen: devices.lastSeen,
        templateKey: deviceTemplates.key,
        schemaJson: deviceTemplates.schemaJson,
      })
      .from(devices)
      .innerJoin(deviceTemplates, eq(devices.templateId, deviceTemplates.id))
      .where(and(eq(devices.tenantId, tenantId), eq(devices.id, deviceId)))
      .limit(1);
    if (!row) return null;

    const template = parseDeviceTemplate(row.schemaJson);

    // Most recent value per metric: DISTINCT ON keeps the first row per key after ordering
    // by time desc — one indexed pass, no per-metric round-trip.
    const latestRows = (await db.execute(sql`
      SELECT DISTINCT ON (metric_key) metric_key, value_num, value_text, "time"
      FROM telemetry
      WHERE tenant_id = ${tenantId} AND device_id = ${deviceId}
      ORDER BY metric_key, "time" DESC
    `)) as unknown as Array<{
      metric_key: string;
      value_num: number | null;
      value_text: string | null;
      time: Date | string;
    }>;

    const latest: DeviceDetail['latest'] = {};
    for (const r of latestRows) {
      const value = r.value_num !== null ? r.value_num : r.value_text;
      if (value === null) continue;
      latest[r.metric_key] = {
        value,
        time: r.time instanceof Date ? r.time.toISOString() : String(r.time),
      };
    }

    return {
      id: row.id,
      externalId: row.externalId,
      name: row.name,
      status: row.status,
      lastSeen: row.lastSeen,
      templateKey: row.templateKey,
      template,
      widgets: resolveWidgets(template),
      latest,
    };
  },

  async listTemplates(tenantId: string): Promise<TemplateSummary[]> {
    const rows = await db
      .select({
        tenantId: deviceTemplates.tenantId,
        key: deviceTemplates.key,
        version: deviceTemplates.version,
        schemaJson: deviceTemplates.schemaJson,
      })
      .from(deviceTemplates)
      .where(or(isNull(deviceTemplates.tenantId), eq(deviceTemplates.tenantId, tenantId)))
      .orderBy(deviceTemplates.key);

    return rows.map((r) => ({
      key: r.key,
      version: r.version,
      scope: r.tenantId === null ? 'global' : 'tenant',
      schema: parseDeviceTemplate(r.schemaJson),
    }));
  },

  async listAlerts(tenantId: string, limit: number): Promise<AlertRecord[]> {
    const rows = await db
      .select({
        id: alerts.id,
        deviceId: alerts.deviceId,
        ruleKey: alerts.ruleKey,
        severity: alerts.severity,
        message: alerts.message,
        value: alerts.value,
        createdAt: alerts.createdAt,
      })
      .from(alerts)
      .where(eq(alerts.tenantId, tenantId))
      .orderBy(desc(alerts.createdAt))
      .limit(limit);

    return rows.map((r) => ({
      id: r.id,
      deviceId: r.deviceId,
      ruleKey: r.ruleKey,
      severity: r.severity,
      message: r.message,
      value: r.value,
      createdAt: r.createdAt.toISOString(),
    }));
  },
};
