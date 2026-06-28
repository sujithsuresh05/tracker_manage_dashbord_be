import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { deviceTemplateSchema, type DeviceTemplate } from '../shared/index.js';
import { evaluateAlerts } from './evaluateAlerts.js';

const here = dirname(fileURLToPath(import.meta.url));
const seedDir = join(here, '../db/seed-data');

async function loadTemplate(file: string) {
  return deviceTemplateSchema.parse(JSON.parse(await readFile(join(seedDir, file), 'utf8')));
}

test('overspeed reading (speed=86, > 80) triggers the high overspeed alert', async () => {
  const fleet = await loadTemplate('fleet-gps.json');
  const events = evaluateAlerts(fleet, { metrics: { speed: 86 } });
  assert.equal(events.length, 1);
  const event = events[0];
  assert.ok(event);
  assert.equal(event.ruleKey, 'overspeed');
  assert.equal(event.metric, 'speed');
  assert.equal(event.op, '>');
  assert.equal(event.threshold, 80);
  assert.equal(event.value, 86);
  assert.equal(event.severity, 'high');
  assert.equal(event.message, 'Vehicle exceeded 80 km/h');
});

test('normal fleet reading triggers nothing', async () => {
  const fleet = await loadTemplate('fleet-gps.json');
  const events = evaluateAlerts(fleet, { metrics: { speed: 60, fuel: 70 } });
  assert.deepEqual(events, []);
});

test('a rule whose metric is absent from the reading does not fire', async () => {
  const fleet = await loadTemplate('fleet-gps.json');
  // No `fuel` present -> the low-fuel rule must not be evaluated.
  const events = evaluateAlerts(fleet, { metrics: { speed: 60 } });
  assert.deepEqual(events, []);
});

test('low fuel triggers the medium alert (op <)', async () => {
  const fleet = await loadTemplate('fleet-gps.json');
  const events = evaluateAlerts(fleet, { metrics: { fuel: 10 } });
  assert.equal(events.length, 1);
  assert.equal(events[0]?.ruleKey, 'low-fuel');
  assert.equal(events[0]?.severity, 'medium');
});

test('genericness: medical systolic > 140 triggers hypertension', async () => {
  const medical = await loadTemplate('medical-bp.json');
  const events = evaluateAlerts(medical, { metrics: { systolic: 150, diastolic: 90, pulse: 80 } });
  assert.equal(events.length, 1);
  assert.equal(events[0]?.ruleKey, 'hypertension');
  assert.equal(events[0]?.severity, 'high');
  assert.equal(events[0]?.value, 150);
});

// Exercise every comparison operator against a synthetic template so the engine is proven
// generic across all ops the schema allows.
test('supports all comparison operators', () => {
  const ops: Array<DeviceTemplate['alertRules'][number]['op']> = ['>', '>=', '<', '<=', '==', '!='];
  const template = deviceTemplateSchema.parse({
    key: 'ops', category: 'test', label: 'Ops', version: 1,
    metrics: [{ key: 'v', type: 'number' }],
    alertRules: ops.map((op) => ({
      key: `r-${op}`, metric: 'v', op, threshold: 10, severity: 'low', message: op,
    })),
  });

  // value = 10 -> should fire for >=, <=, == (but not >, <, !=)
  const at10 = evaluateAlerts(template, { metrics: { v: 10 } }).map((e) => e.op).sort();
  assert.deepEqual(at10, ['<=', '==', '>='].sort());

  // value = 15 -> should fire for >, >=, != (but not <, <=, ==)
  const at15 = evaluateAlerts(template, { metrics: { v: 15 } }).map((e) => e.op).sort();
  assert.deepEqual(at15, ['!=', '>', '>='].sort());
});
