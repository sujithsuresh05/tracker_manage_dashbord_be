import { z } from 'zod';

/**
 * Canonical DeviceTemplate schema.
 *
 * This is the single source of truth that makes the dashboard general-purpose:
 * a device category (fleet, medical, cold-chain, ...) is described by one of these
 * JSON documents rather than by custom code. The shape mirrors
 * `docs/device-templates/README.md` in the documentation repo.
 *
 * Used by:
 *   - ingest    -> validateTelemetry(template, payload)
 *   - api / web -> resolveWidgets(template)
 *   - ingest    -> evaluateAlerts(template, reading)
 */

export const metricSchema = z.object({
  key: z.string().min(1),
  type: z.enum(['number', 'string']),
  unit: z.string().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
});

export const widgetSchema = z.object({
  type: z.enum(['map', 'gauge', 'lineChart', 'table']),
  uses: z.array(z.string().min(1)).min(1),
  max: z.number().optional(),
  label: z.string().optional(),
});

export const alertOpSchema = z.enum(['>', '>=', '<', '<=', '==', '!=']);
export const severitySchema = z.enum(['low', 'medium', 'high', 'critical']);

export const alertRuleSchema = z.object({
  key: z.string().min(1),
  metric: z.string().min(1),
  op: alertOpSchema,
  threshold: z.number(),
  severity: severitySchema,
  message: z.string().min(1),
});

export const deviceTemplateSchema = z
  .object({
    key: z.string().min(1),
    category: z.string().min(1),
    label: z.string().min(1),
    version: z.number().int().positive(),
    metrics: z.array(metricSchema).min(1),
    widgets: z.array(widgetSchema).default([]),
    alertRules: z.array(alertRuleSchema).default([]),
  })
  .superRefine((tpl, ctx) => {
    // Integrity: widgets and alert rules may only reference metrics the template defines.
    // Catching this at parse time keeps malformed templates out of the database.
    const metricKeys = new Set(tpl.metrics.map((m) => m.key));

    tpl.widgets.forEach((w, i) => {
      w.uses.forEach((u, j) => {
        if (!metricKeys.has(u)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `widget[${i}] references unknown metric "${u}"`,
            path: ['widgets', i, 'uses', j],
          });
        }
      });
    });

    tpl.alertRules.forEach((r, i) => {
      if (!metricKeys.has(r.metric)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `alertRules[${i}] references unknown metric "${r.metric}"`,
          path: ['alertRules', i, 'metric'],
        });
      }
    });
  });

export type Metric = z.infer<typeof metricSchema>;
export type Widget = z.infer<typeof widgetSchema>;
export type AlertRule = z.infer<typeof alertRuleSchema>;
export type AlertSeverity = z.infer<typeof severitySchema>;
export type DeviceTemplate = z.infer<typeof deviceTemplateSchema>;

/** Parse + validate an unknown value as a DeviceTemplate (throws ZodError on failure). */
export function parseDeviceTemplate(input: unknown): DeviceTemplate {
  return deviceTemplateSchema.parse(input);
}
