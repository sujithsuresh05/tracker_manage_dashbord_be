import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { alerts as alertsTable, devices, telemetry } from '../db/schema.js';
import { resolveDevice } from './resolveDevice.js';
import type { IngestDeps, PersistArgs } from './processMessage.js';

/**
 * Production ingest dependencies, backed by Drizzle/Postgres.
 *
 * One reading is persisted atomically: telemetry rows, the device's freshness
 * (status + last_seen), and any triggered alerts all land in a single transaction,
 * so a partial write can never leave telemetry without its alerts (or vice versa).
 */
export const productionDeps: IngestDeps = {
  resolveDevice,

  async persist({ tenantId, deviceId, rows, alerts, receivedAt }: PersistArgs): Promise<void> {
    await db.transaction(async (tx) => {
      if (rows.length > 0) await tx.insert(telemetry).values(rows);

      await tx
        .update(devices)
        .set({ status: 'online', lastSeen: receivedAt })
        .where(eq(devices.id, deviceId));

      if (alerts.length > 0) {
        await tx.insert(alertsTable).values(
          alerts.map((e) => ({
            tenantId,
            deviceId,
            ruleKey: e.ruleKey,
            severity: e.severity,
            message: e.message,
            value: e.value,
          })),
        );
      }
    });
  },
};
