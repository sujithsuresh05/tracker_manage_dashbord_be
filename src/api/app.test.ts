import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { parseDeviceTemplate, type DeviceTemplate } from '../shared/index.js';
import { resolveWidgets } from '../templates/index.js';
import { buildApp } from './app.js';
import { hashPassword } from './auth/password.js';
import type {
  ApiStore,
  DeviceDetail,
  DeviceSummary,
  TemplateSummary,
  UserRecord,
} from './store.js';

const SECRET = 'test-secret';
const PASSWORD = 'demo-password';

const template: DeviceTemplate = parseDeviceTemplate({
  key: 'fleet-gps-tracker',
  category: 'fleet',
  label: 'GPS Fleet Tracker',
  version: 1,
  metrics: [
    { key: 'speed', type: 'number', unit: 'km/h', min: 0, max: 160 },
    { key: 'fuel', type: 'number', unit: '%', min: 0, max: 100 },
  ],
  widgets: [{ type: 'gauge', uses: ['speed'], label: 'Speed' }],
});

// Two tenants so tenant isolation is observable: a t1 token must never see t2's device.
const t1Device: DeviceSummary = {
  id: 'dev-1',
  externalId: 'TG08N-6581',
  name: 'Swift',
  status: 'online',
  lastSeen: null,
  templateKey: 'fleet-gps-tracker',
};
const t2Device: DeviceSummary = { ...t1Device, id: 'dev-2', name: 'Other tenant car' };

let owner: UserRecord;

/** In-memory ApiStore — every read is scoped by the tenantId it's given. */
function fakeStore(): ApiStore {
  const devicesByTenant: Record<string, DeviceSummary[]> = { t1: [t1Device], t2: [t2Device] };
  return {
    async getUserByEmail(email) {
      return email === owner.email ? owner : null;
    },
    async listDevices(tenantId) {
      return devicesByTenant[tenantId] ?? [];
    },
    async getDeviceDetail(tenantId, deviceId) {
      const d = (devicesByTenant[tenantId] ?? []).find((x) => x.id === deviceId);
      if (!d) return null;
      const detail: DeviceDetail = {
        ...d,
        template,
        widgets: resolveWidgets(template),
        latest: { speed: { value: 72, time: '2026-06-28T10:00:00.000Z' } },
      };
      return detail;
    },
    async listTemplates(): Promise<TemplateSummary[]> {
      return [{ key: template.key, version: template.version, scope: 'global', schema: template }];
    },
    async listAlerts(tenantId, limit) {
      return tenantId === 't1'
        ? [
            {
              id: 'a1',
              deviceId: 'dev-1',
              ruleKey: 'overspeed',
              severity: 'high',
              message: 'Vehicle exceeded 80 km/h',
              value: 96,
              createdAt: '2026-06-28T10:00:00.000Z',
            },
          ].slice(0, limit)
        : [];
    },
  };
}

function makeApp() {
  return buildApp({ store: fakeStore(), jwtSecret: SECRET });
}

async function login(app: ReturnType<typeof makeApp>, password = PASSWORD): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email: owner.email, password },
  });
  return res.json().token;
}

before(async () => {
  owner = {
    id: 'user-1',
    tenantId: 't1',
    email: 'owner@anil-logistics.test',
    passwordHash: await hashPassword(PASSWORD),
    role: 'owner',
  };
});

test('GET /health needs no auth', async () => {
  const app = makeApp();
  const res = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { status: 'ok' });
  await app.close();
});

test('protected route without a token is 401', async () => {
  const app = makeApp();
  const res = await app.inject({ method: 'GET', url: '/devices' });
  assert.equal(res.statusCode, 401);
  await app.close();
});

test('login rejects wrong password (401) and malformed body (400)', async () => {
  const app = makeApp();
  assert.equal((await app.inject({ method: 'POST', url: '/auth/login', payload: { email: owner.email, password: 'nope' } })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'not-an-email' } })).statusCode, 400);
  await app.close();
});

test('login then /me returns the signed principal', async () => {
  const app = makeApp();
  const token = await login(app);
  const res = await app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${token}` } });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { userId: 'user-1', tenantId: 't1', role: 'owner', email: owner.email });
  await app.close();
});

test('GET /devices is scoped to the token tenant (isolation)', async () => {
  const app = makeApp();
  const token = await login(app);
  const res = await app.inject({ method: 'GET', url: '/devices', headers: { authorization: `Bearer ${token}` } });
  assert.equal(res.statusCode, 200);
  const { devices } = res.json() as { devices: DeviceSummary[] };
  assert.deepEqual(devices.map((d) => d.id), ['dev-1']); // never sees t2's dev-2
  await app.close();
});

test('GET /devices/:id returns detail with resolved widgets, 404 when unknown', async () => {
  const app = makeApp();
  const token = await login(app);
  const auth = { authorization: `Bearer ${token}` };

  const ok = await app.inject({ method: 'GET', url: '/devices/dev-1', headers: auth });
  assert.equal(ok.statusCode, 200);
  const detail = ok.json() as DeviceDetail;
  assert.equal(detail.widgets.length, 1);
  assert.equal(detail.latest.speed!.value, 72);

  const missing = await app.inject({ method: 'GET', url: '/devices/nope', headers: auth });
  assert.equal(missing.statusCode, 404);
  await app.close();
});

test('GET /alerts returns the tenant alerts', async () => {
  const app = makeApp();
  const token = await login(app);
  const res = await app.inject({ method: 'GET', url: '/alerts', headers: { authorization: `Bearer ${token}` } });
  assert.equal(res.statusCode, 200);
  const { alerts } = res.json() as { alerts: Array<{ ruleKey: string }> };
  assert.equal(alerts[0]!.ruleKey, 'overspeed');
  await app.close();
});
