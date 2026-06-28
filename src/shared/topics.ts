/**
 * MQTT topic convention shared by ingest (subscriber) and the simulator / real
 * devices (publishers). Like the DeviceTemplate, the topic layout is a contract:
 * keeping it in one place stops the producer and consumer from drifting apart.
 *
 *   telemetry/{tenantSlug}/{deviceExternalId}
 *
 * The topic carries identity (which tenant, which device) so ingest can resolve the
 * device + its template without the payload having to repeat it. Tenant slugs and
 * external ids never contain '/', '+' or '#', so they map onto single topic levels.
 */

const ROOT = 'telemetry';

/** Wildcard ingest subscribes to: every device of every tenant. */
export const TELEMETRY_TOPIC_FILTER = `${ROOT}/+/+`;

/** Identity decoded from a telemetry topic. */
export interface TelemetryTopic {
  tenantSlug: string;
  externalId: string;
}

/** Build the publish topic for one device's telemetry. */
export function buildTelemetryTopic(tenantSlug: string, externalId: string): string {
  return `${ROOT}/${tenantSlug}/${externalId}`;
}

/**
 * Parse a received topic back into its parts. Returns null for anything that is not a
 * well-formed telemetry topic, so ingest can ignore stray traffic without throwing.
 */
export function parseTelemetryTopic(topic: string): TelemetryTopic | null {
  const parts = topic.split('/');
  if (parts.length !== 3) return null;
  const [root, tenantSlug, externalId] = parts;
  if (root !== ROOT) return null;
  if (!tenantSlug || !externalId) return null;
  return { tenantSlug, externalId };
}
