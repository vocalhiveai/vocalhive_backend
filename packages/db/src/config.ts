import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Repository root, from packages/db/src/config.ts (or dist/config.js). */
export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export const migrationsFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../drizzle');

/** Load the repo-root .env into process.env when present (never overrides existing values). */
export function loadEnv(): void {
  const envPath = path.join(repoRoot, '.env');
  if (!existsSync(envPath)) return;
  try {
    process.loadEnvFile(envPath);
  } catch {
    // A malformed or missing .env must not crash read-only tooling.
  }
}

/** Connection string for the application database. */
export function databaseUrl(): string {
  loadEnv();
  const url = process.env.DATABASE_URL;
  if (url && url.length > 0) return url;
  const user = process.env.POSTGRES_USER ?? 'vocalhive';
  const pass = process.env.POSTGRES_PASSWORD ?? '';
  const port = process.env.POSTGRES_PORT ?? '5432';
  const db = process.env.POSTGRES_DB ?? 'vocalhive';
  return `postgres://${user}:${pass}@localhost:${port}/${db}`;
}
