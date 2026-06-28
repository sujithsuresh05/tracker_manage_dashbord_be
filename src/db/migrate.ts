import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { sql } from './client.js';

/**
 * Minimal forward-only migration runner.
 *
 * Applies every `*.sql` file in `migrations/` (lexical order) that has not been
 * applied yet, tracked in a `_migrations` table. We hand-write SQL rather than use
 * drizzle-kit so the TimescaleDB `create_hypertable(...)` call lives in the migration.
 *
 *   tsx src/db/migrate.ts            # apply pending migrations
 *   tsx src/db/migrate.ts --reset    # DROP everything first (DEV ONLY), then apply
 */

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(here, 'migrations');

async function run() {
  const reset = process.argv.includes('--reset');

  if (reset) {
    console.warn('⚠️  --reset: dropping and recreating schema "public"');
    await sql.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  }

  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS _migrations (
      name        text PRIMARY KEY,
      applied_at  timestamptz NOT NULL DEFAULT now()
    );
  `);

  const applied = new Set(
    (await sql<{ name: string }[]>`SELECT name FROM _migrations`).map((r) => r.name),
  );

  const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();

  let count = 0;
  for (const file of files) {
    if (applied.has(file)) continue;
    const ddl = await readFile(join(migrationsDir, file), 'utf8');
    console.log(`→ applying ${file}`);
    await sql.begin(async (tx) => {
      await tx.unsafe(ddl);
      await tx`INSERT INTO _migrations (name) VALUES (${file})`;
    });
    count++;
  }

  console.log(count === 0 ? '✓ already up to date' : `✓ applied ${count} migration(s)`);
  await sql.end();
}

run().catch(async (err) => {
  console.error(err);
  await sql.end();
  process.exit(1);
});
