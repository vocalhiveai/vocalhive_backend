import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate as runDrizzleMigrations } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { migrationsFolder } from './config.js';

export interface MigrateResult {
  applied: number;
}

const CONNECT_TIMEOUT_SECONDS = 10;
const ONE_OFF_ATTEMPTS = 3;
const RETRYABLE_CODES = new Set(['CONNECT_TIMEOUT', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE']);

function oneOffUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
    return url.toString();
  } catch {
    return rawUrl;
  }
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Run a short-lived migration/status query with a bounded connect timeout and retry on connection errors. */
async function withOneOffClient<T>(
  url: string,
  run: (client: ReturnType<typeof postgres>) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    const client = postgres(oneOffUrl(url), {
      max: 1,
      connect_timeout: CONNECT_TIMEOUT_SECONDS,
      onnotice: () => undefined,
    });
    try {
      await client`SELECT 1`;
      return await run(client);
    } catch (error) {
      const code = errorCode(error);
      if (attempt >= ONE_OFF_ATTEMPTS || !code || !RETRYABLE_CODES.has(code)) throw error;
      await sleep(attempt * 1000);
    } finally {
      await client.end({ timeout: 5 }).catch(() => undefined);
    }
  }
}

async function appliedCount(client: ReturnType<typeof postgres>): Promise<number> {
  const exists = await client<{ exists: boolean }[]>`
    SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS exists
  `;
  if (!exists[0]?.exists) return 0;
  const rows = await client<{ count: string }[]>`SELECT count(*)::text AS count FROM drizzle.__drizzle_migrations`;
  return Number(rows[0]?.count ?? '0');
}

/** Apply all pending SQL migrations from packages/db/drizzle. Safe to run repeatedly. */
export async function migrate(url: string, folder: string = migrationsFolder): Promise<MigrateResult> {
  return withOneOffClient(url, async (client) => {
    const before = await appliedCount(client);
    await runDrizzleMigrations(drizzle(client), { migrationsFolder: folder });
    const after = await appliedCount(client);
    return { applied: after - before };
  });
}

async function latestMigrationVersion(folder: string): Promise<string | null> {
  const journalPath = path.join(folder, 'meta', '_journal.json');
  if (!existsSync(journalPath)) return null;
  try {
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries?: Array<{ tag?: string }> };
    const entries = journal.entries ?? [];
    return entries[entries.length - 1]?.tag ?? null;
  } catch {
    return null;
  }
}

/** Applied migration count and latest known migration tag (used by the setup wizard). */
export async function migrationStatus(
  url: string,
  folder: string = migrationsFolder,
): Promise<{ applied: number; version: string | null }> {
  const applied = await withOneOffClient(url, (client) => appliedCount(client));
  return { applied, version: await latestMigrationVersion(folder) };
}
