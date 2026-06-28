// Fake device fleet for local dev/demo (no hardware). Publishes fleet-gps telemetry for
// the three vehicles created by `npm run db:seed`, so ingest has a live stream to consume.
// Each tick nudges position/speed/fuel a little so charts, the map, and alert rules
// (overspeed > 80, low-fuel < 15) all exercise.
import 'dotenv/config';
import mqtt from 'mqtt';
import { buildTelemetryTopic } from '../shared/index.js';
import type { TelemetryPayload } from '../templates/index.js';

const MQTT_URL = process.env.MQTT_URL ?? 'mqtt://localhost:1883';
const INTERVAL_MS = Number(process.env.SIM_INTERVAL_MS ?? 3000);
const TENANT_SLUG = 'anil-logistics'; // matches src/db/seed.ts

interface SimVehicle {
  externalId: string;
  lat: number;
  lng: number;
  speed: number;
  fuel: number;
}

// Initial state mirrors the seed so the demo starts from a known place around Hyderabad.
const fleet: SimVehicle[] = [
  { externalId: 'TG08N-6581', lat: 17.4855, lng: 78.3889, speed: 0, fuel: 64 },
  { externalId: 'TG08N-6582', lat: 17.4502, lng: 78.3915, speed: 47, fuel: 28 },
  { externalId: 'TG08N-6583', lat: 17.4419, lng: 78.4983, speed: 86, fuel: 12 },
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number, dp: number) => Number(v.toFixed(dp));

/** Advance one vehicle by a small random step and return its next telemetry payload. */
function step(v: SimVehicle): TelemetryPayload {
  // Speed random-walks within the template's 0..160 range; occasionally crosses 80 (overspeed).
  v.speed = clamp(v.speed + (Math.random() - 0.5) * 30, 0, 160);
  // A moving vehicle drifts geographically and burns fuel; a stopped one does neither.
  if (v.speed > 1) {
    v.lat = clamp(v.lat + (Math.random() - 0.5) * 0.002, 17.3, 17.6);
    v.lng = clamp(v.lng + (Math.random() - 0.5) * 0.002, 78.3, 78.6);
    v.fuel = clamp(v.fuel - Math.random() * 0.5, 0, 100);
  }
  return {
    time: new Date().toISOString(),
    metrics: {
      lat: round(v.lat, 5),
      lng: round(v.lng, 5),
      speed: round(v.speed, 1),
      fuel: round(v.fuel, 1),
    },
  };
}

function main(): void {
  const client = mqtt.connect(MQTT_URL);

  client.on('connect', () => {
    console.log(`simulator: connected to ${MQTT_URL}; publishing every ${INTERVAL_MS}ms`);
  });
  client.on('error', (err) => console.error('simulator: mqtt error', err));

  const timer = setInterval(() => {
    if (!client.connected) return;
    for (const v of fleet) {
      const topic = buildTelemetryTopic(TENANT_SLUG, v.externalId);
      client.publish(topic, JSON.stringify(step(v)));
    }
  }, INTERVAL_MS);

  const shutdown = () => {
    console.log('simulator: shutting down');
    clearInterval(timer);
    client.end(false, {}, () => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
