// MQTT consumer: subscribe to device telemetry, validate against the device template,
// write to the telemetry hypertable, and persist any alerts the reading trips.
// Pipeline lives in processMessage.ts; this file is just the MQTT wiring + lifecycle.
import 'dotenv/config';
import mqtt from 'mqtt';
import { buildAlertTopic, parseTelemetryTopic, TELEMETRY_TOPIC_FILTER } from '../shared/index.js';
import { sql } from '../db/client.js';
import { processMessage } from './processMessage.js';
import { productionDeps } from './deps.js';

const MQTT_URL = process.env.MQTT_URL ?? 'mqtt://localhost:1883';

function main(): void {
  const client = mqtt.connect(MQTT_URL);

  client.on('connect', () => {
    console.log(`ingest: connected to ${MQTT_URL}`);
    client.subscribe(TELEMETRY_TOPIC_FILTER, (err) => {
      if (err) {
        console.error('ingest: subscribe failed', err);
        process.exit(1);
      }
      console.log(`ingest: subscribed to ${TELEMETRY_TOPIC_FILTER}`);
    });
  });

  client.on('message', (topic, payload) => {
    // Each message is handled independently; a failure on one must not stall the stream.
    processMessage(topic, payload, productionDeps)
      .then((result) => {
        switch (result.status) {
          case 'stored':
            console.log(
              `ingest: stored ${result.metrics} metric(s) for ${result.deviceId}` +
                (result.alerts > 0 ? ` (${result.alerts} alert(s))` : ''),
            );
            // Re-publish fired alerts so the api can fan them out to WebSocket clients.
            // The device is known here (the telemetry topic parsed), so reuse its identity.
            if (result.alertEvents.length > 0) {
              const parts = parseTelemetryTopic(topic);
              if (parts) {
                client.publish(
                  buildAlertTopic(parts.tenantSlug, parts.externalId),
                  JSON.stringify({ time: new Date().toISOString(), alerts: result.alertEvents }),
                );
              }
            }
            break;
          case 'rejected':
            console.warn(`ingest: rejected on ${topic}: ${result.reason}`, result.errors ?? '');
            break;
          case 'ignored':
            console.debug(`ingest: ignored on ${topic}: ${result.reason}`);
            break;
        }
      })
      .catch((err) => console.error(`ingest: error handling ${topic}`, err));
  });

  client.on('error', (err) => console.error('ingest: mqtt error', err));

  const shutdown = () => {
    console.log('ingest: shutting down');
    client.end(false, {}, () => {
      sql.end().finally(() => process.exit(0));
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
