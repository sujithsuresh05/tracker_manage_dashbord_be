import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { deviceTemplateSchema } from '../shared/index.js';
import { resolveWidgets } from './resolveWidgets.js';

const here = dirname(fileURLToPath(import.meta.url));
const seedDir = join(here, '../db/seed-data');

async function loadTemplate(file: string) {
  return deviceTemplateSchema.parse(JSON.parse(await readFile(join(seedDir, file), 'utf8')));
}

test('resolveWidgets returns one descriptor per template widget', async () => {
  const fleet = await loadTemplate('fleet-gps.json');
  const widgets = resolveWidgets(fleet);
  assert.equal(widgets.length, fleet.widgets.length);
});

test('descriptors carry resolved metric units and bounds', async () => {
  const fleet = await loadTemplate('fleet-gps.json');
  const widgets = resolveWidgets(fleet);

  // The speed gauge should resolve the `speed` metric with its unit + bounds.
  const gauge = widgets.find((w) => w.type === 'gauge');
  assert.ok(gauge);
  assert.equal(gauge.max, 120); // widget-level display ceiling carried through
  const speed = gauge.metrics.find((m) => m.key === 'speed');
  assert.ok(speed);
  assert.equal(speed.unit, 'km/h');
  assert.equal(speed.min, 0);
  assert.equal(speed.max, 160);

  // The map widget resolves all three of its metrics in `uses` order.
  const map = widgets.find((w) => w.type === 'map');
  assert.ok(map);
  assert.deepEqual(
    map.metrics.map((m) => m.key),
    ['lat', 'lng', 'speed'],
  );
  assert.equal(map.label, 'Live Location');
});

test('output is JSON-serializable', async () => {
  const fleet = await loadTemplate('fleet-gps.json');
  const widgets = resolveWidgets(fleet);
  assert.doesNotThrow(() => JSON.stringify(widgets));
});
