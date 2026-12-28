import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { repoRoot } from '@vocalhive/db';
import 'reflect-metadata';
import { AppModule } from '../app.module.js';
import { buildOpenApiDocument } from '../openapi.js';

// The export runs at build time, where runtime secrets do not exist. Supply safe placeholders
// for required config keys; the app is never initialised, so no connections are opened.
const BUILD_PLACEHOLDERS: Record<string, string> = {
  POSTGRES_PASSWORD: 'openapi-export-placeholder',
  DATABASE_URL: 'postgres://openapi:openapi@localhost:5432/openapi',
  JWT_ACCESS_SECRET: 'openapi-export-placeholder-access-secret',
  JWT_REFRESH_SECRET: 'openapi-export-placeholder-refresh-secret',
  ENCRYPTION_KEY: 'openapi-export-placeholder-encryption-key',
  S3_SECRET_KEY: 'openapi-export-placeholder',
};
for (const [key, value] of Object.entries(BUILD_PLACEHOLDERS)) {
  if (!process.env[key]) process.env[key] = value;
}

async function main(): Promise<void> {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), { logger: false });
  const document = buildOpenApiDocument(app);
  const outputPath = path.join(repoRoot, 'docs', 'openapi.json');
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  console.log(`OpenAPI document written to ${outputPath} (${Object.keys(document.paths).length} paths)`);
  await app.close();
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
