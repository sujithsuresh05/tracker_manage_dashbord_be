import { parseTelemetryTopic } from '../shared/index.js';
import {
  evaluateAlerts,
  validateTelemetry,
  type AlertEvent,
  type TelemetryPayload,
} from '../templates/index.js';
import type { ResolvedDevice } from './resolveDevice.js';
import { readingToRows, type TelemetryRow } from './telemetryRows.js';

/** Outcome of handling one MQTT message — returned so callers (and tests) can log/assert. */
export type ProcessResult =
  | { status: 'ignored'; reason: string }
  | { status: 'rejected'; reason: string; errors?: string[] }
  | {
      status: 'stored';
      deviceId: string;
      metrics: number;
      // The alerts that fired, so the consumer can publish them for live fan-out
      // (`alerts` is the count, `alertEvents` the payloads).
      alerts: number;
      alertEvents: AlertEvent[];
    };

/** What `persist` writes for one validated reading. */
export interface PersistArgs {
  tenantId: string;
  deviceId: string;
  rows: TelemetryRow[];
  alerts: AlertEvent[];
  receivedAt: Date;
}

/**
 * Side-effecting dependencies, injected rather than imported, so the pipeline can be
 * unit-tested with fakes (no broker, no DB). `deps.ts` provides the production
 * implementation backed by Drizzle; tests pass in-memory doubles.
 */
export interface IngestDeps {
  resolveDevice(tenantSlug: string, externalId: string): Promise<ResolvedDevice | null>;
  persist(args: PersistArgs): Promise<void>;
}

/**
 * Handle a single inbound telemetry message end to end:
 *   topic -> identity -> device + template -> validate -> persist -> evaluate + persist alerts.
 *
 * Never throws on bad input: malformed topics/JSON and unknown devices return an `ignored`
 * or `rejected` result so one bad message can't take the consumer down. Genuine errors
 * (e.g. the DB being unreachable, surfaced from `deps.persist`) still propagate to the caller.
 */
export async function processMessage(
  topic: string,
  raw: Buffer | string,
  deps: IngestDeps,
): Promise<ProcessResult> {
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

  const resolved = await deps.resolveDevice(parts.tenantSlug, parts.externalId);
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
  const alerts = evaluateAlerts(template, reading);

  await deps.persist({ tenantId, deviceId, rows, alerts, receivedAt });

  return {
    status: 'stored',
    deviceId,
    metrics: rows.length,
    alerts: alerts.length,
    alertEvents: alerts,
  };
}
