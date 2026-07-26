import { eq } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { tenants } from '../../db/schema.js';

/**
 * Build a cached slug -> tenantId resolver for the live source. Tenants are effectively
 * static at runtime, so each slug is looked up once; unknown slugs are cached as null too,
 * so stray topics don't hammer the DB.
 */
export function createTenantResolver(): (tenantSlug: string) => Promise<string | null> {
  const cache = new Map<string, string | null>();
  return async (tenantSlug) => {
    const cached = cache.get(tenantSlug);
    if (cached !== undefined) return cached;
    const [row] = await db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.slug, tenantSlug))
      .limit(1);
    const id = row?.id ?? null;
    cache.set(tenantSlug, id);
    return id;
  };
}
