import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAlertTopic, buildTelemetryTopic } from '../../shared/index.js';
import { LiveHub, type LiveEvent } from './liveHub.js';
import { handleLiveMessage, type LiveDeps } from './handleLiveMessage.js';

const SLUG = 'anil-logistics';
const DEVICE = 'TG08N-6581';

/** Deps that map the one known slug to a tenant id and capture broadcasts via a real hub. */
function makeDeps(): { deps: LiveDeps; received: LiveEvent[] } {
  const hub = new LiveHub();
  const received: LiveEvent[] = [];
  hub.add('tenant-1', { send: (d) => received.push(JSON.parse(d) as LiveEvent) });
  const deps: LiveDeps = {
    hub,
    async resolveTenantId(slug) {
      return slug === SLUG ? 'tenant-1' : null;
    },
  };
  return { deps, received };
}

test('telemetry message becomes a telemetry event for the tenant', async () => {
  const { deps, received } = makeDeps();
  const res = await handleLiveMessage(
    buildTelemetryTopic(SLUG, DEVICE),
    JSON.stringify({ time: '2026-06-28T10:00:00.000Z', metrics: { speed: 72 } }),
    deps,
  );
  assert.deepEqual(res, { status: 'forwarded', kind: 'telemetry', recipients: 1 });
  assert.deepEqual(received[0], {
    type: 'telemetry',
    device: DEVICE,
    time: '2026-06-28T10:00:00.000Z',
    metrics: { speed: 72 },
  });
});

test('alerts message fans out one alert event per fired rule', async () => {
  const { deps, received } = makeDeps();
  const res = await handleLiveMessage(
    buildAlertTopic(SLUG, DEVICE),
    JSON.stringify({
      time: '2026-06-28T10:00:00.000Z',
      alerts: [
        { ruleKey: 'overspeed', severity: 'high' },
        { ruleKey: 'low-fuel', severity: 'medium' },
      ],
    }),
    deps,
  );
  assert.deepEqual(res, { status: 'forwarded', kind: 'alert', recipients: 2 });
  assert.equal(received.length, 2);
  assert.equal(received[0]!.type, 'alert');
  assert.deepEqual((received[0] as { alert: unknown }).alert, { ruleKey: 'overspeed', severity: 'high' });
});

test('unknown tenant is ignored (nothing broadcast)', async () => {
  const { deps, received } = makeDeps();
  const res = await handleLiveMessage(
    buildTelemetryTopic('other-tenant', DEVICE),
    JSON.stringify({ metrics: { speed: 10 } }),
    deps,
  );
  assert.equal(res.status, 'ignored');
  assert.equal(received.length, 0);
});

test('unrecognised topic and malformed JSON are ignored', async () => {
  const { deps } = makeDeps();
  assert.equal((await handleLiveMessage('garbage/x/y', '{}', deps)).status, 'ignored');
  assert.equal(
    (await handleLiveMessage(buildTelemetryTopic(SLUG, DEVICE), 'not json', deps)).status,
    'ignored',
  );
});

test('telemetry without a metrics object is ignored', async () => {
  const { deps, received } = makeDeps();
  const res = await handleLiveMessage(
    buildTelemetryTopic(SLUG, DEVICE),
    JSON.stringify({ foo: 1 }),
    deps,
  );
  assert.equal(res.status, 'ignored');
  assert.equal(received.length, 0);
});
