import type { DeviceTemplate, Metric, Widget } from '../shared/index.js';

/**
 * A widget with its `uses` metric keys already resolved to full metric definitions.
 *
 * The frontend renders widgets generically (a gauge needs unit + bounds, a map needs the
 * lat/lng metrics, etc.). By resolving the metrics here, the api can hand the UI everything
 * it needs in one payload, so the FE never has to cross-reference template.metrics itself.
 * Kept to plain JSON-serializable fields.
 */
export interface ResolvedWidget {
  type: Widget['type'];
  label?: string;
  /** Optional display ceiling carried through from the template (e.g. gauge max). */
  max?: number;
  /** The concrete metric definitions this widget consumes, in `uses` order. */
  metrics: Metric[];
}

/**
 * Resolve every widget in the template into a self-contained descriptor.
 *
 * The shared schema already guarantees (via superRefine) that each `uses` key references a
 * defined metric, so resolution cannot normally fail. We still guard the lookup because
 * `noUncheckedIndexedAccess` makes the map access possibly-undefined; any unresolved key is
 * skipped rather than crashing render.
 */
export function resolveWidgets(template: DeviceTemplate): ResolvedWidget[] {
  const metricByKey = new Map<string, Metric>(template.metrics.map((m) => [m.key, m]));

  return template.widgets.map((widget) => {
    const metrics: Metric[] = [];
    for (const key of widget.uses) {
      const metric = metricByKey.get(key);
      if (metric !== undefined) {
        metrics.push(metric);
      }
    }

    const resolved: ResolvedWidget = { type: widget.type, metrics };
    // Only carry optional fields when present, to keep the JSON tidy.
    if (widget.label !== undefined) resolved.label = widget.label;
    if (widget.max !== undefined) resolved.max = widget.max;
    return resolved;
  });
}
