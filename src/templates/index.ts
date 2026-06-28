// Template engine — pure functions over a DeviceTemplate (src/shared) that drive the app:
//   validateTelemetry(template, payload)  -> used by ingest to gate inbound telemetry
//   resolveWidgets(template)              -> widget descriptors for the UI / api
//   evaluateAlerts(template, reading)     -> alert events, after a reading is validated
// All framework-free (no DB, no network) so they unit-test in isolation.
export { validateTelemetry } from './validateTelemetry.js';
export type {
  TelemetryPayload,
  ValidatedReading,
  ValidateTelemetryResult,
} from './validateTelemetry.js';

export { resolveWidgets } from './resolveWidgets.js';
export type { ResolvedWidget } from './resolveWidgets.js';

export { evaluateAlerts } from './evaluateAlerts.js';
export type { AlertEvent } from './evaluateAlerts.js';
