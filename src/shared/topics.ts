/**
 * MQTT topic conventions shared across the system (ingest, simulator, real devices, and the
 * api live-push source). Like the DeviceTemplate, the topic layout is a contract kept in one
 * place so producers and consumers can't drift apart.
 *
 *   telemetry/{tenantSlug}/{deviceExternalId}   device -> ingest
 *   alerts/{tenantSlug}/{deviceExternalId}      ingest -> api (fan-out to WebSocket clients)
 *
 * Each topic carries identity (which tenant, which device) so consumers can route without the
 * payload repeating it. Tenant slugs and external ids never contain '/', '+' or '#', so they
 * map onto single topic levels.
 */

const TELEMETRY_ROOT = 'telemetry';
const ALERT_ROOT = 'alerts';

/** Identity decoded from a telemetry or alert topic. */
export interface DeviceTopic {
  tenantSlug: string;
  externalId: string;
}

/** @deprecated alias kept for existing imports; use {@link DeviceTopic}. */
export type TelemetryTopic = DeviceTopic;

/** Wildcard filter matching every device of every tenant, per root. */
export const TELEMETRY_TOPIC_FILTER = `${TELEMETRY_ROOT}/+/+`;
export const ALERT_TOPIC_FILTER = `${ALERT_ROOT}/+/+`;

/** Build the publish topic for one device's telemetry. */
export function buildTelemetryTopic(tenantSlug: string, externalId: string): string {
  return `${TELEMETRY_ROOT}/${tenantSlug}/${externalId}`;
}

/** Build the publish topic for one device's alert events. */
export function buildAlertTopic(tenantSlug: string, externalId: string): string {
  return `${ALERT_ROOT}/${tenantSlug}/${externalId}`;
}

/**
 * Parse a `{root}/{tenantSlug}/{externalId}` topic. Returns null for anything that doesn't
 * match the given root, so consumers can ignore stray traffic without throwing.
 */
function parseDeviceTopic(topic: string, root: string): DeviceTopic | null {
  const parts = topic.split('/');
  if (parts.length !== 3) return null;
  const [head, tenantSlug, externalId] = parts;
  if (head !== root) return null;
  if (!tenantSlug || !externalId) return null;
  return { tenantSlug, externalId };
}

export function parseTelemetryTopic(topic: string): DeviceTopic | null {
  return parseDeviceTopic(topic, TELEMETRY_ROOT);
}

export function parseAlertTopic(topic: string): DeviceTopic | null {
  return parseDeviceTopic(topic, ALERT_ROOT);
}
