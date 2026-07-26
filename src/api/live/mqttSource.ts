import mqtt from 'mqtt';
import { ALERT_TOPIC_FILTER, TELEMETRY_TOPIC_FILTER } from '../../shared/index.js';
import { handleLiveMessage, type LiveDeps } from './handleLiveMessage.js';

export interface LiveMqttSource {
  close(): Promise<void>;
}

/**
 * Subscribe to the telemetry and alert streams and feed each message into the hub via
 * `handleLiveMessage`. This is the api server's read side of the broker: ingest writes to
 * the DB and re-publishes alerts, and this source turns both streams into WebSocket pushes.
 * Kept thin (all logic is in the pure handler) so there's nothing here worth unit-testing.
 */
export function startLiveMqttSource(url: string, deps: LiveDeps): LiveMqttSource {
  const client = mqtt.connect(url);

  client.on('connect', () => {
    console.log(`api/live: connected to ${url}`);
    client.subscribe([TELEMETRY_TOPIC_FILTER, ALERT_TOPIC_FILTER], (err) => {
      if (err) {
        console.error('api/live: subscribe failed', err);
        return;
      }
      console.log(`api/live: subscribed to ${TELEMETRY_TOPIC_FILTER}, ${ALERT_TOPIC_FILTER}`);
    });
  });

  client.on('message', (topic, payload) => {
    handleLiveMessage(topic, payload, deps).catch((err) =>
      console.error(`api/live: error handling ${topic}`, err),
    );
  });

  client.on('error', (err) => console.error('api/live: mqtt error', err));

  return {
    close: () =>
      new Promise<void>((resolve) => {
        client.end(false, {}, () => resolve());
      }),
  };
}
