import type { AlertRule, AlertSeverity, DeviceTemplate } from '../shared/index.js';
import type { ValidatedReading } from './validateTelemetry.js';

/**
 * A fired alert, ready to be persisted and pushed over the WS `alert` channel.
 * `ruleKey` mirrors the api-contract alert payload so ingest can emit it directly.
 */
export interface AlertEvent {
  ruleKey: string;
  metric: string;
  op: AlertRule['op'];
  threshold: number;
  value: number;
  severity: AlertSeverity;
  message: string;
}

/** Apply a comparison operator. Thresholds are numeric (schema: z.number()). */
function compare(op: AlertRule['op'], value: number, threshold: number): boolean {
  switch (op) {
    case '>':
      return value > threshold;
    case '>=':
      return value >= threshold;
    case '<':
      return value < threshold;
    case '<=':
      return value <= threshold;
    case '==':
      return value === threshold;
    case '!=':
      return value !== threshold;
  }
}

/**
 * Evaluate every alert rule in the template against a validated reading.
 *
 * Design decisions:
 *  - A rule only fires for metrics actually present in this reading. Because readings are
 *    partial (see validateTelemetry), a rule whose metric is absent is simply not evaluated
 *    — absence is not a breach.
 *  - Thresholds are numeric, so non-number metric values are skipped. In practice alert
 *    rules target number metrics; guarding here keeps the engine generic and crash-free.
 *  - Returns one event per breaching rule; an empty array means "nothing tripped".
 */
export function evaluateAlerts(
  template: DeviceTemplate,
  reading: ValidatedReading,
): AlertEvent[] {
  const events: AlertEvent[] = [];

  for (const rule of template.alertRules) {
    const value = reading.metrics[rule.metric];

    // Metric not in this reading, or not a number -> rule does not apply.
    if (typeof value !== 'number') {
      continue;
    }

    if (compare(rule.op, value, rule.threshold)) {
      events.push({
        ruleKey: rule.key,
        metric: rule.metric,
        op: rule.op,
        threshold: rule.threshold,
        value,
        severity: rule.severity,
        message: rule.message,
      });
    }
  }

  return events;
}
