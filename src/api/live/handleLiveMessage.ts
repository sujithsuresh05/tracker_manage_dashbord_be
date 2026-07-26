import { parseAlertTopic, parseTelemetryTopic } from '../../shared/index.js';
import type { LiveHub } from './liveHub.js';

/**
 * Dependencies for the live source, injected so the handler is pure/testable.
 * `resolveTenantId` maps a tenant slug (from the topic) to its id (how the hub keys
 * clients); production caches it, tests pass a fake.
 */
export interface LiveDeps {
  resolveTenantId(tenantSlug: string): Promise<string | null>;
  hub: LiveHub;
}

export type LiveResult =
  | { status: 'forwarded'; kind: 'telemetry' | 'alert'; recipients: number }
  | { status: 'ignored'; reason: string };

/**
 * Route one inbound MQTT message (telemetry or alerts) to the hub as a live event.
 *
 * Mirrors ingest's `processMessage`: never throws on bad input — unrecognised topics,
 * unknown tenants and malformed JSON return an `ignored` result so the source keeps
 * running. Telemetry becomes one `telemetry` event; an alerts message fans out to one
 * `alert` event per fired rule.
 */
export async function handleLiveMessage(
  topic: string,
  raw: Buffer | string,
  deps: LiveDeps,
): Promise<LiveResult> {
  const telemetry = parseTelemetryTopic(topic);
  const alert = telemetry ? null : parseAlertTopic(topic);
  const parts = telemetry ?? alert;
  if (!parts) return { status: 'ignored', reason: `unrecognised topic "${topic}"` };

  let payload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw.toString());
    if (!parsed || typeof parsed !== 'object') {
      return { status: 'ignored', reason: 'payload is not an object' };
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return { status: 'ignored', reason: 'payload is not valid JSON' };
  }

  const tenantId = await deps.resolveTenantId(parts.tenantSlug);
  if (!tenantId) return { status: 'ignored', reason: `unknown tenant "${parts.tenantSlug}"` };

  const time = typeof payload.time === 'string' ? payload.time : undefined;

  if (telemetry) {
    const metrics = payload.metrics;
    if (!metrics || typeof metrics !== 'object') {
      return { status: 'ignored', reason: 'telemetry payload missing metrics' };
    }
    const recipients = deps.hub.broadcast(tenantId, {
      type: 'telemetry',
      device: parts.externalId,
      time,
      metrics: metrics as Record<string, number | string>,
    });
    return { status: 'forwarded', kind: 'telemetry', recipients };
  }

  // Alerts message: { time, alerts: AlertEvent[] } — fan out one event per alert.
  const alerts = Array.isArray(payload.alerts) ? payload.alerts : [];
  let recipients = 0;
  for (const one of alerts) {
    recipients += deps.hub.broadcast(tenantId, {
      type: 'alert',
      device: parts.externalId,
      time,
      alert: one,
    });
  }
  return { status: 'forwarded', kind: 'alert', recipients };
}
