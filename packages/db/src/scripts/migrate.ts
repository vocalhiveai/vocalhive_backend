import { databaseUrl } from '../config.js';
import { migrate } from '../migrate.js';

async function main(): Promise<void> {
  const url = databaseUrl();
  const result = await migrate(url);
  console.log(`Migrations applied: ${result.applied}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
