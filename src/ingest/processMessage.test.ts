import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseDeviceTemplate } from '../shared/index.js';
import { buildTelemetryTopic } from '../shared/topics.js';
import { processMessage, type IngestDeps, type PersistArgs } from './processMessage.js';
import type { ResolvedDevice } from './resolveDevice.js';

const here = dirname(fileURLToPath(import.meta.url));

async function fleetTemplate() {
  const raw = JSON.parse(
    await readFile(join(here, '../db/seed-data/fleet-gps.json'), 'utf8'),
  );
  return parseDeviceTemplate(raw);
}

const TENANT = 'anil-logistics';
const DEVICE = 'TG08N-6581';

/** Build deps that know exactly one device and record every persist call. */
async function makeDeps(): Promise<{ deps: IngestDeps; persisted: PersistArgs[] }> {
  const template = await fleetTemplate();
  const resolved: ResolvedDevice = { tenantId: 'tenant-1', deviceId: 'device-1', template };
  const persisted: PersistArgs[] = [];
  const deps: IngestDeps = {
    async resolveDevice(slug, externalId) {
      return slug === TENANT && externalId === DEVICE ? resolved : null;
    },
    async persist(args) {
      persisted.push(args);
    },
  };
  return { deps, persisted };
}

const topic = buildTelemetryTopic(TENANT, DEVICE);

test('valid reading is stored with no alerts', async () => {
  const { deps, persisted } = await makeDeps();
  const result = await processMessage(
    topic,
    JSON.stringify({ metrics: { lat: 17.4, lng: 78.4, speed: 40, fuel: 60 } }),
    deps,
  );
  assert.equal(result.status, 'stored');
  assert.equal(persisted.length, 1);
  assert.equal(persisted[0]!.rows.length, 4);
  assert.equal(persisted[0]!.alerts.length, 0);
});

test('overspeed reading triggers the overspeed alert', async () => {
  const { deps, persisted } = await makeDeps();
  const result = await processMessage(topic, JSON.stringify({ metrics: { speed: 86 } }), deps);
  assert.equal(result.status, 'stored');
  assert.equal(persisted[0]!.alerts.length, 1);
  assert.equal(persisted[0]!.alerts[0]!.ruleKey, 'overspeed');
  assert.equal(persisted[0]!.alerts[0]!.severity, 'high');
});

test('unknown device is ignored and nothing is persisted', async () => {
  const { deps, persisted } = await makeDeps();
  const result = await processMessage(
    buildTelemetryTopic(TENANT, 'NOPE-0000'),
    JSON.stringify({ metrics: { speed: 10 } }),
    deps,
  );
  assert.equal(result.status, 'ignored');
  assert.equal(persisted.length, 0);
});

test('unrecognised topic is ignored', async () => {
  const { deps, persisted } = await makeDeps();
  const result = await processMessage('garbage/topic', JSON.stringify({ metrics: {} }), deps);
  assert.equal(result.status, 'ignored');
  assert.equal(persisted.length, 0);
});

test('non-JSON payload is rejected', async () => {
  const { deps, persisted } = await makeDeps();
  const result = await processMessage(topic, 'not json', deps);
  assert.equal(result.status, 'rejected');
  assert.equal(persisted.length, 0);
});

test('payload without a metrics object is rejected', async () => {
  const { deps, persisted } = await makeDeps();
  const result = await processMessage(topic, JSON.stringify({ foo: 1 }), deps);
  assert.equal(result.status, 'rejected');
  assert.equal(persisted.length, 0);
});

test('reading that fails template validation is rejected and not persisted', async () => {
  const { deps, persisted } = await makeDeps();
  // speed 999 exceeds the template's max (160) -> validation fails.
  const result = await processMessage(topic, JSON.stringify({ metrics: { speed: 999 } }), deps);
  assert.equal(result.status, 'rejected');
  if (result.status === 'rejected') assert.ok(result.errors && result.errors.length > 0);
  assert.equal(persisted.length, 0);
});
