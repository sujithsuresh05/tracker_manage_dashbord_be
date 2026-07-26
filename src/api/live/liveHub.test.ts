import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LiveHub, type LiveClient } from './liveHub.js';

/** A fake client that records everything sent to it. */
function recorder(): LiveClient & { messages: string[] } {
  const messages: string[] = [];
  return { messages, send: (d) => messages.push(d) };
}

const telemetry = { type: 'telemetry', device: 'd1', metrics: { speed: 50 } } as const;

test('broadcast reaches a tenant’s clients and reports the count', () => {
  const hub = new LiveHub();
  const a = recorder();
  const b = recorder();
  hub.add('t1', a);
  hub.add('t1', b);

  assert.equal(hub.broadcast('t1', telemetry), 2);
  assert.deepEqual(JSON.parse(a.messages[0]!), telemetry);
  assert.deepEqual(JSON.parse(b.messages[0]!), telemetry);
});

test('broadcast is tenant-isolated: t2 never sees t1’s events', () => {
  const hub = new LiveHub();
  const t1 = recorder();
  const t2 = recorder();
  hub.add('t1', t1);
  hub.add('t2', t2);

  hub.broadcast('t1', telemetry);
  assert.equal(t1.messages.length, 1);
  assert.equal(t2.messages.length, 0);
});

test('broadcasting to a tenant with no clients delivers to nobody', () => {
  const hub = new LiveHub();
  assert.equal(hub.broadcast('nobody', telemetry), 0);
});

test('unsubscribe stops delivery and cleans up the tenant bucket', () => {
  const hub = new LiveHub();
  const c = recorder();
  const off = hub.add('t1', c);
  off();
  assert.equal(hub.broadcast('t1', telemetry), 0);
  assert.equal(c.messages.length, 0);
  assert.equal(hub.count('t1'), 0);
  assert.equal(hub.count(), 0);
});

test('a throwing client does not block delivery to the others', () => {
  const hub = new LiveHub();
  const bad: LiveClient = { send: () => { throw new Error('socket gone'); } };
  const good = recorder();
  hub.add('t1', bad);
  hub.add('t1', good);
  assert.equal(hub.broadcast('t1', telemetry), 1); // only the good one counted
  assert.equal(good.messages.length, 1);
});
