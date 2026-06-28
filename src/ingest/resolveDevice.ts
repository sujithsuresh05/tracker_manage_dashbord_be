import { and, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { devices, deviceTemplates, tenants } from '../db/schema.js';
import { parseDeviceTemplate, type DeviceTemplate } from '../shared/index.js';

/** Everything ingest needs to process a device's telemetry, resolved from its topic. */
export interface ResolvedDevice {
  tenantId: string;
  deviceId: string;
  template: DeviceTemplate;
}

/**
 * In-memory cache keyed by `${tenantSlug}/${externalId}`. Devices and their templates are
 * effectively static during a dev run, so caching turns a per-message lookup (3 queries)
 * into a one-time cost. `null` is cached too, so unknown devices don't hammer the DB on
 * every message they send.
 */
const cache = new Map<string, ResolvedDevice | null>();

/** Clear the cache — for tests, or after seeding/changing templates in a long-running run. */
export function clearResolveCache(): void {
  cache.clear();
}

/**
 * Resolve a (tenantSlug, externalId) pair from a telemetry topic to its tenant id, device
 * id and parsed template. Returns null when the tenant or device is unknown so the caller
 * can drop the message rather than crash.
 */
export async function resolveDevice(
  tenantSlug: string,
  externalId: string,
): Promise<ResolvedDevice | null> {
  const cacheKey = `${tenantSlug}/${externalId}`;
  const cached = cache.get(cacheKey);
  if (cached !== undefined) return cached;

  const resolved = await lookup(tenantSlug, externalId);
  cache.set(cacheKey, resolved);
  return resolved;
}

async function lookup(tenantSlug: string, externalId: string): Promise<ResolvedDevice | null> {
  const [tenant] = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.slug, tenantSlug))
    .limit(1);
  if (!tenant) return null;

  const [device] = await db
    .select({ id: devices.id, templateId: devices.templateId })
    .from(devices)
    .where(and(eq(devices.tenantId, tenant.id), eq(devices.externalId, externalId)))
    .limit(1);
  if (!device) return null;

  const [tpl] = await db
    .select({ schemaJson: deviceTemplates.schemaJson })
    .from(deviceTemplates)
    .where(eq(deviceTemplates.id, device.templateId))
    .limit(1);
  if (!tpl) return null;

  // schema_json is jsonb (unknown at the type level); parse it back into a DeviceTemplate.
  return {
    tenantId: tenant.id,
    deviceId: device.id,
    template: parseDeviceTemplate(tpl.schemaJson),
  };
}
