import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALERT_TOPIC_FILTER,
  buildAlertTopic,
  buildTelemetryTopic,
  parseAlertTopic,
  parseTelemetryTopic,
  TELEMETRY_TOPIC_FILTER,
} from './topics.js';

test('buildTelemetryTopic composes the three levels', () => {
  assert.equal(buildTelemetryTopic('anil-logistics', 'TG08N-6581'), 'telemetry/anil-logistics/TG08N-6581');
});

test('build then parse round-trips', () => {
  const topic = buildTelemetryTopic('anil-logistics', 'TG08N-6582');
  assert.deepEqual(parseTelemetryTopic(topic), {
    tenantSlug: 'anil-logistics',
    externalId: 'TG08N-6582',
  });
});

test('the subscribe filter matches the convention', () => {
  assert.equal(TELEMETRY_TOPIC_FILTER, 'telemetry/+/+');
});

test('parseTelemetryTopic rejects malformed topics', () => {
  assert.equal(parseTelemetryTopic('telemetry/anil-logistics'), null); // too few levels
  assert.equal(parseTelemetryTopic('telemetry/anil/dev/extra'), null); // too many levels
  assert.equal(parseTelemetryTopic('other/anil/dev'), null); // wrong root
  assert.equal(parseTelemetryTopic('telemetry//dev'), null); // empty tenant
  assert.equal(parseTelemetryTopic('telemetry/anil/'), null); // empty device
});

test('alert topic builds, round-trips, and has its own filter/root', () => {
  assert.equal(buildAlertTopic('anil-logistics', 'TG08N-6581'), 'alerts/anil-logistics/TG08N-6581');
  assert.equal(ALERT_TOPIC_FILTER, 'alerts/+/+');
  assert.deepEqual(parseAlertTopic('alerts/anil-logistics/TG08N-6581'), {
    tenantSlug: 'anil-logistics',
    externalId: 'TG08N-6581',
  });
});

test('the two roots do not cross-parse', () => {
  assert.equal(parseAlertTopic('telemetry/anil/dev'), null);
  assert.equal(parseTelemetryTopic('alerts/anil/dev'), null);
});
