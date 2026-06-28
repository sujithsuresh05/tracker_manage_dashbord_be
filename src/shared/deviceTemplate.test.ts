import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { deviceTemplateSchema } from './deviceTemplate.js';

const here = dirname(fileURLToPath(import.meta.url));
const seedDir = join(here, '../db/seed-data');

// Every canonical template that ships in the seed must validate against the schema.
for (const file of ['fleet-gps.json', 'medical-bp.json']) {
  test(`canonical template ${file} validates`, async () => {
    const raw = JSON.parse(await readFile(join(seedDir, file), 'utf8'));
    const parsed = deviceTemplateSchema.parse(raw);
    assert.ok(parsed.metrics.length > 0);
  });
}

test('rejects a widget that references an undefined metric', () => {
  const bad = {
    key: 'x',
    category: 'c',
    label: 'l',
    version: 1,
    metrics: [{ key: 'a', type: 'number' }],
    widgets: [{ type: 'gauge', uses: ['does-not-exist'] }],
    alertRules: [],
  };
  assert.throws(() => deviceTemplateSchema.parse(bad), /unknown metric/);
});

test('rejects an alert rule that references an undefined metric', () => {
  const bad = {
    key: 'x',
    category: 'c',
    label: 'l',
    version: 1,
    metrics: [{ key: 'a', type: 'number' }],
    widgets: [],
    alertRules: [{ key: 'r', metric: 'ghost', op: '>', threshold: 1, severity: 'low', message: 'm' }],
  };
  assert.throws(() => deviceTemplateSchema.parse(bad), /unknown metric/);
});

test('widgets and alertRules default to empty arrays', () => {
  const minimal = {
    key: 'x',
    category: 'c',
    label: 'l',
    version: 1,
    metrics: [{ key: 'a', type: 'number' }],
  };
  const parsed = deviceTemplateSchema.parse(minimal);
  assert.deepEqual(parsed.widgets, []);
  assert.deepEqual(parsed.alertRules, []);
});
