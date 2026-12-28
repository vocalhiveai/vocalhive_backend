import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'drizzle-kit';

const here = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(here, '../../.env');
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

export default defineConfig({
  schema: './src/schema/index.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      `postgres://${process.env.POSTGRES_USER ?? 'vocalhive'}:${process.env.POSTGRES_PASSWORD ?? ''}@localhost:${process.env.POSTGRES_PORT ?? '5432'}/${process.env.POSTGRES_DB ?? 'vocalhive'}`,
  },
  strict: true,
  verbose: true,
});
