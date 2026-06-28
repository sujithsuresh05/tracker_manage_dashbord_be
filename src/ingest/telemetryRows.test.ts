import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDeviceTemplate, type DeviceTemplate } from '../shared/index.js';
import { readingToRows } from './telemetryRows.js';

const template: DeviceTemplate = parseDeviceTemplate({
  key: 'fleet-gps-tracker',
  category: 'fleet',
  label: 'GPS Fleet Tracker',
  version: 1,
  metrics: [
    { key: 'lat', type: 'number', unit: 'deg' },
    { key: 'speed', type: 'number', unit: 'km/h', min: 0, max: 160 },
    { key: 'note', type: 'string' },
  ],
});

const TENANT = '00000000-0000-0000-0000-000000000001';
const DEVICE = '00000000-0000-0000-0000-0000000000d1';
const RECEIVED = new Date('2026-06-28T10:00:00.000Z');

test('fans out one row per metric and routes by declared type', () => {
  const rows = readingToRows(
    template,
    TENANT,
    DEVICE,
    { time: '2026-06-28T09:59:59.000Z', metrics: { lat: 17.48, speed: 72, note: 'ok' } },
    RECEIVED,
  );

  assert.equal(rows.length, 3);
  const byKey = Object.fromEntries(rows.map((r) => [r.metricKey, r]));

  assert.deepEqual(
    { valueNum: byKey.lat!.valueNum, valueText: byKey.lat!.valueText },
    { valueNum: 17.48, valueText: null },
  );
  assert.deepEqual(
    { valueNum: byKey.note!.valueNum, valueText: byKey.note!.valueText },
    { valueNum: null, valueText: 'ok' },
  );
  // Device-stamped time is honoured.
  assert.equal(byKey.speed!.time.toISOString(), '2026-06-28T09:59:59.000Z');
});

test('falls back to receivedAt when the device omits time', () => {
  const rows = readingToRows(template, TENANT, DEVICE, { metrics: { speed: 10 } }, RECEIVED);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.time.getTime(), RECEIVED.getTime());
});

test('stamps tenant and device ids on every row', () => {
  const rows = readingToRows(template, TENANT, DEVICE, { metrics: { lat: 1, speed: 2 } }, RECEIVED);
  assert.ok(rows.every((r) => r.tenantId === TENANT && r.deviceId === DEVICE));
});
