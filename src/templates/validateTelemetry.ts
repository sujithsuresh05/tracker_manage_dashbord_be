import type { DeviceTemplate, Metric } from '../shared/index.js';

/**
 * Telemetry as it arrives on the wire (MQTT / WS), per `docs/api-contract.md`:
 *   { "time": "2026-06-15T12:00:00Z", "metrics": { "speed": 72.5, ... } }
 * `time` is optional — when a device omits it, ingest stamps server-receive time.
 */
export interface TelemetryPayload {
  time?: string;
  metrics: Record<string, number | string>;
}

/**
 * A reading that has passed template validation. Same shape as the payload, but the
 * type now carries the guarantee that every metric is template-defined, correctly typed,
 * and (for bounded number metrics) in range. Safe to persist and to feed evaluateAlerts.
 */
export interface ValidatedReading {
  time?: string;
  metrics: Record<string, number | string>;
}

/** Discriminated result so callers (ingest) must handle the failure branch explicitly. */
export type ValidateTelemetryResult =
  | { ok: true; value: ValidatedReading }
  | { ok: false; errors: string[] };

/**
 * Validate an inbound telemetry payload against a device template.
 *
 * Design decisions (driven by how real devices behave):
 *  - Unknown metric keys ARE an error. The template is the contract; an unexpected key
 *    usually means a misconfigured device or a template/firmware version mismatch, and
 *    silently dropping it would hide that. We reject the whole payload.
 *  - Missing metrics are ALLOWED. Devices legitimately report a subset per message
 *    (e.g. a GPS tracker sends lat/lng far more often than fuel), so partial readings
 *    are accepted as-is rather than forced to carry every metric.
 *  - All problems are collected so the caller sees every error at once, not just the first.
 */
export function validateTelemetry(
  template: DeviceTemplate,
  payload: TelemetryPayload,
): ValidateTelemetryResult {
  const errors: string[] = [];

  // Index the template's metrics by key for O(1) lookup.
  const metricByKey = new Map<string, Metric>(template.metrics.map((m) => [m.key, m]));

  for (const [key, value] of Object.entries(payload.metrics)) {
    const metric = metricByKey.get(key);

    // Unknown key -> reject (see design note above).
    if (metric === undefined) {
      errors.push(`unknown metric "${key}" is not defined by template "${template.key}"`);
      continue;
    }

    // Type mismatch -> reject. typeof of a JSON value is exactly 'number' | 'string' here.
    const actualType = typeof value;
    if (actualType !== metric.type) {
      errors.push(`metric "${key}" expected type ${metric.type} but got ${actualType}`);
      continue;
    }

    // Range check only applies to number metrics that declare bounds.
    if (metric.type === 'number' && typeof value === 'number') {
      if (metric.min !== undefined && value < metric.min) {
        errors.push(`metric "${key}" value ${value} is below min ${metric.min}`);
      }
      if (metric.max !== undefined && value > metric.max) {
        errors.push(`metric "${key}" value ${value} is above max ${metric.max}`);
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, value: { time: payload.time, metrics: payload.metrics } };
}
