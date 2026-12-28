import type { Database } from '../client.js';
import { seedReferenceData, type ReferenceSeedResult } from './reference.js';

export { seedReferenceData };
export type { ReferenceSeedResult };

export interface SeedResult {
  reference: ReferenceSeedResult;
}

/** Seed reference data. Safe to run twice. */
export async function seed(db: Database): Promise<SeedResult> {
  const reference = await seedReferenceData(db);
  return { reference };
}
