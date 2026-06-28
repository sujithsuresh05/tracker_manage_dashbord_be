import type { DeviceTemplate } from '../shared/index.js';
import type { ValidatedReading } from '../templates/index.js';

/**
 * One row destined for the `telemetry` hypertable. A reading fans out to one row per
 * metric (the table is long/narrow: each metric value is its own row), so the same
 * schema serves every device template without per-vertical columns.
 */
export interface TelemetryRow {
  time: Date;
  tenantId: string;
  deviceId: string;
  metricKey: string;
  valueNum: number | null;
  valueText: string | null;
}

/**
 * Map a validated reading to telemetry rows.
 *
 * Pure (no DB, no clock): the caller passes `receivedAt` so the result is deterministic
 * and unit-testable. The reading carries `time` only when the device stamped it; otherwise
 * we fall back to server-receive time (matching validateTelemetry's contract).
 *
 * The metric's declared type decides the column: numbers go to value_num, strings to
 * value_text. The reading is already template-validated, so values match their type, but
 * we still branch on the template to choose the column rather than trusting `typeof`.
 */
export function readingToRows(
  template: DeviceTemplate,
  tenantId: string,
  deviceId: string,
  reading: ValidatedReading,
  receivedAt: Date,
): TelemetryRow[] {
  const time = reading.time ? new Date(reading.time) : receivedAt;
  const typeByKey = new Map(template.metrics.map((m) => [m.key, m.type]));

  const rows: TelemetryRow[] = [];
  for (const [metricKey, value] of Object.entries(reading.metrics)) {
    const isNumber = typeByKey.get(metricKey) === 'number';
    rows.push({
      time,
      tenantId,
      deviceId,
      metricKey,
      valueNum: isNumber ? (value as number) : null,
      valueText: isNumber ? null : String(value),
    });
  }
  return rows;
}
