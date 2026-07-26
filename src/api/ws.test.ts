import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { signToken } from './auth/token.js';
import { LiveHub } from './live/liveHub.js';
import type { ApiStore } from './store.js';

const SECRET = 'ws-secret';

// The WS route never touches the store; a no-op stub satisfies the type.
const stubStore: ApiStore = {
  async getUserByEmail() { return null; },
  async listDevices() { return []; },
  async getDeviceDetail() { return null; },
  async listTemplates() { return []; },
  async listAlerts() { return []; },
};

let app: FastifyInstance;
let hub: LiveHub;
let url: string;

async function waitFor(pred: () => boolean, ms = 2000): Promise<void> {
  const start = Date.now();
  while (!pred()) {
    if (Date.now() - start > ms) throw new Error('timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 10));
  }
}

before(async () => {
  hub = new LiveHub();
  app = buildApp({ store: stubStore, jwtSecret: SECRET, hub });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const { port } = app.server.address() as AddressInfo;
  url = `ws://127.0.0.1:${port}/ws`;
});

after(async () => {
  await app.close();
});

test('an authorized client receives its tenant’s broadcasts but not another tenant’s', async () => {
  const token = signToken({ userId: 'u', tenantId: 't1', role: 'viewer', email: 'a@b.test' }, SECRET);
  const ws = new WebSocket(`${url}?token=${token}`);
  const messages: Array<{ type: string }> = [];
  ws.on('message', (d) => messages.push(JSON.parse(d.toString())));

  await new Promise((res, rej) => {
    ws.on('open', res);
    ws.on('error', rej);
  });
  await waitFor(() => messages.length >= 1); // the "connected" hello
  assert.equal(messages[0]!.type, 'connected');

  hub.broadcast('t2', { type: 'telemetry', device: 'x', metrics: { speed: 1 } }); // wrong tenant
  hub.broadcast('t1', { type: 'telemetry', device: 'd1', metrics: { speed: 60 } });
  await waitFor(() => messages.length >= 2);

  assert.deepEqual(messages[1], { type: 'telemetry', device: 'd1', metrics: { speed: 60 } });
  assert.equal(messages.length, 2); // the t2 broadcast never arrived
  ws.close();
});

test('a connection without a valid token is rejected (close 1008)', async () => {
  const ws = new WebSocket(url); // no token
  const code = await new Promise<number>((resolve, reject) => {
    ws.on('close', (c) => resolve(c));
    ws.on('error', reject);
    setTimeout(() => reject(new Error('no close within timeout')), 2000);
  });
  assert.equal(code, 1008);
});
