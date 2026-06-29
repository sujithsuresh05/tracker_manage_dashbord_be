import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { sql as dsql } from 'drizzle-orm';
import { sql, db } from './client.js';
import { tenants, users, deviceTemplates, devices, telemetry } from './schema.js';
import { parseDeviceTemplate, type DeviceTemplate } from '../shared/index.js';
import { hashPassword } from '../api/auth/password.js';

/**
 * Dev seed. DESTRUCTIVE: truncates all tables, then loads:
 *   - both canonical templates as GLOBAL templates (validated against the Zod schema)
 *   - one fleet tenant ("Anil Logistics") with an owner user
 *   - 3 fleet vehicles bound to the fleet-gps-tracker template
 *   - one latest telemetry reading per vehicle (so /latest has data to show)
 *
 * Both fleet and medical templates are loaded to prove the design is genuinely
 * multi-device: adding the medical vertical required no code change, only data.
 */

const here = dirname(fileURLToPath(import.meta.url));
const seedDataDir = join(here, 'seed-data');

async function loadTemplate(file: string): Promise<DeviceTemplate> {
  const raw = JSON.parse(await readFile(join(seedDataDir, file), 'utf8'));
  return parseDeviceTemplate(raw); // throws if a canonical template ever drifts from the schema
}

// Three starting vehicles around Hyderabad (matches the reference tracking screenshots).
const VEHICLES = [
  { externalId: 'TG08N-6581', name: 'TG08N 6581 - swift', lat: 17.4855, lng: 78.3889, speed: 0, fuel: 64 },
  { externalId: 'TG08N-6582', name: 'TG08N 6582 - dzire', lat: 17.4502, lng: 78.3915, speed: 47, fuel: 28 },
  { externalId: 'TG08N-6583', name: 'TG08N 6583 - bolero', lat: 17.4419, lng: 78.4983, speed: 86, fuel: 12 },
];

async function seed() {
  const fleetTemplate = await loadTemplate('fleet-gps.json');
  const medicalTemplate = await loadTemplate('medical-bp.json');

  await db.transaction(async (tx) => {
    await tx.execute(
      dsql`TRUNCATE telemetry, alerts, devices, device_templates, users, tenants RESTART IDENTITY CASCADE`,
    );

    // Global templates (tenant_id NULL).
    const [fleetTpl] = await tx
      .insert(deviceTemplates)
      .values({ key: fleetTemplate.key, version: fleetTemplate.version, schemaJson: fleetTemplate })
      .returning();
    await tx
      .insert(deviceTemplates)
      .values({ key: medicalTemplate.key, version: medicalTemplate.version, schemaJson: medicalTemplate });

    // Fleet tenant + owner.
    const [tenant] = await tx
      .insert(tenants)
      .values({ name: 'Anil Logistics', slug: 'anil-logistics' })
      .returning();

    await tx.insert(users).values({
      tenantId: tenant!.id,
      email: 'owner@anil-logistics.test',
      // Dev credential so the Day 4 API has a real login. Password: "demo-password".
      passwordHash: await hashPassword('demo-password'),
      role: 'owner',
    });

    // Vehicles + one latest reading each.
    const now = new Date();
    for (const v of VEHICLES) {
      const [device] = await tx
        .insert(devices)
        .values({
          tenantId: tenant!.id,
          templateId: fleetTpl!.id,
          externalId: v.externalId,
          name: v.name,
          status: v.speed > 0 ? 'online' : 'idle',
          lastSeen: now,
        })
        .returning();

      await tx.insert(telemetry).values(
        (['lat', 'lng', 'speed', 'fuel'] as const).map((metricKey) => ({
          time: now,
          tenantId: tenant!.id,
          deviceId: device!.id,
          metricKey,
          valueNum: v[metricKey],
        })),
      );
    }
  });

  console.log('✓ seeded: 2 global templates, 1 tenant, 1 user, 3 vehicles');
  await sql.end();
}

seed().catch(async (err) => {
  console.error(err);
  await sql.end();
  process.exit(1);
});
