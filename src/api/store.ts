import type { DeviceTemplate } from '../shared/index.js';
import type { ResolvedWidget } from '../templates/index.js';
import type { Role } from './auth/rbac.js';

/**
 * Data-access contract for the API, injected into `buildApp` (mirrors the ingest
 * `IngestDeps` pattern). Production is backed by Drizzle (`dbStore.ts`); tests pass an
 * in-memory fake, so routes are exercised with `app.inject()` and need no database.
 *
 * Tenant isolation invariant: every method except `getUserByEmail` takes `tenantId` and
 * MUST scope its query to it. `tenantId` always originates from the verified JWT, never
 * from client input, so one tenant can never read another's rows.
 */
export interface ApiStore {
  /** Look up a user for login. Email is unique per tenant; dev has a single tenant. */
  getUserByEmail(email: string): Promise<UserRecord | null>;
  listDevices(tenantId: string): Promise<DeviceSummary[]>;
  getDeviceDetail(tenantId: string, deviceId: string): Promise<DeviceDetail | null>;
  listTemplates(tenantId: string): Promise<TemplateSummary[]>;
  listAlerts(tenantId: string, limit: number): Promise<AlertRecord[]>;
}

export interface UserRecord {
  id: string;
  tenantId: string;
  email: string;
  passwordHash: string;
  role: Role;
}

export interface DeviceSummary {
  id: string;
  externalId: string;
  name: string;
  status: string;
  lastSeen: Date | null;
  templateKey: string;
}

/** A device plus everything the FE needs to render it without extra round-trips. */
export interface DeviceDetail extends DeviceSummary {
  template: DeviceTemplate;
  widgets: ResolvedWidget[];
  /** Latest value per metric key (most recent reading), for initial render. */
  latest: Record<string, { value: number | string; time: string }>;
}

export interface TemplateSummary {
  key: string;
  version: number;
  scope: 'global' | 'tenant';
  schema: DeviceTemplate;
}

export interface AlertRecord {
  id: string;
  deviceId: string;
  ruleKey: string;
  severity: string;
  message: string;
  value: number | null;
  createdAt: string;
}
