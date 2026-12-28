import { createDb } from '../client.js';
import { databaseUrl } from '../config.js';
import { seed } from './index.js';

async function main(): Promise<void> {
  const { client, db } = createDb(databaseUrl(), { max: 1 });
  try {
    const result = await seed(db);
    console.log(`Reference seed: ${JSON.stringify(result.reference)}`);
  } finally {
    await client.end({ timeout: 5 });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
