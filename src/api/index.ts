// REST API gateway: auth + RBAC + tenant-scoped reads. See docs/api-contract.md.
// The app is built in app.ts (dependency-injected, testable); this file wires the
// production store + signing secret and runs the HTTP server. WebSocket push is a later
// milestone.
import 'dotenv/config';
import { buildApp } from './app.js';
import { dbStore } from './dbStore.js';
import { LiveHub } from './live/liveHub.js';
import { startLiveMqttSource } from './live/mqttSource.js';
import { createTenantResolver } from './live/tenantResolver.js';
import { sql } from '../db/client.js';

const PORT = Number(process.env.API_PORT ?? 4000);
const MQTT_URL = process.env.MQTT_URL ?? 'mqtt://localhost:1883';
const JWT_SECRET = process.env.JWT_SECRET;

async function main(): Promise<void> {
  if (!JWT_SECRET) {
    console.error('api: JWT_SECRET is required (set it in .env)');
    process.exit(1);
  }

  // One hub shared by the WebSocket route (subscribers) and the MQTT source (publishers).
  const hub = new LiveHub();
  const app = buildApp({ store: dbStore, jwtSecret: JWT_SECRET, hub });
  const liveSource = startLiveMqttSource(MQTT_URL, {
    hub,
    resolveTenantId: createTenantResolver(),
  });

  const shutdown = async () => {
    console.log('api: shutting down');
    await liveSource.close();
    await app.close();
    await sql.end();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  try {
    await app.listen({ port: PORT, host: '0.0.0.0' });
    console.log(`api: listening on :${PORT}`);
  } catch (err) {
    console.error('api: failed to start', err);
    process.exit(1);
  }
}

main();
