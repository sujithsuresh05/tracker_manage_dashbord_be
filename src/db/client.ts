import 'dotenv/config';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from './schema.js';

export const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgres://tracker:tracker@localhost:5432/tracker';

/** Low-level postgres-js client (used for raw DDL in migrations). */
export const sql = postgres(DATABASE_URL, {
  max: Number(process.env.DB_POOL_MAX ?? 10),
});

/** Drizzle ORM instance for type-safe queries. */
export const db = drizzle(sql, { schema });
