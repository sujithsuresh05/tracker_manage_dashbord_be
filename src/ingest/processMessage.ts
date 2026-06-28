import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { alerts, devices, telemetry } from '../db/schema.js';
import { parseTelemetryTopic } from '../shared/index.js';
import { evaluateAlerts, validateTelemetry, type TelemetryPayload } from '../templates/index.js';
import { resolveDevice } from './resolveDevice.js';
import { readingToRows } from './telemetryRows.js';

/** Outcome of handling one MQTT message — returned so callers (and tests) can log/assert. */
export type ProcessResult =
  | { status: 'ignored'; reason: string }
  | { status: 'rejected'; reason: string; errors?: string[] }
  | { status: 'stored'; deviceId: string; metrics: number; alerts: number };

/**
 * Handle a single inbound telemetry message end to end:
 *   topic -> identity -> device + template -> validate -> persist -> evaluate + persist alerts.
 *
 * Never throws on bad input: malformed topics/JSON and unknown devices return an `ignored`
 * or `rejected` result so one bad message can't take the consumer down. Genuine errors
 * (e.g. the DB being unreachable) still propagate to the caller.
 */
export async function processMessage(topic: string, raw: Buffer | string): Promise<ProcessResult> {
  const parts = parseTelemetryTopic(topic);
  if (!parts) return { status: 'ignored', reason: `unrecognised topic "${topic}"` };

  let payload: TelemetryPayload;
  try {
    const parsed = JSON.parse(raw.toString());
    if (!parsed || typeof parsed !== 'object' || typeof parsed.metrics !== 'object') {
      return { status: 'rejected', reason: 'payload missing "metrics" object' };
    }
    payload = parsed as TelemetryPayload;
  } catch {
    return { status: 'rejected', reason: 'payload is not valid JSON' };
  }

  const resolved = await resolveDevice(parts.tenantSlug, parts.externalId);
  if (!resolved) {
    return {
      status: 'ignored',
      reason: `unknown device ${parts.tenantSlug}/${parts.externalId}`,
    };
  }

  const { tenantId, deviceId, template } = resolved;

  const validation = validateTelemetry(template, payload);
  if (!validation.ok) {
    return { status: 'rejected', reason: 'failed template validation', errors: validation.errors };
  }

  const reading = validation.value;
  const receivedAt = new Date();
  const rows = readingToRows(template, tenantId, deviceId, reading, receivedAt);
  const alertEvents = evaluateAlerts(template, reading);

  await db.transaction(async (tx) => {
    if (rows.length > 0) await tx.insert(telemetry).values(rows);

    await tx
      .update(devices)
      .set({ status: 'online', lastSeen: receivedAt })
      .where(eq(devices.id, deviceId));

    if (alertEvents.length > 0) {
      await tx.insert(alerts).values(
        alertEvents.map((e) => ({
          tenantId,
          deviceId,
          ruleKey: e.ruleKey,
          severity: e.severity,
          message: e.message,
          value: e.value,
        })),
      );
    }
  });

  return { status: 'stored', deviceId, metrics: rows.length, alerts: alertEvents.length };
}
