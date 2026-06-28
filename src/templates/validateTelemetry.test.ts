import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { deviceTemplateSchema } from '../shared/index.js';
import { validateTelemetry } from './validateTelemetry.js';

const here = dirname(fileURLToPath(import.meta.url));
const seedDir = join(here, '../db/seed-data');

async function loadTemplate(file: string) {
  return deviceTemplateSchema.parse(JSON.parse(await readFile(join(seedDir, file), 'utf8')));
}

test('valid fleet payload passes', async () => {
  const fleet = await loadTemplate('fleet-gps.json');
  const res = validateTelemetry(fleet, {
    time: '2026-06-15T12:00:00Z',
    metrics: { lat: 12.97, lng: 77.59, speed: 72.5, fuel: 64 },
  });
  assert.equal(res.ok, true);
  assert.ok(res.ok && res.value.metrics.speed === 72.5);
  assert.ok(res.ok && res.value.time === '2026-06-15T12:00:00Z');
});

test('out-of-range speed fails (above max)', async () => {
  const fleet = await loadTemplate('fleet-gps.json');
  const res = validateTelemetry(fleet, { metrics: { speed: 999 } });
  assert.equal(res.ok, false);
  assert.ok(!res.ok && res.errors.some((e) => e.includes('speed') && e.includes('max')));
});

test('out-of-range fuel fails (below min)', async () => {
  const fleet = await loadTemplate('fleet-gps.json');
  const res = validateTelemetry(fleet, { metrics: { fuel: -5 } });
  assert.equal(res.ok, false);
  assert.ok(!res.ok && res.errors.some((e) => e.includes('fuel') && e.includes('min')));
});

test('unknown metric key fails', async () => {
  const fleet = await loadTemplate('fleet-gps.json');
  const res = validateTelemetry(fleet, { metrics: { altitude: 100 } });
  assert.equal(res.ok, false);
  assert.ok(!res.ok && res.errors.some((e) => e.includes('unknown metric') && e.includes('altitude')));
});

test('wrong value type fails', async () => {
  const fleet = await loadTemplate('fleet-gps.json');
  const res = validateTelemetry(fleet, { metrics: { speed: 'fast' } });
  assert.equal(res.ok, false);
  assert.ok(!res.ok && res.errors.some((e) => e.includes('speed') && e.includes('number')));
});

test('partial reading (subset of metrics) is accepted', async () => {
  const fleet = await loadTemplate('fleet-gps.json');
  // A GPS tracker that this tick only reports position, no speed/fuel.
  const res = validateTelemetry(fleet, { metrics: { lat: 12.97, lng: 77.59 } });
  assert.equal(res.ok, true);
});

test('collects multiple errors at once', async () => {
  const fleet = await loadTemplate('fleet-gps.json');
  const res = validateTelemetry(fleet, { metrics: { speed: 999, ghost: 1 } });
  assert.equal(res.ok, false);
  assert.ok(!res.ok && res.errors.length >= 2);
});
