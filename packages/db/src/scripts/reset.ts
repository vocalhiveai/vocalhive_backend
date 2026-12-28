import postgres from 'postgres';
import { databaseUrl } from '../config.js';
import { migrate } from '../migrate.js';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * Development-only reset: drops and recreates the public schema, then re-applies migrations.
 * Refuses when NODE_ENV=production, and refuses a non-local database host unless --force is passed.
 */
async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('db:reset is disabled when NODE_ENV=production');
  }
  const args = new Set(process.argv.slice(2));
  const url = databaseUrl();
  const host = new URL(url).hostname;
  if (!LOOPBACK_HOSTS.has(host) && !args.has('--force')) {
    throw new Error(`db:reset refuses non-local database host "${host}" without --force`);
  }

  const client = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    await client.unsafe('DROP SCHEMA IF EXISTS drizzle CASCADE');
    await client.unsafe('DROP SCHEMA IF EXISTS public CASCADE');
    await client.unsafe('CREATE SCHEMA public');
    // Dropping the public schema also drops these extensions; restore them like infra/postgres/init does.
    await client.unsafe('CREATE EXTENSION IF NOT EXISTS pgcrypto');
    await client.unsafe('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');
    await client.unsafe('CREATE EXTENSION IF NOT EXISTS citext');
    await client.unsafe('CREATE EXTENSION IF NOT EXISTS pg_trgm');
  } finally {
    await client.end({ timeout: 5 });
  }
  const result = await migrate(url);
  console.log(`Database reset. Migrations applied: ${result.applied}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
