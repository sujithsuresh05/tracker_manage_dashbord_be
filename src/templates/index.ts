// Template engine — operates on a DeviceTemplate (src/shared) to drive the whole app:
//   validateTelemetry(template, payload)  -> used by ingest
//   resolveWidgets(template)              -> widget descriptors for the UI
//   evaluateAlerts(template, reading)     -> alert events
// Day 2: to be implemented. The schema + types it builds on already live in src/shared.
export {};
